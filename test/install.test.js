'use strict';
// Instalar extensiones: GitHub es de mentira (un tar.gz hecho aquí) y todo va a una carpeta temporal.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const zlib = require('node:zlib');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');
const { parseSource, CATALOG } = require('../app/install.js');
const { sign, signerOf, SIGNATURE } = require('../app/sign.js');

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
let root;
let server;
let base;
let head = A;
let owner = 7;
let asked = [];
// El catálogo de las revisadas; null: no contesta.
let reviewed = [];
const repos = {};
// Lo que «gh» contesta con la sesión del usuario: solo ana/privado.
const askedGh = [];
const gh = async (url) => {
  askedGh.push(url);
  if (!url.startsWith('repos/ana/privado')) throw new Error('gh: Not Found (HTTP 404)');
  if (!/\/(commits|tarball)\//.test(url)) return Buffer.from(JSON.stringify({ owner: { id: owner } }));
  return url.includes('/commits/') ? Buffer.from(head) : repos[url.split('/').at(-1)];
};

const api = async (method, url, body) => {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const start = async () => {
  server = createServer(path.join(root, 'data'), {
    timers: false,
    install: {
      gh,
      request: async (url) => {
        asked.push(url);
        if (url === CATALOG) return reviewed ? new Response(JSON.stringify(reviewed)) : Promise.reject(new Error('offline'));
        if (/\/(nadie|ana\/privado)\//.test(url)) return new Response('', { status: 404 });
        if (url.includes('/commits/')) return new Response(head);
        if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify({ owner: { id: owner } }));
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
  await api('PATCH', '/api/prefs', { prefs: { otherExtensions: true } });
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
  assert.deepEqual([found.name, found.version, found.repo, found.commit, found.touches.server, found.touched, found.installed], ['saludo', '1', 'ana/saludo', A, true, null, null]);
  assert.equal(await listed(), undefined, 'looking installs nothing');
  assert.deepEqual(fs.readdirSync(path.join(root, 'data', 'extensions')), []);

  head = B;
  assert.equal((await api('POST', '/api/app/extensions', { source: found.source, commit: found.commit })).status, 200);
  assert.deepEqual((await listed()).origin, { source: 'https://github.com/ana/saludo', repo: 'ana/saludo', commit: A, owner: 7 }, 'the one that was shown, not a newer one');
  const { id } = (await api('POST', '/api/boards', { title: 'Uno' })).body.board;
  const card = (await api('POST', `/api/boards/${id}/cards`, { title: 'x' })).body.card;
  assert.equal((await api('PUT', `/api/boards/${id}/extensions`, { saludo: {} })).status, 200);
  assert.equal((await api('GET', `/api/boards/${id}/ext/saludo/hola`)).body.text, 'uno');

  const again = (await api('POST', '/api/app/extensions', { source: found.source })).body;
  assert.deepEqual([again.commit, again.installed.commit], [B, A]);
  assert.deepEqual([again.touched.page, again.touches.page], [true, false], 'what the installed one touches, to compare');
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

test('if its folder cannot be moved, because another program has a file of it open, the one that was there goes on without a restart', async () => {
  const real = fs.renameSync;
  // Con un código que no se espera: el de Windows, EPERM, se intenta durante tres segundos.
  fs.renameSync = (from, to) => { if (path.basename(String(from)) === 'saludo' && !String(from).includes('.new')) throw Object.assign(new Error('EIO'), { code: 'EIO' }); return real(from, to); };
  try {
    for (const [method, url, body] of [['POST', '/api/app/extensions', { source: 'ana/saludo', commit: B }], ['DELETE', '/api/app/extensions/saludo', {}]]) {
      const { status, body: { error } } = await api(method, url, body);
      assert.deepEqual([status, error], [409, 'the folder of this extension cannot be moved (EIO): close the program that has a file of it open and try again']);
      assert.equal((await listed()).version, '1');
    }
  } finally { fs.renameSync = real; }
  assert.equal((await api('POST', '/api/app/extensions', { source: 'ana/saludo', commit: B })).status, 200);
  assert.equal((await listed()).version, '2');
});

test('an extension can have the name of any folder used while installing, and be updated', async () => {
  for (const name of ['old', 'all']) for (const version of ['1', '2']) {
    fs.rmSync(path.join(root, C), { recursive: true, force: true });
    publish(C, { 'extension.json': { name, version } });
    const { status, body } = await api('POST', '/api/app/extensions', { source: `ana/${name}`, commit: C });
    assert.deepEqual([status, (await listed(name))?.version], [200, version], body.error);
  }
  for (const name of ['old', 'all']) assert.equal((await api('DELETE', `/api/app/extensions/${name}`, {})).status, 200);
  assert.deepEqual(fs.readdirSync(path.join(root, 'data', 'extensions')), ['saludo']);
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

// Un .zip hecho a mano: Node no trae cómo y no en todos los sistemas hay con qué.
function zipOf(files) {
  const [bodies, index] = [[], []];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const [raw, id] = [Buffer.from(typeof text === 'string' ? text : JSON.stringify(text)), Buffer.from(name)];
    const data = zlib.deflateRawSync(raw, { level: 0 }); // Comprimir bloquea el proceso, y a los 5 s el servidor cierra las conexiones en espera.
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(id.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(id.length, 28); entry.writeUInt32LE(at, 42);
    bodies.push(local, id, data);
    index.push(entry, id);
    at += 30 + id.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, ...index, end]);
}
const write = (dir, files) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof text === 'string' ? text : JSON.stringify(text));
  }
  return dir;
};
const look = (source, commit) => api('POST', '/api/app/extensions', { source, ...(commit && { commit }) });

test('from a folder or a .zip: the same files are what gets installed, and it is marked as private', async () => {
  const files = { 'extension.json': { name: 'casa', version: '1', about: {} }, 'server.js': routes('casa'), '.git/config': 'x' };
  const folder = write(path.join(root, 'casa'), files);
  const { body: found } = await look(`"${folder}"`);
  assert.deepEqual([found.name, found.private, found.repo, found.source, found.commit.length], ['casa', true, '', folder, 64]);
  write(folder, { 'server.js': routes('otra') });
  assert.equal((await look(folder, found.commit)).status, 409, 'it changed after the user saw it');
  const again = (await look(folder)).body.commit;
  assert.equal((await look(folder, again)).status, 200);
  assert.deepEqual([(await listed('casa')).private, (await listed('casa')).origin.commit, (await listed('git')).private], [true, again, false]);
  assert.equal(fs.existsSync(path.join(root, 'data', 'extensions', 'casa', '.git')), false);

  const zip = path.join(root, 'casa.zip');
  fs.writeFileSync(zip, zipOf({ 'casa\\extension.json': { name: 'casa', version: '2' }, 'casa\\server.js': routes('zip') }));
  const zipped = (await look(zip)).body;
  assert.deepEqual([zipped.version, zipped.installed.commit], ['2', again]);
  assert.equal((await look(zip, zipped.commit)).status, 200);
  assert.equal((await listed('casa')).version, '2');
  assert.equal((await api('DELETE', '/api/app/extensions/casa', {})).status, 200);

  for (const name of ['../fuera.txt', 'a/.. /.. /fuera.txt', 'a/.../fuera.txt', '/fuera.txt', 'C:/fuera.txt', 'fuera.txt:oculto', 'fuera.txt.']) {
    fs.writeFileSync(zip, zipOf({ [name]: 'x', 'extension.json': { name: 'casa' } }));
    assert.match((await look(zip)).body.error, /outside/, name);
  }
  assert.equal(fs.existsSync(path.join(root, 'data', 'extensions', 'fuera.txt')), false);
  fs.writeFileSync(zip, 'no soy un zip, aunque lo parezca por el nombre');
  assert.match((await look(zip)).body.error, /damaged/);
  assert.equal((await look(path.join(root, 'no-existe'))).status, 404);
});

test('a .zip chosen on the page: its content travels in the request, and there is no address to go back to', async () => {
  const file = (files) => ({ name: 'C:\\Descargas\\subida.zip', data: zipOf(files).toString('base64') });
  const send = (body) => api('POST', '/api/app/extensions', body);
  const mine = file({ 'subida/extension.json': { name: 'subida', version: '1' }, 'subida/server.js': routes('subida') });
  const { body: found } = await send({ source: '', file: mine });
  assert.deepEqual([found.name, found.private, found.source, found.repo, found.installed], ['subida', true, '', '', null]);
  assert.match(found.file, /subida\.zip$/);
  const other = file({ 'subida/extension.json': { name: 'subida', version: '2' } });
  assert.equal((await send({ file: other, commit: found.commit })).status, 409, 'not what the user saw');
  assert.equal((await send({ file: mine, commit: found.commit })).status, 200);
  assert.deepEqual([(await listed('subida')).private, (await listed('subida')).origin.source], [true, '']);
  assert.match((await send({ file: { name: 'x.zip', data: Buffer.from('no es un zip, aunque lo parezca').toString('base64') } })).body.error, /damaged/);
  assert.equal((await send({ file: { name: 'x.zip' } })).status, 400);
  assert.equal((await send({ file: file({ 'extension.json': { name: 'grande' }, 'relleno.txt': 'x'.repeat(4e6) }) })).status, 200, 'more than the usual body, up to 20 MB');
  assert.equal((await api('DELETE', '/api/app/extensions/subida', {})).status, 200);
});

test('a private repository is read with the session of gh, only when GitHub does not show it', async () => {
  assert.deepEqual(askedGh.filter((url) => url.includes('/saludo/')), [], 'a public one never goes through gh');
  head = A;
  const { body: found } = await look('ana/privado');
  assert.deepEqual([found.name, found.private, found.commit], ['saludo', true, A]);
  assert.equal((await look('nadie/nada')).status, 404);
});

test('a package brings its extensions, makes a board, and adds to another one only what it does not have', async () => {
  const folder = write(path.join(root, 'acme'), {
    'atalaya-package.json': {
      name: 'acme', title: 'ACME', version: '1', extensions: { obra: { zona: 'norte', plano: 'A' }, hours: {} },
      board: {
        columns: [{ id: 'todo', name: 'Pendiente', role: 'todo' }, { id: 'obra', name: 'En obra', role: 'site', limit: 2 }, { id: 'doing', name: 'Haciendo', role: 'doing' }, { id: 'done', name: 'Hecho', role: 'done' }],
        catalogs: { types: ['Obra'], sizes: [{ id: 'S', hours: 99 }, { id: 'XXL', hours: 80 }], validations: [] },
        ext: { obra: { lista: [1] } },
      },
    },
    'extensions/obra/extension.json': { name: 'obra', version: '1', roles: ['site'], settings: { zona: { type: 'text' } }, fields: { card: { parcela: { type: 'text' } } } },
  });
  const { body: found } = await look(folder);
  assert.deepEqual([found.kind, found.title, found.own, found.installed], ['package', 'ACME', ['obra'], null]);
  const { body: existing } = await api('POST', '/api/boards', { title: 'De antes' });
  const url = `/api/boards/${existing.board.id}`;
  assert.equal((await look(folder, found.commit)).status, 200);
  const [pkg] = (await api('GET', '/api/packages')).body.packages;
  assert.deepEqual([pkg.name, pkg.private, pkg.own, pkg.columns.length, (await listed('obra')).package], ['acme', true, ['obra'], 4, 'acme']);
  assert.equal((await api('POST', '/api/boards', { title: 'Nuevo', package: 'acme' })).body.board.columns.length, 4);

  const { body: plan } = await api('POST', `${url}/package`, { package: 'acme' });
  assert.deepEqual(plan.add.map((x) => `${x.kind} ${x.name}`), ['column En obra', 'types Obra', 'sizes XXL', 'extension obra', 'extension hours', 'data obra']);
  assert.deepEqual(plan.keep, [{ kind: 'sizes', name: 'S', mine: existing.board.catalogs.sizes.find((s) => s.id === 'S').hours, theirs: 99 }]);
  assert.deepEqual(plan.problems, []);
  assert.equal((await api('GET', url)).body.board.columns.length, existing.board.columns.length, 'looking changes nothing');
  await api('POST', `${url}/package`, { package: 'acme', apply: true });
  const { board } = (await api('GET', url)).body;
  assert.deepEqual(board.columns.map((c) => [c.role, c.limit]), [['todo', undefined], ['site', 2], ['doing', undefined], ['done', undefined]]);
  assert.deepEqual([board.package, board.extensions.obra, board.ext.obra], ['acme', { zona: 'norte', plano: 'A' }, { lista: [1] }]);
  assert.deepEqual((await api('POST', `${url}/package`, { package: 'acme' })).body.add, [], 'a second time there is nothing to add');

  // Un límite que no es un número no entra: ni en un tablero nuevo ni en uno que ya existe.
  const odd = write(path.join(root, 'raro'), { 'atalaya-package.json': { name: 'raro', version: '1', board: { columns: [{ id: 'x', name: 'X', limit: 'muchas' }] } } });
  assert.equal((await look(odd, (await look(odd)).body.commit)).status, 200);
  for (const [address, body] of [['/api/boards', { title: 'Con el raro' }], [`${url}/package`, {}]]) {
    const refused = await api('POST', address, { ...body, package: 'raro' });
    assert.deepEqual([refused.status, refused.body.error], [400, 'limit must be a whole number ≥ 0'], address);
  }

  // Un ajuste propio se queda, y lo que falta se dice antes de tocar nada.
  await api('PUT', `${url}/extensions`, { obra: { zona: 'sur' } });
  assert.deepEqual((await api('POST', `${url}/package`, { package: 'acme' })).body.keep.find((x) => x.kind === 'setting'), { kind: 'setting', name: 'obra', key: 'zona', mine: 'sur', theirs: 'norte' });
  const { body: other } = await api('POST', '/api/boards', { title: 'Sin rol' });
  await api('POST', `/api/boards/${other.board.id}/columns`, { name: 'en OBRA' });
  const { body: stuck } = await api('POST', `/api/boards/${other.board.id}/package`, { package: 'acme' });
  assert.deepEqual([stuck.keep[0].kind, stuck.problems.length], ['role', 1]);
  assert.equal((await api('POST', `/api/boards/${other.board.id}/package`, { package: 'acme', apply: true })).status, 409);

  assert.equal((await api('DELETE', '/api/app/packages/acme', {})).status, 409);
  for (const b of (await api('GET', '/api/boards')).body.boards) await api('PUT', `/api/boards/${b.id}/extensions`, {});
  assert.equal((await api('DELETE', '/api/app/packages/acme', {})).status, 200);
  assert.equal(await listed('obra'), undefined);
  assert.equal((await api('GET', url)).body.board.package, 'acme', 'the boards stay as they are');
});

test('a signature covers every file, and says when someone else publishes the next version', async () => {
  const dir = path.join(root, 'firmada');
  const [ana, eva] = ['ana.pem', 'eva.pem'].map((name) => path.join(root, 'keys', name));
  const look = async () => (await api('POST', '/api/app/extensions', { source: dir })).body;
  const install = async () => api('POST', '/api/app/extensions', { source: dir, commit: (await look()).commit });
  write(dir, { 'extension.json': { name: 'firmada', version: '1' }, 'page.js': '// uno\n// dos\n', '.git/config': 'x' });
  const key = sign(dir, ana);
  assert.equal(sign(dir, ana), key, 'the key is kept');
  assert.equal(signerOf(dir), key);
  fs.writeFileSync(path.join(dir, 'page.js'), '// uno\r\n// dos\r\n');
  assert.equal(signerOf(dir), key, 'git may change the line endings');
  if (process.platform !== 'win32') {
    fs.writeFileSync(path.join(dir, 'a\n1\nb'), '');
    assert.throws(() => sign(dir, ana), /line break/);
    fs.rmSync(path.join(dir, 'a\n1\nb'));
  }

  assert.deepEqual([(await look()).key, (await look()).changed], [key, false]);
  assert.equal((await install()).status, 200);
  assert.equal((await listed('firmada')).origin.key, key);

  write(dir, { 'page.js': '// otra cosa' });
  assert.match((await look()).error, /signature does not match/);
  sign(dir, ana);
  assert.equal((await look()).changed, false, 'the same person');
  sign(dir, eva);
  assert.equal((await look()).changed, true, 'another key');
  fs.rmSync(path.join(dir, SIGNATURE));
  assert.equal((await look()).changed, true, 'not signed any more');
  await api('DELETE', '/api/app/extensions/firmada', {});
});

test('without a signature, a repository that changes hands is noticed', async () => {
  head = A;
  publish(A, { 'extension.json': { name: 'manos', version: '1' } });
  const look = async (source = 'ana/manos') => (await api('POST', '/api/app/extensions', { source })).body;
  const found = await look();
  await api('POST', '/api/app/extensions', { source: found.source, commit: found.commit });
  assert.equal((await look()).changed, false);
  owner = 8;
  assert.equal((await look()).changed, true, 'the same name, another account');
  owner = 7;
  assert.equal((await look(`https://github.com/ana/manos/tree/${A}`)).source, 'https://github.com/ana/manos', 'the changes are not looked for in the reviewed commit');
  await api('DELETE', '/api/app/extensions/manos', {});
});

test('by default only what is in the catalog is installed, at the commit that was reviewed', async () => {
  server.close();
  fs.rmSync(path.join(root, 'data'), { recursive: true, force: true });
  await start();
  const others = async () => (await api('GET', '/api/extensions')).body.others;
  assert.equal(await others(), false);
  publish(A, { 'extension.json': extension('1'), 'extra/extension.json': { name: 'extra', version: '1' } });
  publish(B, { 'extension.json': extension('2') });
  head = B;
  reviewed = [{ source: `https://github.com/ana/saludo/tree/${A}` }];

  // Lo que no está no se descarga ni se lee, tampoco con el commit puesto ni de otra carpeta del mismo repositorio.
  asked = [];
  const folder = write(path.join(root, 'mia'), { 'extension.json': { name: 'mia', version: '1' } });
  const zip = { name: 'x.zip', data: zipOf({ 'extension.json': { name: 'mia' } }).toString('base64') };
  for (const body of [{ source: 'ana/otra' }, { source: 'ana/otra', commit: B }, { source: `https://github.com/ana/saludo/tree/${A}/extra` }, { source: folder }, { file: zip }]) {
    const refused = await api('POST', '/api/app/extensions', body);
    assert.deepEqual([refused.status, /only the reviewed/.test(refused.body.error)], [403, true], JSON.stringify(body).slice(0, 80));
  }
  assert.deepEqual([...new Set(asked)], [CATALOG]);

  // La que está, en su commit, aunque haya otro después y se pida ese.
  for (const source of ['ana/saludo', 'https://github.com/Ana/Saludo', `https://github.com/ana/saludo/tree/${B}`, 'https://github.com/ana/saludo/tree/main']) {
    const { body: found } = await look(source);
    assert.deepEqual([found.version, found.commit, found.reviewed], ['1', A, true], source);
  }
  assert.equal((await look('ana/saludo', B)).status, 409);
  assert.equal((await look('ana/saludo', A)).status, 200);
  assert.deepEqual([(await listed()).version, (await listed()).origin.reviewed, await others()], ['1', true, false], 'a reviewed one does not open the door to others');
  assert.equal((await look('https://github.com/ana/saludo')).body.commit, A, 'nothing new until it is reviewed');
  reviewed = [{ source: `https://github.com/ana/saludo/tree/${B}` }];
  assert.deepEqual([(await look('ana/saludo')).body.commit, (await look('ana/saludo')).body.installed.commit], [B, A]);
  reviewed = null;
  assert.match((await look('ana/saludo')).body.error, /catalog of reviewed extensions cannot be read/);
  reviewed = [];

  // Con lo demás permitido, la rama o el commit que se pidan, y dice que no está revisado.
  await api('PATCH', '/api/prefs', { prefs: { otherExtensions: true } });
  assert.deepEqual([(await look(folder)).body.reviewed, (await look('ana/saludo')).body.reviewed], [undefined, undefined]);
  reviewed = [{ source: `https://github.com/ana/saludo/tree/${A}` }];
  assert.deepEqual([(await look('ana/saludo')).body.commit, (await look(`https://github.com/ana/saludo/tree/${B}`)).body.commit, (await look('https://github.com/ana/saludo/tree/main')).body.commit], [A, B, B]);
  assert.equal((await look('ana/saludo', B)).status, 200);
  assert.equal((await listed()).origin.reviewed, undefined);
  reviewed = [];
});

test('whoever already had one that is not in the catalog can go on until they say otherwise', async () => {
  server.close();
  fs.rmSync(path.join(root, 'data'), { recursive: true, force: true });
  write(path.join(root, 'data', 'extensions', 'amano'), { 'extension.json': { name: 'amano', version: '1' } });
  await start();
  const others = async () => (await api('GET', '/api/extensions')).body.others;
  assert.equal(await others(), true);
  await api('PATCH', '/api/prefs', { prefs: { otherExtensions: false } });
  assert.equal(await others(), false);
  assert.equal((await look(path.join(root, 'mia'))).status, 403);
  assert.equal((await listed('amano')).version, '1', 'the ones that were there go on working');
});
