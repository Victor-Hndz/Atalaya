'use strict';
// Instala extensiones de otras personas desde GitHub, en <datos>/extensions/<nombre>. Una extensión es un programa: se instala
// siempre el commit exacto que el usuario ha visto y aceptado, y nada se actualiza solo.

const fs = require('node:fs');
const path = require('node:path');
const { extract: untar, rename } = require('./update.js');

const MAX_MB = 20;
const NAME = /^[a-z][a-z0-9-]{1,40}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// dueño/repositorio, su dirección en GitHub o la de una carpeta suya (…/tree/rama/carpeta).
// ponytail: una rama con «/» en el nombre no se distingue de una carpeta; se puede poner el commit en su lugar.
function parseSource(text) {
  const m = /^(?:https:\/\/github\.com\/)?(\w[\w-]*)\/(\w[\w.-]*?)(?:\.git)?(?:\/tree\/(\w[\w.-]*)((?:\/\w[\w.-]*)*))?\/?$/.exec(String(text ?? '').trim());
  if (!m) throw fail('that is not the address of a GitHub repository (https://github.com/owner/name)');
  return { repo: `${m[1]}/${m[2]}`, ref: m[3] ?? 'HEAD', folder: (m[4] ?? '').slice(1) };
}

function readManifest(dir) {
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'extension.json'), 'utf8')); } catch { /* se avisa abajo */ }
  if (!NAME.test(manifest?.name ?? '')) throw fail('there is no Atalaya extension there: its folder must have a valid extension.json');
  return manifest;
}

// request y extract se cambian en los tests.
function createInstaller({ dataDir, request = fetch, extract = untar }) {
  const dir = path.join(dataDir, 'extensions');
  const staging = path.join(dir, '.new');
  const get = async (url, accept) => {
    const res = await request(url, { headers: { accept, 'user-agent': 'atalaya' }, signal: AbortSignal.timeout(60000) })
      .catch(() => { throw fail('GitHub does not answer: check the connection', 502); });
    if ([404, 422].includes(res.status)) throw fail('GitHub has no public repository or branch there', 404);
    if (!res.ok) throw fail(`GitHub answered ${res.status}: try again later`, 502);
    return res;
  };
  const clean = () => fs.rmSync(staging, { recursive: true, force: true });

  // Deja la extensión en una carpeta aparte, sin ejecutar nada suyo. Sin commit, el último de la rama.
  async function download(source, commit) {
    const { repo, ref, folder } = parseSource(source);
    if (commit !== undefined && !/^[0-9a-f]{40}$/.test(commit)) throw fail('invalid commit');
    const sha = commit ?? (await (await get(`https://api.github.com/repos/${repo}/commits/${ref}`, 'application/vnd.github.sha')).text()).trim();
    const res = await get(`https://codeload.github.com/${repo}/tar.gz/${sha}`, '*/*');
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_MB * 1e6) throw fail(`the repository is larger than ${MAX_MB} MB`);
      chunks.push(chunk);
    }
    clean();
    const all = path.join(staging, 'all');
    fs.mkdirSync(all, { recursive: true });
    fs.writeFileSync(path.join(staging, 'repo.tar.gz'), Buffer.concat(chunks));
    await extract(path.join(staging, 'repo.tar.gz'), all);
    // El paquete de GitHub trae una sola carpeta: <repositorio>-<commit>.
    const [top] = fs.readdirSync(all);
    const from = path.join(all, top ?? '', folder);
    const manifest = readManifest(from);
    const ready = path.join(staging, manifest.name);
    // Solo ficheros y carpetas: un enlace podría señalar fuera.
    fs.cpSync(from, ready, { recursive: true, filter: (file) => { const s = fs.lstatSync(file); return s.isFile() || s.isDirectory(); } });
    const origin = { source: `https://github.com/${repo}${ref === 'HEAD' ? '' : `/tree/${ref}${folder && `/${folder}`}`}`, repo, commit: sha };
    fs.writeFileSync(path.join(ready, '.origin.json'), `${JSON.stringify(origin, null, 2)}\n`);
    return { manifest, ready, origin, runs: fs.existsSync(path.join(ready, 'server.js')) };
  }

  // Pone lo descargado en su sitio y lo carga; si no arranca, vuelve lo que había.
  async function place({ manifest, ready }, load, unload) {
    const target = path.join(dir, manifest.name);
    const old = path.join(staging, 'old');
    const had = fs.existsSync(target);
    unload(manifest.name);
    if (had) await rename(target, old);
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

  return { dir, download, place, clean, remove: (name) => fs.rmSync(path.join(dir, name), { recursive: true, force: true }) };
}

const readOrigin = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, '.origin.json'), 'utf8')); } catch { return null; } };

module.exports = { createInstaller, parseSource, readOrigin, NAME };
