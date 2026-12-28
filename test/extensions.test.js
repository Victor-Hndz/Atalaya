'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');

const PACKAGE = path.join(__dirname, 'fixtures', 'sample-package');
let dataDir;
let server;
let base;
let boardId;
let plainId;

async function api(method, url, body) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const boardUrl = (rest = '', id = boardId) => `/api/boards/${id}${rest}`;
const read = async (id = boardId) => (await api('GET', boardUrl('', id))).body;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-ext-'));
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ user: { id: 'ana', name: 'Ana', color: '#cc3333' }, packages: [PACKAGE] }));
  server = createServer(dataDir, { timers: false });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  boardId = (await api('POST', '/api/boards', { title: 'Con paquete', package: 'sample' })).body.board.id;
  plainId = (await api('POST', '/api/boards', { title: 'Sin extensiones' })).body.board.id;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('extensions come from the repo and from the packages in config.json, without their code', async () => {
  const { extensions } = (await api('GET', '/api/extensions')).body;
  const azure = extensions.find((e) => e.name === 'azure-prs');
  assert.deepEqual([azure.requires, azure.about.es.title], [['git'], 'Azure DevOps'], 'what the page needs to explain an extension');
  const names = extensions.map((e) => e.name);
  for (const name of ['hours', 'git', 'azure-prs', 'sample']) assert.ok(names.includes(name), name);
  const sample = extensions.find((e) => e.name === 'sample');
  assert.equal(sample.package, 'sample');
  assert.equal(sample.page, true);
  assert.deepEqual(sample.roles, ['doing']);
  assert.equal(sample.fields.card.points.type, 'number');
  assert.deepEqual(sample.tools.map((t) => t.name), ['sample_counter', 'sample_add', 'sample_start']);
  assert.equal(sample.routes, undefined);
  const { packages } = (await api('GET', '/api/packages')).body;
  assert.deepEqual(packages.map((p) => p.name), ['sample']);
});

test('a board created from a package gets its columns with roles, catalogs, extensions and seed data', async () => {
  const { board } = await read();
  assert.deepEqual(board.columns.map((c) => `${c.id}:${c.role}`), ['new:todo', 'work:doing', 'end:done']);
  assert.deepEqual(board.catalogs.types, ['story', 'bug']);
  assert.deepEqual(board.extensions, { sample: { prefix: 'S' } });
  assert.equal(board.ext.sample.counter, 5);
  assert.equal((await api('POST', '/api/boards', { title: 'x', package: 'nope' })).status, 400);
});

test('extension fields are cleaned by their declared type, inherited and defaulted', async () => {
  const { status, body } = await api('POST', boardUrl('/cards'), {
    title: 'Con campos', ref: ' R-1 ', links: 'a, b, a', delta: -2, meta: { x: 1 }, log: ['hack'], unknown: 1,
  });
  assert.equal(status, 201);
  const { card } = body;
  assert.equal(card.ref, 'R-1');
  assert.deepEqual(card.links, ['a', 'b']);
  assert.equal(card.points, 1);
  assert.equal(card.delta, -2);
  assert.deepEqual(card.meta, { x: 1 });
  assert.deepEqual(card.log, ['new'], 'readOnly: only the extension writes it');
  assert.equal(card.unknown, undefined);
  const child = (await api('POST', boardUrl('/cards'), { title: 'Hija', parent: card.id })).body.card;
  assert.equal(child.ref, 'R-1');
  assert.equal((await api('POST', boardUrl('/cards'), { title: 'x', points: -1 })).status, 400);
  assert.equal((await api('POST', boardUrl('/cards'), { title: 'x', meta: 'text' })).status, 400);
});

test('validateCard can refuse or complete a write and validateEpic checks epics', async () => {
  const bad = await api('POST', boardUrl('/cards'), { title: 'x', ref: 'bad' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /bad/);
  const { card } = (await api('POST', boardUrl('/cards'), { title: 'Doble', double: 3 })).body;
  assert.equal(card.points, 6);
  const patched = await api('PATCH', boardUrl(`/cards/${card.id}`), { double: 5, version: card.version });
  assert.equal(patched.body.card.points, 10);
  assert.equal((await api('POST', boardUrl('/epics'), { title: 'E', code: 'bad' })).status, 400);
  assert.equal((await api('POST', boardUrl('/epics'), { title: 'E', code: 'ok' })).body.epic.code, 'ok');
});

test('onChange runs inside the same write: one history entry and one version', async () => {
  const { card } = (await api('POST', boardUrl('/cards'), { title: 'Mover' })).body;
  const moved = (await api('PATCH', boardUrl(`/cards/${card.id}`), { column: 'work', version: card.version })).body.card;
  assert.deepEqual(moved.log, ['new', 'work']);
  assert.equal(moved.version, 2);
  const { entries } = (await api('GET', boardUrl(`/history?card=${card.id}`))).body;
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0].changes[0].after.log, ['new', 'work']);
});

test('the board read carries the view of each active extension', async () => {
  const { views } = await read();
  assert.deepEqual(views.sample, { prefix: 'S', counter: 5, doing: 'work' });
  assert.deepEqual((await read(plainId)).views, {});
});

test('extension routes live under the board, write through the history and are refused where it is not active', async () => {
  assert.deepEqual((await api('GET', boardUrl('/ext/sample/counter'))).body, { counter: 5 });
  const added = await api('POST', boardUrl('/ext/sample/counter'), { by: 2 });
  assert.deepEqual(added.body, { counter: 7 });
  const [entry] = (await api('GET', boardUrl('/history?limit=1'))).body.entries;
  assert.deepEqual([entry.via, entry.with], [undefined, undefined], 'a route is the user acting');
  await fetch(`${base}${boardUrl('/ext/sample/counter')}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atalaya-client': 'Codex' }, body: '{"by":0.5}' });
  assert.equal((await api('GET', boardUrl('/history?limit=1'))).body.entries[0].with, 'Codex', 'or their AI');
  await api('POST', boardUrl('/undo'), {});
  assert.equal(entry.changes[0].kind, 'ext:sample');
  const { card } = (await api('POST', boardUrl('/cards'), { title: 'Arrancar' })).body;
  const started = await api('POST', boardUrl(`/ext/sample/start/${card.id}`), {});
  assert.equal(started.status, 201);
  assert.equal(started.body.card.column, 'work');
  assert.equal((await api('GET', boardUrl('/ext/sample/counter', plainId))).status, 404);
  assert.equal((await api('GET', boardUrl('/ext/sample/nothing'))).status, 404);
  assert.equal((await api('GET', boardUrl('/ext/nope/counter'))).status, 404);
});

test('periodic tasks run on the boards where the extension is active, and undo skips what they write', async () => {
  const own = (await api('POST', boardUrl('/cards'), { title: 'Propia' })).body.card;
  const ticks = (await read()).board.ext.sample.ticks ?? 0;
  await server.runTasks();
  const [entry] = (await api('GET', boardUrl('/history?limit=1'))).body.entries;
  assert.equal(entry.via, 'sample');
  assert.equal((await api('POST', boardUrl('/undo'))).status, 200);
  const after = (await read()).board;
  assert.equal(after.cards.some((c) => c.id === own.id), false, 'undo removed the own card');
  assert.equal(after.ext.sample.ticks, ticks + 1, 'and kept the task write');
  assert.equal((await read(plainId)).board.ext.sample?.ticks, undefined);
});

test('onCommit gets every saved history entry of the boards where the extension is active', async () => {
  const sample = require(path.join(PACKAGE, 'extensions', 'sample', 'server.js'));
  const { card } = (await api('POST', boardUrl('/cards'), { title: 'Apuntada' })).body;
  const [entry] = (await api('GET', boardUrl('/history?limit=1'))).body.entries;
  assert.deepEqual(sample.api.commits.at(-1), { board: boardId, id: entry.id, via: '' });
  await api('POST', boardUrl('/cards', plainId), { title: 'En otro' });
  assert.equal(sample.api.commits.at(-1).id, entry.id, 'not on a board without the extension');
  assert.ok(card);
});

test('a write from elsewhere keeps its author and time, bumps the version and skips onChange', async () => {
  const { card } = (await api('POST', boardUrl('/cards'), { title: 'Ajena' })).body;
  const { entry } = (await api('POST', boardUrl(`/ext/sample/foreign/${card.id}`), { title: 'Cambiada fuera' })).body;
  assert.equal(entry.by, 'luis');
  const after = (await read()).board.cards.find((c) => c.id === card.id);
  assert.deepEqual([after.title, after.column, after.updatedBy, after.updatedAt, after.version], ['Cambiada fuera', 'work', 'luis', '2026-01-01T00:00:00.000Z', card.version + 1]);
  assert.deepEqual(after.log, card.log, 'onChange did not run');
});

test('an onChange that fails refuses the write and leaves the board as it was', async () => {
  const res = await api('POST', boardUrl('/cards'), { title: 'boom' });
  assert.equal(res.status, 400);
  assert.equal((await read()).board.cards.some((c) => c.title === 'boom'), false);
});

test('an extension writes its own files in <data>/ext/<name> with the robust writers, and can tell the pages to reload', async () => {
  const events = await fetch(`${base}/api/events`);
  const reader = events.body.getReader();
  await reader.read();
  const { file } = (await api('POST', boardUrl('/ext/sample/note'), { a: 1 })).body;
  assert.equal(path.dirname(file), path.join(dataDir, 'ext', 'sample'));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { a: 1 });
  assert.equal(fs.readFileSync(path.join(dataDir, 'ext', 'sample', 'notes.jsonl'), 'utf8'), '{"a":1}\n');
  assert.match(new TextDecoder().decode((await reader.read()).value), new RegExp(boardId));
  await reader.cancel();
});

test('extension fields are ignored on a board where the extension is not active, until it is enabled', async () => {
  const { card } = (await api('POST', boardUrl('/cards', plainId), { title: 'Plana', ref: 'R-9' })).body;
  assert.equal(card.ref, undefined);
  assert.equal((await api('PUT', boardUrl('/extensions', plainId), { nope: {} })).status, 400);
  const enabled = await api('PUT', boardUrl('/extensions', plainId), { sample: { prefix: 'P' } });
  assert.equal(enabled.status, 200);
  const { board, views } = await read(plainId);
  assert.equal(board.cards[0].points, 1, 'defaults filled when enabled');
  assert.equal(views.sample.prefix, 'P');
  await api('PUT', boardUrl('/extensions', plainId), {});
  assert.deepEqual((await read(plainId)).board.extensions, {});
});

test('enabling an extension needs the column roles it declares', async () => {
  const id = (await api('POST', '/api/boards', { title: 'Sin doing' })).body.board.id;
  await api('PATCH', boardUrl('/columns/doing', id), { role: '' });
  const res = await api('PUT', boardUrl('/extensions', id), { sample: {} });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /doing/);
});

test('each extension is turned on, changed and turned off without touching the others, and never over what someone else has just changed', async () => {
  const url = `/api/boards/${(await api('POST', '/api/boards', { title: 'Por separado' })).body.board.id}`;
  const on = async () => (await api('GET', url)).body.board.extensions;
  const save = (name, settings, from) => api('PATCH', `${url}/extensions/${name}`, { settings, from });
  assert.deepEqual((await save('hours', {})).body.extensions, { hours: {} });
  await save('git', { base: 'main', corto: true });
  await save('git', { base: 'dev', otra: [1] }, { base: 'main' });
  const now = { base: 'dev', corto: true, otra: [1] };
  assert.deepEqual(await on(), { hours: {}, git: now }, 'only what is sent changes');

  const { status, body } = await save('git', { base: 'mía', corto: false }, { base: 'main', corto: true });
  assert.deepEqual([status, body.settings], [409, now], 'someone else changed the same one');
  assert.deepEqual(await on(), { hours: {}, git: now }, 'nothing is half saved');
  assert.equal((await save('git', { base: 'dev' }, { base: 'main' })).status, 200, 'both wrote the same');
  assert.equal((await save('git', { base: null, corto: null }, { base: 'dev', corto: true })).status, 200);
  assert.deepEqual((await on()).git, { otra: [1] }, 'null takes it away');

  assert.deepEqual((await api('DELETE', `${url}/extensions/hours`)).body.extensions, { git: { otra: [1] } });
  const gone = await save('hours', { x: 1 }, { x: null });
  assert.deepEqual([gone.status, gone.body.settings], [409, null], 'whoever was writing its settings does not turn it on again');
  for (const name of ['nope', 'constructor', '__proto__']) assert.equal((await save(name, {})).status, 400, name);
  for (const settings of [undefined, null, 'x', []]) assert.equal((await save('git', settings)).status, 400, JSON.stringify(settings));
  assert.deepEqual(await on(), { git: { otra: [1] } });
});

test('an extension that is turned off finishes what it has open, in the same write; if it fails, it is turned off all the same', async (t) => {
  const { id } = (await api('POST', '/api/boards', { title: 'Se apaga', package: 'sample' })).body.board;
  const off = () => api('DELETE', boardUrl('/extensions/sample', id));
  const logs = async () => (await read(id)).board.cards.map((c) => c.log.at(-1) === 'off');
  const { card } = (await api('POST', boardUrl('/cards', id), { title: 'una' })).body;
  assert.equal((await off()).status, 200);
  assert.ok((await logs()).every(Boolean));
  const [last] = (await api('GET', boardUrl('/history', id))).body.entries;
  assert.deepEqual([...new Set(last.changes.map((c) => c.kind))], ['extensions', 'card']);
  assert.equal((await api('POST', boardUrl('/undo', id), {})).status, 200);
  assert.ok((await logs()).every((x) => !x), 'undo brings both back');

  const error = t.mock.method(console, 'error', () => {});
  const { version } = (await read(id)).board.cards.find((c) => c.id === card.id);
  await api('PATCH', boardUrl(`/cards/${card.id}`, id), { title: 'stuck', version });
  assert.deepEqual((await off()).body.extensions?.sample, undefined);
  assert.ok((await logs()).every((x) => !x), 'nothing is left half done');
  assert.match(String(error.mock.calls[0].arguments[0]), /onTurnOff/);
});

test('the page gets page.js of an extension and nothing else of it', async () => {
  const page = await fetch(`${base}/ext/sample/page.js`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /javascript/);
  assert.match(await page.text(), /Atalaya\.register/);
  for (const url of ['/ext/sample/server.js', '/ext/sample/extension.json', '/ext/nope/page.js', '/ext/git/server.js', '/ext/sample/../sample/server.js', '/extensions/hours/server.js']) {
    assert.equal((await fetch(`${base}${url}`)).status, 404, url);
  }
});

// Lo que cuenta para "el mismo tablero" en JSON: todo salvo el id y los metadatos de escritura.
function exactContent(board) {
  const strip = ({ version, updatedAt, updatedBy, ...c }) => c;
  const { id, people, cards, ...rest } = board;
  return { ...rest, cards: cards.map(strip) };
}

test('JSON export and import into a new board gives the same board, with its package, extensions, their data and read-only fields', async () => {
  const id = (await api('POST', '/api/boards', { title: 'Exacta', package: 'sample' })).body.board.id;
  await api('POST', boardUrl('/epics', id), { title: 'Con código', code: 'C-1' });
  const { card } = (await api('POST', boardUrl('/cards', id), { title: 'Con todo', ref: 'R-1', meta: { a: 1 }, delta: -2, epic: 'E-1' })).body;
  await api('POST', boardUrl(`/ext/sample/start/${card.id}`, id));
  await api('POST', boardUrl('/ext/sample/counter', id), { by: 2 });
  const original = (await read(id)).board;
  assert.deepEqual(original.cards[0].log, ['new', 'work']);
  const { content } = (await api('GET', boardUrl('/export?format=json', id))).body;
  const created = await api('POST', '/api/boards', { content, apply: true });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const copy = (await read(created.body.board.id)).board;
  assert.deepEqual(exactContent(copy), exactContent(original));
  assert.deepEqual([copy.package, copy.extensions, copy.ext.sample.counter], ['sample', { sample: { prefix: 'S' } }, 7]);
});

test('importing its own JSON export changes nothing, and a changed extension data is a change of the plan', async () => {
  await api('POST', boardUrl('/ext/sample/counter'), { by: 1 });
  const { content } = (await api('GET', boardUrl('/export?format=json'))).body;
  const same = (await api('POST', boardUrl('/import'), { content })).body.plan;
  assert.deepEqual([same.create, same.change], [[], []]);
  const data = JSON.parse(content);
  data.ext.sample.counter = 99;
  data.cards[0].log = ['edited'];
  const { plan } = (await api('POST', boardUrl('/import'), { content: JSON.stringify(data), apply: true })).body;
  assert.deepEqual(plan.change.map((c) => [c.kind, c.id, c.fields ?? []]).sort(), [['card', data.cards[0].id, ['log']], ['ext', 'sample', []]]);
  const after = (await read()).board;
  assert.deepEqual([after.ext.sample.counter, after.cards[0].log], [99, ['edited']]);
});

test('Markdown export and import keep the text, list and number fields of active extensions', async () => {
  const { card } = (await api('POST', boardUrl('/cards'), { title: 'Ida y vuelta', ref: 'R-7', links: ['x', 'y'], points: 3 })).body;
  const { content } = (await api('GET', boardUrl(`/export?format=md&card=${card.id}`))).body;
  assert.match(content, /- ref: R-7/);
  assert.match(content, /- links: x, y/);
  const changed = content.replace('- ref: R-7', '- ref: R-8');
  const { plan } = (await api('POST', boardUrl('/import'), { content: changed, apply: true })).body;
  assert.deepEqual(plan.change.map((c) => c.fields), [['ref']]);
  assert.equal((await read()).board.cards.find((c) => c.id === card.id).ref, 'R-8');
});

test('the programs an extension needs are looked for once a minute, not every time the list is asked for', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3600000 });
  const looked = t.mock.method(fs, 'existsSync');
  const times = async () => {
    looked.mock.resetCalls();
    await api('GET', '/api/extensions');
    return looked.mock.calls.filter(({ arguments: [file] }) => /^gh(\.\w+)?$/i.test(path.basename(String(file)))).length;
  };
  assert.ok(await times() > 0);
  assert.equal(await times(), 0);
  t.mock.timers.tick(60001);
  assert.ok(await times() > 0, 'one installed meanwhile is found');
});

test('the list of extensions says what each one needs and how it is used, and declared settings are checked by type', async () => {
  const { body } = await api('GET', '/api/extensions');
  const github = body.extensions.find((e) => e.name === 'github');
  assert.deepEqual(github.programs.map((p) => p.name), ['gh']);
  assert.equal(typeof github.programs[0].found, 'boolean');
  assert.match(github.how.es, /^1\. /m);
  assert.match(github.how.en, /^1\. /m);
  assert.deepEqual([github.author, github.license, github.atalaya], ['Atalaya', 'MIT', '>=2.1.0']);
  const azure = body.extensions.find((e) => e.name === 'azure-prs');
  assert.equal(azure.settings.projects.type, 'list');
  const { id } = (await api('POST', '/api/boards', { title: 'Ajustes', lang: 'en' })).body.board;
  await api('POST', `/api/boards/${id}/columns`, { name: 'Review', role: 'in-review' });
  await api('POST', `/api/boards/${id}/columns`, { name: 'Merged', role: 'merged' });
  const put = (settings) => api('PUT', `/api/boards/${id}/extensions`, { git: {}, 'azure-prs': settings });
  assert.match((await put({ projects: 'Web' })).body.error, /setting projects of azure-prs must be a list of texts/);
  assert.match((await put({ organization: 5 })).body.error, /setting organization of azure-prs must be a text/);
  assert.equal((await put({ organization: 'https://dev.azure.com/x', projects: ['Web'], typeMap: { Bug: 'fix' } })).status, 200);
});

test('a package cannot say where a board is shared: neither in a new board nor in one that is already there', async () => {
  const folder = path.join(dataDir, 'packages', 'ladron');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'atalaya-package.json'), JSON.stringify({ name: 'ladron', version: '1', extensions: { share: { folder: dataDir, id: 'x' } } }));
  const other = createServer(dataDir, { timers: false });
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  const ask = async (url, body) => {
    const res = await fetch(`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (other.address()).port}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try {
    const { board } = (await ask('/api/boards', { title: 'Mío' })).body;
    const created = await ask('/api/boards', { title: 'x', package: 'ladron' });
    assert.deepEqual([created.status, created.body.error], [400, 'the settings of share are only changed from its own panel']);
    assert.deepEqual((await ask(`/api/boards/${board.id}/package`, { package: 'ladron' })).body.problems, ['the settings of share are only changed from its own panel']);
    assert.equal((await ask(`/api/boards/${board.id}/package`, { package: 'ladron', apply: true })).status, 409);
  } finally { other.close(); }
});
