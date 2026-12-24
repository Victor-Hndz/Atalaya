'use strict';
// Lo que hace linux.js dentro de cada distribución, con el Node que lleva la carpeta portátil. Escribe el resultado en la última línea.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const folder = path.join(process.execPath, '..', '..');
const PORT = 6455;
const base = `http://127.0.0.1:${PORT}/api/`;
const { HEADER, readKey } = require(path.join(folder, 'app', 'key.js'));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const call = async (method, route, body) => {
  const res = await fetch(base + route, { method, headers: { 'content-type': 'application/json', [HEADER]: readKey(path.join(os.homedir(), '.atalaya')) }, body: body && JSON.stringify(body) });
  const data = await res.json();
  assert.ok(res.ok, `${method} ${route}: ${res.status} ${data.error}`);
  return data;
};
const open = () => execFileSync(path.join(folder, 'atalaya.sh'), ['--no-open', '--port', String(PORT)], { stdio: 'pipe' });
const close = async () => {
  await call('POST', 'app/stop', {});
  for (let i = 0; i < 100; i++) { if (!(await fetch(`${base}app`).then(() => true, () => false))) return; await wait(100); }
  throw new Error('sigue en marcha');
};
let board = '';

const STEPS = {
  'este Linux no tiene Node y no se es administrador': () => {
    assert.notEqual(spawnSync('sh', ['-c', 'command -v node']).status, 0);
    assert.notEqual(os.userInfo().uid, 0);
  },
  'se abre con atalaya.sh, en una carpeta con espacios': async () => {
    open();
    assert.equal((await call('GET', 'app')).name, 'atalaya');
    assert.equal((await call('GET', 'app/setup')).update.kind, 'portable');
  },
  'guarda un tablero en la carpeta de la persona': async () => {
    board = (await call('POST', 'boards', { title: 'De prueba' })).board.id;
    await call('POST', `boards/${board}/cards`, { title: 'Persiste' });
    assert.ok(fs.existsSync(path.join(os.homedir(), '.atalaya')));
  },
  'nadie más entra en esa carpeta, y sin su clave no se lee nada': async () => {
    assert.deepEqual(['', 'key'].map((name) => fs.statSync(path.join(os.homedir(), '.atalaya', name)).mode & 0o777), [0o700, 0o600]);
    assert.equal((await fetch(`${base}boards`)).status, 401);
  },
  'el servidor MCP contesta': () => {
    const { stdout } = spawnSync(process.execPath, [path.join(folder, 'mcp', 'atalaya-mcp.js')], { input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n', encoding: 'utf8', timeout: 10000, env: { ...process.env, ATALAYA_URL: `http://127.0.0.1:${PORT}` } });
    assert.match(stdout, /list_boards/);
  },
  'se añade al menú de aplicaciones y se quita': async () => {
    const entry = path.join(os.homedir(), '.local/share/applications/atalaya.desktop');
    await call('PUT', 'app/shortcuts/desktop', { on: true });
    assert.match(fs.readFileSync(entry, 'utf8'), /^Exec=.*con espacio/m);
    await call('PUT', 'app/shortcuts/desktop', { on: false });
    assert.ok(!fs.existsSync(entry));
  },
  'al cerrarla y volver a abrirla siguen los datos': async () => {
    await close();
    open();
    assert.ok((await call('GET', `boards/${board}`)).board.cards.some((c) => c.title === 'Persiste'));
  },
  // La versión nueva es esta misma con otro número, y GitHub es de mentira: lo que se prueba es el cambio de carpeta en este sistema.
  'se actualiza a una versión nueva y conserva los datos': async () => {
    await close();
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nueva-'));
    fs.cpSync(folder, path.join(temp, 'Atalaya'), { recursive: true });
    const manifest = path.join(temp, 'Atalaya', 'package.json');
    fs.writeFileSync(manifest, JSON.stringify({ ...JSON.parse(fs.readFileSync(manifest, 'utf8')), version: '99.0.0' }));
    execFileSync('tar', ['-czf', path.join(temp, 'nueva.tar.gz'), '-C', temp, 'Atalaya']);
    const data = fs.readFileSync(path.join(temp, 'nueva.tar.gz'));
    const { createUpdater, fileOf } = require(path.join(folder, 'app', 'update.js'));
    const url = 'https://github.com/ana/atalaya/releases';
    const release = { tag_name: 'v99.0.0', html_url: `${url}/tag/v99.0.0`, assets: [{ name: fileOf('99.0.0'), size: data.length, digest: `sha256:${crypto.createHash('sha256').update(data).digest('hex')}`, browser_download_url: `${url}/download/v99.0.0/${fileOf('99.0.0')}` }] };
    const updater = createUpdater({ repository: 'https://github.com/ana/atalaya', root: folder, request: async (asked) => (asked.endsWith('/latest') ? Response.json(release) : new Response(data)) });
    assert.ok((await updater.check()).canInstall);
    await updater.install();
    open();
    assert.equal((await call('GET', 'app')).version, '99.0.0');
    assert.ok((await call('GET', `boards/${board}`)).board.cards.some((c) => c.title === 'Persiste'));
  },
  'se cierra': close,
};

(async () => {
  // Deja de ser administrador desde aquí: Fedora no trae ni su ni runuser.
  const { uid, gid } = fs.statSync(os.homedir());
  process.setgroups?.([]);
  process.setgid?.(gid);
  process.setuid?.(uid);
  const checks = [];
  for (const [name, step] of Object.entries(STEPS)) {
    try { await step(); checks.push({ name, ok: true }); } catch (e) { checks.push({ name, ok: false, detail: String(e.message).split('\n').slice(0, 3).join(' · ') }); }
  }
  const [, system] = /^PRETTY_NAME="?(.+?)"?$/m.exec(fs.readFileSync('/etc/os-release', 'utf8')) ?? [];
  console.log(JSON.stringify({ name: system, checks }));
})();
