'use strict';
// Actualizaciones, solo si el usuario las activa (prefs.updates: 'notify' avisa, 'auto' también las instala). Mira la última
// versión publicada en GitHub; en la carpeta portátil la descarga, comprueba su huella y cambia la carpeta. En las demás
// (repo, Docker) solo dice cómo se hace, y la de Microsoft Store la actualiza Windows. A GitHub no se le manda nada del usuario.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { readBody } = require('./releases.js');
const { fromStore } = require('./store.js');

const ROOT = path.join(__dirname, '..');
const DAY = 24 * 3600 * 1000;
const newer = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }) > 0;
const fail = (message, status = 502) => Object.assign(new Error(message), { status });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const readPackage = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { return {}; } };

// Cada versión lleva un fichero por sistema, hecho en ese sistema: lo usan quien lo crea (dev/build-portable.js) y quien lo busca. Sin
// número, el de su copia: la web y el README enlazan a ese nombre en la última publicada, y así valen antes y después de cada versión.
const fileOf = (version, platform = process.platform, arch = process.arch) => `Atalaya-${version && `${version}-`}${{ win32: 'win', darwin: 'mac' }[platform] ?? platform}-${arch}${platform === 'win32' ? '.zip' : '.tar.gz'}`;

// Cómo llegó Atalaya a este equipo: decide si se puede actualizar sola.
function kindOf(root, container = false, execPath = process.execPath) {
  if (container) return 'docker';
  // Antes que la portátil: también lleva su propio Node.
  if (fromStore(root)) return 'store';
  if (path.relative(path.join(root, 'runtime'), path.dirname(execPath)) === '') return 'portable';
  return fs.existsSync(path.join(root, '.git')) ? 'git' : 'other';
}

// El tar de Windows abre también un zip; el de Git, que puede ir antes en el PATH, no.
/** @returns {Promise<void>} */
function extract(file, dir) {
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  return new Promise((done, stop) => {
    execFile(tar, ['-xzf', file, '-C', dir], { windowsHide: true, timeout: 120000 }, (e) => (e ? stop(fail(`the downloaded file could not be extracted: ${e.message}`)) : done()));
  });
}

// Un antivirus puede tener abierto un momento lo recién escrito.
async function rename(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to); } catch (e) {
      if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      await wait(150);
    }
  }
}

// Cambia lo de root por lo de fresh, pieza a pieza y renombrando, que no copia nada: si una falla, vuelven todas. Un node.exe en
// marcha no se puede borrar, pero sí cambiar de nombre, así que Atalaya y el MCP de una IA pueden seguir abiertos mientras tanto.
// Lo anterior queda en .previous y se borra en el arranque siguiente. Lo que no es de Atalaya no se toca.
async function swap(root, fresh) {
  const old = path.join(root, '.previous', String(Date.now()));
  const done = [];
  const move = async (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); await rename(from, to); done.push([from, to]); };
  // De runtime, sus ficheros: Windows no deja mover la carpeta de un programa en marcha.
  const pieces = fs.readdirSync(fresh).flatMap((name) => (name === 'runtime' ? fs.readdirSync(path.join(fresh, name)).map((f) => path.join(name, f)) : [name]));
  try {
    for (const piece of pieces) {
      if (fs.existsSync(path.join(root, piece))) await move(path.join(root, piece), path.join(old, piece));
      await move(path.join(fresh, piece), path.join(root, piece));
    }
  } catch (e) {
    for (const [from, to] of done.reverse()) await rename(to, from);
    throw fail(`the update could not be installed, everything is as it was: ${e.message}`, 409);
  }
}

// Lo que dejó la actualización anterior; lo que siga en uso se queda para la próxima.
function clean(root) {
  try { fs.rmSync(path.join(root, '.previous'), { recursive: true, force: true }); } catch { /* el MCP de una IA abierta */ }
}

// options: request, extract, root, execPath y platform se cambian en los tests.
/** @param {{ repository?: string, container?: any, request?: any, extract?: (file: string, dir: string) => Promise<void>, root?: string, execPath?: string, platform?: NodeJS.Platform, arch?: NodeJS.Architecture }} options */
function createUpdater({ repository, container, request = fetch, extract: open = extract, root = ROOT, execPath = process.execPath, platform, arch }) {
  const repo = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)\/?$/.exec(repository ?? '')?.[1];
  const { version } = readPackage(root);
  const kind = kindOf(root, container, execPath);
  // Al lado de la carpeta: renombrar no pasa de un disco a otro.
  const ready = path.join(root, '.previous', 'new');
  /** @type {Record<string, any> | null} */
  let latest = null;
  let checked = '';
  let busy = '';
  let error = '';

  const state = () => ({
    kind, version, checked, busy, error, repo: repo ?? '',
    latest: latest && newer(latest.version, version) ? { version: latest.version, url: latest.url, notes: latest.notes, size: latest.asset?.size ?? 0 } : null,
    canInstall: kind === 'portable' && Boolean(latest?.asset),
  });
  const during = (what, work) => async (...args) => {
    if (busy) throw fail('an update is already in progress', 409);
    busy = what;
    error = '';
    try { return await work(...args); } catch (e) {
      // Sin permiso para escribir en la carpeta, disco lleno…
      const known = e.status ? e : fail(`the update could not be installed, everything is as it was: ${e.message}`, 409);
      error = known.message;
      throw known;
    } finally { busy = ''; }
  };

  const check = during('check', async () => {
    if (kind === 'store') throw fail('Microsoft Store updates this copy', 409);
    if (!repo) throw fail('this copy does not say where its releases are', 409);
    const res = await request(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'atalaya' }, signal: AbortSignal.timeout(15000) })
      .catch(() => { throw fail('GitHub does not answer: check the connection'); });
    // 404: todavía no hay ninguna versión publicada.
    if (!res.ok && res.status !== 404) throw fail(`GitHub answered ${res.status}: try again later`);
    const release = res.ok ? await res.json() : null;
    const asset = release?.assets?.find((a) => a.name === fileOf(release.tag_name.replace(/^v/, ''), platform, arch) && a.browser_download_url.startsWith(`https://github.com/${repo}/releases/download/`));
    latest = release && { version: release.tag_name.replace(/^v/, ''), url: release.html_url, notes: readBody(release.body), asset };
    checked = new Date().toISOString();
    return state();
  });

  // Descarga y cambia la carpeta. Quien la llama arranca después la nueva.
  const install = during('install', async () => {
    if (kind !== 'portable' || !latest?.asset || !newer(latest.version, version)) throw fail('there is nothing to install', 409);
    const digest = /^sha256:([0-9a-f]{64})$/.exec(latest.asset.digest ?? '')?.[1];
    if (!digest) throw fail('GitHub does not give the fingerprint of the file: download it by hand');
    fs.rmSync(ready, { recursive: true, force: true });
    fs.mkdirSync(ready, { recursive: true });
    try {
      const res = await request(latest.asset.browser_download_url, { headers: { 'user-agent': 'atalaya' }, signal: AbortSignal.timeout(10 * 60000) }).catch(() => null);
      const data = res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
      if (!data) throw fail('the download was cut: try again');
      if (crypto.createHash('sha256').update(data).digest('hex') !== digest) throw fail('the downloaded file is not the published one: it is not installed');
      const file = path.join(ready, 'download');
      fs.writeFileSync(file, data);
      await open(file, ready);
      const fresh = path.join(ready, 'Atalaya');
      const found = readPackage(fresh);
      if (found.name !== 'atalaya' || found.version !== latest.version || !fs.existsSync(path.join(fresh, 'runtime', path.basename(execPath)))) throw fail('the downloaded file is not an Atalaya folder: it is not installed');
      await swap(root, fresh);
      return latest.version;
    } finally {
      fs.rmSync(ready, { recursive: true, force: true });
    }
  });

  return { state, check, install, due: () => kind !== 'store' && (!checked || Date.now() - Date.parse(checked) > DAY) };
}

// La nueva versión se abre con su propio lanzador, que cierra la que está en marcha (la anterior) y sigue con los mismos datos.
function relaunch({ dataDir, port, root = ROOT }) {
  spawn(path.join(root, 'runtime', path.basename(process.execPath)), [path.join(root, 'app', 'launch.js'), '--no-open', '--port', String(port), '--data', dataDir], { cwd: root, detached: true, windowsHide: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

module.exports = { createUpdater, fileOf, relaunch, clean, swap, kindOf, newer, extract, rename };
