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
// Las que ya no salen en la lista, por su número: solo se leen preguntando por ellas.
let older = {};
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

const asked = () => calls.flatMap((c) => [...c.matchAll(/:pullRequest\(number:(\d+)\)/g)].map((x) => Number(x[1])));
const graph = ({ statusCheckRollup: nodes, author, ...pr }) => ({ ...pr, author: { __typename: 'User', ...author }, commits: { nodes: [{ commit: { statusCheckRollup: nodes && { contexts: { nodes } } } }] } });

async function gh(args) {
  calls.push(args.join(' '));
  if (failure) throw new Error(failure);
  if (args[0] === 'pr') return prs;
  const wanted = [...args.join(' ').matchAll(/(\w+):pullRequest\(number:(\d+)\)/g)];
  if (wanted.length) return { data: { repository: Object.fromEntries(wanted.map(([, name, n]) => [name, older[n] ? graph(older[n]) : null])) } };
  if (args[0] === 'run') return runs;
  if (args[1] === 'list') return [{ nameWithOwner: 'acme/web' }];
  if (args.at(-1) === 'query={viewer{login}}') return { data: { viewer: { login: 'ana' } } };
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
beforeEach(() => { prs = []; older = {}; runs = []; failure = null; calls.length = 0; });

test('without a repository nothing is read, and choosing one checks it and accepts its address', async () => {
  await server.runTasks('github');
  assert.equal(calls.length, 0);
  assert.equal((await ext('POST', 'sync', {})).status, 400);
  assert.equal((await ext('PUT', 'repo', { repo: 'web' })).status, 400);
  const { status, body } = await ext('PUT', 'repo', { repo: 'https://github.com/acme/web.git' });
  assert.equal(status, 200);
  assert.equal(body.repo, 'acme/web');
  assert.ok(calls.every((c) => /^(pr list|run list|repo view|repo list|api graphql -f query=(query\(|\{viewer\{login\}\}$)) ?/.test(c)), calls.join('\n'));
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

test('a linked pull request that is no longer among the newest is read apart, until it is merged: it moves its card and unblocks it', async () => {
  const [id, both] = [await create({ title: 'antigua', pulls: ['#5'] }), await create({ title: 'antigua y nueva', pulls: ['#6', '#700'] })];
  older = { 5: pull(5, { statusCheckRollup: [check('test', 'FAILURE')] }), 6: pull(6, { statusCheckRollup: null }) };
  prs = [pull(700, { state: 'MERGED' })];
  await sync();
  assert.deepEqual([await role(id), (await card(id)).blocked], ['in-review', '[#5] CI fails']);
  assert.equal(await role(both), 'in-review', 'one merged and another still open');
  const { prs: seen } = (await ext('GET', 'status')).body;
  assert.deepEqual(seen.filter((p) => p.number !== 10).map((p) => p.key), ['#700', '#6', '#5']);
  assert.deepEqual(seen.at(-1), github.summary(older[5]), 'the same as the ones of the list');

  older = { 5: pull(5, { state: 'MERGED' }), 6: pull(6, { state: 'MERGED' }) };
  await sync();
  assert.deepEqual([await role(id), (await card(id)).blocked, await role(both)], ['done', '', 'done']);
  calls.length = 0;
  await sync();
  assert.deepEqual(asked().filter((n) => [5, 6].includes(n)), [], 'a merged one does not change');
});

test('older pull requests are read one hundred at a time, and a card waits until all of its own are read; one that does not exist does not count', async () => {
  const many = Array.from({ length: 101 }, (_, i) => 1000 + i);
  const [id, wrong] = [await create({ title: 'muchas', pulls: [...many.map(String), '#700'] }), await create({ title: 'una que no existe', pulls: ['#99999', '#700'] })];
  older = Object.fromEntries(many.map((n) => [n, pull(n, { state: 'MERGED' })]));
  prs = [pull(700, { state: 'MERGED' })];
  await sync();
  assert.deepEqual([await role(id), await role(wrong)], ['todo', 'done']);
  assert.equal(asked().filter((n) => many.includes(n)).length, 99, 'the newest first, and #99999 is one more');
  await sync();
  assert.equal(await role(id), 'done');
});

test('what gh answers: a query about something that does not exist brings the rest, and any other failure is one', () => {
  const failed = Object.assign(new Error('Command failed: gh'), { code: 1 });
  const missing = (type) => JSON.stringify({ data: { repository: { p5: { number: 5 }, p6: null } }, errors: [{ type, path: ['repository', 'p6'], message: 'Could not resolve' }] });
  assert.deepEqual(github.answerOf(null, '[]', ''), []);
  assert.equal(github.answerOf(failed, missing('NOT_FOUND'), 'gh: Could not resolve').data.repository.p5.number, 5);
  assert.throws(() => github.answerOf(failed, missing('FORBIDDEN'), 'gh: Resource not accessible\nmore'), { message: 'gh: Resource not accessible' });
  assert.throws(() => github.answerOf(failed, '{"data":{"repository":null},"errors":[{"type":"NOT_FOUND"}]}', 'gh: Could not resolve to a Repository'), /Repository/);
  assert.throws(() => github.answerOf(failed, '', 'run: gh auth login'), { message: 'gh has no session' });
  assert.throws(() => github.answerOf(Object.assign(new Error('x'), { code: 'ENOENT' }), '', ''), { message: 'gh is not installed' });
  assert.throws(() => github.answerOf(null, 'hola', ''), { message: 'gh did not return JSON' });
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
  assert.ok(view.prs.some((p) => p.key === '#40'));
});

test('a card is named by its whole id only, or by the prefix of its board', () => {
  const named = (title, prefix = 'T') => github.named({ title, branch: '' }, prefix);
  for (const text of ['T-5: x', 'feat/T-5-login', 'fix (t-5)', 'cierra T-5']) assert.deepEqual(named(text), ['T-5'], text);
  for (const text of ['T-50', 'WT-5', 'T-', '', 'ATA-5']) assert.ok(!named(text).includes('T-5'), text);
  assert.deepEqual([named('ata-5 y T-6, ATA-7', 'ATA'), github.named({ title: 'x', branch: '2.4.0/T-8-T-9' }, 'T')], [['T-5', 'T-7'], ['T-8', 'T-9']]);
});

test('two boards that read the same repository: a number alone does not say whose card it is, the noted branch does, and a prefix ends the doubt', async () => {
  const [one, two] = [{ title: 'Uno', repo: 'acme/api' }, { title: 'Dos', repo: 'Acme/API' }];
  for (const x of [one, two]) {
    x.url = `/api/boards/${(await call('POST', '/api/boards', { title: x.title, lang: 'es' })).body.board.id}`;
    x.set = (settings) => call('PUT', `${x.url}/extensions`, { git: {}, github: { repo: x.repo, ...settings } });
    x.look = async () => {
      assert.equal((await call('POST', `${x.url}/ext/github/sync`, {})).status, 200);
      const { body } = await call('GET', x.url);
      const { unlinked, twin } = body.views.github;
      return { pulls: body.board.cards.map((c) => c.pulls), unlinked, twin, columns: body.board.cards.map((c) => c.column) };
    };
    await x.set();
  }
  for (const [x, title, branch] of [[one, 'a', ''], [one, 'b', 'alta'], [two, 'a', ''], [two, 'b', '']]) await call('POST', `${x.url}/cards`, { title, branch });
  prs = [pull(50, { title: 'T-1: algo', state: 'MERGED' }), pull(51, { title: 'T-2: el alta', headRefName: 'alta' }), pull(52, { title: 'web-1 y web-2', state: 'MERGED' })];
  assert.deepEqual(await one.look(), { pulls: [[], ['#51']], unlinked: [['#50', 'T-1']], twin: 'Dos', columns: ['todo', 'todo'] });
  assert.deepEqual(await two.look(), { pulls: [[], []], unlinked: [['#50', 'T-1'], ['#51', 'T-2']], twin: 'Uno', columns: ['todo', 'todo'] });
  // Con un prefijo en uno, el otro es el único que nombra sus tarjetas T-1.
  await one.set({ prefix: ' web- ' });
  assert.deepEqual(await one.look(), { pulls: [['#52'], ['#51', '#52']], unlinked: [], twin: '', columns: ['done', 'todo'] });
  assert.deepEqual(await two.look(), { pulls: [['#50'], ['#51']], unlinked: [], twin: '', columns: ['done', 'todo'] });
  for (const x of [one, two]) await call('DELETE', x.url);
});

test('on a private board, the pull request of another person is not linked by its number, and it is said; on a shared one it is', async () => {
  const [ours, robot, theirs] = [await create({ title: 'mía' }), await create({ title: 'de un robot' }), await create({ title: 'suya' })];
  prs = [pull(60, { title: ours }), pull(61, { title: robot, author: { login: 'app/dependabot', is_bot: true } }), pull(62, { title: theirs, state: 'MERGED', author: { login: 'luis' } })];
  await sync();
  assert.deepEqual([(await card(ours)).pulls, (await card(robot)).pulls, (await card(theirs)).pulls, await role(theirs)], [['#60'], ['#61'], [], 'todo']);
  const { unlinked, twin } = (await ext('GET', 'status')).body;
  assert.deepEqual([unlinked, twin], [[['#62', theirs]], '']);
  await call('PATCH', `/api/boards/${board.id}`, { mode: 'shared' });
  await sync();
  assert.deepEqual([(await card(theirs)).pulls, (await ext('GET', 'status')).body.unlinked], [['#62'], []]);
  await call('PATCH', `/api/boards/${board.id}`, { mode: 'private' });
});

test('a card field that is not a pull request of the repository of the board is refused, and it is said why', async () => {
  const add = async (value, url = `/api/boards/${board.id}`) => { const { status, body } = await call('POST', `${url}/cards`, { title: 'g', pulls: [value] }); return status === 201 ? body.card.pulls : body.error; };
  assert.equal(await add('la primera'), 'not a pull request: la primera');
  assert.equal(await add('https://github.com/otra/cosa/pull/200'), 'that pull request is from another repository (otra/cosa): this board reads acme/web');
  assert.deepEqual(await add('https://github.com/ACME/Web/pull/200/files'), ['#200']);
  const { id } = (await call('POST', '/api/boards', { title: 'Sin repositorio' })).body.board;
  await call('PUT', `/api/boards/${id}/extensions`, { github: {} });
  assert.match(await add('https://github.com/acme/web/pull/7', `/api/boards/${id}`), /choose the repository of this board/);
  assert.deepEqual(await add('7', `/api/boards/${id}`), ['#7']);
  await call('DELETE', `/api/boards/${id}`);
});
