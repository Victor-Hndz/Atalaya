'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { MARK, createVault } = require('../../app/protect.js');
const { readCode } = require('./seal.js');
const { identityOf } = require('./sign.js');

// Las claves de un tablero compartido, protegidas con la cuenta del sistema. Cada cuenta es un almacén distinto; down, que ahora no contesta.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-keys-'));
const folder = path.join(root, 'shared');
const running = {};
let clock = Date.now();
function account() {
  const kept = new Map();
  const store = { how: 'windows', down: false, put: (id, key) => { kept.set(id, key); return 'caja'; }, get: (id) => { if (store.down) throw new Error('no answer'); return kept.get(id) ?? ''; }, drop: () => {} };
  return store;
}

/** @param {string} id @param {string} name @param {{ dir?: string, store: any }} options */
async function start(id, name, { dir = path.join(root, id), store }) {
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'config.json'))) fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name, color: '#cc3333' } }));
  const server = createServer(dir, { timers: false, now: () => new Date(clock), vault: createVault(dir, { store, now: () => clock }), services: { hostname: `pc-${id}`, places: async () => [] } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  running[id] = { dir, server, base: `http://127.0.0.1:${server.address().port}` };
}
const stop = (id) => new Promise((ok) => { running[id].server.close(ok); delete running[id]; });
async function api(who, method, url, body) {
  const res = await fetch(`${running[who].base}/api/${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const sync = async (...who) => { for (const w of who) await running[w].server.runTasks('share'); };
const read = async (who, url) => (await api(who, 'GET', url)).body;
const titles = async (who, url) => (await read(who, url)).board.cards.map((c) => c.title).sort();
const keysOf = async (who) => (await read(who, 'app/diagnosis')).checks.map((c) => c.id).find((id) => id.startsWith('dKeys'));
// Con qué firmará al arrancar otra vez: lo que hay en el disco, no lo que recuerda este proceso.
const savedPrint = (dir, store) => identityOf(JSON.parse(createVault(dir, { store }).read(path.join(dir, 'ext', 'share', 'identity.json')))).print;
const quiet = async (work) => {
  const { error } = console;
  console.error = () => {};
  try { return await work(); } finally { console.error = error; }
};
async function boardOf(who) {
  const { id } = (await api(who, 'POST', 'boards', { title: 'Claves' })).body.board;
  await api(who, 'PUT', `boards/${id}/extensions`, { share: {} });
  return `boards/${id}`;
}

const cuenta = { ana: account(), luis: account() };
let ana = '';
let luis = '';
let code = '';
let id = '';

before(async () => {
  fs.mkdirSync(folder);
  await start('ana', 'Ana', { store: cuenta.ana });
  await start('luis', 'Luis', { store: cuenta.luis });
  assert.equal(await keysOf('ana'), undefined, 'without keys there is nothing to say');
  ana = await boardOf('ana');
  await api('ana', 'POST', `${ana}/cards`, { title: 'Una' });
  ({ id } = (await api('ana', 'POST', `${ana}/ext/share/start`, { folder })).body.share);
  ({ code } = (await api('ana', 'GET', `${ana}/ext/share/invite`)).body);
  luis = await boardOf('luis');
  assert.equal((await api('luis', 'POST', `${luis}/ext/share/join`, { folder, invite: code })).status, 200);
});
after(async () => {
  await Promise.all(Object.keys(running).map(stop));
  fs.rmSync(root, { recursive: true, force: true });
});

test('the keys are not readable in the data folder, and everything goes on after starting again', async () => {
  const { key } = readCode(code);
  const { dir } = running.ana;
  const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => path.join(d.parentPath, d.name));
  assert.deepEqual(files.filter((file) => fs.readFileSync(file, 'utf8').includes(key)), []);
  for (const name of [path.join(id, 'key'), 'identity.json']) assert.ok(fs.readFileSync(path.join(dir, 'ext', 'share', name), 'utf8').startsWith(MARK), name);
  const { print } = (await read('ana', ana)).views.share;
  await stop('ana');
  await start('ana', 'Ana', { store: cuenta.ana });
  const { share } = (await read('ana', ana)).views;
  assert.deepEqual([share.locked, share.print, savedPrint(dir, cuenta.ana), await keysOf('ana')], [false, print, print, 'dKeys']);
});

test('if the system takes a while to open them, nothing is lost: it is tried again, and what was created meanwhile is sent', async () => {
  const { print } = (await read('ana', ana)).views.share;
  await stop('ana');
  cuenta.ana.down = true;
  await quiet(async () => {
    await start('ana', 'Ana', { store: cuenta.ana });
    const { share } = (await read('ana', ana)).views;
    assert.deepEqual([share.locked, await keysOf('ana')], [true, 'dKeysClosed']);
    assert.equal((await api('ana', 'POST', `${ana}/cards`, { title: 'Mientras' })).status, 201);
    assert.equal((await api('ana', 'POST', `${ana}/ext/share/unlock`, { invite: code })).status, 503, 'the ones it has are not replaced');
  });
  cuenta.ana.down = false;
  clock += 61000;
  await sync('ana', 'luis');
  const { share } = (await read('ana', ana)).views;
  assert.deepEqual([share.locked, share.print], [false, print]);
  assert.deepEqual([await titles('ana', ana), await titles('luis', luis)], [['Mientras', 'Una'], ['Mientras', 'Una']]);
  assert.deepEqual(fs.readdirSync(path.join(running.ana.dir, 'ext', 'share')).filter((name) => name.includes('-lost-')), []);
});

test('on a board with permissions, nothing is signed with a key that nobody knows', async () => {
  const url = await boardOf('ana');
  const { id: shared } = (await api('ana', 'POST', `${url}/ext/share/start`, { folder, roles: true })).body.share;
  const invite = (await api('ana', 'GET', `${url}/ext/share/invite`)).body.code;
  const dir = path.join(root, 'sin-firma');
  fs.cpSync(running.ana.dir, dir, { recursive: true });
  const file = path.join(dir, 'ext', 'share', 'identity.json');
  fs.writeFileSync(file, `${MARK}${Buffer.alloc(60).toString('base64url')}`);
  const written = () => fs.readdirSync(path.join(folder, shared)).map((name) => fs.readFileSync(path.join(folder, shared, name), 'utf8'));
  await stop('ana');
  const before = written();
  await start('ana', 'Ana', { dir, store: cuenta.ana });
  assert.equal((await read('ana', url)).views.share.locked, true);
  await sync('ana');
  assert.deepEqual(written(), before);
  assert.equal((await api('ana', 'POST', `${url}/ext/share/unlock`, { invite })).status, 200);
  assert.deepEqual((({ locked, role }) => [locked, role])((await read('ana', url)).views.share), [false, ''], 'it is a new person, until an owner says otherwise');
  await stop('ana');
  await start('ana', 'Ana', { store: cuenta.ana });
});

test('a copy of the data folder with another account does not open the shared folder; the invitation does', async () => {
  const { print } = (await read('ana', ana)).views.share;
  const dir = path.join(root, 'copia');
  await stop('ana');
  fs.cpSync(path.join(root, 'ana'), dir, { recursive: true });
  const written = () => fs.readdirSync(path.join(folder, id)).map((name) => fs.readFileSync(path.join(folder, id, name), 'utf8'));
  const before = written();
  const store = account();
  await start('ana', 'Ana', { dir, store });
  assert.deepEqual([(await read('ana', ana)).views.share.locked, await keysOf('ana'), await titles('ana', ana)], [true, 'dKeysClosed', ['Mientras', 'Una']]);
  assert.equal((await api('ana', 'GET', `${ana}/ext/share/invite`)).body.code, '');
  await sync('ana');
  assert.deepEqual(written(), before);

  assert.equal((await api('ana', 'POST', `${ana}/ext/share/unlock`, { invite: code })).status, 200);
  const now = (await read('ana', ana)).views.share;
  assert.equal(now.locked, false);
  assert.notEqual(now.print, print, 'it does not sign as the one before');
  await api('ana', 'POST', `${ana}/cards`, { title: 'Desde el nuevo' });
  await sync('ana', 'luis');
  assert.deepEqual(await titles('luis', luis), ['Desde el nuevo', 'Mientras', 'Una']);
  const signers = (await read('luis', luis)).views.share.signers.map((s) => s.print);
  assert.ok(signers.includes(print) && signers.includes(now.print));
  assert.deepEqual([savedPrint(dir, store), await keysOf('ana')], [now.print, 'dKeys'], 'it goes on signing with the new one');
});
