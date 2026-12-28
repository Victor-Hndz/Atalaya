'use strict';
// node --test extensions/github/
// Nunca llama a gh: las respuestas están grabadas (recortadas y con nombres de ejemplo).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { api: github } = require('./server.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-github-'));
const calls = [];
let prs = [];
let runs = [];
let failure = null;
let server;
let base;
let board;

const check = (name, conclusion, status = 'COMPLETED') => ({ __typename: 'CheckRun', name, conclusion, status, detailsUrl: `https://github.com/acme/web/actions/${name}` });
const pull = (number, extra = {}) => ({
  number, title: `Cambio ${number}`, state: 'OPEN', isDraft: false, isCrossRepository: false, url: `https://github.com/acme/web/pull/${number}`, headRefName: `rama-${number}`, baseRefName: 'main',
  mergeable: 'MERGEABLE', reviewDecision: '', statusCheckRollup: [check('test', 'SUCCESS')], createdAt: '2099-01-01T00:00:00Z', mergedAt: null, updatedAt: '2099-01-01T00:00:00Z', author: { login: 'ana' }, ...extra,
});

async function gh(args) {
  calls.push(args.join(' '));
  if (failure) throw new Error(failure);
  if (args[0] === 'pr') return prs;
  if (args[0] === 'run') return runs;
  if (args[1] === 'list') return [{ nameWithOwner: 'acme/web' }];
  return { nameWithOwner: 'acme/web', url: 'https://github.com/acme/web', defaultBranchRef: { name: 'main' }, latestRelease: null };
}

async function call(method, url, body) {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ext = (method, route, body) => call(method, `/api/boards/${board.id}/ext/github/${route}`, body);
const sync = async () => (await ext('POST', 'sync', {})).body.changes;
const card = async (id) => (await call('GET', `/api/boards/${board.id}`)).body.board.cards.find((c) => c.id === id);
const create = async (fields) => (await call('POST', `/api/boards/${board.id}/cards`, fields)).body.card.id;
const role = async (id) => {
  const { column } = await card(id);
  return board.columns.find((c) => c.id === column).role;
};

before(async () => {
  fs.writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({ lang: 'es' }));
  server = createServer(dir, { timers: false, services: { gh } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  board = (await call('POST', '/api/boards', { title: 'Web', lang: 'es' })).body.board;
  await call('POST', `/api/boards/${board.id}/columns`, { name: 'En revisión', role: 'in-review', index: 2 });
  await call('PUT', `/api/boards/${board.id}/extensions`, { git: {}, github: {} });
  board = (await call('GET', `/api/boards/${board.id}`)).body.board;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { prs = []; runs = []; failure = null; });

test('without a repository nothing is read, and choosing one checks it and accepts its address', async () => {
  await server.runTasks('github');
  assert.equal(calls.length, 0);
  assert.equal((await ext('POST', 'sync', {})).status, 400);
  assert.equal((await ext('PUT', 'repo', { repo: 'web' })).status, 400);
  const { status, body } = await ext('PUT', 'repo', { repo: 'https://github.com/acme/web.git' });
  assert.equal(status, 200);
  assert.equal(body.repo, 'acme/web');
  assert.ok(calls.every((c) => /^(pr list|run list|repo view|repo list|api graphql -f query=query\() ?/.test(c)), calls.join('\n'));
  assert.deepEqual((await ext('GET', 'repos')).body.repos, ['acme/web']);
});

test('a card is linked by its branch or by its id in the title, never from a fork or an older pull request', async () => {
  const [byTitle, byBranch, other] = [await create({ title: 'a' }), await create({ title: 'b', branch: 'rama-2' }), await create({ title: 'c' })];
  prs = [
    pull(1, { title: `Arregla ${byTitle}: el alta` }), pull(2), pull(3, { title: `${other} desde fuera`, isCrossRepository: true }),
    pull(4, { title: `${other} de antes`, createdAt: '2001-01-01T00:00:00Z' }), pull(5, { title: `${other}0 es otra` }),
  ];
  await sync();
  assert.deepEqual((await card(byTitle)).pulls, ['#1']);
  assert.deepEqual((await card(byBranch)).pulls, ['#2']);
  assert.deepEqual((await card(other)).pulls, []);
  assert.equal(await role(byTitle), 'in-review');
  assert.equal(await role(other), 'todo');
});

test('a card goes forward when its pull request changes, once: moving it back by hand is respected', async () => {
  const id = await create({ title: 'd', pulls: ['https://github.com/acme/web/pull/10'] });
  assert.deepEqual((await card(id)).pulls, ['#10']);
  prs = [pull(10, { isDraft: true })];
  await sync();
  assert.equal(await role(id), 'doing');
  prs = [pull(10)];
  await sync();
  assert.equal(await role(id), 'in-review');
  const doing = board.columns.find((c) => c.role === 'doing').id;
  await call('PATCH', `/api/boards/${board.id}/cards/${id}`, { column: doing, version: (await card(id)).version });
  assert.deepEqual(await sync(), []);
  assert.equal(await role(id), 'doing');
  prs = [pull(10, { state: 'MERGED' })];
  await sync();
  assert.equal(await role(id), 'done');
});

test('a failing CI, a conflict or a closed pull request blocks the card without names or language; a block by hand is kept', async () => {
  const [id, mine] = [await create({ title: 'e', pulls: ['#20'] }), await create({ title: 'f', pulls: ['20'], blocked: 'espero a Ana' })];
  prs = [pull(20, { statusCheckRollup: [check('test', 'SUCCESS'), check('lint', 'FAILURE'), { __typename: 'StatusContext', context: 'deploy', state: 'ERROR' }] })];
  await sync();
  assert.equal((await card(id)).blocked, '[#20] CI fails');
  assert.equal((await card(mine)).blocked, 'espero a Ana');
  prs = [pull(20, { mergeable: 'CONFLICTING' })];
  await sync();
  assert.equal((await card(id)).blocked, '[#20] merge conflicts');
  prs = [pull(20)];
  await sync();
  assert.equal((await card(id)).blocked, '');
  prs = [pull(20, { state: 'CLOSED' })];
  await sync();
  assert.equal((await card(id)).blocked, '[#20] closed without merging');
  assert.equal((await card(mine)).blocked, 'espero a Ana');
});

test('a reading that changes nothing writes nothing, and what GitHub does is not undone with undo', async () => {
  prs = [pull(30)];
  await sync();
  const { entries } = (await call('GET', `/api/boards/${board.id}/history`)).body;
  await sync();
  assert.equal((await call('GET', `/api/boards/${board.id}/history`)).body.entries.length, entries.length);
  assert.ok(entries.some((e) => e.via === 'github'));
});

test('the last run of each workflow of the main branch says how the CI is; an error keeps what was read', async () => {
  runs = [
    { workflowName: 'CI', displayTitle: 'b', status: 'in_progress', conclusion: '', url: 'u', createdAt: '2' }, { workflowName: 'CI', displayTitle: 'a', status: 'completed', conclusion: 'success', url: 'u', createdAt: '1' },
    { workflowName: 'CodeQL', displayTitle: 'b', status: 'completed', conclusion: 'failure', url: 'u', createdAt: '2' },
  ];
  prs = [pull(40)];
  await sync();
  assert.deepEqual((await ext('GET', 'status')).body.runs.map((r) => [r.name, r.state]), [['CI', 'pending'], ['CodeQL', 'bad']]);
  failure = 'gh has no session';
  const { status, body } = await ext('POST', 'sync', {});
  assert.equal(status, 502);
  assert.equal(body.error, failure);
  const view = (await call('GET', `/api/boards/${board.id}`)).body.views.github;
  assert.equal(view.error, failure);
  assert.equal(view.prs.length, 1);
});

test('mentions finds a whole id only', () => {
  for (const text of ['T-5: x', 'feat/T-5-login', 'fix (t-5)', 'cierra T-5']) assert.ok(github.mentions(text, 'T-5'), text);
  for (const text of ['T-50', 'WT-5', 'T-', '']) assert.ok(!github.mentions(text, 'T-5'), text);
});

test('a card field that is not a pull request is refused', async () => {
  assert.equal((await call('POST', `/api/boards/${board.id}/cards`, { title: 'g', pulls: ['la primera'] })).status, 400);
});
