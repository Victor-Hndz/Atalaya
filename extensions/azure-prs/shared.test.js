'use strict';
// node --test extensions/azure-prs/
// Dos personas con el mismo tablero: lo que lee la sesión de cada una en Azure o en GitHub no llega a la otra ni a la carpeta.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { boxOf } = require('../share/seal.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-prs-two-'));
const folder = path.join(root, 'shared');
const settings = { organization: 'https://dev.azure.com/org', projects: ['Sales'] };
// Todo lo que solo se sabe leyendo Azure o GitHub lleva esta palabra.
const READ = /SECRET|5ec2e7aaaa/i;
const WEB = 'https://dev.azure.com/org/Sales/_git/Shop';
let policy = 'rejected';
let status = 'active';
async function az(args) {
  const line = args.join(' ');
  if (status === 'down') throw new Error('no network');
  if (args[2] === 'show') {
    return {
      pullRequestId: 7, title: 'SECRET title', status, mergeStatus: 'succeeded', isDraft: false, sourceRefName: 'refs/heads/SECRET-branch', targetRefName: 'refs/heads/SECRET-main',
      creationDate: '2026-12-02T10:02:25Z', closedDate: null, lastMergeCommit: null, reviewers: [], repository: { id: 'rid', name: 'Shop', project: { name: 'Sales' }, url: 'https://dev.azure.com/org/pid/_apis/git/repositories/rid', webUrl: WEB },
    };
  }
  if (args[2] === 'policy') return [{ status: policy, configuration: { isBlocking: true, type: { displayName: 'SECRET check' } } }];
  if (line.startsWith('boards query')) return [{ id: 9, fields: { 'System.Title': 'SECRET item', 'System.WorkItemType': 'SECRET type', 'System.State': 'SECRET state' } }];
  if (/\/changes/.test(line)) return { changeEntries: [{ item: { path: '/Shop.SECRETpiece/x.cs' } }] };
  if (line.includes('/refs?')) return { n: 1 };
  if (line.includes('/iterations')) return { value: [{}] };
  return { c: ['5ec2e7aaaa'] };
}
const noAccess = async () => { throw new Error('TF401019: no access'); };
const gh = async (args) => {
  if (args[0] === 'run') return [];
  if (args[0] === 'repo') return { nameWithOwner: 'acme/web', url: 'https://github.com/acme/web', defaultBranchRef: { name: 'SECRET-main' }, latestRelease: null };
  return [{ number: 5, title: 'SECRET pull', state: 'OPEN', isDraft: false, isCrossRepository: false, url: 'https://github.com/acme/web/pull/5', headRefName: 'SECRET-head', baseRefName: 'SECRET-main', mergeable: 'MERGEABLE', reviewDecision: '',
    statusCheckRollup: [{ name: 'SECRET job', conclusion: 'FAILURE', status: 'COMPLETED', detailsUrl: 'https://example.com/SECRET' }], createdAt: '2099-01-01T00:00:00Z', mergedAt: null, updatedAt: '2099-01-01T00:00:00Z', author: { login: 'SECRET-user' } }];
};

const people = {};
async function start(id, lang, services) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name: id, color: '#cc3333' } }));
  fs.writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({ lang }));
  const server = createServer(dir, { timers: false, services: { hostname: `pc-${id}`, gh, ...services } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  people[id] = { dir, server, base: `http://127.0.0.1:${server.address().port}` };
}
async function api(who, method, url, body) {
  const res = await fetch(`${people[who].base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  assert.ok(res.ok, `${method} ${url}: ${data.error}`);
  return data;
}
const newBoard = async (who, title, extensions) => {
  const { board } = await api(who, 'POST', '/api/boards', { title });
  await api(who, 'POST', `/api/boards/${board.id}/columns`, { name: 'R', role: 'in-review', index: 2 });
  await api(who, 'POST', `/api/boards/${board.id}/columns`, { name: 'M', role: 'merged', index: 3 });
  await api(who, 'PUT', `/api/boards/${board.id}/extensions`, extensions);
  return `/api/boards/${board.id}`;
};
const sync = async (...who) => { for (const w of who) await people[w].server.runTasks('share'); };
const card = async (who, url, id) => (await api(who, 'GET', url)).board.cards.find((c) => c.id === id);
const boxFor = (id) => boxOf(id, fs.readFileSync(path.join(people.ana.dir, 'ext', 'share', id, 'key'), 'utf8'));
// Lo que hay en la carpeta, descifrado: los diarios de todos y la presencia.
const inFolder = (id) => fs.readdirSync(path.join(folder, id)).filter((f) => f.endsWith('.jsonl')).sort()
  .map((f) => fs.readFileSync(path.join(folder, id, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.stringify(boxFor(id).open('journal', JSON.parse(l)))));

async function sharedBoard(extensions) {
  const ana = await newBoard('ana', 'Equipo', { git: {}, share: {}, ...extensions });
  await api('ana', 'POST', `${ana}/cards`, { title: 'Una' });
  const { share } = await api('ana', 'POST', `${ana}/ext/share/start`, { folder });
  const luis = await newBoard('luis', 'x', { share: {} });
  await api('luis', 'POST', `${luis}/ext/share/join`, { folder, invite: (await api('ana', 'GET', `${ana}/ext/share/invite`)).code });
  for (const [name, own] of Object.entries(extensions)) await api('luis', 'POST', `${luis}/ext/share/accept`, { name, settings: own, onlyMe: false });
  return { ana, luis, id: share.id };
}

before(async () => {
  fs.mkdirSync(folder);
  await start('ana', 'es', { az });
  await start('luis', 'en', { az: noAccess });
});
after(() => {
  for (const p of Object.values(people)) p.server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('what one person reads from Azure stays on their computer: the others get the link, the move and the block', async () => {
  const { ana, luis, id } = await sharedBoard({ 'azure-prs': settings });
  await api('ana', 'POST', `${ana}/ext/azure-prs/link`, { card: 'T-1', pr: { number: 7, project: 'Sales', repo: 'Shop' } });
  await api('ana', 'POST', `${ana}/ext/azure-prs/link`, { card: 'T-1', workItem: { id: 9, project: 'Sales', title: 'SECRET item', type: 'SECRET type', state: 'SECRET state' } });
  await api('ana', 'PATCH', `${ana}/cards/T-1`, { commit: '5ec2e7a', project: 'Shop' });
  await api('ana', 'POST', `${ana}/ext/azure-prs/sync`);
  await sync('ana', 'luis');
  const read = await api('ana', 'GET', ana);
  assert.deepEqual([read.views['azure-prs'].prs[0].title, read.views['azure-prs'].workItems[0].title], ['SECRET title', 'SECRET item']);
  assert.deepEqual(read.board.ext['azure-prs'], { prs: [{ key: 'PR-7', number: 7, project: 'Sales', repo: 'Shop' }], workItems: [{ key: 'WI-9', id: 9, project: 'Sales' }], applied: ['PR-7 T-1 in-review'] });

  // Luis no tiene acceso: ve el enlace y por qué no hay más, y su lectura fallida no cambia nada a nadie.
  const lines = inFolder(id).flat().length;
  await api('luis', 'POST', `${luis}/ext/azure-prs/sync`);
  await sync('luis', 'ana');
  const { board, views } = await api('luis', 'GET', luis);
  const [pr] = views['azure-prs'].prs;
  assert.deepEqual([pr.key, pr.title, pr.url, pr.error], ['PR-7', '', `${WEB}/pullrequest/7`, 'TF401019: no access']);
  assert.match(views['azure-prs'].workItems[0].error, /no access/);
  const [one] = board.cards;
  assert.deepEqual([one.prs, one.workItems, one.blocked, board.columns.find((c) => c.id === one.column).role], [['PR-7'], ['WI-9'], '[PR-7] a policy fails', 'in-review']);
  assert.equal(inFolder(id).flat().length, lines);

  assert.doesNotMatch(JSON.stringify(inFolder(id)), READ);
  assert.doesNotMatch(JSON.stringify([board, views]), READ);
  for (const route of ['history', 'export?format=json', 'export?format=md']) {
    const res = await fetch(`${people.ana.base}${ana}/${route}`);
    assert.equal(res.status, 200, route);
    assert.doesNotMatch(await res.text(), READ, route);
  }
  assert.equal((await api('ana', 'GET', ana)).views.share.leaked, false);
});

test('an earlier version that sends back what it read is not listened to nor answered, and sharing again leaves it behind', async () => {
  const { ana, id } = await sharedBoard({ 'azure-prs': settings });
  await api('ana', 'POST', `${ana}/ext/azure-prs/link`, { card: 'T-1', pr: { number: 7, project: 'Sales', repo: 'Shop' } });
  await api('ana', 'POST', `${ana}/ext/azure-prs/sync`);
  await sync('ana');
  const lines = inFolder(id).flat();
  const old = { key: 'PR-7', number: 7, project: 'Sales', repo: 'Shop', title: 'SECRET title', source: 'SECRET', commits: ['5ec2e7aaaa'] };
  const { hlc: birth } = lines.map((l) => JSON.parse(l)).find((e) => e.snapshot);
  const write = (ops, n) => fs.appendFileSync(path.join(folder, id, 'journal-old.jsonl'), `${JSON.stringify(boxFor(id).seal('journal', { v: 1, hlc: `${new Date(Date.now() + n).toISOString()}/0000/old`, by: 'eva', ops }))}\n`);
  write([
    { op: 'add', kind: 'ext:azure-prs', id: null, field: 'prs', value: old }, { op: 'set', kind: 'ext:azure-prs', id: null, field: 'commits', value: { '5ec2e7a': true } },
    { op: 'set', kind: 'card', id: 'T-1', field: 'blocked', value: '[PR-7] policy "SECRET check" fails', born: `${birth} T-1` },
  ], 5);
  await sync('ana');
  await api('ana', 'POST', `${ana}/ext/azure-prs/sync`);
  await sync('ana');
  const { board, views } = await api('ana', 'GET', ana);
  assert.deepEqual(board.ext['azure-prs'], { prs: [{ key: 'PR-7', number: 7, project: 'Sales', repo: 'Shop' }], applied: ['PR-7 T-1 in-review'] });
  assert.equal(board.cards[0].blocked, '[PR-7] policy "SECRET check" fails', 'its reason stays: changing it would start a fight between the two');
  assert.equal(inFolder(id).flat().length, lines.length + 1, 'nothing is written in return');
  assert.equal(views.share.leaked, true);
  assert.doesNotMatch(await (await fetch(`${people.ana.base}${ana}/history`)).text(), /SECRET title/);

  policy = 'approved';
  await api('ana', 'POST', `${ana}/ext/azure-prs/sync`);
  policy = 'rejected';
  assert.equal((await card('ana', ana, 'T-1')).blocked, '');
  const { share } = await api('ana', 'POST', `${ana}/ext/share/encrypt`, {});
  assert.notEqual(share.id, id);
  assert.doesNotMatch(JSON.stringify(inFolder(share.id)), READ);
  assert.equal((await api('ana', 'GET', ana)).views.share.leaked, false);
  const again = await fetch(`${people.ana.base}${ana}/ext/share/encrypt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(again.status, 409);
});

test('two computers in different languages do not rewrite the block of a pull request of GitHub to each other', async () => {
  const { ana, luis, id } = await sharedBoard({ github: { repo: 'acme/web' } });
  await api('ana', 'PATCH', `${ana}/cards/T-1`, { pulls: ['#5'] });
  await api('ana', 'POST', `${ana}/ext/github/sync`, {});
  await sync('ana', 'luis');
  const lines = inFolder(id).flat().length;
  for (let i = 0; i < 2; i++) {
    await api('luis', 'POST', `${luis}/ext/github/sync`, {});
    await sync('luis', 'ana');
    await api('ana', 'POST', `${ana}/ext/github/sync`, {});
    await sync('ana', 'luis');
  }
  assert.deepEqual([(await card('ana', ana, 'T-1')).blocked, (await card('luis', luis, 'T-1')).blocked], ['[#5] CI fails', '[#5] CI fails']);
  assert.equal(inFolder(id).flat().length, lines);
  assert.doesNotMatch(JSON.stringify(inFolder(id)), READ);
  // El motivo que escribe una versión anterior, con sus nombres, tampoco se le discute.
  await api('luis', 'PATCH', `${luis}/cards/T-1`, { blocked: '[#5] CI fails: lint' });
  await sync('luis', 'ana');
  await api('ana', 'POST', `${ana}/ext/github/sync`, {});
  assert.equal((await card('ana', ana, 'T-1')).blocked, '[#5] CI fails: lint');
});

test('a board of an earlier version is left with the links when it is opened, and is read again', async () => {
  const url = await newBoard('ana', 'De antes', { git: {}, 'azure-prs': settings });
  const board = structuredClone((await api('ana', 'GET', url)).board);
  board.id = crypto.randomUUID();
  board.ext['azure-prs'] = {
    prs: [{ key: 'PR-7', number: 7, project: 'Sales', repo: 'Shop', title: 'SECRET title', status: 'active', commits: ['5ec2e7aaaa'] }, { key: 'x', number: 'SECRET' }, null],
    workItems: [{ key: 'WI-9', id: 9, project: 'Sales', title: 'SECRET item' }], commits: { '5ec2e7a': true },
    applied: ['PR-7 T-1 merged', 'PR-7 T-1 SECRET', ['PR-7 T-1 done'], null],
  };
  // En la carpeta de datos de otra persona, como si se abriera por primera vez con esta versión.
  fs.mkdirSync(path.join(root, 'eva', 'boards'), { recursive: true });
  const file = path.join(root, 'eva', 'boards', `${board.id}.json`);
  fs.writeFileSync(file, JSON.stringify(board));
  await start('eva', 'es', { az });
  const kept = { prs: [{ key: 'PR-7', number: 7, project: 'Sales', repo: 'Shop' }], workItems: [{ key: 'WI-9', id: 9, project: 'Sales' }], applied: ['PR-7 T-1 merged'] };
  const mine = `/api/boards/${board.id}`;
  assert.deepEqual((await api('eva', 'GET', mine)).board.ext['azure-prs'], kept);
  await api('eva', 'POST', `${mine}/cards`, { title: 'Nueva', prs: ['PR-7'] });
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), READ);
  await api('eva', 'POST', `${mine}/ext/azure-prs/sync`);
  assert.equal((await api('eva', 'GET', mine)).views['azure-prs'].prs[0].title, 'SECRET title');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), READ);
  assert.match(fs.readFileSync(path.join(root, 'eva', 'ext', 'azure-prs', `${board.id}.json`), 'utf8'), READ);
});

test('with "Only for me" the computer reads and shows, but writes nothing on the shared board; each person chooses on their own', async () => {
  const pulls = [{ number: 3, title: 'T-1: x', state: 'OPEN', isDraft: false, isCrossRepository: false, url: 'https://github.com/acme/solo/pull/3', headRefName: 'x', baseRefName: 'main', mergeable: 'CONFLICTING', reviewDecision: '', statusCheckRollup: [], createdAt: '2099-01-01T00:00:00Z', mergedAt: null, updatedAt: '', author: { login: 'a' } }];
  const gh = async (args) => (args[0] === 'pr' ? pulls : args[0] === 'run' ? [] : { defaultBranchRef: { name: 'main' }, latestRelease: null, url: 'https://github.com/acme/solo' });
  for (const id of ['ana', 'luis']) {
    await new Promise((ok) => people[id].server.close(ok));
    await start(id, 'es', { az, gh });
  }
  const extensions = { git: {}, 'azure-prs': settings, github: { repo: 'acme/solo' } };
  const ana = await newBoard('ana', 'Solo yo', { share: {}, ...extensions });
  await api('ana', 'POST', `${ana}/cards`, { title: 'Una' });
  const { share: { id } } = await api('ana', 'POST', `${ana}/ext/share/start`, { folder });
  await api('ana', 'PUT', `${ana}/extensions`, { ...(await api('ana', 'GET', ana)).board.extensions, 'azure-prs': { ...settings, onlyMe: true }, github: { repo: 'acme/solo', onlyMe: true } });
  await api('ana', 'POST', `${ana}/ext/azure-prs/link`, { card: 'T-1', pr: { number: 7 } });
  const luis = await newBoard('luis', 'x', { share: {} });
  await api('luis', 'POST', `${luis}/ext/share/join`, { folder, invite: (await api('ana', 'GET', `${ana}/ext/share/invite`)).code });
  // Lo de Ana no viaja y, al aceptar sin decir nada, tampoco se escribe.
  const { pending } = (await api('luis', 'GET', luis)).views.share;
  assert.deepEqual(pending.find((x) => x.name === 'github').settings, { repo: 'acme/solo' });
  for (const { name, settings: own } of pending) await api('luis', 'POST', `${luis}/ext/share/accept`, { name, settings: own });
  assert.equal((await api('luis', 'GET', luis)).board.extensions.github.onlyMe, true);
  await sync('ana', 'luis');

  const lines = inFolder(id).flat().length;
  for (const [who, url] of [['ana', ana], ['luis', luis]]) {
    for (const name of ['azure-prs', 'github']) assert.deepEqual((await api(who, 'POST', `${url}/ext/${name}/sync`)).changes, []);
    const { board, views } = await api(who, 'GET', url);
    const [one] = board.cards;
    assert.deepEqual([one.pulls, one.blocked, board.columns.find((c) => c.id === one.column).role], [[], '', 'todo'], who);
    assert.deepEqual([views.github.links, views.github.prs[0].conflicts, views['azure-prs'].prs[0].title], [{ 'T-1': ['#3'] }, true, 'SECRET title'], who);
  }
  assert.equal(inFolder(id).flat().length, lines);

  // Luis pasa a compartirlo, y llega a Ana aunque ella siga con lo suyo.
  const { extensions: own } = (await api('luis', 'GET', luis)).board;
  await api('luis', 'PUT', `${luis}/extensions`, { ...own, github: { repo: 'acme/solo' } });
  await api('luis', 'POST', `${luis}/ext/github/sync`);
  await sync('luis', 'ana');
  const { board, views } = await api('ana', 'GET', ana);
  assert.deepEqual([board.cards[0].pulls, board.cards[0].blocked, board.extensions.github.onlyMe, views.share.pending], [['#3'], '[#3] merge conflicts', true, []]);
  assert.doesNotMatch(JSON.stringify(inFolder(id)), /onlyMe/);
});

test('two computers that read the same pull request move its card once for each change, without clashing', async () => {
  await new Promise((ok) => people.luis.server.close(ok));
  await start('luis', 'en', { az });
  const { ana, luis, id } = await sharedBoard({ 'azure-prs': settings });
  const urls = { ana, luis };
  const read = async (who) => (await api(who, 'POST', `${urls[who]}/ext/azure-prs/sync`)).changes;
  const where = async () => {
    const boards = await Promise.all(['ana', 'luis'].map(async (who) => (await api(who, 'GET', urls[who])).board));
    assert.deepEqual(boards.map((b) => b.cards[0].conflicts), [{}, {}]);
    return boards.map((b) => b.columns.find((c) => c.id === b.cards[0].column).role);
  };
  const { columns } = (await api('ana', 'GET', ana)).board;
  const put = async (who, role) => { await api(who, 'PATCH', `${urls[who]}/cards/T-1`, { column: columns.find((c) => c.role === role).id }); await sync(who, 'ana', 'luis'); };
  status = 'down';
  await api('ana', 'POST', `${ana}/ext/azure-prs/link`, { card: 'T-1', pr: { number: 7, project: 'Sales', repo: 'Shop' } });
  await read('ana');
  await sync('ana', 'luis');
  // Leen los dos sin haberse visto, y cada uno la mueve y la bloquea.
  status = 'active';
  for (const who of ['ana', 'luis']) assert.equal((await read(who)).length, 2, who);
  await sync('ana', 'luis', 'ana');
  assert.deepEqual(await where(), ['in-review', 'in-review']);
  // Devuelta a mano, ni un equipo ni el otro la vuelven a mover, y no se escribe nada en la carpeta.
  await put('ana', 'todo');
  const lines = inFolder(id).flat().length;
  for (const who of ['luis', 'ana', 'luis']) assert.deepEqual(await read(who), [], who);
  await sync('luis', 'ana');
  assert.deepEqual(await where(), ['todo', 'todo']);
  assert.equal(inFolder(id).flat().length, lines);
  // Al completarse la mueve el primero que lo lee. Si la devuelven antes de que lea el otro, ahí se queda.
  status = 'completed';
  assert.equal((await read('luis')).length, 1);
  await sync('luis', 'ana');
  assert.deepEqual(await where(), ['merged', 'merged']);
  await put('ana', 'doing');
  assert.deepEqual(await read('ana'), []);
  assert.deepEqual(await where(), ['doing', 'doing']);
  status = 'active';
  assert.doesNotMatch(JSON.stringify(inFolder(id)), READ);
  assert.equal((await api('ana', 'GET', ana)).views.share.leaked, false);
});
