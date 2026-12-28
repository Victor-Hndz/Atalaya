'use strict';
// node --test extensions/docker/
// Nunca llama a Docker: un docker de mentira guarda los contenedores en memoria, y cada entorno es otro servidor de Atalaya.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { createEnvironments, openEnvironment, VERSION } = require('../../app/docker.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-docker-'));
const servers = [];
let boxes;
let calls;
let failure;
let home;
let board;

async function serve(dir, options = {}) {
  const server = createServer(path.join(root, dir), { timers: false, home: path.join(root, 'home'), ...options });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  servers.push(server);
  return server.address().port;
}

// Lo justo de docker: ps, compose up/down, start, stop y cp.
async function run(args, env = {}) {
  calls.push(args.join(' '));
  if (failure) throw Object.assign(new Error(failure), { status: 409 });
  const [what, id] = args;
  if (what === 'ps') return [...boxes.values()].map((b) => [b.id, b.state, b.name, b.port, b.test].join('\t')).join('\n');
  if (what === 'start') boxes.get(id).state = 'running';
  if (what === 'stop') boxes.get(id).state = 'exited';
  if (what === 'cp') fs.writeFileSync(path.join(args[2], 'config.json'), '{}');
  if (what === 'compose' && args.includes('up')) boxes.set(args[2], { id: args[2], state: 'running', name: env.ATALAYA_ENV, port: env.ATALAYA_PORT, test: env.ATALAYA_TEST, zone: env.TZ });
  if (what === 'compose' && args.includes('down')) boxes.delete(args[2]);
  return '';
}
// Los puertos de los entornos no existen de verdad: todos van al otro servidor de la prueba.
let other;
const request = (url, options) => fetch(url.replace(/:64\d\d\//, `:${other}/`), options);
const services = { docker: { run, request, free: async (port) => port !== 6441 } };

async function call(port, method, url, body) {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ext = (method, route, body) => call(home, method, `/api/boards/${board}/ext/docker/${route}`, body);

before(async () => {
  other = await serve('otro', { container: 'atalaya-pruebas', environment: { name: 'pruebas', test: true } });
  home = await serve('casa', { services });
  board = (await call(home, 'POST', '/api/boards', { title: 'Casa' })).body.board.id;
  await call(home, 'PUT', `/api/boards/${board}/extensions`, { docker: {} });
});
after(() => { for (const s of servers) s.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }); });
beforeEach(() => { boxes = new Map(); calls = []; failure = ''; });

test('each environment has its own container, volume and port, and says what it is', async () => {
  const first = await ext('POST', 'environments', { name: 'pruebas', test: true });
  assert.deepEqual([first.status, first.body.id, first.body.port, first.body.test], [200, 'atalaya-pruebas', 6442, true], '6441 is taken by another program');
  assert.equal(boxes.get('atalaya-pruebas').zone, process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone);
  assert.match(calls.find((c) => c.includes(' up ')), /^compose -p atalaya-pruebas -f .+compose\.yaml up -d --build --wait$/);
  await ext('POST', 'environments/atalaya-pruebas/stop', {});
  const second = await ext('POST', 'environments', { name: 'trabajo' });
  assert.deepEqual([second.body.port, second.body.test], [6443, false], 'a stopped one keeps its port');
  const { environments, version } = (await ext('GET', 'environments')).body;
  assert.equal(version, VERSION);
  assert.deepEqual(environments.map((e) => [e.name, e.running, e.version]), [['pruebas', false, ''], ['trabajo', true, VERSION]]);
  assert.deepEqual((await call(other, 'GET', '/api/app')).body.environment, { name: 'pruebas', test: true });
  assert.equal((await call(home, 'GET', '/api/app')).body.environment, null);
});

test('a name that is not one, or already taken, never reaches docker', async () => {
  for (const name of ['', '-x', 'Con Espacios', 'a'.repeat(21), '../x', '--help']) assert.equal((await ext('POST', 'environments', { name })).status, 400, name);
  await ext('POST', 'environments', { name: 'uno' });
  assert.equal((await ext('POST', 'environments', { name: 'uno' })).status, 409);
  assert.equal(calls.filter((c) => c.includes(' up ')).length, 1);
  assert.equal((await ext('POST', 'environments/otra-cosa/stop', {})).status, 404, 'only containers of Atalaya');
  assert.ok(!calls.some((c) => c.startsWith('stop')));
});

test('only a test environment loses its data', async () => {
  await ext('POST', 'environments', { name: 'pruebas', test: true });
  await ext('POST', 'environments', { name: 'trabajo' });
  assert.equal((await ext('POST', 'environments/atalaya-trabajo/empty', {})).status, 409);
  await ext('DELETE', 'environments/atalaya-trabajo', {});
  assert.ok(!calls.some((c) => / down .*-v/.test(c)), 'the volume of the other one stays');
  await ext('POST', 'environments/atalaya-pruebas/empty', {});
  assert.deepEqual(calls.filter((c) => c.startsWith('compose')).slice(-2).map((c) => c.split('compose.yaml ')[1]), ['down -v', 'up -d --build --wait']);
  await ext('DELETE', 'environments/atalaya-pruebas', {});
  assert.match(calls.at(-1), /down -v$/);
});

test('a board is copied there and back as a new one', async () => {
  await ext('POST', 'environments', { name: 'pruebas', test: true });
  await call(home, 'POST', `/api/boards/${board}/cards`, { title: 'Viaja' });
  const { content } = (await call(home, 'GET', `/api/boards/${board}/export?format=json`)).body;
  const sent = await ext('POST', 'environments/atalaya-pruebas/board', { content });
  assert.deepEqual(sent.body, { title: 'Casa', left: [] });
  const [env] = (await ext('GET', 'environments')).body.environments;
  const there = env.boards.find((b) => b.title === 'Casa');
  assert.notEqual(there.id, board);
  assert.deepEqual((await call(other, 'GET', `/api/boards/${there.id}`)).body.board.cards.map((c) => c.title), ['Viaja']);
  const back = await ext('GET', `environments/atalaya-pruebas/board?board=${there.id}`);
  assert.match(back.body.content, /Viaja/);
});

test('a backup goes to the data of this Atalaya', async () => {
  await ext('POST', 'environments', { name: 'trabajo' });
  const { path: dir } = (await ext('POST', 'environments/atalaya-trabajo/backup', {})).body;
  assert.ok(dir.startsWith(path.join(root, 'casa', 'ext', 'docker', 'backups', 'atalaya-trabajo-')));
  assert.deepEqual(fs.readdirSync(dir), ['config.json']);
});

test('without Docker it says why, and inside an environment it does not look for it', async () => {
  failure = 'docker is not running';
  assert.deepEqual((await ext('GET', 'environments')).body, { version: VERSION, inside: false, problem: 'docker is not running', environments: [] });
  process.env.ATALAYA_CONTAINER = 'atalaya-pruebas';
  try { assert.equal((await ext('GET', 'environments')).body.inside, true); } finally { delete process.env.ATALAYA_CONTAINER; }
});

test('the launcher opens the one there is, starts a stopped one and creates a missing one', async () => {
  const environments = createEnvironments(services.docker);
  assert.equal((await openEnvironment('trabajo', environments)).running, true);
  await environments.stop('atalaya-trabajo');
  assert.equal((await openEnvironment('trabajo', environments)).running, true);
  assert.ok(calls.includes('start atalaya-trabajo'));
  calls = [];
  await openEnvironment('trabajo', environments);
  assert.ok(calls.every((c) => c.startsWith('ps ')), 'already running: nothing to do');
  assert.deepEqual([(await openEnvironment('', environments)).id, boxes.get('atalaya').port], ['atalaya', '6431']);
});

test('the key of an environment is read through Docker, and its page opens with a pass', async () => {
  const dir = path.join(root, 'con-llave');
  const { ensureKey, HEADER } = require('../../app/key.js');
  const before = other;
  let key = 'x'.repeat(43);
  const locked = createEnvironments({ ...services.docker, run: async (args, env) => (args[0] === 'exec' ? (calls.push(args.join(' ')), `${key}\n`) : run(args, env)) });
  try {
    await locked.create({ name: 'cerrado' });
    other = await serve('con-llave', { container: 'atalaya-cerrado', key: ensureKey(dir), publicPort: Number(boxes.get('atalaya-cerrado').port) });
    assert.deepEqual((await locked.list())[0].boards, [], 'a key that is not the one of that environment is never sent');
    key = ensureKey(dir);
    assert.equal((await locked.list())[0].boards.length, 1, 'read again');
    const [, ticket] = /#ticket=([\w-]+)$/.exec(await locked.link('atalaya-cerrado'));
    const take = () => fetch(`http://127.0.0.1:${other}/api/app/key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket }) });
    assert.equal((await (await take()).json()).key, key);
    assert.equal((await take()).status, 403, 'only once');
    assert.equal((await fetch(`http://127.0.0.1:${other}/api/boards`, { headers: { [HEADER]: key } })).status, 200);
  } finally { other = before; }
});
