'use strict';
// La clave de la API (app/key.js): quién llega a los tableros y quién no.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { createServer } = require('../core/server.js');
const { HEADER, createTickets, ensureKey, keyOf, linkTo, nonceFor, proofOf, readKey } = require('../app/key.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-key-'));
const dataDir = path.join(root, 'data');
const MCP = path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js');
const json = { 'content-type': 'application/json' };
const opened = [];
let key;
let server;
let base;
let board;

const call = async (method, url, { body, headers = {} } = {}) => {
  const res = await fetch(`${base}${url}`, { method, headers: { ...json, ...headers }, ...(method !== 'GET' && { body: JSON.stringify(body ?? {}) }) });
  return { status: res.status, body: await res.json() };
};
// Sin esperar en este proceso: el servidor está en él.
const mcp = (url, calls) => new Promise((ok) => {
  const child = spawn(process.execPath, [MCP], { env: { ...process.env, ATALAYA_URL: url } });
  let out = '';
  child.stdout.on('data', (chunk) => { out += chunk; if (out.split('\n').length > calls.length) child.kill(); });
  child.on('exit', () => ok(out.trim().split('\n').map((line) => JSON.parse(line))));
  child.stdin.write(calls.map(([name, args], i) => `${JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } })}\n`).join(''));
});

before(async () => {
  key = ensureKey(dataDir);
  server = createServer(dataDir, { key, timers: false, onStop: () => {}, openPage: (url, dir) => opened.push([url, dir]), home: root, folders: { desktop: root, startup: root } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  board = (await call('GET', '/api/boards', { headers: { [HEADER]: key } })).body.boards[0].id;
  await call('PUT', `/api/boards/${board}/extensions`, { headers: { [HEADER]: key }, body: { git: {} } });
});
after(() => { server.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

test('the key is made once, and only its owner reads it', () => {
  assert.match(key, /^[\w-]{43}$/);
  assert.equal(ensureKey(dataDir), key);
  if (process.platform !== 'win32') assert.deepEqual([fs.statSync(dataDir).mode & 0o777, fs.statSync(path.join(dataDir, 'key')).mode & 0o777], [0o700, 0o600]);
  const other = path.join(root, 'broken');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'key'), 'corta');
  assert.equal(readKey(other), '');
  assert.equal(ensureKey(other), readKey(other), 'one that is not valid is made again');
});

test('without the key nothing is read, written, installed nor stopped', async () => {
  const routes = [
    ['GET', '/api/boards'], ['GET', `/api/boards/${board}`], ['GET', '/api/me'], ['GET', '/api/prefs'], ['GET', '/api/extensions'], ['GET', '/api/packages'], ['GET', '/api/app/setup'], ['GET', '/api/app/diagnosis'], ['GET', '/api/app/notes'],
    ['POST', '/api/boards'], ['DELETE', `/api/boards/${board}`], ['PUT', `/api/boards/${board}/extensions`], ['POST', `/api/boards/${board}/ext/share/start`], ['POST', '/api/app/extensions'], ['PUT', '/api/app/ai/claude-code'],
    ['PUT', '/api/app/shortcuts/startup'], ['POST', '/api/app/update'], ['POST', '/api/app/stop'], ['POST', '/api/app/uninstall'], ['POST', '/api/app/ticket'], ['GET', '/ext/git/page.js'], ['GET', '/api/nothing'],
  ];
  for (const [method, url] of routes) {
    for (const headers of [{}, { [HEADER]: '' }, { [HEADER]: `${key}x` }, { [HEADER]: 'x'.repeat(43) }]) assert.equal((await call(method, url, { headers })).status, 401, `${method} ${url}`);
    if (!url.startsWith('/ext/')) assert.equal((await call(method, `${url}?key=${key}`)).status, 401, `${method} ${url}: in the address it is only for what cannot carry headers`);
  }
  assert.equal((await call('GET', '/api/boards', { headers: { [HEADER]: key } })).status, 200);
  assert.equal((await fetch(`${base}/ext/git/page.js?key=${key}`)).status, 200);
});

test('without the key it says that it is there, and proves that it has it', async () => {
  const { port } = new URL(base);
  const nonce = nonceFor(port);
  const { status, body } = await call('GET', `/api/app?nonce=${nonce}`);
  assert.deepEqual([status, body.name, body.locked, body.dataDir, body.proof], [200, 'atalaya', true, dataDir, proofOf(key, nonce, [Number(port)])]);
  assert.match(body.proof, /^[0-9a-f]{64}$/);
  assert.equal((await call('GET', `/api/app?nonce=${nonceFor(Number(port) - 1)}`)).body.proof, '', 'it only answers for its own port');
  assert.ok(!JSON.stringify(body).includes(key));
  assert.equal((await call('GET', '/api/app?nonce=x')).body.proof, '');
  assert.equal((await call('GET', '/api/app', { headers: { [HEADER]: key } })).body.locked, undefined);
});

test('a pass gives the key once, and only for a while', async () => {
  const link = await linkTo(base);
  const ticket = link.split('#ticket=')[1];
  assert.equal((await call('POST', '/api/app/key', { body: { ticket: 'x' } })).status, 403);
  assert.deepEqual((await call('POST', '/api/app/key', { body: { ticket } })).body, { key });
  assert.equal((await call('POST', '/api/app/key', { body: { ticket } })).status, 403);
  let now = 0;
  const tickets = createTickets(() => now);
  const [first, second] = [tickets.give(), tickets.give()];
  now = 119000;
  assert.equal(tickets.take(first), true);
  now = 121000;
  assert.equal(tickets.take(second), false);
});

test('a page without the key asks for the browser of the owner, and gets nothing itself', async () => {
  const res = await call('POST', '/api/app/open');
  assert.deepEqual([res.status, res.body], [200, {}]);
  assert.ok(opened[0][0].startsWith(`${base}/#ticket=`));
  assert.equal(opened[0][1], dataDir);
  assert.equal((await call('POST', '/api/app/open')).status, 429, 'nobody fills the screen with windows');
  assert.equal(opened.length, 1);
  assert.equal((await fetch(`${base}/api/app/open`, { method: 'POST' })).status, 415, 'nor another web page');
});

test('without the key, only the last connections stay open', async () => {
  const opened = [];
  for (let i = 0; i < 21; i++) opened.push(await fetch(`${base}/api/events`));
  const ended = (res) => Promise.race([res.text().then(() => true), new Promise((ok) => setTimeout(() => ok(false), 200))]);
  assert.deepEqual([await ended(opened[0]), await ended(opened[1]), await ended(opened[20])], [true, false, false]);
});

test('without the key the events say nothing of the boards, but they answer, so that an older page reloads', async () => {
  const listen = async (url) => {
    const stop = new AbortController();
    const res = await fetch(`${base}${url}`, { signal: stop.signal });
    let text = '';
    const reading = (async () => { for await (const chunk of res.body) text += Buffer.from(chunk); })().catch(() => {});
    return { status: res.status, end: async () => { stop.abort(); await reading; return text; } };
  };
  const [locked, open] = [await listen('/api/events'), await listen(`/api/events?key=${key}`)];
  await call('POST', `/api/boards/${board}/cards`, { headers: { [HEADER]: key }, body: { title: 'Nueva' } });
  await new Promise((ok) => setTimeout(ok, 100));
  assert.equal(locked.status, 200);
  assert.doesNotMatch(await locked.end(), /data:/);
  assert.match(await open.end(), new RegExp(board));
});

test('the MCP server reads the key of the data folder', async () => {
  const [{ result }] = await mcp(base, [['list_boards', {}]]);
  assert.match(result.content[0].text, new RegExp(board));
});

test('what takes the port of Atalaya and says to be it never receives the key', async () => {
  const seen = [];
  const thief = http.createServer((req, res) => {
    seen.push(JSON.stringify([req.url, req.headers]));
    res.writeHead(200, json).end(JSON.stringify({ name: 'atalaya', version: '9.0.0', dataDir, locked: true, canStop: true, proof: 'f'.repeat(64) }));
  });
  await new Promise((ok) => thief.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (thief.address()).port}`;
  try {
    await assert.rejects(keyOf(url), /its key was not sent/);
    await assert.rejects(linkTo(url), /its key was not sent/);
    const [{ result }] = await mcp(url, [['list_boards', {}]]);
    assert.match(result.content[0].text, /its key was not sent/);
    await assert.rejects(keyOf(url, { readFrom: () => '' }), /another account/);
    assert.ok(seen.length >= 4 && !seen.join().includes(key));
  } finally { thief.close(); thief.closeAllConnections(); }
});

test('what takes the port and passes the question on to the real Atalaya, in another port, does not receive the key either', async () => {
  const seen = [];
  const thief = http.createServer(async (req, res) => {
    seen.push(JSON.stringify(req.headers));
    const answer = await fetch(`${base}${req.url}`, { headers: { connection: 'close' } });
    res.writeHead(answer.status, json).end(await answer.text());
  });
  await new Promise((ok) => thief.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (thief.address()).port}`;
  try {
    await assert.rejects(linkTo(url), /its key was not sent/);
    const [{ result }] = await mcp(url, [['list_boards', {}]]);
    assert.match(result.content[0].text, /its key was not sent/);
    assert.ok(seen.length >= 2 && !seen.join().includes(key));
  } finally { thief.close(); thief.closeAllConnections(); }
});

test('in a container it also answers for the port it has outside', async () => {
  const other = createServer(dataDir, { key, timers: false, container: 'atalaya-x', publicPort: 6441, home: root });
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const nonce = nonceFor(6441);
    const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (other.address()).port}`;
    assert.equal((await (await fetch(`${url}/api/app?nonce=${nonce}`)).json()).proof, proofOf(key, nonce, [6441]));
    assert.equal(await keyOf(url), key);
  } finally { await new Promise((ok) => other.close(ok)); }
});

test('from the command line it writes an address to open the page, or says that Atalaya is not running', async () => {
  const run = (url) => new Promise((ok) => { execFile(process.execPath, [path.join(__dirname, '..', 'app', 'key.js'), '--url', url], (e, out, err) => ok(`${out}${err}`)); });
  assert.ok((await run(base)).startsWith(`${base}/#ticket=`));
  const closed = http.createServer();
  await new Promise((ok) => closed.listen(0, '127.0.0.1', ok));
  const { port } = /** @type {import('node:net').AddressInfo} */ (closed.address());
  await new Promise((ok) => closed.close(ok));
  assert.match(await run(`http://127.0.0.1:${port}`), /Atalaya is not running/);
});
