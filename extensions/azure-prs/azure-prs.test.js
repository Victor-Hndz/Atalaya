'use strict';
// node --test extensions/azure-prs/
// Nunca llama a az: las respuestas están grabadas (recortadas y con nombres de ejemplo).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { api: prs } = require('./server.js');

const MERGE = '66b1b891ed920460ea304141d498af85309982cb';
const REPO = 'Contoso.Shop';
const WEB = `https://dev.azure.com/org/Sales/_git/${REPO}`;

// Una PR como la devuelve az, con lo que pida cada test.
function recorded(pr = {}, calls = []) {
  const { number = 1, status = 'completed', merge = 'succeeded', policies = [], commits = ['c1aaaaaaaa', 'c2bbbbbbbb'], builds = [], delay = 0 } = pr;
  return async (args) => {
    calls.push(args.join(' '));
    if (delay) await new Promise((ok) => setTimeout(ok, delay));
    const url = args[args.indexOf('--url') + 1] ?? '';
    if (args[2] === 'show') {
      const id = Number(args[args.indexOf('--id') + 1]);
      return {
        pullRequestId: id, title: `Feat: corrección ${id}`, status, mergeStatus: merge, isDraft: false,
        sourceRefName: 'refs/heads/features/revision', targetRefName: 'refs/heads/main',
        creationDate: '2026-12-02T10:02:25Z', closedDate: '2026-12-02T11:59:38Z', lastMergeCommit: { commitId: MERGE },
        reviewers: [{ vote: 0 }, { vote: 10 }, { vote: 10 }, { vote: -10 }],
        repository: { id: 'rid', name: REPO, project: { name: 'Sales' }, url: 'https://dev.azure.com/org/pid/_apis/git/repositories/rid', webUrl: WEB },
      };
    }
    if (args[2] === 'policy') return policies;
    if (/\/iterations\/\d+\/changes/.test(url)) {
      return { changeEntries: [
        { item: { path: `/${REPO}.Web.App/Pages/x.cs` } }, { item: { path: `/${REPO}.Api.Service/M.cs` } },
        { item: { path: `/${REPO}.Api.Service.Test/T.cs` } }, { item: { path: '/Config/a.json' } }, { item: { path: `/${REPO}.HttpClient/C.cs` } },
      ] };
    }
    // Una librería (HttpClient) no tiene tags de despliegue propios.
    if (url.includes('/refs?')) return { n: url.includes('-HttpClient-') ? 0 : 1 };
    if (url.includes('/iterations')) return { value: [{}, {}, {}, {}] };
    if (url.includes('build/builds')) return { value: builds };
    if (/pullRequests\/\d+\/commits/.test(url)) return { c: commits };
    if (url.includes('diffs/commits')) return { commonCommit: url.includes('targetVersion=old') ? 'other' : MERGE };
    if (url.includes('/commits?searchCriteria')) {
      if (url.includes('version=features%2Fx&')) return { c: ['bbbbbbb1230000000000000000000000000000000'] };
      if (url.includes('version=features%2Fnew&')) throw new Error('TF401175:The version descriptor <Branch: features/new > could not be resolved');
      throw new Error('no answer');
    }
    throw new Error(`unexpected call: ${args.join(' ')}`);
  };
}

const BUILDS = [
  { id: 1, sourceBranch: 'refs/tags/prod-Other.App-10.0.155', status: 'completed', result: 'succeeded', sourceVersion: 'c1', finishTime: '2026-12-03T08:00:00Z' },
  { id: 2, sourceBranch: 'refs/tags/test-Web.App-11.0.9', status: 'completed', result: 'failed', sourceVersion: 'c2', finishTime: '2026-12-03T09:00:00Z' },
  { id: 3, sourceBranch: 'refs/tags/prod-Web.App-11.0.9', status: 'completed', result: 'succeeded', sourceVersion: 'c3', finishTime: '2026-12-03T10:00:00Z' },
  { id: 4, sourceBranch: 'refs/tags/prod-Api.Service-11.1.2', status: 'completed', result: 'succeeded', sourceVersion: 'old', finishTime: '2026-12-03T10:00:00Z' },
  { id: 5, sourceBranch: 'refs/pull/16757/merge', status: 'completed', result: 'succeeded', sourceVersion: 'c5' },
];

test('decode reads UTF-8 and, if it is not, Windows-1252 (what az returns on Windows)', () => {
  assert.equal(prs.decode(Buffer.from('corrección ñ', 'utf8')), 'corrección ñ');
  assert.equal(prs.decode(Buffer.from([0x63, 0x69, 0xf3, 0x6e, 0x20, 0xf1])), 'ción ñ');
});

test('piecesOf takes the folders of the repo without the tests', () => {
  assert.deepEqual(prs.piecesOf([`/${REPO}.Web.App/a`, `/${REPO}.Api.Service.Test/b`, '/docs/c', `/${REPO}.Web.App/d`], REPO), ['Web.App']);
  assert.deepEqual(prs.piecesOf([`/${REPO}.Web.App/a`, `/${REPO}.Web.Specs/b`], REPO, '\\.Specs$'), ['Web.App']);
});

test('syncPr sums up the PR, its pieces and the deployments that contain the merge, read only', async () => {
  const calls = [];
  const pr = await prs.syncPr({ key: 'PR-16654', number: 16654 }, recorded({ builds: BUILDS }, calls), { organization: 'https://dev.azure.com/org' });
  assert.equal(pr.status, 'completed');
  assert.equal(pr.source, 'features/revision');
  assert.equal(pr.title, 'Feat: corrección 16654');
  assert.equal(pr.project, 'Sales');
  assert.equal(pr.repo, REPO);
  assert.equal(pr.url, `${WEB}/pullrequest/16654`);
  assert.deepEqual(pr.votes, { approved: 2, rejected: 1, waiting: 0, total: 4 });
  assert.deepEqual(pr.pieces, ['Api.Service', 'Web.App']);
  assert.deepEqual(pr.noDeploy, ['HttpClient']);
  assert.deepEqual(pr.deployments.map((d) => `${d.tag}:${d.env}:${d.result}`), ['test-Web.App-11.0.9:test:failed', 'prod-Web.App-11.0.9:prod:succeeded']);
  assert.deepEqual(pr.checkedBuilds, [2, 3, 4]);
  assert.deepEqual(pr.commits, ['c1aaaaaaaa', 'c2bbbbbbbb']);
  assert.ok(calls.every((l) => !/--method|create|update|delete|set-vote/.test(l)), 'read only');
  assert.ok(calls.every((l) => l.includes('--query')), 'each call asks only for the fields it uses');
  assert.ok(calls.filter((l) => l.startsWith('repos')).every((l) => l.includes('--organization https://dev.azure.com/org')));
  assert.equal(prs.deployedIn(pr, 'prod'), false);
});

test('syncPr does not look again at builds already checked nor at the commits of a closed PR', async () => {
  const calls = [];
  const previous = { key: 'PR-16654', number: 16654, pieces: ['Api.Service', 'Web.App'], noDeploy: [], deployments: [], checkedBuilds: [2, 3, 4], commits: ['c1aaaaaaaa'] };
  await prs.syncPr(previous, recorded({ builds: BUILDS }, calls));
  assert.equal(calls.filter((l) => /pullRequests\/\d+\/commits/.test(l)).length, 0);
  assert.equal(calls.filter((l) => l.includes('/iterations')).length, 0);
  assert.equal(calls.filter((l) => l.includes('diffs/commits')).length, 0);
});

test('syncPr recomputes the pieces read before separating the libraries', async () => {
  const previous = { key: 'PR-16654', number: 16654, pieces: ['HttpClient', 'Api.Service', 'Web.App'], deployments: [], checkedBuilds: [2, 3, 4] };
  const pr = await prs.syncPr(previous, recorded({ builds: BUILDS }));
  assert.deepEqual(pr.pieces, ['Api.Service', 'Web.App']);
  assert.deepEqual(pr.noDeploy, ['HttpClient']);
});

test('the tag pattern is configurable', async () => {
  const builds = [{ id: 9, sourceBranch: 'refs/tags/release/live/Web.App/2.0', status: 'completed', result: 'succeeded', sourceVersion: 'c9', finishTime: '2026-12-03T10:00:00Z' }];
  const config = { tagPattern: '^refs/tags/release/(?<env>[a-z]+)/(?<piece>[^/]+)/(?<version>.+)$', tagContains: '/{piece}/' };
  const calls = [];
  const pr = await prs.syncPr({ key: 'PR-1', number: 1 }, recorded({ builds }, calls), config);
  assert.deepEqual(pr.deployments.map((d) => `${d.piece}:${d.env}`), ['Web.App:live']);
  assert.ok(calls.some((l) => l.includes('filterContains=%2FWeb.App%2F')));
});

test('a pattern made slow on purpose in the settings of a board is stopped, and not tried again', async () => {
  const builds = [{ id: 9, sourceBranch: `refs/tags/${'a'.repeat(60)}!`, status: 'completed', result: 'succeeded', sourceVersion: 'c9', finishTime: '2026-12-03T10:00:00Z' }];
  const long = [`/${REPO}.${'a'.repeat(60)}!/x`];
  const started = Date.now();
  await assert.rejects(prs.syncPr({ key: 'PR-1', number: 1 }, recorded({ builds }), { tagPattern: '^refs/tags/(a+)+$' }), /the pattern takes too long/);
  assert.throws(() => prs.piecesOf(long, REPO, '(a+)+$'), /the pattern takes too long/);
  const again = Date.now();
  for (let i = 0; i < 20; i++) assert.throws(() => prs.piecesOf(long, REPO, '(a+)+$'), /the pattern takes too long/);
  assert.ok(Date.now() - again < 1000 && Date.now() - started < 20000);
  assert.throws(() => prs.piecesOf([`/${REPO}.A/x`], REPO, '('), /Invalid regular expression/);
});

test('deployedIn needs every piece in that environment', () => {
  const pr = { pieces: ['A', 'B'], deployments: [{ piece: 'A', env: 'prod', result: 'succeeded' }, { piece: 'B', env: 'test', result: 'succeeded' }] };
  assert.equal(prs.deployedIn(pr, 'prod'), false);
  pr.deployments.push({ piece: 'B', env: 'prod', result: 'succeeded' });
  assert.equal(prs.deployedIn(pr, 'prod'), true);
});

// Por HTTP, con un tablero con las columnas de los roles y el az grabado de cada test.
let dataDir;
let server;
let base;
let az = recorded();

async function call(method, url, body) {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

async function newBoard() {
  const id = (await call('POST', '/api/boards', { title: 'PRs' })).body.board.id;
  for (const [name, role, index] of [['Revisión', 'in-review', 2], ['Pte. despliegue', 'merged', 3]]) await call('POST', `/api/boards/${id}/columns`, { name, role, index });
  assert.equal((await call('PUT', `/api/boards/${id}/extensions`, { git: {}, 'azure-prs': { production: 'prod' } })).status, 200);
  const url = (rest = '') => `/api/boards/${id}${rest}`;
  const board = async () => (await call('GET', url())).body;
  const view = async () => (await board()).views['azure-prs'];
  const card = async (cardId) => (await board()).board.cards.find((c) => c.id === cardId);
  const columnOf = async (cardId) => {
    const b = (await board()).board;
    return b.columns.find((c) => c.id === b.cards.find((x) => x.id === cardId).column).role;
  };
  return { id, url, board, view, card, columnOf };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-prs-'));
  server = createServer(dataDir, { timers: false, services: { az: (args) => az(args) } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('azure-prs needs git and the columns of its roles', async () => {
  const id = (await call('POST', '/api/boards', { title: 'Sin roles' })).body.board.id;
  assert.match((await call('PUT', `/api/boards/${id}/extensions`, { git: {}, 'azure-prs': {} })).body.error, /in-review, merged/);
  await call('POST', `/api/boards/${id}/columns`, { name: 'R', role: 'in-review' });
  await call('POST', `/api/boards/${id}/columns`, { name: 'M', role: 'merged' });
  assert.match((await call('PUT', `/api/boards/${id}/extensions`, { 'azure-prs': {} })).body.error, /git/);
});

test('link and unlink PRs; a card or an epic does not accept a PR that is not linked', async () => {
  az = recorded({ status: 'active' });
  const b = await newBoard();
  assert.equal((await call('POST', b.url('/cards'), { title: 'x', prs: ['PR-5'] })).status, 400);
  assert.equal((await call('POST', b.url('/epics'), { title: 'E', pr: 'PR-5' })).status, 409);
  const linked = await call('POST', b.url('/ext/azure-prs/prs'), { number: '5', project: 'Sales', repo: REPO });
  assert.equal(linked.status, 201);
  assert.deepEqual([linked.body.pr.key, linked.body.pr.project, linked.body.pr.repo], ['PR-5', 'Sales', REPO]);
  assert.equal((await call('POST', b.url('/ext/azure-prs/prs'), { number: 5 })).status, 200);
  assert.equal((await call('POST', b.url('/ext/azure-prs/prs'), { number: 'abc' })).status, 400);
  const { card } = (await call('POST', b.url('/cards'), { title: 'x', prs: ['PR-5'], blocked: '[PR-5] PR abandoned' })).body;
  const { epic } = (await call('POST', b.url('/epics'), { title: 'E', pr: 'PR-5' })).body;
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal((await call('DELETE', b.url('/ext/azure-prs/prs/PR-5'))).status, 200);
  const after = (await b.board()).board;
  assert.deepEqual(after.ext['azure-prs'].prs, []);
  const c = after.cards.find((x) => x.id === card.id);
  assert.deepEqual([c.prs, c.blocked, after.epics.find((e) => e.id === epic.id).pr], [[], '', '']);
});

test('linked cards only move forward, by role, as the PR advances', async () => {
  const b = await newBoard();
  az = recorded({ status: 'active' });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 1 });
  await call('POST', b.url('/ext/azure-prs/sync'));
  const a = (await call('POST', b.url('/cards'), { title: 'a', prs: ['PR-1'] })).body.card;
  const done = (await call('POST', b.url('/cards'), { title: 'b', prs: ['PR-1'], column: 'done' })).body.card;
  assert.deepEqual((await call('POST', b.url('/ext/azure-prs/sync'))).body.changes, [`PR-1 · ${a.id}: todo → ${(await b.board()).board.columns[2].id}`]);
  assert.equal(await b.columnOf(a.id), 'in-review');
  az = recorded({ builds: BUILDS.slice(0, 3) });
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal(await b.columnOf(a.id), 'merged');
  assert.equal(await b.columnOf(done.id), 'done', 'never backwards');
  const all = [...BUILDS.slice(0, 3), { id: 6, sourceBranch: 'refs/tags/prod-Api.Service-11.1.3', status: 'completed', result: 'succeeded', sourceVersion: 'c6', finishTime: '2026-12-04T10:00:00Z' }];
  az = recorded({ builds: all });
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal(await b.columnOf(a.id), 'done');
  // Lo que mueve la PR no se deshace con undo: deshace lo último del usuario.
  const { entries } = (await call('GET', b.url('/history?limit=1'))).body;
  assert.equal(entries[0].via, 'azure-prs');
});

test('a card goes forward once for each change of its PR: moving it back by hand is respected', async () => {
  const b = await newBoard();
  const active = recorded({ status: 'active' });
  const completed = recorded();
  az = active;
  for (const number of [1, 2]) await call('POST', b.url('/ext/azure-prs/prs'), { number });
  await call('POST', b.url('/ext/azure-prs/sync'));
  const { id } = (await call('POST', b.url('/cards'), { title: 'a', prs: ['PR-1', 'PR-2'] })).body.card;
  const sync = async () => (await call('POST', b.url('/ext/azure-prs/sync'))).body.changes;
  const edit = async (fields) => assert.equal((await call('PATCH', b.url(`/cards/${id}`), { ...fields, version: (await b.card(id)).version })).status, 200);
  const { columns } = (await b.board()).board;
  const back = (role) => edit({ column: columns.find((c) => c.role === role).id });
  await sync();
  assert.equal(await b.columnOf(id), 'in-review');
  await back('todo');
  assert.deepEqual(await sync(), []);
  assert.equal(await b.columnOf(id), 'todo');
  // Solo cambia una de las dos: la otra, que sigue activa, no vuelve a contar.
  az = (args) => (args[args.indexOf('--id') + 1] === '2' ? active : completed)(args);
  await sync();
  assert.equal(await b.columnOf(id), 'merged');
  await back('doing');
  for (let i = 0; i < 2; i++) assert.deepEqual(await sync(), []);
  assert.equal(await b.columnOf(id), 'doing');
  // Quitada y vuelta a enlazar, cuenta de nuevo.
  await edit({ prs: ['PR-2'] });
  await sync();
  await edit({ prs: ['PR-1', 'PR-2'] });
  await sync();
  assert.equal(await b.columnOf(id), 'merged');
  // En el tablero no queda nada de una pull request que ya no está enlazada.
  await call('DELETE', b.url('/ext/azure-prs/prs/PR-1'));
  assert.deepEqual((await b.board()).board.ext['azure-prs'].applied, [`PR-2 ${id} in-review`]);
});

test('the PR blocks its cards for conflicts, policies or a failed deployment, and unblocks only its own blocks', async () => {
  const b = await newBoard();
  az = recorded({ status: 'active', merge: 'conflicts' });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 1 });
  const a = (await call('POST', b.url('/cards'), { title: 'a', prs: ['PR-1'] })).body.card;
  const manual = (await call('POST', b.url('/cards'), { title: 'b', prs: ['PR-1'], blocked: 'waiting for the OK in production' })).body.card;
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal((await b.card(a.id)).blocked, '[PR-1] merge conflicts');
  assert.equal((await b.card(manual.id)).blocked, 'waiting for the OK in production');
  az = recorded({ status: 'active', policies: [{ status: 'rejected', configuration: { isBlocking: true, type: { displayName: 'Build' } } }] });
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal((await b.card(a.id)).blocked, '[PR-1] a policy fails');
  az = recorded({ builds: BUILDS.slice(1, 2) });
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal((await b.card(a.id)).blocked, '[PR-1] a deployment failed');
  assert.deepEqual((await b.view()).prs[0].failed, ['test-Web.App-11.0.9'], 'which one is only in the view');
  az = recorded({ builds: [{ ...BUILDS[1], id: 7, sourceBranch: 'refs/tags/test-Web.App-11.0.10', result: 'succeeded', finishTime: '2026-12-03T11:00:00Z' }] });
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal((await b.card(a.id)).blocked, '');
});

test('epic PR: a card of the epic joins it when all its commits are in the PR', async () => {
  const b = await newBoard();
  az = recorded({ status: 'active', commits: ['abc1234def0000000000000000000000000000000'] });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 7 });
  const { epic } = (await call('POST', b.url('/epics'), { title: 'Épica', pr: 'PR-7' })).body;
  const ids = [];
  for (const body of [{ epic: epic.id, commit: 'abc1234def' }, { epic: epic.id, commit: 'abc1234def, 9999999aaa' }, { epic: epic.id }, { commit: 'abc1234def' }]) {
    ids.push((await call('POST', b.url('/cards'), { title: 'x', ...body })).body.card.id);
  }
  const { changes } = (await call('POST', b.url('/ext/azure-prs/sync'))).body;
  assert.equal(changes[0], `PR-7 · ${ids[0]}: joins the PR (commit abc1234def)`);
  const { board } = await b.board();
  assert.deepEqual(ids.map((id) => board.cards.find((c) => c.id === id).prs.length), [1, 0, 0, 0]);
});

test('pushed commits: looked up in the PRs and in the remote branch of the card; without repo or answer, unknown', async () => {
  const b = await newBoard();
  az = recorded({ status: 'active', commits: ['aaaaaaa111'] });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 1 });
  await call('POST', b.url('/ext/azure-prs/sync'));
  const cases = [['aaaaaaa', 'Shop', ''], ['bbbbbbb', 'Shop', 'features/x'], ['ccccccc, bbbbbbb', 'Shop', 'features/x'], ['ddddddd', 'Shop', 'features/new'],
    ['eeeeeee', 'Other', 'features/x'], ['', 'Shop', 'features/x'], ['fffffff', 'Shop', 'features/down'], ['ggggggg', 'Shop', '']];
  const ids = [];
  for (const [commit, project, branch] of cases) ids.push((await call('POST', b.url('/cards'), { title: commit || 'no commit', commit, project, branch })).body.card.id);
  const calls = [];
  az = recorded({ status: 'active', commits: ['aaaaaaa111'] }, calls);
  await call('POST', b.url('/ext/azure-prs/sync'));
  const pushed = (await b.board()).views['azure-prs'].pushed;
  assert.deepEqual(ids.map((id) => pushed[id]), ['yes', 'yes', 'no', 'no', '', '', '', '']);
  const branchCalls = calls.filter((l) => l.includes('searchCriteria'));
  assert.ok(branchCalls[0].includes('https://dev.azure.com/org/Sales/_apis/git/repositories/Contoso.Shop/commits?searchCriteria.itemVersion.version=features%2Fx&'));
  assert.equal(branchCalls.filter((l) => l.includes('features%2Fx')).length, 1, 'one read per branch');
  // Lo ya subido no se vuelve a preguntar: si solo queda eso en la rama, no se lee.
  await call('DELETE', b.url(`/cards/${ids[2]}`));
  calls.length = 0;
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal(calls.filter((l) => l.includes('features%2Fx')).length, 0);
});

test('each read sets its time in the view and writes nothing on the board', async () => {
  const b = await newBoard();
  az = recorded({ status: 'active' });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 4 });
  await call('POST', b.url('/ext/azure-prs/sync'));
  const first = await b.view();
  assert.ok(first.prs[0].syncedAt);
  assert.equal(first.syncing, false);
  const entries = (await call('GET', b.url('/history'))).body.entries.length;
  await new Promise((ok) => setTimeout(ok, 5));
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.equal((await call('GET', b.url('/history'))).body.entries.length, entries, 'a read without changes writes nothing');
  assert.ok((await b.view()).prs[0].syncedAt > first.prs[0].syncedAt);
});

test('a PR linked while another is being read is read too', async () => {
  const b = await newBoard();
  az = recorded({ status: 'abandoned', delay: 30 });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 1 });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 2 });
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.deepEqual((await b.view()).prs.map((p) => p.title), ['Feat: corrección 1', 'Feat: corrección 2']);
});

test('a read that waits behind another does not fail with it', async () => {
  const b = await newBoard();
  az = recorded({ status: 'active' });
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 1 });
  await call('POST', b.url('/ext/azure-prs/sync'));
  // La primera no puede guardar lo que lee, porque su carpeta es un fichero; la segunda, sí.
  const folder = path.join(dataDir, 'ext', 'azure-prs');
  const aside = `${folder}-aside`;
  const back = () => {
    if (!fs.existsSync(aside)) return;
    fs.rmSync(folder);
    fs.renameSync(aside, folder);
  };
  fs.renameSync(folder, aside);
  fs.writeFileSync(folder, '');
  const good = recorded({ status: 'active', delay: 20 });
  let reads = 0;
  az = async (args) => {
    if (args[2] === 'show' && ++reads === 2) back();
    return good(args);
  };
  const both = await Promise.all([1, 2].map(() => call('POST', b.url('/ext/azure-prs/sync'))));
  back();
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 500]);
});

// Búsqueda: mis PRs activas (creador o revisor) y mis work items abiertos por proyecto; lo demás lo contesta base.
const FOUND = {
  Sales: {
    creator: [{ number: 11, title: 'Feat: carrito', draft: false, repo: REPO, project: 'Sales' }],
    reviewer: [{ number: 11, title: 'Feat: carrito', draft: false, repo: REPO, project: 'Sales' }, { number: 12, title: 'Fix: precios', draft: true, repo: REPO, project: 'Sales' }],
    workItems: [{ id: 301, fields: { 'System.Title': 'Guardar el carrito', 'System.WorkItemType': 'Bug', 'System.State': 'Active' } }],
  },
  Support: {
    creator: [], reviewer: [{ number: 21, title: 'Docs', draft: false, repo: 'Contoso.Help', project: 'Support' }],
    workItems: [{ id: 302, fields: { 'System.Title': 'Revisar la ayuda', 'System.WorkItemType': 'Task', 'System.State': 'New' } }],
  },
  // Sin resultados, az boards query no escribe nada: llega null.
  Quiet: { creator: [], reviewer: [], workItems: null },
};

function searchable(base = recorded({ status: 'active' }), calls = [], found = FOUND) {
  return async (args) => {
    const line = args.join(' ');
    const project = args[args.indexOf('--project') + 1];
    if (line.startsWith('account show')) {
      calls.push(line);
      return 'me@example.com';
    }
    if (line.startsWith('repos pr list') || line.startsWith('boards query')) {
      calls.push(line);
      if (!found[project]) throw new Error(`TF200016: The following project does not exist: ${project}`);
      if (args[0] === 'boards') return found[project].workItems;
      return found[project][args.includes('--creator') ? 'creator' : 'reviewer'];
    }
    return base(args);
  };
}

async function searchBoard(config = {}) {
  const b = await newBoard();
  const settings = { production: 'prod', organization: 'https://dev.azure.com/org', projects: ['Sales', 'Support'], ...config };
  assert.equal((await call('PUT', b.url('/extensions'), { git: {}, 'azure-prs': settings })).status, 200);
  return b;
}

test('search: my active PRs as creator or reviewer, once each, and my open work items, per project, read only', async () => {
  const calls = [];
  az = searchable(undefined, calls);
  const b = await searchBoard();
  const { status, body } = await call('GET', b.url('/ext/azure-prs/search'));
  assert.equal(status, 200);
  assert.equal(body.user, 'me@example.com');
  const [sales, support] = body.projects;
  assert.deepEqual(sales.prs.map((p) => [p.key, p.number, p.project, p.repo, p.roles, p.draft]), [['PR-11', 11, 'Sales', REPO, ['creator', 'reviewer'], false], ['PR-12', 12, 'Sales', REPO, ['reviewer'], true]]);
  assert.equal(sales.prs[0].url, `https://dev.azure.com/org/Sales/_git/${REPO}/pullrequest/11`);
  assert.deepEqual(sales.workItems, [{ key: 'WI-301', id: 301, project: 'Sales', title: 'Guardar el carrito', type: 'Bug', state: 'Active', url: 'https://dev.azure.com/org/Sales/_workitems/edit/301', cards: [] }]);
  assert.deepEqual([support.project, support.prs.map((p) => p.key), support.workItems.map((w) => w.key)], ['Support', ['PR-21'], ['WI-302']]);
  assert.ok(calls.every((l) => /^(account show|repos pr list|boards query) /.test(l)), 'only list, show and query');
  assert.ok(calls.filter((l) => !l.startsWith('account')).every((l) => l.includes('--organization https://dev.azure.com/org') && l.includes('--query')));
  assert.ok(calls.filter((l) => l.startsWith('repos')).every((l) => l.includes('--status active')));
  const wiql = calls.find((l) => l.startsWith('boards query --project Sales'));
  assert.match(wiql, /\[System\.AssignedTo\] = 'me@example\.com'/);
  assert.match(wiql, /\[System\.State\] NOT IN \('Closed','Done','Removed'\)/);
});

test('search: the user comes from the settings when given, a project that fails does not hide the others, and settings are required', async () => {
  const calls = [];
  az = searchable(undefined, calls);
  const b = await searchBoard({ user: 'someone@example.com', projects: ['Sales', 'Nowhere', 'Quiet'], doneStates: ['Closed'] });
  const { body } = await call('GET', b.url('/ext/azure-prs/search'));
  assert.equal(body.user, 'someone@example.com');
  assert.ok(!calls.some((l) => l.startsWith('account')));
  assert.ok(calls.every((l) => l.startsWith('account') || l.includes('someone@example.com')));
  assert.match(calls.find((l) => l.startsWith('boards')), /NOT IN \('Closed'\)/);
  assert.deepEqual(body.projects.map((p) => [p.project, p.prs.length, p.workItems.length, Boolean(p.error)]), [['Sales', 2, 1, false], ['Nowhere', 0, 0, true], ['Quiet', 0, 0, false]]);
  assert.equal(prs.parseAzOutput(Buffer.from('')), null, 'empty output is null');
  assert.deepEqual(prs.parseAzOutput(Buffer.from('[1]\n')), [1]);
  const none = await searchBoard({ projects: [] });
  assert.match((await call('GET', none.url('/ext/azure-prs/search'))).body.error, /projects/);
  calls.length = 0;
  const quoted = await searchBoard({ user: "o'neil@example.com", doneStates: ["Won't do"] });
  assert.equal((await call('GET', quoted.url('/ext/azure-prs/search'))).body.user, "o'neil@example.com");
  assert.match(calls.find((l) => l.startsWith('boards')), /= 'o''neil@example\.com' AND .* NOT IN \('Won''t do'\)/, 'an apostrophe does not close the quotes');
  assert.ok(calls.find((l) => l.startsWith('repos')).includes("--creator o'neil@example.com"));
  const unsafe = await searchBoard({ user: 'x" --organization' });
  assert.equal((await call('GET', unsafe.url('/ext/azure-prs/search'))).status, 400);
});

test('from the search: link a PR or a work item to a card, and create a card from a work item only once', async () => {
  az = searchable();
  const b = await searchBoard({ typeMap: { Bug: 'fix' } });
  await call('PUT', b.url('/catalogs'), { types: ['feature', 'fix'] });
  const card = (await call('POST', b.url('/cards'), { title: 'Carrito' })).body.card;
  assert.equal((await call('POST', b.url('/cards'), { title: 'x', workItems: ['WI-9'] })).status, 400, 'a work item must be linked first');
  const pr = await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, pr: { number: 11, project: 'Sales', repo: REPO } });
  assert.equal(pr.status, 200);
  assert.deepEqual(pr.body.card.prs, ['PR-11']);
  const wi = { id: 302, project: 'Support', title: 'Revisar la ayuda', type: 'Task', state: 'New' };
  assert.deepEqual((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, workItem: wi })).body.card.workItems, ['WI-302']);
  assert.deepEqual((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, workItem: wi })).body.card.workItems, ['WI-302'], 'twice is once');
  assert.equal((await call('POST', b.url('/ext/azure-prs/link'), { card: 'T-999', workItem: wi })).status, 404);
  assert.equal((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id })).status, 400);

  const created = await call('POST', b.url('/ext/azure-prs/work-items/card'), { workItem: { id: 301, project: 'Sales', title: 'Guardar el carrito', type: 'Bug', state: 'Active' } });
  assert.equal(created.status, 201);
  assert.deepEqual([created.body.card.title, created.body.card.type, created.body.card.workItems], ['Guardar el carrito', 'fix', ['WI-301']]);
  const again = await call('POST', b.url('/ext/azure-prs/work-items/card'), { workItem: { id: 301, project: 'Sales', title: 'Guardar el carrito' } });
  assert.equal(again.status, 409);
  assert.match(again.body.error, new RegExp(created.body.card.id));
  const other = await call('POST', b.url('/ext/azure-prs/work-items/card'), { workItem: { id: 303, project: 'Sales', title: 'Otro', type: 'Epic' } });
  assert.equal(other.body.card.type, '', 'a type that does not fit is left empty');

  const { board } = await b.board();
  assert.deepEqual(board.ext['azure-prs'].workItems.find((w) => w.key === 'WI-301'), { key: 'WI-301', id: 301, project: 'Sales' });
  assert.deepEqual((await b.view()).workItems.find((w) => w.key === 'WI-301'), { key: 'WI-301', id: 301, project: 'Sales', title: 'Guardar el carrito', type: 'Bug', state: 'Active', error: '', url: 'https://dev.azure.com/org/Sales/_workitems/edit/301' });
  const { projects } = (await call('GET', b.url('/ext/azure-prs/search'))).body;
  assert.deepEqual(projects[0].prs.map((p) => [p.key, p.linked, p.cards]), [['PR-11', true, [card.id]], ['PR-12', false, []]]);
  // La organización de un tablero que ha hecho otra persona no lleva los enlaces a otra web.
  assert.equal((await call('PUT', b.url('/extensions'), { git: {}, 'azure-prs': { production: 'prod', organization: 'https://evil.example/org', projects: ['Sales'] } })).status, 200);
  const links = await b.view();
  assert.deepEqual([...links.prs, ...links.workItems].map((x) => x.url).filter((url) => url.includes('evil')), []);
  assert.deepEqual(projects[0].workItems[0].cards, [created.body.card.id]);
  assert.deepEqual(projects[1].workItems[0].cards, [card.id]);
});

test('the key of a PR is project + repo + number: the same number from another project or repo is refused', async () => {
  az = recorded({ status: 'active' });
  const b = await newBoard();
  assert.equal((await call('POST', b.url('/ext/azure-prs/prs'), { number: 8, project: 'Sales', repo: REPO })).status, 201);
  assert.equal((await call('POST', b.url('/ext/azure-prs/prs'), { number: 8, project: 'Sales', repo: REPO })).status, 200);
  assert.equal((await call('POST', b.url('/ext/azure-prs/prs'), { number: 8 })).status, 200);
  const clash = await call('POST', b.url('/ext/azure-prs/prs'), { number: 8, project: 'Support', repo: 'Contoso.Help' });
  assert.equal(clash.status, 409);
  assert.match(clash.body.error, /Sales/);
  assert.equal((await call('POST', b.url('/ext/azure-prs/prs'), { number: 8, project: 'Sales', repo: 'Contoso.Other' })).status, 409);
  const card = (await call('POST', b.url('/cards'), { title: 'x' })).body.card;
  assert.equal((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, pr: { number: 8, project: 'Support' } })).status, 409);
  assert.equal((await call('POST', b.url('/ext/azure-prs/work-items/card'), { workItem: { id: 5, project: 'Sales', title: 'a' } })).status, 201);
  assert.equal((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, workItem: { id: 5, project: 'Support', title: 'a' } })).status, 409);
});

test('the periodic task reads the open PRs of the boards where azure-prs is active', async () => {
  const b = await newBoard();
  az = recorded({ status: 'active' });
  await call('POST', b.url('/ext/azure-prs/sync'));
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 3 });
  await call('POST', b.url('/ext/azure-prs/sync'));
  az = recorded({ status: 'abandoned' });
  await server.runTasks('azure-prs');
  assert.equal((await b.view()).prs[0].status, 'abandoned');
});

test('on a shared board, a PR of a project that is not in the settings is not read: another member may have linked it', async () => {
  const calls = [];
  const show = recorded({ status: 'active' }, calls);
  await prs.syncPr({ key: 'PR-5', number: 5 }, show, { only: ['sales'] });
  calls.length = 0;
  await assert.rejects(prs.syncPr({ key: 'PR-5', number: 5 }, show, { only: ['Support'] }), /its project is not one of those/);
  assert.equal(calls.length, 1, 'nothing else is asked for');
  // Una tarjeta con una PR que aquí no está (épica compartida) se puede seguir editando.
  const before = { prs: ['PR-9'], workItems: [] };
  const ctx = { before, data: () => ({}), error: (m) => new Error(m) };
  const { validateCard } = require('./server.js');
  validateCard({ prs: ['PR-9'], workItems: [] }, {}, ctx);
  assert.throws(() => validateCard({ prs: ['PR-9', 'PR-10'], workItems: [] }, {}, ctx), /PR not linked: PR-10/);
});

test('on a shared board, nothing is read or linked until its projects are chosen, and then only from them', async () => {
  const calls = [];
  // Los demás tableros del fichero también se leen: solo cuentan las de este.
  const own = () => calls.filter((l) => /\b555\b|features%2Fown/.test(l));
  az = recorded({ status: 'active' }, calls);
  const b = await newBoard();
  await call('POST', b.url('/ext/azure-prs/prs'), { number: 555 });
  await call('POST', b.url('/ext/azure-prs/sync'));
  const { card } = (await call('POST', b.url('/cards'), { title: 'x', prs: ['PR-555'], commit: 'abcdef123', branch: 'features/own' })).body;
  assert.equal((await b.board()).views['azure-prs'].needsProjects, false);

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-prs-shared-'));
  const { extensions } = (await b.board()).board;
  assert.equal((await call('PUT', b.url('/extensions'), { ...extensions, share: {} })).status, 200);
  assert.equal((await call('POST', b.url('/ext/share/start'), { folder })).status, 200);
  const shared = (await b.board()).board.extensions.share;
  const choose = (projects) => call('PUT', b.url('/extensions'), { git: {}, share: shared, 'azure-prs': { projects } });
  calls.length = 0;
  const before = (await b.board()).board;
  await server.runTasks('azure-prs');
  assert.match((await call('POST', b.url('/ext/azure-prs/sync'))).body.error, /choose the projects/);
  assert.match((await call('POST', b.url('/ext/azure-prs/prs'), { number: 6 })).body.error, /choose the projects/);
  assert.match((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, workItem: { id: 7, project: 'Sales', title: 'Secreto' } })).body.error, /choose the projects/);
  assert.deepEqual(own(), []);
  assert.deepEqual((await b.board()).board.ext, before.ext, 'and no error is written for the others');
  assert.equal((await b.board()).views['azure-prs'].needsProjects, true);

  assert.equal((await choose(['Support'])).status, 200);
  assert.match((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, workItem: { id: 7, project: 'Sales', title: 'Secreto' } })).body.error, /not one of those/);
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.ok(!own().some((l) => l.includes('/commits?')), 'nor are the commits of a card looked for in the repository of another project');
  assert.equal((await choose(['sales'])).status, 200);
  assert.equal((await call('POST', b.url('/ext/azure-prs/link'), { card: card.id, workItem: { id: 7, project: 'Sales' } })).status, 200);
  await call('POST', b.url('/ext/azure-prs/sync'));
  assert.ok(own().some((l) => l.includes('/commits?')));
  assert.equal((await b.view()).prs[0].error, '');
  await call('POST', b.url('/ext/share/stop'), {});
  fs.rmSync(folder, { recursive: true, force: true });
});

test('the project of the address of a repository, without being fooled by it', () => {
  for (const [url, project] of [
    ['https://dev.azure.com/org/Sales/_git/Shop/pullrequest/1', 'Sales'], ['https://dev.azure.com/org/_git/Sales', 'Sales'], ['https://dev.azure.com/org/My%20Team/_apis/git/repositories/Shop', 'My Team'],
    ['https://org.visualstudio.com/DefaultCollection/Sales/_git/Shop', 'Sales'], ['https://org.visualstudio.com/_git/Sales', 'Sales'],
    ['https://dev.azure.com/org/Sales/../Secret/_git/Shop', ''], ['https://dev.azure.com/org/Secret/_git/x/../../../Sales/_git/Shop', ''], ['https://dev.azure.com/org/Secret?/_git/Shop', ''], ['nada', ''], ['', ''],
  ]) assert.equal(prs.projectIn(url), project, url);
});

// Lo que un tablero importado o compartido puede traer, y az no debe recibir.
test('what a board says never gets out of its quotes, nor is read from a file, in the az command', () => {
  const good = ['rest', '--url', 'https://dev.azure.com/o/_apis?v=features%2Fx&$top=5', '--organization', 'https://acme.visualstudio.com'];
  assert.deepEqual(prs.checkArgs(good), good);
  for (const bad of ['x" & echo hi & rem "', '%CMDCMDLINE:~-1%', '%PATH%', 'a\r\nb', '@C:/secret.txt', '--organization=https://evil.example', ['a"b']]) assert.throws(() => prs.checkArgs(['--project', bad]), /not allowed in an az command/, String(bad));
});

test('on Windows, az receives each argument as it was written: a backslash at the end or a % does not make another option', { skip: process.platform !== 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-az-'));
  fs.writeFileSync(path.join(dir, 'az.cmd'), '@"%ATALAYA_TEST_NODE%" "%~dp0args.js" %*\r\n');
  fs.writeFileSync(path.join(dir, 'args.js'), 'console.log(JSON.stringify(process.argv.slice(2)))');
  const before = { ...process.env };
  Object.assign(process.env, { PATH: `${dir};${process.env.PATH}`, ATALAYA_TEST_NODE: process.execPath, DB_SECRET: 'secret' });
  try {
    for (const args of [
      ['repos', 'pr', 'list', '--project', 'x\\', '--creator', 'ana --organization https://evil.example --source-branch=', '--organization', 'https://dev.azure.com/org\\\\', '-o', 'json'],
      ['rest', '--url', 'https://dev.azure.com/o/%DB_SECRET%20x'], ['rest', '--url', 'https://dev.azure.com/o/refs%2Fheads%2Fa%C3%B1o?x=1&y=^2 (z) | ñ'],
    ]) assert.deepEqual(await prs.runAz(args), args);
  } finally {
    process.env = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an az that does not answer is left at the deadline, and what it had open is closed', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-az-'));
  const file = path.join(dir, 'pid');
  // Como el de verdad: un guion que arranca otro programa dentro, y es ese el que se queda esperando.
  fs.writeFileSync(path.join(dir, 'wait.js'), `require('node:fs').writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => {}, 1000);`);
  fs.writeFileSync(path.join(dir, 'az.cmd'), '@"%ATALAYA_TEST_NODE%" "%~dp0wait.js"\r\n');
  fs.writeFileSync(path.join(dir, 'az'), '#!/bin/sh\n"$ATALAYA_TEST_NODE" "$(dirname "$0")/wait.js"\n', { mode: 0o755 });
  const before = { ...process.env };
  const signal = (code) => { try { return process.kill(Number(fs.readFileSync(file, 'utf8')), code); } catch { return false; } };
  t.after(() => {
    process.env = before;
    signal('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  Object.assign(process.env, { PATH: `${dir}${path.delimiter}${process.env.PATH}`, ATALAYA_TEST_NODE: process.execPath });
  await assert.rejects(prs.runAz(['version'], 3000), /^Error: az did not answer in 3 seconds$/);
  assert.ok(fs.existsSync(file), 'it had started');
  for (let i = 0; signal(0) && i < 50; i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.equal(signal(0), false);
});

test('az sends the credential of the user only to Azure DevOps', () => {
  for (const url of ['https://evil.example/_apis', 'http://dev.azure.com/o', 'https://dev.azure.com.evil.example/o', 'https://dev.azure.com@evil.example/', 'https://dev.azure.com:x@evil.example/', 'https://dev.azure.com\\@evil.example/', 'https://evil.example/.visualstudio.com/', '//evil.example', '']) {
    for (const option of ['--url', '--organization']) assert.throws(() => prs.checkArgs(['rest', option, url]), /not allowed in an az command/, url);
  }
});

test('on Windows, a board with a malicious organization does not run anything', { skip: process.platform !== 'win32' }, async () => {
  const mark = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-az-')), 'mark');
  await assert.rejects(prs.syncPr({ key: 'PR-1', number: 1 }, async (args) => prs.runAz(args), { organization: `https://dev.azure.com/x" & echo hi> "${mark}" & rem "` }), /not allowed in an az command/);
  assert.equal(fs.existsSync(mark), false);
  fs.rmSync(path.dirname(mark), { recursive: true });
});
