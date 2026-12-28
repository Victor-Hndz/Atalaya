'use strict';
// Compartir un tablero o una épica por una carpeta compartida (OneDrive, SharePoint, una unidad de red). Cada equipo escribe
// solo su diario (journal-<nodo>.jsonl) y su presencia (presence-<nodo>.json), cifrados (seal.js), lee los de los demás y
// reconstruye el tablero reproduciéndolos todos en orden de reloj; el tablero local queda como caché. El diario propio se
// escribe primero en <datos>/ext/share/<id>/ y se copia a la carpeta compartida: si OneDrive lo pierde o lo retiene, se
// rehace. Formato en docs/ia/sharing.md.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const J = require('./journal.js');
const { findPlaces, showFolder, folderName } = require('./places.js');
const { FORMAT, PLAIN, newKey, codeOf, readCode, boxOf } = require('./seal.js');
const { PRINT, identityOf, linkOf, signLine, checkLine, whoWrote } = require('./sign.js');
const { ROLES, can, judge } = require('./roles.js');
const { isVersionable, repoOf } = require('../../core/server.js');

// Segundos que dura la presencia sin renovarla, cada cuánto se renueva, el mínimo entre dos escrituras (OneDrive no llega a
// subir un fichero que se reescribe cada segundo) y cuánto se resalta un cambio ajeno.
const PRESENCE_S = 60;
const HEARTBEAT_S = 20;
const PRESENCE_MIN_S = 3;
const RECENT_S = 120;
const ID = /^[\w-]+$/;
// Lo que se lee de una vez de un diario, y lo más que ocupan los demás ficheros: en la carpeta puede escribir cualquiera que la vea.
const CHUNK = 128e6;
const SMALL = 1e6;
// Cuánto puede ir adelantada la hora de otro equipo. Una línea con más espera a que llegue esa hora: si no, ganaría a todo para siempre.
const AHEAD_MS = 24 * 3600e3;
// Campos de texto de la tarjeta con valores cerrados (un id o un catálogo): un conflicto en ellos se resuelve eligiendo uno
// de los valores, nunca escribiéndolo a mano.
const CHOICES = ['column', 'epic', 'group', 'parent', 'priority', 'type', 'size'];
// Estado de cada tablero compartido, por el objeto del tablero (cada servidor carga los suyos).
const runtimes = new WeakMap();

function same(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function withoutMeta(card) {
  return Object.fromEntries(Object.entries(card).filter(([k]) => !['version', 'updatedAt', 'updatedBy'].includes(k)));
}

// La clave de un tablero vive en este equipo, fuera del tablero: así no sale en una copia JSON, en el historial ni en lo que lee una IA.
const keyFile = (ctx, id) => path.join(ctx.dir, id, 'key');

// Vacía si no está o si no se puede abrir: con otra cuenta del equipo o en otro equipo (app/protect.js). Con permisos hace falta también la
// de firmar: lo escrito con otra no valdría para nadie.
function readKey(ctx, id, owner = '') {
  if (owner && identity(ctx).loose) return '';
  try { return ctx.readSecret(keyFile(ctx, id)); } catch { return ''; }
}

function saveKey(ctx, id, key) {
  // Se entra con la que firme: si la suya no se podía abrir, la de ahora pasa a ser la de este equipo.
  const own = identity(ctx);
  if (own.loose) {
    ctx.writeSecret(identityFile(ctx), JSON.stringify(own.jwk));
    own.loose = false;
  }
  ctx.writeSecret(keyFile(ctx, id), key);
}

// La clave con la que firma este Atalaya, la misma en todos sus tableros, y las de otras personas que esta ha confirmado, por huella.
// Ninguna de las dos sale de este equipo.
// loose: la guardada no se puede abrir ahora. Se usa otra, sin guardarla, hasta que se abra o se entre en un tablero con ella.
// ponytail: en un tablero sin cifrar, de una versión anterior, se firma con ella y cambia en cada arranque; se arregla al cifrarlo.
const identities = new Map();
const identityFile = (ctx) => path.join(ctx.dir, 'identity.json');
function identity(ctx) {
  const file = identityFile(ctx);
  const known = identities.get(file);
  if (known && !known.loose) return known;
  let text = '';
  try { text = ctx.readSecret(file); } catch {
    if (known) return known;
    text = 'loose';
  }
  let saved = null;
  try { saved = JSON.parse(text); } catch { /* la primera vez no hay */ }
  const own = identityOf(saved);
  const loose = text === 'loose';
  if (own.jwk !== saved && !loose) ctx.writeSecret(file, JSON.stringify(own.jwk));
  identities.set(file, { ...own, loose, confirmed: readConfirmed(ctx), changes: 0 });
  return identities.get(file);
}
const confirmedFile = (ctx) => path.join(ctx.dir, 'confirmed.json');
function readConfirmed(ctx) {
  try { return { ...JSON.parse(fs.readFileSync(confirmedFile(ctx), 'utf8')) }; } catch { return {}; }
}
// who: { by, name }, o null para quitarla.
function confirm(ctx, print, who) {
  const own = identity(ctx);
  if (who) own.confirmed[print] = who;
  else delete own.confirmed[print];
  own.changes++;
  ctx.writeJson(confirmedFile(ctx), own.confirmed);
}

// La invitación llega de la mano de quien invita y lleva su huella: queda confirmado. Su nombre se sabrá al leer lo que firme.
function trust(ctx, print) {
  const own = identity(ctx);
  if (print && print !== own.print && !own.confirmed[print]) confirm(ctx, print, { by: '', name: '' });
}

// De quién es una línea. Cada firma se comprueba una vez.
// ponytail: comprobar 10.000 líneas al abrir tarda cerca de un segundo; si pesa, guardar las ya comprobadas.
function checkOf(rt, entry) {
  if (!rt.checked.has(entry)) {
    const print = checkLine(rt.id, entry);
    // Con permisos, el nombre del equipo sale de su clave: nadie puede escribir con la hora y el equipo de otro.
    const own = !rt.owner || (print.length === 16 && entry.hlc.split('/')[2].startsWith(nodeOf(rt.box, entry.pub)));
    rt.checked.set(entry, own ? print : 'invalid');
  }
  return rt.checked.get(entry);
}
const nodeOf = (box, pub) => `${box.node(pub, 'key')}-`;

// Con permisos: lo que vale de cada línea y el permiso de cada persona.
function judged(rt) {
  const version = `${rt.entries.size} ${rt.clashes.size}`;
  if (rt.judged?.version !== version) rt.judged = { version, ...judge([...rt.entries.values()], { owner: rt.owner, check: (entry) => checkOf(rt, entry) }) };
  return rt.judged;
}
const validOf = (rt) => (rt.owner ? judged(rt).entries : [...rt.entries.values()]);
// El permiso de este equipo; vacío mientras un dueño no le dé uno. Sin permisos, todos pueden todo.
const roleOf = (ctx, rt) => (!rt.owner ? 'owner' : rt.locked ? '' : judged(rt).members.get(identity(ctx).print)?.role ?? '');
const REFUSALS = {
  '': 'an owner of this shared board has not given you permission yet: until then you can only read it',
  reader: 'you can only read this shared board: ask an owner for permission to change it',
  editor: 'only an owner of this shared board can change that',
};

// Quién ha escrito en el tablero y de quién es cada línea.
function writersOf(ctx, rt) {
  const own = identity(ctx);
  const version = `${rt.entries.size} ${rt.clashes.size} ${rt.fakes.size} ${own.changes}`;
  if (rt.writers?.version !== version) {
    const { members, ignored } = rt.owner ? judged(rt) : { members: new Map(), ignored: new Map() };
    // Con permisos, a quien un dueño ha dado uno ya lo ha comprobado él.
    const vouched = Object.fromEntries([...members].filter(([, m]) => m.by).map(([print, { by }]) => [print, { by, name: '' }]));
    const found = whoWrote([...rt.entries.values()], { check: (entry) => checkOf(rt, entry), clashes: rt.clashes, me: own.print, confirmed: { ...vouched, ...own.confirmed } });
    rt.writers = { version, marks: found.marks, signers: found.signers.map((s) => ({ ...s, ...(rt.owner && { role: members.get(s.print)?.role ?? '', ignored: ignored.get(s.print) ?? 0 }) })) };
    // Quien invitó se confirmó por la huella de la invitación, antes de saber su nombre.
    const named = rt.writers.signers.filter((s) => s.by && own.confirmed[s.print]?.by === '');
    for (const s of named) confirm(ctx, s.print, { by: s.by, name: s.name });
    if (named.length) return writersOf(ctx, rt);
    rt.writers.signers.push(...[...rt.fakes].map(([by, name]) => ({ print: '', by, name, was: '', state: 'invalid', broken: false, role: '', ignored: 0 })));
  }
  return rt.writers;
}

function shareDir(rt) {
  return path.join(rt.folder, rt.id);
}

// Un fichero de la carpeta, que han podido dejar otros: ni un enlace, que llevaría a otro sitio del equipo, ni algo que no acaba nunca.
const fileStat = (file) => {
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() !== false) return null;
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat?.isFile() ? stat : null;
};
function readSmall(file) {
  if (!((fileStat(file)?.size ?? Infinity) <= SMALL)) throw new Error('not a plain small file');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const string = (x) => (typeof x === 'string' ? x : '');

function journalName(node) {
  return `journal-${node}.jsonl`;
}

function readRange(file, start, end) {
  const buffer = Buffer.alloc(end - start);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, buffer, 0, buffer.length, start);
  } finally {
    fs.closeSync(fd);
  }
  return buffer;
}

const isLate = (entry, now) => Date.parse(J.hlcTime(entry.hlc)) > now + AHEAD_MS;

// Lo nuevo de un diario desde lo ya leído. Si el diario propio desaparece o encoge, se vuelve a copiar entero.
function readJournal(rt, file, own, now) {
  const size = fileStat(file)?.size;
  if (size === undefined) {
    if (own) rt.mirrored.clear();
    rt.offsets.delete(file);
    return 0;
  }
  let offset = rt.offsets.get(file) ?? 0;
  if (size < offset) offset = 0;
  if (own && offset === 0) rt.mirrored.clear();
  let fresh = 0;
  while (offset < size) {
    let read;
    try {
      read = J.parseLines(readRange(file, offset, Math.min(size, offset + CHUNK)), (line) => rt.box.open('journal', line));
    } catch {
      break;
    }
    if (read.broken) console.error(`Atalaya: ${read.broken} broken lines skipped in ${file}`);
    if (!read.used) break;
    offset += read.used;
    rt.offsets.set(file, offset);
    for (const entry of read.entries) {
      if (own) rt.mirrored.add(entry.hlc);
      // Con permisos, una línea que no es de quien dice no compite con la buena: con su misma hora, la quitaría.
      if (rt.owner && checkOf(rt, entry) === 'invalid') {
        if (rt.fakes.size < 20) rt.fakes.set(string(entry.by), string(entry.person?.name) || string(entry.by));
        continue;
      }
      const list = isLate(entry, now) ? rt.later : rt.entries;
      const known = list.get(entry.hlc);
      if (known && (same(known, entry) || (rt.owner && known.sig === entry.sig))) continue;
      if (known) rt.clashes.add(entry.hlc);
      if (known && J.prefer(known, entry) === known) continue;
      list.set(entry.hlc, entry);
      if (list === rt.entries) fresh++;
    }
  }
  return fresh;
}

// Todos los diarios de la carpeta (también las copias en conflicto que haga OneDrive: las entradas repetidas cuentan una vez).
function readJournals(rt, now) {
  rt.online = !rt.locked && fs.existsSync(rt.folder);
  if (!rt.online) return 0;
  const dir = shareDir(rt);
  const names = new Set([journalName(rt.node), ...(fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^journal-.+\.jsonl$/.test(f)) : [])]);
  let fresh = 0;
  for (const name of names) fresh += readJournal(rt, path.join(dir, name), name === journalName(rt.node), now);
  for (const [hlc, entry] of rt.later) {
    if (isLate(entry, now)) continue;
    rt.later.delete(hlc);
    rt.entries.set(hlc, entry);
    fresh++;
  }
  return fresh;
}

// Copia a la carpeta compartida las entradas propias que aún no están.
function mirror(ctx, rt) {
  if (!rt.online) return;
  const missing = [...rt.entries.values()].filter((e) => e.hlc.endsWith(`/${rt.node}`) && !rt.mirrored.has(e.hlc)).sort((a, b) => (a.hlc < b.hlc ? -1 : 1));
  if (!missing.length) return;
  const file = path.join(shareDir(rt), journalName(rt.node));
  // Un enlace con el nombre de este diario lo ha puesto otro, para que se escriba en otro sitio: se quita el enlace, no lo que señala.
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) fs.rmSync(file);
  ctx.appendLine(file, missing.map((e) => `${JSON.stringify(rt.box.seal('journal', e))}\n`).join(''));
  for (const entry of missing) rt.mirrored.add(entry.hlc);
}

// El estado de un tablero compartido; al crearlo lee el diario propio y los de la carpeta, para que la primera escritura
// local ya sepa qué tarjetas existen y cuándo nacieron.
function runtimeOf(ctx) {
  const { folder, id, epic = '', encrypted, owner = '' } = ctx.board.extensions.share ?? {};
  if (!folder || !id) return null;
  const known = runtimes.get(ctx.board);
  const same = known?.id === id && known.folder === folder;
  // Uno sin su clave la vuelve a buscar: el almacén del sistema puede haber tardado en abrirse.
  if (same && !(known.locked && readKey(ctx, id, owner))) return known;
  const key = readKey(ctx, id, owner);
  const box = key ? boxOf(id, key, owner) : PLAIN;
  const computer = box.node(ctx.user.id, ctx.services.hostname ?? os.hostname());
  const node = owner && key ? `${nodeOf(box, identity(ctx).pub)}${computer.slice(0, 8)}` : computer;
  const rt = {
    // locked: va cifrado y falta la clave. No se lee ni se escribe nada; sobre todo, nada sin cifrar.
    // owner: la huella del primer dueño, si el tablero va con permisos.
    id, folder, epic, owner, node, key, box, locked: Boolean(encrypted) && !key, online: true, fresh: true, wrote: 0,
    master: path.join(ctx.dir, id, journalName(node)),
    // clashes: relojes que han llegado con dos contenidos; checked: lo que dio la firma de cada entrada.
    // fakes: con permisos, quién firma lo que no vale, por usuario.
    clashes: new Set(), checked: new WeakMap(), fakes: new Map(),
    entries: new Map(), later: new Map(), offsets: new Map(), mirrored: new Set(), presence: [], recent: new Map(), mine: { card: '', field: '', until: 0 },
  };
  const now = ctx.now().getTime();
  if (fs.existsSync(rt.master)) for (const entry of J.parseLines(fs.readFileSync(rt.master)).entries) (isLate(entry, now) ? rt.later : rt.entries).set(entry.hlc, entry);
  readJournals(rt, now);
  rt.state = J.replay(validOf(rt));
  runtimes.set(ctx.board, rt);
  if (same) sendMade(ctx, rt);
  return rt;
}

// Lo creado en este equipo mientras faltaba la clave.
function sendMade(ctx, rt) {
  const hlc = J.tick(rt.state.clock, ctx.now().getTime(), rt.node);
  const unshared = unsharedOf(ctx);
  const made = (kind, list) => list.filter((x) => !rt.state.objects.has(J.objectKey(kind, x.id))).flatMap((x) => opsOf(rt, { kind, id: x.id, before: null, after: x }, hlc, unshared));
  const ops = [...made('epic', ctx.board.epics), ...made('card', ctx.board.cards)].filter((op) => can(roleOf(ctx, rt), op.kind));
  if (ops.length) record(ctx, rt, hlc, ops);
}

function boardPart(board) {
  return board && { title: board.title, archiveAfterH: board.archiveAfterH };
}

const omit = (value, keys) => (value && keys?.length ? Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key))) : value);

// Lo que no va a la carpeta: las extensiones privadas (nombre, ajustes, datos y campos), salvo las que alguien ha elegido compartir,
// y los ajustes que cada extensión marca como private. private falta en lo compartido con versiones anteriores: va todo, como iba.
// Que otro miembro nombre una privada de este equipo no basta para que salga: solo cuenta lo elegido aquí.
function unsharedOf(ctx) {
  const { extensions, settings } = ctx.unshared();
  const allowed = ctx.board.extensions.share?.private;
  const hidden = allowed ? extensions.filter((e) => !allowed.includes(e.name)) : [];
  return { names: hidden.map((e) => e.name), settings, card: hidden.flatMap((e) => e.card), epic: hidden.flatMap((e) => e.epic) };
}

const sharedPart = (extensions, { names, settings }) => extensions
  && Object.fromEntries(Object.entries(omit(extensions, ['share', ...names])).map(([name, value]) => [name, omit(value, settings[name])]));

// Las extensiones que otro miembro ha encendido o configurado y que aquí esperan a que la persona lo acepte: usan un programa con su
// sesión (leerían GitHub o Azure por orden de otro), las ha instalado ella, son privadas o no están en este equipo. Devuelve
// [{name, settings, on, missing}].
function pendingOf(ctx, rt) {
  const unshared = unsharedOf(ctx);
  const part = (extensions) => sharedPart(extensions, { names: [], settings: unshared.settings });
  const mine = part(ctx.board.extensions);
  // Sin materialize, que copia el tablero entero: esto se pide en cada vista. Los ajustes que no son un objeto no cuentan (journal.js).
  return Object.entries(part(rt.state.objects.get(J.objectKey('extensions', null))?.value ?? {}))
    .filter(([, settings]) => typeof settings === 'object' && settings !== null && !Array.isArray(settings))
    .filter(([name, settings]) => unshared.names.includes(name) || (ctx.consentOf(name) !== 'free' && !same(settings, mine[name])))
    .map(([name, settings]) => ({ name, settings, on: name in mine, missing: ctx.consentOf(name) === 'missing' }));
}

// Lo que de un cambio local va al diario: el modo y la configuración de share son de cada equipo, y en una épica compartida
// solo cuentan esa épica, sus tarjetas (una que sale es una baja y una que entra, un alta), las columnas, los catálogos y las
// extensiones con sus ajustes; no sus datos, que son del tablero entero.
function scope(rt, change, unshared) {
  const { kind, id } = change;
  const [before, after] = kind === 'card' || kind === 'epic' ? [omit(change.before, unshared[kind]), omit(change.after, unshared[kind])] : [change.before, change.after];
  if (kind === 'board') return rt.epic ? null : { before: boardPart(before), after: boardPart(after) };
  if (kind === 'extensions') return { before: sharedPart(before, unshared), after: sharedPart(after, unshared) };
  if (kind.startsWith('ext:') && (rt.epic || unshared.names.includes(kind.slice(4)))) return null;
  if (kind === 'epic' && rt.epic && id !== rt.epic) return null;
  if (kind !== 'card' || !rt.epic) return { before, after };
  const wasIn = before?.epic === rt.epic;
  const isIn = after?.epic === rt.epic;
  if (!wasIn && !isIn) return null;
  return { before: wasIn ? before : null, after: isIn ? after : null };
}

function inScope(rt, kind, item) {
  if (!rt.epic) return true;
  return kind === 'card' ? item.epic === rt.epic : item.id === rt.epic;
}

// Una operación con el nacimiento de su tarjeta o épica, el reloj del valor del que partía (base) y el nacimiento de las
// tarjetas o épicas a las que apunta (refs).
function stamp(rt, op, hlc) {
  const object = rt.state.objects.get(J.objectKey(op.kind, op.id));
  const born = op.kind === 'card' || op.kind === 'epic' ? object?.born ?? `${hlc} ${op.id}` : undefined;
  const base = op.op === 'set' || op.op === 'reorder' ? object?.clocks[op.field] : undefined;
  const refs = J.refsOf(rt.state, op);
  return { ...op, ...(born && { born }), ...(base && { base }), ...(refs && { refs }) };
}

function opsOf(rt, change, hlc, unshared) {
  const scoped = scope(rt, change, unshared);
  if (!scoped) return [];
  return J.diff(change.kind, change.id, scoped.before, scoped.after).map((op) => stamp(rt, op, hlc));
}

function record(ctx, rt, hlc, ops, extra = {}) {
  const role = roleOf(ctx, rt);
  if (!ops.every((op) => can(role, op.kind))) throw ctx.error(REFUSALS[role], 403);
  const own = identity(ctx);
  rt.last ??= [...rt.entries.values(), ...rt.later.values()].filter((e) => e.pub === own.pub && Number.isSafeInteger(e.n)).sort((a, b) => b.n - a.n).find((e) => checkLine(rt.id, e) === own.print);
  const entry = signLine(rt.id, { v: J.FORMAT, hlc, by: ctx.user.id, person: { name: ctx.user.name, color: ctx.user.color }, next: { ...ctx.board.next }, ops, ...extra }, own, rt.last);
  rt.last = entry;
  ctx.appendLine(rt.master, `${JSON.stringify(entry)}\n`);
  rt.entries.set(hlc, entry);
  J.applyEntry(rt.state, entry);
  mirror(ctx, rt);
}

// Si los diarios llevan de una extensión más de lo que hoy deja en el tablero: lo escribió una versión anterior y ahí sigue.
function leaked(ctx, rt) {
  if (rt.leaked?.size !== rt.entries.size) {
    const spills = ({ op, kind = '', field, value }) => {
      if (!String(kind).startsWith('ext:') || (op !== 'set' && op !== 'add') || value === undefined) return false;
      const data = { [field]: op === 'add' ? [value] : value };
      return !same(ctx.keep(kind.slice(4), data), data);
    };
    rt.leaked = { size: rt.entries.size, found: validOf(rt).some((e) => e.ops.some(spills)) };
  }
  return rt.leaked.found;
}

// El estado actual de lo que se comparte, como altas: el volcado al pasar de privado a compartido.
function snapshotOps(ctx, rt, hlc) {
  const board = ctx.board;
  const unshared = unsharedOf(ctx);
  const parts = [
    ['columns', null, board.columns], ['catalogs', null, board.catalogs], ['extensions', null, board.extensions], ['board', null, board],
    ...Object.keys(board.ext).map((name) => [`ext:${name}`, null, board.ext[name]]),
    ...board.epics.map((e) => ['epic', e.id, e]), ...board.cards.map((c) => ['card', c.id, c]),
  ];
  return parts.flatMap(([kind, id, after]) => opsOf(rt, { kind, id, before: null, after }, hlc, unshared));
}

// Una tarjeta o épica privada con el mismo id que una compartida que llega (en una épica compartida, el resto del tablero no
// se comparte) pasa al siguiente id libre, con sus referencias.
function moveAside(ctx, rt, kind, item) {
  const board = ctx.board;
  const prefix = kind === 'card' ? 'T' : 'E';
  let n = Math.max(board.next[prefix], rt.state.next[prefix]);
  while (board[`${kind}s`].some((x) => x.id === `${prefix}-${n}`) || rt.state.objects.has(J.objectKey(kind, `${prefix}-${n}`))) n++;
  const id = `${prefix}-${n}`;
  board.next[prefix] = n + 1;
  ctx.set(kind, item.id, null);
  ctx.set(kind, id, { ...item, id });
  for (const card of board.cards) {
    const refs = kind === 'card'
      ? { parent: card.parent === item.id ? id : card.parent, dependsOn: card.dependsOn.map((d) => (d === item.id ? id : d)) }
      : { epic: card.epic === item.id ? id : card.epic };
    if (Object.entries(refs).some(([k, v]) => !same(card[k], v))) ctx.set('card', card.id, { ...card, ...refs });
  }
}

// Lleva al tablero local una tarjeta o épica del tablero compartido: igual, nueva, cambiada o borrada (lápida). En una épica compartida,
// lo que quede fuera de ella no entra: el resto del tablero no se comparte.
function applyItem(ctx, rt, object, value) {
  const list = ctx.board[`${object.kind}s`];
  const local = list.find((x) => x.id === object.id);
  if (value === null || !inScope(rt, object.kind, value)) {
    if (!local || !inScope(rt, object.kind, local)) return false;
    ctx.set(object.kind, object.id, null);
    return true;
  }
  if (local && !inScope(rt, object.kind, local)) moveAside(ctx, rt, object.kind, local);
  const current = list.find((x) => x.id === object.id);
  const meta = object.kind === 'card' ? { version: current?.version ?? 0, updatedAt: object.at, updatedBy: object.by } : {};
  const next = { ...(current ?? {}), ...value, ...meta };
  if (current && same(withoutMeta(current), withoutMeta(next))) return false;
  ctx.set(object.kind, object.id, next);
  return true;
}

// Las columnas y los catálogos de una épica compartida son los del tablero entero: si otro quita una columna, las tarjetas que no están en
// los diarios no se quedan en una que ya no existe.
function repairRest(ctx) {
  const { columns, catalogs, epics, cards } = structuredClone(ctx.board);
  J.repair({ columns, catalogs, epics, cards });
  const before = [...ctx.board.cards];
  cards.forEach((card, i) => { if (!same(card, before[i])) ctx.set('card', card.id, card); });
}

// Deja el tablero local como el compartido en lo que se comparte, en una sola escritura ajena (no vuelve al diario).
function apply(ctx, rt) {
  const { board: shared, objects } = J.materialize(rt.state);
  const board = ctx.board;
  const authors = [];
  let tool;
  // De quién es cada cambio que entra, con qué IA lo hizo y qué se sabe de su firma, para el historial.
  const signs = new Set();
  const { marks } = writersOf(ctx, rt);
  const from = (object) => {
    if (!object) return;
    authors.push(object.by);
    tool = rt.entries.get(object.hlc)?.with;
    const mark = marks.get(object.hlc);
    if (mark && mark !== identity(ctx).print) signs.add(mark);
  };
  const part = (kind) => objects.get(J.objectKey(kind, null));
  if (!rt.epic && shared.title !== undefined && !same(boardPart(shared), boardPart(board))) {
    ctx.set('board', null, { title: shared.title, mode: board.mode, archiveAfterH: shared.archiveAfterH ?? board.archiveAfterH });
    from(part('board'));
  }
  for (const kind of ['columns', 'catalogs']) {
    if (!shared[kind] || same(shared[kind], board[kind])) continue;
    ctx.set(kind, null, shared[kind]);
    from(part(kind));
  }
  // Lo que no viaja se queda como lo tiene este equipo.
  const unshared = unsharedOf(ctx);
  const waiting = pendingOf(ctx, rt).map((x) => x.name);
  const mine = (name) => Object.fromEntries((unshared.settings[name] ?? []).filter((key) => board.extensions[name]?.[key] !== undefined).map((key) => [key, board.extensions[name][key]]));
  const extensions = shared.extensions && {
    // Compartir una épica no deja que los demás apaguen las extensiones del tablero.
    ...(rt.epic ? board.extensions : {}),
    ...Object.fromEntries(Object.entries(sharedPart(shared.extensions, unshared)).filter(([name]) => !waiting.includes(name)).map(([name, value]) => [name, { ...value, ...mine(name) }])),
    ...Object.fromEntries([...unshared.names, ...waiting].filter((name) => board.extensions[name]).map((name) => [name, board.extensions[name]])),
    share: board.extensions.share,
  };
  if (extensions && !same(extensions, board.extensions)) {
    ctx.set('extensions', null, extensions);
    from(part('extensions'));
  }
  const items = { card: new Map(shared.cards.map((c) => [c.id, c])), epic: new Map(shared.epics.map((e) => [e.id, e])) };
  for (const object of [...objects.values()].sort((a, b) => (a.kind === 'epic' ? -1 : 0) - (b.kind === 'epic' ? -1 : 0))) {
    if (object.kind.startsWith('ext:')) {
      if (rt.epic || unshared.names.includes(object.kind.slice(4))) continue;
      // Un equipo con una versión anterior puede mandar más de lo que la extensión deja en el tablero: aquí no entra.
      const value = object.deleted ? null : ctx.keep(object.kind.slice(4), shared.ext[object.kind.slice(4)]);
      if (!same(value, board.ext[object.kind.slice(4)])) {
        ctx.set(object.kind, null, value);
        from(object);
      }
      continue;
    }
    if (!items[object.kind]) continue;
    const value = object.deleted ? null : omit(items[object.kind].get(object.id), unshared[object.kind]);
    // Sin valor: aún no ha llegado su creación.
    if (value === undefined || !applyItem(ctx, rt, object, value)) continue;
    from(object);
    if (value && object.kind === 'card' && object.by !== ctx.user.id && rt.applied) rt.recent.set(object.id, { by: object.by, at: ctx.now().getTime() });
  }
  // Lo creado sin permiso (sin conexión, después de que se lo quitaran) no está en el tablero de los demás: aquí tampoco se queda.
  if (rt.owner && judged(rt).ignored.size) {
    const all = J.replay([...rt.entries.values()]).objects;
    for (const kind of ['epic', 'card']) {
      for (const item of [...board[`${kind}s`]]) {
        const key = J.objectKey(kind, item.id);
        if (inScope(rt, kind, item) && !objects.has(key) && all.has(key)) ctx.set(kind, item.id, null);
      }
    }
  }
  // También si otra línea con la misma hora ha tapado el alta: hay tarjetas de aquí que los diarios ya no tienen, o las que traen usan
  // columnas y catálogos que no han llegado.
  if (rt.epic || !shared.columns || !shared.catalogs || board.cards.some((c) => !items.card.has(c.id))) repairRest(ctx);
  for (const prefix of ['T', 'E']) board.next[prefix] = Math.max(board.next[prefix], shared.next[prefix]);
  Object.assign(board.people, shared.people);
  ctx.commit({ via: 'share', foreign: true, by: authors.at(-1) ?? ctx.user.id, with: tool, ...(signs.size && { signs: [...signs] }) });
  // Lo que llega al unirse o al arrancar no se resalta: solo los cambios que llegan después.
  rt.applied = true;
}

function writePresence(ctx, rt) {
  if (!rt.online) return;
  const now = ctx.now().getTime();
  const editing = rt.mine.until > now;
  ctx.writeJson(path.join(shareDir(rt), `presence-${rt.node}.json`), rt.box.seal('presence', {
    node: rt.node, by: ctx.user.id, name: ctx.user.name, color: ctx.user.color,
    card: editing ? rt.mine.card : '', field: editing ? rt.mine.field : '',
    at: new Date(now).toISOString(), until: new Date(now + PRESENCE_S * 1000).toISOString(),
  }));
  rt.wrote = now;
  rt.presenceDue = false;
}

// Escribe la presencia si ha cambiado o toca renovarla, y han pasado al menos PRESENCE_MIN_S desde la anterior.
function flushPresence(ctx, rt) {
  const now = ctx.now().getTime();
  const due = rt.presenceDue || now - rt.wrote >= HEARTBEAT_S * 1000;
  if (due && now - rt.wrote >= PRESENCE_MIN_S * 1000) writePresence(ctx, rt);
}

// La presencia de los demás que no ha caducado: si alguien cierra el portátil, desaparece sola.
function readPresence(rt, now) {
  const dir = shareDir(rt);
  if (!rt.online || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => /^presence-.+\.json$/.test(f) && f !== `presence-${rt.node}.json`)
    .flatMap((f) => {
      try {
        const p = rt.box.open('presence', readSmall(path.join(dir, f)));
        return Date.parse(p.until) > now ? [{ by: string(p.by), name: string(p.name), color: J.COLOR.test(string(p.color)) ? p.color : '', card: string(p.card), field: string(p.field), at: string(p.at) }] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.by.localeCompare(b.by));
}

function syncPresence(ctx, rt) {
  const now = ctx.now().getTime();
  flushPresence(ctx, rt);
  for (const [id, mark] of rt.recent) if (now - mark.at > RECENT_S * 1000) rt.recent.delete(id);
  const others = readPresence(rt, now);
  if (same(others, rt.presence)) return;
  rt.presence = others;
  ctx.notify();
}

// Cada pocos segundos: lee lo nuevo de los diarios, copia el propio si falta algo y, si llegó algo, reproduce y aplica.
function syncBoard(ctx) {
  const rt = runtimeOf(ctx);
  if (!rt || rt.locked) return;
  const fresh = readJournals(rt, ctx.now().getTime());
  mirror(ctx, rt);
  if (fresh) rt.fresh = true;
  if (rt.fresh) {
    rt.state = J.replay(validOf(rt));
    apply(ctx, rt);
    // Si no se ha podido guardar (el disco lleno), se vuelve a intentar aunque no llegue nada más.
    rt.fresh = false;
    // Quién escribe y con qué permiso no está en el tablero: la página se entera aparte.
    const shown = JSON.stringify(writersOf(ctx, rt).signers);
    if (rt.shown !== shown) ctx.notify();
    rt.shown = shown;
  }
  syncPresence(ctx, rt);
}

function checkFolder(ctx, value) {
  const folder = String(value ?? '').trim();
  if (!path.isAbsolute(folder)) throw ctx.error('folder must be an absolute path');
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw ctx.error(`folder not found: ${folder}`);
  // Git ejecuta lo que diga la configuración del repositorio, y la de esta carpeta puede haberla escrito otra persona. Solo se le pregunta
  // por el que contiene la carpeta personal, que es de quien usa el equipo; con cualquier otro, hay que elegir otra carpeta.
  const repo = repoOf(fs.realpathSync(folder));
  const home = repo && path.relative(repo, os.homedir());
  if (repo && (/^\.\.|:/.test(home) || isVersionable(folder))) throw ctx.error('the folder is inside a git repository: choose another one');
  return path.resolve(folder);
}

// Los tableros compartidos que hay directamente en una carpeta. here: el tablero de este Atalaya que ya está unido a él. De uno cifrado
// solo se sabe el nombre de su carpeta: para entrar hace falta la invitación.
function sharedIn(ctx, folder) {
  let names = [];
  try { names = fs.readdirSync(folder, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => d.name); } catch { /* sin permiso o ya no está */ }
  const mine = [{ id: ctx.board.id, config: ctx.config }, ...ctx.others()];
  const boards = names.filter((name) => fs.existsSync(path.join(folder, name, 'share.json'))).flatMap((name) => {
    try {
      const { id, title, epic, epicTitle, by, name: person, createdAt, box } = readSmall(path.join(folder, name, 'share.json'));
      return id === name ? [{ id, title: string(title) || path.basename(folder), epic: string(epic), epicTitle: string(epicTitle), by: string(by), name: string(person), createdAt: string(createdAt), folder, encrypted: Boolean(box), here: mine.find((b) => b.config.id === id)?.id ?? '' }] : [];
    } catch {
      return [];
    }
  });
  return { names, boards };
}

// La carpeta en la que está un tablero compartido: una de las que se dan o una de sus carpetas directas (así llega a OneDrive la que
// comparte otra persona).
function findShare(roots, id) {
  const dirs = roots.flatMap((root) => {
    try { return [root, ...fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => path.join(root, d.name))]; } catch { return []; }
  });
  return dirs.find((dir) => fs.existsSync(path.join(dir, id, 'share.json')));
}

const names = (value) => (Array.isArray(value) ? value.filter((x) => typeof x === 'string') : []);

// Guarda la configuración local (carpeta, id y épica) y el modo; no va al diario ni se deshace.
function setShare(ctx, settings, title = ctx.board.title) {
  ctx.set('extensions', null, { ...ctx.board.extensions, share: settings });
  ctx.set('board', null, { title, mode: settings.id ? 'shared' : 'private', archiveAfterH: ctx.board.archiveAfterH });
  ctx.commit({ via: 'share' });
}

function sharedRuntime(ctx) {
  const rt = runtimeOf(ctx);
  if (!rt) throw ctx.error('this board is not shared', 409);
  return rt;
}

// La ficha de un tablero (share.json) abierta con una invitación. Con permisos va firmada por su primer dueño: cualquiera que lea el tablero
// tiene la clave, y podría decir que lo que se comparte es otra cosa. El nombre que se firma no es el de un diario: una línea no vale de ficha.
const aboutOf = (id) => `${id} share`;
function openShare(ctx, file, code) {
  try {
    const info = boxOf(code.id, code.key, code.owner).open('share', readSmall(file));
    if (!code.owner || checkLine(aboutOf(code.id), info) === code.owner) return info;
  } catch { /* se dice abajo */ }
  throw ctx.error('the invitation does not open that board: ask for it again');
}

// Empieza a compartir en folder, con una clave nueva, y vuelca allí el estado del tablero.
// roles: con permisos, y este equipo es su primer dueño.
function startShare(ctx, { folder, epic, epicTitle, private: going, old = '', roles = false }) {
  const id = crypto.randomUUID();
  const key = newKey();
  saveKey(ctx, id, key);
  // Después de guardarla: es entonces cuando se sabe con cuál firma este equipo.
  const own = identity(ctx);
  const owner = roles ? own.print : '';
  const about = { title: ctx.board.title, epic, epicTitle, by: ctx.user.id, name: ctx.user.name };
  const info = boxOf(id, key, owner).seal('share', owner ? signLine(aboutOf(id), about, own) : about);
  ctx.writeJson(path.join(folder, id, 'share.json'), { format: owner ? FORMAT + 1 : FORMAT, id, createdAt: ctx.now().toISOString(), ...info });
  setShare(ctx, { folder, id, epic, encrypted: true, private: going, ...(old && { old }), ...(owner && { owner }) });
  const rt = runtimeOf(ctx);
  const hlc = J.tick(rt.state.clock, ctx.now().getTime(), rt.node);
  record(ctx, rt, hlc, snapshotOps(ctx, rt, hlc), { snapshot: true });
  rt.applied = true;
  writePresence(ctx, rt);
  return ctx.board.extensions.share;
}

/** @type {import('../atalaya').ExtensionServer} */
module.exports = {
  onChange(changes, ctx) {
    const mode = ctx.board.extensions.share?.id ? 'shared' : 'private';
    if (ctx.board.mode === mode || !changes.some((c) => c.kind === 'board' || c.kind === 'extensions')) return;
    ctx.touch('board');
    ctx.board.mode = mode;
  },
  // Lo que esta persona no puede cambiar en un tablero con permisos: la misma regla con la que los demás lo descartarían. Lo que no viaja
  // (otra épica, una extensión privada) sí puede.
  refuses(entry, ctx) {
    const rt = runtimeOf(ctx);
    if (!rt || entry.via === 'share') return '';
    const role = roleOf(ctx, rt);
    if (role === 'owner') return '';
    const unshared = unsharedOf(ctx);
    const stopped = entry.back || entry.changes.some((change) => {
      const scoped = scope(rt, change, unshared);
      return scoped && J.diff(change.kind, change.id, scoped.before, scoped.after).some((op) => !can(role, op.kind));
    });
    return stopped ? REFUSALS[role] : '';
  },
  onCommit(entry, ctx) {
    const rt = runtimeOf(ctx);
    if (!rt || rt.locked || entry.via === 'share') return;
    const hlc = J.tick(rt.state.clock, ctx.now().getTime(), rt.node);
    const unshared = unsharedOf(ctx);
    const ops = entry.changes.flatMap((change) => {
      const list = opsOf(rt, change, hlc, unshared);
      // Deshacer un borrado, rehacer un alta o volver a un momento anterior trae de vuelta lo borrado a propósito: no es un choque del que avisar.
      const back = (entry.undoes || entry.redoes || entry.back) && list.length && list[0].op !== 'delete' && rt.state.objects.get(J.objectKey(change.kind, change.id))?.deleted;
      return back ? [...list, stamp(rt, { op: 'resolve', kind: change.kind, id: change.id, field: 'deleted' }, hlc)] : list;
    });
    // Lo que escribe el servidor solo (una tarea, el autoarchivado) va como automático: no gana a un cambio que no vio.
    if (ops.length) record(ctx, rt, hlc, ops, { ...(entry.via && { auto: true }), ...(entry.with && { with: entry.with }) });
  },
  view(ctx) {
    const rt = runtimeOf(ctx);
    // Las privadas de este tablero, para elegir al compartirlo.
    if (!rt) return { shared: false, private: ctx.unshared().extensions.map((e) => e.name) };
    const now = ctx.now().getTime();
    return {
      shared: true, id: rt.id, folder: rt.folder, epic: rt.epic, node: rt.node, encrypted: rt.box !== PLAIN || rt.locked, locked: rt.locked, old: Boolean(ctx.board.extensions.share.old), online: rt.online, entries: rt.entries.size, presence: rt.presence,
      private: unsharedOf(ctx).names,
      pending: rt.locked ? [] : pendingOf(ctx, rt),
      // Cambios de un equipo con la fecha adelantada, que esperan.
      late: rt.later.size,
      leaked: !rt.locked && leaked(ctx, rt),
      // Quién ha escrito en el tablero: con qué clave firma y si esta persona la ha confirmado.
      signers: rt.locked ? [] : writersOf(ctx, rt).signers, print: identity(ctx).print,
      // Con permisos: el de este equipo ('' si espera a que le den uno), y si es del primer dueño, que es quien nombra a los demás.
      ...(rt.owner && { role: roleOf(ctx, rt), first: identity(ctx).print === rt.owner }),
      recent: Object.fromEntries([...rt.recent].map(([id, mark]) => [id, { by: mark.by, seconds: Math.max(0, RECENT_S - Math.round((now - mark.at) / 1000)) }])),
    };
  },
  routes: {
    // Tableros compartidos que hay en una carpeta, para unirse a uno.
    'GET folder': (ctx) => {
      return { boards: sharedIn(ctx, checkFolder(ctx, ctx.query.path)).boards };
    },
    // Las carpetas que este equipo ya sincroniza, con los tableros compartidos que hay en ellas o en sus carpetas directas (así
    // llega a OneDrive la que comparte otra persona), y el nombre de la que se crearía para este tablero.
    'GET places': async (ctx) => {
      const places = await (ctx.services.places ?? findPlaces)();
      const boards = places.flatMap(({ path: root }) => {
        const top = sharedIn(ctx, root);
        return [...top.boards, ...top.names.filter((name) => !ID.test(name) || !top.boards.some((b) => b.id === name)).flatMap((name) => sharedIn(ctx, path.join(root, name)).boards)];
      });
      return { places, boards, create: folderName(ctx.board.title) };
    },
    // Abre la carpeta compartida en el explorador, para dar acceso a los demás.
    'POST show': (ctx) => {
      const rt = sharedRuntime(ctx);
      if (!fs.existsSync(rt.folder)) throw ctx.error(`folder not found: ${rt.folder}`);
      (ctx.services.showFolder ?? showFolder)(rt.folder);
      return { folder: rt.folder };
    },
    // Privado → compartido: el tablero entero o una épica; su estado se vuelca al diario. Con create, dentro de folder se crea
    // una carpeta solo para este tablero, que es la que se da a los demás.
    'POST start': (ctx) => {
      if (runtimeOf(ctx)) throw ctx.error('this board is already shared', 409);
      let folder = checkFolder(ctx, ctx.body.folder);
      const epic = String(ctx.body.epic ?? '');
      const epicTitle = epic ? ctx.board.epics.find((e) => e.id === epic)?.title : '';
      if (epicTitle === undefined) throw ctx.error(`epic not found: ${epic}`);
      if (ctx.body.create === true) folder = path.join(folder, folderName(ctx.board.title));
      return { share: startShare(ctx, { folder, epic, epicTitle, private: names(ctx.body.private), roles: ctx.body.roles === true }) };
    },
    // Comparte otra vez, con otra clave y en la misma carpeta, uno de una versión anterior: el que va sin cifrar o el que lleva en sus
    // diarios lo que una extensión leyó con la sesión de alguien. Con roles, para que lleve permisos. La copia de antes (old) se
    // queda hasta que se borre con forget: los demás siguen en ella mientras no entren con la invitación nueva.
    'POST encrypt': (ctx) => {
      const rt = sharedRuntime(ctx);
      const roles = ctx.body.roles === true || Boolean(rt.owner);
      if (roleOf(ctx, rt) !== 'owner') throw ctx.error(REFUSALS.editor, 403);
      if (rt.locked || (rt.key && !leaked(ctx, rt) && !(roles && !rt.owner))) throw ctx.error('this board is already encrypted', 409);
      if (ctx.board.extensions.share.old) throw ctx.error('delete the earlier copy first', 409);
      syncBoard(ctx);
      if (!rt.online) throw ctx.error(`folder not found: ${rt.folder}`);
      const epicTitle = rt.epic ? ctx.board.epics.find((e) => e.id === rt.epic)?.title ?? '' : '';
      // Lo que ya iba a la carpeta sigue yendo.
      const { names: kept } = unsharedOf(ctx);
      const going = ctx.unshared().extensions.map((e) => e.name).filter((name) => !kept.includes(name));
      const share = startShare(ctx, { folder: rt.folder, epic: rt.epic, epicTitle, private: going, old: rt.id, roles });
      fs.rmSync(path.join(shareDir(rt), `presence-${rt.node}.json`), { force: true });
      return { share };
    },
    // Borra de la carpeta la copia de antes que dejó encrypt.
    'POST forget': (ctx) => {
      const rt = sharedRuntime(ctx);
      const { old = '', ...share } = ctx.board.extensions.share;
      if (!ID.test(old) || old === rt.id) throw ctx.error('there is no earlier copy to delete', 409);
      if (!rt.online) throw ctx.error(`folder not found: ${rt.folder}`);
      fs.rmSync(path.join(rt.folder, old), { recursive: true, force: true, maxRetries: 3 });
      ctx.set('extensions', null, { ...ctx.board.extensions, share });
      ctx.commit({ via: 'share' });
      return { share };
    },
    // Falta la clave en este equipo: la pone la invitación. Lo creado aquí mientras tanto se manda; lo cambiado se queda como lo tienen
    // los demás.
    'POST unlock': (ctx) => {
      const rt = sharedRuntime(ctx);
      if (!rt.locked) throw ctx.error('this board is not missing its key', 409);
      const code = readCode(ctx.body.invite);
      if (!code) throw ctx.error('that is not an invitation: paste it whole');
      if (code.id !== rt.id || code.owner !== rt.owner) throw ctx.error('that invitation is for another board', 409);
      const file = path.join(rt.folder, rt.id, 'share.json');
      if (!fileStat(file)) throw ctx.error(`shared board not found: ${rt.id}`, 404);
      openShare(ctx, file, code);
      saveKey(ctx, rt.id, code.key);
      trust(ctx, code.print);
      syncBoard(ctx);
      return { share: ctx.board.extensions.share };
    },
    // Confirma que una clave es de quien dice (o lo retira, con ok: false), tras comparar su código con esa persona. Solo cambia lo que
    // enseña este equipo, en todos sus tableros.
    'POST confirm': (ctx) => {
      const rt = sharedRuntime(ctx);
      const { print, ok = true } = ctx.body;
      const found = !rt.locked && PRINT.test(String(print)) && writersOf(ctx, rt).signers.find((s) => s.print === print);
      if (!found) throw ctx.error('nobody signs with that code on this board', 404);
      if (found.state === 'me') throw ctx.error('that code is yours', 409);
      confirm(ctx, print, ok === false ? null : { by: found.by, name: found.name });
      ctx.notify();
      return { signers: writersOf(ctx, rt).signers };
    },
    // Da o quita permiso a quien ya firma en el tablero, tras comparar su código: lo confirma también. Lo que esa persona haya escrito y
    // aún no haya llegado aquí va con el permiso nuevo.
    'POST role': (ctx) => {
      const rt = sharedRuntime(ctx);
      const { print, role } = ctx.body;
      if (!rt.owner) throw ctx.error('this board is shared without permissions', 409);
      if (!ROLES.includes(role)) throw ctx.error(`role must be one of: ${ROLES.join(', ')}`);
      if (roleOf(ctx, rt) !== 'owner') throw ctx.error(REFUSALS.editor, 403);
      syncBoard(ctx);
      const found = PRINT.test(String(print)) && writersOf(ctx, rt).signers.find((s) => s.print === print);
      if (!found) throw ctx.error('nobody signs with that code on this board', 404);
      if (found.state === 'me') throw ctx.error('that code is yours', 409);
      if ((role === 'owner' || found.role === 'owner') && identity(ctx).print !== rt.owner) throw ctx.error('only the first owner can name or remove other owners', 403);
      if (found.role !== role) {
        const last = [...rt.entries.values()].filter((e) => checkOf(rt, e) === print).sort((a, b) => b.n - a.n)[0];
        const hlc = J.tick(rt.state.clock, ctx.now().getTime(), rt.node);
        record(ctx, rt, hlc, [], { grant: { print, by: found.by, role, seen: { n: last.n, link: linkOf(last) } } });
        rt.fresh = true;
      }
      confirm(ctx, print, { by: found.by, name: found.name });
      syncBoard(ctx);
      ctx.notify();
      return { signers: writersOf(ctx, rt).signers };
    },
    // El código de la invitación, para dársela a otra persona: con él y la carpeta se lee todo y, sin permisos, se cambia todo. Vacío si no va cifrado.
    'GET invite': (ctx) => {
      const rt = sharedRuntime(ctx);
      return { code: rt.key ? codeOf(rt.id, rt.key, rt.owner || identity(ctx).print, Boolean(rt.owner)) : '' };
    },
    // Unirse desde un tablero vacío: con la invitación (busca sola la carpeta, salvo que se diga cuál) o, a uno sin cifrar de una
    // versión anterior, con su carpeta y su id.
    'POST join': async (ctx) => {
      const invited = ctx.body.invite !== undefined;
      const code = invited ? readCode(ctx.body.invite) : null;
      if (invited && !code) throw ctx.error('that is not an invitation: paste it whole');
      const id = code?.id ?? String(ctx.body.id ?? '');
      const roots = !invited ? [] : ctx.body.folder ? [checkFolder(ctx, ctx.body.folder)] : (await (ctx.services.places ?? findPlaces)()).map((p) => p.path);
      const found = invited ? findShare(roots, id) : ctx.body.folder;
      if (invited && !found) throw ctx.error('that shared board is not in the folders of this computer yet: wait for it to sync, or say in which folder it is', 404);
      if (runtimeOf(ctx)) throw ctx.error('this board is already shared', 409);
      if (ctx.board.cards.length || ctx.board.epics.length) throw ctx.error('join from an empty board: this one has cards or epics', 409);
      const folder = checkFolder(ctx, found);
      // Dos tableros unidos al mismo escribirían a la vez el diario de este equipo.
      const twin = ctx.others().find((b) => b.config.id === id);
      if (id && twin) throw ctx.error(`already joined in the board ${twin.title}`, 409);
      const file = path.join(folder, id, 'share.json');
      if (!ID.test(id) || !fileStat(file)) throw ctx.error(`shared board not found: ${id}`, 404);
      let info = readSmall(file);
      if (info.box && !code) throw ctx.error('this board is encrypted: join with its invitation');
      if (code) {
        info = openShare(ctx, file, code);
        saveKey(ctx, id, code.key);
        trust(ctx, code.print);
      }
      const epic = /^E-\d{1,9}$/.test(string(info.epic)) ? info.epic : '';
      if (info.epic && !epic) throw ctx.error(`shared board not found: ${id}`, 404);
      setShare(ctx, { folder, id, epic, ...(code && { encrypted: true }), ...(code?.owner && { owner: code.owner }), private: [] }, string(info.title) || ctx.board.title);
      syncBoard(ctx);
      // Una línea sin cambios, solo firmada: así los demás ven quién se ha unido y pueden confirmarlo antes de que escriba nada.
      const rt = sharedRuntime(ctx);
      if (!rt.last) record(ctx, rt, J.tick(rt.state.clock, ctx.now().getTime(), rt.node), []);
      return { share: ctx.board.extensions.share };
    },
    // Comparte también una extensión privada: su nombre, sus ajustes y sus datos van a la carpeta. No tiene vuelta atrás: lo que
    // está en los diarios ya lo tienen los demás.
    'POST private': (ctx) => {
      const rt = sharedRuntime(ctx);
      const name = String(ctx.body.name ?? '');
      const before = unsharedOf(ctx);
      if (!before.names.includes(name)) throw ctx.error(`extension not found: ${name}`, 404);
      const { share } = ctx.board.extensions;
      ctx.set('extensions', null, { ...ctx.board.extensions, share: { ...share, private: [...share.private, name] } });
      ctx.commit({ via: 'share' });
      const after = unsharedOf(ctx);
      const hlc = J.tick(rt.state.clock, ctx.now().getTime(), rt.node);
      const board = ctx.board;
      const parts = /** @type {[string, string | null, any][]} */ ([['extensions', null, board.extensions], ...board.epics.map((e) => ['epic', e.id, e]), ...board.cards.map((c) => ['card', c.id, c])]);
      const ops = parts.flatMap(([kind, id, value]) => {
        const [old, now] = [before, after].map((u) => scope(rt, { kind, id, before: null, after: value }, u)?.after);
        return now ? J.diff(kind, id, old, now).map((op) => stamp(rt, op, hlc)) : [];
      });
      if (board.ext[name]) ops.push(...opsOf(rt, { kind: `ext:${name}`, id: null, before: null, after: board.ext[name] }, hlc, after));
      record(ctx, rt, hlc, ops);
      return { private: after.names };
    },
    // Acepta en este equipo una extensión que ha encendido o configurado otro miembro (view.pending), con los ajustes que la persona ha
    // visto (settings): si han cambiado mientras tanto, se vuelven a enseñar.
    'POST accept': (ctx) => {
      const rt = sharedRuntime(ctx);
      const found = rt.locked ? undefined : pendingOf(ctx, rt).find((x) => x.name === ctx.body.name);
      if (!found) throw ctx.error(`extension not found: ${ctx.body.name}`, 404);
      if (found.missing) throw ctx.error(`extension not installed: ${found.name}`, 409);
      if (!same(found.settings, ctx.body.settings)) throw ctx.error('its settings have changed since you looked at them: look at them again', 409);
      const { share, ...extensions } = ctx.board.extensions;
      const own = Object.fromEntries((unsharedOf(ctx).settings[found.name] ?? []).flatMap((key) => (extensions[found.name]?.[key] === undefined ? [] : [[key, extensions[found.name][key]]])));
      // Solo para mí: lo elige cada persona en su equipo, nunca lo que diga otra. Al encenderla, si no dice nada, sí.
      const { onlyMe: _theirs, ...given } = found.settings;
      const alone = ctx.body.onlyMe ?? (found.on ? own.onlyMe === true : true);
      ctx.set('extensions', null, { ...extensions, [found.name]: { ...given, ...own }, share });
      if (ctx.unshared().settings[found.name]?.includes('onlyMe')) ctx.set('extensions', null, { ...ctx.board.extensions, [found.name]: { ...given, ...omit(own, ['onlyMe']), ...(alone === true && { onlyMe: true }) } });
      // Una privada también empieza a compartirse desde aquí: ya la tienen los demás.
      if (share.private && unsharedOf(ctx).names.includes(found.name)) ctx.set('extensions', null, { ...ctx.board.extensions, share: { ...share, private: [...share.private, found.name] } });
      ctx.commit({ via: 'share' });
      apply(ctx, rt);
      return { accepted: found.name };
    },
    // Compartido → privado: el tablero se queda como está y deja de sincronizarse; el diario propio sigue en la carpeta para los demás.
    'POST stop': (ctx) => {
      const rt = sharedRuntime(ctx);
      if (rt.online) fs.rmSync(path.join(shareDir(rt), `presence-${rt.node}.json`), { force: true });
      setShare(ctx, {});
      runtimes.delete(ctx.board);
      return { share: {} };
    },
    // Resuelve la marca de conflicto de un campo de una tarjeta con el valor elegido (uno de los que chocaron o, en un texto,
    // el fusionado a mano; sin value, el que ya tiene). deleted quita el aviso de una tarjeta recuperada tras borrarse. Es
    // una entrada más del diario y la marca desaparece en todos los equipos.
    'POST resolve': (ctx) => {
      const rt = sharedRuntime(ctx);
      const card = ctx.board.cards.find((c) => c.id === String(ctx.body.card ?? ''));
      if (!card) throw ctx.error(`card not found: ${ctx.body.card}`, 404);
      const field = String(ctx.body.field ?? '');
      const mark = card.conflicts?.[field];
      if (!mark) throw ctx.error(`no conflict on ${field} of ${card.id}`, 409);
      const value = 'value' in ctx.body ? ctx.body.value : card[field];
      const freeText = typeof card[field] === 'string' && typeof value === 'string' && !CHOICES.includes(field);
      const chosen = freeText || mark.values?.some((v) => same(v.value, value));
      if (field !== 'deleted' && !chosen) throw ctx.error('value must be one of the values in conflict (or, for a text, the merged text)');
      const hlc = J.tick(rt.state.clock, ctx.now().getTime(), rt.node);
      const op = field === 'deleted' ? { op: 'resolve', kind: 'card', id: card.id, field } : { op: 'set', kind: 'card', id: card.id, field, value, resolve: true };
      record(ctx, rt, hlc, [stamp(rt, op, hlc)]);
      apply(ctx, rt);
      return { card: ctx.board.cards.find((c) => c.id === card.id) };
    },
    // Qué tarjeta y campo se están editando (vacío: ninguno); la página lo renueva mientras el detalle sigue abierto.
    'POST presence': (ctx) => {
      const rt = sharedRuntime(ctx);
      rt.mine = { card: String(ctx.body.card ?? ''), field: String(ctx.body.field ?? ''), until: ctx.now().getTime() + PRESENCE_S * 1000 };
      rt.presenceDue = true;
      flushPresence(ctx, rt);
      return { ok: true };
    },
  },
  tools: [{
    name: 'resolve_conflict',
    description: 'Shared boards only. Clear the conflict mark on a field of a card (card.conflicts: two people changed it at once) with the value the user chose: one of conflicts[field].values, or for a text field the text merged by hand; without value it keeps the current one. field "deleted" dismisses the warning of a card brought back after someone deleted it. Never resolve a conflict unless the user asked for it.',
    route: 'POST resolve',
    inputSchema: {
      type: 'object',
      properties: { card: { type: 'string', description: 'Card id (T-n).' }, field: { type: 'string', description: 'A field in card.conflicts, or "deleted".' }, value: { description: 'The chosen value.' } },
      required: ['card', 'field'],
    },
  }],
  tasks: [{ seconds: 2, atStart: true, run: syncBoard }],
};
