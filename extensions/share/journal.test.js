'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const J = require('./journal.js');

const card = (fields) => ({
  id: 'T-1', title: 'Uno', description: '', column: 'todo', order: 1, epic: '', group: '', parent: '', priority: 'medium',
  tags: [], dependsOn: [], type: '', size: '', estimateH: 0, validations: [], blocked: '', creator: 'ana', owners: ['ana'],
  archived: false, doneAt: '', createdAt: '2026-12-21T10:00:00.000Z', version: 1, updatedAt: '', updatedBy: 'ana', ...fields,
});
const columns = [{ id: 'todo', name: 'Pendiente', role: 'todo', color: '' }, { id: 'done', name: 'Hecho', role: 'done', color: '' }];
const catalogs = { types: ['tarea'], sizes: [{ id: 'S', hours: 2 }], validations: ['Probado'] };

// Una entrada con su reloj: hlc(1) es anterior a hlc(2) y node desempata.
const hlc = (ms, node = 'ana-pc1', c = 0) => J.formatHlc(Date.parse('2026-12-21T10:00:00.000Z') + ms, c, node);
const entry = (at, by, ops, extra = {}) => ({ v: 1, hlc: at, by, person: { name: by, color: '#123456' }, next: { T: 1, E: 1 }, ops, ...extra });
const withBorn = (ops, born) => ops.map((op) => ({ ...op, born }));
const base = () => entry(hlc(0), 'ana', [
  ...J.diff('columns', null, null, columns),
  ...J.diff('catalogs', null, null, catalogs),
  ...J.diff('board', null, null, { title: 'Compartido', archiveAfterH: 24 }),
  ...withBorn(J.diff('card', 'T-1', null, card()), hlc(0)),
]);
const boardOf = (entries) => J.materialize(J.replay(entries)).board;

test('a change becomes one operation per field: set, add and remove on lists, reorder, and delete', () => {
  const before = card({ tags: ['a', 'b'], owners: ['ana', 'luis'], validations: [{ name: 'Probado', ok: false }] });
  const after = card({ title: 'Otro', tags: ['b', 'c'], owners: ['luis', 'ana'], validations: [{ name: 'Probado', ok: true }], version: 2 });
  assert.deepEqual(J.diff('card', 'T-1', before, after), [
    { op: 'set', kind: 'card', id: 'T-1', field: 'title', value: 'Otro' },
    { op: 'remove', kind: 'card', id: 'T-1', field: 'tags', value: 'a' },
    { op: 'add', kind: 'card', id: 'T-1', field: 'tags', value: 'c' },
    { op: 'add', kind: 'card', id: 'T-1', field: 'validations', value: { name: 'Probado', ok: true } },
    { op: 'reorder', kind: 'card', id: 'T-1', field: 'owners', value: ['luis', 'ana'] },
  ]);
  assert.deepEqual(J.diff('card', 'T-1', after, null), [{ op: 'delete', kind: 'card', id: 'T-1' }]);
  assert.deepEqual(J.diff('card', 'T-1', after, { ...after, version: 9, updatedAt: 'x' }), [], 'write metadata is not shared');
  const created = J.diff('card', 'T-1', null, card());
  assert.ok(created.every((op) => op.op === 'set'));
  assert.ok(!created.some((op) => ['id', 'version', 'updatedAt', 'updatedBy'].includes(op.field)));
  assert.deepEqual(J.diff('columns', null, columns, [columns[1], columns[0]]), [{ op: 'reorder', kind: 'columns', id: null, field: 'columns', value: ['done', 'todo'] }]);
});

test('replaying the journals gives the same board whatever the order they arrive in', () => {
  const entries = [
    base(),
    entry(hlc(10), 'ana', withBorn(J.diff('card', 'T-1', card(), card({ title: 'De Ana', tags: ['x'] })), hlc(0))),
    entry(hlc(10, 'luis-pc'), 'luis', withBorn(J.diff('card', 'T-1', card(), card({ title: 'De Luis', tags: ['y'], column: 'done' })), hlc(0))),
    entry(hlc(20, 'luis-pc'), 'luis', withBorn(J.diff('card', 'T-2', null, card({ id: 'T-2', title: 'Dos' })), hlc(20, 'luis-pc'))),
  ];
  const expected = boardOf(entries);
  for (const order of [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]]) assert.deepEqual(boardOf(order.map((i) => entries[i])), expected);
  const t1 = expected.cards.find((c) => c.id === 'T-1');
  assert.equal(t1.title, 'De Luis', 'last change by clock wins; at the same time the node breaks the tie');
  assert.deepEqual(t1.tags, ['x', 'y'], 'adds to a list from both sides are kept');
  assert.equal(t1.column, 'done');
  assert.deepEqual(expected.cards.map((c) => c.id), ['T-1', 'T-2']);
  assert.equal(expected.title, 'Compartido');
});

test('an entry seen twice (a copy of a journal) counts once', () => {
  const add = entry(hlc(5), 'ana', withBorn([{ op: 'add', kind: 'card', id: 'T-1', field: 'tags', value: 'x' }], hlc(0)));
  const remove = entry(hlc(6, 'luis-pc'), 'luis', withBorn([{ op: 'remove', kind: 'card', id: 'T-1', field: 'tags', value: 'x' }], hlc(0)));
  assert.deepEqual(boardOf([base(), add, remove, add]).cards[0].tags, []);
});

test('two cards created with the same id on two computers are both kept: the later one gets a new id', () => {
  const mine = entry(hlc(10), 'ana', withBorn(J.diff('card', 'T-2', null, card({ id: 'T-2', title: 'Mía' })), hlc(10)), { next: { T: 3, E: 1 } });
  const theirs = entry(hlc(12, 'luis-pc'), 'luis', withBorn(J.diff('card', 'T-2', null, card({ id: 'T-2', title: 'Suya' })), hlc(12, 'luis-pc')), { next: { T: 3, E: 1 } });
  const edit = entry(hlc(30, 'luis-pc'), 'luis', withBorn([{ op: 'set', kind: 'card', id: 'T-2', field: 'title', value: 'Suya editada' }], hlc(12, 'luis-pc')));
  for (const order of [[base(), mine, theirs, edit], [edit, theirs, base(), mine]]) {
    const state = J.materialize(J.replay(order));
    assert.deepEqual(state.board.cards.map((c) => `${c.id} ${c.title}`), ['T-1 Uno', 'T-2 Mía', 'T-3 Suya editada']);
    assert.deepEqual(state.board.next, { T: 4, E: 1 });
    assert.equal(state.born.get(`card ${hlc(12, 'luis-pc')}`), 'T-3');
  }
});

test('a delete leaves a tombstone; a later change brings the card back', () => {
  const del = entry(hlc(10), 'ana', withBorn(J.diff('card', 'T-1', card(), null), hlc(0)));
  assert.deepEqual(boardOf([base(), del]).cards, []);
  const state = J.replay([base(), del]);
  assert.equal(state.objects.get('card T-1').deleted, true);
  const edit = entry(hlc(20, 'luis-pc'), 'luis', withBorn([{ op: 'set', kind: 'card', id: 'T-1', field: 'priority', value: 'high' }], hlc(0)));
  assert.equal(boardOf([edit, del, base()]).cards[0].priority, 'high');
});

test('the replay remembers who changed each object, when, and the clock of each field (the base of the next change)', () => {
  const edit = entry(hlc(10, 'luis-pc'), 'luis', withBorn([{ op: 'set', kind: 'card', id: 'T-1', field: 'title', value: 'Nuevo' }], hlc(0)));
  const state = J.replay([base(), edit]);
  const object = state.objects.get('card T-1');
  assert.equal(object.by, 'luis');
  assert.equal(object.at, '2026-12-21T10:00:00.010Z');
  assert.equal(object.clocks.title, hlc(10, 'luis-pc'));
  assert.equal(object.clocks.column, hlc(0));
  assert.deepEqual(state.people.luis, { name: 'luis', color: '#123456' });
});

test('references left dangling by changes made at the same time are repaired the same way everywhere', () => {
  const removeColumn = entry(hlc(10), 'ana', J.diff('columns', null, columns, [columns[1]]));
  const moveThere = entry(hlc(5, 'luis-pc'), 'luis', withBorn(J.diff('card', 'T-1', card(), card({ epic: 'E-9', group: 'G', parent: 'T-7', dependsOn: ['T-8'], type: 'nope', size: 'XL' })), hlc(0)));
  const [t1] = boardOf([base(), removeColumn, moveThere]).cards;
  assert.deepEqual([t1.column, t1.epic, t1.group, t1.parent, t1.dependsOn, t1.type, t1.size], ['done', '', '', '', [], '', '']);
  const loop = entry(hlc(30), 'ana', [
    ...withBorn(J.diff('card', 'T-2', null, card({ id: 'T-2', parent: 'T-1' })), hlc(30)),
    ...withBorn([{ op: 'set', kind: 'card', id: 'T-1', field: 'parent', value: 'T-2' }], hlc(0)),
  ]);
  const cards = boardOf([base(), loop]).cards;
  assert.deepEqual(cards.map((c) => `${c.id}<${c.parent}`), ['T-1<', 'T-2<T-1'], 'a parent loop is cut at the lowest id');
});

test('a card known only by a change, before its creation arrives, is incomplete and left out', () => {
  const edit = entry(hlc(10, 'luis-pc'), 'luis', withBorn([{ op: 'set', kind: 'card', id: 'T-5', field: 'title', value: 'Huérfana' }], hlc(5)));
  assert.deepEqual(boardOf([base(), edit]).cards.map((c) => c.id), ['T-1']);
});

test('reading a journal keeps whole lines, tolerates a half-written last line and skips broken lines in the middle', () => {
  const a = JSON.stringify(entry(hlc(1), 'ana', []));
  const b = JSON.stringify(entry(hlc(2), 'ana', []));
  const read = J.parseLines(Buffer.from(`${a}\n{"broken\n${b}\n{"half`));
  assert.deepEqual(read.entries.map((e) => e.hlc), [hlc(1), hlc(2)]);
  assert.equal(read.used, Buffer.byteLength(`${a}\n{"broken\n${b}\n`));
  assert.equal(read.broken, 1);
});

// Un cambio de un campo de T-1 hecho mirando el valor con reloj base (hlc(0): el de la creación).
const set = (field, value, baseClock = hlc(0), extra = {}) => ({ op: 'set', kind: 'card', id: 'T-1', field, value, born: hlc(0), base: baseClock, ...extra });
const t1Of = (entries) => boardOf(entries).cards.find((c) => c.id === 'T-1');
const permutations = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));

test('simple fields: a later change on top of what one saw wins without a mark', () => {
  const ana = entry(hlc(10), 'ana', [set('priority', 'high')]);
  const luis = entry(hlc(20, 'luis-pc'), 'luis', [set('priority', 'low', hlc(10))]);
  const t1 = t1Of([base(), ana, luis]);
  assert.equal(t1.priority, 'low');
  assert.deepEqual(t1.conflicts, {});
});

test('simple fields: two different values from the same base are a conflict; the last one is applied and both are kept', () => {
  const ana = entry(hlc(10), 'ana', [set('priority', 'high'), set('estimateH', 3), set('column', 'done')]);
  const luis = entry(hlc(20, 'luis-pc'), 'luis', [set('priority', 'low'), set('estimateH', 5), set('column', 'done')]);
  const t1 = t1Of([base(), ana, luis]);
  assert.deepEqual([t1.priority, t1.estimateH, t1.column], ['low', 5, 'done']);
  assert.deepEqual(Object.keys(t1.conflicts).sort(), ['estimateH', 'priority'], 'the same value from both sides is no conflict');
  assert.deepEqual(t1.conflicts.priority.values, [
    { by: 'ana', at: '2026-12-21T10:00:00.010Z', value: 'high' },
    { by: 'luis', at: '2026-12-21T10:00:00.020Z', value: 'low' },
  ]);
});

test('a due date: two days at once are a conflict, one put while another field changes is not, and what is no day never gets in', () => {
  const ana = entry(hlc(10), 'ana', [set('due', '2027-01-14')]);
  const both = t1Of([base(), ana, entry(hlc(20, 'luis-pc'), 'luis', [set('due', '2027-01-15')])]);
  assert.deepEqual([both.due, Object.keys(both.conflicts)], ['2027-01-15', ['due']]);
  const one = t1Of([base(), ana, entry(hlc(20, 'luis-pc'), 'luis', [set('estimateH', 5)])]);
  assert.deepEqual([one.due, one.estimateH, one.conflicts], ['2027-01-14', 5, {}]);
  const read = (due) => t1Of([base(), entry(hlc(5), 'ana', [set('due', '2027-01-01')]), entry(hlc(10), 'ana', [set('due', due, hlc(5))])]).due;
  assert.deepEqual(['2027-01-14', '', 'mañana', '2027-02-30', '2027-1-4', 5, null, ['2027-01-14']].map(read), ['2027-01-14', '', ...Array(6).fill('2027-01-01')]);
});

test('the limit of a column is set by one and removed by another, two at once in different columns stay, and one that is not a number does not get in', () => {
  /** @param {number[]} wanted */
  const limited = (...wanted) => columns.map((c, i) => (wanted[i] ? { ...c, limit: wanted[i] } : c));
  const steps = [base(), entry(hlc(10), 'ana', J.diff('columns', null, columns, limited(2)))];
  const limitsOf = (entries) => boardOf(entries).columns.map((c) => c.limit ?? 0);
  assert.deepEqual(limitsOf(steps), [2, 0]);
  assert.deepEqual(limitsOf([...steps, entry(hlc(20), 'luis', J.diff('columns', null, limited(2), columns), { base: hlc(10) })]), [0, 0]);
  assert.deepEqual(limitsOf([...steps, entry(hlc(11, 'luis'), 'luis', J.diff('columns', null, columns, limited(0, 5)))]), [2, 5]);
  const limits = [2, 0, -1, 1.5, '2', null, {}];
  const list = limits.map((limit, i) => ({ id: `c${i}`, name: 'C', role: '', color: '', limit }));
  assert.deepEqual(boardOf([base(), entry(hlc(10), 'ana', J.diff('columns', null, columns, list))]).columns.map((c) => c.limit), [2, ...Array(6).fill(undefined)]);
});

test('lists: adds and removes from both sides never clash', () => {
  const ana = entry(hlc(10), 'ana', [{ op: 'add', kind: 'card', id: 'T-1', field: 'tags', value: 'a', born: hlc(0) }, { op: 'add', kind: 'card', id: 'T-1', field: 'owners', value: 'luis', born: hlc(0) }]);
  const luis = entry(hlc(10, 'luis-pc'), 'luis', [{ op: 'add', kind: 'card', id: 'T-1', field: 'tags', value: 'b', born: hlc(0) }, { op: 'remove', kind: 'card', id: 'T-1', field: 'owners', value: 'ana', born: hlc(0) }]);
  const t1 = t1Of([base(), ana, luis]);
  assert.deepEqual([t1.tags, t1.owners, t1.conflicts], [['a', 'b'], ['luis'], {}]);
});

test('long text: changes to different lines merge against the base; the same line is a conflict', () => {
  const start = entry(hlc(5), 'ana', [set('description', 'uno\ndos\ntres\ncuatro')]);
  const ana = entry(hlc(10), 'ana', [set('description', 'UNO\ndos\ntres\ncuatro', hlc(5))]);
  const luis = entry(hlc(20, 'luis-pc'), 'luis', [set('description', 'uno\ndos\nTRES\ncuatro\ncinco', hlc(5))]);
  const merged = t1Of([base(), start, ana, luis]);
  assert.equal(merged.description, 'UNO\ndos\nTRES\ncuatro\ncinco');
  assert.deepEqual(merged.conflicts, {});
  const both = entry(hlc(30, 'luis-pc'), 'luis', [set('description', 'uno\nDOS de Luis\ntres\ncuatro', hlc(5))]);
  const ana2 = entry(hlc(25), 'ana', [set('description', 'uno\nDOS de Ana\ntres\ncuatro', hlc(5))]);
  const clash = t1Of([base(), start, ana2, both]);
  assert.equal(clash.description, 'uno\nDOS de Luis\ntres\ncuatro');
  assert.deepEqual(clash.conflicts.description.values.map((v) => v.by), ['ana', 'luis']);
});

test('long text: lines added at the same place by both are all kept, the earlier first', () => {
  const start = entry(hlc(5), 'ana', [set('description', 'uno')]);
  const ana = entry(hlc(10), 'ana', [set('description', 'uno\nde Ana', hlc(5))]);
  const luis = entry(hlc(20, 'luis-pc'), 'luis', [set('description', 'uno\nde Luis', hlc(5))]);
  const t1 = t1Of([base(), start, ana, luis]);
  assert.equal(t1.description, 'uno\nde Ana\nde Luis');
  assert.deepEqual(t1.conflicts, {});
});

test('order in the column never clashes, and equal positions are broken by the user id', () => {
  const two = entry(hlc(5), 'ana', withBorn(J.diff('card', 'T-2', null, card({ id: 'T-2', title: 'Dos', order: 2 })), hlc(5)));
  const luis = entry(hlc(10, 'luis-pc'), 'luis', [set('order', 3)]);
  const ana = entry(hlc(20), 'ana', [{ op: 'set', kind: 'card', id: 'T-2', field: 'order', value: 3, born: hlc(5), base: hlc(5) }]);
  const late = entry(hlc(30), 'ana', [set('order', 4)]);
  const cards = boardOf([base(), two, luis, ana]).cards;
  assert.deepEqual(cards.map((c) => c.conflicts), [{}, {}]);
  const sorted = [...cards].sort((a, b) => a.order - b.order).map((c) => c.id);
  assert.deepEqual(sorted, ['T-2', 'T-1'], 'same order: the card placed by ana goes before the one placed by luis');
  assert.equal(t1Of([base(), two, luis, ana, late]).order, 4, 'and the last one by clock wins');
});

test('deleting and editing: a later edit brings the card back with a warning', () => {
  const del = entry(hlc(10), 'ana', withBorn(J.diff('card', 'T-1', card(), null), hlc(0)));
  const edit = entry(hlc(20, 'luis-pc'), 'luis', [set('title', 'Sigue viva')]);
  const t1 = t1Of([base(), del, edit]);
  assert.equal(t1.title, 'Sigue viva');
  assert.deepEqual(t1.conflicts, { deleted: { by: 'ana', at: '2026-12-21T10:00:00.010Z' } });
});

test('resolving is one more entry: the mark goes away, and a new concurrent change marks again', () => {
  const ana = entry(hlc(10), 'ana', [set('title', 'De Ana')]);
  const luis = entry(hlc(20, 'luis-pc'), 'luis', [set('title', 'De Luis')]);
  const resolve = entry(hlc(30), 'ana', [set('title', 'De los dos', hlc(20, 'luis-pc'), { resolve: true })]);
  const t1 = t1Of([base(), ana, luis, resolve]);
  assert.deepEqual([t1.title, t1.conflicts], ['De los dos', {}]);
  const keep = entry(hlc(30), 'ana', [set('title', 'De Luis', hlc(20, 'luis-pc'), { resolve: true })]);
  assert.deepEqual(t1Of([base(), ana, luis, keep]).conflicts, {}, 'choosing the value already applied also resolves');
  const blind = entry(hlc(25, 'luis-pc'), 'luis', [set('title', 'Otra vez Luis', hlc(20, 'luis-pc'))]);
  assert.deepEqual(Object.keys(t1Of([base(), ana, luis, blind, resolve]).conflicts), ['title'], 'the resolution did not see the last change');
  const del = entry(hlc(10), 'ana', withBorn(J.diff('card', 'T-1', card(), null), hlc(0)));
  const edit = entry(hlc(20, 'luis-pc'), 'luis', [set('title', 'Sigue viva')]);
  const kept = entry(hlc(30, 'luis-pc'), 'luis', [{ op: 'resolve', kind: 'card', id: 'T-1', field: 'deleted', born: hlc(0) }]);
  assert.deepEqual(t1Of([base(), del, edit, kept]).conflicts, {});
});

test('every server ends with the same board and the same marks whatever the order the journals arrive in', () => {
  const entries = [
    base(),
    entry(hlc(5), 'ana', [set('description', 'uno\ndos')]),
    entry(hlc(10), 'ana', [set('title', 'De Ana'), set('description', 'UNO\ndos', hlc(5)), { op: 'add', kind: 'card', id: 'T-1', field: 'tags', value: 'a', born: hlc(0) }]),
    entry(hlc(10, 'luis-pc'), 'luis', [set('title', 'De Luis'), set('description', 'uno\nDOS', hlc(5)), set('order', 7)]),
    entry(hlc(15, 'eva-pc'), 'eva', [set('priority', 'low'), { op: 'add', kind: 'card', id: 'T-1', field: 'tags', value: 'e', born: hlc(0) }]),
    entry(hlc(30), 'ana', [set('title', 'Resuelto', hlc(10, 'luis-pc'), { resolve: true })]),
  ];
  const expected = boardOf(entries);
  for (const order of permutations(entries)) assert.deepEqual(boardOf(order), expected);
  const t1 = expected.cards[0];
  assert.deepEqual([t1.title, t1.description, t1.tags, t1.priority, t1.order, t1.conflicts], ['Resuelto', 'UNO\nDOS', ['a', 'e'], 'low', 7, {}]);
});

test('an automatic write made from a value that changed meanwhile is dropped, never a conflict', () => {
  const restore = entry(hlc(10), 'ana', [set('archived', false), set('doneAt', '2026-12-21T10:00:00.010Z')]);
  const sweep = entry(hlc(20, 'luis-pc'), 'luis', [set('archived', true)], { auto: true });
  const t1 = t1Of([base(), restore, sweep]);
  assert.deepEqual([t1.archived, t1.conflicts], [false, {}]);
  const onTop = entry(hlc(30, 'luis-pc'), 'luis', [set('archived', true, hlc(10))], { auto: true });
  assert.equal(t1Of([base(), restore, sweep, onTop]).archived, true, 'on top of the last value it applies');
  const twice = [entry(hlc(10), 'ana', [set('archived', true)], { auto: true }), entry(hlc(12, 'luis-pc'), 'luis', [set('archived', true)], { auto: true })];
  assert.deepEqual(t1Of([base(), ...twice]).conflicts, {}, 'two servers archiving the same card at once');
});

test('a link to a card renumbered by a clash of ids follows the card its author meant', () => {
  const mine = entry(hlc(10), 'ana', withBorn(J.diff('card', 'T-2', null, card({ id: 'T-2', title: 'Mía' })), hlc(10)));
  const theirs = entry(hlc(12, 'luis-pc'), 'luis', withBorn(J.diff('card', 'T-2', null, card({ id: 'T-2', title: 'Suya' })), hlc(12, 'luis-pc')));
  const link = entry(hlc(14, 'luis-pc'), 'luis', [
    set('parent', 'T-2', hlc(0), { refs: { 'T-2': hlc(12, 'luis-pc') } }),
    { op: 'add', kind: 'card', id: 'T-1', field: 'dependsOn', value: 'T-2', born: hlc(0), refs: { 'T-2': hlc(12, 'luis-pc') } },
  ]);
  const board = boardOf([base(), mine, theirs, link]);
  const t1 = board.cards.find((c) => c.id === 'T-1');
  assert.equal(board.cards.find((c) => c.id === 'T-3').title, 'Suya');
  assert.deepEqual([t1.parent, t1.dependsOn], ['T-3', ['T-3']]);
});

test('the hybrid clock always moves forward, also when the computer clock goes back, and passes what it has seen', () => {
  const clock = J.newClock();
  const first = J.tick(clock, 1000, 'ana-pc1');
  const second = J.tick(clock, 900, 'ana-pc1');
  assert.ok(second > first);
  J.observe(clock, J.formatHlc(5000, 3, 'luis-pc'));
  const third = J.tick(clock, 1000, 'ana-pc1');
  assert.ok(third > J.formatHlc(5000, 3, 'luis-pc'));
  assert.equal(J.hlcTime(third), new Date(5000).toISOString());
});

test('two very long texts changed at the same time are a clash, not a table that fills the memory', () => {
  const lines = (word) => Array.from({ length: 30000 }, (_, i) => word + i).join('\n');
  assert.equal(J.merge3(lines('a'), lines('b'), lines('c')), undefined);
});

test('the counter of the clock never needs a fifth digit, which would break the order of the text', () => {
  const clock = { t: 1000, c: 9998 };
  const made = [1, 2, 3].map(() => J.tick(clock, 0, 'x'));
  assert.deepEqual(made, [...made].sort());
  assert.ok(made.every((hlc) => /\/\d{4}\/x$/.test(hlc)));
});

test('an entry with a name that reaches every object, or a clock that is not one, is skipped', () => {
  const good = { v: 1, hlc: '2026-12-21T10:00:00.000Z/0000/ana-pc', by: 'ana', ops: [{ op: 'set', kind: 'card', id: 'T-1', field: 'title', value: 'x', born: 'b' }] };
  const [op] = good.ops;
  const bad = [
    { ...good, hlc: 'shell' }, { ...good, hlc: [good.hlc] }, { ...good, by: '__proto__' },
    ...['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'].flatMap((name) => [{ ...good, ops: [{ ...op, field: name }] }, { ...good, ops: [{ ...op, id: name }] }, { ...good, ops: [op, { ...op, kind: `ext:${name}` }] }]),
    { ...good, ops: [null] }, { ...good, ops: 'x' }, null,
  ];
  const read = J.parseLines(Buffer.from([...bad, good].map((x) => `${JSON.stringify(x)}\n`).join('')));
  assert.deepEqual([read.entries, read.broken], [[good], bad.length]);
  J.replay(read.entries);
  assert.deepEqual(Object.keys(Object.prototype), []);
});

test('a card with the birth of an epic is still a card, and the other way round', () => {
  const line = (n, kind, id) => ({ v: 1, hlc: `2026-12-28T10:00:00.00${n}Z/0000/x`, by: 'x', ops: [{ op: 'set', kind, id, born: 'uno', field: 'title', value: kind }] });
  for (const kinds of [['epic', 'card'], ['card', 'epic']]) {
    const { objects } = J.replay(kinds.map((kind, i) => line(i, kind, kind === 'card' ? 'T-1' : 'E-1')));
    assert.deepEqual([...objects.keys()].sort(), ['card T-1', 'epic E-1']);
  }
});

test('what the random lines found: an operation without a field, repeated keys, and an order that does not depend on the language of the computer', () => {
  const op = (kind, id, field, value) => ({ op: 'set', kind, id, field, value, ...(id && { born: id }) });
  const line = (n, by, ops) => ({ v: 1, hlc: `2026-12-28T10:00:00.00${n}Z/0000/${by}`, by, ops });
  const { board } = J.materialize(J.replay([
    line(0, 'ana', [op('columns', null, 'columns', [{ id: 'a', name: 'Una' }, { id: 'a', name: 'Otra' }]), op('catalogs', null, 'types', ['t', 't']), op('catalogs', null, 'sizes', [{ id: 'S', hours: 1 }, { id: 'S', hours: 2 }, { id: '', hours: 3 }]),
      op('epic', 'E-1', 'title', 'e'), op('epic', 'E-1', 'groups', [{ code: 'A', title: 'x' }])]),
    line(1, 'ana', [op('epic', 'E-1', 'groups', [{ code: 'B', title: 'y' }, { code: 'B', title: 'z' }])]),
    ...['ana', 'Zoe'].map((by, i) => line(2 + i, by, [op('card', `T-${i + 1}`, 'title', by), op('card', `T-${i + 1}`, 'column', 'a'), op('card', `T-${i + 1}`, 'order', 1), op('card', `T-${i + 1}`, undefined, 'x'), op('card', `T-${i + 1}`, 'title', ' \n ')])),
  ]));
  assert.deepEqual(board.columns.map((c) => c.name), ['Una'], 'the first one counts');
  assert.deepEqual([board.catalogs.types, board.catalogs.sizes], [['t'], [{ id: 'S', hours: 1 }]]);
  assert.deepEqual(board.epics[0].groups, [{ code: 'A', title: 'x' }]);
  assert.ok(board.cards.every((c) => !('undefined' in c)));
  assert.deepEqual(board.cards.sort((a, b) => a.order - b.order).map((c) => c.title), ['Zoe', 'ana'], 'capital letters first, everywhere');
});
