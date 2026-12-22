'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const { createServer } = require('../core/server.js');

// Ana y Luis comparten un tablero por una carpeta temporal; el MCP habla con el servidor de Luis.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-mcp-conflicts-'));
const folder = path.join(root, 'shared');
const people = {};
const pending = new Map();
let clock = Date.now();
let nextId = 1;
let mcp;
let anaBoard;
let luisBoard;

async function start(id, name, host) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name, color: id === 'ana' ? '#cc3333' : '#2f9e44' } }));
  const server = createServer(dir, { timers: false, now: () => new Date(clock), services: { hostname: host } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  people[id] = { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function api(who, method, url, body) {
  const res = await fetch(`${people[who].base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return res.json();
}

async function sync(...who) {
  for (const w of who) await people[w].server.runTasks('share');
}

function rpc(method, params) {
  const id = nextId++;
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((ok) => pending.set(id, ok));
}

async function call(name, args) {
  const { result } = await rpc('tools/call', { name, arguments: args });
  return { isError: result.isError === true, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
}

async function newSharedBoard(who) {
  const { board } = await api(who, 'POST', '/api/boards', { title: 'Compartido' });
  await api(who, 'PUT', `/api/boards/${board.id}/extensions`, { share: {} });
  return board.id;
}

const cardOf = async (who, board, id) => (await api(who, 'GET', `/api/boards/${board}`)).board.cards.find((c) => c.id === id);

before(async () => {
  fs.mkdirSync(folder);
  await start('ana', 'Ana', 'pc1');
  await start('luis', 'Luis', 'pc2');
  anaBoard = await newSharedBoard('ana');
  await api('ana', 'POST', `/api/boards/${anaBoard}/ext/share/start`, { folder });
  luisBoard = await newSharedBoard('luis');
  await api('luis', 'POST', `/api/boards/${luisBoard}/ext/share/join`, { folder, invite: (await api('ana', 'GET', `/api/boards/${anaBoard}/ext/share/invite`)).code });
  mcp = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js')], { env: { ...process.env, ATALAYA_URL: people.luis.base } });
  readline.createInterface({ input: mcp.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    pending.get(msg.id)?.(msg);
  });
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
});

after(() => {
  mcp.kill();
  for (const p of Object.values(people)) p.server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('the MCP shows a clash on a shared board and resolve_conflict clears it on both computers', async () => {
  const created = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Choque' })).card;
  await sync('luis');
  const seen = await cardOf('luis', luisBoard, created.id);
  clock += 1000;
  await api('ana', 'PATCH', `/api/boards/${anaBoard}/cards/${created.id}`, { priority: 'high', version: created.version });
  clock += 1;
  await api('luis', 'PATCH', `/api/boards/${luisBoard}/cards/${created.id}`, { priority: 'low', version: seen.version });
  await sync('ana', 'luis');

  const { card } = (await call('get_card', { board: luisBoard, card: created.id })).data;
  assert.deepEqual(card.conflicts.priority.values.map((v) => [v.by, v.value]), [['ana', 'high'], ['luis', 'low']]);
  const listed = (await call('search_cards', { board: luisBoard })).data.cards;
  assert.deepEqual(listed.find((c) => c.id === created.id).conflicts, ['priority']);
  assert.ok(listed.filter((c) => c.id !== created.id).every((c) => c.conflicts === undefined), 'cards without a clash carry nothing');

  const { tools } = (await rpc('tools/list')).result;
  assert.deepEqual(tools.find((t) => t.name === 'resolve_conflict').inputSchema.required, ['board', 'card', 'field']);
  assert.match((await call('resolve_conflict', { board: luisBoard, card: created.id, field: 'priority', value: 'medium' })).text, /^400/);
  const resolved = await call('resolve_conflict', { board: luisBoard, card: created.id, field: 'priority', value: 'high' });
  assert.equal(resolved.isError, false, resolved.text);
  assert.deepEqual([resolved.data.card.priority, resolved.data.card.conflicts], ['high', {}]);
  assert.equal((await call('search_cards', { board: luisBoard })).data.cards.find((c) => c.id === created.id).conflicts, undefined);
  await sync('ana');
  const ana = await cardOf('ana', anaBoard, created.id);
  assert.deepEqual([ana.priority, ana.conflicts], ['high', {}]);
});

test('resolve_conflict with field deleted dismisses the warning of a card brought back after being deleted', async () => {
  const created = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Borrada' })).card;
  await sync('luis');
  const seen = await cardOf('luis', luisBoard, created.id);
  clock += 1000;
  await api('ana', 'DELETE', `/api/boards/${anaBoard}/cards/${created.id}`, { version: created.version });
  clock += 1000;
  await api('luis', 'PATCH', `/api/boards/${luisBoard}/cards/${created.id}`, { title: 'Borrada pero editada', version: seen.version });
  await sync('ana', 'luis');
  assert.equal((await call('get_card', { board: luisBoard, card: created.id })).data.card.conflicts.deleted.by, 'ana');
  assert.equal((await call('resolve_conflict', { board: luisBoard, card: created.id, field: 'deleted' })).isError, false);
  await sync('ana');
  assert.deepEqual((await cardOf('ana', anaBoard, created.id)).conflicts, {});
  assert.match((await call('resolve_conflict', { board: luisBoard, card: created.id, field: 'deleted' })).text, /^409/, 'nothing left to resolve');
});
