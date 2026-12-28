'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const logic = require('../core/page/logic.js');
const { createServer } = require('../core/server.js');

const T = { priority: 'Prioridad', high: 'Alta', medium: 'Media', low: 'Baja', epic: 'Épica', blocked_: 'Bloqueada', paused: 'En pausa', none: '—', owners: 'Propietarios', parent: 'Subtarea de', dependsOn: 'Depende de', subtasks_: 'Subtareas', tags: 'Etiquetas', validations: 'Validaciones', copyFooter: 'Mueve {0} en «{1}».', hCreated: 'creó {0} «{1}»', sCreated: 'crear {0} «{1}»', sDeleted: 'borrar {0} «{1}»', andMore: '{0} y {1} más', hDeleted: 'borró {0} «{1}»', hMoved: 'de «{0}» a «{1}»', hReordered: 'reordenó {0}', yes: 'sí', no: 'no' };
const t = (key, ...args) => (T[key] ?? key).replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
const card = (fields) => ({ id: 'T-1', title: 'Uno', description: '', column: 'todo', epic: '', group: '', parent: '', priority: 'medium', tags: [], dependsOn: [], type: '', size: '', estimateH: 0, validations: [], blocked: '', owners: [], ...fields });
const board = {
  title: 'Demo',
  columns: [{ id: 'todo', name: 'Pendiente' }, { id: 'doing', name: 'En curso', role: 'doing' }, { id: 'done', name: 'Hecho', role: 'done' }],
  epics: [{ id: 'E-1', title: 'Alta', color: '#7c3aed', groups: [{ code: 'FORM', title: 'Formulario' }, { code: 'MAIL', title: 'Correo' }] }, { id: 'E-2', title: 'Rediseño', color: '', groups: [] }],
  cards: [],
};
const ctx = { isDone: (c) => c.column === 'done', openDeps: (c) => c.dependsOn.filter((id) => id !== 'T-9') };

test('what a board lacks to enable an extension: column roles and other extensions', () => {
  const extension = { roles: ['doing', 'merged'], requires: ['git'] };
  assert.deepEqual(logic.missingFor(extension, board), { roles: ['merged'], requires: ['git'] });
  assert.deepEqual(logic.missingFor(extension, { ...board, extensions: { git: {} } }), { roles: ['merged'], requires: [] });
  assert.deepEqual(logic.missingFor({}, board), { roles: [], requires: [] });
});

test('a colour goes to the three controls of the picker and back', () => {
  assert.deepEqual(logic.hexToHsl('#ff0000'), [0, 100, 50]);
  assert.deepEqual(logic.hexToHsl('#808080'), [0, 0, 50]);
  assert.deepEqual([[120, 100, 50], [0, 0, 100], [300, 70, 0], [240, 100, 50]].map((x) => logic.hslToHex(...x)), ['#00ff00', '#ffffff', '#000000', '#0000ff']);
  const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const color of logic.SWATCHES) {
    const back = parts(logic.hslToHex(...logic.hexToHsl(color)));
    assert.ok(parts(color).every((v, i) => Math.abs(v - back[i]) <= 4), `${color} → ${back}`);
  }
});

test('the answer of a chat is imported without its code fence; other text stays as it is', () => {
  const md = '---\nformat: atalaya/1\n---\n\n# Demo\n';
  assert.equal(logic.unfence(`Claro, aquí lo tienes:\r\n\r\n\`\`\`markdown\r\n${md.trim().replace(/\n/g, '\r\n')}\r\n\`\`\`\r\n¿Algo más?`), md);
  assert.equal(logic.unfence(md), md);
  const inside = `${md}\n- [ ] T-1 Uno\n\n  \`\`\`\n  # code\n  \`\`\`\n`;
  assert.equal(logic.unfence(inside), inside, 'a code block in a description is not the answer');
  assert.equal(logic.unfence('{"title": "x"}'), '{"title": "x"}');
});

test('the tour bubble goes next to its target and never leaves the window', () => {
  const view = { width: 1000, height: 700 };
  const bubble = { width: 340, height: 180 };
  const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
  const place = (target, v = view) => logic.placeBubble(target, bubble, v);
  assert.equal(place(rect(300, 20, 100, 30)).side, 'below');
  assert.equal(place(rect(20, 640, 200, 30)).side, 'above');
  assert.equal(place(rect(0, 100, 260, 500)).side, 'right');
  assert.equal(place(rect(600, 0, 400, 700)).side, 'left');
  assert.equal(place(rect(0, 0, 1000, 700)).side, 'inside');
  for (const v of [view, { width: 375, height: 667 }]) {
    for (const target of [rect(-50, -20, 80, 40), rect(-300, 100, 100, 40), rect(v.width - 40, v.height - 30, 200, 60), rect(0, 0, v.width, v.height), rect(10, 300, 20, 20)]) {
      const { bubble: at, ring } = place(target, v);
      assert.ok(at.left >= 8 && at.top >= 8 && at.left + bubble.width <= v.width && at.top + bubble.height <= v.height, JSON.stringify([v, target, at]));
      assert.ok(ring.width >= 0 && ring.height >= 0 && ring.left >= 0 && ring.top >= 0 && ring.left + ring.width <= v.width && ring.top + ring.height <= v.height, JSON.stringify([v, target, ring]));
    }
  }
});

test('every colour offered has its name in both languages, and its text is readable', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'core', 'page', 'index.html'), 'utf8');
  const names = [...page.matchAll(/swatchNames: (\[[^\]]+\])/g)].map(([, list]) => new Function(`return ${list}`)());
  assert.equal(names.length, 2);
  for (const list of [logic.SWATCHES, ...names]) assert.equal(new Set(list).size, logic.SWATCHES.length);
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const color of [...logic.SWATCHES, '#777777', '#767676', '#d00000', '#008a00']) {
    const [dark, clear] = [light(color), light(logic.inkFor(color))].sort((a, b) => a - b);
    assert.ok((clear + 0.05) / (dark + 0.05) >= 4.5, `${color} with ${logic.inkFor(color)}`);
  }
});

test('the guide has the same texts in Spanish and English', () => {
  const { GUIDE_TEXTS, TOUR } = new Function(`${fs.readFileSync(path.join(__dirname, '..', 'core', 'page', 'guide.js'), 'utf8')}; return { GUIDE_TEXTS, TOUR };`)();
  assert.deepEqual(Object.keys(GUIDE_TEXTS.es), Object.keys(GUIDE_TEXTS.en));
  for (const { id } of TOUR) for (const lang of ['es', 'en']) assert.equal(GUIDE_TEXTS[lang][`tour_${id}`]?.length, 2, `${lang} ${id}`);
});

test('the ink on a person colour is dark on light colours and white on dark ones', () => {
  assert.equal(logic.inkFor('#ffd400'), '#000000');
  assert.equal(logic.inkFor('#1d4ed8'), '#ffffff');
  assert.equal(logic.inkFor('nonsense'), '#ffffff');
});

test('the filters combine text (also extension fields), type, priority, tag, owner, blocked, done and extension filters', () => {
  const c = card({ title: 'Formulario', branch: 'feature/alta', type: 'error', priority: 'high', tags: ['web'], owners: ['eva'], blocked: '' });
  assert.ok(logic.cardMatches(c, { text: 'FEATURE/ALTA' }, ctx));
  assert.ok(!logic.cardMatches(c, { text: 'otra' }, ctx));
  assert.ok(logic.cardMatches(c, { type: 'error', priority: 'high', tag: 'web', owner: 'eva' }, ctx));
  assert.ok(!logic.cardMatches(c, { owner: '-' }, ctx));
  assert.ok(logic.cardMatches(card(), { owner: '-' }, ctx));
  assert.ok(!logic.cardMatches(c, { blocked: true }, ctx));
  assert.ok(logic.cardMatches(card({ blocked: 'esperando' }), { blocked: true }, ctx));
  assert.ok(!logic.cardMatches(card({ dependsOn: ['T-2'] }), { blocked: true }, ctx), 'an open dependency is not a block');
  // Las pausadas: todas, sin ellas o solo ellas.
  const [going, paused] = [card({}), card({ paused: 'la beta va antes', blocked: 'el proveedor' })];
  for (const [value, shown] of [['', [true, true]], ['no', [true, false]], ['only', [false, true]]]) assert.deepEqual([going, paused].map((x) => logic.cardMatches(x, { paused: value }, ctx)), shown, value);
  assert.equal(logic.countFilters({ paused: 'no' }), 1);
  assert.equal(logic.summary([going, paused], ctx).paused, 1);
  assert.match(logic.shortText(paused, { board: { columns: [], epics: [] }, t }), /BLOQUEADA: el proveedor · EN PAUSA: la beta va antes/);
  assert.ok(!logic.cardMatches(card({ column: 'done' }), { hideDone: true }, ctx));
  const extFilters = [{ id: 'branch', match: (x, v) => x.branch === v }];
  assert.ok(logic.cardMatches(c, { ext: { branch: 'feature/alta' } }, { ...ctx, extFilters }));
  assert.ok(!logic.cardMatches(c, { ext: { branch: 'main' } }, { ...ctx, extFilters }));
});

test('a column with a limit counts all its cards, whatever the filters show, and says how many are over', () => {
  const column = { id: 'doing', limit: 2 };
  const [open, archived] = [{ id: 'E-1' }, { id: 'E-2', archived: true }];
  const inside = [card({ paused: 'luego' }), card({ epic: 'E-1' }), card({ blocked: 'x' }), card({ archived: true }), card({ epic: 'E-2' })].map((c) => ({ ...c, column: 'doing' }));
  assert.deepEqual(logic.columnLoad({ epics: [open, archived], cards: [...inside, card()] }, column), { count: 3, over: 1 });
  assert.deepEqual(logic.columnLoad({ epics: [], cards: inside.slice(0, 2) }, column), { count: 2, over: 0 });
  const after = [{ id: 'a', name: 'A' }, { ...column, name: 'En curso' }];
  assert.equal(logic.describeChange({ kind: 'columns', before: [after[0], { id: 'doing', name: 'En curso' }], after }, { t }), 'columns: A, En curso → A, En curso (2)');
});

test('columns fill the width with a minimum and empty ones become a narrow strip, or hide', () => {
  const counts = { todo: 2, doing: 0, done: 1 };
  const all = logic.columnTracks(board.columns, counts, false);
  assert.equal(all.template, 'minmax(232px, 1fr) 46px minmax(232px, 1fr)');
  assert.deepEqual(all.shown.map((x) => x.narrow), [false, true, false]);
  assert.deepEqual(logic.columnTracks(board.columns, counts, true).shown.map((x) => x.column.id), ['todo', 'done']);
  const blank = logic.columnTracks(board.columns, {}, false);
  assert.ok(blank.shown.every((x) => !x.narrow) && !blank.template.includes('46px'), 'an empty board shows its columns in full');
});

test('the page offers to clear the filters only when there is one', () => {
  for (const none of [undefined, {}, { text: '', blocked: false, ext: { 'git.branch': '' } }]) assert.equal(logic.hasFilters(none), false);
  for (const some of [{ text: 'a' }, { hideDone: true }, { ext: { 'git.branch': 'main' } }]) assert.equal(logic.hasFilters(some), true);
  assert.equal(logic.countFilters(undefined), 0);
  assert.equal(logic.countFilters({ text: 'a', hideDone: true, type: 'bug', blocked: true, ext: { 'git.branch': 'main', 'git.project': '' } }), 3);
  const off = logic.shownFilters({ type: 'bug', ext: { 'git.branch': 'main', 'github.pull': '#5' } }, [{ id: 'github.pull' }]);
  assert.deepEqual(off, { type: 'bug', ext: { 'github.pull': '#5' } }, 'an extension that was turned off does not filter, so it does not count');
  for (const none of [undefined, null, {}]) assert.equal(logic.hasFilters(logic.shownFilters(none, [])), false);
});

test('an epic view has one lane per group, empty ones included, and a lane for cards without group', () => {
  const cards = [card({ id: 'T-1', epic: 'E-1', group: 'FORM' }), card({ id: 'T-2', epic: 'E-1' })];
  const result = logic.lanes(cards, board.epics, 'group', 'E-1', { noGroup: 'Sin grupo', noEpic: 'Sin épica' });
  assert.deepEqual(result.map((l) => [l.key, l.cards.map((c) => c.id)]), [['E-1:FORM', ['T-1']], ['E-1:MAIL', []], ['E-1:', ['T-2']]]);
  const byEpic = logic.lanes([...cards, card({ id: 'T-3' })], board.epics, 'epic', '', { noGroup: 'Sin grupo', noEpic: 'Sin épica' });
  assert.deepEqual(byEpic.map((l) => l.title), ['Alta', 'Sin épica']);
  assert.equal(logic.lanes(cards, board.epics, '', '', {}).length, 1);
});

test('loose cards can be grouped by their first tag or by their main owner', () => {
  const cards = [card({ id: 'T-1', tags: ['web', 'api'], owners: ['eva', 'luis'] }), card({ id: 'T-2', tags: ['api'] }), card({ id: 'T-3' })];
  const labels = { noTag: 'Sin etiqueta', noOwner: 'Sin propietario' };
  assert.deepEqual(logic.lanes(cards, [], 'tag', '', labels).map((l) => [l.key, l.title, l.cards.map((c) => c.id)]), [['#api', 'api', ['T-2']], ['#web', 'web', ['T-1']], ['#', 'Sin etiqueta', ['T-3']]]);
  assert.deepEqual(logic.lanes(cards, [], 'owner', '', { ...labels, person: (id) => id.toUpperCase() }).map((l) => [l.key, l.title, l.cards.map((c) => c.id)]), [['@eva', 'EVA', ['T-1']], ['@', 'Sin propietario', ['T-2', 'T-3']]]);
});

test('what a view shows: all, an epic, the loose cards; archived cards and cards of archived epics only with show archived', () => {
  const epics = [{ id: 'E-1', archived: false }, { id: 'E-2', archived: true }];
  const vctx = { epics, showArchived: false };
  const cards = [card({ id: 'T-1', epic: 'E-1' }), card({ id: 'T-2', epic: 'E-2' }), card({ id: 'T-3' }), card({ id: 'T-4', archived: true }), card({ id: 'T-5', epic: 'E-1', archived: true })];
  const shown = (view, more = {}) => cards.filter((c) => logic.inView(c, view, { ...vctx, ...more })).map((c) => c.id);
  assert.deepEqual(shown(''), ['T-1', 'T-3']);
  assert.deepEqual(shown('', { showArchived: true }), ['T-1', 'T-2', 'T-3', 'T-4', 'T-5']);
  assert.deepEqual(shown('E-1'), ['T-1']);
  assert.deepEqual(shown('E-2'), ['T-2'], 'the view of an archived epic shows its cards');
  assert.deepEqual(shown(logic.LOOSE), ['T-3']);
  assert.deepEqual(shown(logic.LOOSE, { showArchived: true }), ['T-3', 'T-4']);
});

test('the summary counts done, blocked (only cards with a reason) and estimated hours', () => {
  const cards = [card({ column: 'done', estimateH: 2 }), card({ blocked: 'PR', estimateH: 1.5 }), card({ dependsOn: ['T-2'] })];
  assert.deepEqual(logic.summary(cards, ctx), { done: 1, total: 3, blocked: 1, paused: 0, estimate: 3.5 });
});

test('the archive lists archived epics and archived cards by tab, with search', () => {
  const b = {
    epics: [{ id: 'E-1', title: 'Alta', archived: true, completed: true }, { id: 'E-2', title: 'Viva', archived: false }],
    cards: [card({ id: 'T-1', title: 'Suelta vieja', archived: true }), card({ id: 'T-2', title: 'De épica', epic: 'E-2', archived: true }), card({ id: 'T-3', title: 'De la archivada', epic: 'E-1' }), card({ id: 'T-4', title: 'Viva' })],
  };
  const ids = (tab, text) => logic.archiveList(b, tab, text).map((x) => `${x.kind} ${x.item.id}`);
  assert.deepEqual(ids('epics'), ['epic E-1']);
  assert.deepEqual(ids('loose'), ['card T-1']);
  assert.deepEqual(ids('all'), ['epic E-1', 'card T-1', 'card T-2']);
  assert.deepEqual(ids('all', 'VIEJA'), ['card T-1']);
  assert.deepEqual(ids('all', 'e-1'), ['epic E-1']);
});

test('the short copy has the basics and the badges; the full copy is a self-contained prompt', () => {
  const b = { ...board, cards: [card({ id: 'T-2', title: 'Dos', column: 'done' }), card({ id: 'T-3', title: 'Hija', parent: 'T-1' })] };
  const c = card({ epic: 'E-1', group: 'FORM', priority: 'high', dependsOn: ['T-2'], owners: ['eva'], description: 'Detalle', validations: [{ name: 'Probado', ok: true }] });
  const short = logic.shortText(c, { board: b, t, badges: () => ['⎇ feature/alta'] });
  assert.equal(short, 'T-1 · Uno\nPendiente · prioridad alta · Épica «Alta» › FORM Formulario · ⎇ feature/alta');
  const full = logic.fullText(c, { board: b, t, person: () => ({ name: 'Eva' }), fields: () => [['Rama', 'feature/alta']] });
  for (const part of ['Propietarios: Eva', 'Depende de: T-2 (Hecho)', 'Subtareas: T-3 Hija (Pendiente)', 'Rama: feature/alta', 'Detalle', '[x] Probado', 'Mueve T-1 en «Demo».']) assert.ok(full.includes(part), part);
});

test('a card that just reached a done column is detected once', () => {
  const done = new Set(['done']);
  const previous = new Map([['T-1', 'doing'], ['T-2', 'done']]);
  assert.deepEqual([...logic.newlyDone(previous, [card({ id: 'T-1', column: 'done' }), card({ id: 'T-2', column: 'done' }), card({ id: 'T-3', column: 'done' })], done)], ['T-1']);
});

test('the history is readable: column names, translated values and person names', () => {
  const hctx = { t, board, person: (id) => ({ name: id === 'eva' ? 'Eva' : id }), label: (k) => ({ priority: 'Prioridad', owners: 'Propietarios' })[k] ?? k, skip: (k) => k === 'steps' };
  const before = card({ id: 'T-1', column: 'doing', priority: 'low', owners: [], version: 1, steps: [] });
  assert.equal(logic.describeChange({ kind: 'card', id: 'T-1', before, after: { ...before, column: 'done', priority: 'high', owners: ['eva'], version: 2, steps: [{}] } }, hctx),
    'T-1 · de «En curso» a «Hecho» · Prioridad: Baja → Alta · Propietarios: — → Eva');
  assert.equal(logic.describeChange({ kind: 'card', id: 'T-1', before, after: { ...before, order: 3 } }, hctx), 'reordenó T-1');
  assert.equal(logic.describeChange({ kind: 'card', id: 'T-1', before: null, after: before }, hctx), 'creó T-1 «Uno»');
  // Lo mismo, como algo que se puede deshacer: el primer cambio y cuántos más lleva.
  const step = (change, count = 1) => logic.describeStep({ change, count }, hctx);
  assert.equal(step({ kind: 'card', id: 'T-1', before: null, after: before }), 'crear T-1 «Uno»');
  assert.equal(step(logic.reverse({ kind: 'card', id: 'T-1', before: null, after: before }), 3), 'borrar T-1 «Uno» y 2 más');
  assert.equal(step({ kind: 'card', id: 'T-1', before, after: { ...before, column: 'done' } }), 'T-1 · de «En curso» a «Hecho»');
  assert.equal(step({ kind: 'card', id: 'T-1', before, after: { ...before, steps: [{}] } }), 'T-1', 'a change that is not told still says what it touches');
});

test('a change is undone or not by the last thing done with it', () => {
  const history = [{ id: 'f', undoes: 'a' }, { id: 'e', redoes: 'b' }, { id: 'd', undoes: 'b' }, { id: 'c', undoes: 'x' }, { id: 'b' }, { id: 'a' }];
  assert.deepEqual([...logic.undoneIds(history)].sort(), ['a', 'x']);
});

test('on a shared board one can go back only to when it was shared', () => {
  const mode = (before, after) => [{ kind: 'board', id: null, before: { mode: before }, after: { mode: after } }];
  const entries = [{ changes: [{ kind: 'card', id: 'T-1' }] }, { changes: mode('shared', 'shared') }, { changes: mode('private', 'shared') }, { changes: [] }];
  assert.deepEqual([logic.reachable(entries, true), logic.reachable(entries, false), logic.reachable(entries.slice(0, 2), true)], [3, 4, 2]);
});

test('a form sends only what it changes, and only a field changed by both is a clash', () => {
  const original = { title: 'Alta', description: 'una', groups: [{ code: 'A', title: 'Uno' }], archived: false };
  const patch = logic.changedFields({ ...original, title: 'Alta nueva', groups: [{ code: 'A', title: 'Dos' }] }, original);
  assert.deepEqual(patch, { title: 'Alta nueva', groups: [{ code: 'A', title: 'Dos' }] });
  assert.deepEqual(logic.clashingFields(patch, original, { ...original, description: 'otra', archived: true }), [], 'they changed other fields');
  assert.deepEqual(logic.clashingFields(patch, original, { ...original, title: 'La suya' }), ['title']);
  assert.deepEqual(logic.clashingFields(patch, original, { ...original, title: 'Alta nueva' }), [], 'both wrote the same');
});

test('every script of the page is served', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-test-'));
  const server = createServer(dataDir, { timers: false });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const scripts = [...(await (await fetch(base)).text()).matchAll(/<script src="([^"]+)"/g)].map((found) => found[1]);
    assert.ok(scripts.includes('/logic.js') && scripts.includes('/events.js'));
    for (const script of scripts) {
      const res = await fetch(base + script);
      assert.equal(res.status, 200, script);
      assert.match(res.headers.get('content-type'), /javascript/);
      assert.equal(await res.text(), fs.readFileSync(path.join(__dirname, '..', 'core', 'page', script), 'utf8'));
    }
  } finally {
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('all the tabs of a browser hear the server through one connection, and each one through its own without a SharedWorker', () => {
  const sources = [];
  class EventSource {
    static CLOSED = 2;
    constructor(url) { sources.push(Object.assign(this, { url, readyState: 1 })); }
    addEventListener(type, heard) { this[type] = heard; }
  }
  const load = (world) => {
    const context = vm.createContext({ EventSource, setTimeout: (again) => again(), ...world });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'core', 'page', 'events.js'), 'utf8'), context);
    return context;
  };
  let join;
  load({ SharedWorkerGlobalScope: class {}, location: { search: '?key=k' }, addEventListener: (type, heard) => { join = heard; } });
  const tab = () => {
    const heard = [];
    join({ ports: [{ postMessage: (what) => heard.push(what), addEventListener() {} }] });
    return heard;
  };
  const first = tab();
  sources[0].onopen();
  // It comes later: it is told how the connection is.
  const second = tab();
  sources[0].onmessage();
  sources[0].app();
  sources[0].onerror();
  assert.deepEqual([first, second, tab()], [['open', 'board', 'app', 'lost'], ['open', 'board', 'app', 'lost'], ['lost']]);
  assert.deepEqual(sources.map((s) => s.url), ['/api/events?key=k']);
  // The browser gives up when the answer is not a stream: then it is opened again from here.
  sources[0].readyState = EventSource.CLOSED;
  sources[0].onerror();
  sources[1].onopen();
  assert.equal(first.at(-1), 'open');

  const alone = [];
  const events = load({}).openEvents('', (what) => alone.push(what));
  events.onmessage = () => alone.push('board');
  sources[2].onopen();
  sources[2].onmessage();
  // The checks of dev/ stop hearing the changes of the boards, and only those.
  events.onmessage = null;
  sources[2].onmessage();
  sources[2].onerror();
  assert.deepEqual(alone, ['open', 'board', 'lost']);
});

test('a dependency is found by its id or by part of its title, only when there is no doubt', () => {
  const cards = [{ id: 'T-1', title: 'Formulario' }, { id: 'T-12', title: 'Formulario de alta' }, { id: 'T-3', title: 'Correo' }];
  const find = (text) => logic.findCard(cards, text)?.id ?? null;
  assert.deepEqual(['T-1', 't-12', 'T-12 · Formulario de alta', 'formulario', 'de alta', 'corr'].map(find), ['T-1', 'T-12', 'T-12', 'T-1', 'T-12', 'T-3']);
  assert.deepEqual(['T-2', 'form', 'nada'].map(find), [null, null, null]);
});

test('a text is read as text, never as HTML: paragraphs, lists, bold, code and links to the web only', () => {
  const L = logic;
  const blocks = L.textBlocks('1. Instala **gh** con `gh auth login`.\n2. Mira [la guía](guide.html#share)\n   y sigue.\n\nOtra <b>vez</b>, [mala](javascript:alert(1)), [otra](//x.com) y [buena](https://cli.github.com).\n\n- uno\n- dos');
  assert.deepEqual(blocks.map((b) => [b.kind, b.items?.length]), [['ol', 2], ['p', undefined], ['ul', 2]]);
  assert.deepEqual(blocks[0].items[0].blocks, [{ kind: 'p', parts: [{ text: 'Instala ' }, { strong: [{ text: 'gh' }] }, { text: ' con ' }, { code: 'gh auth login' }, { text: '.' }] }]);
  assert.deepEqual(blocks[0].items[1].blocks[0].parts, [{ text: 'Mira ' }, { href: 'guide.html#share', parts: [{ text: 'la guía' }] }, { text: '\ny sigue.' }]);
  assert.deepEqual(blocks[1].parts, [{ text: 'Otra <b>vez</b>, [mala](javascript:alert(1)), [otra](//x.com) y ' }, { href: 'https://cli.github.com', parts: [{ text: 'buena' }] }, { text: '.' }]);
  assert.deepEqual(L.textBlocks(''), []);
});

test('the description of a card: titles, lists inside lists, boxes with their line, code, tables and the cards it names', () => {
  const L = logic;
  const text = '## Pasos\r\nPrimero T-2,\r\nluego (E-1).\r\n- [ ] Uno\r\n  - [x] **Dos**, en `T-9`\r\n    3. Tres\r\n- Otro\r\n\r\n| a | b |\r\n|---|---|\r\n```js\r\n  - [ ] no es una casilla\r\n```\r\nfin';
  const [title, p, list, table, code, end] = L.textBlocks(text);
  assert.deepEqual(title, { kind: 'h', parts: [{ text: 'Pasos' }] });
  assert.deepEqual(p.parts, [{ text: 'Primero ' }, { ref: 'T-2' }, { text: ',\nluego (' }, { ref: 'E-1' }, { text: ').' }]);
  assert.deepEqual(list.items.map((x) => [x.done, x.line]), [[false, 3], [undefined, undefined]]);
  const [, inner] = list.items[0].blocks;
  assert.deepEqual([inner.kind, inner.items[0].done, inner.items[0].line], ['ul', true, 4]);
  assert.deepEqual(inner.items[0].blocks[0].parts, [{ strong: [{ text: 'Dos' }] }, { text: ', en ' }, { code: 'T-9' }]);
  assert.deepEqual([inner.items[0].blocks[1].kind, inner.items[0].blocks[1].start], ['ol', 3]);
  assert.deepEqual([table, code, end], [{ kind: 'code', text: '| a | b |\n|---|---|' }, { kind: 'code', text: '  - [ ] no es una casilla' }, { kind: 'p', parts: [{ text: 'fin' }] }]);
});

test('what only looks like a mark stays as it was written', () => {
  const plain = ['5 * 3 * 2, 2*3*4 y *.js, *.ts', 'core/**/x.js y **/*.ts', 'feat/T-12-algo, ABC-T-9, T-12a, UTF-8', 'snake_case_aqui', '#no', '-no', '** no **'];
  for (const text of plain) assert.deepEqual(logic.textBlocks(text), [{ kind: 'p', parts: [{ text }] }], text);
  // An address ends where it ends, not in the full stop or the bracket behind it.
  const links = (text) => logic.textBlocks(text)[0].parts.filter((x) => x.href).map((x) => x.href);
  assert.deepEqual(links('(https://a.com/b_(c)). «https://d.com/?e=1»… http://f.com, sin [cerrar](https://x.com'), ['https://a.com/b_(c)', 'https://d.com/?e=1', 'http://f.com', 'https://x.com']);
});

test('a due date is said in words: how long ago it was, today, tomorrow or the day', () => {
  const words = { due_: ['vence {0}', 'due {0}'], dueOn: ['vence el {0}', 'due {0}'], dueWas: ['venció {0}', 'was due {0}'] };
  const say = (due, i = 0) => logic.dueLook(due, '2026-12-28', { lang: ['es', 'en'][i], t: (key, x) => words[key][i].replace('{0}', x) });
  assert.deepEqual(['2026-12-25', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-31', '2027-01-14'].map((day) => say(day).text), ['venció hace 3 días', 'venció ayer', 'vence hoy', 'vence mañana', 'vence el 31 dic', 'vence el 14 ene 2027']);
  assert.deepEqual(['2026-12-25', '2026-12-28', '2026-12-31', '2027-01-14'].map((day) => say(day, 1).text), ['was due 3 days ago', 'due today', 'due Dec 31', 'due Jan 14, 2027']);
  assert.deepEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-31'].map((day) => say(day).tone), ['t5', 't3', 't3', '']);
  assert.deepEqual(say('14 enero'), { text: '14 enero', tone: '' }, 'what an extension left there does not break the board');
});

test('cards are filtered by their date: overdue, this week, from Monday to Sunday, or with none', () => {
  // 2026-12-30 is a Wednesday.
  const cards = [['T-1', '2026-12-27'], ['T-2', '2026-12-28'], ['T-3', '2027-01-03'], ['T-4', '2027-01-04'], ['T-5', ''], ['T-6', '2026-12-28', 'done']].map(([id, due, column = 'todo']) => card({ id, due, column }));
  const shown = (due) => cards.filter((x) => logic.cardMatches(x, { due }, { ...ctx, today: '2026-12-30' })).map((x) => x.id);
  assert.deepEqual([shown('overdue'), shown('week'), shown('none'), shown('').length], [['T-1', 'T-2'], ['T-2', 'T-3', 'T-6'], ['T-5'], 6]);
  assert.equal(logic.countFilters({ due: 'week' }), 1);
  assert.match(logic.shortText(cards[0], { board: { columns: [], epics: [] }, t: (key) => ({ due: 'Fecha de entrega' })[key] ?? key }), /Fecha de entrega: 2026-12-27/);
});

test('ticking a box changes only that box', () => {
  const text = '- [ ] uno [ ]\n  1. [X] dos  \n\n- [x]no\n';
  const boxes = logic.textBlocks(text)[0].items;
  assert.equal(logic.tickLine(text, boxes[0].line, true), '- [x] uno [ ]\n  1. [X] dos  \n\n- [x]no\n');
  assert.equal(logic.tickLine(text, boxes[0].blocks[1].items[0].line, false), '- [ ] uno [ ]\n  1. [ ] dos  \n\n- [x]no\n');
});

test('a text made to stop the page does not stop it', () => {
  const N = 99000;
  const texts = ['**a '.repeat(N / 4), `https://${'.'.repeat(N)}a`, '[a]('.repeat(N / 4), '`a'.repeat(N / 2), `*${'a '.repeat(N / 2)}`, Array.from({ length: 440 }, (_, i) => `${' '.repeat(i)}- a`).join('\n')];
  const started = Date.now();
  for (const text of texts) logic.textBlocks(text);
  assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
  // However deep the lists go, the page only puts six one inside another; and over a size there is no format at all.
  const depth = (blocks) => 1 + Math.max(0, ...blocks.filter((b) => b.items).flatMap((b) => b.items.map((x) => depth(x.blocks))));
  assert.equal(depth(logic.textBlocks(texts.at(-1))), 7);
  assert.equal(logic.textBlocks('- a\n'.repeat(30000))[0].kind, 'p');
});

test('opening and saving a card written with Windows line breaks does not change it', () => {
  assert.deepEqual(logic.changedFields({ description: 'a\nb', title: 'x' }, { description: 'a\r\nb', title: 'x' }), {});
  assert.deepEqual(logic.changedFields({ description: 'a\nc' }, { description: 'a\r\nb' }), { description: 'a\nc' });
});

test('full heights leave out the address bar of a phone', () => {
  for (const file of ['core/page/index.html', 'web/style.css']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), /\b100vh\b/, file);
});
