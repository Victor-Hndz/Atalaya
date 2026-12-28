'use strict';
// node --test extensions/hours/
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../core/server.js');
const { api: hours } = require('./server.js');

const DOING = new Set(['doing']);
// Horas locales: la jornada se mide con la hora del equipo.
const local = (day, hour, min = 0) => new Date(2026, 11, day, hour, min);
const card = (steps, adjustH = 0) => ({ steps: steps.map(([column, at]) => ({ column, at: at.toISOString() })), adjustH });

test('the clock adds the spells in the doing column, the open one until now', () => {
  const c = card([['todo', local(7, 9)], ['doing', local(7, 9)], ['review', local(7, 11)], ['doing', local(7, 12)]]);
  assert.equal(hours.spentHours(c, local(7, 13, 30), hours.defaultWorkday(), DOING), 3.5);
});

test('the manual adjustment adds to the clock', () => {
  assert.equal(hours.spentHours(card([['todo', local(7, 9)]], 1.25), local(7, 13), hours.defaultWorkday(), DOING), 1.25);
});

test('the clock only counts inside the workday: no nights, weekends, vacations or holidays', () => {
  const workday = hours.normalizeWorkday({ vacations: [{ from: '2026-12-09', to: '2026-12-09' }], holidays: [{ date: '2026-12-08', reason: 'Inmaculada' }] }, hours.defaultWorkday());
  // Viernes 4 a las 16:00 hasta el jueves 10 a las 9:30: viernes 1 h, lunes 8 h (las de su jornada aunque la ventana sea de 9),
  // martes festivo, miércoles de vacaciones y jueves 1,5 h.
  assert.equal(hours.spentHours(card([['doing', local(4, 16)]]), local(10, 9, 30), workday, DOING), 10.5);
});

test('a special workday shortens the end to start + hours', () => {
  const workday = hours.normalizeWorkday({ special: [{ from: '12-01', to: '12-31', hours: { monday: 7 } }] }, hours.defaultWorkday());
  assert.equal(hours.spentHours(card([['doing', local(7, 8)]]), local(7, 20), workday, DOING), 7);
});

test('a workday or steps that come broken from another computer neither stop the board nor keep it busy for centuries', () => {
  const started = Date.now();
  const board = { columns: [{ id: 'd', role: 'doing' }], cards: [{ id: 'T-1', column: 'd', steps: [{}, null, { column: 'd', at: '-200000-01-01T00:00:00Z' }, { column: 'd', at: 'x' }] }] };
  // De un lado a otro del calendario, miles de veces: cada ida son 26 años de días.
  board.cards.push({ id: 'T-2', column: 'd', steps: Array.from({ length: 4000 }, (_, i) => ({ column: 'd', at: i % 2 ? '2026-12-21T08:00:00Z' : '2000-02-01T08:00:00Z' })) });
  for (const workday of [{ days: null }, { days: { mon: { start: 5 } } }, 'x', { vacations: 3 }, { holidays: Array(200000).fill({ date: '2001-01-01' }) }]) {
    const ctx = { board, config: {}, name: 'hours', user: { id: 'a' }, data: () => ({ workday }), now: () => new Date('2026-12-21T10:00:00Z') };
    assert.ok(require('./server.js').view(ctx));
  }
  assert.ok(Date.now() - started < 10000);
});

test('default workday: Monday to Friday 8:00 to 17:00 with one hour of break, no weekend', () => {
  const base = hours.defaultWorkday();
  assert.deepEqual(base.days.monday, { start: '08:00', end: '17:00', breakMin: 60, hours: 8 });
  assert.deepEqual(base.days.saturday, { start: '', end: '', breakMin: 0, hours: 0 });
  assert.equal(base.weeklyH, 40);
});

test('normalizeWorkday takes the hours from start, end and break, and the weekly hours from their sum', () => {
  const days = { friday: { start: '08:00', end: '14:00', breakMin: 0 } };
  for (const d of ['monday', 'tuesday', 'wednesday', 'thursday']) days[d] = { start: '08:00', end: '17:30', breakMin: 60 };
  const w = hours.normalizeWorkday({ days }, hours.defaultWorkday());
  assert.equal(w.days.monday.hours, 8.5);
  assert.equal(w.days.friday.hours, 6);
  assert.equal(w.weeklyH, 40);
  assert.deepEqual(hours.normalizeWorkday({ days: { monday: { start: '', end: '' } } }, w).days.monday, { start: '', end: '', breakMin: 0, hours: 0 });
  // Con horas y sin pausa, la pausa es lo que sobra de la ventana.
  assert.equal(hours.normalizeWorkday({ days: { monday: { start: '08:00', end: '17:30', hours: 8.5 } } }, hours.defaultWorkday()).days.monday.breakMin, 60);
});

test('normalizeWorkday checks hours, breaks, dates and ranges', () => {
  const base = hours.defaultWorkday();
  assert.throws(() => hours.normalizeWorkday({ days: { monday: { start: '25:00', end: '17:00' } } }, base), /time/);
  assert.throws(() => hours.normalizeWorkday({ days: { monday: { start: '17:00', end: '08:00' } } }, base), /end/);
  assert.throws(() => hours.normalizeWorkday({ days: { monday: { start: '08:00', end: '09:00', breakMin: 60 } } }, base), /break/);
  assert.throws(() => hours.normalizeWorkday({ days: { holiday: {} } }, base), /day/);
  assert.throws(() => hours.normalizeWorkday({ vacations: [{ from: '2026-12-10', to: '2026-12-01' }] }, base), /vacation/);
  assert.throws(() => hours.normalizeWorkday({ holidays: [{ date: '8/12' }] }, base), /date/);
  for (const list of ['vacations', 'holidays', 'special']) assert.throws(() => hours.normalizeWorkday({ [list]: [null] }, base), { status: 400, message: `${list}: each one has to be an object` });
  assert.throws(() => hours.normalizeWorkday({ days: { monday: null } }, base), { status: 400 });
});

test('today says the workday of a day or why there is none', () => {
  const w = hours.normalizeWorkday({ vacations: [{ from: '2026-12-09', to: '2026-12-09' }], holidays: [{ date: '2026-12-08', reason: 'Inmaculada' }] }, hours.defaultWorkday());
  assert.deepEqual(hours.today(w, local(7, 12)), { date: '2026-12-07', working: true, start: '08:00', end: '17:00', hours: 8 });
  assert.deepEqual(hours.today(w, local(8, 12)), { date: '2026-12-08', working: false, reason: 'holiday', note: 'Inmaculada' });
  assert.deepEqual(hours.today(w, local(9, 12)), { date: '2026-12-09', working: false, reason: 'vacation', note: '' });
  assert.deepEqual(hours.today(w, local(12, 12)), { date: '2026-12-12', working: false, reason: 'none', note: '' });
});

// Por HTTP, con el reloj del servidor fijado.
let dataDir;
let server;
let base;
let boardId;
let review;
let clock = local(4, 10);

async function call(method, url, body) {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const boardUrl = (rest = '') => `/api/boards/${boardId}${rest}`;
const move = async (id, column, at) => {
  clock = at;
  const current = (await call('GET', boardUrl())).body.board.cards.find((c) => c.id === id);
  return call('PATCH', boardUrl(`/cards/${id}`), { column, version: current.version });
};

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-hours-'));
  server = createServer(dataDir, { timers: false, now: () => clock, services: { fetch: async (url) => festivos(url) } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  boardId = (await call('POST', '/api/boards', { title: 'Horas', lang: 'es' })).body.board.id;
  review = (await call('POST', boardUrl('/columns'), { name: 'Revisar', role: 'review', index: 2 })).body.column.id;
  assert.equal((await call('PUT', boardUrl('/extensions'), { hours: {} })).status, 200);
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('each column change of a card is a step with its time, in the same write; no change, no step', async () => {
  clock = local(4, 10);
  const { card: created } = (await call('POST', boardUrl('/cards'), { title: 'a' })).body;
  assert.deepEqual(created.steps, [{ column: 'todo', at: local(4, 10).toISOString() }]);
  const { card: moved } = (await move(created.id, 'doing', local(7, 9))).body;
  assert.deepEqual(moved.steps.at(-1), { column: 'doing', at: local(7, 9).toISOString() });
  const { card: same } = (await call('PATCH', boardUrl(`/cards/${created.id}`), { description: 'x', version: moved.version })).body;
  assert.equal(same.steps.length, 2);
  assert.equal(created.adjustH, 0);
  await move(created.id, 'todo', local(7, 10));
});

test('the clock stops while the card is paused, and a pause is not a column change in the summary', async () => {
  clock = local(4, 10);
  const { card: c } = (await call('POST', boardUrl('/cards'), { title: 'pausa' })).body;
  let now = (await move(c.id, 'doing', local(21, 9))).body.card;
  const pause = async (paused, at) => {
    clock = at;
    now = (await call('PATCH', boardUrl(`/cards/${c.id}`), { paused, version: now.version })).body.card;
  };
  await pause('el proveedor', local(21, 10));
  assert.deepEqual(now.steps.at(-1), { column: 'doing', at: local(21, 10).toISOString(), paused: true });
  await pause('otro motivo', local(21, 11));
  assert.equal(now.steps.length, 3, 'only the reason changed');
  await pause('', local(21, 14));
  clock = local(21, 15);
  const recap = (await call('GET', boardUrl('/recap?from=2026-12-21'))).body;
  assert.equal(recap.extensions.hours.cards.find((x) => x.id === c.id).hours, 2, 'also in the summary of the board');
  assert.equal(recap.cards.find((x) => x.id === c.id).to, 'En curso');
  const day = (await call('GET', boardUrl('/ext/hours/summary?from=2026-12-21&to=2026-12-21'))).body;
  const mine = day.cards.find((x) => x.id === c.id);
  assert.deepEqual([mine.hours, mine.steps.map((s) => s.column)], [2, ['doing']]);
});

test('the clock starts for the cards already in progress when it is turned on, and the time it is off does not count', async () => {
  clock = local(21, 9);
  const url = `/api/boards/${(await call('POST', '/api/boards', { title: 'A medias', lang: 'es' })).body.board.id}`;
  const get = async () => (await call('GET', url)).body;
  const change = async (id, fields) => call('PATCH', `${url}/cards/${id}`, { ...fields, version: (await get()).board.cards.find((c) => c.id === id).version });
  const turn = (on) => (on ? call('PATCH', `${url}/extensions/hours`, { settings: {} }) : call('DELETE', `${url}/extensions/hours`));
  const spent = async () => Object.values((await get()).views.hours.spentH);
  for (const fields of [{ title: 'ya en curso', column: 'doing' }, { title: 'entra después', column: 'todo' }, { title: 'en pausa', column: 'doing', paused: 'x' }, { title: 'sin empezar', column: 'todo' }]) await call('POST', `${url}/cards`, fields);
  assert.equal((await turn(true)).status, 200);
  await change('T-2', { column: 'doing' });
  clock = local(21, 13);
  assert.deepEqual(await spent(), [4, 4, 0, 0]);
  assert.deepEqual((await get()).board.cards[3].steps, [], 'one that is not in progress does not change');

  await turn(false);
  clock = local(21, 15);
  await change('T-2', { column: 'done' });
  await change('T-3', { paused: '' });
  clock = local(21, 16);
  await turn(true);
  clock = local(21, 17);
  assert.deepEqual(await spent(), [5, 4, 1, 0]);
  const { cards } = (await call('GET', `${url}/ext/hours/summary?from=2026-12-21&to=2026-12-21`)).body;
  assert.deepEqual(cards.map((c) => [c.id, c.steps.map((s) => s.column)]), [['T-1', ['doing']], ['T-2', ['doing', 'done']], ['T-3', ['doing']]], 'turning it off is not a column change');

  // Apagarla y deshacerlo es no haberla apagado.
  clock = local(22, 9);
  await turn(false);
  clock = local(22, 10);
  assert.equal((await call('POST', `${url}/undo`, {})).status, 200);
  clock = local(22, 11);
  assert.deepEqual(await spent(), [8, 4, 4, 0]);
});

test('summary of a period: clock hours of each card in those days, its steps, done and blocked cards', async () => {
  clock = local(4, 10);
  const a = (await call('POST', boardUrl('/cards'), { title: 'resumen a' })).body.card;
  await move(a.id, 'doing', local(14, 9));
  await move(a.id, review, local(14, 11));
  clock = local(14, 12);
  const b = (await call('POST', boardUrl('/cards'), { title: 'resumen b', blocked: 'waiting for the OK' })).body.card;
  await move(b.id, 'doing', local(15, 9));
  await move(b.id, 'done', local(15, 10));
  clock = local(16, 12);
  const monday = (await call('GET', boardUrl('/ext/hours/summary?from=2026-12-14&to=2026-12-14'))).body;
  assert.equal(monday.hours, 2);
  const mine = monday.cards.filter((c) => [a.id, b.id].includes(c.id));
  assert.deepEqual(mine.map((c) => [c.id, c.hours, c.steps.map((s) => s.column).join(',')]), [[a.id, 2, `doing,${review}`], [b.id, 0, 'todo']]);
  const week = (await call('GET', boardUrl('/ext/hours/summary?from=2026-12-14&to=2026-12-20'))).body;
  assert.equal(week.hours, 3);
  assert.deepEqual(week.done, [b.id]);
  assert.deepEqual(week.blocked.map((x) => x.id), [b.id]);
  assert.deepEqual((await call('GET', boardUrl('/ext/hours/summary?from=2026-12-01&to=2026-12-03'))).body.cards, []);
  assert.equal((await call('GET', boardUrl('/ext/hours/summary?from=7/12&to=2026-12-07'))).status, 400);
});

test('spentH corrects the hours with an adjustment, even subtracting', async () => {
  clock = local(21, 9);
  const c = (await call('POST', boardUrl('/cards'), { title: 'corregir' })).body.card;
  await move(c.id, 'doing', local(21, 9));
  clock = local(21, 13);
  const current = (await call('GET', boardUrl())).body.board.cards.find((x) => x.id === c.id);
  const { card: fixed } = (await call('PATCH', boardUrl(`/cards/${c.id}`), { spentH: 1.5, version: current.version })).body;
  assert.equal(fixed.adjustH, -2.5);
  assert.equal(fixed.spentH, undefined);
  assert.equal((await call('GET', boardUrl())).body.views.hours.spentH[c.id], 1.5);
  assert.equal((await call('PATCH', boardUrl(`/cards/${c.id}`), { spentH: -1 })).status, 400);
  assert.equal((await call('POST', boardUrl('/cards'), { title: 'y', spentH: 2 })).body.card.adjustH, 2);
});

test('the board view has today, the week clock and the spent hours; the workday is edited with PUT', async () => {
  clock = local(21, 12);
  const { views } = (await call('GET', boardUrl())).body;
  assert.equal(typeof views.hours.today.working, 'boolean');
  assert.equal(views.hours.week.from, '2026-12-21');
  assert.equal(typeof views.hours.week.clockH, 'number');
  assert.equal((await call('PUT', boardUrl('/ext/hours/workday'), { days: { friday: { start: '08:00', end: '14:00', breakMin: 0 } } })).status, 200);
  assert.equal((await call('PUT', boardUrl('/ext/hours/workday'), { holidays: [{ date: 'tomorrow' }] })).status, 400);
  const { board } = (await call('GET', boardUrl())).body;
  assert.equal(board.ext.hours.workday.weeklyH, 38);
  // Cambiar la jornada es un cambio del usuario: se deshace.
  assert.equal((await call('POST', boardUrl('/undo'))).status, 200);
  assert.equal((await call('GET', boardUrl())).body.board.ext.hours.workday?.weeklyH ?? 40, 40);
});

// Lo que contesta festivos.io en cada test: nunca se llama al de verdad.
let festivos = () => new Response('', { status: 404 });
const day = (date, es, level, more = {}) => ({ date, name: { es }, level, ...more });

test('the holidays of a town: from today to the end of next year, saying what is missing', async () => {
  clock = local(21, 12);
  const asked = [];
  const years = {
    2026: [day('2026-12-08', 'Inmaculada', 'national'), day('2026-12-25', 'Navidad', 'national'), day('2026-12-26', 'Sant Esteve', 'regional')],
    2027: [day('2027-05-15', 'San Isidro', 'local', { localities: ['Centro'] }), { date: '2027-06-24', name: { ca: 'Sant Joan' }, level: 'regional' }, day('ayer', 'x', 'local')],
  };
  festivos = (url) => {
    asked.push(url);
    return Response.json({ holidays: years[/v1\/(\d+)/.exec(url)[1]] });
  };
  const found = (await call('GET', boardUrl('/ext/hours/holidays?town=28079'))).body;
  assert.deepEqual(asked, ['https://festivos.io/v1/2026/municipio/28079.json', 'https://festivos.io/v1/2027/municipio/28079.json']);
  assert.deepEqual(found.holidays.map((h) => [h.date, h.reason, h.level]), [
    ['2026-12-25', 'Navidad', 'national'], ['2026-12-26', 'Sant Esteve', 'regional'], ['2027-05-15', 'San Isidro (Centro)', 'local'], ['2027-06-24', 'Sant Joan', 'regional'],
  ]);
  assert.deepEqual([found.noLocal, found.missing], [[2026], []]);

  // Un año sin publicar no estropea el otro; ninguno, sin conexión o un código raro, sí se dicen.
  festivos = (url) => (url.includes('/2026/') ? Response.json({ holidays: years[2026] }) : new Response('', { status: 404 }));
  assert.deepEqual((await call('GET', boardUrl('/ext/hours/holidays?town=28079'))).body.missing, [2027]);
  festivos = () => new Response('', { status: 404 });
  assert.equal((await call('GET', boardUrl('/ext/hours/holidays?town=99999'))).status, 404);
  festivos = () => { throw new TypeError('fetch failed'); };
  assert.equal((await call('GET', boardUrl('/ext/hours/holidays?town=28079'))).status, 502);
  assert.equal((await call('GET', boardUrl('/ext/hours/holidays?town=../x'))).status, 400);
});

test('the towns come by province, in alphabetical order; a filled in holiday keeps its mark', async () => {
  const town = (ine, name, province) => ({ ine, name, province_name: province });
  festivos = () => Response.json({ municipalities: [town('28079', 'Madrid', 'Madrid'), town('28005', 'Alcalá de Henares', 'Madrid'), town('05019', 'Ávila', 'Ávila')] });
  assert.deepEqual((await call('GET', boardUrl('/ext/hours/towns'))).body.provinces, [
    { name: 'Ávila', towns: [['05019', 'Ávila']] }, { name: 'Madrid', towns: [['28005', 'Alcalá de Henares'], ['28079', 'Madrid']] },
  ]);
  const { holidays } = hours.normalizeWorkday({ holidays: [{ date: '2026-12-25', reason: 'Navidad', auto: true }, { date: '2026-12-24', reason: 'Convenio' }] }, hours.defaultWorkday());
  assert.deepEqual(holidays, [{ date: '2026-12-24', reason: 'Convenio' }, { date: '2026-12-25', reason: 'Navidad', auto: true }]);
});
