#!/usr/bin/env node
'use strict';
// Abre Atalaya con un doble clic: si no está en marcha la arranca sin ventana, y abre la página en el navegador, o en su ventana (browser.js).
//
//   node app/launch.js [--no-open] [--port 6431] [--data ~/.atalaya]
//   node app/launch.js --docker [nombre]     en su lugar, el entorno de Docker con ese nombre: si no existe, lo crea (docker.js)
//
// Si el puerto lo usa otro programa prueba los siguientes. Si hay una Atalaya más antigua en marcha con los mismos datos, la
// cierra y sigue con esta: así se actualiza cambiando la carpeta. Lo que escribe el servidor queda en <datos>/atalaya.log, y lo de la vez
// anterior, en atalaya-previous.log.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { openInBrowser, openPage } = require('./browser.js');
const { HEADER, keyOf, linkTo } = require('./key.js');
const { newer } = require('./update.js');
const { version } = require('../package.json');

// Windows buscaría docker o explorer.exe antes en la carpeta de trabajo que en el PATH.
process.env.NoDefaultCurrentDirectoryInExePath = '1';

const SERVER = path.join(__dirname, '..', 'core', 'server.js');
const PORTS = 5;
const START_MS = 20000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Qué hay en un puerto: nada (free), Atalaya (con su versión y sus datos) u otro programa.
async function probe(port) {
  const url = `http://127.0.0.1:${port}/`;
  try {
    const info = await (await fetch(`${url}api/app`, { signal: AbortSignal.timeout(3000) })).json();
    return info.name === 'atalaya' ? { ...info, port, url } : { port, url };
  } catch (e) {
    return { port, url, free: e.cause?.code === 'ECONNREFUSED' };
  }
}

async function start(port, dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const logFile = path.join(dataDir, 'atalaya.log');
  // Si se cayó, ahí está el motivo.
  try { fs.renameSync(logFile, path.join(dataDir, 'atalaya-previous.log')); } catch { /* la primera vez no hay */ }
  const log = fs.openSync(logFile, 'w');
  const child = spawn(process.execPath, [SERVER, '--port', String(port), '--data', dataDir], { detached: true, windowsHide: true, stdio: ['ignore', log, log] });
  fs.closeSync(log);
  let ended = false;
  child.once('error', () => { ended = true; });
  child.once('exit', () => { ended = true; });
  child.unref();
  for (const limit = Date.now() + START_MS; Date.now() < limit && !ended; await wait(60)) {
    const found = await probe(port);
    if (found.name && !ended) return found;
  }
  throw new Error(fs.readFileSync(logFile, 'utf8').trim() || 'El servidor no ha contestado a tiempo. / The server did not answer in time.');
}

// open: false no abre nada; una función recibe la dirección con el pase que da la clave a la página (key.js).
/** @param {{ port?: number, dataDir?: string, open?: false | ((url: string) => void) }} [options] */
async function launch({ port = 6431, dataDir = path.join(os.homedir(), '.atalaya'), open } = {}) {
  const data = path.resolve(dataDir);
  let ports = await Promise.all(Array.from({ length: PORTS }, (_, i) => probe(port + i)));
  let running = ports.find((p) => p.name && path.relative(p.dataDir, data) === '');
  if (running?.canStop && newer(version, running.version)) {
    const key = await keyOf(running.url);
    await fetch(`${running.url}api/app/stop`, { method: 'POST', headers: { 'content-type': 'application/json', ...(key && { [HEADER]: key }) }, body: '{}' });
    for (let i = 0; i < 100 && !(await probe(running.port)).free; i++) await wait(100);
    ports = [await probe(running.port), ...ports];
    running = null;
  }
  if (!running) {
    const free = ports.find((p) => p.free);
    if (!free) throw new Error(`Los puertos ${port} a ${port + PORTS - 1} están ocupados. / Ports ${port} to ${port + PORTS - 1} are in use.`);
    running = await start(free.port, data);
  }
  if (open === false) return running;
  const link = await linkTo(running.url);
  if (open) open(link);
  else openPage(link, data);
  return running;
}

// Sin ventana, un fallo no se vería: se enseña en el navegador.
function showError(message, open) {
  const escaped = message.replace(/[&<]/g, (c) => ({ '&': '&amp;', '<': '&lt;' })[c]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-error-')), 'atalaya.html');
  fs.writeFileSync(file, `<!DOCTYPE html><meta charset="utf-8"><title>Atalaya</title><body style="font:16px system-ui;max-width:640px;margin:60px auto;padding:0 16px">
<h1>Atalaya no ha podido abrirse</h1><p>Atalaya could not start.</p><pre style="white-space:pre-wrap;background:#eee;color:#111;padding:14px;border-radius:10px">${escaped}</pre></body>\n`);
  open(file);
  return file;
}

module.exports = { launch, showError };

// Desde Microsoft Store se abre con node -e (store.js), y entonces no hay módulo principal.
if (require.main === module || !require.main) {
  const args = process.argv.slice(1);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const open = args.includes('--no-open') ? false : undefined;
  // Sin nombre, o con otra opción detrás, es el de compose.yaml a secas.
  const environment = async (name = '') => {
    const env = await require('./docker.js').openEnvironment(name.startsWith('--') ? '' : name);
    if (open !== false) openInBrowser(env.link);
    return env;
  };
  (args.includes('--docker') ? environment(option('--docker')) : launch({ port: Number(option('--port') ?? 6431), dataDir: option('--data'), open }))
    .then(({ url }) => { console.log(`Atalaya: ${url}`); })
    .catch((e) => {
      console.error(e.message);
      showError(e.message, openInBrowser);
      process.exitCode = 1;
    });
}
