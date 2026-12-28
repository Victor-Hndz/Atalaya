// @ts-check
'use strict';
// Formato del diario compartido (docs/ia/sharing.md): entradas con reloj lógico híbrido y operaciones por campo, y la
// reproducción de todos los diarios en orden de reloj, que da el mismo tablero en todos los servidores.

/** @import { Card, Catalogs, Column, Epic, Person } from '../atalaya' */
/**
 * @typedef {{ t: number, c: number }} Clock la hora y el contador
 * @typedef {{ kind: string, id: string | null, born?: string, refs?: Record<string, string> }} Target
 * @typedef {Target & { op: 'set' | 'add' | 'remove' | 'reorder' | 'resolve', field: string, value?: any, base?: string, resolve?: boolean }} FieldOp
 * @typedef {Target & { op: 'delete', field?: undefined, value?: undefined }} DeleteOp
 * @typedef {FieldOp | DeleteOp} Op
 * @typedef {{ hlc: string, by: string, ops: Op[], person?: any, next?: any, auto?: boolean, [more: string]: any }} Line un apunte del diario
 * @typedef {{ kind: string, id: string | null | undefined, born: string | null, value: Record<string, any>, deleted: boolean, deletedBy?: { by: string, at: string }, clocks: Record<string, string>, authors: Record<string, string>,
 *   history: Record<string, Record<string, any>>, conflicts: Record<string, any>, by: string, at: string, hlc: string }} Item lo que se sabe de una tarjeta, una épica, las columnas…
 * @typedef {{ objects: Map<string, Item>, born: Map<string, string>, next: Record<string, number>, people: Record<string, any>, clock: Clock, last: string }} State
 * @typedef {{ start: number, end: number, lines: string[] }} Hunk
 * @typedef {{ columns?: Column[], catalogs?: Catalogs, epics: Epic[], cards: Card[] }} Parts
 */
const { isDay } = require('../../core/rules.js');

const FORMAT = 1;
// Lo que cada servidor pone en sus escrituras y no se comparte (conflicts lo calcula la reproducción).
const LOCAL_FIELDS = ['id', 'version', 'updatedAt', 'updatedBy', 'conflicts'];
// Campos de tarjeta que nunca se marcan en conflicto: la posición (gana el último y los empates se ordenan por usuario) y la
// llegada a done, que sigue a la columna.
const NO_CONFLICT = ['order', 'doneAt'];
// Campos que apuntan a otra tarjeta o épica por su id.
/** @type {Record<string, string>} */
const REFS = { parent: 'card', dependsOn: 'card', epic: 'epic' };
// Listas de objetos con clave: un elemento se añade o se sustituye entero por su clave.
/** @type {Record<string, string>} */
const KEYS = { validations: 'name', groups: 'code', columns: 'id', sizes: 'id' };
const KEYED_KINDS = ['card', 'epic', 'columns', 'catalogs'];
const LIST_OPS = ['add', 'remove', 'reorder'];
// Tarjetas y épicas tienen id con número y se siguen por su nacimiento (born): el reloj de la entrada que las creó y el id que
// tenían al nacer.
/** @type {Record<string, string>} */
const PREFIX = { card: 'T', epic: 'E' };
// Con números más altos, un miembro dejaría a los demás sin ids que usar.
const MAX_NEXT = 1e8;
// Líneas de un texto por las del otro que se comparan al fusionar: la tabla ocupa eso en memoria. 2.000 contra 2.000.
const MAX_CELLS = 4e6;

// Reloj lógico híbrido como texto que se ordena tal cual: hora ISO, contador de 4 cifras y nodo (<usuario>-<equipo>).
/** @param {number} ms @param {number} counter @param {string} node */
function formatHlc(ms, counter, node) {
  return `${new Date(ms).toISOString()}/${String(counter).padStart(4, '0')}/${node}`;
}

/** @param {string} hlc */
function hlcTime(hlc) {
  return hlc.split('/')[0];
}

/** @returns {Clock} */
function newClock() {
  return { t: 0, c: 0 };
}

// Reloj de una escritura local: nunca va hacia atrás aunque lo haga la hora del equipo.
/** @param {Clock} clock @param {number} now @param {string} node */
function tick(clock, now, node) {
  if (now > clock.t) Object.assign(clock, { t: now, c: 0 });
  // El contador son 4 cifras: con una más, el texto dejaría de ordenarse por la hora.
  else if (clock.c >= 9999) Object.assign(clock, { t: clock.t + 1, c: 0 });
  else clock.c++;
  return formatHlc(clock.t, clock.c, node);
}

// Lo que se ha leído de otros adelanta el reloj: la siguiente escritura local va después.
/** @param {Clock} clock @param {string} hlc */
function observe(clock, hlc) {
  const [iso, counter] = hlc.split('/');
  const t = Date.parse(iso);
  const c = Number(counter);
  if (t > clock.t || (t === clock.t && c > clock.c)) Object.assign(clock, { t, c });
}

/** @param {unknown} a @param {unknown} b */
function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** @param {string | null | undefined} id */
function idNumber(id) {
  return Number(String(id ?? '').split('-')[1]) || 0;
}

/** @param {string} field @param {any} item */
function keyOf(field, item) {
  return typeof item === 'object' && item !== null ? item[KEYS[field]] : item;
}

// Una lista va por elementos si son textos o números, o objetos con su clave; con repetidos, entera.
/** @param {string} kind @param {string} field @param {any[][]} lists */
function isListable(kind, field, lists) {
  const items = lists.flat();
  const plain = items.every((x) => typeof x === 'string' || typeof x === 'number');
  const keyed = KEYED_KINDS.includes(kind) && KEYS[field] && items.every((x) => typeof x?.[KEYS[field]] === 'string');
  return (plain || keyed) && lists.every((list) => new Set(list.map((x) => keyOf(field, x))).size === list.length);
}

/** @param {string} field @param {any[]} list @param {Pick<FieldOp, 'op' | 'value'>} op */
function applyList(field, list, op) {
  /** @param {any} x */
  const key = (x) => keyOf(field, x);
  if (op.op === 'remove') return list.filter((x) => key(x) !== op.value);
  if (op.op === 'reorder') {
    const ordered = op.value.map((/** @type {any} */ k) => list.find((x) => key(x) === k)).filter((/** @type {any} */ x) => x !== undefined);
    return [...ordered, ...list.filter((x) => !op.value.includes(key(x)))];
  }
  const index = list.findIndex((x) => key(x) === key(op.value));
  return index < 0 ? [...list, structuredClone(op.value)] : list.map((x, i) => (i === index ? structuredClone(op.value) : x));
}

/** @param {string} kind @param {string | null} id @param {string} field @param {any} value @returns {FieldOp} */
function setOp(kind, id, field, value) {
  return value === undefined ? { op: 'set', kind, id, field } : { op: 'set', kind, id, field, value: structuredClone(value) };
}

// Las altas y bajas de una lista, y su nuevo orden si al aplicarlas no queda como debe.
/** @param {string} kind @param {string | null} id @param {string} field @param {any} before @param {any} after @returns {FieldOp[]} */
function fieldOps(kind, id, field, before, after) {
  if (same(before, after)) return [];
  if (!Array.isArray(before) || !Array.isArray(after) || !isListable(kind, field, [before, after])) return [setOp(kind, id, field, after)];
  const afterKeys = after.map((x) => keyOf(field, x));
  /** @type {FieldOp[]} */
  const ops = [
    ...before.filter((x) => !afterKeys.includes(keyOf(field, x))).map((x) => /** @type {FieldOp} */ ({ op: 'remove', kind, id, field, value: keyOf(field, x) })),
    ...after.filter((x) => !before.some((y) => same(y, x))).map((x) => /** @type {FieldOp} */ ({ op: 'add', kind, id, field, value: structuredClone(x) })),
  ];
  const result = ops.reduce((list, op) => applyList(field, list, op), before);
  if (!same(result.map((x) => keyOf(field, x)), afterKeys)) ops.push({ op: 'reorder', kind, id, field, value: afterKeys });
  return ops;
}

// Las columnas son una lista: en el diario van como el campo columns de un objeto.
/** @param {string} kind @param {any} value */
function toDoc(kind, value) {
  return kind === 'columns' && value ? { columns: value } : value;
}

// Operaciones de un cambio (estado antes y después de una tarjeta, épica, columnas, catálogos…): un objeto nuevo pone todos
// sus campos, uno borrado deja una lápida y uno cambiado, solo lo que cambió.
/** @param {string} kind @param {string | null} id @param {any} before @param {any} after @returns {Op[]} */
function diff(kind, id, before, after) {
  if (after === null || after === undefined) return before === null || before === undefined ? [] : [{ op: 'delete', kind, id }];
  const old = toDoc(kind, before);
  const doc = toDoc(kind, after);
  const fields = [...new Set([...Object.keys(old ?? {}), ...Object.keys(doc)])].filter((f) => !LOCAL_FIELDS.includes(f));
  if (!old) return fields.map((f) => setOp(kind, id, f, doc[f]));
  return fields.flatMap((f) => fieldOps(kind, id, f, old[f], doc[f]));
}

/** @param {string} kind @param {string | null | undefined} [id] */
function objectKey(kind, id) {
  return `${kind} ${id ?? ''}`;
}

/** @param {State} state @param {string} kind */
function freshId(state, kind) {
  const prefix = PREFIX[kind];
  while (state.objects.has(objectKey(kind, `${prefix}-${state.next[prefix]}`))) state.next[prefix]++;
  return `${prefix}-${state.next[prefix]}`;
}

// Id de la tarjeta o épica de una operación. Si dos equipos crearon a la vez el mismo id, se queda con él la que nació antes y
// la otra recibe el siguiente libre; sus operaciones la siguen por su nacimiento.
/** @param {State} state @param {Op} op */
function objectId(state, op) {
  if (!PREFIX[op.kind]) return op.id ?? null;
  const born = op.born ?? op.id;
  // Con su clase: con el nacimiento de una épica, una tarjeta se llamaría E-1.
  const key = objectKey(op.kind, born);
  if (state.born.has(key)) return state.born.get(key);
  const taken = state.objects.get(objectKey(op.kind, op.id));
  const id = taken && taken.born !== born ? freshId(state, op.kind) : String(op.id);
  state.born.set(key, id);
  if (idNumber(id) < MAX_NEXT) state.next[PREFIX[op.kind]] = Math.max(state.next[PREFIX[op.kind]], idNumber(id) + 1);
  return id;
}

// Los nacimientos de las tarjetas y épicas a las que apunta el valor de una operación (padre, dependencias, épica), tal como
// las conocía su autor: si luego una cambia de id por un choque, el enlace la sigue.
/** @param {State} state @param {Op} op @returns {Record<string, string> | undefined} */
function refsOf(state, op) {
  const kind = REFS[op.field ?? ''];
  if (op.kind !== 'card' || !kind || op.value === undefined) return undefined;
  const pairs = [op.value].flat().flatMap((id) => {
    const born = state.objects.get(objectKey(kind, id))?.born;
    return born && born !== id ? [[id, born]] : [];
  });
  return pairs.length ? Object.fromEntries(pairs) : undefined;
}

/** @param {State} state @param {Op} op @returns {Op} */
function translateRefs(state, op) {
  const { refs } = op;
  const kind = REFS[op.field ?? ''];
  if (!refs || !kind || op.value === undefined) return op;
  /** @param {string} id */
  const map = (id) => (refs[id] && state.born.get(objectKey(kind, refs[id]))) || id;
  return /** @type {Op} */ ({ ...op, value: Array.isArray(op.value) ? op.value.map(map) : map(op.value) });
}

// Trozos de b que sustituyen a a[start, end), sacados de la subsecuencia común más larga.
/** @param {string[]} a @param {string[]} b */
function hunks(a, b) {
  const lcs = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  /** @type {Hunk[]} */
  const result = [];
  let i = 0;
  let j = 0;
  /** @type {Hunk | null} */
  let open = null;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      open = null;
      i++;
      j++;
      continue;
    }
    if (!open) result.push((open = { start: i, end: i, lines: [] }));
    if (j >= b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) open.end = ++i;
    else open.lines.push(b[j++]);
  }
  return result;
}

/** @param {Hunk} x @param {Hunk} y */
function clash(x, y) {
  const xEmpty = x.start === x.end;
  const yEmpty = y.start === y.end;
  if (xEmpty && yEmpty) return false;
  if (xEmpty) return y.start < x.start && x.start < y.end;
  if (yEmpty) return x.start < y.start && y.start < x.end;
  return x.start < y.end && y.start < x.end;
}

// Fusión a tres bandas por líneas: los cambios de los dos lados contra la base se juntan si no tocan las mismas líneas (lo
// que los dos añaden en el mismo sitio queda entero, primero lo de ours). Devuelve undefined si chocan, o si son demasiado largos.
/** @param {any} base @param {any} ours @param {any} theirs */
function merge3(base, ours, theirs) {
  const [b, o, t] = [base, ours, theirs].map((text) => String(text ?? '').split('\n'));
  if (b.length * Math.max(o.length, t.length) > MAX_CELLS) return undefined;
  const mine = hunks(b, o);
  const other = hunks(b, t).filter((h) => !mine.some((m) => same(m, h)));
  if (mine.some((m) => other.some((h) => clash(m, h)))) return undefined;
  const all = [...mine, ...other].sort((x, y) => x.start - y.start || (x.end - x.start) - (y.end - y.start));
  const out = [];
  let pos = 0;
  for (const h of all) {
    out.push(...b.slice(pos, h.start), ...h.lines);
    pos = Math.max(pos, h.end);
  }
  return [...out, ...b.slice(pos)].join('\n');
}

/** @param {unknown} value */
function isText(value) {
  return value === undefined || typeof value === 'string';
}

/** @param {unknown} value */
function isScalar(value) {
  return value === undefined || ['string', 'number', 'boolean'].includes(typeof value);
}

// Un set sobre un valor que su autor no vio (otro lo cambió desde su base): un texto se fusiona por líneas; si no se puede,
// o no es texto, gana el último y en una tarjeta queda la marca de conflicto con los dos valores. Una escritura automática
// (una tarea del servidor) hecha sobre un valor que ya no está se descarta.
/** @param {Item} object @param {Line} entry @param {FieldOp} op */
function applySet(object, entry, op) {
  const { field } = op;
  const clock = object.clocks[field];
  const current = object.value[field];
  let value = op.value;
  let conflict = false;
  if (clock !== undefined && op.base !== clock && !same(current, value)) {
    if (entry.auto) return;
    const history = object.history[field] ?? {};
    const known = op.base === undefined || op.base in history;
    const merged = known && isText(current) && isText(value) ? merge3(history[String(op.base)], current, value) : undefined;
    if (merged !== undefined) value = merged;
    else conflict = object.kind === 'card' && !NO_CONFLICT.includes(field) && isScalar(current) && isScalar(value);
  }
  if (conflict) {
    const values = [...(object.conflicts[field]?.values ?? []), { by: object.authors[field] ?? '', at: hlcTime(clock), value: current }, { by: entry.by, at: hlcTime(entry.hlc), value }];
    object.conflicts[field] = { values: [...new Map(values.map((v) => [JSON.stringify(v.value ?? null), v])).values()] };
  } else if (op.resolve) delete object.conflicts[field];
  if (value === undefined) delete object.value[field];
  else object.value[field] = structuredClone(value);
  object.clocks[field] = entry.hlc;
  object.authors[field] = entry.by;
  (object.history[field] ??= {})[entry.hlc] = object.value[field];
}

/** @param {State} state @param {Line} entry @param {Op} rawOp */
function applyOp(state, entry, rawOp) {
  const op = translateRefs(state, rawOp);
  const id = objectId(state, op);
  const key = objectKey(op.kind, id);
  /** @type {Item} */
  const object = state.objects.get(key) ?? { kind: op.kind, id, born: op.born ?? op.id ?? null, value: {}, deleted: false, clocks: {}, authors: {}, history: {}, conflicts: {}, by: '', at: '', hlc: '' };
  state.objects.set(key, object);
  Object.assign(object, { by: entry.by, at: hlcTime(entry.hlc), hlc: entry.hlc });
  if (op.op === 'delete') {
    Object.assign(object, { deleted: true, deletedBy: { by: entry.by, at: hlcTime(entry.hlc) } });
    return;
  }
  if (op.op === 'resolve') {
    delete object.conflicts[op.field];
    return;
  }
  if (object.deleted) {
    object.deleted = false;
    object.conflicts.deleted = object.deletedBy;
  }
  if (op.op === 'set') applySet(object, entry, op);
  else if (LIST_OPS.includes(op.op)) {
    object.clocks[op.field] = entry.hlc;
    object.authors[op.field] = entry.by;
    object.value[op.field] = applyList(op.field, Array.isArray(object.value[op.field]) ? object.value[op.field] : [], op);
  }
}

// Aplica una entrada detrás de las ya aplicadas: solo vale si su reloj es el mayor (las escrituras locales).
/** @param {State} state @param {Line} entry */
function applyEntry(state, entry) {
  observe(state.clock, entry.hlc);
  if (entry.person) state.people[entry.by] = entry.person;
  for (const prefix of Object.values(PREFIX)) {
    const next = entry.next?.[prefix];
    if (Number.isInteger(next) && next <= MAX_NEXT) state.next[prefix] = Math.max(state.next[prefix], next);
  }
  for (const op of entry.ops ?? []) if (fits(op)) applyOp(state, entry, op);
  state.last = entry.hlc;
}

// Todas las entradas conocidas, sin repetidas, en orden de reloj: gana el último cambio de cada campo.
// Dos entradas con el mismo reloj y distinto contenido: su autor no las hace, así que una la ha escrito otro. En todos los equipos gana la
// misma, llegue antes la que llegue: si no, sus tableros se quedarían distintos para siempre.
/** @param {Line | undefined} a @param {Line} b */
function prefer(a, b) {
  return !a || JSON.stringify(b) < JSON.stringify(a) ? b : a;
}

/** @param {Iterable<Line>} entries */
function replay(entries) {
  /** @type {State} */
  const state = { objects: new Map(), born: new Map(), next: { T: 1, E: 1 }, people: {}, clock: newClock(), last: '' };
  const unique = new Map();
  for (const entry of entries) unique.set(entry.hlc, prefer(unique.get(entry.hlc), entry));
  for (const entry of [...unique.values()].sort((a, b) => (a.hlc < b.hlc ? -1 : 1))) applyEntry(state, entry);
  return state;
}

// El bucle de padres que dejan dos cambios simultáneos se corta en la tarjeta de menor número. Cada tarjeta se recorre una vez.
/** @param {Card[]} cards */
function cutParentLoops(cards) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const seen = new Set();
  for (const card of cards) {
    const path = new Set();
    let current = /** @type {Card | undefined} */ (card);
    while (current?.parent && !seen.has(current)) {
      seen.add(current);
      path.add(current);
      current = byId.get(current.parent);
    }
    if (!path.has(current)) continue;
    const list = [...path];
    list.slice(list.indexOf(current)).sort((a, b) => idNumber(a.id) - idNumber(b.id))[0].parent = '';
  }
}

// Lo que escriben otros no pasa por las comprobaciones del núcleo: aquí se dice qué puede haber en un diario y de qué tipo es cada
// cosa. Una operación que no encaja no cambia nada, igual en todos los equipos. Los campos de las extensiones los mira el núcleo (mend, en boards.js).
const COLOR = /^#[0-9a-f]{6}$/i;
// Lo que llega de fuera es unknown hasta que una de estas dice qué es.
/** @param {unknown} x @returns {x is Record<string, any>} */
const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
/** @param {unknown} x @returns {x is string} */
const string = (x) => typeof x === 'string';
/** @param {unknown} x @returns {x is string} */
const filled = (x) => string(x) && x.trim() !== '';
/** @param {unknown} x @returns {x is string[]} */
const strings = (x) => Array.isArray(x) && x.every(string);
/** @param {unknown} x @returns {x is boolean} */
const flag = (x) => typeof x === 'boolean';
/** @param {any} x @returns {x is number} */
const positive = (x) => Number.isFinite(x) && x >= 0;
// Con dos columnas, tallas o grupos con la misma clave, el núcleo no dejaría cambiar el tablero: cuenta la primera.
/** @type {(list: any[], key: string) => any[]} */
const once = (list, key) => [...Map.groupBy(list, (x) => x[key]).values()].map(([first]) => first);
/** @param {unknown} x @returns {x is string} */
const color = (x) => x === '' || (string(x) && COLOR.test(x));
/** @type {Record<string, (x: any) => boolean>} */
const CARD_VALUES = {
  title: filled, description: string, column: filled, epic: string, group: string, parent: string, type: string, size: string, blocked: string, paused: string,
  creator: string, createdAt: string, doneAt: string, tags: strings, dependsOn: strings, owners: strings, archived: flag, estimateH: positive, order: Number.isFinite,
  priority: (x) => ['high', 'medium', 'low'].includes(x), due: (x) => x === '' || (string(x) && isDay(x)),
  validations: (x) => Array.isArray(x) && x.every((v) => isObject(v) && string(v.name) && flag(v.ok)),
};
/** @type {Record<string, (x: any) => boolean>} */
const EPIC_VALUES = {
  title: filled, description: string, color, completed: flag, archived: flag,
  groups: (x) => Array.isArray(x) && x.every((g) => isObject(g) && string(g.code) && string(g.title)) && once(x, 'code').length === x.length,
};
/** @type {Record<string, Record<string, (x: any) => boolean>>} */
const VALUES = { card: CARD_VALUES, epic: EPIC_VALUES };
/** @param {Op} op */
function fits({ op, kind, field, value }) {
  if (op === 'delete') return true;
  if (!filled(field)) return false;
  if (!Object.hasOwn(VALUES, kind) || !(op === 'set' || LIST_OPS.includes(op))) return true;
  if (LOCAL_FIELDS.includes(field)) return false;
  const rule = Object.hasOwn(VALUES[kind], field) ? VALUES[kind][field] : () => true;
  if (op !== 'set') return rule(op === 'add' ? [value] : []);
  return value === undefined ? rule !== filled : rule(value);
}
/** @type {(list: unknown) => Column[]} */
const cleanColumns = (list) => once((Array.isArray(list) ? list : []).filter((c) => isObject(c) && string(c.id) && /^[\w-]+$/.test(c.id) && string(c.name) && c.name), 'id')
  .map(({ limit, ...c }) => ({ ...c, role: string(c.role) && /^[a-z][a-z0-9-]*$/.test(c.role) ? c.role : '', color: color(c.color) ? c.color : '', ...(Number.isInteger(limit) && limit > 0 && { limit }) }));
/** @type {(catalogs: Record<string, any>) => Catalogs} */
const cleanCatalogs = ({ types, sizes, validations, ...rest }) => ({
  ...rest, types: strings(types) ? [...new Set(types)] : [], validations: strings(validations) ? [...new Set(validations)] : [],
  sizes: once((Array.isArray(sizes) ? sizes : []).filter((s) => isObject(s) && filled(s.id) && positive(s.hours)), 'id'),
});
/** @type {(people: Record<string, any>) => Record<string, Person>} */
const cleanPeople = (people) => Object.fromEntries(Object.entries(people).filter(([, p]) => isObject(p))
  .map(([id, p]) => [id, { name: string(p.name) && p.name ? p.name : id, color: string(p.color) && COLOR.test(p.color) ? p.color : '#888888' }]));

// Referencias que dos cambios simultáneos pueden dejar colgando (columna o épica borradas, tipo quitado del catálogo…): se
// arreglan igual en todos los servidores para que la tarjeta se vea y se pueda editar.
/** @param {Parts} board */
function repair(board) {
  const columns = new Set((board.columns ?? []).map((c) => c.id));
  const epics = new Map(board.epics.map((e) => [e.id, e]));
  const cards = new Set(board.cards.map((c) => c.id));
  for (const card of board.cards) {
    const epic = epics.get(card.epic);
    if (columns.size && !columns.has(card.column)) card.column = [...columns][0];
    if (card.epic && !epic) card.epic = '';
    if (card.group && !epic?.groups?.some((g) => g.code === card.group)) card.group = '';
    if (card.parent && !cards.has(card.parent)) card.parent = '';
    if (Array.isArray(card.dependsOn)) card.dependsOn = card.dependsOn.filter((id) => id !== card.id && cards.has(id));
    if (board.catalogs && card.type && !board.catalogs.types?.includes(card.type)) card.type = '';
    if (board.catalogs && card.size && !board.catalogs.sizes?.some((s) => s.id === card.size)) card.size = '';
  }
  cutParentLoops(board.cards);
}

// Dos tarjetas que acaban en la misma posición de una columna se ordenan por el usuario que las puso ahí y luego por id, y
// se separan un poco para que todos los servidores las pinten igual.
/** @param {Card[]} cards @param {State['objects']} objects */
function breakTies(cards, objects) {
  /** @param {Card} card */
  const placedBy = (card) => objects.get(objectKey('card', card.id))?.authors.order ?? '';
  // Sin localeCompare: ordena según el idioma de cada equipo.
  /** @param {string} a @param {string} b */
  const compare = (a, b) => (a < b ? -1 : Number(a > b));
  const sorted = [...cards].sort((a, b) => compare(a.column, b.column) || a.order - b.order || compare(placedBy(a), placedBy(b)) || idNumber(a.id) - idNumber(b.id));
  sorted.forEach((card, i) => {
    const previous = sorted[i - 1];
    if (previous?.column === card.column && card.order <= previous.order) card.order = previous.order + 1e-9;
  });
}

// El tablero compartido que sale de la reproducción. Solo lleva lo que hay en los diarios (en una épica compartida no van ni
// el título ni el plazo de archivado), y deja fuera las tarjetas y épicas de las que aún no ha llegado la creación.
/** @param {State} state */
function materialize(state) {
  /** @type {Parts & Record<string, any>} */
  const board = { epics: [], cards: [], ext: {}, people: cleanPeople(state.people), next: { ...state.next } };
  for (const object of state.objects.values()) {
    const value = structuredClone(object.value);
    if (object.deleted) continue;
    if (object.kind === 'card') {
      if ('title' in value && 'column' in value) board.cards.push(/** @type {any} */ ({ ...value, id: String(object.id), conflicts: structuredClone(object.conflicts) }));
    } else if (object.kind === 'epic') {
      if ('title' in value) board.epics.push(/** @type {Epic} */ ({ ...value, id: object.id }));
    } else if (object.kind === 'columns') {
      const columns = cleanColumns(value.columns);
      if (columns.length) board.columns = columns;
    } else if (object.kind === 'catalogs') board.catalogs = cleanCatalogs(value);
    else if (object.kind === 'board') {
      if (string(value.title) && value.title) board.title = value.title;
      if (positive(value.archiveAfterH)) board.archiveAfterH = value.archiveAfterH;
    } else if (object.kind === 'extensions') board.extensions = Object.fromEntries(Object.entries(value).filter(([, settings]) => isObject(settings)));
    else if (object.kind.startsWith('ext:')) board.ext[object.kind.slice(4)] = value;
    // Cualquier otra cosa se deja fuera: un diario solo cambia lo que se comparte.
  }
  repair(board);
  breakTies(board.cards, state.objects);
  return { board, objects: state.objects, born: state.born, people: state.people };
}

// Una entrada con la forma de siempre. Los nombres los escribe otra persona y acaban siendo campos de objetos: el reloj tiene que ser un
// reloj, y ninguno puede ser de los que ya tiene cualquier objeto (toString…): se leerían como si los hubiera puesto alguien.
const HLC = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)\/\d{4}\/./;
/** @param {unknown} x */
const isName = (x) => x === undefined || x === null || (typeof x === 'string' && x !== 'prototype' && !(x in Object.prototype));
// El id de una tarjeta o una épica acaba en direcciones de la API: solo T-n y E-n.
/** @type {Record<string, RegExp>} */
const ID = { card: /^T-\d{1,9}$/, epic: /^E-\d{1,9}$/ };
// Un valor con miles de niveles agota la pila al copiarlo. Y un número que no se escribiría igual (1e999 se lee como infinito y se escribe
// como null) valdría con la firma de otro: Atalaya nunca lo escribe.
/** @type {(x: unknown, left?: number) => boolean} */
const isPlain = (x, left = 35) => (typeof x === 'number' ? Number.isFinite(x) && !Object.is(x, -0) : typeof x !== 'object' || x === null || (left > 0 && Object.values(x).every((v) => isPlain(v, left - 1))));
/** @param {unknown} op @returns {op is Op} */
const isOp = (op) => isObject(op) && typeof op.kind === 'string' && [op.kind.replace(/^ext:/, ''), op.id, op.field].every(isName)
  && (Object.hasOwn(ID, op.kind) ? ID[op.kind].test(op.id) : (op.id ?? null) === null) && [op.born, op.base].every((x) => x === undefined || string(x))
  && (op.refs === undefined || (isObject(op.refs) && Object.values(op.refs).every(string))) && (op.op !== 'reorder' || Array.isArray(op.value));
/** @param {any} entry @returns {entry is Line} */
const isEntry = (entry) => isPlain(entry) && typeof entry?.hlc === 'string' && Number.isFinite(Date.parse(HLC.exec(entry.hlc)?.[1] ?? '')) && isName(entry.by) && Array.isArray(entry.ops) && entry.ops.every(isOp);

// Las líneas completas de un trozo de diario. La última sin \n se deja para la siguiente lectura (aún se está escribiendo) y
// una línea rota en medio se salta. open descifra cada una.
/** @param {Buffer} buffer @param {(value: any) => any} [open] */
function parseLines(buffer, open = (value) => value) {
  const used = buffer.lastIndexOf(0x0a) + 1;
  const entries = [];
  let broken = 0;
  for (const line of buffer.subarray(0, used).toString('utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const entry = open(JSON.parse(line));
      if (isEntry(entry)) entries.push(entry);
      else broken++;
    } catch {
      broken++;
    }
  }
  return { entries, used, broken };
}

module.exports = { FORMAT, COLOR, formatHlc, hlcTime, newClock, tick, observe, diff, replay, applyEntry, prefer, materialize, repair, parseLines, objectKey, refsOf, merge3 };
