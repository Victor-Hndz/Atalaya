'use strict';
// Lo que llega de fuera, al azar: historias de un tablero compartido, apuntes mal hechos, permisos con trampas y ficheros para importar,
// sanos y estropeados. Cada fallo dice su semilla, y con ella sale siempre lo mismo. Cortas en cada cambio; antes de publicar,
// dev/prerelease.js las repite largas y con otras semillas (ATALAYA_LONG=1).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Rules = require('../core/rules.js');
const { createServer } = require('../core/server.js');
const J = require('../extensions/share/journal.js');
const { judge, can } = require('../extensions/share/roles.js');
const { boxOf } = require('../extensions/share/seal.js');
const { identityOf, linkOf, signLine, checkLine } = require('../extensions/share/sign.js');

const LONG = process.env.ATALAYA_LONG === '1';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-random-'));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

// Azar que se puede repetir. pick: uno de la lista; many: de 0 a max.
function dice(seed) {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const pick = (/** @type {any[]} */ list) => list[Math.floor(random() * list.length)];
  const many = (/** @type {number} */ max, /** @type {() => any} */ make) => Array.from({ length: Math.floor(random() * (max + 1)) }, make);
  const shuffle = (/** @type {any[]} */ list) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  return { random, pick, many, shuffle };
}
const seeds = (short, long, work) => {
  const from = LONG ? Date.now() % 1e6 : 0;
  for (let seed = from; seed < from + (LONG ? long : short); seed++) {
    try { work(seed, dice(seed)); } catch (cause) { throw new Error(`seed ${seed}`, { cause }); }
  }
};

// Un valor cualquiera, de los que no se esperan.
const odd = ({ pick }) => pick([null, undefined, true, 0, -1, 1.5, 1e300, 1e8, '', ' ', 'x', 'T-1', 'T-999999999', 'T-007', 'E-1', 'todo', '__proto__', 'constructor', 'toString', 'a\nb', '\u0000', '😀', '\ud800', '#abcdef',
  [], [null], [[]], ['x', 'x'], [1, 'a', null], {}, { a: 1 }, { id: 'x' }, { name: 'x' }, { name: 'x', ok: true }, { code: 'A', title: 'x' }, { id: 'todo', name: 'x', role: 'todo', color: '' }, { id: 'S', hours: -1 }, { length: 3 },
  JSON.parse('['.repeat(20) + ']'.repeat(20)), JSON.parse('['.repeat(60) + ']'.repeat(60)), '\n'.repeat(2000), '9999-12-31T23:59:59.999Z/9999/z', '2026-12-28']);

// Un tablero que se puede abrir y cambiar: cada tarjeta pasa las comprobaciones del núcleo y nada está repetido.
function sound(board) {
  for (const [list, key] of [[board.columns, 'id'], [board.cards, 'id'], [board.epics, 'id'], [board.catalogs.sizes, 'id'], ...board.epics.map((e) => [e.groups, 'code'])]) assert.equal(new Set(list.map((x) => x[key])).size, list.length, `repeated ${key}: ${JSON.stringify(list)}`);
  for (const f of ['types', 'validations']) assert.equal(new Set(board.catalogs[f]).size, board.catalogs[f].length, f);
  for (const [items, defaults] of [[board.cards, Rules.CARD_DEFAULTS], [board.epics, Rules.EPIC_DEFAULTS]]) {
    for (const item of items) {
      assert.ok(!('undefined' in item) && !('null' in item), 'no field without a name');
      for (const [f, value] of Object.entries(defaults)) assert.deepEqual([typeof item[f], Array.isArray(item[f])], [typeof value, Array.isArray(value)], `${item.id}.${f}`);
    }
  }
  for (const card of board.cards) {
    Rules.checkCard(board, card);
    Rules.cleanCard(card);
    assert.ok(Number.isFinite(card.order), `order of ${card.id}`);
    assert.match(card.id, /^T-\d{1,9}$/);
  }
  for (const epic of board.epics) Rules.cleanEpic(epic);
}
const filled = (board) => {
  const whole = { ...Rules.newBoard('x', 'es'), ...structuredClone(board) };
  whole.cards = whole.cards.map((c) => ({ ...structuredClone(Rules.CARD_DEFAULTS), ...c }));
  whole.epics = whole.epics.map((e) => ({ ...structuredClone(Rules.EPIC_DEFAULTS), ...e }));
  // Como share/server.js: sin columnas o catálogos en los diarios, valen los de aquí.
  J.repair(whole);
  return whole;
};

// Tres personas cambian y borran tarjetas y épicas, resuelven choques, y se leen unas a otras cuando toca. Devuelve todos los apuntes.
function randomHistory({ random, pick, many }) {
  const people = ['ana', 'luis', 'eva'].map((name) => ({ name, clock: J.newClock(), seen: /** @type {any[]} */ ([]) }));
  let ms = 1.8e12;
  const births = {};
  const write = (who, ops) => {
    const hlc = J.tick(who.clock, ms += Math.floor(random() * 50), `${who.name}-pc`);
    const { objects } = J.replay(who.seen);
    who.seen.push({
      v: J.FORMAT, hlc, by: who.name, person: { name: who.name, color: '#111111' }, next: { T: 50, E: 9 },
      ops: ops.map((op) => {
        const base = objects.get(J.objectKey(op.kind, op.id))?.clocks[op.field];
        return { ...op, ...(op.id && { born: (births[op.id] ??= `${hlc} ${op.id}`) }), ...(base && { base }) };
      }),
    });
  };
  const [ana] = people;
  const columns = [{ id: 'todo', name: 'Pendiente', role: 'todo', color: '' }, { id: 'done', name: 'Hecho', role: 'done', color: '' }];
  write(ana, [...J.diff('columns', null, null, columns), ...J.diff('catalogs', null, null, { types: ['a', 'b'], sizes: [{ id: 'S', hours: 2 }], validations: [] }), ...J.diff('board', null, null, { title: 'x', archiveAfterH: 24 })]);
  for (const id of ['E-1', 'E-2']) write(ana, J.diff('epic', id, null, { ...Rules.EPIC_DEFAULTS, id, title: id, groups: [{ code: 'A', title: 'a' }] }));
  for (const id of ['T-1', 'T-2', 'T-3', 'T-4', 'T-5', 'T-6']) write(ana, J.diff('card', id, null, { ...Rules.CARD_DEFAULTS, id, title: 't', description: 'uno\ndos\ntres', column: 'todo', order: 1, owners: ['ana'] }));
  for (const who of people.slice(1)) {
    who.seen = [...ana.seen];
    for (const entry of who.seen) J.observe(who.clock, entry.hlc);
  }
  const words = () => many(4, () => pick(['uno', 'dos', 'tres', '', 'otra cosa'])).join('\n');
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
    const { cards, epics } = J.materialize(J.replay(who.seen)).board;
    const epic = pick(epics);
    if (epic && random() < 0.2) {
      write(who, J.diff('epic', epic.id, epic, random() < 0.1 ? null : { ...epic, ...pick([{ title: `e${step}` }, { description: words() }, { groups: [{ code: pick(['A', 'B']), title: `g${step}` }] }, { archived: random() < 0.5 }]) }));
      continue;
    }
    const card = pick(cards);
    if (!card) continue;
    const clash = pick(Object.keys(card.conflicts));
    if (clash && random() < 0.5) {
      write(who, [clash === 'deleted' ? { op: 'resolve', kind: 'card', id: card.id, field: clash } : { op: 'set', kind: 'card', id: card.id, field: clash, value: pick(card.conflicts[clash].values).value, resolve: true }]);
      continue;
    }
    const others = cards.map((c) => c.id).filter((id) => id !== card.id);
    const change = pick([
      { title: `t${step}` }, { column: pick(['todo', 'done']) }, { tags: [pick(['x', 'y']), pick(['u', 'v'])] }, { owners: [pick(['ana', 'luis', 'eva'])] }, { parent: pick(['', ...others]) }, { priority: pick(['high', 'low']) },
      { description: words() }, { epic: pick(['', 'E-1', 'E-2']), group: pick(['', 'A', 'B']) }, { validations: many(3, () => ({ name: pick(['v', 'w', 'z']), ok: random() < 0.5 })) }, { dependsOn: others.slice(0, Math.floor(random() * 3)) },
      { type: pick(['', 'a', 'b']), size: pick(['', 'S']) }, { order: pick([1, 2, 2.5]) }, { estimateH: step }, { due: pick(['', '2027-01-14', '2027-01-15']) },
    ]);
    write(who, J.diff('card', card.id, card, random() < 0.06 ? null : { ...card, ...change }));
  }
  return [...new Set(people.flatMap((who) => who.seen))];
}

test('shared boards at random: the same board and the same marks in any order, and one that can be used', () => {
  let marks = 0;
  seeds(40, 3000, (seed, d) => {
    const entries = randomHistory(d);
    const { board } = J.materialize(J.replay(entries));
    const mixed = d.shuffle(entries);
    // Y con algunos repetidos, como cuando la carpeta los entrega dos veces.
    assert.deepEqual(J.materialize(J.replay([...mixed, ...mixed.slice(0, 9)])).board, board);
    sound(filled(board));
    for (const card of board.cards) {
      for (const [field, { values }] of Object.entries(card.conflicts).filter(([f]) => f !== 'deleted')) {
        marks++;
        assert.ok(values.length > 1, `${card.id}.${field}: a clash has at least two values`);
      }
    }
  });
  assert.ok(marks > 0, 'some of them did clash');
});

// Un apunte bueno con algo cambiado en cualquier sitio, u operaciones inventadas. Con ms, con un reloj suyo.
function spoil(d, entries, ms) {
  const { random, pick } = d;
  const entry = structuredClone(pick(entries));
  if (random() < 0.5) {
    const base = pick(entries.flatMap((x) => x.ops));
    entry.ops = Array.from({ length: 1 + Math.floor(random() * 4) }, () => ({
      ...structuredClone(base), op: pick(['set', 'set', 'set', 'add', 'remove', 'reorder', 'delete', 'resolve', odd(d)]), kind: pick([base.kind, base.kind, 'card', 'epic', 'columns', 'catalogs', 'board', 'extensions', 'ext:hours', 'ext:', null]),
      field: pick([...Object.keys(Rules.CARD_DEFAULTS), 'id', 'version', 'conflicts', 'columns', 'types', 'sizes', 'groups', 'color', 'completed', 'archiveAfterH', 'steps', 'workday', 'x', undefined, null]),
      value: pick([odd(d), [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }], [{ id: 'S', hours: 1 }, { id: 'S', hours: 2 }], [{ code: 'A', title: '' }, { code: 'A', title: '' }], ['v', 'v']]),
      ...(random() < 0.3 && { id: pick(['T-1', 'T-2', 'T-0', 'E-1', null, odd(d)]) }), ...(random() < 0.2 && { born: odd(d) }), ...(random() < 0.2 && { base: odd(d) }), ...(random() < 0.2 && { refs: pick([odd(d), { 'T-1': 'T-2' }]) }),
    }));
  } else {
    let at = entry;
    for (let depth = 0; depth < 5; depth++) {
      const key = pick(Object.keys(at));
      if (key === undefined) break;
      if (at[key] && typeof at[key] === 'object' && random() < 0.7) { at = at[key]; continue; }
      if (random() < 0.2) delete at[key];
      else at[key] = odd(d);
      break;
    }
  }
  if (random() < 0.2) entry.next = pick([odd(d), { T: odd(d), E: odd(d) }]);
  if (random() < 0.2) entry.person = pick([odd(d), { name: odd(d), color: odd(d) }]);
  if (ms) entry.hlc = `${new Date(ms).toISOString()}/0000/malo`;
  else if (random() < 0.3) entry.hlc = pick(['0000-01-01T00:00:00.000Z/0000/m', '2026-99-01T00:00:00.000Z/0000/m', '2027-01-15T08:00:00.000Z/9999/m', 5, 'x']);
  return entry;
}

test('lines made badly on purpose: the board is still the same everywhere, and it can be used', () => {
  seeds(60, 2500, (seed, d) => {
    const good = randomHistory(d);
    const lines = [...good, ...Array.from({ length: 12 }, () => spoil(d, good, 0))].map((x) => JSON.stringify(x) ?? 'null');
    const { entries } = J.parseLines(Buffer.from(`${lines.join('\n')}\n`));
    assert.ok(entries.length >= good.length);
    const { board } = J.materialize(J.replay(entries));
    assert.deepEqual(J.materialize(J.replay(d.shuffle(entries))).board, board);
    sound(filled(board));
  });
});

const quiet = async (work) => {
  const { error } = console;
  console.error = () => {};
  try { return await work(); } finally { console.error = error; }
};

test('a member who writes nonsense in the folder: the others open it, sync, change it and join it, and a permission leaves the nonsense out', { timeout: 600000 }, async () => {
  let clock = Date.now();
  const start = async (id) => {
    const dir = path.join(root, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ user: { id, name: id, color: '#cc3333' } }));
    const server = createServer(dir, { timers: false, home: dir, folders: async () => ({}), now: () => new Date(clock), services: { hostname: id, places: async () => [] } });
    await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
    const call = async (method, url, body) => {
      const res = await fetch(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}/api/${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      const found = await res.json();
      assert.ok(res.ok, `${method} ${url}: ${res.status} ${found.error}`);
      return found;
    };
    return { dir, server, call, close: () => new Promise((ok) => server.close(ok)) };
  };
  const strip = ({ version, updatedAt, updatedBy, ...item }) => item;
  const seen = ({ title, columns, catalogs, epics, cards, ext }) => ({ title, columns, catalogs, ext, epics: epics.map(strip), cards: cards.map(strip).sort((a, b) => (a.id < b.id ? -1 : 1)) });
  const from = LONG ? Date.now() % 1e6 : 0;
  await quiet(async () => {
    for (let seed = from; seed < from + (LONG ? 150 : 8); seed++) {
      const d = dice(seed);
      const roles = seed % 4 === 3;
      const [ana, luis] = [await start(`ana${seed}`), await start(`luis${seed}`)];
      const place = path.join(root, `folder${seed}`);
      fs.mkdirSync(place);
      try {
        const { board: { id } } = await ana.call('POST', 'boards', { title: 'x' });
        const url = `boards/${id}`;
        await ana.call('PUT', `${url}/extensions`, { share: {}, hours: {} });
        await ana.call('POST', `${url}/epics`, { title: 'E', groups: [{ code: 'A', title: 'a' }] });
        for (const title of ['a', 'b', 'c']) await ana.call('POST', `${url}/cards`, { title });
        const { share } = await ana.call('POST', `${url}/ext/share/start`, { folder: place, roles });
        const before = seen((await ana.call('GET', url)).board);
        const own = path.join(ana.dir, 'ext', 'share', share.id);
        const box = boxOf(share.id, fs.readFileSync(path.join(own, 'key'), 'utf8'), roles ? share.print : '');
        const good = J.parseLines(fs.readFileSync(path.join(own, fs.readdirSync(own).find((f) => f.startsWith('journal')) ?? ''))).entries;
        fs.writeFileSync(path.join(place, share.id, 'journal-malo.jsonl'), Array.from({ length: 15 }, () => `${JSON.stringify(box.seal('journal', JSON.parse(JSON.stringify(spoil(d, good, ++clock)))))}\n`).join(''));
        clock += 10;
        await ana.server.runTasks('share');
        const { board } = await ana.call('GET', url);
        sound(board);
        if (roles) assert.deepEqual(seen(board), before, 'without permission nothing comes in');
        await ana.call('POST', `${url}/cards`, { title: 'Otra' });
        for (const card of board.cards) await ana.call('PATCH', `${url}/cards/${card.id}`, { title: `${card.title}!`, version: card.version });
        const { board: { id: joined } } = await luis.call('POST', 'boards', { title: 'y' });
        await luis.call('PUT', `boards/${joined}/extensions`, { share: {} });
        await luis.call('POST', `boards/${joined}/ext/share/join`, { folder: place, invite: (await ana.call('GET', `${url}/ext/share/invite`)).code });
        await ana.server.runTasks('share');
        assert.deepEqual(seen((await luis.call('GET', `boards/${joined}`)).board), seen((await ana.call('GET', url)).board), 'both see the same');
      } catch (cause) {
        throw new Error(`seed ${seed}`, { cause });
      } finally {
        await Promise.all([ana.close(), luis.close()]);
      }
    }
  });
});

test('permissions at random: nobody gets more than theirs lets them, not even by cheating, and nothing allowed is lost', () => {
  const keys = ['ana', 'marta', 'luis', 'eva', 'bob'].map((name) => ({ ...identityOf(null), name }));
  seeds(25, 700, (seed, d) => {
    const { random, pick } = d;
    const people = keys.map((k) => ({ ...k, last: /** @type {any} */ (undefined), role: '', ever: new Set() }));
    const [ana] = people;
    ana.role = 'owner';
    ana.ever.add('owner');
    // allowed: lo que dice el permiso de ese momento; traps: lo escrito con trampas, y con qué permiso como mucho podría valer.
    const [lines, allowed, denied, traps] = [/** @type {any[]} */ ([]), new Set(), new Set(), new Map()];
    let clock = 0;
    const write = (me, more, { at = ++clock, last = me.last, keep = true } = {}) => {
      const entry = signLine('b', { v: 1, hlc: `${new Date(Date.UTC(2026, 11, 27) + at * 1000).toISOString()}/${String(lines.length).padStart(4, '0')}/${me.name}`, by: me.name, person: { name: me.name, color: '' }, next: { T: 1, E: 1 }, ops: [], ...more }, me, last);
      if (keep) me.last = entry;
      lines.push(entry);
      return entry;
    };
    const change = () => {
      const kind = pick(['card', 'epic', 'board', 'columns', 'ext:hours', 'extensions']);
      return { ops: [{ op: 'set', kind, id: { card: 'T-1', epic: 'E-1' }[kind] ?? null, field: 'title', value: `v${lines.length}` }] };
    };
    for (const me of people) write(me, {});
    for (let step = 0; step < 30; step++) {
      const me = pick(people);
      const what = random();
      if (what < 0.35) {
        const [to, role] = [pick(people), pick(['owner', 'editor', 'reader'])];
        write(me, { grant: { print: to.print, by: to.name, role, seen: { n: to.last.n, link: linkOf(to.last) } } });
        if (to !== ana && (me === ana || (me.role === 'owner' && role !== 'owner' && to.role !== 'owner'))) {
          to.role = role;
          to.ever.add(role);
        }
      } else if (what < 0.8) {
        // La fecha no cuenta: vale el permiso de su número de línea.
        const more = change();
        (can(me.role, more.ops[0].kind) ? allowed : denied).add(write(me, more, random() < 0.2 ? { at: random() * clock } : {}).hlc);
      } else {
        const own = lines.filter((x) => x.pub === me.pub);
        const how = pick(['branch', 'number', 'name', 'signature']);
        const more = change();
        const entry = how === 'branch' ? write(me, more, { at: random() * clock, last: pick(own), keep: false })
          : how === 'number' ? write(me, more, { last: { n: pick([0, 1, 5, 1e6]), sig: 'x' }, keep: false })
            : write(me, { ...more, ...(how === 'name' && { by: pick(people.filter((x) => x !== me)).name }) }, { keep: false });
        if (how === 'signature') entry.ops[0].value = 'otro';
        traps.set(entry.hlc, ['name', 'signature'].includes(how) ? new Set() : me.ever);
      }
    }
    const known = { owner: ana.print, check: (entry) => checkLine('b', entry) };
    const flat = ({ entries, members }) => [entries.map((e) => [e.hlc, e.ops]), [...members].sort()];
    const found = judge(lines, known);
    assert.deepEqual(flat(judge(d.shuffle(lines), known)), flat(found), 'the same in any order');
    for (const me of people) assert.equal(found.members.get(me.print)?.role ?? '', me.role, me.name);
    const kept = new Map(found.entries.filter((e) => e.ops.length).map((e) => [e.hlc, e.ops[0].kind]));
    for (const hlc of allowed) assert.ok(kept.has(hlc), `${hlc} was allowed`);
    for (const hlc of denied) assert.ok(!kept.has(hlc), `${hlc} was not allowed`);
    for (const [hlc, ever] of traps) assert.ok(!kept.has(hlc) || [...ever].some((role) => can(role, String(kept.get(hlc)))), `${hlc} is a trap`);
  });
});

// Un tablero inventado, con textos que parecen Markdown y nombres con comas, espacios y barras.
const SPECS = { card: { project: { type: 'text' }, prs: { type: 'list' }, points: { type: 'number' } }, epic: {} };
function randomBoard({ random, pick, many }) {
  const unique = (max, make) => [...new Set(many(max, make))];
  const line = () => [pick(['a', 'ñandú']), ...many(3, () => pick(['- [ ] T-9 x', '# t', '## Columns', '### E-3 z', '- id: x', '---', '- priority: low', 'x: y', 'a, b', '[x]', 'E-2', '#aabbcc', '{', '"', '\\', '😀', '1.5', 'yes', ':']))].join(' ');
  const name = () => pick(['a', 'C++', 'x y', 'a, b', 'c\\', 'd\\,', '-', '#1', ':', '[x]', 'É', 'Muy grande', 'T 3']);
  const text = () => many(5, () => pick([line(), '', `  ${line()}`, '- color: #aabbcc'])).join('\n');
  const board = Rules.newBoard(line(), 'es');
  Object.assign(board.catalogs, { types: unique(3, name), validations: unique(3, name), sizes: unique(3, name).map((id) => ({ id, hours: pick([0, 1.5, 8, 1e6]) })) });
  board.columns = ['todo', 'doing', 'done', 'c-1'].slice(0, 1 + Math.floor(random() * 4)).map((id, i) => ({ id, name: line(), role: ['todo', '', 'done', 'review'][i], color: pick(['', '#aabbcc']), ...(random() < 0.3 && { limit: 2 }) }));
  board.people = { ana: { name: 'Ana B', color: '#112233' }, 'Luis Gil': { name: line(), color: '#888888' } };
  for (const n of [1, 2, 3]) board.epics.push({ ...structuredClone(Rules.EPIC_DEFAULTS), id: `E-${n}`, version: 1, ...Rules.cleanEpic({ title: line(), description: text(), color: pick(['', '#123456']), groups: unique(2, name).map((code) => ({ code, title: line() })) }) });
  for (let n = 1; n <= 8; n++) {
    const epic = pick([undefined, ...board.epics]);
    board.cards.push({
      ...structuredClone(Rules.CARD_DEFAULTS), id: `T-${n}`, version: 1, createdAt: '2026-12-28T00:00:00.000Z', updatedAt: '', updatedBy: '', column: pick(board.columns).id, order: n, creator: 'ana',
      ...Rules.cleanCard({
        title: line(), description: text(), epic: epic?.id ?? '', group: pick(['', ...(epic?.groups ?? []).map((g) => g.code)]), priority: pick(['high', 'medium', 'low']), tags: unique(2, name), owners: unique(2, () => pick(['ana', 'Luis Gil'])),
        type: pick(['', ...board.catalogs.types]), size: pick(['', ...board.catalogs.sizes.map((s) => s.id)]), estimateH: pick([0, 0.5, 3]), due: pick(['', '2027-01-14']), validations: unique(2, name).map((v) => ({ name: v, ok: random() < 0.5 })), blocked: pick(['', line()]), paused: pick(['', line()]),
        parent: n > 1 && random() < 0.3 ? `T-${n - 1}` : '', dependsOn: n > 2 && random() < 0.3 ? ['T-1'] : [], archived: random() < 0.2, project: pick(['', line()]), prs: unique(2, name), points: pick([0, 2.5]),
      }, SPECS.card),
    });
  }
  board.next = { T: 9, E: 4 };
  Rules.syncEpics(board, []);
  return board;
}
const bring = (board, text, fresh = false) => Rules.mergeImport(board, Rules.parseImport(text, SPECS.card), 'ana', SPECS, undefined, fresh);
// Lo que viene de otro tablero no cambia nada de lo que había: solo añade.
const untouched = (next, board) => {
  for (const list of ['cards', 'epics', 'columns']) assert.deepEqual(next[list].slice(0, board[list].length), board[list], list);
  for (const list of ['types', 'sizes', 'validations']) assert.deepEqual(next.catalogs[list].slice(0, board.catalogs[list].length), board.catalogs[list], list);
};

test('a board at random, exported and imported, is the same one, in Markdown and in JSON', () => {
  seeds(150, 6000, (seed, d) => {
    const board = randomBoard(d);
    const parts = ({ columns, catalogs, people, epics, cards }, order) => ({ columns, catalogs, people, epics: epics.map(({ version, ...e }) => e), cards: cards.map(({ version, updatedAt, updatedBy, createdAt, doneAt, ...c }) => (order ? c : { ...c, order: 0 })).sort((a, b) => (a.id < b.id ? -1 : 1)) });
    for (const [text, exact] of /** @type {[string, boolean][]} */ ([[JSON.stringify(board), true], [Rules.toMarkdown(board, {}, SPECS.card), false]])) {
      const empty = { ...Rules.newBoard('vacío', 'es'), columns: [], catalogs: { types: [], sizes: [], validations: [] } };
      const { next, plan } = bring(empty, text);
      assert.deepEqual(plan.ignore.filter((x) => x.reason !== 'unchanged'), []);
      assert.deepEqual(parts(next, exact), parts(board, exact));
      assert.equal(Rules.parseImport(text, SPECS.card).title, board.title);
      const again = bring(board, text).plan;
      assert.deepEqual([again.create, again.change], [[], []], 'and on the same board it changes nothing');

      // En otro tablero entra todo como nuevo, con los mismos enlaces entre sí.
      const other = randomBoard(d);
      const { next: both, plan: added } = bring(other, text, true);
      untouched(both, other);
      assert.deepEqual(added.ignore.filter((x) => x.reason !== 'unchanged'), []);
      const from = new Map(added.create.map((x) => [x.id, x.from]));
      const back = (id) => (id ? from.get(id) ?? 'not from the file' : id);
      const links = (list, id) => list.map((c) => [id(c.id), id(c.epic), c.group, id(c.parent), c.dependsOn.map(id), c.title, c.description, c.tags, c.type, c.size]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      assert.deepEqual(links(both.cards.slice(other.cards.length), back), links(board.cards, (id) => id));
    }
  });
});

test('a damaged file is refused or what is wrong is said, never half read into a board that does not work', () => {
  let refused = 0;
  seeds(250, 12000, (seed, d) => {
    const { random, pick, many } = d;
    const board = randomBoard(d);
    let text;
    if (random() < 0.5) {
      for (let i = 0; i < 1 + random() * 4; i++) {
        let at = /** @type {any} */ (board);
        for (let depth = 0; depth < 6; depth++) {
          const key = pick(Object.keys(at));
          if (key === undefined) break;
          if (at[key] && typeof at[key] === 'object' && random() < 0.75) { at = at[key]; continue; }
          if (random() < 0.2) delete at[key];
          else at[key] = odd(d);
          break;
        }
      }
      text = JSON.stringify(board);
      if (random() < 0.2) text = text.slice(0, Math.floor(random() * text.length));
    } else {
      const lines = Rules.toMarkdown(board, {}, SPECS.card).split('\n');
      for (const at of many(8, () => Math.floor(random() * lines.length))) {
        lines[at] = pick([() => '', () => pick(lines), () => `  ${lines[at]}`, () => String(lines[at]).slice(1), () => String(lines[at]).replace(/:.*/, `: ${pick(['T-1', 'T-9', 'x', '-1', '1e999', 'yes, no', '[x', '\\', ','])}`)])() ?? '';
      }
      text = lines.join(pick(['\n', '\r\n', '\r']));
    }
    const target = pick([randomBoard(d), { ...Rules.newBoard('v', 'es'), columns: [] }]);
    const before = structuredClone(target);
    const started = process.cpuUsage();
    let next;
    try { ({ next } = bring(target, text)); } catch (e) {
      assert.equal(e.status, 400, e.stack);
      refused++;
    }
    const { user, system } = process.cpuUsage(started);
    assert.ok(user + system < 5e6, 'answered at once');
    assert.deepEqual(target, before, 'nothing is touched until it is applied');
    if (!next) return;
    sound(next);
    const fresh = bring(target, text, true).next;
    sound(fresh);
    untouched(fresh, target);
    for (const person of Object.values(next.people)) assert.ok(typeof person.name === 'string' && /^#[0-9a-f]{6}$/i.test(person.color));
    assert.ok(next.cards.every((c) => Number(c.id.slice(2)) < next.next.T), 'the next card will not repeat a number');
  });
  assert.ok(refused > 0);
});
