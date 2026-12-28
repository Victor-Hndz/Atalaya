'use strict';
// Qué salió en cada versión, con un GitHub de mentira: una lista de commits de main, sus etiquetas y sus pull requests.
const { test, after, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { numberOf, readVersions, releasedIn } = require('./versions.js');

const DAY = '2026-12-24T10:00:00Z';
const pr = (number, commit, extra = {}) => ({ number, title: `Cambio ${number}`, url: `https://github.com/acme/web/pull/${number}`, state: commit ? 'MERGED' : 'OPEN', isDraft: false, isCrossRepository: false, mergeCommit: commit ? { oid: commit } : null, mergedAt: commit ? DAY : null, headRefName: `rama-${number}`, baseRefName: 'main', ...extra });

// commits: los de main, del más antiguo al más nuevo. tags: [nombre, commit]. Las etiquetas pares son anotadas: apuntan a otro objeto.
function github({ commits, tags, prs = [], releases = [], more = false }) {
  const calls = [];
  const oidOf = (name) => tags.find(([tag]) => `refs/tags/${tag}` === name)?.[1];
  const gh = async (args) => {
    calls.push(args);
    if (args[0] === 'pr') return prs;
    if (args[0] === 'run') return [];
    if (args[0] === 'repo') return { nameWithOwner: 'acme/web', url: 'https://github.com/acme/web', defaultBranchRef: { name: 'main' }, latestRelease: null };
    const given = Object.fromEntries(args.filter((_, i) => args[i - 1] === '-f').map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
    if (given.query.includes('refPrefix')) {
      const nodes = tags.map(([name, oid], i) => ({ name, target: i % 2 ? { oid: `etiqueta-${i}`, tagger: { date: DAY }, target: { oid, committedDate: DAY } } : { oid, committedDate: DAY } }));
      return { data: { repository: { defaultBranchRef: { target: { oid: commits.at(-1) } }, refs: { pageInfo: { hasNextPage: more }, nodes }, releases: { nodes: releases } } } };
    }
    const repository = {};
    for (const [, i, kind] of given.query.matchAll(/r(\d+):(ref|object)/g)) {
      const until = commits.slice(0, commits.indexOf(given[`t${i}`]) + 1);
      const list = kind === 'ref' ? until.slice(until.indexOf(oidOf(given[`f${i}`])) + 1) : until.toReversed();
      const start = Number(given[`a${i}`] ?? 0);
      const page = { nodes: list.slice(start, start + 100).map((oid) => ({ oid })), pageInfo: { hasNextPage: list.length > start + 100, endCursor: String(start + 100) } };
      repository[`r${i}`] = kind === 'ref' ? { compare: { aheadBy: list.length, commits: page } } : { commits: page };
    }
    return { data: { repository } };
  };
  return { gh, calls };
}
const read = (fake, old = null, recent = []) => readVersions(fake.gh, 'acme/web', old, recent);
const line = (n, from = 1) => Array.from({ length: n }, (_, i) => `c${i + from}`);

test('a version is a tag with a number, with or without v; anything else is not', () => {
  for (const [text, number] of [['v2.2.1', '2.2.1'], ['2.2.1', '2.2.1'], ['v1.2', '1.2.0'], [' v02.0.0 ', '2.0.0']]) assert.equal(numberOf(text), number, text);
  for (const text of ['v2', 'v2.3.0-rc.1', 'web@1.0.0', 'v1.2.3.4', 'urgente', '', undefined, `v1.${'9'.repeat(30)}`]) assert.equal(numberOf(text), '', String(text));
});

test('a pull request came out in the version whose tag is the first to hold its commit; the rest is unreleased', async () => {
  const found = await read(github({
    commits: line(9), tags: [['v1.10.0', 'c7'], ['v1.9.0', 'c4'], ['v1.10.0-rc.1', 'c5'], ['v1.0.0', 'c2'], ['despliegue', 'c8']],
    prs: [pr(6, ''), pr(5, 'c9'), pr(4, 'c6'), pr(3, 'c5'), pr(2, 'c3'), pr(1, 'c1'), pr(7, '', { state: 'CLOSED' }), pr(8, 'de-otra-rama')],
    releases: [{ tagName: 'v1.9.0', url: 'https://github.com/acme/web/releases/tag/v1.9.0', publishedAt: '2026-11-01T00:00:00Z', isDraft: false }, { tagName: 'v1.0.0', url: 'x', publishedAt: null, isDraft: true }],
  }));
  assert.deepEqual(found.versions.map((v) => [v.tag, v.commit, v.url.slice(-6)]), [['v1.10.0', 'c7', ''], ['v1.9.0', 'c4', 'v1.9.0'], ['v1.0.0', 'c2', '']], 'ten goes after nine, and a draft is not a release');
  assert.deepEqual(found.of, { '#1': '1.0.0', '#2': '1.9.0', '#3': '1.10.0', '#4': '1.10.0', '#5': 'next', '#6': 'next' });
  assert.deepEqual([found.latest, found.ahead, found.unknown], ['v1.10.0', 2, 1]);
});

test('a pull request merged into the branch of another comes out with it, also if that one was squashed', async () => {
  const prs = [pr(3, 'aplastado', { baseRefName: 'rama-2' }), pr(2, 'c4'), pr(5, 'otro', { baseRefName: 'rama-4' }), pr(4, ''), pr(6, 'x', { baseRefName: 'rama-7' }), pr(7, '', { isCrossRepository: true }), pr(8, 'y', { baseRefName: 'rama-9' }), pr(9, 'z', { baseRefName: 'rama-8' })];
  const { of } = await read(github({ commits: line(5), tags: [['v1.0.0', 'c4']], prs }));
  assert.deepEqual(of, { '#2': '1.0.0', '#3': '1.0.0', '#4': 'next', '#5': 'next', '#7': 'next' }, 'not from the branch of a fork, and two that point to each other do not hang it');
});

test('two tags on the same commit, the last one of main included: it came out in the first', async () => {
  const { of, versions } = await read(github({ commits: line(3), tags: [['v1.0.1', 'c3'], ['v1.0.0', 'c3'], ['1.0.0', 'c3']], prs: [pr(1, 'c2')] }));
  assert.deepEqual([of, versions.map((v) => v.tag)], [{ '#1': '1.0.0' }, ['v1.0.1', 'v1.0.0']]);
});

test('a fix taken to an older line and merged back came out in the first of the two', async () => {
  const range = { commits: ['arreglo'], ahead: 1, partial: false };
  const old = { ranges: new Map([['c2..c4', range], ['..c2', range]]) };
  assert.deepEqual((await read(github({ commits: line(4), tags: [['v2.0.0', 'c4'], ['v1.0.1', 'c2']], prs: [pr(1, 'arreglo')] }), old)).of, { '#1': '1.0.1' });
});

test('a long version is read page by page, and one too long says it is not whole', async () => {
  const found = await read(github({ commits: line(1500), tags: [['v2.0.0', 'c1400'], ['v1.0.0', 'c250']], prs: [pr(1, 'c1'), pr(2, 'c600'), pr(3, 'c1399')] }));
  assert.deepEqual(found.versions.map((v) => v.partial), [true, false]);
  assert.deepEqual(found.of, { '#1': '1.0.0', '#2': '2.0.0' });
  assert.equal(found.unknown, 1);
});

test('nothing new is one call; a new version reads only its own commits', async () => {
  const setup = { commits: line(6), tags: [['v1.1.0', 'c4'], ['v1.0.0', 'c2']], prs: [pr(1, 'c3')] };
  const fake = github(setup);
  const first = await read(fake);
  fake.calls.length = 0;
  assert.equal(await read(fake, first), first);
  assert.equal(fake.calls.length, 1);
  const next = github({ ...setup, commits: line(8), tags: [['v1.2.0', 'c7'], ...setup.tags], prs: [pr(1, 'c3'), pr(2, 'c5')] });
  assert.deepEqual((await read(next, first)).of, { '#1': '1.1.0', '#2': '1.2.0' });
  const asked = next.calls.flatMap((args) => args.filter((x) => /^t\d+=/.test(x)));
  assert.deepEqual(asked, ['t0=c8', 't1=c7'], 'what was already released does not change');
});

test('the name of a tag is only data: it never enters the query nor becomes an option of gh', async () => {
  const bad = ['v1.0.0"){x}', '--hostname=evil.example', '@secreto', 'v1.0.0'];
  const fake = github({ commits: line(3), tags: bad.map((name) => [name, 'c2']), prs: [] });
  assert.deepEqual((await read(fake)).versions.map((v) => v.tag), ['v1.0.0']);
  for (const args of fake.calls) {
    assert.ok(args[0] === 'pr' || args.every((x, i) => i < 2 || x === '-f' || args[i - 1] === '-f'), args.join(' '));
    assert.ok(!args.some((x) => x.startsWith('query=') && /v1\.0\.0|evil|secreto/.test(x)));
  }
});

test('of the oldest tag that is read, if there are more, it is not said what came out in it', async () => {
  const { versions, of, unknown } = await read(github({ commits: line(4), tags: [['v1.1.0', 'c4'], ['v1.0.0', 'c2']], prs: [pr(1, 'c1'), pr(2, 'c3')], more: true }));
  assert.deepEqual([versions.map((v) => v.tag), of, unknown], [['v1.1.0'], { '#2': '1.1.0' }, 1]);
});

test('a card came out in the last version of its pull requests, and not at all while one is unreleased', () => {
  const of = { '#1': '1.9.0', '#2': '1.10.0', '#3': 'next' };
  const cards = [['#1', '#2'], ['#1', '#3'], ['#9'], [], ['constructor'], ['#1', '#9']].map((pulls, i) => /** @type {any} */ ({ id: `T-${i + 1}`, pulls }));
  assert.deepEqual(releasedIn(cards, of), { 'T-1': '1.10.0', 'T-2': '', 'T-6': '1.9.0' });
  assert.deepEqual(releasedIn(cards, of, { 'T-4': ['#1'] })['T-4'], '1.9.0', 'also those it would link on its own');
});

// Con el servidor de verdad: lo que ve la página y lo que recibe la IA.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-versiones-'));
let fake = github({ commits: line(9), tags: [['v1.1.0', 'c6'], ['v1.0.0', 'c3']], prs: [pr(4, 'c8'), pr(3, 'c5'), pr(2, 'c2')] });
/** @type {any} */
let server;
let base = '';
const call = async (method, url, body) => {
  const res = await fetch(`${base}/api/boards${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return res.json();
};
before(async () => {
  server = createServer(dir, { timers: false, services: { gh: (args) => fake.gh(args) } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('the planned versions say what is left, and a released one, which cards did not come out in it', async () => {
  const { board } = await call('POST', '', { title: 'Web', lang: 'es' });
  const at = (role) => board.columns.find((c) => c.role === role).id;
  await call('PUT', `/${board.id}/extensions`, { github: { repo: 'acme/web' } });
  const make = async (title, column, extra) => (await call('POST', `/${board.id}/cards`, { title, column: at(column), ...extra })).card.id;
  const released = await make('salió', 'done', { tags: ['1.1.0'], pulls: ['#3'] });
  const before = await make('salió antes', 'done', { tags: ['v1.1.0'], pulls: ['#2'] });
  const late = await make('se quedó fuera', 'done', { tags: ['1.1.0'], pulls: ['#4'] });
  const undone = await make('sin hacer', 'todo', { tags: ['v1.1.0', '1.1.0'] });
  await make('hecha y sin código', 'done', { tags: ['1.1.0'] });
  await make('hecha', 'done', { tags: ['v2.0.0'], archived: true });
  const stopped = await make('parada', 'doing', { tags: ['2.0.0', 'urgente'], blocked: 'espero a Ana' });
  await call('POST', `/${board.id}/ext/github/sync`, {});

  const found = await call('GET', `/${board.id}/ext/github/versions`);
  assert.deepEqual([found.latest, found.unreleased, found.next], ['v1.1.0', 3, { pulls: ['#4'], cards: [late], partial: false }]);
  assert.deepEqual(found.versions.map((v) => [v.tag, v.pulls, v.cards, v.missed.map((c) => c.id)]), [['v1.1.0', ['#3'], [released], [late, undone]], ['v1.0.0', ['#2'], [before], []]]);
  assert.deepEqual(found.planned, [{ number: '2.0.0', total: 2, done: 1, missing: [{ id: stopped, title: 'parada', column: 'En curso', blocked: true, paused: false, archived: false }] }]);
  assert.equal(found.titles, undefined, 'the AI gets them only if it asks');
  assert.equal((await call('GET', `/${board.id}/ext/github/versions?full=true`)).titles['#3'].title, 'Cambio 3');

  const page = (await call('GET', `/${board.id}`));
  assert.deepEqual([page.views.github.version, page.views.github.unreleased, page.views.github.released], ['v1.1.0', 3, { [released]: 'v1.1.0', [before]: 'v1.0.0', [late]: '' }]);
  assert.deepEqual(page.board.ext.github, { applied: page.board.ext.github.applied }, 'nothing of this is written on the board');

  // Sale la 2.0.0 sin la que estaba parada.
  fake = github({ commits: line(9), tags: [['v2.0.0', 'c9'], ['v1.1.0', 'c6'], ['v1.0.0', 'c3']], prs: [pr(4, 'c8'), pr(3, 'c5'), pr(2, 'c2')] });
  await call('POST', `/${board.id}/ext/github/sync`, {});
  const later = await call('GET', `/${board.id}/ext/github/versions`);
  assert.deepEqual([later.planned, later.versions[0].missed.map((c) => c.id), later.versions[1].missed.map((c) => c.id)], [[], [stopped], [late, undone]]);

  // Si las versiones no se pueden leer, las pull requests siguen y se queda lo último que se supo.
  const { gh } = fake;
  const working = fake;
  fake = { ...fake, gh: async (args) => { if (args[0] === 'api') throw new Error('gh: rate limit'); return gh(args); } };
  await call('POST', `/${board.id}/ext/github/sync`, {});
  const broken = await call('GET', `/${board.id}/ext/github/versions`);
  assert.deepEqual([broken.error, broken.latest, (await call('GET', `/${board.id}/ext/github/status`)).error], ['gh: rate limit', 'v2.0.0', '']);
  fake = working;
  await call('POST', `/${board.id}/ext/github/sync`, {});
  assert.equal((await call('GET', `/${board.id}/ext/github/versions`)).error, '', 'the error goes away, also if nothing changed');
});
