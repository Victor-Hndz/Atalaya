'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { findPlaces, folderName } = require('./places.js');
const { PLAIN, boxOf, codeOf, readCode, newKey } = require('./seal.js');

// Dos personas, cada una con su servidor y su carpeta de datos, y una carpeta compartida como la de OneDrive.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-share-'));
const folder = path.join(root, 'shared');
const people = {};
let clock = Date.now();

// Lo que contesta el equipo de cada prueba, sin mirar las carpetas de verdad.
let places = [];
const shown = [];

async function start(id, name, host) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name, color: id === 'ana' ? '#cc3333' : '#2f9e44' } }));
  const server = createServer(dir, { timers: false, now: () => new Date(clock), services: { hostname: host, places: async () => places, showFolder: (dir) => shown.push(dir) } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  people[id] = { dir, server, base: `http://127.0.0.1:${server.address().port}` };
  return people[id];
}

async function api(who, method, url, body) {
  const res = await fetch(`${people[who].base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

const sync = async (...who) => {
  for (const w of who) await people[w].server.runTasks('share');
};
const read = async (who, id) => (await api(who, 'GET', `/api/boards/${id}`)).body;
const strip = ({ version, updatedAt, updatedBy, ...card }) => card;
const sameCards = (a, b) => assert.deepEqual(a.cards.map(strip).sort((x, y) => x.id.localeCompare(y.id)), b.cards.map(strip).sort((x, y) => x.id.localeCompare(y.id)));

async function newBoard(who, title) {
  const { board } = (await api(who, 'POST', '/api/boards', { title })).body;
  await api(who, 'PUT', `/api/boards/${board.id}/extensions`, { share: {} });
  return board.id;
}

// Lo cifrado, con la clave que guarda un equipo.
const boxFor = (who, id) => boxOf(id, fs.readFileSync(path.join(people[who].dir, 'ext', 'share', id, 'key'), 'utf8'));
const hosts = { ana: 'pc1', luis: 'pc2' };
const journalOf = (who, id, place = folder) => path.join(place, id, `journal-${boxFor(who, id).node(who, hosts[who])}.jsonl`);
const linesOf = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
const entriesOf = (who, id, place) => linesOf(journalOf(who, id, place)).map((line) => boxFor(who, id).open('journal', JSON.parse(line)));
const inviteOf = async (who, board) => (await api(who, 'GET', `/api/boards/${board}/ext/share/invite`)).body.code;
const join = async (who, board, from, fromBoard, place = folder) => api(who, 'POST', `/api/boards/${board}/ext/share/join`, { folder: place, invite: await inviteOf(from, fromBoard) });

let anaBoard;
let luisBoard;

before(async () => {
  fs.mkdirSync(folder);
  await start('ana', 'Ana', 'pc1');
  await start('luis', 'Luis', 'pc2');
  anaBoard = await newBoard('ana', 'Equipo');
  await api('ana', 'POST', `/api/boards/${anaBoard}/epics`, { title: 'Pedidos', groups: [{ code: 'A', title: 'Alta' }] });
  await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Primera', epic: 'E-1', tags: ['web'] });
  await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Segunda' });
  luisBoard = await newBoard('luis', 'Vacío');
});

after(() => {
  for (const p of Object.values(people)) p.server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('sharing a private board dumps its state to the shared folder and marks it shared', async () => {
  assert.equal((await api('ana', 'POST', `/api/boards/${anaBoard}/ext/share/start`, { folder: 'relative/path' })).status, 400);
  assert.equal((await api('ana', 'POST', `/api/boards/${anaBoard}/ext/share/start`, { folder: path.join(root, 'missing') })).status, 400);
  const res = await api('ana', 'POST', `/api/boards/${anaBoard}/ext/share/start`, { folder });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { id } = res.body.share;
  const files = fs.readdirSync(path.join(folder, id)).sort();
  const node = boxFor('ana', id).node('ana', 'pc1');
  assert.match(node, /^[0-9a-f]{16}$/);
  assert.deepEqual(files, [`journal-${node}.jsonl`, `presence-${node}.json`, 'share.json']);
  const [snapshot] = entriesOf('ana', id);
  assert.equal(snapshot.by, 'ana');
  assert.ok(snapshot.ops.some((op) => op.kind === 'card' && op.id === 'T-2' && op.field === 'title' && op.value === 'Segunda'));
  assert.ok(!snapshot.ops.some((op) => op.kind === 'board' && op.field === 'mode'), 'the mode is local');
  assert.ok(!snapshot.ops.some((op) => op.kind === 'extensions' && op.field === 'share'), 'the share settings are local');
  const { board, views } = await read('ana', anaBoard);
  assert.equal(board.mode, 'shared');
  assert.equal(views.share.id, id);
  assert.equal((await api('ana', 'POST', `/api/boards/${anaBoard}/ext/share/start`, { folder })).status, 409);

  // Quien ve la carpeta sin la invitación no lee nada: ni el tablero, ni quién, ni qué equipo.
  const seen = files.map((f) => fs.readFileSync(path.join(folder, id, f), 'utf8')).join('\n') + files.join();
  assert.doesNotMatch(seen, /Equipo|Primera|Pedidos|"ana"|"Ana"|ana-pc1/);
  // Y la clave no sale en el tablero, en su copia, en su historial ni en lo que se registra.
  const key = readCode(await inviteOf('ana', anaBoard)).key;
  for (const where of [board, views, (await api('ana', 'GET', `/api/boards/${anaBoard}/export?format=json`)).body, fs.readFileSync(path.join(people.ana.dir, 'boards', `${anaBoard}.history.jsonl`), 'utf8')]) assert.ok(!JSON.stringify(where).includes(key));
});

test('another person finds the shared boards of a folder and joins one from an empty board', async () => {
  const { boards } = (await api('luis', 'GET', `/api/boards/${luisBoard}/ext/share/folder?path=${encodeURIComponent(folder)}`)).body;
  assert.deepEqual(boards.map((b) => [b.title, b.encrypted, b.by]), [['shared', true, '']], 'only the name of the folder');
  const full = await newBoard('luis', 'Lleno');
  await api('luis', 'POST', `/api/boards/${full}/cards`, { title: 'Mía' });
  assert.equal((await join('luis', full, 'ana', anaBoard)).status, 409);
  const wrong = async (body) => (await api('luis', 'POST', `/api/boards/${luisBoard}/ext/share/join`, { folder, ...body })).body.error;
  assert.match(await wrong({ id: boards[0].id }), /encrypted: join with its invitation/);
  assert.match(await wrong({ invite: 'hola' }), /not an invitation/);
  assert.match(await wrong({ invite: codeOf(boards[0].id, newKey()) }), /does not open that board/);
  assert.match(await wrong({ invite: codeOf(require('node:crypto').randomUUID(), newKey()) }), /not in the folders of this computer yet/);
  const res = await api('luis', 'POST', `/api/boards/${luisBoard}/ext/share/join`, { folder, invite: `Hola, Luis.\n\nCódigo: ${await inviteOf('ana', anaBoard)}\n\nUn saludo.` });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const luis = (await read('luis', luisBoard)).board;
  const ana = (await read('ana', anaBoard)).board;
  assert.equal(luis.title, 'Equipo');
  assert.equal(luis.mode, 'shared');
  assert.deepEqual(luis.columns, ana.columns);
  assert.deepEqual(luis.epics, ana.epics);
  sameCards(luis, ana);
  assert.equal(luis.people.ana.name, 'Ana');
  assert.deepEqual((await read('luis', luisBoard)).views.share.recent, {}, 'what arrives on joining is not marked as recent');
});

test('the synced folders of the computer are offered, a folder is created for the board, and the others find it on their own', async () => {
  const cloud = path.join(root, 'OneDrive - Equipo');
  fs.mkdirSync(path.join(cloud, 'Fotos'), { recursive: true });
  places = [{ name: 'OneDrive - Equipo', path: cloud, ready: true }];
  const id = await newBoard('ana', 'Web: "nueva"?');
  const offered = (await api('ana', 'GET', `/api/boards/${id}/ext/share/places`)).body;
  assert.deepEqual([offered.places, offered.boards, offered.create], [places, [], 'Atalaya - Web nueva']);
  assert.equal((await api('ana', 'POST', `/api/boards/${id}/ext/share/show`, {})).status, 409);
  const { share } = (await api('ana', 'POST', `/api/boards/${id}/ext/share/start`, { folder: cloud, create: true })).body;
  assert.equal(share.folder, path.join(cloud, 'Atalaya - Web nueva'));
  assert.equal((await api('ana', 'POST', `/api/boards/${id}/ext/share/show`, {})).status, 200);
  assert.deepEqual(shown, [share.folder]);

  const mine = await newBoard('luis', 'Otro vacío');
  const list = async (board) => (await api('luis', 'GET', `/api/boards/${board}/ext/share/places`)).body.boards.map((b) => [b.title, b.folder, b.here]);
  assert.deepEqual(await list(mine), [['Atalaya - Web nueva', share.folder, '']]);
  const invite = await inviteOf('ana', id);
  assert.equal((await api('luis', 'POST', `/api/boards/${mine}/ext/share/join`, { invite })).status, 200, 'the invitation is enough: the folder is found');
  assert.deepEqual([(await read('luis', mine)).board.title, (await read('luis', mine)).board.extensions.share.folder], ['Web: "nueva"?', share.folder]);
  const another = await newBoard('luis', 'Uno más');
  assert.deepEqual(await list(another), [['Atalaya - Web nueva', share.folder, mine]]);
  const twice = await api('luis', 'POST', `/api/boards/${another}/ext/share/join`, { invite });
  assert.equal(twice.status, 409, 'two boards of one computer never write the same journal');
  places = [];
});

test('the folders that OneDrive really syncs come from the registry; the one of a closed session is marked', async () => {
  const home = path.join(root, 'casa');
  const [work, site, old] = ['OneDrive - Compañía', path.join('Compañía', 'Ventas - Documentos'), 'OneDrive'].map((d) => path.join(home, d));
  for (const d of [work, site, old, path.join(home, 'Dropbox')]) fs.mkdirSync(d, { recursive: true });
  const query = async (key, value) => `\r\nHKEY_CURRENT_USER\\Software\r\n    ${value}    REG_SZ    ${value === 'UserFolder' ? work : site}\r\n    ${value}    REG_SZ    ${path.join(home, 'borrada')}\r\n`;
  const found = await findPlaces({ home, env: { OneDrive: old, OneDriveCommercial: work }, platform: 'win32', query });
  assert.deepEqual(found.map((p) => [p.name, p.ready]), [['OneDrive - Compañía', true], ['Ventas - Documentos', true], ['OneDrive', false], ['Dropbox', true]]);
  assert.deepEqual(['a/b:c', '  ', 'fin. '].map(folderName), ['Atalaya - a b c', 'Atalaya - board', 'Atalaya - fin']);
});

test('changes travel both ways with their author, and the local copy keeps its own versions', async () => {
  const created = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Tercera', epic: 'E-1' })).body.card;
  await sync('luis');
  const seen = (await read('luis', luisBoard)).board.cards.find((c) => c.id === created.id);
  assert.equal(seen.title, 'Tercera');
  clock += 1000;
  const edited = await api('luis', 'PATCH', `/api/boards/${luisBoard}/cards/${created.id}`, { title: 'Tercera (Luis)', tags: ['api'], version: seen.version });
  assert.equal(edited.status, 200);
  await sync('ana');
  const { board, views } = await read('ana', anaBoard);
  const card = board.cards.find((c) => c.id === created.id);
  assert.deepEqual([card.title, card.tags, card.updatedBy, card.version], ['Tercera (Luis)', ['api'], 'luis', created.version + 1]);
  assert.equal(views.share.recent[created.id].by, 'luis', 'changes from others are marked for a while');
  const last = async () => (await api('ana', 'GET', `/api/boards/${anaBoard}/history?limit=1`)).body.entries[0];
  const entry = await last();
  assert.deepEqual([entry.via, entry.by, entry.foreign, entry.with], ['share', 'luis', true, undefined]);
  // Con qué IA lo hizo viaja también; lo que se inventara otro equipo se limpia aquí.
  for (const [client, seenAs] of [['Claude%20Code', 'Claude Code'], ['', undefined]]) {
    clock += 1000;
    const { version } = (await read('luis', luisBoard)).board.cards.find((c) => c.id === created.id);
    await fetch(`${people.luis.base}/api/boards/${luisBoard}/cards/${created.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-atalaya-client': client }, body: JSON.stringify({ priority: client ? 'high' : 'low', version }) });
    assert.equal(entriesOf('luis', views.share.id).at(-1).with, seenAs);
    await sync('ana');
    assert.deepEqual([(await last()).by, (await last()).with], ['luis', seenAs]);
  }
  assert.equal((await api('ana', 'PATCH', `/api/boards/${anaBoard}/cards/${created.id}`, { title: 'x', version: created.version })).status, 409, 'an editor with the old version gets 409 as usual');
});

test('editing the same field at the same time ends with the same board everywhere: the last change by clock wins', async () => {
  const ana = (await read('ana', anaBoard)).board;
  const t1 = ana.cards.find((c) => c.id === 'T-1');
  const luisT1 = (await read('luis', luisBoard)).board.cards.find((c) => c.id === 'T-1');
  clock += 1000;
  await api('luis', 'PATCH', `/api/boards/${luisBoard}/cards/T-1`, { title: 'De Luis', tags: [...luisT1.tags, 'luis'], version: luisT1.version });
  await api('ana', 'PATCH', `/api/boards/${anaBoard}/cards/T-1`, { title: 'De Ana', tags: [...t1.tags, 'ana'], priority: 'high', version: t1.version });
  const a = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Nueva de Ana' })).body.card;
  const l = (await api('luis', 'POST', `/api/boards/${luisBoard}/cards`, { title: 'Nueva de Luis' })).body.card;
  assert.equal(a.id, l.id, 'both took the same free id');
  await sync('ana', 'luis', 'ana');
  const [anaNow, luisNow] = [(await read('ana', anaBoard)).board, (await read('luis', luisBoard)).board];
  sameCards(anaNow, luisNow);
  const merged = anaNow.cards.find((c) => c.id === 'T-1');
  const { id } = (await read('ana', anaBoard)).views.share;
  const order = ['ana', 'luis'].sort((x, y) => (boxFor(x, id).node(x, hosts[x]) < boxFor(y, id).node(y, hosts[y]) ? -1 : 1));
  assert.equal(merged.title, { ana: 'De Ana', luis: 'De Luis' }[order[1]], 'same time: the node id breaks the tie');
  assert.equal(merged.priority, 'high', 'other fields of the other change are kept');
  assert.deepEqual(merged.tags, ['web', ...order], 'adds from both sides are kept, in clock order');
  assert.deepEqual(anaNow.cards.filter((c) => c.title.startsWith('Nueva de')).map((c) => c.title).sort(), ['Nueva de Ana', 'Nueva de Luis'], 'both new cards are kept');
  assert.equal(new Set(anaNow.cards.map((c) => c.id)).size, anaNow.cards.length);
});

const cardOf = async (who, board, id) => (await read(who, board)).board.cards.find((c) => c.id === id);
const lastEntry = (id) => entriesOf('ana', id).at(-1);

test('a real clash is marked on both sides with both values, the rest merges, and resolving it clears the mark everywhere', async () => {
  const created = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Choque', description: 'uno\ndos\ntres' })).body.card;
  await sync('luis');
  const seen = await cardOf('luis', luisBoard, created.id);
  clock += 1000;
  await api('ana', 'PATCH', `/api/boards/${anaBoard}/cards/${created.id}`, { priority: 'high', description: 'UNO\ndos\ntres', version: created.version });
  clock += 1;
  await api('luis', 'PATCH', `/api/boards/${luisBoard}/cards/${created.id}`, { priority: 'low', description: 'uno\ndos\nTRES', version: seen.version });
  await sync('ana', 'luis');
  const [ana, luis] = [await cardOf('ana', anaBoard, created.id), await cardOf('luis', luisBoard, created.id)];
  assert.deepEqual(strip(ana), strip(luis));
  assert.equal(ana.description, 'UNO\ndos\nTRES', 'different lines of a long text merge');
  assert.equal(ana.priority, 'low');
  assert.deepEqual(Object.keys(ana.conflicts), ['priority']);
  assert.deepEqual(ana.conflicts.priority.values.map((v) => [v.by, v.value]), [['ana', 'high'], ['luis', 'low']]);

  assert.equal((await api('luis', 'POST', `/api/boards/${luisBoard}/ext/share/resolve`, { card: created.id, field: 'title' })).status, 409, 'no conflict there');
  assert.equal((await api('luis', 'POST', `/api/boards/${luisBoard}/ext/share/resolve`, { card: created.id, field: 'priority', value: 'medium' })).status, 400, 'only one of the values');
  const res = await api('luis', 'POST', `/api/boards/${luisBoard}/ext/share/resolve`, { card: created.id, field: 'priority', value: 'high' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual([res.body.card.priority, res.body.card.conflicts], ['high', {}]);
  await sync('ana');
  const solved = await cardOf('ana', anaBoard, created.id);
  assert.deepEqual([solved.priority, solved.conflicts, solved.updatedBy], ['high', {}, 'luis']);
  const write = await api('ana', 'PATCH', `/api/boards/${anaBoard}/cards/${created.id}`, { conflicts: {}, title: 'Choque resuelto', version: solved.version });
  assert.equal(write.status, 200);
  assert.ok(!lastEntry((await read('ana', anaBoard)).views.share.id).ops.some((op) => op.field === 'conflicts'), 'the mark is never written by a client nor journaled');
});

test('deleting a card while another edits it brings it back with a warning, which can be dismissed', async () => {
  const created = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Borrada' })).body.card;
  await sync('luis');
  const seen = await cardOf('luis', luisBoard, created.id);
  clock += 1000;
  await api('ana', 'DELETE', `/api/boards/${anaBoard}/cards/${created.id}`, { version: created.version });
  clock += 1000;
  await api('luis', 'PATCH', `/api/boards/${luisBoard}/cards/${created.id}`, { title: 'Borrada pero editada', version: seen.version });
  await sync('ana', 'luis');
  const back = await cardOf('ana', anaBoard, created.id);
  assert.equal(back.title, 'Borrada pero editada');
  assert.equal(back.conflicts.deleted.by, 'ana');
  assert.deepEqual((await cardOf('luis', luisBoard, created.id)).conflicts, back.conflicts);
  assert.equal((await api('ana', 'POST', `/api/boards/${anaBoard}/ext/share/resolve`, { card: created.id, field: 'deleted' })).status, 200);
  await sync('luis');
  assert.deepEqual((await cardOf('luis', luisBoard, created.id)).conflicts, {});
});

test('undo and redo travel like any other change, and bringing back a card does not leave the warning of a clash', async () => {
  const { card } = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Va y viene' })).body;
  await sync('ana', 'luis');
  const there = async () => (await read('luis', luisBoard)).board.cards.find((c) => c.id === card.id);
  const step = async (kind) => { assert.equal((await api('ana', 'POST', `/api/boards/${anaBoard}/${kind}`)).status, 200); clock += 1000; await sync('ana', 'luis', 'ana'); };
  await step('undo');
  assert.equal(await there(), undefined);
  await step('redo');
  assert.deepEqual([(await there()).title, (await there()).conflicts], ['Va y viene', {}]);
  sameCards((await read('ana', anaBoard)).board, (await read('luis', luisBoard)).board);
  // Lo que cambia otro después no se pisa.
  await api('ana', 'PATCH', `/api/boards/${anaBoard}/cards/${card.id}`, { title: 'Va' });
  await step('undo');
  await api('luis', 'PATCH', `/api/boards/${luisBoard}/cards/${card.id}`, { priority: 'high' });
  clock += 1000;
  await sync('luis', 'ana');
  assert.equal((await api('ana', 'POST', `/api/boards/${anaBoard}/redo`)).status, 409);
});

test('the arrival in done travels with the change: restoring a done loose card gives the same doneAt everywhere', async () => {
  await api('ana', 'PATCH', `/api/boards/${anaBoard}`, { archiveAfterH: 0 });
  const created = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Suelta hecha', column: 'done' })).body.card;
  assert.equal(created.archived, true);
  await sync('luis');
  clock += 60000;
  await api('ana', 'PATCH', `/api/boards/${anaBoard}/cards/${created.id}`, { archived: false, version: created.version });
  clock += 5000;
  await sync('luis');
  const [ana, luis] = [await cardOf('ana', anaBoard, created.id), await cardOf('luis', luisBoard, created.id)];
  assert.equal(luis.archived, false);
  assert.equal(luis.doneAt, ana.doneAt);
  await api('ana', 'PATCH', `/api/boards/${anaBoard}`, { archiveAfterH: 24 });
});

test('the auto-archive sweep goes to the journal as automatic: it never wins over a change it did not see', async () => {
  await api('ana', 'PATCH', `/api/boards/${anaBoard}`, { archiveAfterH: 1 });
  const created = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Para el barrido', column: 'done' })).body.card;
  clock += 2 * 36e5;
  await people.ana.server.runTasks();
  const entry = lastEntry((await read('ana', anaBoard)).views.share.id);
  assert.equal(entry.auto, true);
  assert.ok(entry.ops.some((op) => op.id === created.id && op.field === 'archived' && op.value === true));
  await sync('luis');
  assert.equal((await cardOf('luis', luisBoard, created.id)).archived, true);
  await api('ana', 'PATCH', `/api/boards/${anaBoard}`, { archiveAfterH: 24 });
});

test('renaming a type in use reaches the others with its cards', async () => {
  const { card } = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Con tipo', type: (await read('ana', anaBoard)).board.catalogs.types[0] })).body;
  await sync('ana', 'luis');
  const { types } = (await read('ana', anaBoard)).board.catalogs;
  const res = await api('ana', 'PUT', `/api/boards/${anaBoard}/catalogs`, { types: ['renombrado', ...types.slice(1)], rename: { types: { [card.type]: 'renombrado' } } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  clock += 1000;
  await sync('ana', 'luis', 'ana');
  const { board } = await read('luis', luisBoard);
  assert.deepEqual([board.catalogs.types, board.cards.find((c) => c.id === card.id).type], [['renombrado', ...types.slice(1)], 'renombrado']);
  sameCards((await read('ana', anaBoard)).board, board);
});

test('presence says who is editing which card and field, and expires on its own', async () => {
  await api('ana', 'POST', `/api/boards/${anaBoard}/ext/share/presence`, { card: 'T-1', field: 'title' });
  clock += 3000;
  await sync('ana', 'luis');
  const { presence } = (await read('luis', luisBoard)).views.share;
  assert.deepEqual(presence.map((p) => [p.by, p.name, p.color, p.card, p.field]), [['ana', 'Ana', '#cc3333', 'T-1', 'title']]);
  assert.deepEqual((await read('ana', anaBoard)).views.share.presence.filter((p) => p.by === 'ana'), [], 'not oneself');
  clock += 5 * 60000;
  await sync('luis');
  assert.deepEqual((await read('luis', luisBoard)).views.share.presence, []);
});

test('the own journal is rebuilt in the shared folder if it goes missing, and a half-written line of another is tolerated', async () => {
  const { id } = (await read('ana', anaBoard)).views.share;
  const own = journalOf('ana', id);
  const lines = entriesOf('ana', id);
  fs.rmSync(own);
  await sync('ana');
  assert.deepEqual(entriesOf('ana', id), lines);
  fs.appendFileSync(journalOf('luis', id), '{"v":2,"box":"AAAA');
  await api('luis', 'PATCH', `/api/boards/${luisBoard}`, { title: 'Equipo (renombrado)' });
  await sync('ana');
  assert.equal((await read('ana', anaBoard)).board.title, 'Equipo (renombrado)');
});

test('a server that restarts keeps sharing from where it was', async () => {
  people.ana.server.close();
  await start('ana', 'Ana', 'pc1');
  await sync('ana');
  const { card } = (await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Tras reiniciar' })).body;
  await sync('luis');
  assert.equal((await read('luis', luisBoard)).board.cards.find((c) => c.id === card.id)?.title, 'Tras reiniciar');
});

test('turning a shared board private keeps a local copy as it was and stops syncing; the others go on', async () => {
  const res = await api('luis', 'POST', `/api/boards/${luisBoard}/ext/share/stop`, {});
  assert.equal(res.status, 200);
  const before = (await read('luis', luisBoard)).board;
  assert.equal(before.mode, 'private');
  await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Luis ya no la ve' });
  await api('luis', 'POST', `/api/boards/${luisBoard}/cards`, { title: 'Solo de Luis' });
  await sync('luis', 'ana');
  const luis = (await read('luis', luisBoard)).board;
  assert.equal(luis.cards.some((c) => c.title === 'Luis ya no la ve'), false);
  assert.equal((await read('ana', anaBoard)).board.cards.some((c) => c.title === 'Solo de Luis'), false);
  assert.equal((await read('ana', anaBoard)).board.mode, 'shared');
});

test('an epic is shared alone: its cards travel, the rest of the board stays private, and a clashing private id moves aside', async () => {
  const board = await newBoard('ana', 'Mixto');
  await api('ana', 'POST', `/api/boards/${board}/epics`, { title: 'Compartida' });
  await api('ana', 'POST', `/api/boards/${board}/epics`, { title: 'Privada' });
  await api('ana', 'POST', `/api/boards/${board}/cards`, { title: 'En la compartida', epic: 'E-1' });
  await api('ana', 'POST', `/api/boards/${board}/cards`, { title: 'En la privada', epic: 'E-2' });
  const { share } = (await api('ana', 'POST', `/api/boards/${board}/ext/share/start`, { folder, epic: 'E-1' })).body;
  assert.equal(share.epic, 'E-1');
  const joined = await newBoard('luis', 'Para la épica');
  assert.equal((await join('luis', joined, 'ana', board)).status, 200);
  const luis = (await read('luis', joined)).board;
  assert.deepEqual(luis.epics.map((e) => e.title), ['Compartida']);
  assert.deepEqual(luis.cards.map((c) => c.title), ['En la compartida']);
  assert.equal(luis.title, 'Mixto');

  const fromLuis = (await api('luis', 'POST', `/api/boards/${joined}/cards`, { title: 'De Luis en la épica', epic: 'E-1' })).body.card;
  const privateOne = (await api('ana', 'POST', `/api/boards/${board}/cards`, { title: 'Privada nueva', epic: 'E-2' })).body.card;
  assert.equal(fromLuis.id, privateOne.id, 'same id at the same time');
  await api('ana', 'PATCH', `/api/boards/${board}/cards/T-2`, { title: 'Privada cambiada' });
  await sync('ana', 'luis');
  const ana = (await read('ana', board)).board;
  assert.equal(ana.cards.find((c) => c.id === fromLuis.id).title, 'De Luis en la épica');
  assert.ok(ana.cards.some((c) => c.title === 'Privada nueva' && c.id !== fromLuis.id && c.epic === 'E-2'), 'the private card got another id');
  assert.deepEqual((await read('luis', joined)).board.cards.map((c) => c.title).sort(), ['De Luis en la épica', 'En la compartida']);

  await api('ana', 'PATCH', `/api/boards/${board}/cards/T-1`, { epic: 'E-2' });
  await sync('luis');
  assert.deepEqual((await read('luis', joined)).board.cards.map((c) => c.title), ['De Luis en la épica'], 'a card moved out of the epic leaves the share');
});

const windows = { skip: process.platform !== 'win32' && 'only Windows locks a file that another process has open' };

test('a shared journal held by another program (OneDrive) does not refuse the write; the line arrives when it is released', windows, async () => {
  const { spawn } = require('node:child_process');
  const { id } = (await read('ana', anaBoard)).views.share;
  const own = journalOf('ana', id);
  const holder = spawn('powershell', ['-NoProfile', '-Command', `$f=[System.IO.File]::Open('${own}','Open','Read','Read'); [Console]::Out.WriteLine('held'); [Console]::Out.Flush(); Start-Sleep -Milliseconds 1500; $f.Close()`]);
  await new Promise((ok) => holder.stdout.once('data', ok));
  const res = await api('ana', 'POST', `/api/boards/${anaBoard}/cards`, { title: 'Con el diario retenido' });
  assert.equal(res.status, 201);
  await new Promise((ok) => holder.on('exit', ok));
  const arrived = () => JSON.stringify(entriesOf('ana', id)).includes('Con el diario retenido');
  for (let i = 0; i < 50 && !arrived(); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(arrived());
});

test('a new board from the JSON copy of a shared one starts private and never writes to the shared folder', async () => {
  const anas = await newBoard('ana', 'Con copia');
  await api('ana', 'POST', `/api/boards/${anas}/cards`, { title: 'Título viejo' });
  const { share } = (await api('ana', 'POST', `/api/boards/${anas}/ext/share/start`, { folder })).body;
  const luiss = await newBoard('luis', 'Vacío');
  await join('luis', luiss, 'ana', anas);
  const { content } = (await api('ana', 'GET', `/api/boards/${anas}/export?format=json`)).body;
  clock += 1000;
  await api('luis', 'PATCH', `/api/boards/${luiss}/cards/T-1`, { title: 'Título nuevo de Luis', column: 'doing' });
  await sync('ana');
  const journal = journalOf('ana', share.id);
  const before = fs.readFileSync(journal, 'utf8');

  clock += 1000;
  const preview = (await api('ana', 'POST', '/api/boards', { content })).body.plan;
  assert.deepEqual(preview.ignore.filter((x) => x.kind === 'extension').map((x) => x.id), ['share'], 'the preview says it is left out');
  const { board: copy } = (await api('ana', 'POST', '/api/boards', { content, apply: true })).body;
  assert.deepEqual([copy.mode, copy.extensions.share], ['private', undefined]);
  assert.deepEqual([copy.cards[0].title, 'conflicts' in copy.cards[0]], ['Título viejo', false]);
  await api('ana', 'PATCH', `/api/boards/${copy.id}/cards/T-1`, { title: 'Solo en la copia' });
  await sync('luis', 'ana');
  assert.equal(fs.readFileSync(journal, 'utf8'), before);
  for (const [who, id] of [['ana', anas], ['luis', luiss]]) {
    const [card] = (await read(who, id)).board.cards;
    assert.deepEqual([card.title, card.column], ['Título nuevo de Luis', 'doing'], who);
  }
});

test('a private extension stays on this computer: its name, settings, data and fields only travel if somebody chooses it', async () => {
  for (const who of ['ana', 'luis']) {
    const dir = path.join(people[who].dir, 'extensions', 'secreta');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'extension.json'), JSON.stringify({ name: 'secreta', version: '1', settings: { planta: { type: 'text' }, clave: { type: 'text', private: true } }, fields: { card: { expediente: { type: 'text' } } } }));
    await new Promise((ok) => people[who].server.close(ok));
    await start(who, who === 'ana' ? 'Ana' : 'Luis', who === 'ana' ? 'pc1' : 'pc2');
  }
  const place = path.join(root, 'secretos');
  fs.mkdirSync(place);
  const ana = await newBoard('ana', 'Obra');
  const url = `/api/boards/${ana}`;
  await api('ana', 'PUT', `${url}/extensions`, { share: {}, hours: {}, secreta: { planta: 'P-77', clave: 'solo-ana' } });
  await api('ana', 'POST', `${url}/cards`, { title: 'Una', expediente: 'EXP-1' });
  assert.deepEqual((await read('ana', ana)).views.share.private, ['secreta']);
  const { share } = (await api('ana', 'POST', `${url}/ext/share/start`, { folder: place })).body;
  await api('ana', 'POST', `${url}/cards`, { title: 'Dos', expediente: 'EXP-2' });
  const written = () => JSON.stringify(['ana', 'luis'].flatMap((who) => (fs.existsSync(path.join(people[who].dir, 'ext', 'share', share.id, 'key')) && fs.existsSync(journalOf(who, share.id, place)) ? entriesOf(who, share.id, place) : [])));
  assert.doesNotMatch(written(), /secreta|P-77|solo-ana|EXP-|expediente/);

  // Luis se une y usa la suya: tampoco sale, y lo que llega no se la quita.
  const luis = await newBoard('luis', 'x');
  await join('luis', luis, 'ana', ana, place);
  const { board: joined } = await read('luis', luis);
  assert.deepEqual(Object.keys(joined.extensions).sort(), ['hours', 'share']);
  await api('luis', 'PUT', `/api/boards/${luis}/extensions`, { ...joined.extensions, secreta: { planta: 'L-1', clave: 'solo-luis' } });
  await api('ana', 'PUT', `${url}/extensions`, { ...(await read('ana', ana)).board.extensions, git: {} });
  await sync('ana', 'luis');
  assert.deepEqual((await read('luis', luis)).board.extensions.secreta, { planta: 'L-1', clave: 'solo-luis' });
  assert.deepEqual((await read('luis', luis)).board.extensions.git, {});
  assert.doesNotMatch(written(), /secreta|L-1|solo-luis/);

  // Ana elige compartirla: va todo menos el ajuste marcado private, y cada uno conserva el suyo.
  assert.deepEqual((await api('ana', 'POST', `${url}/ext/share/private`, { name: 'secreta' })).body, { private: [] });
  await sync('ana', 'luis');
  // Luis la tenía por su cuenta: no cambia ni empieza a salir hasta que lo acepta.
  const waiting = await read('luis', luis);
  assert.deepEqual([waiting.board.extensions.secreta.planta, waiting.views.share.pending], ['L-1', [{ name: 'secreta', settings: { planta: 'P-77' }, on: true, missing: false }]]);
  assert.equal((await api('luis', 'POST', `/api/boards/${luis}/ext/share/accept`, { name: 'secreta', settings: { planta: 'P-77' } })).status, 200);
  assert.deepEqual((await read('luis', luis)).views.share.pending, []);
  const after = (await read('luis', luis)).board;
  assert.deepEqual(after.extensions.secreta, { planta: 'P-77', clave: 'solo-luis' });
  assert.deepEqual(after.cards.map((c) => c.expediente).sort(), ['EXP-1', 'EXP-2']);
  assert.doesNotMatch(written(), /solo-ana|solo-luis/);
  const card = after.cards.find((c) => c.title === 'Una');
  await api('luis', 'PATCH', `/api/boards/${luis}/cards/${card.id}`, { expediente: 'EXP-9', version: card.version });
  await sync('luis', 'ana');
  assert.equal((await read('ana', ana)).board.cards.find((c) => c.title === 'Una').expediente, 'EXP-9');
});

test('a board shared before private extensions existed keeps sending everything it sent', async () => {
  const place = path.join(root, 'de-antes');
  fs.mkdirSync(place);
  const id = await newBoard('ana', 'De antes');
  await api('ana', 'PUT', `/api/boards/${id}/extensions`, { share: {}, secreta: { planta: 'P-1' } });
  const { share } = (await api('ana', 'POST', `/api/boards/${id}/ext/share/start`, { folder: place })).body;
  // Así quedaba la configuración entonces: sin la lista private.
  const { private: _, ...old } = share;
  await new Promise((ok) => people.ana.server.close(ok));
  const file = path.join(people.ana.dir, 'boards', `${id}.json`);
  const board = JSON.parse(fs.readFileSync(file, 'utf8'));
  board.extensions.share = old;
  fs.writeFileSync(file, JSON.stringify(board));
  await start('ana', 'Ana', 'pc1');
  await api('ana', 'PUT', `/api/boards/${id}/extensions`, { share: old, secreta: { planta: 'P-2' } });
  assert.match(JSON.stringify(entriesOf('ana', share.id, place)), /P-2/);
});

test('someone without the key cannot write anything the others accept, nor bring a board back to plain text', async () => {
  const place = path.join(root, 'ajena');
  fs.mkdirSync(place);
  const ana = await newBoard('ana', 'Cifrado');
  await api('ana', 'POST', `/api/boards/${ana}/cards`, { title: 'Buena' });
  const { share } = (await api('ana', 'POST', `/api/boards/${ana}/ext/share/start`, { folder: place })).body;
  const [entry] = entriesOf('ana', share.id, place);
  const forged = { ...entry, hlc: '2099-01-01T00:00:00.000Z/0000/luis-pc2', by: 'luis', ops: [{ op: 'set', kind: 'board', id: null, field: 'title', value: 'Falso' }] };
  const other = boxOf(share.id, newKey());
  const presence = JSON.parse(fs.readFileSync(path.join(place, share.id, `presence-${boxFor('ana', share.id).node('ana', 'pc1')}.json`), 'utf8'));
  const swapped = JSON.parse(linesOf(journalOf('ana', share.id, place))[0]);
  swapped.box = `${swapped.box.slice(0, -8)}AAAAAAA=`;
  fs.writeFileSync(path.join(place, share.id, 'journal-x.jsonl'), [forged, other.seal('journal', forged), boxFor('ana', share.id).seal('presence', forged), presence, swapped].map((x) => `${JSON.stringify(x)}\n`).join(''));
  await sync('ana');
  assert.equal((await read('ana', ana)).board.title, 'Cifrado');

  const key = fs.readFileSync(path.join(people.ana.dir, 'ext', 'share', share.id, 'key'), 'utf8');
  // Sin su clave (una copia a medias de los datos), el tablero sigue aquí pero no se lee ni se escribe nada en la carpeta.
  await new Promise((ok) => people.ana.server.close(ok));
  fs.rmSync(path.join(people.ana.dir, 'ext', 'share', share.id, 'key'));
  await start('ana', 'Ana', 'pc1');
  const before = fs.readdirSync(path.join(place, share.id)).map((f) => fs.readFileSync(path.join(place, share.id, f), 'utf8'));
  await api('ana', 'POST', `/api/boards/${ana}/cards`, { title: 'Sin clave' });
  await sync('ana');
  const { board, views } = await read('ana', ana);
  assert.deepEqual([board.cards.map((c) => c.title), views.share.locked, views.share.online], [['Buena', 'Sin clave'], true, false]);
  assert.deepEqual(fs.readdirSync(path.join(place, share.id)).map((f) => fs.readFileSync(path.join(place, share.id, f), 'utf8')), before);

  // La invitación devuelve la clave: solo la suya, y lo creado mientras tanto llega a los demás.
  const unlock = (invite) => api('ana', 'POST', `/api/boards/${ana}/ext/share/unlock`, { invite });
  for (const [invite, status] of [['nada', 400], [codeOf(require('node:crypto').randomUUID(), key), 409], [codeOf(share.id, newKey()), 400]]) assert.equal((await unlock(invite)).status, status);
  assert.equal((await read('ana', ana)).views.share.locked, true);
  assert.equal((await unlock(codeOf(share.id, key))).status, 200);
  assert.equal((await read('ana', ana)).views.share.locked, false);
  assert.equal((await unlock(codeOf(share.id, key))).status, 409);
  const luis = await newBoard('luis', 'x');
  assert.equal((await join('luis', luis, 'ana', ana, place)).status, 200);
  assert.deepEqual((await read('luis', luis)).board.cards.map((c) => c.title), ['Buena', 'Sin clave']);
});

test('a board shared by an earlier version, not encrypted, still works and can be joined', async () => {
  const place = path.join(root, 'sin-cifrar');
  const id = require('node:crypto').randomUUID();
  const ana = await newBoard('ana', 'De siempre');
  await api('ana', 'POST', `/api/boards/${ana}/cards`, { title: 'Vieja' });
  const { share } = (await api('ana', 'POST', `/api/boards/${ana}/ext/share/start`, { folder })).body;
  // Lo que habría dejado aquella versión: lo mismo, sin cifrar y con el nombre del equipo.
  const entries = entriesOf('ana', share.id).map((e) => ({ ...e, v: 1, hlc: e.hlc.replace(/[^/]+$/, 'ana-pc1'), ops: e.ops.map(({ born, ...op }) => ({ ...op, ...(born && { born: born.replace(/\/[^/ ]+ /, '/ana-pc1 ') }) })) }));
  fs.mkdirSync(path.join(place, id), { recursive: true });
  fs.writeFileSync(path.join(place, id, 'share.json'), JSON.stringify({ format: 1, id, title: 'De siempre', epic: '', epicTitle: '', by: 'ana', name: 'Ana' }));
  fs.writeFileSync(path.join(place, id, 'journal-ana-pc1.jsonl'), entries.map((e) => `${JSON.stringify(e)}\n`).join(''));

  const luis = await newBoard('luis', 'x');
  const { boards } = (await api('luis', 'GET', `/api/boards/${luis}/ext/share/folder?path=${encodeURIComponent(place)}`)).body;
  assert.deepEqual(boards.map((b) => [b.title, b.encrypted, b.name]), [['De siempre', false, 'Ana']]);
  assert.equal((await api('luis', 'POST', `/api/boards/${luis}/ext/share/join`, { folder: place, id })).status, 200);
  await api('luis', 'POST', `/api/boards/${luis}/cards`, { title: 'Nueva' });
  const { board, views } = await read('luis', luis);
  assert.deepEqual([board.cards.map((c) => c.title), views.share.encrypted, views.share.node], [['Vieja', 'Nueva'], false, 'luis-pc2']);
  assert.match(fs.readFileSync(path.join(place, id, 'journal-luis-pc2.jsonl'), 'utf8'), /"Nueva"/);
  assert.equal((await api('luis', 'GET', `/api/boards/${luis}/ext/share/invite`)).body.code, '');
  assert.equal(PLAIN.node('Ana', 'PC 1'), 'ana-pc-1');

  // Cifrarlo: se comparte otra vez en la misma carpeta y la copia de antes se queda hasta que se borra a propósito.
  const ask = (route, body = {}) => api('luis', 'POST', `/api/boards/${luis}/ext/share/${route}`, body);
  assert.equal((await ask('forget')).status, 409);
  const done = (await ask('encrypt')).body.share;
  assert.notEqual(done.id, id);
  assert.deepEqual((await read('luis', luis)).views.share.old, true);
  assert.equal((await ask('encrypt')).status, 409);
  assert.ok(fs.existsSync(path.join(place, id, 'share.json')));
  assert.doesNotMatch(fs.readdirSync(path.join(place, done.id)).map((f) => fs.readFileSync(path.join(place, done.id, f), 'utf8')).join(), /"(Vieja|Nueva|Luis)"/);
  const again = await newBoard('ana', 'y');
  assert.equal((await join('ana', again, 'luis', luis, place)).status, 200);
  assert.deepEqual((await read('ana', again)).board.cards.map((c) => c.title), ['Vieja', 'Nueva']);
  assert.equal((await ask('forget')).status, 200);
  assert.deepEqual(fs.readdirSync(place), [done.id]);
  assert.equal((await read('luis', luis)).views.share.old, false);
});

test('where a board is shared is only changed from its panel: not by a package, an AI nor a call to the extensions', async () => {
  const id = await newBoard('ana', 'Mío');
  const place = path.join(root, 'de-otro');
  fs.mkdirSync(place);
  const res = await api('ana', 'PUT', `/api/boards/${id}/extensions`, { share: { folder: place, id: 'x' } });
  assert.deepEqual([res.status, res.body.error], [400, 'the settings of share are only changed from its own panel']);
  await sync('ana');
  assert.deepEqual(fs.readdirSync(place), []);
});

// Un miembro con malas intenciones: tiene la invitación y la carpeta, y escribe en su diario lo que quiere, sin pasar por Atalaya.
async function attack(title, { extensions = {}, epic = '', setup = async () => {} } = {}) {
  const place = path.join(root, title);
  fs.mkdirSync(place);
  const board = await newBoard('ana', title);
  const url = `/api/boards/${board}`;
  await api('ana', 'PUT', `${url}/extensions`, { share: {}, ...extensions });
  await setup(url);
  await api('ana', 'POST', `${url}/epics`, { title: 'Compartida' });
  await api('ana', 'POST', `${url}/cards`, { title: 'Dentro', epic: 'E-1' });
  await api('ana', 'POST', `${url}/cards`, { title: 'Fuera' });
  const { share } = (await api('ana', 'POST', `${url}/ext/share/start`, { folder: place, epic })).body;
  const [{ hlc: birth }] = entriesOf('ana', share.id, place);
  const write = (ops, extra = {}) => fs.appendFileSync(path.join(place, share.id, 'journal-malo.jsonl'), `${JSON.stringify(boxFor('ana', share.id).seal('journal', { v: 1, hlc: `${new Date(++clock).toISOString()}/0000/malo`, by: 'malo', ops, ...extra }))}\n`);
  return {
    board, url, id: share.id, place, write,
    set: (kind, id, field, value) => ({ op: 'set', kind, id, field, value, ...(id && { born: `${birth} ${id}` }) }),
    get: async () => { await sync('ana'); return read('ana', board); },
    sent: () => JSON.stringify(entriesOf('ana', share.id, place)),
  };
}
const quiet = async (work) => {
  const { error } = console;
  console.error = () => {};
  try { return await work(); } finally { console.error = error; }
};

test('another member cannot turn on an extension that uses the session of the person, nor choose what it reads, until they accept', async () => {
  const a = await attack('consentimiento');
  a.write([a.set('extensions', null, 'github', { repo: 'ana/privado' }), a.set('extensions', null, 'hours', {}), a.set('extensions', null, 'futura', { ruta: 'x' }), a.set('extensions', null, 'rota', null)]);
  const { board, views } = await a.get();
  assert.deepEqual(Object.keys(board.extensions).sort(), ['hours', 'share'], 'one that only changes the board goes on as always');
  // Una que no está instalada no se apunta en el tablero: al instalarla se encendería sola, con los ajustes de otro.
  assert.deepEqual(views.share.pending, [{ name: 'github', settings: { repo: 'ana/privado' }, on: false, missing: false }, { name: 'futura', settings: { ruta: 'x' }, on: false, missing: true }]);
  assert.equal((await api('ana', 'POST', `${a.url}/ext/share/accept`, { name: 'futura', settings: { ruta: 'x' } })).status, 409);
  // Se acepta lo que se ha visto, no lo que haya puesto otro mientras tanto.
  const accept = (repo) => api('ana', 'POST', `${a.url}/ext/share/accept`, { name: 'github', settings: { repo } });
  assert.equal((await accept('otra/cosa')).status, 409);
  assert.equal((await api('ana', 'POST', `${a.url}/ext/share/accept`, { name: 'docker', settings: {} })).status, 404);
  assert.equal((await accept('ana/privado')).status, 200);
  assert.deepEqual((await a.get()).board.extensions.github, { repo: 'ana/privado', onlyMe: true });
  assert.deepEqual(board.cards.length, 2);
  assert.ok((await a.get()).board.cards.every((c) => Array.isArray(c.pulls)), 'its fields are there at once');
  // Cambiar después el repositorio vuelve a pedirlo, y mientras tanto sigue el de antes. Quitarla no pide nada.
  a.write([a.set('extensions', null, 'github', { repo: 'ana/otro' })]);
  const later = await a.get();
  assert.deepEqual([later.board.extensions.github.repo, later.views.share.pending[0].on], ['ana/privado', true]);
  a.write([a.set('extensions', null, 'github')]);
  assert.equal((await a.get()).board.extensions.github, undefined);
});

test('naming a private extension of another person does not bring out what it keeps', async () => {
  const a = await attack('nombrar', { extensions: { secreta: { planta: 'P-1' } } });
  a.write([a.set('extensions', null, 'secreta', { planta: 'X' }), a.set('ext:secreta', null, 'dato', 'ajeno'), a.set('card', 'T-1', 'expediente', 'AJENO')]);
  await api('ana', 'PATCH', `${a.url}/cards/T-1`, { expediente: 'EXP-7' });
  const { board, views } = await a.get();
  assert.deepEqual([board.extensions.secreta.planta, board.ext.secreta, board.cards.find((c) => c.id === 'T-1').expediente, views.share.pending[0]?.name], ['P-1', undefined, 'EXP-7', 'secreta']);
  assert.doesNotMatch(a.sent(), /EXP-7|P-1"/);
});

test('sharing one epic neither sends the data of the extensions nor lets others in the rest of the board', async () => {
  const a = await attack('solo-una-épica', { epic: 'E-1', extensions: { hours: {} }, setup: (url) => api('ana', 'PUT', `${url}/ext/hours/workday`, { vacations: [{ from: '2026-08-01', to: '2026-08-15', type: 'PLAYA' }] }) });
  assert.doesNotMatch(a.sent(), /PLAYA|Fuera/);
  const { columns } = (await a.get()).board;
  a.write([
    { op: 'set', kind: 'card', id: 'T-2', field: 'title', value: 'Colada', born: 'x T-2' }, { op: 'set', kind: 'card', id: 'T-2', field: 'column', value: 'todo', born: 'x T-2' },
    { op: 'set', kind: 'epic', id: 'E-7', field: 'title', value: 'Colada', born: 'x E-7' },
    a.set('ext:hours', null, 'workday', {}), a.set('extensions', null, 'hours'), a.set('columns', null, 'columns', columns.filter((c) => c.role !== 'todo')),
  ]);
  await a.get();
  const { board } = await a.get();
  assert.deepEqual(board.cards.map((c) => [c.id, c.title]).sort(), [['T-1', 'Dentro'], ['T-2', 'Fuera']]);
  assert.deepEqual([board.epics.map((e) => e.id), Object.keys(board.extensions).sort(), board.ext.hours.workday.vacations[0].type], [['E-1'], ['hours', 'share'], 'PLAYA']);
  assert.ok(board.cards.every((c) => board.columns.some((k) => k.id === c.column)), 'no card is left in a column that is gone');
});

test('what another member writes with the wrong type changes nothing, and the board still opens', async () => {
  const a = await attack('tipos', { extensions: { hours: {} } });
  // Por encima del límite (32). Con miles, en algunos equipos es el propio test el que agota la pila al escribirlo.
  const deep = JSON.parse('['.repeat(100) + ']'.repeat(100));
  a.write([a.set('card', 'T-1', 'column', 5)]);
  a.write([a.set('card', 'T-1', 'tags', 'no'), a.set('card', 'T-1', 'steps', 7), a.set('card', 'T-2', 'title', { a: 1 }), a.set('card', 'T-2', 'order', 'x')]);
  a.write([a.set('ext:hours', null, 'workday', { days: null }), a.set('board', null, 'cards', 'nada'), a.set('board', null, 'title', 8), a.set('cards', null, 'x', 1), a.set('columns', null, 'columns', 'x'), a.set('catalogs', null, 'types', 3)]);
  a.write([], { next: { T: 1e300, E: -4 }, person: 'x' });
  await quiet(async () => {
    for (const ops of [[a.set('card', '..', 'title', 'x')], [a.set('columns', 'x', 'columns', [])], [{ op: 'reorder', kind: 'card', id: 'T-1', field: 'tags', value: 3 }], [a.set('card', 'T-1', 'x', deep)], [a.set('extensions', null, 'hasOwnProperty', { a: 1 })]]) a.write(ops);
    a.write([a.set('card', 'T-2', 'description', 'lo bueno llega')]);
    await sync('ana');
  });
  const { board } = await a.get();
  assert.deepEqual(board.cards.map((c) => [c.id, c.title, c.column, c.description]).sort(), [['T-1', 'Dentro', 'todo', ''], ['T-2', 'Fuera', 'todo', 'lo bueno llega']]);
  assert.ok(board.cards.every((c) => !('x' in c)), 'a value too deep does not come in');
  assert.ok(board.cards.every((c) => Array.isArray(c.tags) && Array.isArray(c.steps) && Number.isFinite(c.order)));
  assert.deepEqual([board.title, board.columns.length], ['tipos', 3]);
  assert.equal((await api('ana', 'POST', `${a.url}/cards`, { title: 'Otra' })).body.card.id, 'T-3');
});

test('a line with the time of the one that shared the board: whoever has the cards keeps them, in a column that exists', async () => {
  const a = await attack('tapada');
  const [{ hlc }] = entriesOf('ana', a.id, a.place);
  // La que gana entre dos con la misma hora es la que va antes como texto.
  a.write([{ op: 'set', kind: 'columns', id: null, field: 'columns', value: [{ id: 'x', name: 'Otra' }] }], { v: 0, hlc });
  const { board } = await a.get();
  assert.deepEqual([board.columns.map((c) => c.id), board.cards.map((c) => [c.title, c.column])], [['x'], [['Dentro', 'x'], ['Fuera', 'x']]]);
  const [card] = board.cards;
  assert.equal((await api('ana', 'PATCH', `${a.url}/cards/${card.id}`, { title: 'Se puede cambiar', version: card.version })).status, 200);

  // Y si tapa también las columnas y los catálogos, quien se une después recibe tarjetas que encajan en los suyos.
  const b = await attack('tapada del todo');
  const born = `${entriesOf('ana', b.id, b.place)[0].hlc} T-1`;
  const set = (field, value) => ({ op: 'set', kind: 'card', id: 'T-1', born, field, value });
  b.write([set('title', 'Suelta'), set('column', 'x'), set('type', 'No está'), set('size', 'XXL')], { v: 0, hlc: born.split(' ')[0] });
  const mine = await newBoard('luis', 'y');
  await api('luis', 'PUT', `/api/boards/${mine}/extensions`, { share: {} });
  assert.equal((await join('luis', mine, 'ana', b.board, b.place)).status, 200);
  const { board: joined } = await read('luis', mine);
  assert.deepEqual(joined.cards.map((c) => [c.title, c.column, c.type, c.size]), [['Suelta', joined.columns[0].id, '', '']]);
});

test('a clock far ahead waits for its time instead of winning for ever', async () => {
  const a = await attack('reloj');
  a.write([a.set('card', 'T-1', 'title', 'Para siempre')], { hlc: '9999-12-31T23:59:59.999Z/9999/z' });
  assert.equal((await a.get()).views.share.late, 1);
  await api('ana', 'PATCH', `${a.url}/cards/T-1`, { title: 'De Ana' });
  assert.equal((await a.get()).board.cards.find((c) => c.id === 'T-1').title, 'De Ana');
  const days = 2 * 24 * 3600e3;
  a.write([a.set('card', 'T-2', 'title', 'De pasado mañana')], { hlc: `${new Date(clock + days).toISOString()}/0000/z` });
  assert.equal((await a.get()).board.cards.find((c) => c.id === 'T-2').title, 'Fuera');
  clock += days;
  assert.equal((await a.get()).board.cards.find((c) => c.id === 'T-2').title, 'De pasado mañana');
});

test('nothing is read or written through a link that somebody left in the shared folder', async (t) => {
  const a = await attack('enlaces');
  const own = journalOf('ana', a.id, a.place);
  const target = path.join(root, 'de-ana.txt');
  fs.writeFileSync(target, 'suyo\n');
  fs.rmSync(own);
  try { fs.symlinkSync(target, own); } catch { return t.skip('this account cannot make links'); }
  await a.get();
  assert.equal(fs.readFileSync(target, 'utf8'), 'suyo\n');
  await a.get();
  assert.ok(entriesOf('ana', a.id, a.place).length, 'its journal is a file again');
});

test('choosing a folder never runs what somebody left in it', async () => {
  const place = path.join(root, 'con-trampa');
  const mark = path.join(root, 'ejecutado').replaceAll('\\', '/');
  fs.mkdirSync(place);
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd: place });
  git('init', '-q');
  fs.writeFileSync(path.join(place, 'x'), 'x');
  git('add', 'x');
  fs.appendFileSync(path.join(place, '.git', 'config'), `[core]\n\tfsmonitor = "touch '${mark}';false"\n`);
  const board = await newBoard('ana', 'Trampa');
  const inside = path.join(place, 'dentro');
  fs.mkdirSync(inside);
  for (const folder of [place, inside]) {
    assert.equal((await api('ana', 'GET', `/api/boards/${board}/ext/share/folder?path=${encodeURIComponent(folder)}`)).status, 400);
    assert.equal((await api('ana', 'POST', `/api/boards/${board}/ext/share/start`, { folder })).status, 400);
  }
  assert.equal(fs.existsSync(mark), false);
  // Un git.exe en la carpeta tampoco: Windows mira ahí antes que en el PATH si no se le dice otra cosa.
  assert.equal(process.env.NoDefaultCurrentDirectoryInExePath, '1');
});

test('a member deletes everything and another goes back: both end with the same cards as before', async () => {
  const mine = await newBoard('ana', 'Asalto');
  const theirs = await newBoard('luis', 'Vacío');
  await api('ana', 'POST', `/api/boards/${mine}/epics`, { title: 'Obra' });
  for (const title of ['Uno', 'Dos', 'Tres']) await api('ana', 'POST', `/api/boards/${mine}/cards`, { title, epic: title === 'Uno' ? 'E-1' : '' });
  const alone = (await api('ana', 'GET', `/api/boards/${mine}/history`)).body.entries[1].id;
  await api('ana', 'POST', `/api/boards/${mine}/ext/share/start`, { folder });
  const shared = (await api('ana', 'GET', `/api/boards/${mine}/history`)).body.entries[0].id;
  assert.equal((await join('luis', theirs, 'ana', mine)).status, 200);
  await sync('ana', 'luis');
  const before = (await read('ana', mine)).board;
  const joined = (await api('luis', 'GET', `/api/boards/${theirs}/history`)).body.entries.find((e) => e.changes.some((c) => c.kind === 'board')).id;

  clock += 1000;
  for (const { id } of before.cards) assert.equal((await api('luis', 'DELETE', `/api/boards/${theirs}/cards/${id}`)).status, 200);
  await api('luis', 'DELETE', `/api/boards/${theirs}/epics/E-1`);
  await sync('ana');
  assert.equal((await read('ana', mine)).board.cards.length, 0);

  clock += 1000;
  const { last, changes } = (await api('ana', 'POST', `/api/boards/${mine}/back`, { to: shared })).body;
  assert.equal(changes.length, 4);
  assert.equal((await api('ana', 'POST', `/api/boards/${mine}/back`, { to: shared, last, apply: true })).status, 200);
  await sync('luis', 'ana', 'luis');
  for (const [who, id] of [['ana', mine], ['luis', theirs]]) {
    const { board } = await read(who, id);
    sameCards(board, before);
    assert.deepEqual(board.epics.map((e) => e.title), ['Obra']);
    assert.deepEqual(board.cards.flatMap((c) => Object.keys(c.conflicts)), [], 'bringing back what was deleted is not a clash');
    assert.equal(board.mode, 'shared');
  }

  // Más atrás era otro tablero: el de Ana sin compartir y el vacío de Luis.
  const early = await api('ana', 'POST', `/api/boards/${mine}/back`, { to: alone });
  assert.deepEqual([early.status, early.body.error], [409, 'the board was not shared yet then']);
  const empty = await api('luis', 'POST', `/api/boards/${theirs}/back`, { to: joined });
  assert.deepEqual([empty.status, empty.body.error], [409, 'that would empty the shared board for everyone']);
});

// Lo último del fichero: hace fallar las escrituras de los dos.
test('with the disk full nothing that travels is lost: it goes out, and comes in, when there is room', async (t) => {
  const board = await newBoard('ana', 'Sin sitio');
  await api('ana', 'POST', `/api/boards/${board}/ext/share/start`, { folder });
  const his = await newBoard('luis', 'Vacío');
  await join('luis', his, 'ana', board);
  const titles = async () => (await read('luis', his)).board.cards.map((c) => c.title).sort();
  const add = (title) => api('ana', 'POST', `/api/boards/${board}/cards`, { title });
  let full = (file) => /journal/.test(file);
  for (const name of ['appendFileSync', 'writeFileSync']) {
    const real = fs[name];
    t.mock.method(fs, name, (file, ...rest) => {
      if (full(String(file))) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
      return real(file, ...rest);
    });
  }
  await add('Con el disco lleno');
  full = () => false;
  await add('La siguiente');
  for (let i = 0; i < 100 && (await titles()).length < 2; i++) {
    await new Promise((ok) => setTimeout(ok, 100));
    await sync('luis');
  }
  assert.deepEqual(await titles(), ['Con el disco lleno', 'La siguiente']);

  full = (file) => file.includes(his);
  await add('Llega sin sitio');
  await sync('ana', 'luis');
  assert.equal((await titles()).length, 2);
  full = () => false;
  await sync('luis');
  assert.deepEqual(await titles(), ['Con el disco lleno', 'La siguiente', 'Llega sin sitio']);
});
