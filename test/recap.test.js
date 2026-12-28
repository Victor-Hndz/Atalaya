'use strict';
// El resumen de lo que se hizo unos días: core/rules.js (recap) y cómo lo agrupa la página (core/page/logic.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { recap, dayOf } = require('../core/rules.js');
const logic = require('../core/page/logic.js');
const { createServer } = require('../core/server.js');

const columns = [['todo', 'Pendiente'], ['doing', 'En curso'], ['done', 'Hecho']].map(([id, name]) => ({ id, name, role: id, color: '' }));
const at = (day, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const card = (id, column, fields = {}) => ({ id, title: `Tarjeta ${id}`, column, order: 1, epic: '', blocked: '', archived: false, doneAt: '', createdAt: at(1), ...fields });
let n = 0;
const entry = (day, by, id, from, to, extra = {}) => ({ id: `e${n += 1}`, at: at(day), by, changes: [{ kind: 'card', id, before: from && card(id, from), after: to && card(id, to, { ...(from ? {} : { createdAt: at(day) }), updatedAt: at(day), updatedBy: by }) }], ...extra });
/** @returns {any} */
const board = (...cards) => ({ columns, epics: [], cards });
const run = (b, entries, days = {}) => recap(b, entries, { today: '2026-12-28', ...days });
const brief = (r) => r.cards.map((c) => `${c.id} ${c.from}>${c.to}`);

test('without dates it is the last day with changes before today; each card once, from where it started to where it ended', () => {
  const entries = [
    entry(24, 'ana', 'T-9', 'todo', 'doing'),
    entry(25, 'ana', 'T-1', 'todo', 'doing'), entry(25, 'luis', 'T-1', 'doing', 'done'),
    entry(25, 'ana', 'T-2', 'todo', 'doing'), entry(25, 'ana', 'T-2', 'doing', 'todo'),
    entry(25, 'luis', 'T-3', null, 'todo'), entry(25, 'luis', 'T-4', 'doing', null), entry(25, 'luis', 'T-5', null, 'todo'), entry(25, 'luis', 'T-5', 'todo', null),
    entry(28, 'ana', 'T-6', 'todo', 'done'),
  ];
  const r = run(board(card('T-1', 'done', { title: 'Otro nombre' }), card('T-2', 'todo', { blocked: 'x' }), card('T-3', 'todo')), entries);
  assert.deepEqual([r.from, r.to], ['2026-12-25', '2026-12-25'], 'Monday 28 shows Friday 25');
  assert.deepEqual(brief(r), ['T-1 Pendiente>Hecho', 'T-3 >Pendiente', 'T-4 En curso>'], 'finished first, deleted last');
  assert.deepEqual([r.finished, r.moved, r.created], [1, 0, 1]);
  assert.deepEqual([r.cards[0].title, r.cards[0].by], ['Otro nombre', ['ana', 'luis']]);
  assert.deepEqual([r.cards[2].gone, r.cards[0].gone], [true, undefined], 'a deleted card cannot be opened');
  assert.equal(r.cards[0].with, undefined);
  const helped = run(board(), [entry(25, 'ana', 'T-1', 'todo', 'doing', { with: 'Codex' }), entry(25, 'ana', 'T-1', 'doing', 'done', { with: 'Codex' })]);
  assert.deepEqual(helped.cards[0].with, ['Codex'], 'which AI moved it');
  assert.deepEqual(r.changed, ['T-2'], 'it went and came back');
  assert.deepEqual(r.blocked.map((c) => c.id), ['T-2']);
  assert.deepEqual(brief(run(board(), entries, { from: '2026-12-24', to: '2026-12-28' })).length, 5);
  assert.deepEqual(run(board(), []).from, '2026-12-27', 'with no history, yesterday');
});

test('what was undone does not count, unless it was done again; nor what is archived on its own or only reordered', () => {
  const move = entry(25, 'ana', 'T-1', 'todo', 'done');
  const undo = entry(26, 'ana', 'T-1', 'done', 'todo', { undoes: move.id });
  assert.deepEqual(brief(run(board(), [move, undo], { from: '2026-12-25', to: '2026-12-26' })), []);
  const redo = entry(27, 'ana', 'T-1', 'todo', 'done', { redoes: move.id });
  assert.deepEqual(brief(run(board(), [move, undo, redo], { from: '2026-12-25' })), ['T-1 Pendiente>Hecho']);
  assert.deepEqual(brief(run(board(), [move, undo, redo], { from: '2026-12-27' })), []);
  const archived = { id: 'a', at: at(26), by: 'ana', via: 'auto-archive', changes: [{ kind: 'card', id: 'T-1', before: card('T-1', 'done'), after: card('T-1', 'done', { archived: true }) }] };
  const reordered = { id: 'b', at: at(26), by: 'ana', changes: [{ kind: 'card', id: 'T-1', before: card('T-1', 'done'), after: card('T-1', 'done', { order: 7 }) }] };
  assert.deepEqual(run(board(), [archived, reordered], { from: '2026-12-26' }).changed, []);
});

test('what comes from another computer is of whoever did it and of the day they did it; joining a board creates nothing', () => {
  const late = entry(27, 'share', 'T-1', 'todo', 'done', { via: 'share', foreign: true });
  Object.assign(late.changes[0].after, { updatedAt: at(24), updatedBy: 'luis' });
  const joined = entry(27, 'share', 'T-2', null, 'done', { via: 'share', foreign: true });
  Object.assign(joined.changes[0].after, { createdAt: at(3), updatedAt: at(24), updatedBy: 'eva' });
  const r = run(board(), [late, joined]);
  assert.equal(r.from, '2026-12-24');
  assert.deepEqual([r.cards.length, r.cards[0].by, r.cards[0].via, r.finished, r.created, r.changed], [1, ['luis'], [], 1, 0, ['T-2']]);
  Object.assign(late.changes[0].after, { updatedAt: 'x' });
  assert.doesNotThrow(() => run(board(), [late]));
});

test('it says what is due today or earlier and is not done, the oldest first', () => {
  const b = board(card('T-1', 'todo', { due: '2026-12-28' }), card('T-2', 'doing', { due: '2026-12-20' }), card('T-3', 'todo', { due: '2026-12-29' }), card('T-4', 'done', { due: '2026-12-20' }),
    card('T-5', 'todo', { due: '2026-12-20', archived: true }), card('T-6', 'todo', { due: '2026-12-20', epic: 'E-1' }), card('T-7', 'todo', { due: '' }));
  b.epics.push({ id: 'E-1', archived: true });
  assert.deepEqual(run(b, []).due, [{ id: 'T-2', title: 'Tarjeta T-2', due: '2026-12-20' }, { id: 'T-1', title: 'Tarjeta T-1', due: '2026-12-28' }]);
});

test('the name of a column that is gone comes from the history; the day is the one of this computer, not of UTC', () => {
  const gone = { id: 'c', at: at(26), by: 'ana', changes: [{ kind: 'columns', id: null, before: [...columns, { id: 'x', name: 'Probando' }], after: columns }] };
  assert.deepEqual(brief(run(board(), [gone, entry(25, 'ana', 'T-1', 'x', 'doing')], { from: '2026-12-25' })), ['T-1 Probando>En curso']);
  for (const hour of [0, 23]) assert.equal(dayOf(new Date(2026, 11, 25, hour, 30)), '2026-12-25');
  assert.equal(dayOf('x'), '');
});

test('the page groups it by where each card ended, with what an extension adds, and copies it as text', () => {
  const T = { recapNew: 'Nueva', recapDeleted: 'borrada', recapDeletedGroup: 'Borradas', recapSame: 'Sin cambiar', recapCounts: '{0}/{1}/{2}', recapChanged: 'Otras: {0}', recapBlocked: 'Bloqueadas', recapDue: 'Vencen', dueWas: 'venció {0}', due_: 'vence {0}', withAi: 'con {0}' };
  const t = (key, ...args) => T[key].replace(/\{(\d)\}/g, (_, i) => args[i]);
  const b = board(card('T-1', 'done'), card('T-3', 'todo'), card('T-7', 'doing', { blocked: 'el proveedor', due: '2026-12-25' }));
  const r = run(b, [entry(25, 'ana', 'T-1', 'doing', 'done', { via: 'github' }), entry(25, 'luis', 'T-3', null, 'todo', { with: 'Codex' })]);
  const ctx = { t, lang: 'es', board: b, person: (id) => ({ name: id.toUpperCase() }), via: (name) => `«${name}»`, blocked: (x) => x, notes: { 'T-1': '2 h', 'T-7': '3 h' } };
  assert.deepEqual(logic.recapGroups(r, ctx).map((g) => [g.title, g.items.map((x) => `${x.id} ${x.sub} ${x.note}`.trim())]), [
    ['Hecho', ['T-1 En curso → Hecho · «github» 2 h']], ['Pendiente', ['T-3 Nueva → Pendiente · LUIS, con Codex']], ['Sin cambiar', ['T-7  3 h']],
  ]);
  assert.equal(logic.recapText(r, 'viernes', ctx, [['5 h', 'de reloj']]), [
    'viernes · 1/0/1 · 5 h de reloj', '', 'Hecho:', '- T-1 Tarjeta T-1 · En curso → Hecho · «github» · 2 h', '', 'Pendiente:', '- T-3 Tarjeta T-3 · Nueva → Pendiente · LUIS, con Codex',
    '', 'Sin cambiar:', '- T-7 Tarjeta T-7 · 3 h', '', 'Vencen:', '- T-7 Tarjeta T-7 · venció hace 3 días', '', 'Bloqueadas:', '- T-7 Tarjeta T-7 · el proveedor',
  ].join('\n'));
});

test('by HTTP: a day that does not exist or a period that ends before it starts is refused, and an extension that fails does not stop it', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-recap-'));
  const server = createServer(dataDir, { timers: false, now: () => new Date(2026, 11, 28, 9) });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/api/boards`;
  const call = async (url, method = 'GET', body = undefined) => {
    const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try {
    const { id } = (await call('', 'POST', { title: 'Resumen' })).body.board;
    await call(`/${id}/cards`, 'POST', { title: 'Nueva' });
    const today = (await call(`/${id}/recap?from=2026-12-28`)).body;
    assert.deepEqual([today.today, today.created, today.extensions], ['2026-12-28', 1, {}]);
    for (const bad of ['from=2026-02-31', 'from=ayer', 'to=../x', 'from=2026-12-28&to=2026-12-01']) assert.equal((await call(`/${id}/recap?${bad}`)).status, 400, bad);
    await call(`/${id}/extensions`, 'PUT', { hours: {} });
    const hours = require('../extensions/hours/server.js');
    const real = hours.recap;
    const log = console.error;
    try {
      hours.recap = () => { throw new Error('boom'); };
      console.error = () => {};
      const broken = await call(`/${id}/recap?from=2026-12-28`);
      assert.deepEqual([broken.status, broken.body.created], [200, 1]);
    } finally {
      hours.recap = real;
      console.error = log;
    }
  } finally {
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
