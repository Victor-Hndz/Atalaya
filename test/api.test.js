'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');

let dataDir;
let server;
let base;
let boardId;

async function api(method, url, body) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const board = async () => (await api('GET', `/api/boards/${boardId}`)).body.board;
const card = async (id) => (await board()).cards.find((c) => c.id === id);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-api-'));
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ user: { id: 'ana', name: 'Ana', color: '#cc3333' } }));
  server = createServer(dataDir);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  boardId = (await api('POST', '/api/boards', { title: 'Pruebas' })).body.board.id;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('a write without application/json is refused with 415', async () => {
  const res = await fetch(`${base}/api/boards`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"title":"x"}' });
  assert.equal(res.status, 415);
});

test('the user comes from config.json and can change name and color', async () => {
  assert.deepEqual((await api('GET', '/api/me')).body.user, { id: 'ana', name: 'Ana', color: '#cc3333' });
  const { body } = await api('PATCH', '/api/me', { name: 'Ana G.', color: '#3366cc', id: 'other' });
  assert.deepEqual(body.user, { id: 'ana', name: 'Ana G.', color: '#3366cc' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8')).user.name, 'Ana G.');
  assert.equal((await api('PATCH', '/api/me', { color: 'red' })).status, 400);
});

test('the preferences of the page are kept by the server, merged by key', async () => {
  assert.deepEqual((await api('GET', '/api/prefs')).body.prefs, {});
  await api('PATCH', '/api/prefs', { prefs: { theme: 'dark', filters: { tag: 'web' } } });
  const { prefs } = (await api('PATCH', '/api/prefs', { prefs: { filters: {}, lang: 'en' } })).body;
  assert.deepEqual(prefs, { theme: 'dark', filters: {}, lang: 'en' }, 'a tab that only changes the filters keeps the theme of the other');
  assert.deepEqual((await api('GET', '/api/prefs')).body.prefs, prefs);
  for (const bad of [undefined, null, 'dark', ['dark']]) assert.equal((await api('PATCH', '/api/prefs', { prefs: bad })).status, 400);
});

test('name, color and preferences come back after a restart, also if it stopped before writing the file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-prefs-'));
  const session = async (work) => {
    const own = createServer(dir, { timers: false });
    await new Promise((ok) => own.listen(0, '127.0.0.1', ok));
    const call = async (method, url, body) => (await fetch(`http://127.0.0.1:${own.address().port}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();
    try {
      return await work(call);
    } finally {
      own.close();
    }
  };
  const read = async (call) => [(await call('GET', '/api/me')).user, (await call('GET', '/api/prefs')).prefs];
  try {
    const written = await session(async (call) => {
      await call('PATCH', '/api/me', { name: 'Ana', color: '#3366cc' });
      await call('PATCH', '/api/prefs', { prefs: { theme: 'dark' } });
      return read(call);
    });
    assert.deepEqual([written[0].name, written[0].color, written[1]], ['Ana', '#3366cc', { theme: 'dark' }]);
    assert.deepEqual(await session(read), written);

    // Lo que esperaba a que otro programa soltara el fichero queda en su temporal, más nuevo que el fichero.
    const later = new Date(Date.now() + 5000);
    for (const [file, value] of [['config.json', { user: { ...written[0], name: 'Ana B.' } }], ['prefs.json', { theme: 'light' }]]) {
      fs.writeFileSync(path.join(dir, `${file}.999-1.tmp`), JSON.stringify(value));
      fs.utimesSync(path.join(dir, `${file}.999-1.tmp`), later, later);
    }
    const [user, prefs] = await session(read);
    assert.deepEqual([user.name, prefs], ['Ana B.', { theme: 'light' }]);

    fs.writeFileSync(path.join(dir, 'prefs.json'), '{"theme": "da');
    assert.deepEqual((await session(read))[1], {}, 'broken preferences do not stop the server');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('without config.json the user id is the operating system user', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-me-'));
  const other = createServer(dir);
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const { user } = await (await fetch(`http://127.0.0.1:${other.address().port}/api/me`)).json();
    assert.equal(user.id, os.userInfo().username);
  } finally {
    other.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('boards are created, renamed, marked shared and deleted into the deleted folder', async () => {
  const { status, body } = await api('POST', '/api/boards', { title: 'Temporal' });
  assert.equal(status, 201);
  assert.equal(body.board.mode, 'private');
  assert.ok(body.board.catalogs.types.length);
  const id = body.board.id;
  assert.equal((await api('PATCH', `/api/boards/${id}`, { title: 'Otro', mode: 'shared' })).body.board.mode, 'shared');
  assert.equal((await api('PATCH', `/api/boards/${id}`, { mode: 'public' })).status, 400);
  assert.equal((await api('PATCH', `/api/boards/${id}`, { title: ' ' })).status, 400);
  assert.equal((await api('DELETE', `/api/boards/${id}`)).status, 200);
  assert.equal((await api('GET', `/api/boards/${id}`)).status, 404);
  assert.ok(fs.existsSync(path.join(dataDir, 'deleted', `${id}.json`)));
});

test('a new board starts with its columns and catalogs in the language of the page, or of the system', async () => {
  const start = async (lang) => {
    const { board: b } = (await api('POST', '/api/boards', { title: 'x', lang })).body;
    await api('DELETE', `/api/boards/${b.id}`);
    return [b.columns.map((c) => c.name).join(' '), b.columns.map((c) => c.role).join(' '), b.catalogs.types[0], b.catalogs.validations[0]];
  };
  const es = ['Pendiente En curso Hecho', 'todo doing done', 'tarea', 'Probado'];
  const en = ['To do Doing Done', 'todo doing done', 'task', 'Tested'];
  assert.deepEqual([await start('es'), await start('en')], [es, en]);
  const system = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('es') ? es : en;
  for (const unknown of [undefined, 'xx', '__proto__', 7]) assert.deepEqual(await start(unknown), system);
});

test('a board saved before phase 1 is completed and keeps numbering after its cards', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-old-'));
  fs.mkdirSync(path.join(dir, 'boards'));
  const old = { id: 'old', title: 'Viejo', mode: 'private', columns: [{ id: 'todo', name: 'Pendiente' }], epics: [], cards: [{ id: 'T-7', title: 'x', column: 'todo', order: 1 }] };
  fs.writeFileSync(path.join(dir, 'boards', 'old.json'), JSON.stringify(old));
  const other = createServer(dir);
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const res = await fetch(`http://127.0.0.1:${other.address().port}/api/boards/old/cards`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"title":"nueva"}' });
    assert.equal((await res.json()).card.id, 'T-8');
  } finally {
    other.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a phase 1 card with one owner gets owners with that owner', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-owner-'));
  fs.mkdirSync(path.join(dir, 'boards'));
  const old = { id: 'old', title: 'Viejo', mode: 'private', columns: [{ id: 'todo', name: 'Pendiente' }], epics: [{ id: 'E-1', title: 'e', groups: [] }],
    cards: [{ id: 'T-1', title: 'x', column: 'todo', order: 1, owner: 'luis' }, { id: 'T-2', title: 'y', column: 'todo', order: 2, owner: '' }] };
  fs.writeFileSync(path.join(dir, 'boards', 'old.json'), JSON.stringify(old));
  const other = createServer(dir);
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const { board: b } = await (await fetch(`http://127.0.0.1:${other.address().port}/api/boards/old`)).json();
    assert.deepEqual(b.cards.map((c) => c.owners), [['luis'], []]);
    assert.ok(b.cards.every((c) => !('owner' in c)));
    assert.deepEqual([b.epics[0].completed, b.epics[0].archived], [false, false]);
  } finally {
    other.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a card has several owners, the first is the main one', async () => {
  const c = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Varios', owners: ['luis', 'ana', 'luis', ' '] })).body.card;
  assert.deepEqual(c.owners, ['luis', 'ana']);
  const swapped = (await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { owners: ['ana', 'luis', 'eva'] })).body.card;
  assert.deepEqual(swapped.owners, ['ana', 'luis', 'eva']);
  assert.deepEqual((await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { owners: [] })).body.card.owners, []);
});

test('an epic is completed and archived when all its cards are done, and reopened and out of the archive when something is pending again', async () => {
  const epic = (await api('POST', `/api/boards/${boardId}/epics`, { title: 'Se cierra' })).body.epic;
  assert.deepEqual([epic.completed, epic.archived], [false, false]);
  const a = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'a', epic: epic.id, column: 'todo' })).body.card;
  const b = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'b', epic: epic.id, column: 'todo' })).body.card;
  const epicNow = async () => (await board()).epics.find((e) => e.id === epic.id);
  await api('PATCH', `/api/boards/${boardId}/cards/${a.id}`, { column: 'done' });
  assert.equal((await epicNow()).completed, false);
  await api('PATCH', `/api/boards/${boardId}/cards/${b.id}`, { column: 'done' });
  assert.deepEqual([(await epicNow()).completed, (await epicNow()).archived], [true, true]);
  const [last] = (await api('GET', `/api/boards/${boardId}/history?limit=1`)).body.entries;
  assert.deepEqual(last.changes.find((c) => c.kind === 'epic').after.completed, true);
  await api('PATCH', `/api/boards/${boardId}/cards/${a.id}`, { column: 'doing' });
  assert.deepEqual([(await epicNow()).completed, (await epicNow()).archived], [false, false]);
  await api('PATCH', `/api/boards/${boardId}/cards/${a.id}`, { column: 'done' });
  assert.equal((await epicNow()).archived, true);
  await api('POST', `/api/boards/${boardId}/cards`, { title: 'c', epic: epic.id, column: 'todo' });
  assert.deepEqual([(await epicNow()).completed, (await epicNow()).archived], [false, false], 'a new card does not stay hidden');
});

test('an epic can be archived by hand without being completed', async () => {
  const epic = (await api('POST', `/api/boards/${boardId}/epics`, { title: 'Aparcada' })).body.epic;
  await api('POST', `/api/boards/${boardId}/cards`, { title: 'pendiente', epic: epic.id });
  const archived = (await api('PATCH', `/api/boards/${boardId}/epics/${epic.id}`, { archived: true })).body.epic;
  assert.deepEqual([archived.completed, archived.archived], [false, true]);
  assert.equal((await api('PATCH', `/api/boards/${boardId}/epics/${epic.id}`, { archived: 'yes' })).status, 400);
  assert.equal((await api('PATCH', `/api/boards/${boardId}/epics/${epic.id}`, { completed: true })).body.epic.completed, false);
});

test('an epic has a version: a write with an old one is refused with the current epic', async () => {
  const url = `/api/boards/${boardId}/epics`;
  const { epic } = (await api('POST', url, { title: 'Con versión', description: 'una' })).body;
  assert.equal(epic.version, 1);
  const second = (await api('PATCH', `${url}/${epic.id}`, { version: 1, description: 'dos' })).body.epic;
  assert.equal(second.version, 2);
  const stale = await api('PATCH', `${url}/${epic.id}`, { version: 1, description: 'pisada' });
  assert.equal(stale.status, 409);
  assert.deepEqual([stale.body.epic.version, stale.body.epic.description], [2, 'dos']);
  assert.equal((await api('DELETE', `${url}/${epic.id}`, { version: 1 })).status, 409);
  assert.equal((await api('PATCH', `${url}/${epic.id}`, { version: 2, description: 'dos' })).body.epic.version, 2, 'nothing changed');
  // Lo que cambia el servidor (completar y archivar) también sube la versión: quien la tenía abierta no la desarchiva sin querer.
  await api('POST', `/api/boards/${boardId}/cards`, { title: 'única', epic: epic.id, column: 'done' });
  assert.equal((await api('PATCH', `${url}/${epic.id}`, { version: 2, archived: false })).status, 409);
  assert.equal((await api('POST', `/api/boards/${boardId}/undo`)).status, 200);
  assert.equal((await api('PATCH', `${url}/${epic.id}`, { title: 'Sin versión se acepta' })).status, 200);
  const now = (await board()).epics.find((e) => e.id === epic.id);
  assert.equal((await api('DELETE', `${url}/${epic.id}`, { version: now.version })).status, 200);
});

test('the last board cannot be deleted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-last-'));
  const other = createServer(dir);
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const url = `http://127.0.0.1:${other.address().port}/api/boards`;
    const { boards } = await (await fetch(url)).json();
    const res = await fetch(`${url}/${boards[0].id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' } });
    assert.equal(res.status, 409);
  } finally {
    other.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('columns are created with a role, renamed, reordered and their role is unique', async () => {
  const { status, body } = await api('POST', `/api/boards/${boardId}/columns`, { name: 'Bloqueado', role: 'blocked' });
  assert.equal(status, 201);
  const id = body.column.id;
  assert.equal((await api('POST', `/api/boards/${boardId}/columns`, { name: 'Otro', role: 'blocked' })).status, 400);
  assert.equal((await api('POST', `/api/boards/${boardId}/columns`, { name: '' })).status, 400);
  await api('PATCH', `/api/boards/${boardId}/columns/${id}`, { name: 'Parado', index: 0 });
  const columns = (await board()).columns;
  assert.equal(columns[0].id, id);
  assert.equal(columns[0].name, 'Parado');
  assert.equal(columns.length, 4);
});

test('a column with a limit warns when a card takes it over, and never stops it: the whole column counts, paused ones too, archived ones do not', async () => {
  const b = `/api/boards/${(await api('POST', '/api/boards', { title: 'Con límite', lang: 'es' })).body.board.id}`;
  const doing = async () => (await api('GET', b)).body.board.columns.find((c) => c.role === 'doing');
  const set = async (limit) => api('PATCH', `${b}/columns/doing`, { limit, version: (await doing()).version });
  const add = async (fields = {}) => (await api('POST', `${b}/cards`, { title: 'x', column: 'doing', ...fields })).body;
  const patch = async (id, fields) => (await api('PATCH', `${b}/cards/${id}`, { ...fields, version: (await api('GET', b)).body.board.cards.find((c) => c.id === id).version })).body;

  assert.ok(!('limit' in await doing()), 'a board without limits is as it was');
  for (const bad of [-1, 1.5, 'dos', {}]) assert.match((await set(bad)).body.error, /^limit must be a whole number ≥ 0$/, JSON.stringify(bad));
  assert.equal((await set('2')).body.column.limit, 2);
  assert.equal((await api('POST', `${b}/columns`, { name: 'Otra', limit: 5 })).body.column.limit, 5);

  await add();
  const paused = await add({ paused: 'luego' });
  assert.deepEqual(paused.warnings, [], 'full, not over');
  assert.deepEqual((await add()).warnings, ['column "En curso" has 3 cards, over its limit of 2']);
  await add({ column: 'todo' });
  assert.deepEqual((await patch('T-4', { column: 'doing' })).warnings, ['column "En curso" has 4 cards, over its limit of 2']);
  assert.deepEqual((await patch('T-4', { title: 'y' })).warnings, [], 'only when it arrives');
  for (const id of ['T-1', 'T-2', 'T-3']) await patch(id, { archived: true });
  assert.deepEqual((await add()).warnings, []);

  for (const none of ['', 0, null]) {
    await set(1);
    assert.ok(!('limit' in (await set(none)).body.column), JSON.stringify(none));
  }
  assert.deepEqual((await add()).warnings, []);
});

test('a column or the catalogs changed by someone else are not overwritten: 409 with the current one', async () => {
  const { id, version } = (await api('POST', `/api/boards/${boardId}/columns`, { name: 'Vigilada' })).body.column;
  const url = `/api/boards/${boardId}/columns/${id}`;
  assert.equal((await board()).columns.find((c) => c.id === id).version, version);
  const second = (await api('PATCH', url, { name: 'Vigilada 2', version })).body.column;
  for (const [method, fields] of [['PATCH', { color: '#112233' }], ['DELETE', {}]]) {
    const { status, body } = await api(method, url, { ...fields, version });
    assert.equal(status, 409);
    assert.deepEqual(body.column, second);
  }
  assert.equal((await api('DELETE', url, { version: second.version })).status, 200);

  const { catalogs } = await board();
  const changed = (await api('PUT', `/api/boards/${boardId}/catalogs`, { validations: [...catalogs.validations, 'Otra'], version: catalogs.version })).body.catalogs;
  const refused = await api('PUT', `/api/boards/${boardId}/catalogs`, { validations: catalogs.validations, version: catalogs.version });
  assert.equal(refused.status, 409);
  assert.deepEqual(refused.body.catalogs, changed);
  const back = await api('PUT', `/api/boards/${boardId}/catalogs`, { validations: catalogs.validations, version: changed.version });
  assert.equal(back.body.catalogs.version, catalogs.version);
});

test('the settings of a board changed by someone else are not overwritten: 409 with the current ones', async () => {
  const url = `/api/boards/${(await api('POST', '/api/boards', { title: 'Ajustes' })).body.board.id}`;
  const read = async () => (await api('GET', url)).body.board;
  const { version } = await read();
  await api('POST', `${url}/cards`, { title: 'x' });
  assert.equal((await read()).version, version, 'it is only of its settings');
  const first = (await api('PATCH', url, { title: 'Otro', version })).body.board;
  const { status, body } = await api('PATCH', url, { title: 'Mío', archiveAfterH: 5, version });
  assert.equal(status, 409);
  assert.deepEqual(body.board, { title: 'Otro', mode: 'private', archiveAfterH: 24, version: first.version });
  assert.equal((await api('PATCH', url, { archiveAfterH: 5, version: first.version })).status, 200);
  assert.equal((await api('PATCH', url, { mode: 'shared' })).status, 200, 'without a version, as before');
  assert.deepEqual((({ title, mode, archiveAfterH }) => [title, mode, archiveAfterH])(await read()), ['Otro', 'shared', 5]);
});

test('undo of a given change undoes that one, not the last, and only once', async () => {
  const [a, b] = [(await api('POST', `/api/boards/${boardId}/cards`, { title: 'a' })).body.card, (await api('POST', `/api/boards/${boardId}/cards`, { title: 'b' })).body.card];
  const { change } = (await api('PATCH', `/api/boards/${boardId}/cards/${a.id}`, { column: 'doing' })).body;
  await api('PATCH', `/api/boards/${boardId}/cards/${b.id}`, { title: 'b2' });
  assert.equal((await api('POST', `/api/boards/${boardId}/undo`, { change })).status, 200);
  assert.equal((await card(a.id)).column, a.column);
  assert.equal((await card(b.id)).title, 'b2');
  assert.equal((await api('POST', `/api/boards/${boardId}/undo`, { change })).status, 404);
});

test('deleting a column with cards asks where to move them', async () => {
  const col = (await api('POST', `/api/boards/${boardId}/columns`, { name: 'Efímera' })).body.column.id;
  const t = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'En la efímera', column: col })).body.card;
  const refused = await api('DELETE', `/api/boards/${boardId}/columns/${col}`);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.cards, 1);
  assert.equal((await api('DELETE', `/api/boards/${boardId}/columns/${col}`, { moveTo: col })).status, 400);
  assert.equal((await api('DELETE', `/api/boards/${boardId}/columns/${col}`, { moveTo: 'done' })).status, 200);
  assert.equal((await card(t.id)).column, 'done');
  assert.ok(!(await board()).columns.some((c) => c.id === col));
});

test('a new card gets defaults, creator and owner, version 1 and the validations of the catalog', async () => {
  const { status, body } = await api('POST', `/api/boards/${boardId}/cards`, { title: 'Primera', tags: 'a, b, a' });
  assert.equal(status, 201);
  const c = body.card;
  assert.match(c.id, /^T-\d+$/);
  assert.equal(c.column, (await board()).columns[0].id);
  assert.equal(c.priority, 'medium');
  assert.deepEqual(c.tags, ['a', 'b']);
  assert.equal(c.creator, 'ana');
  assert.deepEqual(c.owners, ['ana']);
  assert.equal(c.owner, undefined);
  assert.equal(c.version, 1);
  assert.deepEqual(c.validations.map((v) => v.ok), (await board()).catalogs.validations.map(() => false));
  assert.equal((await api('POST', `/api/boards/${boardId}/cards`, { title: '' })).status, 400);
  assert.equal((await api('POST', `/api/boards/${boardId}/cards`, { title: 'x', priority: 'urgent' })).status, 400);
  assert.equal((await api('POST', `/api/boards/${boardId}/cards`, { title: 'x', column: 'nope' })).status, 400);
});

test('catalogs are edited per board, cards use them and a size in use cannot be removed', async () => {
  const { body } = await api('PUT', `/api/boards/${boardId}/catalogs`, {
    types: ['feature', 'bug'],
    sizes: [{ id: 'S', hours: 2 }, { id: 'M', hours: 6 }],
    validations: ['Tests', 'Revisado'],
  });
  assert.deepEqual(body.catalogs.types, ['feature', 'bug']);
  assert.equal((await api('PUT', `/api/boards/${boardId}/catalogs`, { sizes: [{ id: 'S', hours: -1 }] })).status, 400);
  const c = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Con talla', type: 'bug', size: 'M' })).body.card;
  assert.equal(c.estimateH, 6);
  assert.deepEqual(c.validations, [{ name: 'Tests', ok: false }, { name: 'Revisado', ok: false }]);
  assert.equal((await api('POST', `/api/boards/${boardId}/cards`, { title: 'x', type: 'epic' })).status, 400);
  assert.equal((await api('PUT', `/api/boards/${boardId}/catalogs`, { sizes: [{ id: 'S', hours: 2 }] })).status, 409);
  assert.equal((await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { estimateH: 3 })).body.card.estimateH, 3);
});

test('renaming or replacing something in use in the catalogs or in the groups takes its cards along, in one write', async () => {
  const { board: made } = (await api('POST', '/api/boards', { title: 'Catálogos' })).body;
  const url = `/api/boards/${made.id}`;
  const put = (body) => api('PUT', `${url}/catalogs`, body);
  await put({ types: ['bug', 'mejora'], sizes: [{ id: 'S', hours: 2 }, { id: 'L', hours: 16 }], validations: ['Tests', 'Vista'] });
  const { epic } = (await api('POST', `${url}/epics`, { title: 'Alta', groups: [{ code: 'API', title: 'Servidor' }, { code: 'WEB', title: 'Página' }] })).body;
  const { card: c } = (await api('POST', `${url}/cards`, { title: 'Una', type: 'bug', size: 'S', epic: epic.id, group: 'API', validations: [{ name: 'Tests', ok: true }] })).body;
  const now = async () => {
    const { board: b } = (await api('GET', url)).body;
    const { type, size, estimateH, group, validations, version } = b.cards[0];
    return { types: b.catalogs.types, type, size, estimateH, group, validations, version };
  };
  const first = await now();
  assert.equal((await put({ types: ['fallo', 'mejora'] })).status, 409, 'without saying what happens to the cards it is a removal');
  assert.equal((await put({ types: ['fallo', 'mejora'], rename: { types: { bug: 'otro' } } })).status, 400, 'the new one has to be in the list');
  assert.deepEqual(await now(), first, 'refused writes change nothing');
  const renamed = await put({ types: ['fallo', 'mejora'], sizes: [{ id: 'P', hours: 3 }, { id: 'L', hours: 16 }], validations: ['Pruebas', 'Vista'], rename: { types: { bug: 'fallo' }, sizes: { S: 'P' }, validations: { Tests: 'Pruebas' } } });
  assert.equal(renamed.status, 200);
  assert.deepEqual(await now(), { ...first, types: ['fallo', 'mejora'], type: 'fallo', size: 'P', validations: [{ name: 'Pruebas', ok: true }], version: first.version + 1 }, 'the estimate stays');
  await api('POST', `${url}/undo`, { change: renamed.body.change });
  assert.deepEqual(await now(), { ...first, version: first.version + 2 }, 'one entry, undone at once');
  // Los nombres cruzados se cambian una sola vez, y quitar uno en uso puede dejar la tarjeta sin él.
  await put({ types: ['mejora', 'bug'], rename: { types: { bug: 'mejora', mejora: 'bug' } } });
  assert.equal((await now()).type, 'mejora');
  await put({ types: ['bug'], rename: { types: { mejora: '' } } });
  assert.equal((await now()).type, '');
  const groups = await api('PATCH', `${url}/epics/${epic.id}`, { groups: [{ code: 'SRV', title: 'Servidor' }], rename: { groups: { API: 'SRV' } } });
  assert.equal(groups.status, 200);
  assert.equal((await now()).group, 'SRV');
  assert.equal((await api('PATCH', `${url}/epics/${epic.id}`, { groups: [] })).status, 409);
  assert.equal((await put({ sizes: [{ id: 'S', hours: null }, { id: 'L', hours: 16 }] })).status, 400, 'a size without hours is a mistake, not 0');
  assert.equal((await api('DELETE', url)).status, 200);
});

test('epics with groups, subtasks and dependencies are checked', async () => {
  const epic = (await api('POST', `/api/boards/${boardId}/epics`, { title: 'Alta', groups: [{ code: 'API', title: 'Servidor' }] })).body.epic;
  assert.match(epic.id, /^E-\d+$/);
  const parent = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Padre', epic: epic.id, group: 'API' })).body.card;
  const child = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Hija', parent: parent.id })).body.card;
  assert.equal(child.epic, epic.id);
  assert.equal(child.group, 'API');
  assert.equal((await api('POST', `/api/boards/${boardId}/cards`, { title: 'x', group: 'API' })).status, 400);
  assert.equal((await api('POST', `/api/boards/${boardId}/cards`, { title: 'x', epic: epic.id, group: 'WEB' })).status, 400);
  assert.equal((await api('PATCH', `/api/boards/${boardId}/cards/${parent.id}`, { parent: child.id })).status, 400);
  assert.equal((await api('PATCH', `/api/boards/${boardId}/cards/${parent.id}`, { dependsOn: [parent.id] })).status, 400);
  const dep = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Depende', dependsOn: [child.id] })).body.card;
  assert.deepEqual(dep.dependsOn, [child.id]);
  assert.equal((await api('PATCH', `/api/boards/${boardId}/epics/${epic.id}`, { groups: [] })).status, 409);
  assert.equal((await api('DELETE', `/api/boards/${boardId}/epics/${epic.id}`)).status, 409);
  assert.equal((await api('DELETE', `/api/boards/${boardId}/cards/${parent.id}`)).status, 409);
  assert.equal((await api('DELETE', `/api/boards/${boardId}/cards/${child.id}`)).status, 200);
  assert.deepEqual((await card(dep.id)).dependsOn, []);
});

test('a card can be blocked with a reason, and moving it to doing or further warns about unfinished dependencies', async () => {
  const base = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Base' })).body.card;
  const top = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Encima', dependsOn: [base.id], blocked: ' waiting for the OK ' })).body;
  assert.equal(top.card.blocked, 'waiting for the OK');
  assert.deepEqual(top.warnings, [], 'created in todo: before doing');
  const moved = await api('PATCH', `/api/boards/${boardId}/cards/${top.card.id}`, { column: 'doing', version: top.card.version });
  assert.match(moved.body.warnings.join(), new RegExp(base.id));
  const edited = await api('PATCH', `/api/boards/${boardId}/cards/${top.card.id}`, { title: 'Encima (2)', version: moved.body.card.version });
  assert.deepEqual(edited.body.warnings, [], 'only when it moves');
  await api('PATCH', `/api/boards/${boardId}/cards/${base.id}`, { column: 'done' });
  const after = await api('PATCH', `/api/boards/${boardId}/cards/${top.card.id}`, { column: 'done', version: edited.body.card.version });
  assert.deepEqual(after.body.warnings, []);
});

test('a due date is a day that exists, with no hour, and can be taken away', async () => {
  const url = (id) => `/api/boards/${boardId}/cards/${id}`;
  const plain = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Sin fecha' })).body.card;
  assert.equal(plain.due, '');
  const made = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Con fecha', due: ' 2028-02-29 ' })).body.card;
  assert.equal(made.due, '2028-02-29');
  for (const due of ['mañana', '2027-02-29', '2027-1-4', '14/01/2027', '2027-01-14T10:00', 20270114, true, { day: 14 }]) {
    const { status, body } = await api('PATCH', url(made.id), { due, version: made.version });
    assert.equal(status, 400, JSON.stringify(due));
    assert.match(body.error, /^invalid date \(.+\), use YYYY-MM-DD$/);
  }
  const none = (await api('PATCH', url(made.id), { due: null, version: made.version })).body.card;
  assert.deepEqual([none.due, none.version], ['', made.version + 1]);
  for (const id of [plain.id, made.id]) await api('DELETE', url(id));
});

test('a card is paused with a reason in its column, can also be blocked, and the pause goes away on reaching done', async () => {
  const url = (id) => `/api/boards/${boardId}/cards/${id}`;
  const made = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'En pausa', column: 'doing', paused: ' after the beta ', blocked: 'the supplier' })).body.card;
  assert.deepEqual([made.column, made.paused, made.blocked], ['doing', 'after the beta', 'the supplier']);
  const resumed = (await api('PATCH', url(made.id), { paused: '   ', version: made.version })).body.card;
  assert.equal(resumed.paused, '', 'no pause without a reason');
  const again = (await api('PATCH', url(made.id), { paused: 'other', version: resumed.version })).body.card;
  const done = (await api('PATCH', url(made.id), { column: 'done', version: again.version })).body.card;
  assert.deepEqual([done.paused, done.blocked], ['', 'the supplier']);
  await api('POST', `/api/boards/${boardId}/undo`, {});
  assert.deepEqual([(await card(made.id)).column, (await card(made.id)).paused], ['doing', 'other'], 'undo brings the pause back');
  await api('DELETE', url(made.id));
});

test('a body in many network chunks keeps every ñ, even one split between two chunks', async () => {
  for (const padding of ['', 'x']) {
    const long = `${padding}${'ñ'.repeat(100000)}`;
    const { status, body } = await api('POST', `/api/boards/${boardId}/cards`, { title: 'Diseño de la señal', description: long });
    assert.equal(status, 201);
    assert.equal(body.card.title, 'Diseño de la señal');
    assert.equal(body.card.description, long);
    await api('DELETE', `/api/boards/${boardId}/cards/${body.card.id}`);
  }
});

test('cards keep their order in the column and are renumbered when the gap runs out', async () => {
  const col = (await api('POST', `/api/boards/${boardId}/columns`, { name: 'Orden' })).body.column.id;
  const ids = [];
  for (const title of ['uno', 'dos', 'tres']) ids.push((await api('POST', `/api/boards/${boardId}/cards`, { title, column: col })).body.card.id);
  const orders = await Promise.all(ids.map(async (id) => (await card(id)).order));
  assert.ok(orders[0] < orders[1] && orders[1] < orders[2]);
  await api('PATCH', `/api/boards/${boardId}/cards/${ids[2]}`, { order: (orders[0] + orders[1]) / 2 });
  const inColumn = async () => (await board()).cards.filter((c) => c.column === col).sort((a, b) => a.order - b.order).map((c) => c.id);
  assert.deepEqual(await inColumn(), [ids[0], ids[2], ids[1]]);
  await api('PATCH', `/api/boards/${boardId}/cards/${ids[1]}`, { order: (await card(ids[0])).order + 1e-9 });
  assert.deepEqual(await inColumn(), [ids[0], ids[1], ids[2]]);
  assert.deepEqual(await Promise.all(ids.map(async (id) => (await card(id)).order)), [1, 2, 3]);
  const moved = (await api('PATCH', `/api/boards/${boardId}/cards/${ids[0]}`, { column: 'done' })).body.card;
  assert.ok(moved.order > Math.max(...(await board()).cards.filter((c) => c.column === 'done' && c.id !== moved.id).map((c) => c.order), 0));
});

test('saving over an old version gives 409 with the current card', async () => {
  const c = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Versiones' })).body.card;
  const v2 = (await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { title: 'Versiones 2', version: 1 })).body.card;
  assert.equal(v2.version, 2);
  const stale = await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { title: 'pisado', version: 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.card.title, 'Versiones 2');
  assert.equal((await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { title: 'sin versión' })).body.card.version, 3);
  assert.equal((await card(c.id)).updatedBy, 'ana');
  const refused = await api('DELETE', `/api/boards/${boardId}/cards/${c.id}`, { version: 2 });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.card.version, 3);
  assert.equal((await api('DELETE', `/api/boards/${boardId}/cards/${c.id}`, { version: 3 })).status, 200);
});

test('every write goes to the history with who, before and after, and can be filtered by card', async () => {
  const c = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Historia' })).body.card;
  await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { priority: 'high' });
  const { entries } = (await api('GET', `/api/boards/${boardId}/history?card=${c.id}`)).body;
  assert.equal(entries.length, 2);
  const [last, first] = entries;
  assert.equal(last.by, 'ana');
  assert.equal(last.changes[0].before.priority, 'medium');
  assert.equal(last.changes[0].after.priority, 'high');
  assert.equal(first.changes[0].before, null);
  const lines = fs.readFileSync(path.join(dataDir, 'boards', `${boardId}.history.jsonl`), 'utf8').trim().split('\n');
  assert.ok(lines.length >= 2);
});

test('undo reverts the last own change, one at a time', async () => {
  const c = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Deshacer' })).body.card;
  await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { title: 'Deshacer 2', tags: ['x'] });
  assert.equal((await api('POST', `/api/boards/${boardId}/undo`)).status, 200);
  const restored = await card(c.id);
  assert.equal(restored.title, 'Deshacer');
  assert.deepEqual(restored.tags, []);
  assert.equal(restored.version, 3);
  await api('POST', `/api/boards/${boardId}/undo`);
  assert.equal(await card(c.id), undefined);
});

test('a board goes back to how it was at a moment of its history, in one change that can be undone', async () => {
  const { id } = (await api('POST', '/api/boards', { title: 'Atrás' })).body.board;
  const url = `/api/boards/${id}`;
  const now = async () => (await api('GET', url)).body.board;
  const back = (body) => api('POST', `${url}/back`, body);
  const plain = ({ title, archiveAfterH, columns, catalogs, epics, cards }) => ({
    title, archiveAfterH, columns, catalogs, epics: epics.map(({ version, ...e }) => e), cards: cards.map(({ version, updatedAt, updatedBy, ...c }) => c).sort((a, b) => a.id.localeCompare(b.id)),
  });
  await api('POST', `${url}/epics`, { title: 'Pedidos', groups: [{ code: 'A', title: 'Alta' }] });
  await api('POST', `${url}/cards`, { title: 'Una', epic: 'E-1', group: 'A' });
  await api('POST', `${url}/cards`, { title: 'Dos', dependsOn: ['T-1'] });
  const to = (await api('POST', `${url}/cards`, { title: 'Tres', parent: 'T-2' })).body.change;
  const good = await now();
  // Lo que haría alguien que quiere estropearlo, y algo nuevo.
  await api('PATCH', url, { title: 'Roto', archiveAfterH: 3 });
  await api('PATCH', `${url}/cards/T-2`, { dependsOn: [], title: 'Rota' });
  for (const card of ['T-3', 'T-1']) assert.equal((await api('DELETE', `${url}/cards/${card}`)).status, 200);
  await api('DELETE', `${url}/epics/E-1`);
  await api('POST', `${url}/cards`, { title: 'Nueva' });
  await api('POST', `${url}/columns`, { name: 'De más' });
  const file = path.join(dataDir, 'boards', `${id}.json`);
  const bad = fs.readFileSync(file, 'utf8');

  const { status, body: plan } = await back({ to });
  assert.equal(status, 200);
  const kinds = (test) => plan.changes.filter(test).map((c) => c.id ?? c.kind).sort();
  assert.deepEqual(kinds((c) => !c.before), ['E-1', 'T-1', 'T-3'], 'what comes back');
  assert.deepEqual(kinds((c) => !c.after), ['T-4'], 'what goes away');
  assert.deepEqual(kinds((c) => c.before && c.after), ['T-2', 'board', 'columns']);
  assert.equal(plan.kept, false);
  assert.equal(fs.readFileSync(file, 'utf8'), bad, 'looking changes nothing');

  await api('POST', `${url}/cards`, { title: 'Otra más' });
  assert.equal((await back({ to, last: plan.last, apply: true })).status, 409, 'something changed since it was shown');
  const { last } = (await back({ to })).body;
  const { entry } = (await back({ to, last, apply: true })).body;
  assert.equal(entry.back, to);
  assert.deepEqual(plain(await now()), plain(good));
  assert.equal((await api('POST', `${url}/cards`, { title: 'Después' })).body.card.id, 'T-6', 'the numbers never go back');
  await api('POST', `${url}/undo`);
  assert.equal((await api('POST', `${url}/undo`)).body.entry.undoes, entry.id);
  assert.deepEqual((await now()).cards.map((c) => c.id).sort(), ['T-2', 'T-4', 'T-5']);
  assert.equal((await api('POST', `${url}/redo`)).status, 200);
  assert.deepEqual(plain(await now()), plain(good));
  assert.deepEqual((await back({ to })).body.changes, []);
  assert.deepEqual((await back({ to: 'start' })).body.changes.map((c) => [c.kind, c.id, c.after?.title]), [['epic', 'E-1', undefined], ['card', 'T-1', undefined], ['card', 'T-2', undefined], ['card', 'T-3', undefined]], 'before the first one');
  assert.equal((await back({ to: 'nada' })).status, 404);
  assert.equal((await back({})).status, 404);
});

test('going back leaves the extensions as they are, and says so', async () => {
  const { id } = (await api('POST', '/api/boards', { title: 'Extensiones' })).body.board;
  const url = `/api/boards/${id}`;
  const to = (await api('POST', `${url}/cards`, { title: 'Una' })).body.change;
  await api('PUT', `${url}/extensions`, { git: {} });
  await api('PATCH', `${url}/cards/T-1`, { title: 'Otra', branch: 'rama' });
  const { kept, last } = (await api('POST', `${url}/back`, { to })).body;
  assert.equal(kept, true);
  await api('POST', `${url}/back`, { to, last, apply: true });
  const { extensions, cards: [one] } = (await api('GET', url)).body.board;
  assert.deepEqual([extensions, one.title, one.branch], [{ git: {} }, 'Una', '']);
});

test('the last change can be undone after Atalaya is closed and opened, on a board with extensions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-again-'));
  const opened = async (work) => {
    const other = createServer(dir, { timers: false });
    await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
    const call = async (method, url, body = {}) => (await fetch(`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (other.address()).port}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    try { return await work(call); } finally { other.close(); other.closeAllConnections(); }
  };
  try {
    const id = await opened(async (call) => {
      const { board: { id: made } } = await (await call('POST', '/api/boards', { title: 'x' })).json();
      await call('PUT', `/api/boards/${made}/extensions`, { git: {} });
      await call('POST', `/api/boards/${made}/cards`, { title: 'a' });
      return made;
    });
    assert.equal(await opened(async (call) => (await call('POST', `/api/boards/${id}/undo`)).status), 200);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a change made with an AI says which one, apart from who it was for; the page and what is written on its own say nothing', async () => {
  const url = `/api/boards/${boardId}`;
  const as = async (client, method, path, body = {}) => {
    const res = await fetch(`${base}${url}${path}`, { method, headers: { 'content-type': 'application/json', ...(client !== undefined && { 'x-atalaya-client': client }) }, body: JSON.stringify(body) });
    return (await res.json());
  };
  const last = async () => (await api('GET', `${url}/history?limit=1`)).body.entries[0];
  const next = async () => (await api('GET', url)).body.undo;
  const { card: made } = await as('Claude%20Code', 'POST', '/cards', { title: 'De la IA' });
  assert.deepEqual([(await last()).by, (await last()).with, (await next()).with], ['ana', 'Claude Code', 'Claude Code']);
  const { card: again } = await as(undefined, 'PATCH', `/cards/${made.id}`, { title: 'Mía', version: made.version });
  assert.deepEqual(['with' in await last(), 'with' in await next()], [false, false]);
  // El nombre lo pone un programa: ni saltos, ni sin fin, ni mal escrito.
  const long = `Una IA ${'x'.repeat(32)}🙂`;
  await as(encodeURIComponent(`  Una\n\u0000IA ${'x'.repeat(32)}🙂${'x'.repeat(99)}`), 'PATCH', `/cards/${made.id}`, { title: 'Otra', version: again.version });
  assert.equal((await last()).with, long);
  await as('%', 'DELETE', `/cards/${made.id}`);
  assert.equal('with' in await last(), false);
  await as('Claude%20Code', 'POST', '/undo');
  assert.deepEqual([(await last()).with, (await next()).with], ['Claude Code', long], 'an undo is also signed');
  await api('POST', `${url}/cards`, { title: 'la última, de la página' });
});

test('redo does again what was undone, one at a time, until there is another own change', async () => {
  const undo = (body) => api('POST', `/api/boards/${boardId}/undo`, body);
  const redo = (body) => api('POST', `/api/boards/${boardId}/redo`, body);
  const next = async () => { const { undo: u, redo: r } = (await api('GET', `/api/boards/${boardId}`)).body; return [u, r].map((s) => s && [s.change.id, s.change.before?.title ?? null, s.change.after?.title ?? null, s.count]); };
  const c = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Uno' })).body.card;
  const { change } = (await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { title: 'Dos' })).body;
  assert.equal((await redo()).status, 404);
  assert.deepEqual(await next(), [[c.id, 'Uno', 'Dos', 1], null]);
  const undone = (await undo()).body.entry;
  assert.equal(undone.undoes, change);
  await undo();
  assert.equal(await card(c.id), undefined);
  assert.deepEqual((await next())[1], [c.id, null, 'Uno', 1], 'the last one undone goes first');
  assert.equal((await redo()).status, 200);
  assert.equal((await card(c.id)).title, 'Uno');
  assert.deepEqual(await next(), [[c.id, null, 'Uno', 1], [c.id, 'Uno', 'Dos', 1]]);
  const again = (await redo()).body.entry;
  assert.deepEqual([again.redoes, again.undoes, (await card(c.id)).title], [change, undefined, 'Dos']);
  assert.equal((await redo()).status, 404);
  assert.equal((await redo({ change })).status, 404, 'it is not undone any more');
  assert.equal((await undo({ change })).status, 200, 'what was redone can be undone again');
  assert.equal((await redo({ change })).status, 200);
  await undo();
  await api('PATCH', `/api/boards/${boardId}/cards/${c.id}`, { priority: 'high' });
  assert.deepEqual((await next())[1], null);
  assert.equal((await redo()).status, 404, 'another own change closes the way');
  assert.equal((await card(c.id)).title, 'Uno');
});

test('undo and redo refuse to leave a card pointing to something that is gone', async () => {
  const { epic, change } = (await api('POST', `/api/boards/${boardId}/epics`, { title: 'Pasajera' })).body;
  const c = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Dentro', epic: epic.id })).body.card;
  const refused = await api('POST', `/api/boards/${boardId}/undo`, { change });
  assert.deepEqual([refused.status, refused.body.error], [409, `${c.id} changed afterwards: undo it by hand`]);
  const now = await board();
  assert.ok(now.epics.some((e) => e.id === epic.id), 'everything stays as it was');
});

test('undo brings back a deleted column with its cards in place', async () => {
  const col = (await api('POST', `/api/boards/${boardId}/columns`, { name: 'Volverá' })).body.column.id;
  const t = (await api('POST', `/api/boards/${boardId}/cards`, { title: 'Dentro', column: col })).body.card;
  await api('DELETE', `/api/boards/${boardId}/columns/${col}`, { moveTo: 'todo' });
  await api('POST', `/api/boards/${boardId}/undo`);
  assert.ok((await board()).columns.some((c) => c.id === col));
  assert.equal((await card(t.id)).column, col);
});

test('undo refuses when someone else changed the object afterwards', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-undo-'));
  // Dos usuarios por turnos sobre la misma carpeta: nunca hay dos servidores a la vez.
  const as = async (id, steps) => {
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name: id, color: '#336699' } }));
    const s = createServer(dir);
    await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
    const call = async (method, url, body) => {
      const res = await fetch(`http://127.0.0.1:${s.address().port}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    };
    try { return await steps(call); } finally { s.close(); }
  };
  try {
    const { b, c } = await as('ana', async (call) => {
      const b = (await call('GET', '/api/boards')).body.boards[0].id;
      const c = (await call('POST', `/api/boards/${b}/cards`, { title: 'Compartida' })).body.card.id;
      await call('PATCH', `/api/boards/${b}/cards/${c}`, { title: 'Compartida 2' });
      return { b, c };
    });
    await as('luis', (call) => call('PATCH', `/api/boards/${b}/cards/${c}`, { priority: 'low' }));
    const undo = await as('ana', (call) => call('POST', `/api/boards/${b}/undo`));
    assert.equal(undo.status, 409);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
