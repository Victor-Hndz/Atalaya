'use strict';
// Conecta Atalaya con las IA de este equipo: escribe su servidor MCP en el fichero de configuración de cada una.
// Qué IA hay y dónde guarda cada una su configuración está en ai-clients.json: añadir otra es añadir una línea allí.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { clients: CLIENTS, chats } = require('./ai-clients.json');
const { commandOf, fromStore, load } = require('./store.js');
const toml = require('./toml-entry.js');

const SCRIPT = 'mcp/atalaya-mcp.js';
const SERVER = path.join(__dirname, '..', SCRIPT);
const NAME = 'atalaya';
// La que usa el servidor MCP si su entrada no dice otra.
const DEFAULT_URL = 'http://127.0.0.1:6431';

const fail = (message, status) => Object.assign(new Error(message), { status });
const samePath = (a, b) => path.relative(path.resolve(String(a ?? '')), path.resolve(b)) === '';

// Rutas de un patrón: ~ y %VARIABLE% al principio, y * dentro del nombre de una carpeta (solo las que existen).
function expand(pattern, home) {
  const roots = home
    ? { APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') }
    : process.env;
  const [first, ...rest] = pattern.split('/');
  const root = first === '~' ? home ?? os.homedir() : roots[first.slice(1, -1)];
  if (!root) return [];
  return rest.reduce((dirs, name) => dirs.flatMap((dir) => {
    if (!name.includes('*')) return [path.join(dir, name)];
    const [start, end] = name.split('*');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((x) => x.toLowerCase().startsWith(start.toLowerCase()) && x.endsWith(end)).sort().map((x) => path.join(dir, x));
  }), [root]);
}

// El fichero que usa la IA: el primero que existe; si no hay ninguno, el primero cuya carpeta existe, o el último.
function configFile(client, home) {
  const patterns = Array.isArray(client.files) ? client.files : client.files[process.platform] ?? [];
  const files = patterns.flatMap((p) => expand(p, home));
  return files.find((f) => fs.existsSync(f)) ?? files.find((f) => fs.existsSync(path.dirname(f))) ?? files.at(-1);
}

const textOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : '');
const isToml = (file) => file.endsWith('.toml');

function readConfig(file) {
  const text = textOf(file);
  let config;
  try {
    config = text.trim() ? JSON.parse(text) : {};
  } catch { /* se avisa abajo */ }
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw fail(`${file} is not plain JSON: add Atalaya to it by hand`, 409);
  return config;
}

// El texto del fichero con esa entrada, o sin la que hubiera; undefined si no hay nada que quitar.
function jsonWith(file, entry) {
  const config = readConfig(file);
  const { [NAME]: previous, ...others } = config.mcpServers ?? {};
  if (!entry && !previous) return undefined;
  config.mcpServers = entry ? { ...others, [NAME]: entry } : others;
  return `${JSON.stringify(config, null, 2)}\n`;
}

function tomlWith(file, entry) {
  const text = textOf(file);
  try {
    return entry || toml.read(text) ? toml.write(text, entry) : undefined;
  } catch {
    throw fail(`${file} has the MCP servers written in a way Atalaya does not change: add Atalaya to it by hand`, 409);
  }
}

// Desde un contenedor (container es su nombre) no se llega a los ficheros de las IA de fuera: solo se da el texto para copiar.
/** @param {{ home?: string, container?: string, store?: boolean }} [options] */
function createConnector({ home, container = '', store = fromStore() } = {}) {
  const entryFor = (url) => (container
    ? { command: 'docker', args: ['exec', '-i', container, 'node', SERVER] }
    : { ...commandOf(SCRIPT, store), env: { ATALAYA_URL: url } });
  const find = (id) => {
    const client = !container && CLIENTS.find((c) => c.id === id);
    const file = client && configFile(client, home);
    if (!file) throw fail(`AI client not found: ${id}`, 404);
    return { client, file };
  };
  const isMine = (script) => (store ? script === load(SCRIPT) : samePath(script, SERVER));
  // connected: apunta a esta carpeta y a este puerto; other: hay una entrada, pero de otra carpeta o de otro puerto, y dice cuál.
  const stateOf = (file, url) => {
    let entry;
    try {
      entry = isToml(file) ? toml.read(textOf(file)) : readConfig(file).mcpServers?.[NAME];
    } catch {
      return { state: 'unreadable' };
    }
    if (!entry) return { state: 'none' };
    const script = String(entry.args?.at?.(-1) ?? '');
    const address = entry.env?.ATALAYA_URL ?? DEFAULT_URL;
    const same = isMine(script);
    if (same && address === url) return { state: 'connected' };
    const folder = !store && script === load(SCRIPT) ? 'Microsoft Store' : path.basename(script) === path.basename(SERVER) && !same ? path.resolve(script, '..', '..') : '';
    return { state: 'other', other: { folder, url: address === url ? '' : address } };
  };

  // La que deja set al lado de los ajustes de una IA, por si algo sale mal. Lleva lo que llevaran ellos: también las claves de otros servidores.
  const copyOf = (link) => `${fs.existsSync(link) ? fs.realpathSync(link) : link}.before-atalaya`;

  return {
    list(url) {
      const clients = container ? [] : CLIENTS.flatMap((client) => {
        const file = configFile(client, home);
        if (!file) return [];
        const detected = fs.existsSync(client.detect ? expand(client.detect, home)[0] : path.dirname(file));
        return [{ id: client.id, name: client.name, file, detected, ...stateOf(file, url) }];
      });
      return { clients, chats, copies: clients.map((x) => copyOf(x.file)).filter((x) => fs.existsSync(x)), config: { mcpServers: { [NAME]: entryFor(url) } } };
    },
    // Al desinstalar: quita de cada IA la entrada que abre esta copia, sea cual sea su puerto, y la copia de sus ajustes. Esa se queda si los de
    // ahora no se pueden leer, porque es lo único que tiene la persona, o si los usa otra Atalaya. Devuelve los nombres de las que no ha
    // podido, las copias borradas (copies) y las que se quedan (kept).
    forget() {
      /** @type {Record<'failed' | 'copies' | 'kept', string[]>} */
      const done = { failed: [], copies: [], kept: [] };
      for (const client of container ? [] : CLIENTS) {
        const file = configFile(client, home);
        if (!file) continue;
        const copy = copyOf(file);
        let whole = fs.existsSync(file);
        try {
          const script = whole ? String((isToml(file) ? toml.read(textOf(file)) : readConfig(file).mcpServers?.[NAME])?.args?.at?.(-1) ?? '') : '';
          if (script && isMine(script)) this.set(client.id, false);
        } catch {
          whole = false;
          // Uno que Atalaya no sabe leer solo importa si habla de ella.
          if (textOf(file).includes(path.basename(SCRIPT))) done.failed.push(client.name);
        }
        if (!fs.existsSync(copy) || (whole && stateOf(file).state !== 'none')) continue;
        if (whole) fs.rmSync(copy, { force: true });
        done[whole ? 'copies' : 'kept'].push(copy);
      }
      return done;
    },
    // Solo toca la entrada de Atalaya; antes del primer cambio deja una copia al lado (copyOf).
    // ponytail: se lee y se escribe seguido, sin bloqueo; si la IA guarda su fichero en ese mismo instante gana el último.
    set(id, on, url) {
      const { client, file: link } = find(id);
      const file = fs.existsSync(link) ? fs.realpathSync(link) : link;
      const next = on ? { ...client.entry, ...entryFor(url) } : undefined;
      const text = isToml(file) ? tomlWith(file, next) : jsonWith(file, next);
      if (text === undefined) return;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const existed = fs.existsSync(file);
      if (existed && !fs.existsSync(copyOf(file))) fs.copyFileSync(file, copyOf(file));
      const tmp = `${file}.atalaya-${process.pid}.tmp`;
      try {
        fs.writeFileSync(tmp, text, { mode: existed ? fs.statSync(file).mode : 0o600, flush: true });
        fs.renameSync(tmp, file);
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        throw fail(`${file} could not be written (${e.code ?? e.message}): close the application and try again`, 409);
      }
    },
  };
}

module.exports = { createConnector };
