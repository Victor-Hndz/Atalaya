'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const J = require('./journal.js');
const { boxOf, readCode, codeOf } = require('./seal.js');
const { PRINT, printOf, identityOf, signLine, checkLine, whoWrote } = require('./sign.js');

// Ana y Luis comparten un tablero; Eva tiene la invitación y la carpeta, y escribe en ella lo que quiere sin pasar por Atalaya.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-sign-'));
const folder = path.join(root, 'shared');
const people = {};
let clock = Date.now();

async function start(id, name) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name, color: '#cc3333' } }));
  const server = createServer(dir, { timers: false, now: () => new Date(clock), services: { hostname: `pc-${id}`, places: async () => [] } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  people[id] = { dir, server, base: `http://127.0.0.1:${server.address().port}` };
}
const stop = (id) => new Promise((ok) => people[id].server.close(ok));
async function api(who, method, url, body) {
  const res = await fetch(`${people[who].base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const sync = async (...who) => { for (const w of who) await people[w].server.runTasks('share'); };
const shareOf = async (who, url) => (await api(who, 'GET', url)).body.views.share;
const statesOf = async (who, url) => (await shareOf(who, url)).signers.map((s) => `${s.name} ${s.state}${s.broken ? ' broken' : ''}`).sort();
const titles = async (who, url) => (await api(who, 'GET', url)).body.board.cards.map((c) => c.title);

async function twoOnABoard(title) {
  const board = async (who) => {
    const { id } = (await api(who, 'POST', '/api/boards', { title })).body.board;
    await api(who, 'PUT', `/api/boards/${id}/extensions`, { share: {} });
    return `/api/boards/${id}`;
  };
  const ana = await board('ana');
  await api('ana', 'POST', `${ana}/cards`, { title: 'Una' });
  const { id } = (await api('ana', 'POST', `${ana}/ext/share/start`, { folder })).body.share;
  const { code } = (await api('ana', 'GET', `${ana}/ext/share/invite`)).body;
  const luis = await board('luis');
  assert.equal((await api('luis', 'POST', `${luis}/ext/share/join`, { folder, invite: code })).status, 200);
  await sync('ana');
  assert.ok((await statesOf('ana', ana)).some((x) => x.startsWith('Luis')), 'whoever joins is seen before writing anything');
  await api('luis', 'POST', `${luis}/cards`, { title: 'Dos' });
  await sync('ana', 'luis');
  const { key } = readCode(code);
  const box = boxOf(id, key);
  const node = (who) => box.node(who, `pc-${who}`);
  const fileOf = (name) => path.join(folder, id, `journal-${name}.jsonl`);
  const read = (name) => fs.readFileSync(fileOf(name), 'utf8').split('\n').filter(Boolean).map((l) => box.open('journal', JSON.parse(l)));
  const put = (name, ...entries) => fs.appendFileSync(fileOf(name), entries.map((e) => `${JSON.stringify(box.seal('journal', e))}\n`).join(''));
  const hlc = (who, n = 0) => `${new Date(++clock).toISOString()}/000${n}/${node(who)}`;
  const rename = (value, more = {}) => ({ v: 1, by: 'ana', person: { name: 'Ana', color: '#cc3333' }, ops: [{ op: 'set', kind: 'board', id: null, field: 'title', value }], ...more });
  return { ana, luis, id, code, box, node, read, put, hlc, rename };
}

before(async () => {
  fs.mkdirSync(folder);
  await start('ana', 'Ana');
  await start('luis', 'Luis');
});
after(async () => {
  await Promise.all(Object.keys(people).map(stop));
  fs.rmSync(root, { recursive: true, force: true });
});

test('a key signs a line of one board, and any change in it shows', () => {
  const me = identityOf(null);
  assert.match(me.print, PRINT);
  assert.equal(identityOf(me.jwk).print, me.print, 'the same one from what was saved');
  assert.notEqual(identityOf({ ...me.jwk, d: 'x' }).print, me.print);
  const one = signLine('b1', { hlc: 'a/0/n', by: 'ana', ops: [{ 1: 2, ñ: '\ud800', __proto__: null }] }, me);
  const two = signLine('b1', { hlc: 'b/0/n', by: 'ana', ops: [] }, me, one);
  assert.deepEqual([one, two].map((e) => checkLine('b1', JSON.parse(JSON.stringify(e)))), [me.print, me.print]);
  assert.deepEqual([one.n, two.n, one.prev], [1, 2, '']);
  assert.equal(checkLine('b2', one), 'invalid', 'copied to another board');
  for (const change of [{ by: 'eva' }, { hlc: 'c/0/n' }, { n: 3 }, { prev: 'x' }, { ops: [1] }, { more: 1 }, { pub: identityOf(null).pub }, { pub: 7 }, { pub: '!' }, { sig: '' }, { sig: undefined }, { n: 0 }]) assert.equal(checkLine('b1', { ...two, ...change }), 'invalid', JSON.stringify(change));
  const { sig, pub, n, prev, ...bare } = two;
  assert.equal(checkLine('b1', bare), 'unsigned');
  assert.equal(new Set(Array.from({ length: 50 }, () => printOf(identityOf(null).pub))).size, 50);
});

test('the invitation carries who invites, and an earlier version still reads it', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  const key = 'k'.repeat(43);
  const { print } = identityOf(null);
  assert.deepEqual(readCode(`Código: ${codeOf(id, key, print)}\n\nEl tablero`), { id, key, print, owner: '' });
  assert.deepEqual(readCode(codeOf(id, key)), { id, key, print: '', owner: '' });
  assert.deepEqual(readCode(`${codeOf(id, key)}: gracias`), { id, key, print: '', owner: '' });
  const old = /atalaya:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):([\w-]{43})(?![\w-])/;
  assert.deepEqual(old.exec(codeOf(id, key, print)).slice(1), [id, key]);
});

test('two entries with the same clock and different content give the same board in any order', () => {
  const entry = (value) => ({ v: 1, hlc: '2026-12-27T10:00:00.000Z/0000/ana-pc', by: 'ana', ops: [{ op: 'set', kind: 'board', id: null, field: 'title', value }] });
  const [a, b, c] = ['De Ana', 'Falso', 'Otro'].map(entry);
  const all = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]].map((order) => J.materialize(J.replay(order)).board.title);
  assert.equal(new Set(all).size, 1, all.join());
});

test('who invites is confirmed from the start; the others, when their code is compared, on all the boards at once', async () => {
  const b = await twoOnABoard('Primero');
  assert.deepEqual(await statesOf('luis', b.luis), ['Ana confirmed', 'Luis me']);
  assert.deepEqual(await statesOf('ana', b.ana), ['Ana me', 'Luis unconfirmed']);
  const { signers, print: mine } = await shareOf('ana', b.ana);
  const luis = signers.find((s) => s.by === 'luis').print;
  assert.equal(luis, (await shareOf('luis', b.luis)).print, 'both see the same code');
  const confirm = (print, ok) => api('ana', 'POST', `${b.ana}/ext/share/confirm`, { print, ok });
  assert.deepEqual([(await confirm('0000000000000000')).status, (await confirm({})).status, (await confirm(mine)).status], [404, 404, 409]);
  assert.equal((await confirm(luis)).status, 200);
  const other = await twoOnABoard('Segundo');
  assert.deepEqual(await statesOf('ana', other.ana), ['Ana me', 'Luis confirmed']);
  await stop('ana');
  await start('ana', 'Ana');
  assert.deepEqual(await statesOf('ana', b.ana), ['Ana me', 'Luis confirmed'], 'after a restart too');
  assert.equal((await api('ana', 'POST', `${b.ana}/cards`, { title: 'Tres' })).status, 201);
  await sync('luis');
  assert.deepEqual(await statesOf('luis', b.luis), ['Ana confirmed', 'Luis me'], 'the chain goes on after a restart');
  const { entries } = (await api('luis', 'GET', `${b.luis}/history`)).body;
  assert.deepEqual([entries[0].by, entries[0].signs], ['ana', [mine]]);
  await confirm(luis, false);
  assert.deepEqual(await statesOf('ana', other.ana), ['Ana me', 'Luis unconfirmed']);
  // Ni la clave privada ni lo confirmado salen a la carpeta, al tablero ni a su copia.
  const secret = JSON.parse(fs.readFileSync(path.join(people.ana.dir, 'ext', 'share', 'identity.json'), 'utf8')).d;
  const out = JSON.stringify([b.read(b.node('ana')), (await api('ana', 'GET', b.ana)).body]) + await (await fetch(`${people.ana.base}${b.ana}/export?format=json`)).text();
  assert.ok(secret.length > 40 && !out.includes(secret));
});

test('nobody can pass for another one: each way of trying it shows on every computer', async () => {
  const eva = identityOf(null);
  const tries = {
    'signing as Ana with another key': (b) => [signLine(b.id, b.rename('Falso', { hlc: b.hlc('ana') }), eva)],
    'without a signature, from a computer that already signed': (b) => [b.rename('Falso', { hlc: b.hlc('ana') })],
    'with the signature of something else': (b) => [{ ...b.read(b.node('ana')).at(-1), ...b.rename('Falso', { hlc: b.hlc('ana') }) }],
    'changing a line of Ana that had already arrived': (b) => [{ ...b.read(b.node('ana'))[0], ...b.rename('Falso') }],
    'with a line of Ana from another board': (b, line) => [{ ...line, hlc: b.hlc('ana') }],
  };
  const elsewhere = await twoOnABoard('De otro sitio');
  await api('ana', 'PATCH', elsewhere.ana, { title: 'Falso' });
  const line = elsewhere.read(elsewhere.node('ana')).at(-1);
  for (const [name, forge] of Object.entries(tries)) {
    const b = await twoOnABoard(name);
    b.put('eva', ...forge(b, line));
    await sync('luis', 'ana', 'luis');
    for (const [who, url] of [['luis', b.luis], ['ana', b.ana]]) assert.ok((await statesOf(who, url)).includes('Ana invalid'), `${who}: ${name}: ${await statesOf(who, url)}`);
    assert.equal((await api('ana', 'GET', b.ana)).body.board.title, (await api('luis', 'GET', b.luis)).body.board.title, `${name}: the same board`);
  }
});

test('a member who signs with their own key as somebody else, or changes their name to that of another, is not taken for them', async () => {
  const b = await twoOnABoard('Nombres');
  const eva = identityOf(null);
  const first = signLine(b.id, { ...b.rename('De Eva'), hlc: b.hlc('eva'), by: 'eva', person: { name: 'Eva', color: '' } }, eva);
  b.put('eva', first);
  await sync('luis');
  assert.equal((await api('luis', 'POST', `${b.luis}/ext/share/confirm`, { print: eva.print })).status, 200);
  const second = signLine(b.id, { ...b.rename('Otra'), hlc: b.hlc('eva'), by: 'eva', person: { name: 'Ana', color: '' } }, eva, first);
  b.put('eva', second);
  await sync('luis');
  const row = (await shareOf('luis', b.luis)).signers.find((s) => s.print === eva.print);
  assert.deepEqual([row.name, row.was, row.state], ['Ana', 'Eva', 'confirmed'], 'the name it was confirmed with is there');
  b.put('eva', signLine(b.id, { ...b.rename('Falso'), hlc: b.hlc('eva') }, eva, second));
  await sync('luis');
  assert.ok((await statesOf('luis', b.luis)).includes('Ana invalid'));
  const { entries } = (await api('luis', 'GET', `${b.luis}/history`)).body;
  assert.deepEqual([entries[0].by, entries[0].signs], ['ana', ['invalid']], 'and so does the change in the history');
});

test('a line that is repeated counts once, and one that is missing shows', async () => {
  const b = await twoOnABoard('Falta una');
  for (const title of ['A', 'B']) await api('ana', 'POST', `${b.ana}/cards`, { title });
  const own = b.read(b.node('ana'));
  b.put('eva', own[0], own[1]);
  await sync('luis');
  assert.deepEqual(await statesOf('luis', b.luis), ['Ana confirmed', 'Luis me']);
  const check = (entry) => checkLine(b.id, entry);
  const known = { check, clashes: new Set(), me: '', confirmed: {} };
  assert.equal(whoWrote(own, known).signers[0].broken, false);
  for (const cut of [own.slice(1), own.filter((_, i) => i !== 1)]) assert.equal(whoWrote(cut, known).signers[0].broken, true);
});

test('a computer with an earlier version is shown as not signed, and its later signature does not make its old lines false', async () => {
  const b = await twoOnABoard('Versión anterior');
  const old = { ...b.rename('De Eva'), hlc: b.hlc('eva'), by: 'eva', person: { name: 'Eva', color: '' } };
  b.put('eva', old);
  await sync('luis');
  assert.ok((await statesOf('luis', b.luis)).includes('Eva unsigned'));
  assert.equal((await api('luis', 'GET', b.luis)).body.board.title, 'De Eva', 'the board does not depend on the signature');
  b.put('eva', signLine(b.id, { ...old, hlc: b.hlc('eva') }, identityOf(null)));
  await sync('luis');
  assert.deepEqual((await statesOf('luis', b.luis)).filter((x) => x.startsWith('Eva')), ['Eva unconfirmed']);
});

test('what another person deletes is theirs in the history', async () => {
  const b = await twoOnABoard('Borrar');
  await api('luis', 'DELETE', `${b.luis}/cards/T-1`);
  await sync('ana');
  assert.deepEqual(await titles('ana', b.ana), ['Dos']);
  assert.equal((await api('ana', 'GET', `${b.ana}/history`)).body.entries[0].by, 'luis');
});
