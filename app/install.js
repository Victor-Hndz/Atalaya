'use strict';
// Instala extensiones en <datos>/extensions/<nombre> y paquetes en <datos>/packages/<nombre>, desde GitHub, una carpeta o un .zip.
// Una extensión es un programa: se instala siempre lo que el usuario ha visto y aceptado (el commit exacto o, en lo que no viene
// de GitHub, la huella de sus ficheros), y nada se actualiza solo.

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { extract: untar, rename } = require('./update.js');
const { fingerprint, signerOf } = require('./sign.js');
const { touchesOf } = require('./touches.js');
const { repository } = require('../package.json');

const MAX_MB = 20;
// Las extensiones de otras personas que alguien ha revisado, cada una en un commit: el fichero que enseña la web, tal como está en main.
const CATALOG = `${String(repository?.url).replace('https://github.com/', 'https://raw.githubusercontent.com/')}/main/web/community.json`;
const NAME = /^[a-z][a-z0-9-]{1,40}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// dueño/repositorio, su dirección en GitHub o la de una carpeta suya (…/tree/rama/carpeta); o la ruta completa de una carpeta o de
// un .zip de este equipo o de la red, también entre comillas, como la copia Windows.
// ponytail: una rama con «/» en el nombre no se distingue de una carpeta; se puede poner el commit en su lugar.
function parseSource(text) {
  const value = String(text ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (path.isAbsolute(value)) return { file: path.resolve(value) };
  const m = /^(?:https:\/\/github\.com\/)?(\w[\w-]*)\/(\w[\w.-]*?)(?:\.git)?(?:\/tree\/(\w[\w.-]*)((?:\/\w[\w.-]*)*))?\/?$/.exec(value);
  if (!m) throw fail('that is not the address of a GitHub repository (https://github.com/owner/name) nor the full path of a folder or a .zip file');
  return { repo: `${m[1]}/${m[2]}`, ref: m[3] ?? 'HEAD', folder: (m[4] ?? '').slice(1) };
}

function readManifest(dir) {
  for (const [kind, file] of [['package', 'atalaya-package.json'], ['extension', 'extension.json']]) {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (NAME.test(manifest?.name ?? '')) return { kind, manifest };
    } catch { /* se avisa abajo */ }
  }
  throw fail('there is no Atalaya extension there: its folder must have a valid extension.json or atalaya-package.json');
}

// Un .zip a una carpeta. Node no trae cómo y el tar de Linux no los abre. Sin contraseña ni zip64, que con el límite no hacen falta.
function unzip(file, dir) {
  if (fs.statSync(file).size > MAX_MB * 1e6) throw fail(`it is larger than ${MAX_MB} MB`);
  const zip = fs.readFileSync(file);
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw fail('the .zip file is damaged or is not one');
  let total = 0;
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw fail('the .zip file is damaged or is not one');
    const [flags, method] = [zip.readUInt16LE(at + 8), zip.readUInt16LE(at + 10)];
    const [packed, local] = [zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 42)];
    const length = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + length).replaceAll('\\', '/');
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    // Windows quita los puntos y los espacios del final de un nombre: «.. » sería «..».
    if (/^\/|:|\0|(^|\/)\.\.(\/|$)|[. ]\/|[^/][. ]$/.test(name)) throw fail('the .zip file has paths outside its folder');
    if (name.endsWith('/')) continue;
    if (flags & 1 || ![0, 8].includes(method)) throw fail('the .zip file has a password or a compression that Atalaya cannot open');
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(from, from + packed);
    const data = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_MB * 1e6 }) : raw;
    total += data.length;
    if (total > MAX_MB * 1e6) throw fail(`it is larger than ${MAX_MB} MB`);
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), data);
  }
}

// La herramienta de GitHub con la sesión del usuario: Atalaya no pide, ve ni guarda ninguna clave.
const runGh = (url, accept) => new Promise((done, stop) => {
  execFile('gh', ['api', url, '-H', `Accept: ${accept}`], { encoding: 'buffer', maxBuffer: MAX_MB * 1e6, timeout: 120000, windowsHide: true }, (e, out) => (e ? stop(e) : done(out)));
});

// Lo que no viene de un repositorio público: su nombre no sale en registros ni en tableros compartidos.
const isPrivate = (origin) => !origin?.repo || origin.private === true;

// request, gh y extract se cambian en los tests.
function createInstaller({ dataDir, request = fetch, gh = runGh, extract = untar }) {
  const dirs = { extension: path.join(dataDir, 'extensions'), package: path.join(dataDir, 'packages') };
  const staging = path.join(dirs.extension, '.new');
  // Con punto: así no puede llamarse una extensión.
  const all = path.join(staging, '.all');
  const old = path.join(staging, '.old');
  const get = async (url, accept) => {
    const res = await request(url, { headers: { accept, 'user-agent': 'atalaya' }, signal: AbortSignal.timeout(60000) })
      .catch(() => { throw fail('GitHub does not answer: check the connection', 502); });
    if ([404, 422].includes(res.status)) throw fail('GitHub has no public repository or branch there. For a private one, sign in first with: gh auth login', 404);
    if (!res.ok) throw fail(`GitHub answered ${res.status}: try again later`, 502);
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += chunk.length;
      if (size > MAX_MB * 1e6) throw fail(`the repository is larger than ${MAX_MB} MB`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  };
  // El commit revisado de lo que hay en esa dirección, o '' si no está en el catálogo. Una carpeta o un .zip nunca están.
  async function reviewed(source) {
    const at = parseSource(source);
    if (at.file) return '';
    const same = (entry) => entry.repo?.toLowerCase() === at.repo?.toLowerCase() && entry.folder === at.folder;
    try {
      const list = JSON.parse(String(await get(CATALOG, 'application/json')));
      return list.map((entry) => parseSource(entry.source)).find(same)?.ref ?? '';
    } catch {
      throw fail('the catalog of reviewed extensions cannot be read now: check the connection and try again', 502);
    }
  }

  const clean = () => fs.rmSync(staging, { recursive: true, force: true });

  // De GitHub: lo público, sin sesión; si no lo enseña, se prueba con la de «gh». Sin commit, el último de la rama.
  async function fromGithub({ repo, ref, folder }, commit) {
    let hidden = false;
    const read = async (url, api, accept) => {
      if (!hidden) try { return await get(url, accept); } catch (e) {
        if (e.status !== 404) throw e;
        try { hidden = true; return await gh(api, accept); } catch { throw e; }
      }
      return gh(api, accept).catch(() => { throw fail('GitHub does not answer: check the connection', 502); });
    };
    const sha = commit ?? String(await read(`https://api.github.com/repos/${repo}/commits/${ref}`, `repos/${repo}/commits/${ref}`, 'application/vnd.github.sha')).trim();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw fail('invalid commit');
    const data = await read(`https://codeload.github.com/${repo}/tar.gz/${sha}`, `repos/${repo}/tarball/${sha}`, '*/*');
    fs.writeFileSync(path.join(staging, 'repo.tar.gz'), data);
    await extract(path.join(staging, 'repo.tar.gz'), all);
    // De quién es el repositorio: el número de la cuenta no cambia ni se reutiliza, el nombre sí.
    const about = await read(`https://api.github.com/repos/${repo}`, `repos/${repo}`, 'application/vnd.github+json');
    // El paquete de GitHub trae una sola carpeta: <repositorio>-<commit>.
    const [top] = fs.readdirSync(all);
    // La dirección del catálogo lleva el commit revisado; los cambios se buscan después en la rama principal.
    const branch = /^[0-9a-f]{40}$/.test(ref) ? 'HEAD' : ref;
    const source = `https://github.com/${repo}${folder || branch !== 'HEAD' ? `/tree/${branch}${folder && `/${folder}`}` : ''}`;
    return { from: path.join(all, top ?? '', folder), origin: { source, repo, commit: sha, owner: JSON.parse(about).owner?.id ?? 0, ...(hidden ? { private: true } : {}) } };
  }

  // De una carpeta o un .zip. Al comprimir una carpeta, el .zip suele traerla dentro.
  function fromFile(file) {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat) throw fail('there is no folder or file with that path', 404);
    const origin = { source: file, repo: '', private: true };
    if (stat.isDirectory()) return { from: file, origin };
    if (!/\.zip$/i.test(file)) throw fail('choose a folder or a .zip file');
    try { unzip(file, all); } catch (e) { throw e.status ? e : fail('the .zip file is damaged or is not one'); }
    const inside = fs.readdirSync(all).filter((name) => name !== '__MACOSX' && !name.startsWith('.'));
    const only = inside.length === 1 && fs.statSync(path.join(all, inside[0])).isDirectory();
    return { from: only ? path.join(all, inside[0]) : all, origin };
  }

  // Deja la extensión o el paquete en una carpeta aparte, sin ejecutar nada suyo. commit: lo que el usuario ya ha visto. file: un .zip
  // elegido en la página, {name, data} con su contenido en base64: el navegador no dice en qué carpeta está. checked: el commit revisado.
  async function download(source, commit, file, checked = '') {
    if (file && !(typeof file.name === 'string' && typeof file.data === 'string')) throw fail('invalid file');
    const upload = path.join(staging, 'upload.zip');
    const at = file ? { file: upload } : parseSource(source);
    if (commit !== undefined && !(at.file ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{40}$/).test(commit)) throw fail('invalid commit');
    clean();
    fs.mkdirSync(all, { recursive: true });
    if (file) fs.writeFileSync(upload, Buffer.from(file.data, 'base64'));
    const { from, origin } = /** @type {{ from: string, origin: Record<string, any> }} */ (at.file ? fromFile(at.file) : await fromGithub(/** @type {any} */ (at), commit));
    // Sin una dirección a la que volver: de dónde salió solo se enseña.
    if (file) Object.assign(origin, { source: '', file: path.basename(file.name).slice(0, 120) });
    const { kind, manifest } = readManifest(from);
    const ready = path.join(staging, manifest.name);
    // Solo ficheros y carpetas: un enlace podría señalar fuera. Lo oculto (.git, .github) sobra, y hay un límite.
    let size = 0;
    fs.cpSync(from, ready, {
      recursive: true,
      filter: (file) => {
        const s = fs.lstatSync(file);
        if (file !== from && path.basename(file).startsWith('.')) return false;
        if (s.isFile() && (size += s.size) > MAX_MB * 1e6) throw fail(`it is larger than ${MAX_MB} MB`);
        return s.isFile() || s.isDirectory();
      },
    });
    if (at.file) {
      origin.commit = fingerprint(ready);
      if (commit && commit !== origin.commit) throw fail('it has changed since you looked at it: look at it again', 409);
    }
    if (checked && origin.commit === checked) origin.reviewed = true;
    const key = signerOf(ready);
    if (key) origin.key = key;
    fs.writeFileSync(path.join(ready, '.origin.json'), `${JSON.stringify(origin, null, 2)}\n`);
    return { kind, manifest, ready, origin, touches: touchesOf(ready) };
  }

  // Aparta la carpeta de una instalada. Windows no deja si otro programa tiene abierto un fichero suyo, y entonces no ha cambiado nada.
  const setAside = (dir) => rename(dir, old).catch((e) => {
    throw fail(`the folder of this extension cannot be moved (${e.code}): close the program that has a file of it open and try again`, 409);
  });

  // Pone lo descargado en su sitio y lo carga; si no arranca, vuelve lo que había.
  async function place({ kind, manifest, ready }, load, unload) {
    const target = path.join(dirs[kind], manifest.name);
    const had = fs.existsSync(target);
    fs.mkdirSync(dirs[kind], { recursive: true });
    if (had) await setAside(target);
    unload(manifest.name);
    try {
      await rename(ready, target);
      load(target);
    } catch (e) {
      unload(manifest.name);
      fs.rmSync(target, { recursive: true, force: true });
      if (had) { await rename(old, target); load(target); }
      throw fail(`the extension does not start: ${e.message}`, 409);
    }
  }

  // Se aparta antes de borrarla: así se va entera o se queda entera.
  async function remove(kind, name) {
    const dir = path.join(dirs[kind], name);
    if (!fs.existsSync(dir)) return;
    clean();
    fs.mkdirSync(staging, { recursive: true });
    await setAside(dir);
    try { clean(); } catch { /* ya no está en su sitio: lo que quede se borra en la próxima */ }
  }

  return { dirs, reviewed, download, place, clean, remove };
}

const readOrigin = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, '.origin.json'), 'utf8')); } catch { return null; } };

module.exports = { CATALOG, createInstaller, parseSource, readOrigin, isPrivate, NAME };
