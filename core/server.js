#!/usr/bin/env node
'use strict';
// Servidor de Atalaya: sirve la página y guarda cada tablero en <datos>/boards/<id>.json, del que es el único escritor.
// Cada escritura queda en <datos>/boards/<id>.history.jsonl con quién, cuándo y el estado antes y después.
// Solo escucha en 127.0.0.1, rechaza cualquier Host que no sea local y pide la clave de la carpeta de datos (app/key.js).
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
const { findBrowser, openPage } = require('../app/browser.js');
const { createConnector } = require('../app/connect.js');
const { createDesktop } = require('../app/desktop.js');
const { HEADER, ensureKey, sameKey, proofOf, createTickets } = require('../app/key.js');
const { createUpdater, relaunch, clean } = require('../app/update.js');
const { createInstaller, readOrigin, isPrivate, parseSource } = require('../app/install.js');
const { notesOf } = require('../app/releases.js');
const { touchesOf } = require('../app/touches.js');
const { systemStore, createVault } = require('../app/protect.js');
const { diagnose, dataOf, diskOf } = require('../app/diagnose.js');
const { createUninstaller } = require('../app/uninstall.js');
const { CARD_DEFAULTS, FIELD_TYPES, EPIC_DEFAULTS, META, SETTING_TYPES, SYSTEM_LANG, httpError, newBoard } = require('./rules.js');
const { createBoards } = require('./boards.js');

// Windows busca un programa (git, gh, az) antes en la carpeta de trabajo que en el PATH: ahí puede haberlo dejado otra persona.
process.env.NoDefaultCurrentDirectoryInExePath = '1';

const DEFAULT_PORT = 6431;
const DEFAULT_DATA = path.join(os.homedir(), '.atalaya');
const PAGE = path.join(__dirname, 'page', 'index.html');
// Lo único que se sirve de core/page además de la página.
const SCRIPTS = ['/logic.js', '/icons.js', '/guide.js', '/events.js'];
const EXTENSIONS = path.join(__dirname, '..', 'extensions');
// Cada cuánto se miran las sueltas que ya han cumplido el plazo.
const SWEEP_MINUTES = 10;
const UPDATE_MINUTES = 10;
// Lo mínimo entre dos ventanas abiertas desde la página sin clave: cualquiera del equipo puede pedirlas.
const OPEN_MS = 5000;
// Cuántas conexiones sin clave se quedan a la escucha.
const MAX_STRANGERS = 20;
// Otra página no puede cargar nada de aquí, ni saber así si usas Atalaya, y la que se abre desde un enlace no recibe de dónde viene.
const DEFENSES = new Map([['x-content-type-options', 'nosniff'], ['cross-origin-resource-policy', 'same-origin'], ['referrer-policy', 'no-referrer']]);
const PROGRAMS_MS = 60000;
// Cada cuánto se mira si toca la copia del día, y cuántas se guardan de cada tablero.
const COPY_MINUTES = 60;
const COPIES = 7;
// Un .zip de 20 MB (el límite de app/install.js) en base64.
const UPLOAD_BYTES = 28e6;

// En Windows, renombrar sobre un fichero o añadirle líneas mientras otro proceso lo tiene abierto (el antivirus, el indexador o
// OneDrive) falla con EPERM, EBUSY o EACCES hasta que lo suelta, a veces durante segundos. Se reintenta ~300 ms sin soltar el
// hilo; si sigue bloqueado, la escritura queda a la espera y se reintenta en segundo plano: el último contenido de cada fichero
// en su temporal (que sobrevive a una caída y se recupera al cargar) y las líneas en orden.
const LOCKED = ['EPERM', 'EBUSY', 'EACCES'];
const waitingSaves = new Map();
const waitingLines = new Map();
// Los ficheros cuyas líneas no caben en el disco, o fallan por otra cosa: se dice una vez y se reintentan más despacio.
const stuck = new Set();
let tmpCount = 0;
/** @type {NodeJS.Timeout | null} */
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

function scheduleRetry(ms = 200) {
  retryTimer ??= setTimeout(retryWaiting, ms).unref();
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

function endsInNewline(file) {
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size;
  if (!size) return true;
  const last = Buffer.alloc(1);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, last, 0, 1, size - 1); } finally { fs.closeSync(fd); }
  return last[0] === 0x0a;
}

function flushLines(file, budget) {
  const lines = waitingLines.get(file);
  let size = 0;
  const write = () => {
    size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    // Tras un corte puede haber quedado una línea a medias: la nueva empieza en otra, para no perderse con ella.
    fs.appendFileSync(file, `${endsInNewline(file) ? '' : '\n'}${lines.join('')}`);
  };
  try {
    if (whileLocked(write, budget)) {
      stuck.delete(file);
      return waitingLines.delete(file);
    }
  } catch (e) {
    // Con el disco lleno puede haber entrado un trozo, que al reintentarlo saldría dos veces.
    try { fs.truncateSync(file, size); } catch { /* no llegó a crearse */ }
    throw e;
  }
  scheduleRetry();
  return false;
}

// Estas líneas ya se han dado por guardadas: esperan a que haya sitio en el disco, o a que se arregle lo que sea.
function waitLines(file, e) {
  if (!stuck.has(file)) console.error(`Atalaya: ${file} cannot be written, and it keeps trying: ${e.message}`);
  stuck.add(file);
  scheduleRetry(2000);
  return false;
}

// Reintenta lo que espera (o solo los ficheros que diga mine); con budget, sin soltar el hilo (al cerrar el servidor). Devuelve si ha quedado
// todo escrito.
/** @param {number} [budget] @param {(file: string) => boolean} [mine] */
function retryWaiting(budget = 0, mine = () => true) {
  retryTimer = null;
  for (const file of [...waitingSaves.keys()].filter((f) => mine(f))) {
    try { flushSave(file, budget); } catch (e) { console.error(`Atalaya: ${file} could not be written: ${e.message}`); }
  }
  for (const file of [...waitingLines.keys()].filter((f) => mine(f))) {
    try { flushLines(file, budget); } catch (e) { waitLines(file, e); }
  }
  return ![...waitingSaves.keys(), ...waitingLines.keys()].some((f) => mine(f));
}

const textOf = (value) => `${JSON.stringify(value, null, 2)}\n`;

// alongside: lo que se escribe con él. Va cuando el contenido ya está en el disco y aún no ha sustituido al fichero: o quedan los dos, o ninguno.
function writeJson(file, value, alongside = () => {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}-${++tmpCount}.tmp`;
  // flush: el contenido está en el disco antes de sustituir al fichero, para que un corte de luz no lo deje vacío.
  try {
    fs.writeFileSync(tmp, textOf(value), { flush: true });
    alongside();
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  const older = waitingSaves.get(file);
  waitingSaves.set(file, tmp);
  if (older) fs.rm(older, { force: true }, () => {});
  return flushSave(file);
}

// Añade una línea (con su \n) detrás de las que esperan, para no desordenarlas.
function appendLine(file, line) {
  if (waitingLines.has(file)) return waitingLines.get(file).push(line);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  waitingLines.set(file, [line]);
  try {
    return flushLines(file);
  } catch (e) {
    waitingLines.delete(file);
    throw e;
  }
}

// La de una extensión va cuando el tablero ya está guardado (el diario de un tablero compartido): si no cabe, espera en vez de perderse.
function keepLine(file, line) {
  try {
    return appendLine(file, line);
  } catch (e) {
    waitingLines.set(file, [line]);
    return waitLines(file, e);
  }
}

// Lo escrito y lo que espera a que se suelte el fichero.
function readLines(file) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  return `${text}${(waitingLines.get(file) ?? []).join('')}`.split('\n').filter(Boolean);
}

// Si quedó un temporal más nuevo que el fichero (el servidor paró mientras esperaba), pasa a ser el fichero; los demás se borran, salvo
// si el fichero no se puede leer: entonces quizá sirvan.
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
  const value = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  for (const f of tmps) fs.rmSync(f, { force: true });
  return value;
}

function boardsDir(dataDir) {
  return path.join(dataDir, 'boards');
}

function historyFile(dataDir, id) {
  return path.join(boardsDir(dataDir), `${id}.history.jsonl`);
}

// Con entry, el tablero y la línea de su historial.
function saveBoard(dataDir, board, entry) {
  writeJson(path.join(boardsDir(dataDir), `${board.id}.json`), board, () => { if (entry) appendLine(historyFile(dataDir, board.id), `${JSON.stringify(entry)}\n`); });
}

const isBoard = (board) => ['columns', 'cards'].every((key) => Array.isArray(board?.[key]));

// Uno que no se puede leer se aparta en unreadable y se arranca con los demás. Su fichero se queda como está.
/** @param {string} dataDir @param {{ id: string, title: string, problem: string }[]} [unreadable] */
function loadBoards(dataDir, unreadable = []) {
  const dir = boardsDir(dataDir);
  if (!fs.existsSync(dir)) return [];
  const ids = new Set(fs.readdirSync(dir).filter((f) => /\.json(\.[\d-]+\.tmp)?$/.test(f)).map((f) => f.slice(0, f.indexOf('.json'))));
  return [...ids].flatMap((id) => {
    const file = path.join(dir, `${id}.json`);
    try {
      const board = recoverJson(file);
      if (board && !isBoard(board)) throw new Error('it is not a board');
      return board ?? [];
    } catch (e) {
      console.error(`Atalaya: ${file} could not be read, starting without that board: ${e.message}`);
      unreadable.push({ id, title: titleIn(file) || id, problem: e.message });
      return [];
    }
  });
}

// El título de un tablero que ya no es JSON válido, si está entero al principio.
function titleIn(file) {
  try {
    return JSON.parse(/"title": ("(?:[^"\\]|\\.)*")/.exec(fs.readFileSync(file, 'utf8').slice(0, 5000))?.[1] ?? '""');
  } catch { return ''; }
}

// Una línea que no se puede leer (un corte a mitad de escritura) se salta: los demás cambios siguen ahí.
const damaged = new Set();
function readHistory(dataDir, id) {
  const file = historyFile(dataDir, id);
  return readLines(file).flatMap((line) => {
    try {
      const entry = JSON.parse(line);
      if (Array.isArray(entry?.changes)) return entry;
    } catch { /* a medias */ }
    if (!damaged.has(file)) console.error(`Atalaya: ${file} has lines that cannot be read: they are skipped`);
    damaged.add(file);
    return [];
  });
}

// La copia del día: <datos>/backups/<tablero>/<AAAA-MM-DD>.json, solo si el tablero ha cambiado desde la anterior. Sirve ante un tablero
// roto o un cambio del que arrepentirse, no ante un disco perdido: está en el mismo.
const copiesDir = (dataDir, id) => path.join(dataDir, 'backups', id);
function copiesOf(dataDir, id) {
  const dir = copiesDir(dataDir, id);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort() : [];
}

// La última que se puede leer.
function lastCopy(dataDir, id) {
  for (const name of copiesOf(dataDir, id).reverse()) {
    try {
      const board = JSON.parse(fs.readFileSync(path.join(copiesDir(dataDir, id), name), 'utf8'));
      if (board.id === id && isBoard(board)) return board;
    } catch { /* la anterior */ }
  }
  return null;
}

/** @param {string} dataDir @param {Iterable<Record<string, any>>} boards @param {Date} now */
function copyBoards(dataDir, boards, now) {
  // En sueco, la fecha local es AAAA-MM-DD.
  const today = `${now.toLocaleDateString('sv')}.json`;
  for (const board of boards) {
    try {
      const dir = copiesDir(dataDir, board.id);
      const copies = copiesOf(dataDir, board.id);
      const last = copies.at(-1);
      if (copies.includes(today) || (last && fs.readFileSync(path.join(dir, last), 'utf8') === textOf(board))) continue;
      writeJson(path.join(dir, today), board);
      for (const old of [...copies, today].sort().slice(0, -COPIES)) fs.rmSync(path.join(dir, old), { force: true });
    } catch (e) {
      console.error(`Atalaya: the daily copy of ${board.title} failed: ${e.message}`);
    }
  }
}

// Lo que createBoards necesita para guardar, en la carpeta de datos.
function diskStore(dataDir) {
  return {
    save: (board, entry) => saveBoard(dataDir, board, entry),
    history: (id) => readHistory(dataDir, id),
    // Borrar es mover a <datos>/deleted: se puede recuperar a mano.
    remove(id) {
      const deleted = path.join(dataDir, 'deleted');
      fs.mkdirSync(deleted, { recursive: true });
      const busy = httpError('the board files are busy (another program has them open): try again', 409);
      const [file, history] = [path.join(boardsDir(dataDir), `${id}.json`), historyFile(dataDir, id)];
      if (!retryWaiting(2000, (f) => f === file || f === history)) throw busy;
      if (!whileLocked(() => fs.renameSync(file, path.join(deleted, `${id}.json`)), 2000)) throw busy;
      if (fs.existsSync(history)) whileLocked(() => fs.renameSync(history, path.join(deleted, `${id}.history.jsonl`)), 2000);
    },
    saveUser(user) {
      const file = path.join(dataDir, 'config.json');
      writeJson(file, { ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}), user });
    },
    savePrefs: (prefs) => { writeJson(path.join(dataDir, 'prefs.json'), prefs); },
  };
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
  for (const [kind, core] of Object.entries({ card: CARD_DEFAULTS, epic: EPIC_DEFAULTS })) {
    for (const [field, spec] of Object.entries(manifest.fields?.[kind] ?? {})) {
      const taken = field in core || ['id', 'createdAt', ...META].includes(field) || [...extensions.values()].some((e) => field in (e.manifest.fields?.[kind] ?? {}));
      if (taken) throw new Error(`extension ${name}: ${kind} field ${field} is already taken`);
      if (!(spec.type in FIELD_TYPES)) throw new Error(`extension ${name}: ${kind} field ${field} has an unknown type`);
    }
  }
  const file = (x) => (fs.existsSync(path.join(folder, x)) ? path.join(folder, x) : '');
  // Cómo se usa, en how.<idioma>.md: texto, nunca HTML (lib. de la página: logic.js, textBlocks).
  const how = Object.fromEntries(['es', 'en'].filter((lang) => file(`how.${lang}.md`)).map((lang) => [lang, fs.readFileSync(file(`how.${lang}.md`), 'utf8').slice(0, 20000)]));
  return { name, package: pkg, folder, private: false, manifest, how, touches: touchesOf(folder), server: file('server.js') ? require(file('server.js')) : {}, pageFile: file('page.js') };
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
  packages.set(manifest.name, { name: manifest.name, dir, manifest, origin, private: isPrivate(origin), own, touches: touchesOf(dir) });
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

// La carpeta con el repositorio (.git) en el que está dir, o ''.
/** @param {string} dir @returns {string} */
function repoOf(dir) {
  if (fs.existsSync(path.join(dir, '.git'))) return dir;
  const up = path.dirname(dir);
  return up === dir ? '' : repoOf(up);
}

// Los datos son privados: dentro de un repo git solo se aceptan en una ruta ignorada. Git ejecuta lo que diga la configuración del
// repositorio, así que solo se le pregunta si hay uno, desde él, y sin fsmonitor. En una carpeta que escriben otros no se le pregunta
// nunca (checkFolder, en extensions/share/server.js).
function isVersionable(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const repo = repoOf(fs.realpathSync(dir));
  return repo !== '' && spawnSync('git', ['-c', 'core.fsmonitor=false', '-C', repo, 'check-ignore', '-q', fs.realpathSync(dir)], { cwd: __dirname }).status === 1;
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
    lock.once('error', (/** @type {NodeJS.ErrnoException} */ e) => {
      if (e.code !== 'EADDRINUSE') {
        console.error(`Atalaya: no se puede comprobar si ${dataDir} ya está en uso. / It cannot be checked whether ${dataDir} is already in use. ${e.message}`);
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

// La IA que hace la petición, como la nombra su MCP; vacío, la página.
function clientOf(req) {
  try { return decodeURIComponent(req.headers['x-atalaya-client'] ?? ''); } catch { return ''; }
}

async function readJson(req, limit = 4e6) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw httpError('content-type must be application/json', 415);
  // Se juntan los bytes y se decodifica al final: una ñ puede llegar partida entre dos trozos.
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > limit) throw httpError('body too large', 413);
  }
  const body = Buffer.concat(chunks).toString('utf8');
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw httpError('invalid JSON');
  }
}

// options: timers (false en los tests: las tareas periódicas solo corren con runTasks), now (reloj) y services (p. ej. az falso),
// que llegan a las extensiones en su contexto. key es la clave de la API: sin ella no se pide ninguna (tests, demo y recorrido).
/** @param {string} dataDir @param {Record<string, any>} [options] */
function createServer(dataDir, options = {}) {
  const clients = new Set();
  /** @type {http.ServerResponse[]} */
  const strangers = [];
  const installer = createInstaller({ dataDir, ...options.install });
  const { extensions: registry, packages, skipped } = loadExtensions(loadConfig(dataDir).packages ?? [], installer.dirs);
  const now = options.now ?? (() => new Date());
  const timers = [];
  // home y folders: otras carpetas del usuario, para los tests.
  const connector = createConnector({ home: options.home, container: options.container });
  const desktop = createDesktop({ folders: options.folders, home: options.home, dataDir, container: options.container });
  const updater = createUpdater({ repository: REPOSITORY?.url, container: options.container, ...options.update });
  const uninstaller = createUninstaller({ dataDir, desktop, connector, container: options.container, ...options.uninstall });
  const { key = '' } = options;
  const tickets = createTickets();
  // Las claves de las extensiones, protegidas con la cuenta del sistema. Sin vault (tests, demo y recorrido), sin proteger.
  const vault = options.vault ?? createVault(dataDir, { store: null });
  let openedAt = 0;
  const reply = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const broadcast = (boardId) => {
    for (const c of clients) c.write(`data: ${JSON.stringify({ board: boardId })}\n\n`);
  };
  /** @type {{ id: string, title: string, problem: string }[]} */
  const unreadable = [];
  const core = createBoards({
    list: loadBoards(dataDir, unreadable), unreadable, user: loadUser(dataDir), prefs: loadPrefs(dataDir), store: diskStore(dataDir), registry, packages, now, services: options.services, notify: broadcast,
    forExtension: (ext) => ({ dir: path.join(dataDir, 'ext', ext.name), writeJson, appendLine: keepLine, readSecret: vault.read, writeSecret: vault.write }),
  });
  const { boards, context, rollback, getBoard, fillDefaults, activeOf, nameInLogs } = core;

  // Buscar un programa mira todas las carpetas del PATH, decenas de ms, y la página y las IA piden las extensiones a cada paso: se
  // recuerda un minuto.
  const programs = new Map();
  /** @param {string} name */
  const programIsHere = (name) => {
    const known = programs.get(name);
    if (known && Date.now() - known.at < PROGRAMS_MS) return known.found;
    const found = hasProgram(name);
    programs.set(name, { found, at: Date.now() });
    return found;
  };

  // Lo instalado en este equipo, para la sección Extensiones.
  const installed = (what) => {
    if (what === 'extensions') {
      const card = ({ name, package: pkg = '', manifest, origin = null, private: hidden }) => ({
        name, package: pkg, private: hidden, version: manifest.version ?? '', description: manifest.description ?? '', about: manifest.about ?? {},
        author: manifest.author ?? '', license: manifest.license ?? '', atalaya: manifest.atalaya ?? '', deprecated: manifest.deprecated ?? '',
        roles: manifest.roles ?? [], requires: manifest.requires ?? [], programs: (manifest.programs ?? []).map((program) => ({ name: program, found: programIsHere(program) })),
        settings: manifest.settings ?? {}, origin, boards: [...boards.values()].filter((b) => name in b.extensions).length,
        compatible: isCompatible(manifest.atalaya),
      });
      return {
        extensions: [...registry.values()].map((x) => ({
          ...card(x), how: x.how, touches: x.touches, fields: x.manifest.fields ?? {}, labels: x.manifest.labels ?? {}, page: Boolean(x.pageFile),
          exclusive: x.manifest.exclusive === true, active: [...boards.values()].some((b) => x.name in b.extensions),
          tools: (x.server.tools ?? []).map(({ name: tool, description, route, inputSchema }) => ({ name: tool, description, route, inputSchema })),
        })),
        // Las instaladas que no se han podido cargar, con el motivo: se ven y se pueden desinstalar.
        broken: skipped.filter((x) => x.kind === 'extension').map((x) => ({ ...card(x), problem: x.problem })),
        others: allowsOthers(),
      };
    }
    const card = ({ name, manifest, origin, private: hidden, own = [] }) => ({
      name, title: manifest.title ?? name, version: manifest.version ?? '', description: manifest.description ?? '', about: manifest.about ?? {},
      author: manifest.author ?? '', license: manifest.license ?? '', atalaya: manifest.atalaya ?? '', deprecated: manifest.deprecated ?? '', compatible: isCompatible(manifest.atalaya),
      extensions: Object.keys(manifest.extensions ?? {}), own, private: hidden, origin,
      columns: (manifest.board?.columns ?? []).map((c) => c.name), types: manifest.board?.catalogs?.types ?? [], sizes: (manifest.board?.catalogs?.sizes ?? []).map((s) => s.id),
      validations: manifest.board?.catalogs?.validations ?? [], boards: [...boards.values()].filter((b) => b.package === name).length,
    });
    return { packages: [...packages.values()].map((x) => ({ ...card(x), touches: x.touches })), broken: skipped.filter((x) => x.kind === 'package').map((x) => ({ ...card(x), problem: x.problem })) };
  };

  // /api/boards/<tablero>/ext/<extensión>/<ruta…>: solo si la extensión está activa en ese tablero.
  /** @param {http.IncomingMessage} req @param {URL} url @param {string[]} parts */
  const extensionRoute = async (req, url, [boardId, name, ...rest]) => {
    const board = getBoard(boardId);
    const ext = registry.get(name);
    if (!ext || !board.extensions[name]) throw httpError(`extension not active on this board: ${name}`, 404);
    const match = matchRoute(ext.server.routes, req.method, rest);
    if (!match) throw httpError('route not found', 404);
    const body = req.method === 'GET' ? {} : await readJson(req);
    const changes = [];
    try {
      const result = await match.handler(context(board, ext, changes, { with: clientOf(req), body, params: match.params, query: Object.fromEntries(url.searchParams) }));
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
      // En un tablero en el que solo se puede mirar, lo hace el equipo de otro.
      if (e.status !== 403) console.error(`Atalaya: task of ${nameInLogs(ext)} failed on ${board.title}: ${e.message}`);
    }
  };
  // De entrada sí; se quita en «En tu equipo».
  const copyDay = () => { if (core.prefs().copies !== false) copyBoards(dataDir, boards.values(), now()); };
  // Sin nombre, también la copia del día y el barrido de las sueltas.
  const runTasks = async (name) => {
    if (!name) copyDay();
    if (!name) core.sweep();
    for (const board of [...boards.values()]) {
      for (const ext of activeOf(board).filter((e) => !name || e.name === name)) {
        for (const task of ext.server.tasks ?? []) await runTask(board, ext, task);
      }
    }
  };
  // Con el permiso del usuario (prefs.updates): una vez al día mira si hay versión nueva y lo dice en la página. Con 'auto' además
  // la instala, pero solo cuando nadie tiene Atalaya abierta.
  const updateTask = async () => {
    if (!['notify', 'auto'].includes(core.prefs().updates)) return;
    try {
      if (updater.due()) {
        const { latest } = await updater.check();
        if (latest) for (const c of clients) c.write('event: app\ndata: {}\n\n');
      }
      const { latest, canInstall } = updater.state();
      if (core.prefs().updates === 'auto' && latest && canInstall && !clients.size) {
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
  // De entrada solo se instala lo revisado del catálogo. Lo demás, si la persona lo ha permitido o si, sin haber dicho nada, ya tiene alguna
  // de fuera de antes: así no se queda sin poder actualizarla.
  const allowsOthers = () => core.prefs().otherExtensions ?? [...registry.values(), ...packages.values(), ...skipped].some((x) => (x.private || x.origin) && !x.origin?.reviewed);
  // El commit revisado de esa dirección y el que toca bajar.
  const pick = async ({ source, commit, file }) => {
    const others = allowsOthers();
    const checked = file ? '' : await installer.reviewed(source);
    if (!others && !checked) throw httpError('only the reviewed extensions of the catalog can be installed: to install this one, turn on "Allow other extensions"', 403);
    if (!others && commit && commit !== checked) throw httpError('it has changed since you looked at it: look at it again', 409);
    // Quien pide una rama o un commit concretos, y puede, recibe eso.
    const wanted = !others || (checked && parseSource(source).ref === 'HEAD') ? checked : undefined;
    return { checked, commit: commit ?? wanted };
  };
  // Sin commit solo enseña lo que hay; con él, lo instala.
  let installing = false;
  const installExtension = async ({ source, commit, file }) => {
    if (installing) throw httpError('another extension is being installed: try again', 409);
    installing = true;
    try {
      const { checked, commit: wanted } = await pick({ source, commit, file });
      const found = await installer.download(source, wanted, file, checked);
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
      return { kind, name, version, about, title, description, author, atalaya, deprecated, compatible, private: isPrivate(found.origin), own, ...found.origin, touches: found.touches, touched: present?.touches ?? null, installed: present?.origin ?? null, changed: newPublisher(present?.origin, found.origin) };
    } finally {
      installing = false;
      installer.clean();
    }
  };
  // Al quitar un paquete se van sus extensiones; los tableros creados con él se quedan como están.
  const uninstall = async (kind, name) => {
    if (installing) throw httpError('another extension is being installed: try again', 409);
    const broken = skipped.find((x) => x.kind === kind && x.name === name && x.origin);
    const item = broken ?? (kind === 'package' ? packages : registry).get(name);
    if (!item?.origin) throw httpError(`${kind} not found: ${name}`, 404);
    turnOffFirst(kind === 'package' ? item.own ?? [] : [name]);
    installing = true;
    try { await installer.remove(kind, name); } finally { installing = false; }
    if (broken) skipped.splice(skipped.indexOf(broken), 1);
    else (kind === 'package' ? unloadPackage : unloadExtension)(name);
  };
  const portOf = () => /** @type {net.AddressInfo} */ (server.address()).port;
  const openNew = () => (options.relaunch ?? relaunch)({ dataDir, port: portOf() });
  if (options.timers !== false) {
    for (const ext of registry.values()) startTasks(ext);
    timers.push(setInterval(copyDay, COPY_MINUTES * 60000), setTimeout(copyDay, 2000));
    timers.push(setInterval(core.sweep, SWEEP_MINUTES * 60000), setTimeout(core.sweep, 3000));
    if (options.onStop || options.container) timers.push(setInterval(updateTask, UPDATE_MINUTES * 60000), setTimeout(updateTask, 60000));
    for (const t of timers) t.unref();
  }

  // La aplicación en este equipo: quién contesta (para el lanzador), accesos directos, conexión con las IA y cierre.
  /** @param {http.IncomingMessage} req @param {http.ServerResponse} res @param {string[]} parts */
  const appRoute = async (req, res, [what, id], unlocked = true, nonce = /** @type {string | null} */ (null)) => {
    const url = `http://127.0.0.1:${portOf()}`;
    const setup = async () => ({ dataDir, folder: path.join(__dirname, '..'), system: process.platform, canWindow: Boolean(findBrowser()), shortcuts: await desktop.list().catch(() => null), ai: connector.list(url), update: updater.state() });
    const route = `${req.method} ${[what, id && ':'].filter(Boolean).join('/')}`;
    // Sin clave: que está, para el lanzador, el MCP y la página que aún no la tiene, y cómo conseguirla. dataDir: dónde leerla.
    if (!unlocked) {
      if (route === 'GET ') return reply(res, 200, { name: 'atalaya', version: VERSION, dataDir, canStop: Boolean(options.onStop), locked: true, canOpen: Boolean(options.onStop), container: options.container ?? '', proof: proofOf(key, nonce, [portOf(), options.publicPort]) });
      if (route === 'POST key') {
        if (!tickets.take((await readJson(req)).ticket)) throw httpError('that link has already been used or is too old', 403);
        return reply(res, 200, { key });
      }
      // La abre el servidor en el navegador de su dueño, con un pase: quien lo pida desde otra cuenta o un contenedor no recibe nada.
      if (route === 'POST open' && options.onStop) {
        await readJson(req);
        if (Date.now() - openedAt < OPEN_MS) throw httpError('it has just been opened', 429);
        openedAt = Date.now();
        (options.openPage ?? openPage)(`${url}/#ticket=${tickets.give()}`, dataDir);
        return reply(res, 200, {});
      }
      throw locked();
    }
    if (route === 'GET ') return reply(res, 200, { name: 'atalaya', version: VERSION, homepage: HOMEPAGE, repository: REPOSITORY?.url, bugs: BUGS?.url, dataDir, canStop: Boolean(options.onStop), environment: options.environment ?? null, utcOffset: options.container && !options.environment ? -new Date().getTimezoneOffset() : null, update: updater.state().latest?.version ?? '' });
    if (route === 'GET setup') return reply(res, 200, await setup());
    if (route === 'GET notes') return reply(res, 200, { version: VERSION, notes: notesOf(VERSION) });
    if (route === 'GET diagnosis') {
      const [ext, pkg] = [installed('extensions'), installed('packages')];
      const [state, disk] = await Promise.all([setup(), diskOf(fs.realpathSync(dataDir), { container: Boolean(options.container) })]);
      return reply(res, 200, diagnose({
        version: VERSION, lang: core.prefs().lang || SYSTEM_LANG, updates: core.prefs().updates ?? 'off', boards: [...boards.values()], data: dataOf(dataDir), setup: state, disk, keys: vault.status(),
        extensions: ext.extensions, packages: pkg.packages, broken: [...ext.broken, ...pkg.broken],
        unreadable: unreadable.map(({ id: board, title }) => ({ id: board, title, file: path.join(boardsDir(dataDir), `${board}.json`), copy: Boolean(lastCopy(dataDir, board)) })),
        lost: [...boards.values()].map(({ id: board, title }) => ({ title, lines: readLines(historyFile(dataDir, board)).length - readHistory(dataDir, board).length })).filter((x) => x.lines),
      }));
    }
    const body = req.method === 'GET' ? {} : await readJson(req, route === 'POST extensions' ? UPLOAD_BYTES : undefined);
    if (route === 'PUT shortcuts/:') {
      await desktop.set(id, body.on === true);
      return reply(res, 200, await setup());
    }
    if (route === 'PUT ai/:') {
      connector.set(id, body.on === true, url);
      return reply(res, 200, await setup());
    }
    if (route === 'POST recover/:') {
      const copy = unreadable.some((x) => x.id === id) && lastCopy(dataDir, id);
      if (!copy) throw httpError('there is no copy of that board to get it back from', 404);
      // El estropeado se aparta, no se borra.
      const deleted = path.join(dataDir, 'deleted');
      fs.mkdirSync(deleted, { recursive: true });
      fs.copyFileSync(path.join(boardsDir(dataDir), `${id}.json`), path.join(deleted, `${id}.damaged-${Date.now()}.json`));
      const { title } = core.recover(copy);
      unreadable.splice(unreadable.findIndex((x) => x.id === id), 1);
      broadcast(id);
      return reply(res, 200, { id, title });
    }
    if (route === 'POST ticket') return reply(res, 200, { ticket: tickets.give() });
    // Con la clave de antes todavía en el navegador, el enlace del lanzador también vale.
    if (route === 'POST key' && tickets.take(body.ticket)) return reply(res, 200, { key });
    if (route === 'POST extensions') return reply(res, 200, await installExtension(body));
    if (route === 'DELETE extensions/:' || route === 'DELETE packages/:') {
      await uninstall(what === 'packages' ? 'package' : 'extension', id);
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
      res.on('finish', () => options.onStop());
      return reply(res, 200, { stopped: true });
    }
    // Primero lo que puede fallar, con todo todavía en su sitio; se borra al final, con el servidor cerrado y la respuesta entregada.
    if (route === 'POST uninstall' && options.onStop) {
      if (typeof body.data !== 'boolean') throw httpError('data must be true or false: whether the boards are deleted too');
      const done = await uninstaller.disconnect();
      res.on('finish', () => options.onStop(() => uninstaller.erase(body.data)));
      return reply(res, 200, done);
    }
    throw httpError('route not found', 404);
  };

  const locked = () => httpError(`the key is missing or wrong: it is in the file "key" of the data folder, and goes in the header ${HEADER}. An AI app that was open while Atalaya was updated has to be restarted`, 401);
  const server = http.createServer(async (req, res) => {
    res.setHeaders(DEFENSES);
    try {
      // Sin cabeceras CORS, solo con Host local y escrituras en JSON: otra web no puede leer ni escribir los tableros.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) throw httpError('host not allowed', 403);
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/') {
        // La página no ejecuta más código que el suyo y el de las extensiones, ni pide nada fuera del equipo. Otra web no puede enseñarla
        // dentro de un marco, para que alguien pulse aquí creyendo que pulsa allí.
        const nonce = crypto.randomBytes(16).toString('base64');
        const policy = `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'`;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': policy });
        return res.end(fs.readFileSync(PAGE, 'utf8').replace('<script>', `<script nonce="${nonce}">`));
      }
      if (req.method === 'GET' && SCRIPTS.includes(url.pathname)) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(path.join(__dirname, 'page', url.pathname)));
      }
      // Un script y un EventSource no llevan cabeceras: ahí la clave va en la dirección.
      const unlocked = !key || sameKey(req.headers[HEADER] ?? (req.method === 'GET' && /^\/(api\/events$|ext\/)/.test(url.pathname) ? url.searchParams.get('key') : ''), key);
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        // Sin clave no se cuenta nada, pero se contesta: una página abierta con la versión anterior ve así que tiene que recargarse. Solo a las
        // últimas: si no, cualquier programa del equipo podría llenar esto de conexiones.
        if (!unlocked) { if (strangers.push(res) > MAX_STRANGERS) strangers.shift()?.end(); return; }
        clients.add(res);
        return req.on('close', () => clients.delete(res));
      }
      // De una extensión, la página solo recibe su page.js.
      const page = /^\/ext\/([\w-]+)\/page\.js$/.exec(url.pathname);
      if (!unlocked && page) throw locked();
      if (req.method === 'GET' && page && registry.get(page[1])?.pageFile) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(registry.get(page[1]).pageFile));
      }
      const [api, ...parts] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (api !== 'api') throw httpError('route not found', 404);
      if (parts[0] === 'app' && !unlocked) return await appRoute(req, res, parts.slice(1), false, url.searchParams.get('nonce'));
      if (!unlocked) throw locked();
      if (parts[0] === 'boards' && parts[2] === 'ext') {
        const [status, result] = await extensionRoute(req, url, [parts[1], ...parts.slice(3)]);
        return reply(res, status, result);
      }
      if (parts[0] === 'app') return await appRoute(req, res, parts.slice(1));
      if (req.method === 'GET' && ['extensions', 'packages'].includes(parts.join('/'))) return reply(res, 200, installed(parts[0]));
      return reply(res, ...core.handle(req.method ?? '', parts, url.searchParams, req.method === 'GET' ? {} : await readJson(req), clientOf(req)));
    } catch (e) {
      if (e instanceof URIError) Object.assign(e, { status: 400 });
      if (!e.status) console.error('Atalaya: %s %s:', req.method, req.url?.split('?')[0], e);
      return reply(res, e.status ?? 500, { error: e.message, ...e.extra });
    }
  });

  // Con los 5 s de Node, si el proceso se para un rato (un equipo lento, o que vuelve de dormir) corta la conexión que otro iba a usar.
  server.keepAliveTimeout = 60000;
  const close = server.close.bind(server);
  server.close = (done) => {
    for (const t of [...timers, ...[...registry.values()].flatMap((e) => e.timers ?? [])]) clearInterval(t);
    for (const c of clients) c.end();
    server.closeAllConnections();
    retryWaiting(5000);
    return close(done);
  };
  return Object.assign(server, { runTasks, updateTask });
}

// Antes de arrancar: las extensiones que se cargan al crear el servidor piden estas funciones al núcleo.
module.exports = { createServer, newBoard, saveBoard, loadBoards, isVersionable, repoOf, httpError };

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const port = Number(option('--port', DEFAULT_PORT));
  const dataDir = path.resolve(option('--data', DEFAULT_DATA));
  // Antes de arrancar no se sabe en qué idioma va: en los dos.
  const giveUp = (/** @type {string} */ es, /** @type {string} */ en) => {
    console.error(`Atalaya no arranca: ${es} / Atalaya does not start: ${en}`);
    process.exit(1);
  };
  if (isVersionable(dataDir)) giveUp(`${dataDir} está dentro de un repositorio git y no está ignorado.`, `${dataDir} is inside a git repository that does not ignore it.`);
  lockData(dataDir).then((free) => {
    if (!free) giveUp(`ya está en marcha con los datos de ${dataDir}. Usa la que está abierta o ciérrala antes.`, `it is already running with the data in ${dataDir}. Use the one that is open, or close it first.`);
    const stop = (/** @type {() => void} */ last = () => {}) => {
      server.close();
      last();
      process.exit(0);
    };
    // Lo que dejó la última actualización.
    clean(path.join(__dirname, '..'));
    // En un contenedor (Dockerfile) no vale 127.0.0.1: nadie llegaría desde fuera. Quien lo limita a este equipo es compose.yaml.
    const container = args.includes('--container') ? process.env.ATALAYA_CONTAINER || 'atalaya' : '';
    const environment = process.env.ATALAYA_ENV ? { name: process.env.ATALAYA_ENV, test: Boolean(process.env.ATALAYA_TEST) } : null;
    // En Windows, un programa (gh, az, git) se busca antes en la carpeta actual que en el PATH: aquí no.
    process.env.NoDefaultCurrentDirectoryInExePath = '1';
    const server = createServer(dataDir, { key: ensureKey(dataDir), vault: createVault(dataDir, { store: systemStore({ container }) }), onStop: container ? undefined : stop, container, publicPort: container ? Number(process.env.ATALAYA_PORT) : 0, environment });
    server.once('error', (/** @type {NodeJS.ErrnoException} */ e) => {
      if (e.code === 'EADDRINUSE') giveUp(`el puerto ${port} está ocupado; elige otro con --port.`, `port ${port} is in use; choose another one with --port.`);
      giveUp(e.message, e.message);
    });
    server.listen(port, container ? '0.0.0.0' : '127.0.0.1', () => console.log(`Atalaya: http://127.0.0.1:${/** @type {net.AddressInfo} */ (server.address()).port}/ - ${dataDir}`));
    // Al cerrar se escribe lo que esperaba a que otro programa soltara un fichero.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => stop());
  });
}
