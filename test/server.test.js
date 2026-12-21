'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createServer, isVersionable } = require('../core/server.js');

let dataDir;
let server;
let base;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-test-'));
  server = createServer(dataDir);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('an empty data folder starts with one private board with todo, doing and done columns', async () => {
  const res = await fetch(`${base}/api/boards`);
  assert.equal(res.status, 200);
  const { boards } = await res.json();
  assert.equal(boards.length, 1);
  assert.equal(boards[0].mode, 'private');
  const board = JSON.parse(fs.readFileSync(path.join(dataDir, 'boards', `${boards[0].id}.json`), 'utf8'));
  assert.deepEqual(board.columns.map((c) => c.role), ['todo', 'doing', 'done']);
  assert.deepEqual(board.cards, []);
});

// Abre un fichero desde otro proceso sin compartir el borrado, como hacen el antivirus o el indexador de Windows, durante ms.
function holdFile(file, ms) {
  const { spawn } = require('node:child_process');
  const holder = spawn('powershell', ['-NoProfile', '-Command', `$f=[System.IO.File]::Open('${file}','Open','Read','Read'); [Console]::Out.WriteLine('held'); [Console]::Out.Flush(); Start-Sleep -Milliseconds ${ms}; $f.Close()`]);
  const released = new Promise((ok) => holder.on('exit', ok));
  return new Promise((ok) => holder.stdout.once('data', () => ok({ released })));
}

const windows = { skip: process.platform !== 'win32' && 'only Windows locks a file that another process has open' };

test('a board file held for a moment by another process is still saved', windows, async () => {
  const { boards: [{ id }] } = await (await fetch(`${base}/api/boards`)).json();
  const file = path.join(dataDir, 'boards', `${id}.json`);
  const { released } = await holdFile(file, 300);
  const res = await fetch(`${base}/api/boards/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Guardado' }) });
  assert.equal(res.status, 200);
  await released;
  await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).title === 'Guardado');
});

// Espera hasta que check() sea cierto, como mucho ms.
async function until(check, ms = 5000) {
  for (const end = Date.now() + ms; !check(); await new Promise((ok) => setTimeout(ok, 50))) {
    if (Date.now() > end) throw new Error('timed out');
  }
}

const patchTitle = (id, title) => fetch(`${base}/api/boards/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title }) });

test('a board file held for seconds is saved when it is released, and the write is not refused', windows, async () => {
  const { boards: [{ id }] } = await (await fetch(`${base}/api/boards`)).json();
  const file = path.join(dataDir, 'boards', `${id}.json`);
  const { released } = await holdFile(file, 2500);
  const started = Date.now();
  const res = await patchTitle(id, 'Retenido');
  assert.equal(res.status, 200);
  assert.ok(Date.now() - started < 1500, 'the request does not wait for the lock');
  assert.equal((await (await fetch(`${base}/api/boards/${id}`)).json()).board.title, 'Retenido');
  assert.equal((await patchTitle(id, 'Retenido 2')).status, 200, 'a second write while the first one waits');
  await released;
  await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).title === 'Retenido 2');
  await until(() => !fs.readdirSync(path.dirname(file)).some((f) => f.endsWith('.tmp')));
});

test('a history file held for seconds gets its lines in order when it is released', windows, async () => {
  const { boards: [{ id }] } = await (await fetch(`${base}/api/boards`)).json();
  const history = path.join(dataDir, 'boards', `${id}.history.jsonl`);
  const { released } = await holdFile(history, 2000);
  assert.equal((await patchTitle(id, 'Uno')).status, 200);
  assert.equal((await patchTitle(id, 'Dos')).status, 200);
  const { entries } = await (await fetch(`${base}/api/boards/${id}/history?limit=2`)).json();
  assert.deepEqual(entries.map((e) => e.changes[0].after.title), ['Dos', 'Uno'], 'the history already has them while they wait');
  await released;
  await until(() => fs.readFileSync(history, 'utf8').includes('"Dos"'));
  const titles = fs.readFileSync(history, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).changes[0].after.title);
  assert.deepEqual(titles.slice(-2), ['Uno', 'Dos']);
});

test('a save that was still waiting when the server stopped is recovered on the next start', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-test-'));
  const first = createServer(dir, { timers: false });
  first.close();
  const [name] = fs.readdirSync(path.join(dir, 'boards'));
  const file = path.join(dir, 'boards', name);
  const board = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(`${file}.999-1.tmp`, JSON.stringify({ ...board, title: 'Pendiente' }));
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(`${file}.999-1.tmp`, later, later);
  fs.writeFileSync(`${file}.999-0.tmp`, '{"broken');
  const second = createServer(dir, { timers: false });
  await new Promise((ok) => second.listen(0, '127.0.0.1', ok));
  const res = await fetch(`http://127.0.0.1:${second.address().port}/api/boards/${board.id}`);
  assert.equal((await res.json()).board.title, 'Pendiente');
  second.close();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'Pendiente');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'boards')).filter((f) => f.endsWith('.tmp')), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a write that cannot be saved for another reason is refused and leaves the board as it was', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-test-'));
  const own = createServer(dir, { timers: false });
  await new Promise((ok) => own.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${own.address().port}`;
  const { boards: [{ id, title }] } = await (await fetch(`${url}/api/boards`)).json();
  fs.rmSync(path.join(dir, 'boards'), { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, 'boards'), 'not a folder');
  const res = await fetch(`${url}/api/boards/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Perdido' }) });
  assert.equal(res.status, 500);
  assert.equal((await (await fetch(`${url}/api/boards/${id}`)).json()).board.title, title);
  own.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a board is read by id and an unknown id gives 404', async () => {
  const { boards } = await (await fetch(`${base}/api/boards`)).json();
  const res = await fetch(`${base}/api/boards/${boards[0].id}`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).board.id, boards[0].id);
  assert.equal((await fetch(`${base}/api/boards/does-not-exist`)).status, 404);
});

test('the page is served at the root', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /Atalaya/);
});

test('the instructions for AI agents are never served', async () => {
  for (const url of ['/AGENTS.md', '/docs/ia/markdown-format.md', '/docs/ia/', '/docs/', '/mcp/atalaya-mcp.js', '/core/server.js']) {
    assert.equal((await fetch(`${base}${url}`)).status, 404, url);
  }
});

test('a request with a non-local Host is refused', async () => {
  const http = require('node:http');
  const status = await new Promise((ok) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/boards', headers: { host: 'evil.example' } }, (res) => ok(res.statusCode));
  });
  assert.equal(status, 403);
});

test('a data folder inside a git repo that does not ignore it is versionable', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-git-'));
  const free = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-free-'));
  try {
    spawnSync('git', ['init', '-q'], { cwd: repo });
    assert.equal(isVersionable(path.join(repo, 'data')), true);
    assert.equal(isVersionable(free), false);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(free, { recursive: true, force: true });
  }
});

test('started from the command line, the extensions get the exports of the core', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-main-'));
  const { spawn } = require('node:child_process');
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'core', 'server.js'), '--port', '0', '--data', data]);
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  try {
    await new Promise((ok, fail) => {
      child.stdout.on('data', (chunk) => String(chunk).includes('Atalaya:') && ok());
      child.on('exit', () => fail(new Error(stderr)));
    });
    assert.equal(stderr, '');
  } finally {
    child.kill();
    await new Promise((ok) => (child.exitCode === null ? child.on('exit', ok) : ok()));
    fs.rmSync(data, { recursive: true, force: true });
  }
});
