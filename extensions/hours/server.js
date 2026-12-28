'use strict';
// Horas: el reloj de una tarjeta corre mientras está en la columna con rol doing, solo dentro de la jornada (franja de cada día
// con su descanso, jornadas especiales, sin vacaciones ni festivos), como mucho las horas de ese día y no en pausa. Empleadas = reloj + adjustH.
// Cada cambio de columna, y cada pausa (paused: true) y su final, queda en card.steps; la jornada del tablero, en board.ext.hours.workday.

// Por getDay().
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const FIRST_STEP = Date.parse('2000-01-01');
const MAX_LIST = 1000;
const NO_DAY = { start: '', end: '', breakMin: 0, hours: 0 };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const round = (n) => Math.round(n * 100) / 100;

function defaultWorkday() {
  const days = Object.fromEntries(DAYS.map((d) => [d, ['saturday', 'sunday'].includes(d) ? { ...NO_DAY } : { start: '08:00', end: '17:00', breakMin: 60, hours: 8 }]));
  return { days, weeklyH: 40, special: [], vacations: [], holidays: [], importedAt: '' };
}

function toMinutes(clock) {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
}

function toClock(minutes) {
  const m = Math.min(Math.round(minutes), 23 * 60 + 59);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function localDate(day) {
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

function mondayOf(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

// Ventana de un día (hora local) en la que corre el reloj y horas que caben, o null si no se trabaja. Una jornada especial
// (rango MM-DD que se repite cada año) cambia las horas y acorta la salida a entrada + horas.
function dayWindow(workday, day) {
  const date = localDate(day);
  if (workday.holidays.some((h) => h.date === date) || workday.vacations.some((v) => v.from <= date && date <= v.to)) return null;
  const name = DAYS[day.getDay()];
  const { start, end, hours: normal } = workday.days[name];
  const monthDay = date.slice(5);
  const special = workday.special.find((s) => (s.from <= s.to ? s.from <= monthDay && monthDay <= s.to : monthDay >= s.from || monthDay <= s.to));
  const hours = special ? special.hours[name] ?? 0 : normal;
  if (!hours || !start) return null;
  const from = toMinutes(start);
  const to = special ? Math.min(toMinutes(end), from + hours * 60) : toMinutes(end);
  /** @type {[number, number, number]} */
  const ymd = [day.getFullYear(), day.getMonth(), day.getDate()];
  return { start: new Date(...ymd, 0, from), end: new Date(...ymd, 0, to), hours };
}

// De otro equipo puede llegar cualquier cosa: un paso sin fecha no cuenta, y uno muy antiguo recorrería siglos día a día.
const stepsOf = (card) => (card.steps ?? []).filter((s) => Date.parse(s?.at) > FIRST_STEP);

// Horas de reloj en las columnas doing (el tramo abierto, hasta now). Con from, solo lo que cae desde esa fecha.
/** @param {import('../atalaya').Card} card @param {Date} now @param {any} workday @param {Set<string>} doing @param {Date | null} [from] */
function clockHours(card, now, workday, doing, from = null) {
  const steps = stepsOf(card);
  const byDay = new Map();
  // Un paso anterior al que le precede no vuelve a contar los días ya contados: con muchos así, la cuenta no acabaría.
  let counted = from ? +from : 0;
  steps.forEach((step, i) => {
    counted = Math.max(counted, Date.parse(step.at));
    if (!doing.has(step.column) || step.paused) return;
    const end = new Date(Math.min(steps[i + 1] ? Date.parse(steps[i + 1].at) : +now, +now));
    const start = new Date(counted);
    for (const day = new Date(start.getFullYear(), start.getMonth(), start.getDate()); day < end; day.setDate(day.getDate() + 1)) {
      const w = dayWindow(workday, day);
      if (!w) continue;
      const ms = Math.min(+end, +w.end) - Math.max(+start, +w.start);
      const key = localDate(day);
      if (ms > 0) byDay.set(key, { ms: (byDay.get(key)?.ms ?? 0) + ms, cap: w.hours * 3600000 });
    }
  });
  return [...byDay.values()].reduce((s, d) => s + Math.min(d.ms, d.cap), 0) / 3600000;
}

function spentHours(card, now, workday, doing) {
  return round(clockHours(card, now, workday, doing) + (card.adjustH ?? 0));
}

// La jornada de un día, o por qué no se trabaja (holiday, vacation, none).
function today(workday, now) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const date = localDate(day);
  const w = dayWindow(workday, day);
  const clock = (d) => toClock(d.getHours() * 60 + d.getMinutes());
  if (w) return { date, working: true, start: clock(w.start), end: clock(w.end), hours: w.hours };
  const holiday = workday.holidays.find((h) => h.date === date);
  const vacation = workday.vacations.some((v) => v.from <= date && date <= v.to);
  return { date, working: false, reason: holiday ? 'holiday' : vacation ? 'vacation' : 'none', note: holiday?.reason ?? '' };
}

const isObject = (value) => typeof value === 'object' && value !== null;

// Valida una jornada parcial y la combina con la actual; vacaciones, festivos y especiales van como listas enteras. Las horas
// de un día salen de entrada, salida y pausa; si llegan horas sin pausa, la pausa es lo que sobra de la ventana.
function normalizeWorkday(input, current, error = (m) => Object.assign(new Error(m), { status: 400 })) {
  const workday = structuredClone(current);
  // Se miran para cada día de cada tarjeta.
  for (const list of ['vacations', 'holidays', 'special']) {
    if (input[list]?.length > MAX_LIST) throw error(`${list}: at most ${MAX_LIST}`);
    if (Array.isArray(input[list]) && !input[list].every(isObject)) throw error(`${list}: each one has to be an object`);
  }
  const clock = (value, field) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value))) throw error(`${field}: invalid time (${value}), use HH:MM`);
    return String(value);
  };
  const date = (value, field, format = DATE) => {
    if (!format.test(String(value ?? ''))) throw error(`${field}: invalid date (${value})`);
    return String(value);
  };
  for (const [name, day] of Object.entries(input.days ?? {})) {
    if (!DAYS.includes(name) || !isObject(day)) throw error(`invalid day: ${name} (${DAYS.join(', ')})`);
    const previous = workday.days[name] ?? NO_DAY;
    const start = day.start ?? previous.start;
    const end = day.end ?? previous.end;
    if (!start || !end || (day.hours !== undefined && day.breakMin === undefined && !Number(day.hours))) {
      workday.days[name] = { ...NO_DAY };
      continue;
    }
    const window = toMinutes(clock(end, `${name}, end`)) - toMinutes(clock(start, `${name}, start`));
    if (window <= 0) throw error(`${name}: the end must be after the start`);
    const breakMin = day.breakMin !== undefined && day.breakMin !== '' ? Number(day.breakMin)
      : day.hours !== undefined ? Math.round(window - Number(day.hours) * 60) : previous.breakMin ?? 0;
    if (!Number.isFinite(breakMin) || breakMin < 0 || breakMin >= window) throw error(`${name}: the break (${breakMin} min) does not fit between start and end`);
    workday.days[name] = { start, end, breakMin, hours: round((window - breakMin) / 60) };
  }
  workday.weeklyH = round(DAYS.reduce((s, d) => s + workday.days[d].hours, 0));
  if (Array.isArray(input.vacations)) {
    workday.vacations = input.vacations.map((v) => {
      const clean = { from: date(v.from, 'vacation'), to: date(v.to || v.from, 'vacation'), type: String(v.type ?? ''), status: String(v.status ?? '') };
      if (clean.to < clean.from) throw error(`vacation: ${clean.from} is after ${clean.to}`);
      return clean;
    }).sort((a, b) => a.from.localeCompare(b.from));
  }
  if (Array.isArray(input.holidays)) {
    workday.holidays = input.holidays.map((h) => ({ date: date(h.date, 'holiday'), reason: String(h.reason ?? ''), ...(h.auto ? { auto: true } : {}) })).sort((a, b) => a.date.localeCompare(b.date));
  }
  if (Array.isArray(input.special)) {
    workday.special = input.special.map((s) => ({
      from: date(s.from, 'special workday', /^\d{2}-\d{2}$/),
      to: date(s.to, 'special workday', /^\d{2}-\d{2}$/),
      hours: Object.fromEntries(Object.entries(s.hours ?? {}).filter(([d]) => DAYS.includes(d)).map(([d, h]) => {
        const n = Number(h ?? 0);
        if (!Number.isFinite(n) || n < 0 || n > 24) throw error(`${d}: hours between 0 and 24`);
        return [d, n];
      })),
    }));
  }
  if (input.importedAt !== undefined) workday.importedAt = String(input.importedAt);
  return workday;
}

// Puede venir de otro miembro de un tablero compartido, sin pasar por PUT workday: si no vale, la de siempre.
const workdayOf = (ctx) => {
  const { workday } = ctx.data();
  try { return workday ? normalizeWorkday(workday, defaultWorkday()) : defaultWorkday(); } catch { return defaultWorkday(); }
};
const doingOf = (board) => new Set(board.columns.filter((c) => c.role === 'doing').map((c) => c.id));

// Lo hecho entre dos días (ambos incluidos): horas de reloj de cada tarjeta en el periodo, sus pasos, las que llegaron a la
// columna done y las bloqueadas de ahora. El ajuste manual no tiene fecha y no entra.
function summary(board, from, to, now, workday) {
  for (const d of [from, to]) if (!DATE.test(String(d ?? ''))) throw Object.assign(new Error(`invalid date (${d}), use YYYY-MM-DD`), { status: 400 });
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  end.setDate(end.getDate() + 1);
  const cut = new Date(Math.min(+end, +now));
  const doing = doingOf(board);
  const done = new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
  const cards = board.cards.map((c) => ({
    id: c.id, title: c.title, epic: c.epic, group: c.group, column: c.column,
    hours: round(clockHours(c, cut, workday, doing, start)),
    // Una pausa no es un cambio de columna.
    steps: stepsOf(c).filter((s, i, all) => s.column !== all[i - 1]?.column && new Date(s.at) >= start && new Date(s.at) < end),
  })).filter((c) => c.hours > 0 || c.steps.length).sort((a, b) => b.hours - a.hours);
  return {
    from, to,
    hours: round(cards.reduce((s, c) => s + c.hours, 0)),
    cards,
    done: cards.filter((c) => c.steps.some((s) => done.has(s.column))).map((c) => c.id),
    blocked: board.cards.filter((c) => c.blocked).map((c) => ({ id: c.id, title: c.title, blocked: c.blocked })),
  };
}

// Los festivos de España por municipio, de festivos.io (CC BY 4.0, sacados de los boletines oficiales). Solo se piden cuando el
// usuario pulsa el botón, y lo único que se envía es el código INE del municipio. null: ese año no está publicado.
async function festivos(ctx, file) {
  const failed = (why) => ctx.error(`festivos.io does not answer (${why})`, 502);
  try {
    const res = await (ctx.services.fetch ?? fetch)(`https://festivos.io/v1/${file}`, { headers: { 'user-agent': 'atalaya' }, signal: AbortSignal.timeout(20000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch (e) {
    throw failed(e.name === 'TimeoutError' ? 'timeout' : e.cause?.code ?? e.message);
  }
}

// Los municipios por provincia: [{ name, towns: [[código, nombre]] }], por orden alfabético.
async function towns(ctx) {
  const list = (await festivos(ctx, 'ref/municipios.json'))?.municipalities;
  if (!Array.isArray(list)) throw ctx.error('festivos.io does not answer (no towns)', 502);
  const provinces = new Map();
  for (const t of list) {
    const name = String(t.province_name);
    provinces.set(name, [...(provinces.get(name) ?? []), [String(t.ine), String(t.name)]]);
  }
  const byName = new Intl.Collator('es').compare;
  return [...provinces].map(([name, items]) => ({ name, towns: items.sort((a, b) => byName(a[1], b[1])) })).sort((a, b) => byName(a.name, b.name));
}

// Los festivos de un municipio, de hoy al final del año que viene: los pasados no, que cambiarían horas ya contadas.
// noLocal: los años publicados a los que les faltan los locales; missing: los que aún no están.
async function holidaysOf(ctx, town) {
  if (!/^\d{5}$/.test(String(town ?? ''))) throw ctx.error(`invalid town (${town}), use its five-digit INE code`);
  const from = localDate(ctx.now());
  const year = ctx.now().getFullYear();
  /** @type {{ holidays: { date: string, reason: string, level: string }[], noLocal: number[], missing: number[] }} */
  const found = { holidays: [], noLocal: [], missing: [] };
  for (const y of [year, year + 1]) {
    const list = (await festivos(ctx, `${y}/municipio/${town}.json`))?.holidays;
    if (!Array.isArray(list)) {
      found.missing.push(y);
      continue;
    }
    if (!list.some((h) => h.level === 'local')) found.noLocal.push(y);
    for (const h of list) {
      if (!DATE.test(String(h.date)) || h.date < from) continue;
      // localities: solo es festivo en esos núcleos del municipio.
      const reason = String(h.name?.es ?? Object.values(h.name ?? {})[0] ?? '') + (h.localities?.length ? ` (${h.localities.join(', ')})` : '');
      found.holidays.push({ date: h.date, reason, level: ['local', 'regional'].includes(h.level) ? h.level : 'national' });
    }
  }
  if (found.missing.length === 2) throw ctx.error(`festivos.io has no holidays for ${town}`, 404);
  return found;
}

/** @type {import('../atalaya').Tool['inputSchema']} */
const WORKDAY_SCHEMA = {
  type: 'object',
  properties: {
    days: { type: 'object', description: 'By day name (monday…sunday): {start: "HH:MM", end: "HH:MM", breakMin}. Empty start and end: no work that day.' },
    special: { type: 'array', description: 'Yearly special workdays: [{from: "MM-DD", to: "MM-DD", hours: {monday: 7, …}}]. Replaces the list.' },
    vacations: { type: 'array', description: '[{from: "YYYY-MM-DD", to, type, status}]. Replaces the list.' },
    holidays: { type: 'array', description: '[{date: "YYYY-MM-DD", reason}]. Replaces the list.' },
  },
};

// Apunta cómo está la tarjeta desde ahora.
/** @param {import('../atalaya').Card} card @param {import('../atalaya').ServerContext} ctx @param {boolean} [paused] */
function addStep(card, ctx, paused = Boolean(card.paused)) {
  card.steps = [...(card.steps ?? []), { column: card.column, at: ctx.now().toISOString(), ...(paused ? { paused: true } : {}), ...(ctx.via ? { via: ctx.via } : {}) }];
}

/** @type {import('../atalaya').ExtensionServer} */
module.exports = {
  onChange(changes, ctx) {
    for (const change of changes.filter((c) => c.kind === 'card')) {
      const card = ctx.board.cards.find((c) => c.id === change.id);
      if (!card) continue;
      const last = card.steps?.at(-1);
      const moved = change.before?.column !== card.column && last?.column !== card.column;
      // Sin ningún paso no hay reloj que parar.
      if (!moved && (!last || Boolean(last.paused) === Boolean(card.paused))) continue;
      addStep(card, ctx);
    }
    // Recién encendida: el reloj de las que ya están en curso empieza ahora, y las que cambiaron mientras estaba apagada se ponen al día.
    const switched = changes.find((c) => c.kind === 'extensions');
    if (!switched || Object.hasOwn(switched.before ?? {}, ctx.name)) return;
    const doing = doingOf(ctx.board);
    for (const card of ctx.board.cards) {
      const last = card.steps?.at(-1);
      if (last ? last.column === card.column && Boolean(last.paused) === Boolean(card.paused) : !doing.has(card.column)) continue;
      ctx.touch('card', card.id);
      addStep(card, ctx);
    }
  },
  // Al apagarla se paran los relojes: el rato que esté apagada no cuenta.
  onTurnOff(ctx) {
    const doing = doingOf(ctx.board);
    for (const card of ctx.board.cards) {
      const last = card.steps?.at(-1);
      if (!last || last.paused || !doing.has(last.column)) continue;
      ctx.touch('card', card.id);
      addStep(card, ctx, true);
    }
  },
  // spentH en la entrada corrige el total: se guarda el ajuste que, sumado al reloj de ahora, da esas horas.
  validateCard(card, input, ctx) {
    if (input.spentH === undefined || input.spentH === '') return;
    const spent = Number(input.spentH);
    if (!Number.isFinite(spent) || spent < 0) throw ctx.error('spentH must be a number of hours ≥ 0');
    card.adjustH = round(spent - (ctx.before ? clockHours(ctx.before, ctx.now(), workdayOf(ctx), doingOf(ctx.board)) : 0));
  },
  view(ctx) {
    const now = ctx.now();
    const workday = workdayOf(ctx);
    const doing = doingOf(ctx.board);
    const monday = mondayOf(now);
    return {
      today: today(workday, now),
      week: { from: localDate(monday), clockH: round(ctx.board.cards.reduce((s, c) => s + clockHours(c, now, workday, doing, monday), 0)) },
      spentH: Object.fromEntries(ctx.board.cards.map((c) => [c.id, spentHours(c, now, workday, doing)])),
    };
  },
  // Las horas de reloj de esos días, para el resumen del tablero.
  recap(ctx, { from, to }) {
    const { hours, cards } = summary(ctx.board, from, to, ctx.now(), workdayOf(ctx));
    return { hours, cards: cards.filter((c) => c.hours > 0).map((c) => ({ id: c.id, title: c.title, hours: c.hours })) };
  },
  routes: {
    'GET workday': (ctx) => ({ workday: workdayOf(ctx) }),
    'PUT workday': (ctx) => {
      const workday = normalizeWorkday(ctx.body, workdayOf(ctx), ctx.error);
      ctx.touch('ext:hours');
      ctx.data().workday = workday;
      ctx.commit();
      return { workday };
    },
    'GET towns': async (ctx) => ({ provinces: await towns(ctx) }),
    'GET holidays': (ctx) => holidaysOf(ctx, ctx.query.town),
    'GET summary': (ctx) => {
      const date = localDate(ctx.now());
      return summary(ctx.board, ctx.query.from ?? date, ctx.query.to ?? date, ctx.now(), workdayOf(ctx));
    },
  },
  tools: [
    {
      name: 'hours_summary',
      description: 'What was done between two days (both included): clock hours per card, column steps, cards that reached done and blocked cards. Without dates, today.',
      route: 'GET summary',
      inputSchema: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } } },
    },
    {
      name: 'hours_set_workday',
      description: 'Change the workday of the board: hours per day, special workdays, vacations and holidays. Only what is given changes; lists replace the whole list.',
      route: 'PUT workday',
      inputSchema: WORKDAY_SCHEMA,
    },
  ],
  api: { DAYS, defaultWorkday, normalizeWorkday, spentHours, clockHours, today, summary, toMinutes, toClock },
};
