#!/usr/bin/env node
'use strict';
// Mide cuánto tarda y cuánto ocupa Atalaya: el servidor de verdad en su proceso, con tableros inventados en una carpeta temporal, y la
// página en un Edge o Chrome sin ventana. Tarda alrededor de un minuto; con el equipo haciendo otra cosa, las cifras no valen.
//
//   node dev/bench.js [--save]
//
// Compara con web/benchmarks.json, lo que enseña la web, si se midió en un equipo igual y con el mismo Node: termina con error si algo
// ha empeorado mucho. --save lo sustituye por lo medido ahora.
//
// Cada tiempo es la mediana de varias veces. open: desde que se pide la página hasta que están pintadas las tarjetas. live: desde que otro
// (una IA, otra pestaña) manda un cambio hasta que se ve en una página abierta. save: desde que se manda un cambio hasta que el
// servidor contesta, ya en el disco. start: desde que se lanza el servidor hasta que da la página. ai: caracteres que recibe una IA; connect,
// solo por conectarse. archived: lo mismo que sizes, sin y con miles de tarjetas archivadas.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { HEADER, readKey, linkTo } = require('../app/key.js');
const journal = require('../extensions/share/journal.js');
const { version } = require('../package.json');
const { readExamples, demoUser, fakeHome, fillData } = require('./sample.js');
const { withBrowser } = require('./store/pictures.js');

const ROOT = path.join(__dirname, '..');
const SAVED = path.join(ROOT, 'web', 'benchmarks.json');
const SIZES = [100, 500, 1000, 3000];
const CHANGES = 10000;
// Las tarjetas a la vista y las archivadas detrás.
const ARCHIVED = [[200, 0], [200, 3000]];

/** @typedef {{ cards: number, open: number, live: number, save: number }} Size */
/** @typedef {{ version: string, date: string, node: string, cpu: string, system: string, start: number, memory: number, sizes: Size[], archived: (Size & { archived: number })[], ai: { connect: number, board: number, search: number, full: number }, undo: number, replay: number }} Bench */

const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));
const median = (/** @type {number[]} */ list) => [...list].sort((a, b) => a - b)[list.length >> 1];
/** @param {number} times @param {(i: number) => Promise<number>} measure */
async function repeat(times, measure) {
  const list = [];
  for (let i = 0; i < times; i++) list.push(await measure(i));
  return median(list);
}

// Las tarjetas de la demo, repetidas y repartidas por las columnas. Todas en una épica: las sueltas terminadas se archivan solas.
/** @param {number} count @param {number} archived */
function boardOf(count, archived) {
  const board = structuredClone(readExamples('es')[0]);
  const base = board.cards.filter((/** @type {any} */ c) => !c.parent);
  board.cards = Array.from({ length: count + archived }, (_, i) => ({ ...structuredClone(base[i % base.length]), id: `T-${i + 1}`, dependsOn: [], epic: base[i % base.length].epic || board.epics[0].id, column: board.columns[i % board.columns.length].id, order: i + 1, archived: i >= count }));
  board.next.T = count + archived + 1;
  return board;
}

/** @param {string} root @param {number} count */
function prepare(root, count, archived = 0) {
  const dataDir = path.join(root, `datos-${count}-${archived}`);
  const board = boardOf(count, archived);
  // Sin los movimientos de ayer de la demo: el historial es solo lo que se mide.
  fillData(dataDir, { user: demoUser('es'), boards: [board], history: () => [], prefs: { lang: 'es', theme: 'light', board: board.id } });
  return { dataDir, board: board.id };
}

// El servidor de verdad, con otra carpeta de usuario para que no vea la de quien mide.
/** @param {string} root @param {{ dataDir: string, board: string }} data */
async function serve(root, { dataDir, board }) {
  const { home } = fakeHome(root);
  const child = spawn(process.execPath, [path.join(ROOT, 'core', 'server.js'), '--port', '0', '--data', dataDir], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, env: { ...process.env, HOME: home, USERPROFILE: home } });
  const url = await new Promise((ok, no) => {
    let said = '';
    child.stdout.on('data', (text) => { const found = /http:\S+\//.exec(said += text); if (found) ok(found[0]); });
    child.on('exit', () => no(new Error('el servidor no arranca')));
  });
  const headers = { 'content-type': 'application/json', [HEADER]: readKey(dataDir) };
  /** @param {string} method @param {string} route @param {object} [body] */
  const call = async (method, route, body) => {
    const res = await fetch(`${url}api/boards/${board}${route}`, { method, headers, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${await res.text()}`);
    return res.json();
  };
  const close = () => new Promise((ok) => { child.removeAllListeners('exit').on('exit', ok); child.kill(); });
  return { url, call, close, pid: child.pid ?? 0 };
}

/** @param {number} pid */
const memoryOf = (pid) => (process.platform === 'win32'
  ? Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).WorkingSet64`], { encoding: 'utf8' })) / 1e6
  : Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })) * 1024 / 1e6);

const timed = async (/** @type {() => Promise<unknown>} */ work) => { const from = performance.now(); await work(); return performance.now() - from; };

/** @param {string} root @param {any} page @param {number} cards @returns {Promise<Size>} */
async function measureSize(root, page, cards, archived = 0) {
  const server = await serve(root, prepare(root, cards, archived));
  try {
    let { version: at } = (await server.call('GET', '')).board.cards[0];
    const rename = async (/** @type {string} */ title) => { at = (await server.call('PATCH', '/cards/T-1', { title, version: at })).card.version; };
    const save = await repeat(100, (i) => timed(() => rename(`Cambio ${i}`)));
    await page.go(await linkTo(server.url));
    const open = await repeat(9, async () => {
      await page.send('Page.navigate', { url: server.url });
      await wait(50);
      return page.run('globalThis.painted');
    });
    // Lo que tarda la animación de entrada.
    await wait(1300);
    const live = await repeat(9, async (i) => {
      const title = `Visto ${i}`;
      const seen = page.run(`new Promise((ok) => new MutationObserver((_, me) => {
        if (!document.querySelector('.card[data-id="T-1"] .title')?.textContent.includes('${title}')) return;
        me.disconnect();
        requestAnimationFrame(() => setTimeout(() => ok(Date.now())));
      }).observe(document.getElementById('columns'), { childList: true, subtree: true }))`);
      await wait(100);
      const from = Date.now();
      await rename(title);
      return (await seen) - from;
    });
    if (page.errors.length) throw new Error(page.errors[0]);
    return { cards, open, live, save };
  } finally { await server.close(); }
}

// Lo que recibe una IA al mirar un tablero de 100 tarjetas, por el servidor MCP de verdad.
/** @param {string} url @param {string} dataDir @param {string} board */
async function measureAi(url, dataDir, board) {
  const child = spawn(process.execPath, [path.join(ROOT, 'mcp', 'atalaya-mcp.js')], { env: { ...process.env, ATALAYA_URL: url }, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const lines = require('node:readline').createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  /** @param {string} method @param {object} params */
  const rpc = async (method, params) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })}\n`);
    for (;;) {
      const { value = '{}', done } = await lines.next();
      const { id, result } = JSON.parse(value);
      if (done || (id === 1 && (!result || result.isError))) throw new Error(`${method}: ${value}`);
      if (id === 1) return result;
    }
  };
  /** @param {string} name @param {object} more */
  const ask = async (name, more = {}) => (await rpc('tools/call', { name, arguments: { board, ...more } })).content.map((/** @type {any} */ c) => c.text).join('').length;
  try {
    const connect = (await rpc('initialize', {})).instructions.length + JSON.stringify((await rpc('tools/list', {})).tools).length;
    return { connect, board: await ask('get_board'), search: await ask('search_cards'), full: await ask('get_board', { full: true }) };
  } finally { child.kill(); }
}

// Deshacer lee todo el historial: aquí, el de alguien que ha hecho 10.000 cambios.
/** @param {string} root */
async function measureUndo(root) {
  const data = prepare(root, 101);
  const server = await serve(root, data);
  try {
    const { board } = await server.call('GET', '');
    await server.call('PATCH', '/cards/T-1', { title: 'Otro', version: board.cards[0].version });
    const file = path.join(data.dataDir, 'boards', `${data.board}.history.jsonl`);
    const last = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, Array.from({ length: CHANGES }, (_, i) => `${JSON.stringify({ ...JSON.parse(last), id: `h${i}` })}\n`).join('') + last);
    return await repeat(10, (i) => timed(() => server.call('POST', i % 2 ? '/redo' : '/undo', {})));
  } finally { await server.close(); }
}

// Juntar los diarios de dos personas con 10.000 cambios en 200 tarjetas.
function measureReplay() {
  const card = { title: 'Uno', description: '', column: 'todo', order: 1, tags: [], owners: ['ana'], validations: [], dependsOn: [] };
  /** @type {any[]} */
  const entries = [];
  for (let i = 0; i < CHANGES; i++) {
    const [by, id, hlc] = [i % 2 ? 'ana' : 'luis', `T-${i % 200 + 1}`, journal.formatHlc(1.8e12 + i * 1000, 0, i % 2 ? 'ana-pc' : 'luis-pc')];
    const ops = i < 200 ? journal.diff('card', id, null, { ...card, id }).map((/** @type {any} */ op) => ({ ...op, born: hlc })) : [{ op: 'set', kind: 'card', id, field: 'title', value: `t${i}`, born: entries[i % 200].hlc }];
    entries.push({ v: 1, hlc, by, person: { name: by, color: '#123456' }, next: { T: 201, E: 1 }, ops });
  }
  return repeat(9, () => timed(async () => journal.materialize(journal.replay(entries))));
}

/** @returns {Promise<Bench>} */
async function measure() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-bench-'));
  try {
    const data = prepare(root, 100);
    const start = await repeat(9, async () => {
      /** @type {Awaited<ReturnType<typeof serve>> | undefined} */
      let server;
      const took = await timed(async () => { server = await serve(root, data); await (await fetch(server.url)).text(); });
      await server?.close();
      return took;
    });
    const server = await serve(root, data);
    await (await fetch(server.url)).text();
    await wait(3000);
    const memory = memoryOf(server.pid);
    const ai = await measureAi(server.url, data.dataDir, data.board).finally(server.close);
    /** @type {Size[]} */
    const sizes = [];
    /** @type {Bench['archived']} */
    const archived = [];
    await withBrowser(async (tab) => {
      const page = await tab();
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `globalThis.painted = new Promise((ok) => new MutationObserver((_, me) => {
        if (!document.querySelector('#columns .card')) return;
        me.disconnect();
        requestAnimationFrame(() => setTimeout(() => ok(performance.now())));
      }).observe(document, { childList: true, subtree: true }))` });
      for (const cards of SIZES) sizes.push(await measureSize(root, page, cards));
      for (const [cards, hidden] of ARCHIVED) archived.push({ ...await measureSize(root, page, cards, hidden), archived: hidden });
    });
    const [undo, replay] = [await measureUndo(root), await measureReplay()];
    return { version, date: new Date().toISOString().slice(0, 10), node: process.versions.node, cpu: os.cpus()[0].model.trim(), system: process.platform === 'win32' ? os.version() : `${os.type()} ${os.release()}`, start, memory, sizes, archived, ai, undo, replay };
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
}

// Cada cifra con su nombre, para enseñarlas y compararlas.
/** @param {Bench} bench @returns {Record<string, number>} */
const flat = ({ start, memory, sizes, archived = [], ai, undo, replay }) => ({
  'arrancar (ms)': start, 'memoria (MB)': memory, 'deshacer con 10.000 cambios (ms)': undo, 'juntar 10.000 cambios compartidos (ms)': replay,
  ...Object.fromEntries(sizes.flatMap(({ cards, open, live, save }) => [[`abrir, ${cards} tarjetas (ms)`, open], [`ver un cambio, ${cards} tarjetas (ms)`, live], [`guardar, ${cards} tarjetas (ms)`, save]])),
  ...Object.fromEntries(archived.map((x) => [`ver un cambio, ${x.cards} y ${x.archived} archivadas (ms)`, x.live])),
  'IA: al conectarse (caracteres)': ai.connect, 'IA: el tablero (caracteres)': ai.board, 'IA: sus tarjetas (caracteres)': ai.search, 'IA: todo (caracteres)': ai.full,
});

// Lo que ha empeorado mucho: más de la mitad, y más de 20, que en lo que tarda poco es ruido. null si no se puede comparar.
/** @param {Bench | null} before @param {Bench} now @returns {string[] | null} */
function worse(before, now) {
  const major = (/** @type {Bench} */ b) => b.node.split('.')[0];
  if (!before || before.cpu !== now.cpu || before.system.split(' ')[0] !== now.system.split(' ')[0] || major(before) !== major(now)) return null;
  const [old, fresh] = [flat(before), flat(now)];
  return Object.keys(fresh).filter((name) => fresh[name] > old[name] * 1.5 && fresh[name] - old[name] > 20).map((name) => `${name}: de ${old[name].toFixed(0)} a ${fresh[name].toFixed(0)}`);
}

async function main() {
  const now = await measure();
  for (const [name, value] of Object.entries(flat(now))) console.log(`${name.padEnd(42)} ${value.toFixed(value < 10 ? 1 : 0).padStart(7)}`);
  const bad = worse(fs.existsSync(SAVED) ? JSON.parse(fs.readFileSync(SAVED, 'utf8')) : null, now);
  console.log(bad === null ? '\nSin comparar: lo guardado es de otro equipo o de otro Node.' : bad.length ? `\nHa empeorado mucho:\n${bad.join('\n')}` : '\nNada ha empeorado mucho.');
  if (process.argv.includes('--save')) {
    const round = (/** @type {string} */ _, /** @type {unknown} */ value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : value);
    fs.writeFileSync(SAVED, `${JSON.stringify(now, round, 2)}\n`);
    console.log(`Guardado en ${SAVED}`);
  } else if (bad?.length) process.exitCode = 1;
}

module.exports = { worse };

if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 2; });
