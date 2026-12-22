#!/usr/bin/env node
'use strict';
// Servidor de Atalaya: sirve la página y guarda cada tablero en <datos>/boards/<id>.json, del que es el único escritor.
// Cada escritura queda en <datos>/boards/<id>.history.jsonl con quién, cuándo y el estado antes y después.
// Solo escucha en 127.0.0.1 y rechaza cualquier Host que no sea local.
//
//   node core/server.js [--port 6431] [--data ~/.atalaya]

const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { version: VERSION, homepage: HOMEPAGE, repository: REPOSITORY, bugs: BUGS } = require('../package.json');
const { createConnector } = require('../app/connect.js');
const { createDesktop } = require('../app/desktop.js');
const { createUpdater, relaunch, clean } = require('../app/update.js');
const { createInstaller, readOrigin, isPrivate } = require('../app/install.js');
const { notesOf } = require('../app/releases.js');
const { diagnose, dataOf } = require('../app/diagnose.js');

const DEFAULT_PORT = 6431;
const DEFAULT_DATA = path.join(os.homedir(), '.atalaya');
const PAGE = path.join(__dirname, 'page', 'index.html');
// Lo único que se sirve de core/page además de la página.
const SCRIPTS = ['/logic.js', '/icons.js', '/guide.js'];
const EXTENSIONS = path.join(__dirname, '..', 'extensions');
const MODES = ['private', 'shared'];
const PRIORITIES = ['high', 'medium', 'low'];
const COLOR = /^#[0-9a-f]{6}$/i;
const ROLE = /^[a-z][a-z0-9-]*$/;
const CARD_TEXTS = ['title', 'description', 'column', 'epic', 'group', 'parent', 'type', 'size', 'blocked'];
// owners: el primero es el principal.
const CARD_LISTS = ['tags', 'dependsOn', 'owners'];
const CARD_DEFAULTS = {
  title: '', description: '', column: '', order: 0, epic: '', group: '', parent: '', priority: 'medium',
  tags: [], dependsOn: [], type: '', size: '', estimateH: 0, validations: [], blocked: '', creator: '', owners: [], archived: false, doneAt: '',
};
// Horas que una tarjeta suelta pasa en la columna done antes de archivarse sola (0: al llegar).
const ARCHIVE_AFTER_H = 24;
// Cada cuánto se miran las sueltas que ya han cumplido el plazo.
const SWEEP_MINUTES = 10;
const UPDATE_MINUTES = 10;
// Tipos de los campos que declaran las extensiones en extension.json, con su valor por defecto.
const FIELD_TYPES = { text: '', list: [], number: 0, object: {}, json: null };
const EPIC_DEFAULTS = { title: '', color: '', description: '', groups: [], completed: false, archived: false };
// Con qué nace un tablero, en el idioma de la página que lo crea o, si no se sabe, en el del sistema.
const START_TEXTS = {
  es: { title: 'Mi tablero', imported: 'Importado', todo: 'Pendiente', doing: 'En curso', done: 'Hecho', types: ['tarea', 'error', 'mejora'], validations: ['Probado', 'Revisado'] },
  en: { title: 'My board', imported: 'Imported', todo: 'To do', doing: 'Doing', done: 'Done', types: ['task', 'bug', 'improvement'], validations: ['Tested', 'Reviewed'] },
};
const SYSTEM_LANG = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('es') ? 'es' : 'en';
const startTexts = (lang) => (Object.hasOwn(START_TEXTS, lang ?? '') ? START_TEXTS[lang] : START_TEXTS[SYSTEM_LANG]);
const startCatalogs = ({ types, validations }) => ({ types: [...types], sizes: [{ id: 'S', hours: 2 }, { id: 'M', hours: 8 }, { id: 'L', hours: 24 }], validations: [...validations] });
// Lo que cambia en cada escritura y no cuenta para saber si una tarjeta es la misma.
const META = ['version', 'updatedAt', 'updatedBy'];

function httpError(message, status = 400, extra = {}) {
  return Object.assign(new Error(message), { status, extra });
}

// T-12 → 12.
function idNumber(id) {
  return Number(String(id ?? '').split('-')[1]) || 0;
}

function newBoard(title, lang) {
  const texts = startTexts(lang);
  return {
    id: crypto.randomUUID(),
    title: title ?? texts.title,
    mode: 'private',
    archiveAfterH: ARCHIVE_AFTER_H,
    package: '',
    extensions: {},
    ext: {},
    next: { T: 1, E: 1 },
    columns: [
      { id: 'todo', name: texts.todo, role: 'todo', color: '' },
      { id: 'doing', name: texts.doing, role: 'doing', color: '' },
      { id: 'done', name: texts.done, role: 'done', color: '' },
    ],
    catalogs: startCatalogs(texts),
    people: {},
    epics: [],
    cards: [],
  };
}

// Completa los campos que falten en tableros guardados antes de que existieran.
function upgrade(board) {
  const nextId = (list) => Math.max(0, ...list.map((x) => idNumber(x.id))) + 1;
  board.epics ??= [];
  board.next ??= { T: nextId(board.cards), E: nextId(board.epics) };
  board.catalogs ??= startCatalogs(startTexts());
  board.people ??= {};
  board.package ??= '';
  board.extensions ??= {};
  board.ext ??= {};
  board.archiveAfterH ??= ARCHIVE_AFTER_H;
  board.columns = board.columns.map((c) => ({ role: '', color: '', ...c }));
  board.epics = board.epics.map((e) => ({ ...structuredClone(EPIC_DEFAULTS), version: 1, ...e }));
  // Una tarjeta hecha de antes toma como llegada a done su última edición.
  const done = doneColumns(board);
  board.cards = board.cards.map(({ owner, ...c }) => ({
    ...structuredClone(CARD_DEFAULTS), owners: owner ? [owner] : [],
    doneAt: done.has(c.column) ? c.updatedAt || c.createdAt || new Date().toISOString() : '', ...c,
  }));
  return board;
}

function doneColumns(board) {
  return new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
}

// Llegada a done (doneAt) y archivado de las sueltas. En cada escritura: una tarjeta que llega a done o se restaura estando
// en done apunta la hora (salvo si la escritura ya trae otra, como la de otro equipo), y una suelta que llega se archiva si
// el tablero no tiene plazo. Con sweep (el barrido periódico), se archivan las sueltas que llevan en done el plazo del tablero.
function syncCards(board, changes, at, sweep = false) {
  const done = doneColumns(board);
  for (const card of board.cards) {
    const before = changes.find((c) => c.kind === 'card' && c.id === card.id)?.before;
    const arrived = done.has(card.column) && !card.doneAt;
    const restored = before?.archived && !card.archived && done.has(card.column) && card.doneAt === before.doneAt;
    if (arrived || restored || (!done.has(card.column) && card.doneAt)) {
      touch(board, changes, 'card', card.id);
      card.doneAt = done.has(card.column) ? at : '';
    }
    if (card.epic || card.archived || !card.doneAt) continue;
    const due = sweep ? board.archiveAfterH > 0 && Date.parse(at) - Date.parse(card.doneAt) >= board.archiveAfterH * 36e5 : arrived && board.archiveAfterH === 0;
    if (!due) continue;
    touch(board, changes, 'card', card.id);
    card.archived = true;
  }
}

// Una épica con tarjetas, todas en la columna con rol done, se completa y se archiva; si vuelve a tener algo pendiente, se reabre y
// sale del archivo: si no, lo pendiente quedaría oculto. Archivar a mano una épica sin completar no cambia aquí.
function syncEpics(board, changes) {
  const done = new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
  for (const epic of board.epics) {
    const cards = board.cards.filter((c) => c.epic === epic.id);
    const completed = cards.length > 0 && cards.every((c) => done.has(c.column));
    if (completed === epic.completed) continue;
    touch(board, changes, 'epic', epic.id);
    epic.completed = completed;
    epic.archived = completed;
  }
}

// En Windows, renombrar sobre un fichero o añadirle líneas mientras otro proceso lo tiene abierto (el antivirus, el indexador o
// OneDrive) falla con EPERM, EBUSY o EACCES hasta que lo suelta, a veces durante segundos. Se reintenta ~300 ms sin soltar el
// hilo; si sigue bloqueado, la escritura queda a la espera y se reintenta en segundo plano: el último contenido de cada fichero
// en su temporal (que sobrevive a una caída y se recupera al cargar) y las líneas en orden.
const LOCKED = ['EPERM', 'EBUSY', 'EACCES'];
const waitingSaves = new Map();
const waitingLines = new Map();
let tmpCount = 0;
let retryTimer = null;

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Ejecuta write mientras el fichero esté bloqueado, esperando como mucho budget ms; false si sigue bloqueado.
function whileLocked(write, budget = 300) {
  for (let wait = 10, waited = 0; ; waited += wait, wait *= 2) {
    try {
      write();
      return true;
    } catch (e) {
      if (!LOCKED.includes(e.code)) throw e;
      if (waited + wait > budget) return false;
      sleep(wait);
    }
  }
}

function scheduleRetry() {
  retryTimer ??= setTimeout(retryWaiting, 200).unref();
}

function flushSave(file, budget) {
  const tmp = waitingSaves.get(file);
  try {
    if (whileLocked(() => fs.renameSync(tmp, file), budget)) return waitingSaves.delete(file);
  } catch (e) {
    waitingSaves.delete(file);
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  scheduleRetry();
  return false;
}

function flushLines(file, budget) {
  const lines = waitingLines.get(file);
  if (whileLocked(() => fs.appendFileSync(file, lines.join('')), budget)) return waitingLines.delete(file);
  scheduleRetry();
  return false;
}

// Reintenta lo que espera; con budget, sin soltar el hilo (al cerrar el servidor). Devuelve si ha quedado todo escrito.
function retryWaiting(budget = 0) {
  retryTimer = null;
  for (const [file, flush] of [...[...waitingSaves.keys()].map((f) => [f, flushSave]), ...[...waitingLines.keys()].map((f) => [f, flushLines])]) {
    try {
      flush(file, budget);
    } catch (e) {
      waitingLines.delete(file);
      console.error(`Atalaya: ${file} could not be written: ${e.message}`);
    }
  }
  return !waitingSaves.size && !waitingLines.size;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}-${++tmpCount}.tmp`;
  // flush: el contenido está en el disco antes de sustituir al fichero, para que un corte de luz no lo deje vacío.
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { flush: true });
  const older = waitingSaves.get(file);
  waitingSaves.set(file, tmp);
  if (older) fs.rm(older, { force: true }, () => {});
  return flushSave(file);
}

// Añade una línea (con su \n) detrás de las que esperan, para no desordenarlas.
function appendLine(file, line) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (waitingLines.has(file)) return waitingLines.get(file).push(line);
  waitingLines.set(file, [line]);
  return flushLines(file);
}

// Lo escrito y lo que espera a que se suelte el fichero.
function readLines(file) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  return `${text}${(waitingLines.get(file) ?? []).join('')}`.split('\n').filter(Boolean);
}

// Si quedó un temporal más nuevo que el fichero (el servidor paró mientras esperaba), pasa a ser el fichero; los demás se borran.
function recoverJson(file) {
  const dir = path.dirname(file);
  const prefix = `${path.basename(file)}.`;
  const mtime = (f) => fs.statSync(f).mtimeMs;
  const tmps = fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.tmp')).map((f) => path.join(dir, f));
  const valid = tmps.filter((f) => {
    try {
      JSON.parse(fs.readFileSync(f, 'utf8'));
      return true;
    } catch {
      return false;
    }
  });
  const newest = valid.sort((a, b) => mtime(b) - mtime(a))[0];
  if (newest && (!fs.existsSync(file) || mtime(newest) > mtime(file))) whileLocked(() => fs.renameSync(newest, file), 2000);
  for (const f of tmps) fs.rmSync(f, { force: true });
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

function boardsDir(dataDir) {
  return path.join(dataDir, 'boards');
}

function historyFile(dataDir, id) {
  return path.join(boardsDir(dataDir), `${id}.history.jsonl`);
}

function saveBoard(dataDir, board) {
  writeJson(path.join(boardsDir(dataDir), `${board.id}.json`), board);
}

function loadBoards(dataDir) {
  const dir = boardsDir(dataDir);
  if (!fs.existsSync(dir)) return [];
  const ids = new Set(fs.readdirSync(dir).filter((f) => /\.json(\.[\d-]+\.tmp)?$/.test(f)).map((f) => f.slice(0, f.indexOf('.json'))));
  return [...ids].map((id) => recoverJson(path.join(dir, `${id}.json`))).filter(Boolean);
}

function readHistory(dataDir, id) {
  return readLines(historyFile(dataDir, id)).map((line) => JSON.parse(line));
}

function loadConfig(dataDir) {
  return (fs.existsSync(dataDir) && recoverJson(path.join(dataDir, 'config.json'))) || {};
}

// Preferencias de la página: tema, idioma, filtros, vistas, tablero abierto… Si el fichero está roto se empieza sin ellas.
function loadPrefs(dataDir) {
  try {
    return (fs.existsSync(dataDir) && recoverJson(path.join(dataDir, 'prefs.json'))) || {};
  } catch (e) {
    console.error(`Atalaya: prefs.json could not be read, starting without preferences: ${e.message}`);
    return {};
  }
}

// El id es el usuario del sistema (en un contenedor, ATALAYA_USER) salvo que config.json diga otro; nombre y color se editan
// desde la página.
function loadUser(dataDir) {
  const id = process.env.ATALAYA_USER || os.userInfo().username;
  return { id, name: id, color: '#2f6fde', ...loadConfig(dataDir).user };
}

const readJsonFile = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// «>=2.1.0 <3.0.0»: condiciones separadas por espacios, todas a la vez. Sin rango vale con cualquier versión.
function satisfies(version, range = '') {
  const parts = (v) => v.split('-')[0].split('.').map(Number);
  const compare = (a, b) => { const [x, y] = [parts(a), parts(b)]; return (x[0] - y[0]) || ((x[1] ?? 0) - (y[1] ?? 0)) || ((x[2] ?? 0) - (y[2] ?? 0)); };
  return String(range).trim().split(/\s+/).filter(Boolean).every((condition) => {
    const [, op = '=', v] = /^(>=|<=|>|<|=)?(\d+(?:\.\d+){0,2})$/.exec(condition) ?? [];
    if (!v) throw new Error(`invalid version range: ${range}`);
    const c = compare(version, v);
    return { '>=': c >= 0, '<=': c <= 0, '>': c > 0, '<': c < 0, '=': c === 0 }[op];
  });
}

const isCompatible = (range) => { try { return satisfies(VERSION, range); } catch { return false; } };

// Un programa del equipo (gh, az) en el PATH, sin ejecutarlo.
function hasProgram(name) {
  const endings = process.platform === 'win32' ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';') : [''];
  return (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).some((dir) => endings.some((end) => fs.existsSync(path.join(dir, name + end))));
}

const SETTING_TYPES = { text: (v) => typeof v === 'string', number: (v) => Number.isFinite(v), boolean: (v) => typeof v === 'boolean', list: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string') };

// Una extensión de su carpeta. Un nombre repetido o un campo que choca con el núcleo o con otra extensión no vale.
function readExtension(folder, extensions, pkg = '') {
  const name = path.basename(folder);
  const manifest = readJsonFile(path.join(folder, 'extension.json'));
  if (manifest.name !== name) throw new Error(`${folder}: the name in extension.json must be the folder name`);
  if (extensions.has(name)) throw new Error(`extension ${name} is defined twice`);
  // Las que vienen con Atalaya son de su misma versión.
  if (path.dirname(folder) !== EXTENSIONS && !satisfies(VERSION, manifest.atalaya)) throw Object.assign(new Error(`extension ${name} needs Atalaya ${manifest.atalaya}`), { manifest });
  for (const [key, spec] of Object.entries(manifest.settings ?? {})) {
    if (!(spec.type in SETTING_TYPES)) throw new Error(`extension ${name}: setting ${key} has an unknown type`);
  }
  for (const [kind, core] of [['card', CARD_DEFAULTS], ['epic', EPIC_DEFAULTS]]) {
    for (const [field, spec] of Object.entries(manifest.fields?.[kind] ?? {})) {
      const taken = field in core || ['id', 'createdAt', ...META].includes(field) || [...extensions.values()].some((e) => field in (e.manifest.fields?.[kind] ?? {}));
      if (taken) throw new Error(`extension ${name}: ${kind} field ${field} is already taken`);
      if (!(spec.type in FIELD_TYPES)) throw new Error(`extension ${name}: ${kind} field ${field} has an unknown type`);
    }
  }
  const file = (x) => (fs.existsSync(path.join(folder, x)) ? path.join(folder, x) : '');
  // Cómo se usa, en how.<idioma>.md: texto, nunca HTML (lib. de la página: logic.js, howBlocks).
  const how = Object.fromEntries(['es', 'en'].filter((lang) => file(`how.${lang}.md`)).map((lang) => [lang, fs.readFileSync(file(`how.${lang}.md`), 'utf8').slice(0, 20000)]));
  return { name, package: pkg, folder, private: false, manifest, how, server: file('server.js') ? require(file('server.js')) : {}, pageFile: file('page.js') };
}

const foldersWith = (dir, file) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []).filter((name) => !name.startsWith('.')).map((name) => path.join(dir, name)).filter((folder) => fs.existsSync(path.join(folder, file)));

// Un paquete con sus extensiones (<paquete>/extensions/): entra entero o no entra. origin es null en los de config.json.
function addPackage(dir, extensions, packages, origin = null) {
  const manifest = readJsonFile(path.join(dir, 'atalaya-package.json'));
  if (!manifest.name || packages.has(manifest.name)) throw new Error(`${dir}: package without name or defined twice`);
  if (!satisfies(VERSION, manifest.atalaya)) throw Object.assign(new Error(`package ${manifest.name} needs Atalaya ${manifest.atalaya}`), { manifest, incompatible: true });
  const own = [];
  try {
    for (const folder of foldersWith(path.join(dir, 'extensions'), 'extension.json')) {
      const ext = readExtension(folder, extensions, manifest.name);
      extensions.set(ext.name, { ...ext, private: isPrivate(origin) });
      own.push(ext.name);
    }
  } catch (e) {
    for (const name of own) extensions.delete(name);
    throw Object.assign(e, { incompatible: Boolean(e.manifest), manifest });
  }
  packages.set(manifest.name, { name: manifest.name, dir, manifest, origin, private: isPrivate(origin), own });
}

// Extensiones del repo (extensions/), de los paquetes de config.json (packages: [ruta…]) y de los instalados (<datos>/packages/), y
// las que ha instalado el usuario (<datos>/extensions/). Si falla una de las primeras no se arranca; una instalada, o hecha para otra
// versión de Atalaya, se deja fuera y se dice en la sección Extensiones.
function loadExtensions(packagePaths, installed) {
  const extensions = new Map();
  const packages = new Map();
  const skipped = [];
  // De una privada no se dice el nombre en los registros.
  const skip = (kind, folder, origin, e) => {
    const hidden = isPrivate(origin);
    console.error(`Atalaya: installed ${kind} left out: ${hidden ? 'a private one; open Extensions to see why' : e.message}`);
    skipped.push({ kind, name: path.basename(folder), folder, manifest: e.manifest ?? {}, origin, private: hidden, problem: e.message });
  };
  for (const folder of foldersWith(EXTENSIONS, 'extension.json')) extensions.set(path.basename(folder), readExtension(folder, extensions));
  for (const p of packagePaths) {
    try { addPackage(path.resolve(p), extensions, packages); } catch (e) {
      if (!e.incompatible) throw e;
      skip('package', path.resolve(p), null, e);
    }
  }
  for (const folder of foldersWith(installed.package, 'atalaya-package.json')) {
    const origin = readOrigin(folder) ?? { source: '', repo: '', commit: '' };
    try { addPackage(folder, extensions, packages, origin); } catch (e) { skip('package', folder, origin, e); }
  }
  for (const folder of foldersWith(installed.extension, 'extension.json')) {
    const origin = readOrigin(folder) ?? { source: '', repo: '', commit: '' };
    try {
      extensions.set(path.basename(folder), { ...readExtension(folder, extensions), origin, private: isPrivate(origin) });
    } catch (e) { skip('extension', folder, origin, e); }
  }
  return { extensions, packages, skipped };
}

function fieldDefaults(specs) {
  return Object.fromEntries(Object.entries(specs).map(([f, s]) => [f, structuredClone(s.default ?? FIELD_TYPES[s.type])]));
}

// Campos de extensión que llegan por la API, según su tipo; los readOnly solo los escribe la propia extensión, salvo al importar
// una exportación JSON (exact), que es una copia del tablero.
function cleanFields(data, specs, clean, exact = false) {
  for (const [f, spec] of Object.entries(specs)) {
    const value = data[f];
    if ((spec.readOnly && !exact) || value === undefined) continue;
    if (spec.type === 'text') clean[f] = String(value ?? '').trim();
    else if (spec.type === 'list') clean[f] = toList(value);
    else if (spec.type === 'number') {
      if (value === null || value === '') continue;
      clean[f] = Number(value);
      if (!Number.isFinite(clean[f]) || (!spec.signed && clean[f] < 0)) throw httpError(`${f} must be a number${spec.signed ? '' : ' ≥ 0'}`);
    } else {
      if (spec.type === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value))) throw httpError(`${f} must be an object`);
      clean[f] = structuredClone(value);
    }
  }
  return clean;
}

// Ruta de una extensión ("POST prs/:key") que encaja con el método y los trozos de la URL.
function matchRoute(routes, method, parts) {
  for (const [key, handler] of Object.entries(routes ?? {})) {
    const [verb, pattern = ''] = key.split(' ');
    const segments = pattern.split('/').filter(Boolean);
    if (verb !== method || segments.length !== parts.length) continue;
    const params = {};
    if (segments.every((s, i) => (s.startsWith(':') ? Boolean((params[s.slice(1)] = parts[i])) : s === parts[i]))) return { handler, params };
  }
  return null;
}

// Los datos son privados: dentro de un repo git solo se aceptan en una ruta ignorada.
function isVersionable(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return spawnSync('git', ['check-ignore', '-q', dir], { cwd: dir }).status === 1;
}

// Un solo servidor por carpeta de datos: dos se pisarían los tableros. El cerrojo es una tubería con nombre (en Linux y macOS, un
// socket en la propia carpeta), que el sistema suelta al morir el proceso: una caída no deja la carpeta bloqueada. Devuelve si
// la carpeta estaba libre.
// ponytail: no ve a un servidor de otro equipo sobre la misma carpeta de red; haría falta un fichero que se renueve.
function lockData(dataDir) {
  const windows = process.platform === 'win32';
  const dir = fs.realpathSync.native(dataDir);
  const address = windows ? `\\\\.\\pipe\\atalaya-${crypto.createHash('sha256').update(dir).digest('hex')}` : path.join(dir, 'server.sock');
  const attempt = (last) => new Promise((ok) => {
    const lock = net.createServer((socket) => socket.destroy()).unref();
    lock.once('listening', () => ok(true));
    lock.once('error', (e) => {
      if (e.code !== 'EADDRINUSE') {
        console.error(`Atalaya: no se puede comprobar si ${dataDir} ya está en uso: ${e.message}`);
        return ok(true);
      }
      if (windows || last) return ok(false);
      // Un socket que nadie atiende quedó de una caída: se quita y se vuelve a probar.
      const probe = net.connect(address, () => { probe.destroy(); ok(false); });
      probe.once('error', () => { fs.rmSync(address, { force: true }); ok(attempt(true)); });
    });
    lock.listen(address);
  });
  return attempt(false);
}

function toList(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  return [...new Set(list.map((x) => String(x).trim()).filter(Boolean))];
}

function cleanColor(value) {
  const color = String(value ?? '').trim();
  if (color && !COLOR.test(color)) throw httpError(`invalid color: ${color} (use #rrggbb)`);
  return color;
}

function requireText(clean, field) {
  if (clean[field] !== undefined && !clean[field]) throw httpError(`${field} cannot be empty`);
}

function cleanCard(data, specs = {}, exact = false) {
  const clean = cleanFields(data, specs, {}, exact);
  for (const f of CARD_TEXTS) if (data[f] !== undefined) clean[f] = String(data[f] ?? '').trim();
  for (const f of CARD_LISTS) if (data[f] !== undefined) clean[f] = toList(data[f]);
  if (data.priority !== undefined) {
    if (!PRIORITIES.includes(data.priority)) throw httpError(`priority must be one of ${PRIORITIES.join(', ')}`);
    clean.priority = data.priority;
  }
  for (const f of ['order', 'estimateH']) {
    if (data[f] === undefined || data[f] === null || data[f] === '') continue;
    clean[f] = Number(data[f]);
    if (!Number.isFinite(clean[f]) || (f === 'estimateH' && clean[f] < 0)) throw httpError(`${f} must be a number${f === 'estimateH' ? ' ≥ 0' : ''}`);
  }
  if (data.validations !== undefined) {
    if (!Array.isArray(data.validations)) throw httpError('validations must be a list of {name, ok}');
    clean.validations = data.validations
      .filter((v) => String(v?.name ?? '').trim())
      .map((v) => ({ name: String(v.name).trim(), ok: v.ok === true }));
  }
  if (data.archived !== undefined) {
    if (typeof data.archived !== 'boolean') throw httpError('archived must be true or false');
    clean.archived = data.archived;
  }
  // doneAt lo pone el servidor; solo una copia exacta (JSON) trae el suyo.
  if (exact && typeof data.doneAt === 'string') clean.doneAt = data.doneAt;
  requireText(clean, 'title');
  return clean;
}

function checkCard(board, card) {
  if (!board.columns.some((c) => c.id === card.column)) throw httpError(`column not found: ${card.column}`);
  const epic = card.epic ? board.epics.find((e) => e.id === card.epic) : null;
  if (card.epic && !epic) throw httpError(`epic not found: ${card.epic}`);
  if (card.group && !epic) throw httpError('a group needs its epic');
  if (card.group && !epic.groups.some((g) => g.code === card.group)) throw httpError(`epic ${epic.id} has no group ${card.group}`);
  if (card.type && !board.catalogs.types.includes(card.type)) throw httpError(`type not in the catalog: ${card.type}`);
  if (card.size && !board.catalogs.sizes.some((s) => s.id === card.size)) throw httpError(`size not in the catalog: ${card.size}`);
  for (const other of card.dependsOn) {
    if (other === card.id) throw httpError(`${card.id} cannot depend on itself`);
    if (!board.cards.some((c) => c.id === other)) throw httpError(`card not found: ${other}`);
  }
  for (let p = card.parent; p; p = board.cards.find((c) => c.id === p)?.parent) {
    if (p === card.id) throw httpError(`${card.id} cannot be a subtask of itself or of its subtasks`);
    if (!board.cards.some((c) => c.id === p)) throw httpError(`card not found: ${p}`);
  }
}

function cleanColumn(data) {
  const clean = {};
  if (data.name !== undefined) clean.name = String(data.name ?? '').trim();
  if (data.role !== undefined) {
    clean.role = String(data.role ?? '').trim();
    if (clean.role && !ROLE.test(clean.role)) throw httpError(`invalid role: ${clean.role} (lowercase letters, digits and dashes)`);
  }
  if (data.color !== undefined) clean.color = cleanColor(data.color);
  requireText(clean, 'name');
  return clean;
}

function cleanEpic(data, specs = {}, exact = false) {
  const clean = cleanFields(data, specs, {}, exact);
  for (const f of ['title', 'description']) if (data[f] !== undefined) clean[f] = String(data[f] ?? '').trim();
  if (data.color !== undefined) clean.color = cleanColor(data.color);
  if (data.archived !== undefined) {
    if (typeof data.archived !== 'boolean') throw httpError('archived must be true or false');
    clean.archived = data.archived;
  }
  if (data.groups !== undefined) {
    if (!Array.isArray(data.groups)) throw httpError('groups must be a list of {code, title}');
    clean.groups = data.groups
      .map((g) => ({ code: String(g?.code ?? '').trim(), title: String(g?.title ?? '').trim() }))
      .filter((g) => g.code);
    if (new Set(clean.groups.map((g) => g.code)).size !== clean.groups.length) throw httpError('repeated group codes');
  }
  requireText(clean, 'title');
  return clean;
}

function cleanCatalogs(data) {
  const clean = {};
  for (const f of ['types', 'validations']) if (data[f] !== undefined) clean[f] = toList(data[f]);
  if (data.sizes !== undefined) {
    if (!Array.isArray(data.sizes)) throw httpError('sizes must be a list of {id, hours}');
    clean.sizes = data.sizes.map((s) => ({ id: String(s?.id ?? '').trim(), hours: s?.hours === null || s?.hours === '' ? NaN : Number(s?.hours) }));
    if (clean.sizes.some((s) => !s.id || !Number.isFinite(s.hours) || s.hours < 0)) throw httpError('each size needs an id and hours ≥ 0');
    if (new Set(clean.sizes.map((s) => s.id)).size !== clean.sizes.length) throw httpError('repeated size ids');
  }
  return clean;
}

// Lo que se pone en las tarjetas en lugar de un tipo, una talla, un grupo o una validación que cambia de nombre o se quita:
// {antes: después}, con '' para dejarlas sin él.
function cleanRename(map, kept) {
  const clean = new Map(Object.entries(map ?? {}).map(([from, to]) => [from, String(to ?? '').trim()]));
  const unknown = [...clean.values()].find((to) => to && !kept.includes(to));
  if (unknown !== undefined) throw httpError(`rename: ${unknown} is not in the list`);
  return clean;
}

// Las tarjetas a las que hay que cambiar ese campo. Se niega si alguna se quedaría con uno que ya no está en la lista.
function cardsToRename(cards, field, map, kept) {
  const renames = cleanRename(map, kept);
  const moves = cards.filter((c) => c[field]).map((card) => ({ card, field, value: renames.get(card[field]) ?? card[field] }));
  const lost = moves.find(({ value }) => value && !kept.includes(value));
  if (lost) throw httpError(`${field} ${lost.value} is used by ${lost.card.id}`, 409);
  return moves.filter(({ card, value }) => value !== card[field]);
}

function setInCards(board, changes, moves) {
  for (const { card, field, value } of moves) {
    touch(board, changes, 'card', card.id);
    card[field] = value;
  }
}

// Quien escribe manda la versión que leyó: si ya hay otra, 409 con lo actual. Sin versión se acepta.
function checkVersion(kind, item, version) {
  if (version !== undefined && version !== item.version) throw httpError(`${item.id ?? kind} changed since version ${version}`, 409, { [kind]: item });
}

// Las columnas y los catálogos no guardan versión: es una huella de su contenido, que basta para saber si otro los ha cambiado.
const stamped = (item) => ({ ...item, version: crypto.createHash('sha256').update(JSON.stringify(Object.entries(item).sort())).digest('hex').slice(0, 8) });

// Tarjetas que se pasan a una épica al crearla o editarla (cards: [ids]), p. ej. sueltas que han crecido.
function cardsToMove(board, ids) {
  if (ids === undefined) return [];
  if (!Array.isArray(ids)) throw httpError('cards must be a list of card ids');
  const missing = ids.find((id) => !board.cards.some((c) => c.id === id));
  if (missing !== undefined) throw httpError(`card not found: ${missing}`);
  return board.cards.filter((c) => ids.includes(c.id));
}

function moveIntoEpic(board, changes, cards, epicId) {
  for (const card of cards.filter((c) => c.epic !== epicId)) {
    touch(board, changes, 'card', card.id);
    Object.assign(card, { epic: epicId, group: '' });
  }
}

function endOrder(board, column, exceptId) {
  return Math.max(0, ...board.cards.filter((c) => c.column === column && c.id !== exceptId).map((c) => c.order)) + 1;
}

// Estado de lo que toca una escritura: una tarjeta o épica por id, o las columnas, los catálogos o el título, modo y plazo de archivado.
// Los datos de tablero de una extensión van en board.ext[nombre] y su tipo es "ext:<nombre>".
function stateOf(board, kind, id) {
  if (kind === 'card' || kind === 'epic') return board[`${kind}s`].find((x) => x.id === id) ?? null;
  if (kind === 'board') return { title: board.title, mode: board.mode, archiveAfterH: board.archiveAfterH };
  if (kind.startsWith('ext:')) return board.ext[kind.slice(4)] ?? null;
  return board[kind];
}

function setState(board, kind, id, value) {
  if (kind === 'board') return Object.assign(board, value);
  if (kind.startsWith('ext:')) {
    if (value === null) delete board.ext[kind.slice(4)];
    else board.ext[kind.slice(4)] = value;
    return;
  }
  if (kind !== 'card' && kind !== 'epic') return (board[kind] = value);
  const list = board[`${kind}s`];
  const i = list.findIndex((x) => x.id === id);
  if (value === null) list.splice(i, 1);
  else if (i >= 0) list[i] = value;
  else list.push(value);
}

function sameState(a, b) {
  const strip = (x) => (x && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([k]) => !META.includes(k))) : x);
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

// Guarda el estado previo de lo que se va a cambiar, una sola vez por escritura.
// Lo que esa persona puede deshacer y rehacer, en orden: de cada cambio, la última entrada que lo hizo o lo deshizo. Un cambio
// propio nuevo cierra el rehacer. Lo que escribe una extensión por su cuenta (via) no cuenta.
function undoSteps(entries, userId) {
  const undo = new Map();
  const redo = new Map();
  for (const entry of entries) {
    if (entry.by !== userId || entry.via) continue;
    if (entry.undoes) {
      undo.delete(entry.undoes);
      redo.set(entry.undoes, entry);
      continue;
    }
    if (entry.redoes) redo.delete(entry.redoes);
    else redo.clear();
    undo.set(entry.redoes ?? entry.id, entry);
  }
  return { undo, redo };
}

function touch(board, changes, kind, id = null) {
  if (!changes.some((c) => c.kind === kind && c.id === id)) changes.push({ kind, id, before: structuredClone(stateOf(board, kind, id)) });
}

// El orden es fraccionario (al soltar entre dos, la media); si dos quedan casi pegados, la columna se renumera.
function renumber(board, changes, column) {
  const list = board.cards.filter((c) => c.column === column).sort((a, b) => a.order - b.order);
  if (list.every((c, i) => i === 0 || c.order - list[i - 1].order >= 1e-6)) return;
  list.forEach((c, i) => {
    if (c.order === i + 1) return;
    touch(board, changes, 'card', c.id);
    c.order = i + 1;
  });
}

// Exportar e importar. El formato Markdown está descrito en docs/ia/markdown-format.md.
const MD_CARD_FIELDS = ['priority', 'type', 'size', 'estimateH', 'epic', 'group', 'parent', 'dependsOn', 'tags', 'owners', 'creator', 'validations', 'blocked', 'archived'];
// De las extensiones activas solo van al Markdown los campos de texto, lista y número que no son readOnly.
const MD_EXT_TYPES = ['text', 'list', 'number'];

function markdownFields(specs) {
  return Object.entries(specs).filter(([, s]) => MD_EXT_TYPES.includes(s.type) && !s.readOnly).map(([f]) => f);
}

function indent(text) {
  return text.split('\n').map((line) => (line ? `  ${line}` : ''));
}

function slug(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
}

// Las sueltas van en su sección y llevan su columna en una línea.
function cardToMarkdown(board, card, specs) {
  const done = board.columns.find((c) => c.id === card.column)?.role === 'done';
  const lines = [`- [${done ? 'x' : ' '}] ${card.id} ${card.title}`, ...(card.epic ? [] : [`  - column: ${card.column}`])];
  const defaults = { ...CARD_DEFAULTS, ...fieldDefaults(specs) };
  for (const f of [...MD_CARD_FIELDS, ...markdownFields(specs)]) {
    const value = card[f] ?? defaults[f];
    // owners vacío se escribe: al importar, sin la línea la tarjeta nueva sería de quien importa.
    if (f !== 'owners' && JSON.stringify(value) === JSON.stringify(defaults[f])) continue;
    const text = f === 'validations' ? value.map((v) => `[${v.ok ? 'x' : ' '}] ${v.name}`).join(', ') : typeof value === 'boolean' ? (value ? 'yes' : 'no') : [value].flat().join(', ');
    lines.push(`  - ${f}: ${text}`.trimEnd());
  }
  if (card.description) lines.push('', ...indent(card.description));
  return [...lines, ''];
}

function epicToMarkdown(epic) {
  const lines = [`### ${epic.id} ${epic.title}`];
  if (epic.color) lines.push(`- color: ${epic.color}`);
  lines.push(`- archived: ${epic.archived ? 'yes' : 'no'}`, `- completed: ${epic.completed ? 'yes' : 'no'}`);
  for (const g of epic.groups) lines.push(`- group: ${g.code} ${g.title}`.trimEnd());
  if (epic.description) lines.push('', ...indent(epic.description));
  return [...lines, ''];
}

// Un tablero entero, una épica (sus tarjetas) o una tarjeta (con sus subtareas); siempre con las columnas, los catálogos y las personas.
function toMarkdown(board, { epic, card } = {}, specs = {}) {
  let { cards, epics } = board;
  let scope = 'board';
  if (card) {
    const ids = new Set([card]);
    for (let grew = true; grew;) {
      grew = false;
      for (const c of board.cards) {
        if (!ids.has(c.parent) || ids.has(c.id)) continue;
        ids.add(c.id);
        grew = true;
      }
    }
    cards = cards.filter((c) => ids.has(c.id));
    epics = epics.filter((e) => cards.some((c) => c.epic === e.id));
    scope = `card ${card}`;
  } else if (epic) {
    cards = cards.filter((c) => c.epic === epic);
    epics = epics.filter((e) => e.id === epic);
    scope = `epic ${epic}`;
  }
  const { types, sizes, validations } = board.catalogs;
  const columnIndex = (c) => board.columns.findIndex((col) => col.id === c.column);
  const loose = cards.filter((c) => !c.epic).sort((a, b) => columnIndex(a) - columnIndex(b) || a.order - b.order);
  return [
    '---', 'format: atalaya/1', `board: ${board.id}`, `mode: ${board.mode}`, `scope: ${scope}`, '---', '',
    `# ${board.title}`, '',
    '## Catalogs', `- types: ${types.join(', ')}`, `- sizes: ${sizes.map((s) => `${s.id} ${s.hours}`).join(', ')}`, `- validations: ${validations.join(', ')}`, '',
    '## People', ...Object.entries(board.people).map(([id, p]) => `- ${id}: ${p.name} ${p.color}`), '',
    '## Epics', '', ...epics.flatMap(epicToMarkdown),
    '## Columns', '',
    ...board.columns.flatMap((col) => [
      `### ${col.name}`, `- id: ${col.id}`, ...(col.role ? [`- role: ${col.role}`] : []), ...(col.color ? [`- color: ${col.color}`] : []), '',
      ...cards.filter((c) => c.column === col.id && c.epic).sort((a, b) => a.order - b.order).flatMap((c) => cardToMarkdown(board, c, specs)),
    ]),
    ...(loose.length ? ['## Loose', '', ...loose.flatMap((c) => cardToMarkdown(board, c, specs))] : []),
  ].join('\n');
}

// Lee el Markdown a bloques: cabeceras, líneas "- campo: valor" y texto sangrado de dos espacios (la descripción).
function fromMarkdown(text, extraFields = []) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const model = { columns: [], epics: [], cards: [] };
  let start = 0;
  const end = lines[0].trim() === '---' ? lines.findIndex((line, i) => i > 0 && line.trim() === '---') : -1;
  if (end > 0) {
    for (const line of lines.slice(1, end)) {
      const m = /^mode:\s*(\S+)/.exec(line);
      if (m) model.mode = m[1];
    }
    start = end + 1;
  }
  const items = [];
  let section = '';
  let item = null;
  let column = null;
  for (const line of lines.slice(start)) {
    let m = /^(#{1,3}) (.*)$/.exec(line);
    if (m) {
      const [, level, title] = m;
      item = null;
      if (level === '#') model.title = title.trim();
      else if (level === '##') {
        section = title.trim().toLowerCase();
        if (section === 'catalogs' || section === 'people') items.push((item = { kind: section, fields: [], text: [], inFields: true }));
      } else if (section === 'epics' || section === 'columns') {
        items.push((item = { kind: section.slice(0, -1), heading: title.trim(), fields: [], text: [], inFields: true }));
        if (item.kind === 'column') column = item;
      }
      continue;
    }
    m = /^- \[[ xX]\] (.*)$/.exec(line);
    if (m) {
      items.push((item = { kind: 'card', heading: m[1].trim(), column: section === 'columns' ? column : null, fields: [], text: [], inFields: true }));
      continue;
    }
    if (!item) continue;
    const field = (item.kind === 'card' ? /^ {2}- ([^:\s]+):\s?(.*)$/ : /^- ([^:\s]+):\s?(.*)$/).exec(line);
    if (item.inFields && field) {
      item.fields.push([field[1], field[2].trim()]);
      continue;
    }
    item.inFields = false;
    if (!line.trim()) {
      if (item.text.length) item.text.push('');
    } else if (line.startsWith('  ')) item.text.push(line.slice(2));
    else if (item.kind !== 'card') item.text.push(line);
  }

  const cardFields = Object.fromEntries([...MD_CARD_FIELDS, 'column', ...extraFields].map((f) => [f.toLowerCase(), f]));
  const list = (value) => value.split(',').map((x) => x.trim()).filter(Boolean);
  for (const it of items) {
    const f = Object.fromEntries(it.fields);
    const description = it.text.length ? it.text.join('\n').trim() : undefined;
    if (it.kind === 'catalogs') {
      model.catalogs = {
        types: f.types,
        validations: f.validations,
        sizes: f.sizes === undefined ? undefined : list(f.sizes).map((s) => ({ id: s.split(/\s+/)[0], hours: Number(s.split(/\s+/)[1] ?? 0) })),
      };
    } else if (it.kind === 'people') {
      model.people = Object.fromEntries(it.fields.map(([id, value]) => {
        const [, name, color] = /^(.*?)\s*(#[0-9a-f]{6})?$/i.exec(value);
        return [id, { name: name || id, color }];
      }));
    } else if (it.kind === 'epic') {
      const [, id, title] = /^(?:(E-\d+)\s+)?(.*)$/.exec(it.heading);
      const groups = it.fields.filter(([k]) => k === 'group').map(([, v]) => ({ code: v.split(/\s+/)[0], title: v.split(/\s+/).slice(1).join(' ') }));
      model.epics.push({ id, title, color: f.color, archived: f.archived === undefined ? undefined : /^(yes|true)$/i.test(f.archived), groups, description });
    } else if (it.kind === 'column') {
      model.columns.push((it.model = { id: f.id, name: it.heading, role: f.role, color: f.color }));
    } else {
      const [, id, title] = /^(?:(T-\d+)\s+)?(.*)$/.exec(it.heading);
      const card = { id, title, description, columnOf: it.column?.model };
      for (const [key, value] of it.fields) {
        const name = cardFields[key.toLowerCase()];
        if (!name) continue;
        if (name === 'archived') card.archived = /^(yes|true)$/i.test(value);
        else card[name] = name !== 'validations' ? value : list(value).map((v) => {
          const check = /^\[([ xX]?)\]\s*(.*)$/.exec(v);
          return check ? { name: check[2], ok: check[1].toLowerCase() === 'x' } : { name: v, ok: false };
        });
      }
      model.cards.push(card);
    }
  }
  return model;
}

function parseImport(content, specs = {}) {
  if (typeof content !== 'string' || !content.trim()) throw httpError('content is required: a Markdown or JSON export');
  if (!content.trim().startsWith('{')) return fromMarkdown(content, markdownFields(specs));
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    throw httpError('invalid JSON file');
  }
  const b = data.board ?? data;
  // JSON es la copia exacta: trae también el paquete, las extensiones activas, sus datos y los campos readOnly.
  const model = {
    exact: true, title: b.title, mode: b.mode, archiveAfterH: b.archiveAfterH, catalogs: b.catalogs, people: b.people, columns: b.columns ?? [], epics: b.epics ?? [], cards: b.cards ?? [],
    package: typeof b.package === 'string' ? b.package : '', extensions: b.extensions ?? {}, ext: b.ext ?? {},
  };
  if (![model.columns, model.epics, model.cards].every(Array.isArray)) throw httpError('columns, epics and cards must be lists');
  if ([model.extensions, model.ext].some((x) => typeof x !== 'object' || x === null || Array.isArray(x))) throw httpError('extensions and ext must be objects');
  return model;
}

// Fusiona lo importado con una copia del tablero y dice qué se crea, cambia o ignora. Lo que falta en el fichero no se toca.
// specs son los campos de las extensiones activas, validate sus comprobaciones de tarjeta y active sus nombres: de una exportación
// JSON entran también sus campos readOnly y sus datos de tablero (ext).
function mergeImport(board, model, userId, specs = { card: {}, epic: {} }, validate = () => {}, active = Object.keys(board.extensions ?? {})) {
  const next = structuredClone(board);
  const ignore = [];
  const seen = new Set();
  const skip = (kind, id, title, e) => ignore.push({ kind, id: id ?? null, title: title ?? '', reason: e.message });

  if (model.catalogs) {
    try {
      const clean = cleanCatalogs(model.catalogs);
      next.catalogs.types = toList([...next.catalogs.types, ...(clean.types ?? [])]);
      next.catalogs.validations = toList([...next.catalogs.validations, ...(clean.validations ?? [])]);
      for (const size of clean.sizes ?? []) {
        const old = next.catalogs.sizes.find((s) => s.id === size.id);
        if (old) old.hours = size.hours;
        else next.catalogs.sizes.push(size);
      }
      seen.add('catalogs');
    } catch (e) {
      skip('catalogs', null, '', e);
    }
  }
  for (const [id, p] of Object.entries(model.people ?? {})) {
    if (!next.people[id] && p?.name) next.people[id] = { name: String(p.name), color: COLOR.test(p.color ?? '') ? p.color : '#888888' };
  }

  for (const col of model.columns) {
    try {
      const clean = cleanColumn(col);
      const id = col.id ? String(col.id) : '';
      if (id && !/^[\w-]+$/.test(id)) throw httpError(`invalid column id: ${id}`);
      const old = next.columns.find((c) => (id ? c.id === id : c.name.toLowerCase() === clean.name?.toLowerCase()));
      if (!old && !clean.name) throw httpError('name is required');
      const column = { ...(old ?? { id: id || crypto.randomUUID().slice(0, 8), name: '', role: '', color: '' }), ...clean };
      if (column.role && next.columns.some((c) => c.role === column.role && c.id !== column.id)) throw httpError(`role already used by another column: ${column.role}`);
      if (old) Object.assign(old, column);
      else next.columns.push(column);
      col.resolved = column.id;
      seen.add(`column ${column.id}`);
    } catch (e) {
      skip('column', col.id, col.name, e);
    }
  }

  for (const data of model.epics) {
    try {
      const { groups = [], ...clean } = cleanEpic(data, specs.epic, model.exact);
      const id = data.id ? String(data.id) : '';
      if (id && !/^E-\d+$/.test(id)) throw httpError(`invalid epic id: ${id}`);
      const old = next.epics.find((e) => (id ? e.id === id : e.title.toLowerCase() === clean.title?.toLowerCase()));
      if (!old && !clean.title) throw httpError('title is required');
      const epic = old ?? { id: id || `E-${next.next.E}`, ...structuredClone(EPIC_DEFAULTS), ...fieldDefaults(specs.epic) };
      Object.assign(epic, clean);
      for (const group of groups) {
        const same = epic.groups.find((g) => g.code === group.code);
        if (same) same.title = group.title;
        else epic.groups.push(group);
      }
      if (!old) next.epics.push(epic);
      next.next.E = Math.max(next.next.E, idNumber(epic.id) + 1);
      seen.add(`epic ${epic.id}`);
    } catch (e) {
      skip('epic', data.id, data.title, e);
    }
  }

  // Los ids nuevos sin número empiezan después de todos los del fichero, para no chocar con uno que venga más abajo.
  next.next.T = Math.max(next.next.T, ...model.cards.map((c) => (/^T-\d+$/.test(c.id ?? '') ? idNumber(c.id) + 1 : 0)));
  const now = new Date().toISOString();
  const imported = [];
  for (const data of model.cards) {
    try {
      const clean = cleanCard(data, specs.card, model.exact);
      if (data.columnOf) {
        if (!data.columnOf.resolved) throw httpError(`column ignored: ${data.columnOf.name}`);
        clean.column = data.columnOf.resolved;
      }
      // La épica, por su id o por su título: una nueva del mismo fichero todavía no tiene id que escribir.
      const named = clean.epic && !next.epics.some((e) => e.id === clean.epic) && next.epics.find((e) => e.title.toLowerCase() === clean.epic.toLowerCase());
      if (named) clean.epic = named.id;
      const id = data.id ? String(data.id) : '';
      if (id && !/^T-\d+$/.test(id)) throw httpError(`invalid card id: ${id}`);
      const old = id && next.cards.find((c) => c.id === id);
      const wasIn = Boolean(old) && (clean.column === undefined || clean.column === old.column);
      let card = old;
      if (old) Object.assign(old, clean);
      else {
        if (!clean.title) throw httpError('title is required');
        card = {
          id: id || `T-${next.next.T++}`,
          ...structuredClone(CARD_DEFAULTS),
          ...fieldDefaults(specs.card),
          column: next.columns[0]?.id ?? '',
          validations: next.catalogs.validations.map((name) => ({ name, ok: false })),
          creator: String(data.creator ?? '').trim() || userId,
          owners: [userId],
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : now,
          ...clean,
        };
        next.cards.push(card);
      }
      imported.push({ card, wasIn, hasOrder: clean.order !== undefined });
      seen.add(`card ${card.id}`);
    } catch (e) {
      skip('card', data.id, data.title, e);
    }
  }

  // Una tarjeta que no pasa las comprobaciones vuelve a como estaba; se repasa todo porque otra podía depender de ella.
  for (let i = 0; i < imported.length;) {
    const { card } = imported[i];
    try {
      checkCard(next, card);
      validate(next, card);
      i++;
    } catch (e) {
      const original = board.cards.find((c) => c.id === card.id);
      setState(next, 'card', card.id, original ? structuredClone(original) : null);
      skip('card', card.id, card.title, e);
      seen.delete(`card ${card.id}`);
      imported.splice(i, 1);
      i = 0;
    }
  }

  // Sin orden explícito, cuenta la posición en el fichero: se respeta el orden actual mientras coincida y las demás se colocan entre sus vecinas.
  const byColumn = Map.groupBy(imported.filter((x) => !x.hasOrder), (x) => x.card.column);
  for (const [column, list] of byColumn) {
    let last = -Infinity;
    list.forEach((x, i) => {
      if (x.wasIn && x.card.order > last) {
        last = x.card.order;
        return;
      }
      const after = list.slice(i + 1).find((y) => y.wasIn && y.card.order > last)?.card.order;
      const rest = next.cards.filter((c) => c.column === column && !list.some((y) => y.card === c)).map((c) => c.order);
      if (after !== undefined) x.card.order = last === -Infinity ? after - 1 : (last + after) / 2;
      else x.card.order = last === -Infinity ? Math.max(0, ...rest) + 1 : last + 1;
      last = x.card.order;
    });
  }
  syncEpics(next, []);

  const plan = { create: [], change: [], ignore };
  next.ext ??= {};
  for (const name of model.exact ? active : []) {
    if (model.ext[name] === undefined || JSON.stringify(model.ext[name]) === JSON.stringify(board.ext?.[name])) continue;
    next.ext[name] = structuredClone(model.ext[name]);
    plan[board.ext?.[name] === undefined ? 'create' : 'change'].push({ kind: 'ext', id: name, title: name });
  }
  const report = (kind, id, title, before, after) => {
    if (!before) return plan.create.push({ kind, id, title });
    const fields = Object.keys({ ...before, ...after }).filter((k) => !META.includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    if (fields.length) plan.change.push({ kind, id, title, fields });
    else if (seen.has(id ? `${kind} ${id}` : kind)) plan.ignore.push({ kind, id, title, reason: 'unchanged' });
  };
  if (seen.has('catalogs')) report('catalogs', null, '', board.catalogs, next.catalogs);
  for (const c of next.columns) report('column', c.id, c.name, board.columns.find((x) => x.id === c.id), c);
  for (const e of next.epics) report('epic', e.id, e.title, board.epics.find((x) => x.id === e.id), e);
  for (const c of next.cards) report('card', c.id, c.title, board.cards.find((x) => x.id === c.id), c);
  return { next, plan };
}

// Pasa al tablero lo que el plan crea o cambia, con touch para que quede en el historial; el commit lo hace quien llama.
function applyImport(board, next, plan, changes) {
  const items = [...plan.create, ...plan.change];
  for (const kind of ['columns', 'catalogs']) {
    if (!items.some((x) => `${x.kind}s` === kind || x.kind === kind)) continue;
    touch(board, changes, kind);
    board[kind] = structuredClone(next[kind]);
  }
  for (const x of items.filter((i) => i.kind === 'epic' || i.kind === 'card')) {
    touch(board, changes, x.kind, x.id);
    setState(board, x.kind, x.id, structuredClone(stateOf(next, x.kind, x.id)));
  }
  for (const x of items.filter((i) => i.kind === 'ext')) {
    touch(board, changes, `ext:${x.id}`);
    board.ext[x.id] = structuredClone(next.ext[x.id]);
  }
  Object.assign(board.next, next.next);
  Object.assign(board.people, next.people);
  for (const column of new Set(items.filter((x) => x.kind === 'card').map((x) => stateOf(board, 'card', x.id).column))) renumber(board, changes, column);
}

async function readJson(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw httpError('content-type must be application/json', 415);
  // Se juntan los bytes y se decodifica al final: una ñ puede llegar partida entre dos trozos.
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > 4e6) throw httpError('body too large', 413);
  }
  const body = Buffer.concat(chunks).toString('utf8');
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw httpError('invalid JSON');
  }
}

// Aviso al llevar una tarjeta a la columna con rol doing o más allá mientras depende de tarjetas sin terminar.
function dependencyWarnings(board, card) {
  const doing = board.columns.findIndex((c) => c.role === 'doing');
  if (board.columns.findIndex((c) => c.id === card.column) < doing) return [];
  const done = new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
  const open = card.dependsOn.filter((id) => !done.has(board.cards.find((c) => c.id === id)?.column));
  return open.length ? [`${card.id} depends on unfinished cards: ${open.join(', ')}`] : [];
}

// options: timers (false en los tests: las tareas periódicas solo corren con runTasks), now (reloj) y services (p. ej. az falso),
// que llegan a las extensiones en su contexto.
function createServer(dataDir, options = {}) {
  const clients = new Set();
  const installer = createInstaller({ dataDir, ...options.install });
  const { extensions: registry, packages, skipped } = loadExtensions(loadConfig(dataDir).packages ?? [], installer.dirs);
  const now = options.now ?? (() => new Date());
  const timers = [];
  const nameInLogs = (ext) => (ext.private ? 'a private extension' : ext.name);
  const activeOf = (board) => Object.keys(board.extensions).map((n) => registry.get(n)).filter(Boolean);
  const specsOf = (board, kind) => Object.assign({}, ...activeOf(board).map((e) => e.manifest.fields?.[kind] ?? {}));
  // Los campos de las extensiones activas que falten se rellenan con su valor por defecto, sin pasar por el historial.
  const fillDefaults = (board) => {
    const card = fieldDefaults(specsOf(board, 'card'));
    const epic = fieldDefaults(specsOf(board, 'epic'));
    board.cards = board.cards.map((c) => ({ ...structuredClone(card), ...c }));
    board.epics = board.epics.map((e) => ({ ...structuredClone(epic), ...e }));
    return board;
  };
  const boards = new Map(loadBoards(dataDir).map((b) => [b.id, fillDefaults(upgrade(b))]));
  let user = loadUser(dataDir);
  let prefs = loadPrefs(dataDir);
  // home y folders: otras carpetas del usuario, para los tests.
  const connector = createConnector({ home: options.home, container: options.container });
  const desktop = createDesktop({ folders: options.folders, home: options.home, container: options.container });
  const updater = createUpdater({ repository: REPOSITORY?.url, container: options.container, ...options.update });
  if (!boards.size) {
    const board = newBoard();
    saveBoard(dataDir, board);
    boards.set(board.id, board);
  }

  // Extensiones de un tablero: todas existen y el tablero tiene las columnas con los roles que piden.
  const checkExtensions = (board, map) => {
    if (!map || typeof map !== 'object' || Array.isArray(map)) throw httpError('extensions must be an object {name: settings}');
    for (const [name, settings] of Object.entries(map)) {
      const ext = registry.get(name);
      // Una que ya tenía el tablero y ya no se carga (desinstalada a mano, o de otra versión de Atalaya) se queda como estaba.
      if (!ext && name in board.extensions && JSON.stringify(settings) === JSON.stringify(board.extensions[name])) continue;
      if (!ext) throw httpError(`extension not found: ${name}`);
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw httpError(`settings of ${name} must be an object`);
      for (const [key, spec] of Object.entries(ext.manifest.settings ?? {})) {
        if (settings[key] !== undefined && !SETTING_TYPES[spec.type](settings[key])) throw httpError(`setting ${key} of ${name} must be a ${spec.type === 'list' ? 'list of texts' : spec.type}`);
      }
      const missing = (ext.manifest.roles ?? []).filter((role) => !board.columns.some((c) => c.role === role));
      if (missing.length) throw httpError(`extension ${name} needs columns with roles: ${missing.join(', ')}`);
      const required = (ext.manifest.requires ?? []).filter((other) => !map[other]);
      if (required.length) throw httpError(`extension ${name} needs the extensions: ${required.join(', ')}`);
    }
    return structuredClone(map);
  };

  // Lo que un paquete añade a un tablero que ya existe. Solo añade: lo que choca se queda como lo tiene el tablero (keep), y lo que
  // impide que funcione se dice antes (problems). next: las partes que cambian, [[kind, valor]…].
  const planPackage = (board, manifest) => {
    const seed = manifest.board ?? {};
    const [add, keep, problems] = [[], [], []];
    const after = structuredClone({ columns: board.columns, catalogs: board.catalogs, extensions: board.extensions });
    const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const lower = (x) => String(x).toLowerCase();
    // Una columna es la misma si tiene el mismo rol o, sin él, el mismo nombre; las nuevas van detrás de la que les precede.
    let at = 0;
    for (const column of seed.columns ?? []) {
      let twin = after.columns.findIndex((c) => column.role && c.role === column.role);
      if (twin < 0) twin = after.columns.findIndex((c) => lower(c.name) === lower(column.name));
      if (twin >= 0) {
        const mine = after.columns[twin];
        if (column.role && mine.role !== column.role) keep.push({ kind: 'role', name: mine.name, mine: mine.role, theirs: column.role });
        at = twin + 1;
        continue;
      }
      const id = !column.id || after.columns.some((c) => c.id === column.id) ? crypto.randomUUID().slice(0, 8) : column.id;
      after.columns.splice(at++, 0, { role: '', color: '', ...column, id });
      add.push({ kind: 'column', name: column.name });
    }
    for (const list of ['types', 'validations']) {
      for (const name of seed.catalogs?.[list] ?? []) {
        if (after.catalogs[list].some((x) => lower(x) === lower(name))) continue;
        after.catalogs[list].push(name);
        add.push({ kind: list, name });
      }
    }
    for (const size of seed.catalogs?.sizes ?? []) {
      const mine = after.catalogs.sizes.find((s) => s.id === size.id);
      if (!mine) { after.catalogs.sizes.push({ ...size }); add.push({ kind: 'sizes', name: size.id }); }
      else if (mine.hours !== size.hours) keep.push({ kind: 'sizes', name: size.id, mine: mine.hours, theirs: size.hours });
    }
    for (const [name, settings] of Object.entries(manifest.extensions ?? {})) {
      const mine = after.extensions[name];
      if (!mine) { after.extensions[name] = structuredClone(settings); add.push({ kind: 'extension', name }); continue; }
      for (const [key, value] of Object.entries(settings)) {
        if (mine[key] === undefined) { mine[key] = structuredClone(value); add.push({ kind: 'setting', name, key }); }
        else if (!equal(mine[key], value)) keep.push({ kind: 'setting', name, key, mine: mine[key], theirs: value });
      }
    }
    const next = Object.entries(after).filter(([kind, value]) => !equal(value, board[kind]));
    for (const [name, data] of Object.entries(seed.ext ?? {})) {
      if (!Object.keys(board.ext[name] ?? {}).length) { next.push([`ext:${name}`, structuredClone(data)]); add.push({ kind: 'data', name }); }
      else if (!equal(board.ext[name], data)) keep.push({ kind: 'data', name });
    }
    try { checkExtensions({ ...board, ...after }, after.extensions); } catch (e) { problems.push(e.message); }
    return { add, keep, problems, next };
  };

  const reply = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const broadcast = (boardId) => {
    for (const c of clients) c.write(`data: ${JSON.stringify({ board: boardId })}\n\n`);
  };
  const getBoard = (id) => {
    const board = boards.get(id);
    if (!board) throw httpError(`board not found: ${id}`, 404);
    return board;
  };
  const find = (board, kind, id) => {
    const item = stateOf(board, kind, id);
    if (!item) throw httpError(`${kind} not found: ${id}`, 404);
    return item;
  };

  // Lo que recibe cada gancho de una extensión. touch y commit escriben como el núcleo. Lo que escribe una tarea periódica
  // (auto) queda con via: <extensión> y no se deshace con undo; una ruta puede marcarlo igual con commit({via}).
  const context = (board, ext, changes, { auto = false, ...extra } = {}) => ({
    board,
    name: ext.name,
    user,
    // Idioma de la página, para los textos que una extensión deja en el tablero.
    lang: prefs.lang || SYSTEM_LANG,
    services: options.services ?? {},
    error: httpError,
    now,
    config: board.extensions[ext.name] ?? {},
    data: () => (board.ext[ext.name] ??= {}),
    touch: (kind, id = null) => touch(board, changes, kind, id),
    commit: (more = {}) => {
      const entry = commit(board, changes, { ...(auto ? { via: ext.name } : {}), ...more });
      changes.length = 0;
      return entry;
    },
    column: (role) => board.columns.find((c) => c.role === role),
    rank: (columnId) => board.columns.findIndex((c) => c.id === columnId),
    move: (card, column) => {
      touch(board, changes, 'card', card.id);
      Object.assign(card, { column, order: endOrder(board, column, card.id) });
    },
    createCard: (fields) => createCard(board, changes, fields),
    // Sustituye (o quita, con null) una tarjeta, una épica o una parte del tablero, pasando por el historial.
    set: (kind, id, value) => {
      touch(board, changes, kind, id);
      setState(board, kind, id, value);
    },
    use: (name) => registry.get(name)?.server.api,
    // Lo que al compartir no sale de este equipo: las extensiones privadas del tablero, con sus campos, y los ajustes private.
    unshared: () => {
      const active = activeOf(board);
      const keys = (e, kind) => Object.keys(e.manifest.fields?.[kind] ?? {});
      return {
        extensions: active.filter((e) => e.private).map((e) => ({ name: e.name, card: keys(e, 'card'), epic: keys(e, 'epic') })),
        settings: Object.fromEntries(active.map((e) => [e.name, Object.entries(e.manifest.settings ?? {}).filter(([, s]) => s.private).map(([key]) => key)])),
      };
    },
    // Los demás tableros, solo para mirar sus ajustes.
    others: () => [...boards.values()].filter((b) => b !== board).map(({ id, title, extensions }) => ({ id, title, config: structuredClone(extensions[ext.name] ?? {}) })),
    dir: path.join(dataDir, 'ext', ext.name),
    writeJson,
    appendLine,
    notify: () => broadcast(board.id),
    ...extra,
  });
  // Crea una tarjeta sin cerrar la escritura: la usan la API y las extensiones (ctx.createCard).
  const createCard = (board, changes, body) => {
    const specs = specsOf(board, 'card');
    const clean = cleanCard(body, specs);
    if (!clean.title) throw httpError('title is required');
    const card = {
      id: `T-${board.next.T}`,
      ...structuredClone(CARD_DEFAULTS),
      ...fieldDefaults(specs),
      column: board.columns[0].id,
      validations: board.catalogs.validations.map((name) => ({ name, ok: false })),
      creator: user.id,
      owners: [user.id],
      createdAt: now().toISOString(),
      ...clean,
    };
    // Una subtarea hereda de su padre la épica y el grupo si no trae los suyos, y los campos de extensión con inherit.
    const parent = board.cards.find((c) => c.id === card.parent);
    if (parent && clean.epic === undefined) Object.assign(card, { epic: parent.epic, group: clean.group ?? parent.group });
    for (const [f, spec] of Object.entries(specs)) if (parent && spec.inherit && clean[f] === undefined) card[f] = structuredClone(parent[f]);
    if (clean.size && clean.estimateH === undefined) card.estimateH = board.catalogs.sizes.find((s) => s.id === clean.size)?.hours ?? 0;
    if (clean.order === undefined) card.order = endOrder(board, card.column);
    checkCard(board, card);
    validateCard(board, card, body, null);
    board.next.T++;
    touch(board, changes, 'card', card.id);
    board.cards.push(card);
    renumber(board, changes, card.column);
    return card;
  };
  // Si una extensión falla a medias, lo que tocó vuelve a como estaba.
  const rollback = (board, changes) => {
    for (const c of [...changes].reverse()) setState(board, c.kind, c.id, structuredClone(c.before));
    changes.length = 0;
  };
  const validateWith = (hook) => (board, item, input, before) => {
    for (const ext of activeOf(board)) ext.server[hook]?.(item, input, context(board, ext, [], { before }));
  };
  const validateCard = validateWith('validateCard');
  const validateEpic = validateWith('validateEpic');

  // Cierra una escritura: sube la versión de las tarjetas y épicas cambiadas, guarda, apunta en el historial y avisa a las páginas.
  // Antes, onChange de cada extensión activa puede completar lo cambiado, salvo al deshacer y al importar una copia JSON (hooks
  // false), que ya traen lo que completaron las extensiones.
  // Una escritura ajena (foreign: la trae una extensión de otro sitio, p. ej. otro equipo) tampoco pasa por onChange, y sus
  // tarjetas conservan el autor y la hora que traen: solo sube su versión. Después de guardar, onCommit de cada extensión
  // activa recibe la entrada.
  let written = '';
  // Lo próximo que se puede deshacer y rehacer en cada tablero, para que la página lo diga sin leer el historial cada vez.
  const steps = new Map();
  const brief = (id, { changes: [change], changes: { length } }, back = false) => ({ id, change: back ? { ...change, before: change.after, after: change.before } : change, count: length });
  const nextSteps = (board) => {
    if (!steps.has(board.id)) {
      const { undo, redo } = undoSteps(readHistory(dataDir, board.id), user.id);
      const last = [...undo].at(-1);
      const undone = [...redo].at(-1);
      steps.set(board.id, { undo: last ? brief(...last) : null, redo: undone ? brief(...undone, true) : null });
    }
    return steps.get(board.id);
  };
  const commit = (board, changes, extra = {}, hooks = !extra.undoes && !extra.redoes && !extra.foreign, sweep = false) => {
    try {
      if (hooks) for (const ext of activeOf(board)) ext.server.onChange?.(changes.slice(), context(board, ext, changes, { via: extra.via ?? '' }));
    } catch (e) {
      rollback(board, changes);
      throw e;
    }
    const at = now().toISOString();
    syncCards(board, changes, at, sweep);
    syncEpics(board, changes);
    const done = [];
    for (const change of changes) {
      const current = stateOf(board, change.kind, change.id);
      if (sameState(change.before, current)) continue;
      const version = (change.before?.version ?? current?.version ?? 0) + 1;
      if (change.kind === 'epic' && current) current.version = version;
      if (change.kind === 'card' && current) Object.assign(current, extra.foreign ? { version } : { version, updatedAt: at, updatedBy: user.id });
      done.push({ ...change, after: structuredClone(current) });
    }
    if (!done.length) return null;
    const people = structuredClone(board.people);
    board.people[user.id] = { name: user.name, color: user.color };
    // Si no se puede guardar, el tablero en memoria vuelve a como estaba: memoria, disco e historial siguen iguales.
    try {
      saveBoard(dataDir, board);
    } catch (e) {
      rollback(board, changes);
      board.people = people;
      throw e;
    }
    const entry = { id: crypto.randomUUID(), at, by: user.id, changes: done, ...extra };
    appendLine(historyFile(dataDir, board.id), `${JSON.stringify(entry)}\n`);
    written = entry.id;
    if (entry.undoes || entry.redoes) steps.delete(board.id);
    else if (entry.by === user.id && !entry.via) steps.set(board.id, { undo: brief(entry.id, entry), redo: null });
    broadcast(board.id);
    for (const ext of activeOf(board).filter((e) => e.server.onCommit)) {
      try {
        ext.server.onCommit(entry, context(board, ext, []));
      } catch (e) {
        console.error('Atalaya: onCommit of %s failed on %s:', nameInLogs(ext), board.title, ext.private ? e.message : e);
      }
    }
    return entry;
  };

  const read = (route, ids, url) => {
    switch (route) {
      case 'me': return { user };
      case 'prefs': return { prefs };
      case 'boards': return { boards: [...boards.values()].map(({ id, title, mode }) => ({ id, title, mode })) };
      case 'boards/:': {
        const board = getBoard(ids[0]);
        const views = Object.fromEntries(activeOf(board).filter((e) => e.server.view).map((e) => [e.name, e.server.view(context(board, e, []))]));
        return { board: { ...board, columns: board.columns.map(stamped), catalogs: stamped(board.catalogs) }, views, ...nextSteps(board) };
      }
      case 'extensions': {
        const card = ({ name, package: pkg = '', manifest, origin = null, private: hidden }) => ({
          name, package: pkg, private: hidden, version: manifest.version ?? '', description: manifest.description ?? '', about: manifest.about ?? {},
          author: manifest.author ?? '', license: manifest.license ?? '', atalaya: manifest.atalaya ?? '', deprecated: manifest.deprecated ?? '',
          roles: manifest.roles ?? [], requires: manifest.requires ?? [], programs: (manifest.programs ?? []).map((program) => ({ name: program, found: hasProgram(program) })),
          settings: manifest.settings ?? {}, origin, boards: [...boards.values()].filter((b) => name in b.extensions).length,
          compatible: isCompatible(manifest.atalaya),
        });
        return {
          extensions: [...registry.values()].map((x) => ({
            ...card(x), how: x.how, fields: x.manifest.fields ?? {}, labels: x.manifest.labels ?? {}, page: Boolean(x.pageFile),
            exclusive: x.manifest.exclusive === true, active: [...boards.values()].some((b) => x.name in b.extensions),
            tools: (x.server.tools ?? []).map(({ name: tool, description, route, inputSchema }) => ({ name: tool, description, route, inputSchema })),
          })),
          // Las instaladas que no se han podido cargar, con el motivo: se ven y se pueden desinstalar.
          broken: skipped.filter((x) => x.kind === 'extension').map((x) => ({ ...card(x), problem: x.problem })),
        };
      }
      case 'packages': {
        const card = ({ name, manifest, origin, private: hidden, own = [] }) => ({
          name, title: manifest.title ?? name, version: manifest.version ?? '', description: manifest.description ?? '', about: manifest.about ?? {},
          author: manifest.author ?? '', license: manifest.license ?? '', atalaya: manifest.atalaya ?? '', deprecated: manifest.deprecated ?? '', compatible: isCompatible(manifest.atalaya),
          extensions: Object.keys(manifest.extensions ?? {}), own, private: hidden, origin,
          columns: (manifest.board?.columns ?? []).map((c) => c.name), types: manifest.board?.catalogs?.types ?? [], sizes: (manifest.board?.catalogs?.sizes ?? []).map((s) => s.id),
          validations: manifest.board?.catalogs?.validations ?? [], boards: [...boards.values()].filter((b) => b.package === name).length,
        });
        return { packages: [...packages.values()].map(card), broken: skipped.filter((x) => x.kind === 'package').map((x) => ({ ...card(x), problem: x.problem })) };
      }
      case 'boards/:/history': {
        getBoard(ids[0]);
        const cardId = url.searchParams.get('card');
        const limit = Number(url.searchParams.get('limit')) || 200;
        const entries = readHistory(dataDir, ids[0]).filter((e) => !cardId || e.changes.some((c) => c.kind === 'card' && c.id === cardId));
        return { entries: entries.reverse().slice(0, limit) };
      }
      case 'boards/:/export': {
        const board = getBoard(ids[0]);
        const format = url.searchParams.get('format') ?? 'md';
        if (format === 'json') return { content: `${JSON.stringify(board, null, 2)}\n`, filename: `${slug(board.title)}.json` };
        if (format !== 'md') throw httpError('format must be md or json');
        const epic = url.searchParams.get('epic') ?? undefined;
        const card = url.searchParams.get('card') ?? undefined;
        if (epic) find(board, 'epic', epic);
        if (card) find(board, 'card', card);
        return { content: toMarkdown(board, { epic, card }, specsOf(board, 'card')), filename: `${slug(board.title)}${epic || card ? `-${(epic || card).toLowerCase()}` : ''}.md` };
      }
      default: throw httpError('route not found', 404);
    }
  };

  const write = (route, ids, body) => {
    if (route === 'PATCH me') {
      const name = body.name === undefined ? user.name : String(body.name).trim();
      if (!name) throw httpError('name cannot be empty');
      user = { ...user, name, color: body.color === undefined ? user.color : cleanColor(body.color) || user.color };
      const file = path.join(dataDir, 'config.json');
      writeJson(file, { ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}), user });
      return [200, { user }];
    }
    // Se mezclan por clave: dos pestañas que cambian cosas distintas no se pisan. Lo que significa cada una es cosa de la página.
    if (route === 'PATCH prefs') {
      if (!body.prefs || typeof body.prefs !== 'object' || Array.isArray(body.prefs)) throw httpError('prefs must be an object');
      prefs = { ...prefs, ...body.prefs };
      writeJson(path.join(dataDir, 'prefs.json'), prefs);
      return [200, { prefs }];
    }
    // Con content, el tablero nuevo sale de una exportación: sin apply solo dice qué crearía.
    if (route === 'POST boards' && body.content !== undefined) {
      const model = parseImport(body.content);
      const board = { ...newBoard(), columns: [], catalogs: { types: [], sizes: [], validations: [] } };
      board.title = String(body.title ?? model.title ?? '').trim() || startTexts(body.lang).imported;
      if (MODES.includes(model.mode)) board.mode = model.mode;
      if (Number.isFinite(model.archiveAfterH) && model.archiveAfterH >= 0) board.archiveAfterH = model.archiveAfterH;
      // De un JSON el tablero nuevo trae su paquete y sus extensiones, menos las que no existen aquí y las exclusivas (exclusive
      // en extension.json): su configuración es solo del tablero original. Con la de share, la copia escribiría en la carpeta
      // compartida y devolvería a todos los valores viejos.
      const exclusive = (name) => registry.get(name)?.manifest.exclusive === true;
      const names = Object.keys(model.extensions ?? {});
      const left = names.filter((name) => !registry.has(name) || exclusive(name));
      board.extensions = Object.fromEntries(names.filter((name) => !left.includes(name)).map((name) => [name, model.extensions[name]]));
      if (left.some(exclusive)) board.mode = 'private';
      board.package = packages.has(model.package) ? model.package : '';
      const specs = { card: specsOf(board, 'card'), epic: specsOf(board, 'epic') };
      const { next, plan } = mergeImport(board, model, user.id, specs);
      plan.ignore.push(...left.map((name) => ({ kind: 'extension', id: name, title: name, reason: exclusive(name) ? 'stays only on the original board' : 'extension not installed' })));
      if (!next.columns.length) throw httpError('the import has no columns');
      board.extensions = checkExtensions(next, board.extensions);
      if (body.apply !== true) return [200, { plan }];
      boards.set(board.id, board);
      const changes = [];
      applyImport(board, next, plan, changes);
      commit(board, changes, {}, !model.exact);
      return [201, { board, plan }];
    }
    // Con package, el tablero nace con lo que siembra el paquete: columnas con rol, catálogos, extensiones y sus datos.
    if (route === 'POST boards') {
      const board = newBoard(String(body.title ?? '').trim(), body.lang);
      if (!board.title) throw httpError('title is required');
      if (body.mode !== undefined && !MODES.includes(body.mode)) throw httpError(`mode must be one of ${MODES.join(', ')}`);
      board.mode = body.mode ?? 'private';
      if (body.package !== undefined) {
        const pkg = packages.get(body.package);
        if (!pkg) throw httpError(`package not found: ${body.package}`);
        const seed = pkg.manifest.board ?? {};
        board.package = pkg.manifest.name;
        if (seed.columns?.length) board.columns = seed.columns.map((c) => ({ role: '', color: '', ...c }));
        board.catalogs = { ...board.catalogs, ...structuredClone(seed.catalogs ?? {}) };
        board.ext = structuredClone(seed.ext ?? {});
        board.extensions = checkExtensions(board, pkg.manifest.extensions ?? {});
      }
      saveBoard(dataDir, board);
      boards.set(board.id, board);
      broadcast(board.id);
      return [201, { board }];
    }

    const board = getBoard(ids[0]);
    const changes = [];
    switch (route) {
      case 'PATCH boards/:': {
        const title = body.title === undefined ? board.title : String(body.title).trim();
        if (!title) throw httpError('title cannot be empty');
        if (body.mode !== undefined && !MODES.includes(body.mode)) throw httpError(`mode must be one of ${MODES.join(', ')}`);
        const archiveAfterH = body.archiveAfterH ?? board.archiveAfterH;
        if (typeof archiveAfterH !== 'number' || !Number.isFinite(archiveAfterH) || archiveAfterH < 0) throw httpError('archiveAfterH must be a number of hours ≥ 0');
        touch(board, changes, 'board');
        Object.assign(board, { title, mode: body.mode ?? board.mode, archiveAfterH });
        commit(board, changes);
        return [200, { board }];
      }
      case 'PUT boards/:/extensions': {
        const map = checkExtensions(board, body);
        touch(board, changes, 'extensions');
        board.extensions = map;
        fillDefaults(board);
        commit(board, changes);
        return [200, { extensions: board.extensions }];
      }
      // Un paquete en un tablero que ya existe: sin apply, solo dice qué añadiría, qué se queda como está y qué lo impide.
      case 'POST boards/:/package': {
        const pkg = packages.get(body.package);
        if (!pkg) throw httpError(`package not found: ${body.package}`, 404);
        const { next, ...plan } = planPackage(board, pkg.manifest);
        if (body.apply !== true) return [200, plan];
        if (plan.problems.length) throw httpError(plan.problems[0], 409);
        for (const [kind, value] of next) {
          touch(board, changes, kind);
          setState(board, kind, null, value);
        }
        board.package ||= pkg.manifest.name;
        fillDefaults(board);
        commit(board, changes);
        return [200, plan];
      }
      case 'DELETE boards/:': {
        if (boards.size === 1) throw httpError('the last board cannot be deleted', 409);
        // Borrar es mover a <datos>/deleted: se puede recuperar a mano.
        const deleted = path.join(dataDir, 'deleted');
        fs.mkdirSync(deleted, { recursive: true });
        const busy = httpError('the board files are busy (another program has them open): try again', 409);
        if (!retryWaiting(2000)) throw busy;
        if (!whileLocked(() => fs.renameSync(path.join(boardsDir(dataDir), `${board.id}.json`), path.join(deleted, `${board.id}.json`)), 2000)) throw busy;
        if (fs.existsSync(historyFile(dataDir, board.id))) whileLocked(() => fs.renameSync(historyFile(dataDir, board.id), path.join(deleted, `${board.id}.history.jsonl`)), 2000);
        boards.delete(board.id);
        broadcast(board.id);
        return [200, { deleted: board.id }];
      }

      case 'POST boards/:/columns':
      case 'PATCH boards/:/columns/:': {
        const clean = cleanColumn(body);
        const old = board.columns.find((c) => c.id === ids[1]);
        if (ids[1] && !old) throw httpError(`column not found: ${ids[1]}`, 404);
        if (old) checkVersion('column', stamped(old), body.version);
        if (!old && !clean.name) throw httpError('name is required');
        const column = { ...(old ?? { id: crypto.randomUUID().slice(0, 8), name: '', role: '', color: '' }), ...clean };
        if (column.role && board.columns.some((c) => c.role === column.role && c.id !== column.id)) throw httpError(`role already used by another column: ${column.role}`);
        touch(board, changes, 'columns');
        // Reordenar es dar otra posición (index) a la columna.
        const rest = board.columns.filter((c) => c.id !== column.id);
        const index = Number.isInteger(body.index) ? body.index : old ? board.columns.indexOf(old) : rest.length;
        rest.splice(Math.max(0, Math.min(index, rest.length)), 0, column);
        board.columns = rest;
        commit(board, changes);
        return [old ? 200 : 201, { column: stamped(column) }];
      }
      case 'DELETE boards/:/columns/:': {
        const old = board.columns.find((c) => c.id === ids[1]);
        if (!old) throw httpError(`column not found: ${ids[1]}`, 404);
        checkVersion('column', stamped(old), body.version);
        if (board.columns.length === 1) throw httpError('the last column cannot be deleted', 409);
        const inside = board.cards.filter((c) => c.column === ids[1]).sort((a, b) => a.order - b.order);
        if (inside.length && !body.moveTo) throw httpError(`column ${ids[1]} has ${inside.length} cards: say where to move them (moveTo)`, 409, { cards: inside.length });
        if (inside.length && (body.moveTo === ids[1] || !board.columns.some((c) => c.id === body.moveTo))) throw httpError(`invalid moveTo: ${body.moveTo}`);
        touch(board, changes, 'columns');
        for (const card of inside) {
          touch(board, changes, 'card', card.id);
          Object.assign(card, { column: body.moveTo, order: endOrder(board, body.moveTo, card.id) });
        }
        board.columns = board.columns.filter((c) => c.id !== ids[1]);
        commit(board, changes);
        return [200, { deleted: ids[1] }];
      }

      case 'PUT boards/:/catalogs': {
        checkVersion('catalogs', stamped(board.catalogs), body.version);
        const clean = cleanCatalogs(body);
        const catalogs = { ...board.catalogs, ...clean };
        const { rename = {} } = body;
        const checks = cleanRename(rename.validations, catalogs.validations);
        const moves = [
          ...(clean.types ? cardsToRename(board.cards, 'type', rename.types, catalogs.types) : []),
          ...(clean.sizes ? cardsToRename(board.cards, 'size', rename.sizes, catalogs.sizes.map((s) => s.id)) : []),
          ...board.cards.filter((c) => c.validations.some((v) => checks.get(v.name))).map((card) => {
            const list = card.validations.map((v) => ({ ...v, name: checks.get(v.name) || v.name }));
            return { card, field: 'validations', value: list.filter((v, i) => list.findIndex((x) => x.name === v.name) === i) };
          }),
        ];
        touch(board, changes, 'catalogs');
        board.catalogs = catalogs;
        setInCards(board, changes, moves);
        commit(board, changes);
        return [200, { catalogs: stamped(board.catalogs) }];
      }

      case 'POST boards/:/epics': {
        const clean = cleanEpic(body, specsOf(board, 'epic'));
        if (!clean.title) throw httpError('title is required');
        const epic = { id: `E-${board.next.E}`, ...structuredClone(EPIC_DEFAULTS), ...fieldDefaults(specsOf(board, 'epic')), ...clean };
        validateEpic(board, epic, body, null);
        const moving = cardsToMove(board, body.cards);
        board.next.E++;
        touch(board, changes, 'epic', epic.id);
        board.epics.push(epic);
        moveIntoEpic(board, changes, moving, epic.id);
        commit(board, changes);
        return [201, { epic }];
      }
      case 'PATCH boards/:/epics/:': {
        const epic = find(board, 'epic', ids[1]);
        checkVersion('epic', epic, body.version);
        const clean = cleanEpic(body, specsOf(board, 'epic'));
        const moves = clean.groups ? cardsToRename(board.cards.filter((c) => c.epic === epic.id), 'group', body.rename?.groups, clean.groups.map((g) => g.code)) : [];
        const next = { ...epic, ...clean };
        validateEpic(board, next, body, epic);
        const moving = cardsToMove(board, body.cards);
        touch(board, changes, 'epic', epic.id);
        Object.assign(epic, next);
        setInCards(board, changes, moves);
        moveIntoEpic(board, changes, moving, epic.id);
        commit(board, changes);
        return [200, { epic }];
      }
      case 'DELETE boards/:/epics/:': {
        checkVersion('epic', find(board, 'epic', ids[1]), body.version);
        const own = board.cards.filter((c) => c.epic === ids[1]);
        if (own.length) throw httpError(`epic ${ids[1]} has ${own.length} cards: move them first`, 409);
        touch(board, changes, 'epic', ids[1]);
        setState(board, 'epic', ids[1], null);
        commit(board, changes);
        return [200, { deleted: ids[1] }];
      }

      case 'POST boards/:/cards': {
        const card = createCard(board, changes, body);
        commit(board, changes);
        return [201, { card, warnings: dependencyWarnings(board, card) }];
      }
      case 'PATCH boards/:/cards/:': {
        const card = find(board, 'card', ids[1]);
        checkVersion('card', card, body.version);
        const clean = cleanCard(body, specsOf(board, 'card'));
        if (clean.size && clean.estimateH === undefined && clean.size !== card.size) clean.estimateH = board.catalogs.sizes.find((s) => s.id === clean.size)?.hours ?? 0;
        const moved = clean.column !== undefined && clean.column !== card.column;
        if (moved && clean.order === undefined) clean.order = endOrder(board, clean.column, card.id);
        const next = { ...card, ...clean };
        checkCard(board, next);
        validateCard(board, next, body, card);
        touch(board, changes, 'card', card.id);
        Object.assign(card, next);
        renumber(board, changes, card.column);
        commit(board, changes);
        return [200, { card, warnings: moved ? dependencyWarnings(board, card) : [] }];
      }
      case 'DELETE boards/:/cards/:': {
        const card = find(board, 'card', ids[1]);
        checkVersion('card', card, body.version);
        const children = board.cards.filter((c) => c.parent === ids[1]);
        if (children.length) throw httpError(`${ids[1]} has subtasks: ${children.map((c) => c.id).join(', ')}`, 409);
        touch(board, changes, 'card', ids[1]);
        setState(board, 'card', ids[1], null);
        for (const other of board.cards.filter((c) => c.dependsOn.includes(ids[1]))) {
          touch(board, changes, 'card', other.id);
          other.dependsOn = other.dependsOn.filter((x) => x !== ids[1]);
        }
        commit(board, changes);
        return [200, { deleted: ids[1] }];
      }

      case 'POST boards/:/import': {
        const specs = { card: specsOf(board, 'card'), epic: specsOf(board, 'epic') };
        const model = parseImport(body.content, specs.card);
        const { next, plan } = mergeImport(board, model, user.id, specs, (b, card) => validateCard(b, card, card, board.cards.find((c) => c.id === card.id) ?? null));
        if (body.apply !== true) return [200, { plan }];
        applyImport(board, next, plan, changes);
        return [200, { plan, entry: commit(board, changes, {}, !model.exact) }];
      }

      // Deshace el último cambio propio que siga sin deshacer, o el que se pida (change), solo si nadie ha tocado después lo que
      // cambió. Rehacer es lo mismo con la entrada que lo deshizo.
      case 'POST boards/:/undo':
      case 'POST boards/:/redo': {
        const kind = route.split('/').at(-1);
        const found = undoSteps(readHistory(dataDir, board.id), user.id)[kind];
        const id = body.change ?? [...found.keys()].at(-1);
        const step = found.get(id);
        if (!step) throw httpError(`nothing to ${kind}`, 404);
        const refuse = (what) => httpError(`${what} changed afterwards: ${kind} it by hand`, 409);
        const changed = step.changes.find((c) => !sameState(stateOf(board, c.kind, c.id), c.after));
        if (changed) throw refuse(changed.id ?? changed.kind);
        const wrong = () => board.cards.filter((card) => {
          try { return checkCard(board, card); } catch { return true; }
        }).map((card) => card.id);
        const before = wrong();
        for (const c of step.changes) touch(board, changes, c.kind, c.id);
        for (const c of [...step.changes].reverse()) setState(board, c.kind, c.id, structuredClone(c.before));
        // Una tarjeta que se quedaría apuntando a algo que ya no está (la épica nueva en la que se ha metido, su tipo…).
        const lost = wrong().find((card) => !before.includes(card));
        if (lost) {
          rollback(board, changes);
          throw refuse(lost);
        }
        const entry = commit(board, changes, { [kind === 'undo' ? 'undoes' : 'redoes']: id });
        fillDefaults(board);
        return [200, { entry }];
      }
      default: throw httpError('route not found', 404);
    }
  };

  // /api/boards/<tablero>/ext/<extensión>/<ruta…>: solo si la extensión está activa en ese tablero.
  const extensionRoute = async (req, url, [boardId, name, ...rest]) => {
    const board = getBoard(boardId);
    const ext = registry.get(name);
    if (!ext || !board.extensions[name]) throw httpError(`extension not active on this board: ${name}`, 404);
    const match = matchRoute(ext.server.routes, req.method, rest);
    if (!match) throw httpError('route not found', 404);
    const body = req.method === 'GET' ? {} : await readJson(req);
    const changes = [];
    try {
      const result = await match.handler(context(board, ext, changes, { body, params: match.params, query: Object.fromEntries(url.searchParams) }));
      return Array.isArray(result) ? result : [200, result];
    } catch (e) {
      rollback(board, changes);
      throw e;
    }
  };

  // Tareas periódicas de las extensiones, en cada tablero donde están activas. Un fallo se apunta y no para a las demás.
  const runTask = async (board, ext, task) => {
    const changes = [];
    try {
      await task.run(context(board, ext, changes, { auto: true }));
    } catch (e) {
      rollback(board, changes);
      console.error(`Atalaya: task of ${nameInLogs(ext)} failed on ${board.title}: ${e.message}`);
    }
  };
  // El barrido de las sueltas que han cumplido su plazo en done es del núcleo: queda con via auto-archive y no se deshace.
  const sweepBoards = () => {
    for (const board of boards.values()) {
      try {
        commit(board, [], { via: 'auto-archive' }, false, true);
      } catch (e) {
        console.error(`Atalaya: auto-archive failed on ${board.title}: ${e.message}`);
      }
    }
  };
  // Sin nombre, también el barrido de las sueltas.
  const runTasks = async (name) => {
    if (!name) sweepBoards();
    for (const board of [...boards.values()]) {
      for (const ext of activeOf(board).filter((e) => !name || e.name === name)) {
        for (const task of ext.server.tasks ?? []) await runTask(board, ext, task);
      }
    }
  };
  // Con el permiso del usuario (prefs.updates): una vez al día mira si hay versión nueva y lo dice en la página. Con 'auto' además
  // la instala, pero solo cuando nadie tiene Atalaya abierta.
  const updateTask = async () => {
    if (!['notify', 'auto'].includes(prefs.updates)) return;
    try {
      if (updater.due()) {
        const { latest } = await updater.check();
        if (latest) for (const c of clients) c.write('event: app\ndata: {}\n\n');
      }
      const { latest, canInstall } = updater.state();
      if (prefs.updates === 'auto' && latest && canInstall && !clients.size) {
        await updater.install();
        openNew();
      }
    } catch (e) {
      console.error(`Atalaya: update failed: ${e.message}`);
    }
  };
  const startTasks = (ext) => {
    ext.timers = (ext.server.tasks ?? []).flatMap((task) => {
      const run = () => Promise.all([...boards.values()].filter((b) => b.extensions[ext.name]).map((b) => runTask(b, ext, task)));
      return [setInterval(run, (task.seconds ?? task.minutes * 60) * 1000), ...(task.atStart ? [setTimeout(run, 3000)] : [])];
    });
    for (const t of ext.timers) t.unref();
  };

  // Instalar, cambiar o quitar una extensión o un paquete con el servidor en marcha.
  const usedIn = (name) => [...boards.values()].filter((b) => b.extensions[name]);
  const unloadExtension = (name) => {
    const ext = registry.get(name);
    if (!ext) return;
    for (const t of ext.timers ?? []) clearInterval(t);
    registry.delete(name);
    const folder = ext.folder + path.sep;
    for (const file of Object.keys(require.cache)) if (file.startsWith(folder)) delete require.cache[file];
  };
  const unloadPackage = (name) => {
    for (const ext of packages.get(name)?.own ?? []) unloadExtension(ext);
    packages.delete(name);
  };
  const load = (kind) => (folder) => {
    const name = path.basename(folder);
    const origin = readOrigin(folder);
    if (kind === 'package') addPackage(folder, registry, packages, origin);
    else registry.set(name, { ...readExtension(folder, registry), origin, private: isPrivate(origin) });
    skipped.splice(0, skipped.length, ...skipped.filter((x) => x.kind !== kind || x.name !== name));
    for (const ext of kind === 'package' ? packages.get(name).own : [name]) {
      for (const b of usedIn(ext)) fillDefaults(b);
      if (options.timers !== false) startTasks(registry.get(ext));
    }
  };
  const turnOffFirst = (names) => {
    const using = [...new Set(names.flatMap(usedIn))];
    if (using.length) throw httpError(`turn it off first in: ${using.map((b) => b.title).join(', ')}`, 409);
  };
  // Si la publica otra persona que la que ya está: otra clave de firma (o ninguna) o, sin firma, otra cuenta de GitHub.
  const newPublisher = (old, now) => (old?.key ? old.key !== now.key : Boolean(old?.owner) && old.owner !== now.owner);
  // Sin commit solo enseña lo que hay; con él, lo instala.
  let installing = false;
  const installExtension = async ({ source, commit }) => {
    if (installing) throw httpError('another extension is being installed: try again', 409);
    installing = true;
    try {
      const found = await installer.download(source, commit);
      const { kind, manifest } = found;
      const { name, version = '', about = {}, title = '', description = '', author = '', atalaya = '', deprecated = '' } = manifest;
      const present = (kind === 'package' ? packages : registry).get(name) ?? skipped.find((x) => x.kind === kind && x.name === name);
      // Una de Atalaya, de un paquete o de config.json no se cambia por otra con el mismo nombre.
      if (present && !present.origin) throw httpError(`there is already an extension called ${name}`, 409);
      const compatible = isCompatible(atalaya);
      if (commit && !compatible) throw httpError(`it does not work with this version of Atalaya (${VERSION}): it needs ${atalaya}`, 409);
      const own = kind === 'package' ? foldersWith(path.join(found.ready, 'extensions'), 'extension.json').map((folder) => path.basename(folder)) : [];
      if (commit) {
        turnOffFirst((present?.own ?? []).filter((ext) => !own.includes(ext)));
        await installer.place(found, load(kind), kind === 'package' ? unloadPackage : unloadExtension);
      }
      return { kind, name, version, about, title, description, author, atalaya, deprecated, compatible, private: isPrivate(found.origin), own, ...found.origin, runs: found.runs, installed: present?.origin ?? null, changed: newPublisher(present?.origin, found.origin) };
    } finally {
      installing = false;
      installer.clean();
    }
  };
  // Al quitar un paquete se van sus extensiones; los tableros creados con él se quedan como están.
  const uninstall = (kind, name) => {
    const broken = skipped.find((x) => x.kind === kind && x.name === name && x.origin);
    const item = broken ?? (kind === 'package' ? packages : registry).get(name);
    if (!item?.origin) throw httpError(`${kind} not found: ${name}`, 404);
    turnOffFirst(kind === 'package' ? item.own ?? [] : [name]);
    if (broken) skipped.splice(skipped.indexOf(broken), 1);
    else (kind === 'package' ? unloadPackage : unloadExtension)(name);
    installer.remove(kind, name);
  };
  const openNew = () => (options.relaunch ?? relaunch)({ dataDir, port: server.address().port });
  if (options.timers !== false) {
    for (const ext of registry.values()) startTasks(ext);
    timers.push(setInterval(sweepBoards, SWEEP_MINUTES * 60000), setTimeout(sweepBoards, 3000));
    if (options.onStop || options.container) timers.push(setInterval(updateTask, UPDATE_MINUTES * 60000), setTimeout(updateTask, 60000));
    for (const t of timers) t.unref();
  }

  // La aplicación en este equipo: quién contesta (para el lanzador), accesos directos, conexión con las IA y cierre.
  const appRoute = async (req, res, [what, id]) => {
    const url = `http://127.0.0.1:${server.address().port}`;
    const setup = async () => ({ dataDir, system: process.platform, shortcuts: await desktop.list().catch(() => null), ai: connector.list(url), update: updater.state() });
    const route = `${req.method} ${[what, id && ':'].filter(Boolean).join('/')}`;
    if (route === 'GET ') return reply(res, 200, { name: 'atalaya', version: VERSION, homepage: HOMEPAGE, repository: REPOSITORY?.url, bugs: BUGS?.url, dataDir, canStop: Boolean(options.onStop), environment: options.environment ?? null, update: updater.state().latest?.version ?? '' });
    if (route === 'GET setup') return reply(res, 200, await setup());
    if (route === 'GET notes') return reply(res, 200, { version: VERSION, notes: notesOf(VERSION) });
    if (route === 'GET diagnosis') {
      const [ext, pkg] = [read('extensions'), read('packages')];
      return reply(res, 200, diagnose({
        version: VERSION, lang: prefs.lang || SYSTEM_LANG, updates: prefs.updates ?? 'off', boards: [...boards.values()], data: dataOf(dataDir), setup: await setup(),
        extensions: ext.extensions, packages: pkg.packages, broken: [...ext.broken, ...pkg.broken],
      }));
    }
    const body = req.method === 'GET' ? {} : await readJson(req);
    if (route === 'PUT shortcuts/:') {
      await desktop.set(id, body.on === true);
      return reply(res, 200, await setup());
    }
    if (route === 'PUT ai/:') {
      connector.set(id, body.on === true, url);
      return reply(res, 200, await setup());
    }
    if (route === 'POST extensions') return reply(res, 200, await installExtension(body));
    if (route === 'DELETE extensions/:' || route === 'DELETE packages/:') {
      uninstall(what === 'packages' ? 'package' : 'extension', id);
      return reply(res, 200, { removed: id });
    }
    if (route === 'POST update') {
      if (body.install === true && options.onStop) {
        await updater.install();
        // La página recibe la respuesta antes de que la versión nueva cierre esta.
        res.on('finish', openNew);
      } else await updater.check();
      return reply(res, 200, await setup());
    }
    if (route === 'POST stop' && options.onStop) {
      res.on('finish', options.onStop);
      return reply(res, 200, { stopped: true });
    }
    throw httpError('route not found', 404);
  };

  const server = http.createServer(async (req, res) => {
    try {
      // Sin cabeceras CORS, solo con Host local y escrituras en JSON: otra web no puede leer ni escribir los tableros.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) throw httpError('host not allowed', 403);
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(PAGE));
      }
      if (req.method === 'GET' && SCRIPTS.includes(url.pathname)) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(path.join(__dirname, 'page', url.pathname)));
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        clients.add(res);
        return req.on('close', () => clients.delete(res));
      }
      // De una extensión, la página solo recibe su page.js.
      const page = /^\/ext\/([\w-]+)\/page\.js$/.exec(url.pathname);
      if (req.method === 'GET' && page && registry.get(page[1])?.pageFile) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(registry.get(page[1]).pageFile));
      }
      // /api/boards/<id>/cards/<id> → ruta "boards/:/cards/:" e ids [<id>, <id>].
      const [api, ...parts] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (api !== 'api') throw httpError('route not found', 404);
      if (parts[0] === 'boards' && parts[2] === 'ext') {
        const [status, result] = await extensionRoute(req, url, [parts[1], ...parts.slice(3)]);
        return reply(res, status, result);
      }
      if (parts[0] === 'app') return await appRoute(req, res, parts.slice(1));
      const route = parts.map((p, i) => (i % 2 ? ':' : p)).join('/');
      const ids = parts.filter((_, i) => i % 2);
      if (req.method === 'GET') return reply(res, 200, read(route, ids, url));
      const body = await readJson(req);
      written = '';
      const [status, result] = write(`${req.method} ${route}`, ids, body);
      // Lo apuntado en el historial por esta escritura, para poder deshacer justo eso.
      if (written && !result.entry) result.change = written;
      return reply(res, status, result);
    } catch (e) {
      if (!e.status) console.error('Atalaya: %s %s:', req.method, req.url, e);
      return reply(res, e.status ?? 500, { error: e.message, ...e.extra });
    }
  });

  const close = server.close.bind(server);
  server.close = (done) => {
    for (const t of [...timers, ...[...registry.values()].flatMap((e) => e.timers ?? [])]) clearInterval(t);
    for (const c of clients) c.end();
    server.closeAllConnections();
    retryWaiting(5000);
    return close(done);
  };
  server.runTasks = runTasks;
  server.updateTask = updateTask;
  return server;
}

// Antes de arrancar: las extensiones que se cargan al crear el servidor piden estas funciones al núcleo.
module.exports = { createServer, newBoard, saveBoard, loadBoards, isVersionable, httpError };

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const port = Number(option('--port', DEFAULT_PORT));
  const dataDir = path.resolve(option('--data', DEFAULT_DATA));
  if (isVersionable(dataDir)) {
    console.error(`Atalaya no arranca: ${dataDir} está dentro de un repo git y no está ignorado.`);
    process.exit(1);
  }
  lockData(dataDir).then((free) => {
    if (!free) {
      console.error(`Atalaya no arranca: ya está en marcha con los datos de ${dataDir}. Usa la que está abierta o ciérrala antes.`);
      process.exit(1);
    }
    const stop = () => {
      server.close();
      process.exit(0);
    };
    // Lo que dejó la última actualización.
    clean(path.join(__dirname, '..'));
    // En un contenedor (Dockerfile) no vale 127.0.0.1: nadie llegaría desde fuera. Quien lo limita a este equipo es compose.yaml.
    const container = args.includes('--container') ? process.env.ATALAYA_CONTAINER || 'atalaya' : '';
    const environment = process.env.ATALAYA_ENV ? { name: process.env.ATALAYA_ENV, test: Boolean(process.env.ATALAYA_TEST) } : null;
    const server = createServer(dataDir, { onStop: container ? undefined : stop, container, environment });
    server.once('error', (e) => {
      console.error(`Atalaya no arranca: ${e.code === 'EADDRINUSE' ? `el puerto ${port} está ocupado; elige otro con --port` : e.message}`);
      process.exit(1);
    });
    server.listen(port, container ? '0.0.0.0' : '127.0.0.1', () => console.log(`Atalaya: http://127.0.0.1:${server.address().port}/ - ${dataDir}`));
    // Al cerrar se escribe lo que esperaba a que otro programa soltara un fichero.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, stop);
  });
}
