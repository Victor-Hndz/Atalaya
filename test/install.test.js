'use strict';
// Instalar extensiones: GitHub es de mentira (un tar.gz hecho aquí) y todo va a una carpeta temporal.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');
const { parseSource } = require('../app/install.js');

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
let root;
let server;
let base;
let head = A;
let asked = [];
const repos = {};

const api = async (method, url, body) => {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const start = async () => {
  server = createServer(path.join(root, 'data'), {
    timers: false,
    install: {
      request: async (url) => {
        asked.push(url);
        if (url.includes('/commits/')) return url.includes('/nadie/') ? new Response('', { status: 404 }) : new Response(head);
        return new Response(repos[url.split('/').at(-1)]);
      },
    },
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
};
// Lo que devuelve GitHub: un tar.gz con una sola carpeta.
const publish = (sha, files) => {
  const dir = path.join(root, sha);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, `repo-${sha}`, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, `repo-${sha}`, name), typeof text === 'string' ? text : JSON.stringify(text));
  }
  execFileSync('tar', ['-czf', `${sha}.tar.gz`, '-C', sha, `repo-${sha}`], { cwd: root });
  repos[sha] = fs.readFileSync(path.join(root, `${sha}.tar.gz`));
};
const extension = (version, more = {}) => ({ name: 'saludo', version, about: { es: { title: 'Saludo', text: 'Saluda.' } }, fields: { card: { hola: { type: 'text', default: version } } }, ...more });
const routes = (text) => `module.exports = { routes: { 'GET hola': () => ({ text: '${text}' }) } };`;
const listed = async (name = 'saludo') => (await api('GET', '/api/extensions')).body.extensions.find((e) => e.name === name);

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-install-'));
  publish(A, { 'extension.json': extension('1'), 'server.js': routes('uno'), 'page.js': '// página' });
  publish(B, { 'extension.json': extension('2'), 'server.js': routes('dos') });
  await start();
});
after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});

test('the address of a repository, or of a folder in it, and nothing else', () => {
  assert.deepEqual(parseSource('ana/saludo'), { repo: 'ana/saludo', ref: 'HEAD', folder: '' });
  assert.deepEqual(parseSource(' https://github.com/ana/saludo.git '), { repo: 'ana/saludo', ref: 'HEAD', folder: '' });
  assert.deepEqual(parseSource('https://github.com/ana/varias/tree/main/ext/saludo/'), { repo: 'ana/varias', ref: 'main', folder: 'ext/saludo' });
  for (const bad of ['', 'saludo', 'https://example.com/ana/saludo', 'http://github.com/ana/saludo', 'ana/..', 'ana/x/tree/main/../..', 'ana/x/tree/main/.git', 'ana/x?y=1']) assert.throws(() => parseSource(bad), /not the address/, bad);
});

test('it is shown before installing, installed at that commit, and works without a restart', async () => {
  const { body: found } = await api('POST', '/api/app/extensions', { source: 'https://github.com/ana/saludo' });
  assert.deepEqual([found.name, found.version, found.repo, found.commit, found.runs, found.installed], ['saludo', '1', 'ana/saludo', A, true, null]);
  assert.equal(await listed(), undefined, 'looking installs nothing');
  assert.deepEqual(fs.readdirSync(path.join(root, 'data', 'extensions')), []);

  head = B;
  assert.equal((await api('POST', '/api/app/extensions', { source: found.source, commit: found.commit })).status, 200);
  assert.deepEqual((await listed()).origin, { source: 'https://github.com/ana/saludo', repo: 'ana/saludo', commit: A }, 'the one that was shown, not a newer one');
  const { id } = (await api('POST', '/api/boards', { title: 'Uno' })).body.board;
  const card = (await api('POST', `/api/boards/${id}/cards`, { title: 'x' })).body.card;
  assert.equal((await api('PUT', `/api/boards/${id}/extensions`, { saludo: {} })).status, 200);
  assert.equal((await api('GET', `/api/boards/${id}/ext/saludo/hola`)).body.text, 'uno');

  const again = (await api('POST', '/api/app/extensions', { source: found.source })).body;
  assert.deepEqual([again.commit, again.installed.commit], [B, A]);
  await api('POST', '/api/app/extensions', { source: again.source, commit: again.commit });
  assert.equal((await api('GET', `/api/boards/${id}/ext/saludo/hola`)).body.text, 'dos', 'the new code, not the one in memory');
  assert.equal((await api('GET', `/api/boards/${id}`)).body.board.cards.find((c) => c.id === card.id).hola, '1', 'what the cards had is kept');

  server.close();
  await start();
  assert.equal((await listed()).version, '2', 'it is there after a restart');

  const refused = await api('DELETE', '/api/app/extensions/saludo', {});
  assert.deepEqual([refused.status, refused.body.error], [409, 'turn it off first in: Uno']);
  await api('PUT', `/api/boards/${id}/extensions`, {});
  assert.equal((await api('DELETE', '/api/app/extensions/saludo', {})).status, 200);
  assert.equal(await listed(), undefined);
  assert.equal((await api('DELETE', '/api/app/extensions/git', {})).status, 404, 'the ones of Atalaya cannot be removed');
});

test('what is not an extension, clashes or does not start changes nothing', async () => {
  const install = async (files, source = 'ana/mala') => { publish(C, files); return api('POST', '/api/app/extensions', { source, commit: C }); };
  for (const [files, reason] of [
    [{ 'README.md': 'nada' }, /no Atalaya extension/],
    [{ 'extension.json': { name: '../fuera' } }, /no Atalaya extension/],
    [{ 'extension.json': { name: 'git' } }, /already an extension called git/],
    [{ 'extension.json': extension('3', { name: 'choca', fields: { card: { branch: { type: 'text' } } } }) }, /branch is already taken/],
    [{ 'extension.json': { name: 'rota' }, 'server.js': 'throw new Error("no quiero");' }, /does not start: no quiero/],
  ]) {
    fs.rmSync(path.join(root, C), { recursive: true, force: true });
    const { body } = await install(files);
    assert.match(body.error, reason);
  }
  assert.deepEqual(fs.readdirSync(path.join(root, 'data', 'extensions')), []);
  assert.match((await api('POST', '/api/app/extensions', { source: 'nadie/nada' })).body.error, /no public repository/);
  assert.match((await api('POST', '/api/app/extensions', { source: 'ana/x', commit: '../../x' })).body.error, /invalid commit/);

  // Una versión que no arranca no se lleva por delante la que funciona.
  await api('POST', '/api/app/extensions', { source: 'ana/saludo', commit: A });
  fs.rmSync(path.join(root, C), { recursive: true, force: true });
  assert.match((await install({ 'extension.json': extension('3'), 'server.js': 'throw new Error("no quiero");' }, 'ana/saludo')).body.error, /does not start/);
  assert.equal((await listed()).version, '1');
});

test('an installed extension that is broken is left out, and Atalaya starts', async () => {
  server.close();
  fs.writeFileSync(path.join(root, 'data', 'extensions', 'saludo', 'extension.json'), '{');
  await start();
  assert.equal(await listed(), undefined);
  assert.ok(await listed('git'));
});

test('one made for another version of Atalaya is not installed, and one put by hand is listed with the reason and can be removed', async () => {
  const D = 'd'.repeat(40);
  publish(D, { 'extension.json': extension('4', { name: 'futura', atalaya: '>=99.0.0' }) });
  head = D;
  const { body: found } = await api('POST', '/api/app/extensions', { source: 'ana/futura' });
  head = A;
  assert.deepEqual([found.compatible, found.atalaya], [false, '>=99.0.0']);
  const refused = await api('POST', '/api/app/extensions', { source: 'ana/futura', commit: D });
  assert.deepEqual([refused.status, /needs >=99\.0\.0/.test(refused.body.error)], [409, true]);
  assert.equal(fs.existsSync(path.join(root, 'data', 'extensions', 'futura')), false);

  // A mano: no se carga, pero se ve por qué, y se puede quitar.
  server.close();
  const folder = path.join(root, 'data', 'extensions', 'vieja');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'extension.json'), JSON.stringify(extension('1', { name: 'vieja', atalaya: '<2.0.0', author: 'Ana' })));
  await start();
  const { body } = await api('GET', '/api/extensions');
  assert.equal(body.extensions.some((e) => e.name === 'vieja'), false);
  const broken = body.broken.find((e) => e.name === 'vieja');
  assert.deepEqual([broken.author, broken.atalaya, broken.problem], ['Ana', '<2.0.0', 'extension vieja needs Atalaya <2.0.0']);
  assert.equal((await api('DELETE', '/api/app/extensions/vieja', {})).status, 200);
  assert.equal(fs.existsSync(folder), false);
  assert.equal((await api('GET', '/api/extensions')).body.broken.some((e) => e.name === 'vieja'), false);
});
