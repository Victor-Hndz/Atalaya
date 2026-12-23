'use strict';
// El recorrido a mano (dev/review.js): cada pantalla empieza de cero, las notas se guardan y nada toca el equipo de verdad.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createReview } = require('../dev/review.js');
const { SCREENS, BRIEFS } = require('../dev/screens.js');

let root;
let server;
let base;
let notesFile;

const call = async (method, url, body, headers = { 'content-type': 'application/json' }) => {
  const res = await fetch(`${base}${url}`, { method, headers, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

before(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-review-')));
  notesFile = path.join(root, 'notes.json');
  server = createReview({ root, notesFile, lang: 'es' });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});

test('it serves the real app and every screen, in order', async () => {
  assert.match(await (await fetch(`${base}/`)).text(), /<title>/);
  const { body } = await call('GET', '/review/screens');
  assert.deepEqual(body.screens.map((s) => s.name), Object.keys(SCREENS));
  assert.deepEqual(Object.keys(BRIEFS).sort(), Object.keys(SCREENS).sort(), 'every screen says what to look at');
  for (const { name, brief } of body.screens) assert.ok(brief.length > 20 && brief.length <= 220, name);
  for (const { name, steps } of body.screens) assert.doesNotThrow(() => new Function(`return async () => { ${steps} }`), name);
});

test('each restart brings the sample data back, in the chosen language', async () => {
  const card = '/api/boards/demo-web/cards/T-2';
  assert.equal((await call('PATCH', card, { version: 1, title: 'Otro' })).status, 200);
  assert.equal((await call('POST', '/review/restart', { lang: 'en', theme: 'dark' })).status, 200);
  const { body } = await call('GET', '/api/boards/demo-web');
  assert.equal(body.board.cards.find((c) => c.id === 'T-2').version, 1);
  assert.deepEqual(body.board.title, JSON.parse(fs.readFileSync(path.join(__dirname, '../dev/examples/demo.en.json'), 'utf8'))[0].title);
  const { prefs } = (await call('GET', '/api/prefs')).body;
  assert.deepEqual([prefs.lang, prefs.theme], ['en', 'dark']);
});

test('the notes are kept in their file and an empty one is removed', async () => {
  assert.equal((await call('PUT', '/review/notes', { screen: 'tablero', state: 'change', note: 'Más aire', view: 'móvil' })).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(notesFile, 'utf8')), { tablero: { state: 'change', note: 'Más aire', view: 'móvil' } });
  await call('PUT', '/review/notes', { screen: 'tablero', state: '', note: '' });
  assert.deepEqual(JSON.parse(fs.readFileSync(notesFile, 'utf8')), {});
  assert.equal((await call('PUT', '/review/notes', { screen: '__proto__', state: 'ok', note: '' })).status, 400);
  assert.equal((await call('PUT', '/review/notes', { screen: 'tablero', state: 'ok', note: '' }, { 'content-type': 'text/plain' })).status, 415);
});

test('connecting an AI, sharing and Docker stay away from this computer', async () => {
  const { body } = await call('PUT', '/api/app/ai/claude-code', { on: true });
  assert.equal(body.ai.clients.find((c) => c.id === 'claude-code').state, 'connected');
  assert.ok(fs.existsSync(path.join(root, 'home', '.claude.json')));
  await call('PUT', '/api/boards/demo-web/extensions', { share: {}, docker: {} });
  const places = (await call('GET', '/api/boards/demo-web/ext/share/places')).body.places;
  assert.deepEqual(places.map((p) => p.path), [path.join(root, 'OneDrive')]);
  assert.equal((await call('GET', '/api/boards/demo-web/ext/docker/environments')).body.problem, 'docker is not running');
});
