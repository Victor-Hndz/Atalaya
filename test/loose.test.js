'use strict';
// Tarjetas sueltas (sin épica): archivado por tarjeta, automático al llegar a done (al momento o tras el plazo del tablero),
// pasar sueltas a una épica y su sitio en la exportación.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');

let dataDir;
let server;
let base;
let clock = new Date('2026-12-18T10:00:00Z');
const later = (hours) => { clock = new Date(clock.getTime() + hours * 36e5); };

async function api(method, url, body) {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

async function newBoard(archiveAfterH) {
  const id = (await api('POST', '/api/boards', { title: 'Sueltas' })).body.board.id;
  if (archiveAfterH !== undefined) assert.equal((await api('PATCH', `/api/boards/${id}`, { archiveAfterH })).status, 200);
  const url = (rest = '') => `/api/boards/${id}${rest}`;
  const board = async () => (await api('GET', url())).body.board;
  const card = async (cardId) => (await board()).cards.find((c) => c.id === cardId);
  const create = async (fields) => (await api('POST', url('/cards'), { title: 'x', ...fields })).body.card;
  const patch = async (cardId, fields) => api('PATCH', url(`/cards/${cardId}`), { ...fields, version: (await card(cardId)).version });
  return { id, url, board, card, create, patch };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-loose-'));
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ user: { id: 'ana', name: 'Ana', color: '#cc3333' } }));
  server = createServer(dataDir, { timers: false, now: () => clock });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('a board saved before loose cards gets archived per card, the date a card got done and a 24 h delay', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-old-'));
  fs.mkdirSync(path.join(dir, 'boards'));
  const old = {
    id: 'old', title: 'Viejo', mode: 'private',
    columns: [{ id: 'todo', name: 'Pendiente', role: 'todo' }, { id: 'done', name: 'Hecho', role: 'done' }],
    cards: [{ id: 'T-1', title: 'Hecha', column: 'done', order: 1, updatedAt: '2026-12-01T09:00:00.000Z' }, { id: 'T-2', title: 'Pendiente', column: 'todo', order: 1 }],
  };
  fs.writeFileSync(path.join(dir, 'boards', 'old.json'), JSON.stringify(old));
  const other = createServer(dir, { timers: false });
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const { board } = await (await fetch(`http://127.0.0.1:${other.address().port}/api/boards/old`)).json();
    assert.equal(board.archiveAfterH, 24);
    assert.deepEqual(board.cards.map((c) => [c.archived, c.doneAt]), [[false, '2026-12-01T09:00:00.000Z'], [false, '']]);
  } finally {
    other.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('with no delay a loose card is archived as it reaches done, in the same write; a card of an epic is not', async () => {
  const b = await newBoard(0);
  const { epic } = (await api('POST', b.url('/epics'), { title: 'E' })).body;
  const loose = await b.create();
  const inEpic = await b.create({ epic: epic.id });
  await b.patch(loose.id, { column: 'done' });
  await b.patch(inEpic.id, { column: 'done' });
  assert.deepEqual([(await b.card(loose.id)).archived, (await b.card(inEpic.id)).archived], [true, false]);
  assert.equal((await b.card(loose.id)).doneAt, clock.toISOString());
  const { entries } = (await api('GET', b.url(`/history?card=${loose.id}&limit=1`))).body;
  assert.deepEqual(entries[0].changes.map((c) => [c.before.archived, c.after.archived, c.after.column]), [[false, true, 'done']]);
  // Deshacer el movimiento lo trae de vuelta sin archivar.
  await api('POST', b.url('/undo'));
  await api('POST', b.url('/undo'));
  assert.deepEqual([(await b.card(loose.id)).archived, (await b.card(loose.id)).column], [false, 'todo']);
  // Restaurada en done, se queda a la vista: solo se archiva al volver a llegar.
  await b.patch(loose.id, { column: 'done' });
  await b.patch(loose.id, { archived: false });
  await b.patch(loose.id, { title: 'sigue a la vista' });
  assert.equal((await b.card(loose.id)).archived, false);
});

test('with a delay a loose card is archived by the periodic sweep once the delay is over, and undo skips it', async () => {
  const b = await newBoard();
  assert.equal((await b.board()).archiveAfterH, 24);
  const card = await b.create();
  await b.patch(card.id, { column: 'done' });
  later(23);
  await server.runTasks();
  assert.equal((await b.card(card.id)).archived, false);
  later(2);
  await server.runTasks();
  assert.equal((await b.card(card.id)).archived, true);
  const { entries } = (await api('GET', b.url('/history?limit=1'))).body;
  assert.equal(entries[0].via, 'auto-archive');
  // Deshacer no deshace el archivado automático: lo último del usuario es el movimiento, y la tarjeta ha cambiado después.
  assert.equal((await api('POST', b.url('/undo'))).status, 409);
  // Restaurar una hecha vuelve a contar el plazo desde ese momento.
  await b.patch(card.id, { archived: false });
  later(23);
  await server.runTasks();
  assert.equal((await b.card(card.id)).archived, false);
  later(2);
  await server.runTasks();
  assert.equal((await b.card(card.id)).archived, true);
});

test('any card can be archived and restored by hand, done or not; the delay is checked', async () => {
  const b = await newBoard();
  const card = await b.create();
  assert.equal((await b.patch(card.id, { archived: true })).body.card.archived, true);
  assert.equal((await b.patch(card.id, { archived: 'yes' })).status, 400);
  assert.equal((await b.patch(card.id, { archived: false })).body.card.archived, false);
  assert.equal((await api('PATCH', b.url(), { archiveAfterH: -1 })).status, 400);
  assert.equal((await api('PATCH', b.url(), { archiveAfterH: 'x' })).status, 400);
  assert.equal((await api('PATCH', b.url(), { archiveAfterH: 2.5 })).body.board.archiveAfterH, 2.5);
});

test('loose cards become an epic: a new one with these cards or an existing one, in one write', async () => {
  const b = await newBoard();
  const ids = [(await b.create()).id, (await b.create()).id, (await b.create()).id];
  const created = await api('POST', b.url('/epics'), { title: 'Creció', cards: ids.slice(0, 2) });
  assert.equal(created.status, 201);
  const board = await b.board();
  assert.deepEqual(board.cards.map((c) => c.epic), [created.body.epic.id, created.body.epic.id, '']);
  const { entries } = (await api('GET', b.url('/history?limit=1'))).body;
  assert.deepEqual(entries[0].changes.map((c) => c.kind), ['epic', 'card', 'card']);
  const { epic } = (await api('POST', b.url('/epics'), { title: 'Otra', groups: [{ code: 'G', title: 'Grupo' }] })).body;
  assert.equal((await api('PATCH', b.url(`/epics/${epic.id}`), { cards: [ids[0], ids[2]] })).status, 200);
  assert.deepEqual((await b.board()).cards.map((c) => [c.epic, c.group]), [[epic.id, ''], [created.body.epic.id, ''], [epic.id, '']]);
  assert.equal((await api('POST', b.url('/epics'), { title: 'Mal', cards: ['T-999'] })).status, 400);
  assert.equal((await api('PATCH', b.url(`/epics/${epic.id}`), { cards: 'T-1' })).status, 400);
});

test('Markdown export puts loose cards in their own section with their column, and archived per card; the round trip keeps them', async () => {
  const b = await newBoard(0);
  const { epic } = (await api('POST', b.url('/epics'), { title: 'Con épica' })).body;
  await b.create({ title: 'De la épica', epic: epic.id });
  const done = await b.create({ title: 'Suelta hecha' });
  await b.patch(done.id, { column: 'done' });
  await b.create({ title: 'Suelta en curso', column: 'doing' });
  const { content } = (await api('GET', b.url('/export?format=md'))).body;
  const loose = content.slice(content.indexOf('## Loose'));
  assert.ok(content.indexOf('## Columns') < content.indexOf('## Loose'));
  assert.ok(!content.slice(content.indexOf('## Columns'), content.indexOf('## Loose')).includes('Suelta'), 'loose cards are not under the columns');
  assert.match(loose, /- \[x\] T-\d+ Suelta hecha\n {2}- column: done\n(?: {2}- .*\n)* {2}- archived: yes/);
  assert.match(loose, /- \[ \] T-\d+ Suelta en curso\n {2}- column: doing/);
  const copy = (await api('POST', '/api/boards', { content, apply: true })).body.board;
  const pick = (cards) => cards.map(({ id, title, column, epic: e, archived }) => ({ id, title, column, epic: e, archived })).sort((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual(pick(copy.cards), pick((await b.board()).cards));
  assert.deepEqual((await api('POST', b.url('/import'), { content })).body.plan.change, []);
});

test('the JSON export keeps the date each card got done, and the delay of the board', async () => {
  const b = await newBoard(6);
  const card = await b.create();
  await b.patch(card.id, { column: 'done' });
  const { content } = (await api('GET', b.url('/export?format=json'))).body;
  later(1);
  const copy = (await api('POST', '/api/boards', { content, apply: true })).body.board;
  assert.equal(copy.archiveAfterH, 6);
  assert.equal(copy.cards[0].doneAt, (await b.card(card.id)).doneAt);
});
