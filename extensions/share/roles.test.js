'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const J = require('./journal.js');
const { boxOf, readCode, codeOf } = require('./seal.js');
const { identityOf, linkOf, signLine, checkLine } = require('./sign.js');
const { judge } = require('./roles.js');

// Lo que vale de un diario con permisos, sin servidores: cada persona escribe en su cadena y se prueba en varios órdenes de llegada.
const BOARD = 'b1';
function people(...names) {
  const all = Object.fromEntries(names.map((name) => [name, { ...identityOf(null), name, last: undefined, lines: [] }]));
  let clock = 0;
  const write = (name, more = {}, last = all[name].last) => {
    const me = all[name];
    const at = more.at ?? ++clock;
    delete more.at;
    const entry = signLine(BOARD, { v: 1, hlc: `${new Date(Date.UTC(2026, 11, 27) + at * 1000).toISOString()}/0000/${name}`, by: name, person: { name, color: '' }, next: { T: 1, E: 1 }, ops: [], ...more }, me, last);
    me.last = entry;
    me.lines.push(entry);
    return entry;
  };
  const card = (name, id, title, more = {}) => write(name, { ...more, ops: [{ op: 'set', kind: 'card', id, born: id, field: 'title', value: title }, { op: 'set', kind: 'card', id, born: id, field: 'column', value: 'todo' }] });
  const grant = (from, to, role, more = {}, seen = all[to].last) => write(from, { ...more, grant: { print: all[to].print, by: to, role, seen: { n: seen?.n ?? 0, link: seen ? linkOf(seen) : '' } } });
  const read = (entries = Object.values(all).flatMap((p) => p.lines)) => {
    const orders = [entries, [...entries].reverse(), [...entries].sort((a, b) => (a.sig < b.sig ? -1 : 1)), [...entries].sort((a, b) => (a.sig < b.sig ? 1 : -1))];
    const results = orders.map((order) => {
      const { entries: kept, members } = judge(order, { owner: all[names[0]].print, check: (e) => checkLine(BOARD, e) });
      const { board } = J.materialize(J.replay(kept));
      return { title: board.title, cards: board.cards.map((c) => c.title).sort(), roles: Object.fromEntries(names.map((n) => [n, members.get(all[n].print)?.role ?? ''])), people: Object.keys(board.people).sort() };
    });
    for (const other of results) assert.deepEqual(other, results[0], 'the same in any order');
    return results[0];
  };
  write(names[0]);
  for (const name of names.slice(1)) write(name);
  return { all, write, card, grant, read };
}
const title = (value) => ({ ops: [{ op: 'set', kind: 'board', id: null, field: 'title', value }] });

test('each one does what their permission says, whatever they write by hand', () => {
  const p = people('ana', 'luis', 'eva', 'nadie');
  p.write('ana', title('Bueno'));
  p.grant('ana', 'luis', 'editor');
  p.grant('ana', 'eva', 'reader');
  for (const name of ['luis', 'eva', 'nadie']) {
    p.card(name, `T-${name.length}`, `De ${name}`);
    for (const kind of ['board', 'columns', 'catalogs', 'extensions', 'otra']) p.write(name, { ops: [{ op: 'set', kind, id: null, field: 'title', value: 'Falso' }] });
    p.write(name, { ops: [{ op: 'delete', kind: 'board', id: null }] });
  }
  assert.deepEqual(p.read(), { title: 'Bueno', cards: ['De luis'], roles: { ana: 'owner', luis: 'editor', eva: 'reader', nadie: '' }, people: ['ana', 'eva', 'luis'] });
});

test('nobody gives permission to themselves nor to others, except the owners', () => {
  const p = people('ana', 'luis', 'eva');
  p.grant('ana', 'luis', 'editor');
  for (const from of ['luis', 'eva']) for (const to of ['luis', 'eva', 'ana']) for (const role of ['owner', 'editor', 'reader']) p.grant(from, to, role);
  p.grant('luis', 'eva', 'owner', { at: 0 });
  assert.deepEqual(p.read().roles, { ana: 'owner', luis: 'editor', eva: '' });
  for (const bad of [null, 'x', {}, { print: p.all.eva.print, by: 'eva', role: 'boss', seen: { n: 1, link: '' } }, { print: p.all.eva.print, by: 'eva', role: 'editor' }, { print: p.all.eva.print, by: 'eva', role: 'editor', seen: { n: 'x', link: 1 } }]) p.write('ana', { grant: bad });
  assert.equal(p.read().roles.eva, '', 'a line that is not well made gives nothing');
});

test('who loses the permission cannot write before losing it, whatever the time says', () => {
  const p = people('ana', 'luis');
  p.grant('ana', 'luis', 'editor');
  const seen = p.card('luis', 'T-1', 'Vista');
  p.grant('ana', 'luis', 'reader', {}, seen);
  p.card('luis', 'T-2', 'Fechada antes', { at: 3.5 });
  p.write('luis', { at: 2.5, ops: [{ op: 'delete', kind: 'card', id: 'T-1', born: 'T-1' }] });
  assert.deepEqual(p.read().cards, ['Vista']);
  // Otra línea con el número de una que el dueño ya vio, que él no conoce.
  const [join] = p.all.luis.lines;
  p.write('luis', { at: 3.2, ops: [{ op: 'set', kind: 'card', id: 'T-3', born: 'T-3', field: 'title', value: 'Colada' }, { op: 'set', kind: 'card', id: 'T-3', born: 'T-3', field: 'column', value: 'todo' }] }, join);
  assert.deepEqual(p.read().cards, ['Vista']);
  // Con el permiso de vuelta, lo de en medio sigue sin valer.
  p.all.luis.last = p.all.luis.lines[3];
  p.grant('ana', 'luis', 'editor');
  p.card('luis', 'T-4', 'De vuelta');
  assert.deepEqual(p.read().cards, ['De vuelta', 'Vista']);
});

test('an owner who has been removed cannot undo it by writing an earlier line, nor remove the first one', () => {
  const p = people('ana', 'luis', 'eva', 'marta');
  p.grant('ana', 'luis', 'owner');
  p.grant('ana', 'marta', 'owner');
  const seen = p.write('luis', title('De Luis'));
  assert.equal(p.read().title, 'De Luis');
  p.grant('luis', 'ana', 'reader');
  p.grant('luis', 'marta', 'reader');
  p.grant('luis', 'eva', 'owner');
  assert.deepEqual(p.read().roles, { ana: 'owner', luis: 'owner', eva: '', marta: 'owner' }, 'only the first owner names and removes owners');
  p.grant('ana', 'luis', 'reader', {}, seen);
  p.grant('luis', 'eva', 'editor', { at: 3.5 });
  p.grant('luis', 'luis', 'editor', { at: 9 });
  p.grant('luis', 'marta', 'reader', { at: 1.5 }, { n: 1e6, sig: 'x' });
  p.write('luis', { at: 3.6, ...title('Falso') });
  p.write('marta', title('De Marta'));
  assert.deepEqual(p.read(), { title: 'De Marta', cards: [], roles: { ana: 'owner', luis: 'reader', eva: '', marta: 'owner' }, people: ['ana', 'luis', 'marta'] });
});

test('two owners who decide about the same person at once leave the same on every computer', () => {
  const p = people('ana', 'marta', 'luis');
  p.grant('ana', 'marta', 'owner');
  p.grant('ana', 'luis', 'editor');
  const seen = p.card('luis', 'T-1', 'Una');
  p.grant('marta', 'luis', 'reader', {}, seen);
  p.grant('ana', 'luis', 'editor', {}, seen);
  p.card('luis', 'T-2', 'Dos');
  assert.deepEqual([p.read().roles.luis, p.read().cards], ['editor', ['Dos', 'Una']], 'the last one counts');
});

test('the permission is for one person: with the name of another it is worth nothing', () => {
  const p = people('ana', 'luis');
  p.grant('ana', 'luis', 'editor');
  p.card('luis', 'T-1', 'Con otro nombre', { by: 'ana', person: { name: 'Tonto', color: '' } });
  assert.deepEqual([p.read().cards, p.read().people], [[], ['ana']]);
});

test('the same signature written another way is not another line', () => {
  const me = identityOf(null);
  const line = signLine(BOARD, { hlc: 'a/0/n', by: 'ana', ops: [] }, me);
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const twin = line.sig.slice(0, -1) + LETTERS[LETTERS.indexOf(line.sig.at(-1)) + 1];
  assert.deepEqual(Buffer.from(twin, 'base64url'), Buffer.from(line.sig, 'base64url'));
  for (const sig of [twin, `${line.sig}=`, `${line.sig} `]) assert.equal(checkLine(BOARD, { ...line, sig }), 'invalid');
});

test('an invitation with permissions only opens with its owner', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  const key = 'k'.repeat(43);
  const [ana, eva] = [identityOf(null).print, identityOf(null).print];
  assert.deepEqual(readCode(`Código: ${codeOf(id, key, ana, true)}\n`), { id, key, print: ana, owner: ana });
  assert.equal(readCode(codeOf(id, key, ana)).owner, '');
  const sealed = boxOf(id, key, ana).seal('journal', { ops: [] });
  for (const other of [boxOf(id, key), boxOf(id, key, eva)]) assert.throws(() => other.open('journal', sealed));
});

// Con servidores: Ana comparte con permisos; Luis y Eva se unen.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-roles-'));
const folder = path.join(root, 'shared');
const running = {};
let now = Date.now();
const gh = async (args) => (args[0] === 'pr'
  ? [{ number: 3, title: 'T-1: x', state: 'OPEN', isDraft: false, isCrossRepository: false, url: 'https://github.com/ana/casa/pull/3', headRefName: 'x', baseRefName: 'main', mergeable: 'MERGEABLE', statusCheckRollup: [], createdAt: '2099-01-01T00:00:00Z' }]
  : args[0] === 'run' ? [] : { defaultBranchRef: { name: 'main' }, latestRelease: null, url: 'https://github.com/ana/casa' });
async function start(id, name) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name, color: '#cc3333' } }));
  const server = createServer(dir, { timers: false, now: () => new Date(now), services: { hostname: `pc-${id}`, places: async () => [], gh } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  running[id] = { dir, server, base: `http://127.0.0.1:${server.address().port}` };
}
const stop = (id) => new Promise((ok) => running[id].server.close(ok));
async function api(who, method, url, body) {
  const res = await fetch(`${running[who].base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const sync = async (...who) => { for (const w of who) await running[w].server.runTasks('share'); };
const boardOf = async (who, url) => (await api(who, 'GET', url)).body;
const cardsOf = async (who, url) => (await boardOf(who, url)).board.cards.map((c) => c.title).sort();
const empty = async (who, title) => {
  const { id } = (await api(who, 'POST', '/api/boards', { title })).body.board;
  await api(who, 'PUT', `/api/boards/${id}/extensions`, { share: {} });
  return `/api/boards/${id}`;
};
const give = async (from, url, by, role) => {
  const { print } = (await boardOf(from, url)).views.share.signers.find((s) => s.by === by && s.print);
  return api(from, 'POST', `${url}/ext/share/role`, { print, role });
};
async function three(title) {
  const ana = await empty('ana', title);
  await api('ana', 'POST', `${ana}/cards`, { title: 'Una' });
  const { id } = (await api('ana', 'POST', `${ana}/ext/share/start`, { folder, roles: true })).body.share;
  const { code } = (await api('ana', 'GET', `${ana}/ext/share/invite`)).body;
  const [luis, eva] = [await empty('luis', title), await empty('eva', title)];
  for (const [who, url] of [['luis', luis], ['eva', eva]]) assert.equal((await api(who, 'POST', `${url}/ext/share/join`, { folder, invite: code })).status, 200);
  await sync('ana');
  return { ana, luis, eva, id, code };
}

before(async () => {
  fs.mkdirSync(folder);
  await start('ana', 'Ana');
  await start('luis', 'Luis');
  await start('eva', 'Eva');
});
after(async () => {
  await Promise.all(Object.keys(running).map(stop));
  fs.rmSync(root, { recursive: true, force: true });
});

test('a signature does not cover a number that would not be written the same', () => {
  const { write } = people('ana');
  const line = JSON.stringify(write('ana', { ops: [{ op: 'set', kind: 'card', id: 'T-1', field: 'estimateH', value: null }, { op: 'set', kind: 'card', id: 'T-1', field: 'order', value: 0 }] }));
  const read = (text) => J.parseLines(Buffer.from(`${text}\n`)).entries.length;
  assert.equal(read(line), 1);
  for (const [from, to] of [['"value":null', '"value":1e999'], ['"value":0', '"value":-0'], ['"color":""', '"color":-1e999']]) {
    const other = line.replace(from, to);
    assert.notEqual(other, line);
    assert.equal(read(other), 0, to);
  }
});

test('whoever joins reads until an owner gives them a permission, and then does only what it says', async () => {
  const b = await three('Permisos');
  const share = async (who, url) => (await boardOf(who, url)).views.share;
  assert.deepEqual([(await share('ana', b.ana)).role, (await share('ana', b.ana)).first, (await share('luis', b.luis)).role], ['owner', true, '']);
  assert.deepEqual(await cardsOf('luis', b.luis), ['Una']);
  const refused = await api('luis', 'POST', `${b.luis}/cards`, { title: 'Dos' });
  assert.deepEqual([refused.status, /not given you permission yet/.test(refused.body.error)], [403, true]);
  assert.deepEqual(await cardsOf('luis', b.luis), ['Una'], 'nothing of it stays');

  assert.equal((await give('ana', b.ana, 'luis', 'editor')).status, 200);
  assert.equal((await give('ana', b.ana, 'eva', 'reader')).status, 200);
  await sync('luis', 'eva');
  assert.deepEqual([(await share('luis', b.luis)).role, (await share('eva', b.eva)).role], ['editor', 'reader']);
  assert.equal((await api('luis', 'POST', `${b.luis}/cards`, { title: 'Dos' })).status, 201);
  assert.equal((await api('luis', 'POST', `${b.luis}/epics`, { title: 'Épica' })).status, 201);
  const { board } = await boardOf('luis', b.luis);
  const { entries } = (await api('luis', 'GET', `${b.luis}/history`)).body;
  for (const [method, url, body] of [
    ['PATCH', '', { title: 'Otro' }], ['POST', '/columns', { name: 'Nueva' }], ['PUT', '/catalogs', { types: ['x'], version: board.catalogs.version }],
    ['PUT', '/extensions', { ...board.extensions, hours: {} }], ['POST', '/back', { to: entries[1].id, apply: true }],
  ]) assert.equal((await api('luis', method, `${b.luis}${url}`, body)).status, 403, `${method} ${url}`);
  const card = (await boardOf('eva', b.eva)).board.cards[0];
  for (const [method, url, body] of [
    ['POST', '/cards', { title: 'No' }], ['PATCH', `/cards/${card.id}`, { title: 'No', version: card.version }], ['DELETE', `/cards/${card.id}`, { version: card.version }],
    ['POST', '/epics', { title: 'No' }], ['POST', '/import', { content: (await api('ana', 'GET', `${b.ana}/export`)).body.content.replace('Una', 'No'), apply: true }], ['POST', '/ext/share/encrypt', { roles: true }],
  ]) assert.equal((await api('eva', method, `${b.eva}${url}`, body)).status, 403, `${method} ${url}`);
  assert.equal((await api('luis', 'DELETE', `${b.luis}/cards/T-1`)).status, 200, 'an editor can delete');
  await sync('ana', 'eva');
  for (const [who, url] of [['ana', b.ana], ['luis', b.luis], ['eva', b.eva]]) {
    assert.deepEqual([await cardsOf(who, url), (await boardOf(who, url)).board.title], [['Dos'], 'Permisos'], who);
  }
});

test('nobody but the first owner says what is shared', async () => {
  const b = await three('Ficha');
  const { key, owner } = readCode(b.code);
  const box = boxOf(b.id, key, owner);
  const file = path.join(folder, b.id, 'share.json');
  const good = fs.readFileSync(file, 'utf8');
  const info = box.open('share', JSON.parse(good));
  const eva = identityOf(null);
  const line = box.open('journal', JSON.parse(fs.readFileSync(path.join(folder, b.id, fs.readdirSync(path.join(folder, b.id)).find((f) => f.startsWith('journal-')) ?? ''), 'utf8').split('\n')[0]));
  const { sig, pub, n, prev, ...plain } = info;
  await start('pia', 'Pía');
  for (const fake of [{ ...info, epic: 'E-1' }, plain, signLine(`${b.id} share`, { ...plain, epic: 'E-1' }, eva), line]) {
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(good), ...box.seal('share', fake) }));
    const at = await empty('pia', 'Ficha');
    assert.equal((await api('pia', 'POST', `${at}/ext/share/join`, { folder, invite: b.code })).status, 400);
  }
  fs.writeFileSync(file, good);
  const at = await empty('pia', 'Ficha');
  assert.equal((await api('pia', 'POST', `${at}/ext/share/join`, { folder, invite: b.code })).status, 200);
});

test('only an owner gives permissions, and only the first one names owners', async () => {
  const b = await three('Dueños');
  for (const role of ['owner', 'editor']) assert.equal((await give('luis', b.luis, 'eva', role).catch(() => ({ status: 403 }))).status, 403);
  await give('ana', b.ana, 'luis', 'owner');
  await sync('luis', 'eva', 'luis');
  assert.equal((await give('luis', b.luis, 'eva', 'owner')).status, 403);
  assert.equal((await give('luis', b.luis, 'ana', 'reader')).status, 403);
  assert.equal((await give('luis', b.luis, 'eva', 'editor')).status, 200);
  assert.equal((await give('ana', b.ana, 'luis', 'jefe')).status, 400);
  assert.equal((await api('luis', 'POST', `${b.luis}/columns`, { name: 'Nueva' })).status, 201);
  await sync('ana', 'eva');
  assert.equal((await boardOf('eva', b.eva)).views.share.role, 'editor');
  assert.ok((await boardOf('ana', b.ana)).board.columns.some((c) => c.name === 'Nueva'));
  const plain = await empty('ana', 'Sin permisos');
  await api('ana', 'POST', `${plain}/ext/share/start`, { folder });
  assert.equal((await api('ana', 'POST', `${plain}/ext/share/role`, { print: 'x', role: 'editor' })).status, 409);
});

test('what an editor did offline after losing the permission does not enter, and leaves their board too', async () => {
  const b = await three('Sin conexión');
  await give('ana', b.ana, 'luis', 'editor');
  await sync('luis');
  await api('luis', 'POST', `${b.luis}/cards`, { title: 'A tiempo' });
  await sync('ana', 'eva');
  // Lo último de Luis tarda en llegar a los demás: escribe sin saber que ya no puede.
  const file = path.join(folder, b.id, `journal-${(await boardOf('luis', b.luis)).views.share.node}.jsonl`);
  const arrived = fs.readFileSync(file);
  await api('luis', 'POST', `${b.luis}/cards`, { title: 'Tarde' });
  const all = fs.readFileSync(file);
  fs.writeFileSync(file, arrived);
  await give('ana', b.ana, 'luis', 'reader');
  fs.writeFileSync(file, all);
  await sync('luis', 'ana', 'eva', 'luis');
  for (const [who, url] of [['ana', b.ana], ['eva', b.eva], ['luis', b.luis]]) assert.deepEqual(await cardsOf(who, url), ['A tiempo', 'Una'], who);
  assert.equal((await boardOf('ana', b.ana)).views.share.signers.find((s) => s.by === 'luis').ignored, 1);
  await stop('luis');
  await start('luis', 'Luis');
  await sync('luis');
  assert.deepEqual(await cardsOf('luis', b.luis), ['A tiempo', 'Una']);
});

test('a reader who writes in the folder by hand gets nothing, not even by taking the time of another one', async () => {
  const b = await three('A mano');
  await give('ana', b.ana, 'luis', 'editor');
  await give('ana', b.ana, 'eva', 'reader');
  await sync('luis', 'eva');
  const { key, owner } = readCode(b.code);
  const box = boxOf(b.id, key, owner);
  const eva = identityOf(JSON.parse(fs.readFileSync(path.join(running.eva.dir, 'ext', 'share', 'identity.json'), 'utf8')));
  const dir = path.join(folder, b.id);
  const lines = fs.readdirSync(dir).filter((f) => f.startsWith('journal-')).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => box.open('journal', JSON.parse(l))));
  const own = lines.filter((e) => e.by === 'eva');
  const grant = lines.find((e) => e.grant?.by === 'eva');
  const bad = [{ op: 'set', kind: 'board', id: null, field: 'title', value: 'Falso' }, { op: 'delete', kind: 'card', id: 'T-1' }];
  const mine = `${new Date(now + 1000).toISOString()}/0000/${own[0].hlc.split('/')[2]}`;
  const forged = [
    signLine(b.id, { ...own[0], hlc: mine, ops: bad }, eva, own[0]),
    // Con la hora y el equipo de una línea buena, para que no cuente: la del permiso, y la del tablero entero.
    ...lines.filter((e) => e.by === 'ana').map((e) => signLine(b.id, { v: 0, hlc: e.hlc, by: 'ana', ops: [] }, eva, own[0])),
    { ...grant, grant: { ...grant.grant, role: 'owner' } },
    { ...grant, sig: `${grant.sig}=` },
    { v: 0, hlc: grant.hlc, by: 'ana', ops: bad },
    signLine(b.id, { v: 1, hlc: mine.replace('0000', '0001'), by: 'eva', ops: [], grant: { ...grant.grant, role: 'owner' } }, eva, own[0]),
  ];
  // Sin permisos en la caja: como escribiría una versión anterior.
  const plain = boxOf(b.id, key).seal('journal', { v: 1, hlc: mine, by: 'eva', ops: bad });
  fs.writeFileSync(path.join(dir, 'journal-0.jsonl'), [...forged.map((e) => box.seal('journal', e)), plain].map((x) => `${JSON.stringify(x)}\n`).join(''));
  // Un equipo que ya estaba en marcha y otro que lo lee todo desde el principio.
  await stop('luis');
  await start('luis', 'Luis');
  await sync('ana', 'luis', 'eva');
  for (const [who, url, role] of [['ana', b.ana, 'owner'], ['luis', b.luis, 'editor'], ['eva', b.eva, 'reader']]) {
    const { board, views } = await boardOf(who, url);
    assert.deepEqual([board.title, board.cards.map((c) => c.title), views.share.role], ['A mano', ['Una'], role], who);
  }
  assert.ok((await boardOf('ana', b.ana)).views.share.signers.some((s) => s.state === 'invalid'), 'and it shows');
});

test('sharing again with permissions leaves the board as it was, with another invitation', async () => {
  const ana = await empty('ana', 'De antes');
  await api('ana', 'POST', `${ana}/cards`, { title: 'Una' });
  const { id } = (await api('ana', 'POST', `${ana}/ext/share/start`, { folder })).body.share;
  const { code: old } = (await api('ana', 'GET', `${ana}/ext/share/invite`)).body;
  assert.equal((await api('ana', 'POST', `${ana}/ext/share/encrypt`, {})).status, 409);
  const { share } = (await api('ana', 'POST', `${ana}/ext/share/encrypt`, { roles: true })).body;
  assert.deepEqual([share.id === id, share.old], [false, id]);
  const { code } = (await api('ana', 'GET', `${ana}/ext/share/invite`)).body;
  assert.notEqual(readCode(code).key, readCode(old).key);
  const luis = await empty('luis', 'Nuevo');
  const without = codeOf(share.id, readCode(code).key, readCode(code).print);
  assert.equal((await api('luis', 'POST', `${luis}/ext/share/join`, { folder, invite: without })).status, 400, 'nobody enters as if it had no permissions');
  assert.equal((await api('luis', 'POST', `${luis}/ext/share/join`, { folder, invite: code })).status, 200);
  assert.deepEqual([await cardsOf('luis', luis), (await boardOf('luis', luis)).views.share.role], [['Una'], '']);
});

test('the computer of a reader writes nothing on its own', async () => {
  const b = await three('Solo');
  await give('ana', b.ana, 'eva', 'reader');
  await sync('eva');
  const { board } = await boardOf('ana', b.ana);
  await api('ana', 'PATCH', `${b.ana}/cards/T-1`, { column: board.columns.find((c) => c.role === 'done').id, version: board.cards[0].version });
  await sync('eva');
  now += 400 * 24 * 3600e3;
  const errors = [];
  const { error } = console;
  console.error = (...args) => errors.push(args.join(' '));
  await running.eva.server.runTasks();
  console.error = error;
  assert.equal((await boardOf('eva', b.eva)).board.cards[0].archived, false);
  assert.deepEqual(errors, []);
  await running.ana.server.runTasks();
  await sync('eva');
  assert.equal((await boardOf('eva', b.eva)).board.cards[0].archived, true, 'when the owner archives it, it arrives');
});

test('a computer without its key changes nothing, and only the invitation with permissions brings it back', async () => {
  const b = await three('Sin clave');
  await give('ana', b.ana, 'eva', 'reader');
  await sync('eva');
  await stop('eva');
  fs.rmSync(path.join(running.eva.dir, 'ext', 'share', b.id, 'key'));
  await start('eva', 'Eva');
  assert.equal((await boardOf('eva', b.eva)).views.share.locked, true);
  assert.equal((await api('eva', 'POST', `${b.eva}/cards`, { title: 'No' })).status, 403);
  const { key, print } = readCode(b.code);
  assert.equal((await api('eva', 'POST', `${b.eva}/ext/share/unlock`, { invite: codeOf(b.id, key, print) })).status, 409);
  assert.equal((await api('eva', 'POST', `${b.eva}/ext/share/unlock`, { invite: b.code })).status, 200);
  const { board, views } = await boardOf('eva', b.eva);
  assert.deepEqual([views.share.locked, views.share.role, board.cards.map((c) => c.title)], [false, 'reader', ['Una']]);
});

test('with only an epic shared, the rest of the board is still of each one', async () => {
  const ana = await empty('ana', 'Con épica');
  const epic = (await api('ana', 'POST', `${ana}/epics`, { title: 'Común' })).body.epic.id;
  await api('ana', 'POST', `${ana}/cards`, { title: 'De la épica', epic });
  await api('ana', 'POST', `${ana}/ext/share/start`, { folder, epic, roles: true });
  const { code } = (await api('ana', 'GET', `${ana}/ext/share/invite`)).body;
  const luis = await empty('luis', 'Mío');
  assert.equal((await api('luis', 'POST', `${luis}/ext/share/join`, { folder, invite: code })).status, 200);
  assert.equal((await api('luis', 'POST', `${luis}/cards`, { title: 'Suelta, solo mía' })).status, 201);
  assert.equal((await api('luis', 'POST', `${luis}/cards`, { title: 'No', epic })).status, 403);
  await sync('ana', 'luis');
  assert.deepEqual([await cardsOf('ana', ana), await cardsOf('luis', luis)], [['De la épica'], ['De la épica', 'Suelta, solo mía']]);
});

test('a reader still decides about their own computer: what to accept, and when to stop sharing', async () => {
  const b = await three('Su equipo');
  await give('ana', b.ana, 'eva', 'reader');
  await api('ana', 'PUT', `${b.ana}/extensions`, { ...(await boardOf('ana', b.ana)).board.extensions, github: { repo: 'ana/casa' } });
  await sync('ana', 'eva');
  const [pending] = (await boardOf('eva', b.eva)).views.share.pending;
  assert.equal(pending.name, 'github');
  assert.equal((await api('eva', 'POST', `${b.eva}/ext/share/accept`, { name: 'github', settings: pending.settings })).status, 200);
  assert.deepEqual((await boardOf('eva', b.eva)).board.extensions.github, { repo: 'ana/casa', onlyMe: true });
  // Aunque quiera cambiar el tablero de todos, no puede: ve lo que lee, sin que salga como un fallo de GitHub.
  const { extensions } = (await boardOf('eva', b.eva)).board;
  assert.equal((await api('eva', 'PUT', `${b.eva}/extensions`, { ...extensions, github: { repo: 'ana/casa' } })).status, 200);
  const read = await api('eva', 'POST', `${b.eva}/ext/github/sync`, {});
  assert.deepEqual([read.status, read.body.changes], [200, []]);
  const { views, board } = await boardOf('eva', b.eva);
  assert.deepEqual([views.github.error, views.github.links, board.cards[0].pulls], ['', { 'T-1': ['#3'] }, []]);
  assert.equal((await api('eva', 'POST', `${b.eva}/cards`, { title: 'No' })).status, 403);
  assert.equal((await api('eva', 'POST', `${b.eva}/ext/share/stop`, {})).status, 200);
  assert.equal((await api('eva', 'POST', `${b.eva}/cards`, { title: 'Ya sí' })).status, 201);
  await sync('ana');
  assert.deepEqual(await cardsOf('ana', b.ana), ['Una']);
});
