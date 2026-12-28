'use strict';
// Lo que pasa cuando algo va mal con los ficheros: una línea del historial a medias, un tablero roto, la copia del día, el programa que
// se para de golpe, varios escribiendo a la vez y tableros compartidos al azar. Las tres últimas son cortas en cada cambio; antes de publicar,
// dev/prerelease.js las repite largas (ATALAYA_LONG=1).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createServer } = require('../core/server.js');
const { HEADER, readKey } = require('../app/key.js');
const J = require('../extensions/share/journal.js');

const LONG = process.env.ATALAYA_LONG === '1';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-safety-'));
const servers = [];
after(async () => {
  await Promise.all(servers.map((server) => new Promise((ok) => server.close(ok))));
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const caller = (url, key = '') => async (method, route, body) => {
  const res = await fetch(`${url}/api/${route}`, { method, headers: { 'content-type': 'application/json', [HEADER]: key }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
async function open(dir, options = {}) {
  const server = createServer(dir, { timers: false, home: dir, folders: async () => ({}), ...options });
  servers.push(server);
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
  return Object.assign(caller(`http://127.0.0.1:${server.address().port}`), { server });
}
const boardFile = (dir, id) => path.join(dir, 'boards', `${id}.json`);
const historyOf = (dir, id) => path.join(dir, 'boards', `${id}.history.jsonl`);

test('a history line cut in half is skipped, and the next change does not get lost with it', async () => {
  const dir = path.join(root, 'line');
  const call = await open(dir);
  const { boards: [{ id }] } = (await call('GET', 'boards')).body;
  await call('PATCH', `boards/${id}`, { title: 'Uno' });
  fs.appendFileSync(historyOf(dir, id), '{"id":"x","at":"2026-');
  assert.equal((await call('PATCH', `boards/${id}`, { title: 'Dos' })).status, 200);
  assert.equal((await call('GET', `boards/${id}`)).status, 200);
  const { entries } = (await call('GET', `boards/${id}/history`)).body;
  assert.deepEqual(entries.map((e) => e.changes[0].after.title), ['Dos', 'Uno']);
  assert.equal((await call('POST', `boards/${id}/undo`, {})).status, 200);
  assert.equal((await call('GET', `boards/${id}`)).body.board.title, 'Uno');
  const { checks } = (await call('GET', 'app/diagnosis')).body;
  assert.deepEqual(checks.find((c) => c.id === 'dHistory').args, ['Uno', 1]);
});

test('a board that cannot be read does not stop the others, and the check-up gets it back whole', async () => {
  const dir = path.join(root, 'broken');
  let call = await open(dir);
  const { boards: [{ id }] } = (await call('GET', 'boards')).body;
  const { board } = (await call('POST', 'boards', { title: 'Obra' })).body;
  const { board: list } = (await call('POST', 'boards', { title: 'Lista' })).body;
  await call.server.runTasks();
  // Lo de después de la copia solo está en el historial.
  const { card } = (await call('POST', `boards/${board.id}/cards`, { title: 'Una' })).body;
  const { card: gone } = (await call('POST', `boards/${board.id}/cards`, { title: 'Borrada' })).body;
  await call('PATCH', `boards/${board.id}/cards/${card.id}`, { title: 'Una, cambiada', version: card.version });
  await call('DELETE', `boards/${board.id}/cards/${gone.id}`, { version: gone.version });
  const before = (await call('GET', `boards/${board.id}`)).body.board;
  const good = fs.readFileSync(boardFile(dir, board.id), 'utf8');
  const cut = good.slice(0, 200);
  fs.writeFileSync(boardFile(dir, board.id), cut);
  fs.writeFileSync(boardFile(dir, list.id), '[]');
  fs.rmSync(path.join(dir, 'backups', list.id), { recursive: true });

  call = await open(dir);
  const found = (await call('GET', 'boards')).body;
  assert.deepEqual(found.boards.map((b) => b.id), [id]);
  assert.deepEqual(new Set(found.unreadable.map((b) => b.title)), new Set(['Obra', list.id]));
  assert.equal(fs.readFileSync(boardFile(dir, board.id), 'utf8'), cut, 'its file stays as it was');
  const { checks } = (await call('GET', 'app/diagnosis')).body;
  assert.equal(checks.find((c) => c.id === 'dBoard').recover, board.id);
  assert.equal(checks.find((c) => c.id === 'dBoardAlone').recover, undefined);
  for (const wrong of [list.id, id, 'x', '..%2Fconfig']) assert.equal((await call('POST', `app/recover/${wrong}`, {})).status, 404, wrong);

  assert.deepEqual((await call('POST', `app/recover/${board.id}`, {})).body, { id: board.id, title: 'Obra' });
  for (const from of [call, await open(dir)]) {
    const { board: back } = (await from('GET', `boards/${board.id}`)).body;
    assert.deepEqual([back.title, back.cards, back.next], ['Obra', before.cards, before.next], 'with what was done after the copy');
  }
  assert.deepEqual((await call('GET', 'boards')).body.unreadable.map((b) => b.id), [list.id]);
  assert.equal((await call('POST', `app/recover/${board.id}`, {})).status, 404, 'only once');
  const [kept] = fs.readdirSync(path.join(dir, 'deleted'));
  assert.equal(fs.readFileSync(path.join(dir, 'deleted', kept), 'utf8'), cut, 'the damaged one is kept');
});

test('a damaged copy is not used: the one before is, and a history that does not fit is left aside', async () => {
  const dir = path.join(root, 'broken-copy');
  let day = 1;
  const now = () => new Date(2026, 11, day, 12);
  let call = await open(dir, { now });
  const { boards: [{ id }] } = (await call('GET', 'boards')).body;
  await call('POST', `boards/${id}/cards`, { title: 'Una' });
  await call.server.runTasks();
  day = 2;
  await call('PATCH', `boards/${id}`, { title: 'Otro' });
  await call.server.runTasks();
  fs.writeFileSync(path.join(dir, 'backups', id, '2026-12-02.json'), '{"id":');
  fs.writeFileSync(path.join(dir, 'backups', id, '2026-12-03.json'), JSON.stringify({ id }));
  fs.writeFileSync(path.join(dir, 'backups', id, '2026-12-04.json'), JSON.stringify({ id: 'otro', columns: [], cards: [] }));
  fs.writeFileSync(boardFile(dir, id), '');
  const lost = { id: 'x', at: now().toISOString(), by: 'x', changes: [{ kind: 'card', id: 'T-1', before: null, after: { id: 'T-1', title: 'Rota', column: 'no-existe' } }] };
  fs.appendFileSync(historyOf(dir, id), `${JSON.stringify(lost)}\n`);
  call = await open(dir, { now });
  assert.equal((await call('POST', `app/recover/${id}`, {})).status, 200);
  const { board } = (await call('GET', `boards/${id}`)).body;
  assert.deepEqual(board.cards.map((c) => c.title), ['Una']);
});

test('each board that changes gets one copy a day, the last seven are kept, and it can be turned off', async () => {
  const dir = path.join(root, 'copies');
  let day = 1;
  const call = await open(dir, { now: () => new Date(2026, 11, day, 12) });
  const { boards: [{ id }] } = (await call('GET', 'boards')).body;
  const copies = () => fs.readdirSync(path.join(dir, 'backups', id));
  await call.server.runTasks();
  await call('PATCH', `boards/${id}`, { title: 'El mismo día' });
  await call.server.runTasks();
  assert.deepEqual(copies(), ['2026-12-01.json'], 'one a day');
  for (day = 2; day <= 4; day++) await call.server.runTasks();
  assert.deepEqual(copies(), ['2026-12-01.json', '2026-12-02.json'], 'none without changes');
  for (day = 5; day <= 12; day++) {
    await call('PATCH', `boards/${id}`, { title: `Día ${day}` });
    await call.server.runTasks();
  }
  assert.deepEqual(copies(), [6, 7, 8, 9, 10, 11, 12].map((d) => `2026-12-${String(d).padStart(2, '0')}.json`));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'backups', id, '2026-12-06.json'), 'utf8')).title, 'Día 6');
  await call('PATCH', 'prefs', { prefs: { copies: false } });
  await call('PATCH', `boards/${id}`, { title: 'Sin copia' });
  await call.server.runTasks();
  assert.equal(copies().length, 7);
  assert.ok(!copies().includes('2026-12-13.json'));
});

// El servidor de verdad, en su proceso, para poder matarlo.
async function start(dir) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'core', 'server.js'), '--port', '0', '--data', dir], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: root, USERPROFILE: root } });
  let said = '';
  child.stderr.on('data', (text) => { said += text; });
  const exited = new Promise((ok) => child.on('exit', ok));
  const url = await Promise.race([exited.then(() => ''), new Promise((ok) => child.stdout.on('data', (text) => {
    const found = /http:\/\/127\.0\.0\.1:\d+/.exec(said += text);
    if (found) ok(found[0]);
  }))]);
  assert.ok(url, `it starts: ${said}`);
  return Object.assign(caller(String(url), readKey(dir)), { kill: () => { child.kill('SIGKILL'); return exited; } });
}

test('a server killed while it writes loses no confirmed change', { timeout: 120000 }, async () => {
  const dir = path.join(root, 'killed');
  // La última versión confirmada. Un corte entre el tablero y el historial deja en el tablero un cambio sin confirmar: ese no cuenta.
  let confirmed = 0;
  for (let round = 0; round < (LONG ? 40 : 3); round++) {
    const call = await start(dir);
    const { boards: [{ id }] } = (await call('GET', 'boards')).body;
    let card = (await call('GET', `boards/${id}`)).body.board.cards[0] ?? (await call('POST', `boards/${id}/cards`, { title: 'La de siempre' })).body.card;
    let dead = false;
    const writing = (async () => {
      for (let i = 0; !dead; i++) {
        const res = await call('PATCH', `boards/${id}/cards/${card.id}`, { title: `${round}-${i}`, version: card.version }).catch(() => null);
        if (!res) return;
        assert.equal(res.status, 200);
        card = res.body.card;
        confirmed = card.version;
      }
    })();
    await new Promise((ok) => setTimeout(ok, 100 + round * 7));
    await call.kill();
    dead = true;
    await writing;
    const saved = JSON.parse(fs.readFileSync(boardFile(dir, id), 'utf8')).cards[0];
    assert.ok(saved.version >= confirmed, `version ${confirmed} was confirmed and ${saved.version} is there`);
    const last = fs.readFileSync(historyOf(dir, id), 'utf8').split('\n').filter((line) => line.endsWith('}')).map((line) => JSON.parse(line)).at(-1);
    assert.ok(last.changes[0].after.version >= confirmed, 'and the history has it too');
  }
  assert.ok(confirmed > 0);
});

test('several writing on the same card at once: none treads on another', async () => {
  const call = await open(path.join(root, 'crowd'));
  const { boards: [{ id }] } = (await call('GET', 'boards')).body;
  await call('POST', `boards/${id}/cards`, { title: 'La de todos', estimateH: 0 });
  const [people, times] = LONG ? [8, 100] : [4, 15];
  let refused = 0;
  await Promise.all(Array.from({ length: people }, async () => {
    for (let done = 0; done < times;) {
      const card = (await call('GET', `boards/${id}`)).body.board.cards[0];
      const { status } = await call('PATCH', `boards/${id}/cards/${card.id}`, { estimateH: card.estimateH + 1, version: card.version });
      assert.ok([200, 409].includes(status));
      if (status === 200) done++;
      else refused++;
    }
  }));
  assert.equal((await call('GET', `boards/${id}`)).body.board.cards[0].estimateH, people * times);
  assert.ok(refused > 0, 'they did clash');
});

// Azar que se puede repetir: con la semilla que dice el fallo sale la misma historia.
function dice(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// Tres personas cambian y borran tarjetas, y se leen unas a otras cuando toca. Devuelve todos los apuntes.
function randomHistory(random) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const people = ['ana', 'luis', 'eva'].map((name) => ({ name, clock: J.newClock(), seen: /** @type {any[]} */ ([]) }));
  let ms = 1.8e12;
  const write = (who, ops, born) => {
    const hlc = J.tick(who.clock, ms += Math.floor(random() * 50), `${who.name}-pc`);
    who.seen.push({ v: J.FORMAT, hlc, by: who.name, person: { name: who.name, color: '#111111' }, next: { T: 50, E: 9 }, ops: ops.map((op) => (born === undefined ? op : { ...op, born: born || hlc })) });
    return hlc;
  };
  const [ana] = people;
  const columns = [{ id: 'todo', name: 'Pendiente', role: 'todo', color: '' }, { id: 'done', name: 'Hecho', role: 'done', color: '' }];
  write(ana, [...J.diff('columns', null, null, columns), ...J.diff('catalogs', null, null, { types: [], sizes: [], validations: [] }), ...J.diff('board', null, null, { title: 'x', archiveAfterH: 24 })]);
  const births = {};
  for (const id of ['T-1', 'T-2', 'T-3', 'T-4', 'T-5', 'T-6']) {
    births[id] = write(ana, J.diff('card', id, null, { id, title: 't', description: '', column: 'todo', order: 1, epic: '', group: '', parent: '', priority: 'medium', tags: [], dependsOn: [], owners: ['ana'], validations: [], archived: false }), '');
  }
  for (const who of people.slice(1)) {
    who.seen = [...ana.seen];
    for (const entry of who.seen) J.observe(who.clock, entry.hlc);
  }
  for (let step = 0; step < 40; step++) {
    const who = pick(people);
    if (random() < 0.25) {
      for (const entry of pick(people).seen) {
        if (who.seen.includes(entry)) continue;
        who.seen.push(entry);
        J.observe(who.clock, entry.hlc);
      }
      continue;
    }
    const { cards } = J.materialize(J.replay(who.seen)).board;
    const card = pick(cards);
    if (!card) continue;
    const others = cards.map((c) => c.id).filter((id) => id !== card.id);
    const change = pick([{ title: `t${step}` }, { column: pick(['todo', 'done']) }, { tags: [pick(['x', 'y']), pick(['u', 'v'])] }, { owners: [pick(['ana', 'luis', 'eva'])] }, { parent: pick(['', ...others]) }, { priority: pick(['high', 'low']) }]);
    write(who, J.diff('card', card.id, card, random() < 0.06 ? null : { ...card, ...change }), births[card.id]);
  }
  return [...new Set(people.flatMap((who) => who.seen))];
}

test('shared boards at random: the same board in any order, with no card lost in a loop', () => {
  const from = LONG ? Date.now() % 1e6 : 0;
  for (let seed = from; seed < from + (LONG ? 3000 : 80); seed++) {
    const random = dice(seed);
    const entries = randomHistory(random);
    const { board } = J.materialize(J.replay(entries));
    const mixed = entries.map((entry) => [random(), entry]).sort((a, b) => a[0] - b[0]).map(([, entry]) => entry);
    // Y con algunos repetidos, como cuando la carpeta los entrega dos veces.
    assert.deepEqual(J.materialize(J.replay([...mixed, ...mixed.slice(0, 9)])).board, board, `seed ${seed}`);
    const parents = new Map(board.cards.map((c) => [c.id, c.parent]));
    for (const card of board.cards) {
      let up = card.id;
      for (let hops = 0; up; hops++) {
        assert.ok(parents.has(up) && hops <= parents.size, `seed ${seed}: the parents of ${card.id}`);
        up = parents.get(up);
      }
    }
  }
});
