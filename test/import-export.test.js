'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');
const { mergeImport, newBoard, parseImport, toMarkdown } = require('../core/rules.js');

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

const getBoard = async (id = boardId) => (await api('GET', `/api/boards/${id}`)).body.board;
const exportOf = async (query, id = boardId) => (await api('GET', `/api/boards/${id}/export?${query}`)).body;

// Lo que cuenta para "el mismo tablero": sin metadatos de escritura ni fechas.
function content(board, { order = false } = {}) {
  const strip = ({ version, updatedAt, updatedBy, createdAt, doneAt, ...c }) => (order ? c : { ...c, order: undefined });
  const sequence = Object.fromEntries(board.columns.map((col) => [col.id, board.cards.filter((c) => c.column === col.id).sort((a, b) => a.order - b.order).map((c) => c.id)]));
  return { title: board.title, mode: board.mode, columns: board.columns, catalogs: board.catalogs, epics: board.epics.map(({ version, ...e }) => e), cards: board.cards.map(strip).sort((a, b) => a.id.localeCompare(b.id)), sequence };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-io-'));
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ user: { id: 'ana', name: 'Ana', color: '#cc3333' } }));
  server = createServer(dataDir);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  boardId = (await api('POST', '/api/boards', { title: 'Ida y vuelta', mode: 'shared', lang: 'es' })).body.board.id;
  const b = `/api/boards/${boardId}`;
  await api('POST', `${b}/columns`, { name: 'En revisión', role: 'review', color: '#d98a1c', index: 2, limit: 3 });
  await api('PUT', `${b}/catalogs`, { types: ['feature', 'bug'], sizes: [{ id: 'S', hours: 2 }, { id: 'XL', hours: 40 }], validations: ['Tests', 'Docs'] });
  const e1 = (await api('POST', `${b}/epics`, { title: 'Alta', color: '#7c3aed', description: 'Primera línea\n\n- no es un campo: de verdad\n### tampoco un título', groups: [{ code: 'API', title: 'Servidor, rutas' }, { code: 'WEB', title: 'Página' }] })).body.epic.id;
  const e2 = (await api('POST', `${b}/epics`, { title: 'Aparcada' })).body.epic.id;
  const t1 = (await api('POST', `${b}/cards`, { title: 'Formulario', epic: e1, group: 'API', type: 'feature', size: 'XL', priority: 'high', tags: ['web', 'móvil'], owners: ['luis', 'ana'],
    description: 'Hacer el formulario.\n\n- priority: low\n  con sangría\n\nFin.' })).body.card.id;
  const t2 = (await api('POST', `${b}/cards`, { title: 'Validar', parent: t1, dependsOn: [t1], estimateH: 1.5, column: 'doing', due: '2027-01-14', paused: 'después de la beta: en enero' })).body.card.id;
  await api('PATCH', `${b}/cards/${t2}`, { validations: [{ name: 'Tests', ok: true }, { name: 'Docs', ok: false }] });
  const t3 = (await api('POST', `${b}/cards`, { title: 'Primera en Pendiente', column: 'todo', epic: e2 })).body.card.id;
  // Un orden fraccionario: la ida y vuelta conserva la secuencia, no el número.
  await api('PATCH', `${b}/cards/${t3}`, { order: 0.5 });
  await api('POST', `${b}/cards`, { title: 'Hecha', column: 'done', owners: [] });
  await api('PATCH', `${b}/epics/${e2}`, { archived: true });
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('JSON export is the exact board', async () => {
  const { content: text, filename } = await exportOf('format=json');
  assert.match(filename, /\.json$/);
  // La versión de los ajustes, las columnas y los catálogos no se guarda: la calcula quien lee el tablero.
  const { version: _, columns, catalogs: { version, ...catalogs }, ...rest } = await getBoard();
  assert.deepEqual(JSON.parse(text), { ...rest, catalogs, columns: columns.map(({ version: _, ...c }) => c) });
});

test('Markdown export is readable: front matter, catalogs, epics and columns with their cards', async () => {
  const { content: md, filename } = await exportOf('format=md');
  assert.match(filename, /\.md$/);
  assert.match(md, /^---\nformat: atalaya\/1\n/);
  assert.match(md, /\n# Ida y vuelta\n/);
  assert.match(md, /\n- types: feature, bug\n/);
  assert.match(md, /\n### E-1 Alta\n- color: #7c3aed\n/);
  assert.match(md, /\n- group: API Servidor, rutas\n/);
  assert.match(md, /\n### En revisión\n- id: [^\n]+\n- role: review\n- color: #d98a1c\n- limit: 3\n/);
  assert.match(md, /\n- \[ \] T-1 Formulario\n  - priority: high\n/);
  assert.match(md, /\n  - owners: luis, ana\n/);
  assert.match(md, /\n- \[x\] T-4 Hecha\n/);
  assert.match(md, /\n  - due: 2027-01-14\n/);
  assert.match(md, /\n  - validations: \[x\] Tests, \[ \] Docs\n/);
});

test('Markdown export of an epic or a card only has its cards', async () => {
  const epic = (await exportOf('format=md&epic=E-1')).content;
  assert.match(epic, /\nscope: epic E-1\n/);
  assert.match(epic, /T-1 Formulario/);
  assert.match(epic, /T-2 Validar/);
  assert.doesNotMatch(epic, /T-3|T-4|E-2/);
  const card = (await exportOf('format=md&card=T-1')).content;
  assert.match(card, /\nscope: card T-1\n/);
  assert.match(card, /T-2 Validar/);
  assert.doesNotMatch(card, /T-3|T-4/);
  assert.equal((await api('GET', `/api/boards/${boardId}/export?format=md&card=T-99`)).status, 404);
  assert.equal((await api('GET', `/api/boards/${boardId}/export?format=pdf`)).status, 400);
});

test('importing its own export changes nothing', async () => {
  for (const format of ['md', 'json']) {
    const { content: text } = await exportOf(`format=${format}`);
    const { body } = await api('POST', `/api/boards/${boardId}/import`, { content: text });
    assert.deepEqual([body.plan.create, body.plan.change], [[], []], format);
    assert.ok(body.plan.ignore.some((x) => x.kind === 'card' && x.id === 'T-1'));
  }
});

test('Markdown round trip: export and import into a new board gives the same board', async () => {
  const original = await getBoard();
  const { content: md } = await exportOf('format=md');
  const preview = await api('POST', '/api/boards', { content: md });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.plan.create.filter((x) => x.kind === 'card').length, 4);
  assert.equal((await api('GET', '/api/boards')).body.boards.length, 2);
  const created = await api('POST', '/api/boards', { content: md, apply: true });
  assert.equal(created.status, 201);
  const copy = await getBoard(created.body.board.id);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(content(copy), content(original));
  assert.equal(copy.next.T, original.next.T);
});

test('JSON round trip keeps also the order numbers', async () => {
  const original = await getBoard();
  const { content: text } = await exportOf('format=json');
  const copy = await getBoard((await api('POST', '/api/boards', { content: text, apply: true })).body.board.id);
  assert.deepEqual(content(copy, { order: true }), content(original, { order: true }));
});

test('import merges: shows what it creates, changes or ignores and applies only with apply', async () => {
  const md = [
    '# Ignored title',
    '## Columns',
    '### En curso',
    '- [ ] T-2 Validar con datos reales',
    '  - tags: urgente',
    '- [ ] Nueva sin id',
    '- [ ] T-50 Con un tipo que no existe',
    '  - type: nope',
    '### Bloqueado',
    '- role: blocked',
    '- [ ] T-51 Esperando',
    '  - parent: T-2',
  ].join('\n');
  const before = await getBoard();
  const { body } = await api('POST', `/api/boards/${boardId}/import`, { content: md });
  assert.deepEqual(body.plan.create.map((x) => `${x.kind} ${x.title}`).sort(), ['card Esperando', 'card Nueva sin id', 'column Bloqueado']);
  assert.deepEqual(body.plan.change.map((x) => [x.id, x.fields]), [['T-2', ['title', 'tags']]]);
  const ignored = body.plan.ignore.filter((x) => x.kind === 'card');
  assert.deepEqual(ignored.map((x) => x.id), ['T-50']);
  assert.match(ignored[0].reason, /type/);
  assert.deepEqual(body.plan.ignore.filter((x) => x.kind === 'column').map((x) => [x.id, x.reason]), [['doing', 'unchanged']]);
  assert.deepEqual(await getBoard(), before);

  const applied = (await api('POST', `/api/boards/${boardId}/import`, { content: md, apply: true })).body;
  assert.ok(applied.entry);
  const after = await getBoard();
  assert.equal(after.title, before.title);
  const t2 = after.cards.find((c) => c.id === 'T-2');
  assert.equal(t2.title, 'Validar con datos reales');
  assert.deepEqual(t2.tags, ['urgente']);
  assert.equal(t2.estimateH, 1.5);
  assert.equal(t2.version, before.cards.find((c) => c.id === 'T-2').version + 1);
  const doing = after.cards.filter((c) => c.column === 'doing').sort((a, b) => a.order - b.order).map((c) => c.title);
  assert.deepEqual(doing, ['Validar con datos reales', 'Nueva sin id']);
  const blocked = after.columns.find((c) => c.name === 'Bloqueado');
  assert.equal(blocked.role, 'blocked');
  assert.equal(after.cards.find((c) => c.id === 'T-51').column, blocked.id);
  assert.ok(after.next.T > 51);
  assert.equal((await api('POST', `/api/boards/${boardId}/undo`)).status, 200);
  assert.deepEqual(content(await getBoard()), content(before));
});

test('Markdown written by hand: a card names its epic by title, also a new one of the same file', async () => {
  const content = '# Notas\n\n## Columns\n\n### Por hacer\n- [ ] Uno\n  - epic: alta de clientes\n- [ ] Dos\n  - epic: No existe\n\n## Epics\n\n### Alta de clientes\n';
  const { body } = await api('POST', '/api/boards', { content, apply: true });
  assert.deepEqual(body.board.cards.map((c) => [c.title, c.epic]), [['Uno', 'E-1']]);
  assert.match(body.plan.ignore[0].reason, /epic not found/);
});

test('Markdown written by hand: epic matched by title, unindented epic text and an empty list that clears', async () => {
  const md = [
    '## Epics', '### Alta', 'Texto sin sangría.',
    '## Columns', '### Pendiente', '- id: todo', '- [ ] T-1 Formulario', '  - tags:',
  ].join('\n');
  const { body } = await api('POST', `/api/boards/${boardId}/import`, { content: md, apply: true });
  assert.deepEqual(body.plan.create, []);
  const b = await getBoard();
  assert.equal(b.epics.find((e) => e.id === 'E-1').description, 'Texto sin sangría.');
  assert.deepEqual(b.cards.find((c) => c.id === 'T-1').tags, []);
  assert.deepEqual(b.cards.find((c) => c.id === 'T-1').owners, ['luis', 'ana']);
  await api('POST', `/api/boards/${boardId}/undo`);
});

test('a new imported card without owners gets the importing user as creator and only owner; owners in the file are kept', async () => {
  const md = [
    '## Columns', '### Pendiente', '- id: todo',
    '- [ ] Sin propietarios',
    '- [ ] Con propietarios', '  - owners: luis, eva',
    '- [ ] Vacía a propósito', '  - owners:',
  ].join('\n');
  const { body } = await api('POST', `/api/boards/${boardId}/import`, { content: md, apply: true });
  const created = Object.fromEntries((await getBoard()).cards.filter((c) => body.plan.create.some((x) => x.id === c.id)).map((c) => [c.title, c]));
  assert.deepEqual(created['Sin propietarios'].owners, ['ana']);
  assert.equal(created['Sin propietarios'].creator, 'ana');
  assert.deepEqual(created['Con propietarios'].owners, ['luis', 'eva']);
  assert.deepEqual(created['Vacía a propósito'].owners, []);
  await api('POST', `/api/boards/${boardId}/undo`);
});

test('a card without owners is exported with an empty owners line, so it comes back without owners', async () => {
  assert.match((await exportOf('format=md')).content, /\n- \[x\] T-4 Hecha\n  - column: done\n  - owners:\n/);
});

test('a file from someone else: an id too long would repeat the next ones, what is broken is said, and the extensions it turns on are shown with their settings', async () => {
  const bring = (board) => api('POST', '/api/boards', { content: JSON.stringify({ title: 'De otro', columns: [{ id: 'a', name: 'A', role: 'doing' }, { id: 'b', name: 'B', role: 'done' }], ...board }), apply: true });
  const long = (await bring({ epics: [{ id: 'E-99999999999999999999', title: 'x' }], cards: [{ id: 'T-99999999999999999999', title: 'x', column: 'a' }, { id: 'T-7', title: 'y', column: 'a' }] })).body;
  assert.deepEqual([long.plan.ignore.map((x) => x.id), long.board.next], [['E-99999999999999999999', 'T-99999999999999999999'], { T: 8, E: 1 }]);
  const ids = [];
  for (const title of ['una', 'dos']) ids.push((await api('POST', `/api/boards/${long.board.id}/cards`, { title })).body.card.id);
  assert.deepEqual(ids, ['T-8', 'T-9']);
  for (const bad of [{ cards: [null] }, { epics: [5] }, { columns: [null] }]) assert.equal((await bring(bad)).status, 400);
  const { plan, board } = (await bring({ extensions: { hours: {}, github: { repo: 'otro/repo' } }, cards: [{ id: 'T-1', title: 'x', column: 'a', steps: 5 }, { id: 'T-2', title: 'y', column: 'a', steps: [] }] })).body;
  assert.deepEqual(plan.create.filter((x) => x.kind === 'extension'), [{ kind: 'extension', id: 'hours', title: 'hours', settings: {} }, { kind: 'extension', id: 'github', title: 'github', settings: { repo: 'otro/repo' } }]);
  assert.deepEqual([plan.ignore.map((x) => x.reason), board.cards.map((c) => c.id)], [['steps must be a list'], ['T-2']]);
  assert.equal((await api('GET', '/%E0')).status, 400);
});

test('a file made on purpose to keep Atalaya busy is answered at once: subtasks in a loop, too many levels, thousands of cards or of spaces', () => {
  const plan = (text) => {
    // Tiempo de procesador: en el CI, un equipo que se queda parado un rato no cuenta.
    const started = process.cpuUsage();
    const { plan: found, next } = mergeImport(newBoard('x', 'es'), parseImport(`# x\n\n${text}`), 'ana');
    const { user, system } = process.cpuUsage(started);
    assert.ok(user + system < 10e6, text.slice(0, 80));
    return { ignored: found.ignore.filter((x) => x.kind === 'card').map((x) => x.id), next };
  };
  const cards = (n, line) => `## Columns\n\n### A\n- id: a\n\n${Array.from({ length: n }, (_, i) => `- [ ] T-${i + 1} x${line(i + 1)}`).join('\n')}\n`;
  const parents = ['T-2', 'T-3', 'T-2', ''];
  assert.deepEqual(plan(cards(4, (n) => `\n  - parent: ${parents[n - 1]}`)).ignored, ['T-1', 'T-2', 'T-3']);
  assert.deepEqual(plan(cards(150, (n) => (n > 1 ? `\n  - parent: T-${n - 1}` : ''))).ignored, ['T-102', 'T-103'], 'one hundred levels are enough for anyone: the next one starts again');
  assert.equal(plan(cards(5000, () => '')).ignored.length, 0);
  assert.deepEqual(plan(cards(5000, (n) => `\n  - dependsOn: T-${n + 1}`)).ignored, ['T-5000'], 'the last one depends on one that is not there, and only loses that link');
  const { people } = plan(`## People\n- a: Ana${' '.repeat(200000)}B #AABBCC\n- b: Luis Gil#112233\n- c: #445566\n- d: Eva\n`).next;
  assert.deepEqual([people.a.color, people.b, people.c, people.d.name], ['#AABBCC', { name: 'Luis Gil', color: '#112233' }, { name: 'c', color: '#445566' }, 'Eva']);
});

test('names with commas, spaces or a backslash, and a card without checks, come back from Markdown as they were', () => {
  const board = newBoard('x', 'es');
  Object.assign(board.catalogs, { types: ['Diseño, web', 'c\\'], sizes: [{ id: 'Muy grande', hours: 40 }], validations: ['Visto, y probado'] });
  board.epics.push({ id: 'E-1', title: 'e', color: '', description: '', groups: [{ code: 'Fase 1', title: 'Dos  espacios' }], completed: false, archived: false, version: 1 });
  const card = { description: '', order: 1, epic: 'E-1', group: 'Fase 1', parent: '', priority: 'medium', dependsOn: [], size: 'Muy grande', estimateH: 0, blocked: '', paused: '', creator: 'ana', owners: [], archived: false, doneAt: '', version: 1, createdAt: '', updatedAt: '', updatedBy: '', column: 'todo' };
  board.cards.push({ ...card, id: 'T-1', title: 'Con\n- [ ] T-9 un salto', type: 'Diseño, web', tags: ['a, b', 'c'], validations: [{ name: 'Visto, y probado', ok: true }] }, { ...card, id: 'T-2', title: 'Sin nada', type: 'c\\', tags: [], validations: [] });
  const { next, plan } = mergeImport(newBoard('y', 'es'), parseImport(toMarkdown(board)), 'ana');
  assert.deepEqual(plan.ignore.filter((x) => x.reason !== 'unchanged'), []);
  assert.deepEqual(next.cards.map((c) => [c.title, c.type, c.size, c.group, c.tags, c.validations]), [['Con - [ ] T-9 un salto', 'Diseño, web', 'Muy grande', 'Fase 1', ['a, b', 'c'], [{ name: 'Visto, y probado', ok: true }]], ['Sin nada', 'c\\', 'Muy grande', 'Fase 1', [], []]]);
  assert.deepEqual(next.epics[0].groups, board.epics[0].groups);
  // Y los de antes, escritos sin barras, se leen igual.
  assert.deepEqual(parseImport('## Catalogs\n- types: a, b\n- sizes: S 2, M\n').catalogs, { types: ['a', 'b'], validations: undefined, sizes: [{ id: 'S', hours: 2 }, { id: 'M', hours: 0 }] });
});

test('what comes from another board comes in as new: nothing that was here changes, in Markdown and in JSON, and the plan says it', async () => {
  const { id } = (await api('POST', '/api/boards', { title: 'Con sus tarjetas', lang: 'es' })).body.board;
  const b = `/api/boards/${id}`;
  // Otros nombres para los mismos roles, y otras horas para la misma talla.
  await api('PATCH', `${b}/columns/doing`, { name: 'Haciendo' });
  await api('POST', `${b}/columns`, { name: 'Por mirar', role: 'review' });
  await api('PUT', `${b}/catalogs`, { types: ['viaje'], sizes: [{ id: 'XL', hours: 3 }], validations: [] });
  await api('POST', `${b}/epics`, { title: 'Alta', groups: [{ code: 'API', title: 'Otra cosa' }] });
  await api('POST', `${b}/cards`, { title: 'Comprar billetes', description: 'Los de enero', epic: 'E-1', group: 'API', type: 'viaje', size: 'XL' });
  await api('POST', `${b}/cards`, { title: 'Hacer la maleta', dependsOn: ['T-1'], column: 'doing' });
  const before = await getBoard(id);
  const bring = async (query, more = {}) => (await api('POST', `${b}/import`, { content: (await exportOf(query)).content, ...more })).body;
  const kinds = (list) => list.map((x) => [x.id ?? x.kind, x.title, x.from]);

  const { plan, match } = await bring('format=md&epic=E-1');
  assert.equal(match, false);
  assert.deepEqual(kinds(plan.create), [['E-2', 'Alta', 'E-1'], ['T-3', 'Formulario', 'T-1'], ['T-4', 'Validar', 'T-2']]);
  assert.deepEqual(kinds(plan.change), [['catalogs', '', undefined]], 'only what was missing in them');
  assert.deepEqual(await getBoard(id), before);

  for (const [query, first, epic] of [['format=md&epic=E-1', 3, 'E-2'], ['format=json', 5, 'E-3']]) {
    const now = await getBoard(id);
    assert.ok((await bring(query, { apply: true })).entry);
    const after = await getBoard(id);
    assert.deepEqual(after.cards.slice(0, now.cards.length), now.cards, query);
    assert.deepEqual(after.epics.slice(0, now.epics.length), now.epics, query);
    assert.deepEqual(after.columns, now.columns, query);
    assert.deepEqual(after.catalogs.sizes.find((s) => s.id === 'XL'), { id: 'XL', hours: 3 });
    const [form, valid] = [first, first + 1].map((n) => after.cards.find((c) => c.id === `T-${n}`));
    assert.deepEqual([form.title, form.epic, form.group, form.type], ['Formulario', epic, 'API', 'feature']);
    assert.deepEqual([valid.title, valid.parent, valid.dependsOn, valid.column], ['Validar', form.id, [form.id], 'doing']);
    assert.ok(valid.order > now.cards.find((c) => c.id === 'T-2').order, 'after the ones here');
  }
  const order = (board, title) => board.cards.filter((c) => c.column === 'todo').sort((x, y) => x.order - y.order).map((c) => c.title).filter((x) => x !== title);
  assert.deepEqual(order(await getBoard(id)).slice(-2), order(await getBoard()), 'the exact copy keeps the order between them');

  // Lo que apunta a algo que no está en el fichero se queda sin ese enlace, y se dice: aquí ese número es de otra tarjeta.
  const alone = (await bring('format=md&card=T-2')).plan;
  assert.deepEqual(alone.ignore.filter((x) => x.kind === 'card').map((x) => [x.title, x.reason]), [['Validar', 'links to what is not in the file: T-1']]);
  assert.equal(alone.create.at(-1).title, 'Validar');

  // Es una copia de este, trabajada aparte: se pide, y el plan enseña el título de antes.
  const same = await bring('format=md&epic=E-1', { match: true });
  assert.equal(same.match, true);
  assert.deepEqual(same.plan.create, []);
  assert.deepEqual(same.plan.change.filter((x) => x.kind === 'card').map((x) => [x.id, x.was, x.title]), [['T-1', 'Comprar billetes', 'Formulario'], ['T-2', 'Hacer la maleta', 'Validar']]);
  assert.ok(same.plan.change.find((x) => x.id === 'T-1').fields.includes('description'));
  assert.equal((await api('POST', `${b}/import`, { content: '# x', match: 'no' })).status, 400);
});

test('a card linked to one that is not there comes in without that link, and the plan says it: in a new board and in its own', async () => {
  const { id } = (await api('POST', '/api/boards', { title: 'Con enlaces de fuera', lang: 'es' })).body.board;
  const add = async (fields) => (await api('POST', `/api/boards/${id}/cards`, fields)).body.card;
  await api('POST', `/api/boards/${id}/epics`, { title: 'Alta' });
  await add({ title: 'Fuera' });
  await add({ title: 'Sola', epic: 'E-1' });
  await add({ title: 'Depende', epic: 'E-1', dependsOn: ['T-1', 'T-2'] });
  const sub = await add({ title: 'Subtarea', parent: 'T-1' });
  await api('PATCH', `/api/boards/${id}/cards/${sub.id}`, { epic: 'E-1' });
  const { content } = (await api('GET', `/api/boards/${id}/export?format=md&epic=E-1`)).body;
  const links = (board) => board.cards.map((c) => [c.title, c.dependsOn, c.parent]);
  const without = [['Sola', [], ''], ['Depende', ['T-2'], ''], ['Subtarea', [], '']];
  const said = (plan) => plan.ignore.filter((x) => x.kind === 'card').map((x) => [x.title, x.reason]);
  const reasons = [['Depende', 'without its links to cards that are not here: T-1'], ['Subtarea', 'without its links to cards that are not here: T-1']];

  const made = (await api('POST', '/api/boards', { title: 'Nuevo', content, apply: true })).body;
  assert.deepEqual([links(await getBoard(made.board.id)), said(made.plan)], [without, reasons]);

  for (const card of ['T-4', 'T-3', 'T-2', 'T-1']) assert.equal((await api('DELETE', `/api/boards/${id}/cards/${card}`)).status, 200);
  const { plan } = (await api('POST', `/api/boards/${id}/import`, { content, apply: true })).body;
  assert.deepEqual([links(await getBoard(id)), said(plan)], [without, reasons]);

  // Una que no entra por otra cosa no se lleva detrás a las que dependían de ella.
  const typed = content.replace(/^- \[ \] T-2 Sola$/m, (line) => `${line}\n  - type: nada`);
  assert.notEqual(typed, content);
  const last = (await api('POST', '/api/boards', { title: 'Otro', content: typed })).body.plan;
  assert.deepEqual(said(last), [['Sola', 'type not in the catalog: nada'], ['Depende', 'without its links to cards that are not here: T-1, T-2'], ['Subtarea', reasons[1][1]]]);
});

test('importing its own Markdown does not move the loose cards that are between those of an epic', async () => {
  const { board } = (await api('POST', '/api/boards', { title: 'Mezcladas' })).body;
  await api('POST', `/api/boards/${board.id}/epics`, { title: 'E' });
  for (const epic of ['E-1', '', 'E-1', '', 'E-1']) await api('POST', `/api/boards/${board.id}/cards`, { title: 'x', epic });
  const { content: text } = await exportOf('format=md', board.id);
  const { plan } = (await api('POST', `/api/boards/${board.id}/import`, { content: text })).body;
  assert.deepEqual([plan.create, plan.change], [[], []]);
});

test('an exact copy from before a column had a limit takes it away; in Markdown, what is not written stays', async () => {
  const { id } = (await api('POST', '/api/boards', { title: 'Con límite' })).body.board;
  const b = `/api/boards/${id}`;
  const [json, md] = [(await exportOf('format=json', id)).content, (await exportOf('format=md', id)).content];
  await api('PATCH', `${b}/columns/doing`, { limit: 3 });
  const after = async (content) => {
    assert.equal((await api('POST', `${b}/import`, { content, apply: true })).status, 200);
    return (await getBoard(id)).columns.find((c) => c.id === 'doing').limit;
  };
  assert.equal(await after(md), 3);
  assert.equal(await after(json), undefined);
  assert.equal(await after(md.replace('- role: doing\n', '- role: doing\n- limit: 4\n')), 4);
  assert.equal(await after(md.replace('- role: doing\n', '- role: doing\n- limit:\n')), undefined);
});

test('a new board needs columns and a broken file is refused', async () => {
  assert.equal((await api('POST', '/api/boards', { content: '- [ ] T-1 sin columna', apply: true })).status, 400);
  assert.equal((await api('POST', `/api/boards/${boardId}/import`, { content: '{"cards": 3' })).status, 400);
  assert.equal((await api('POST', `/api/boards/${boardId}/import`, {})).status, 400);
});
