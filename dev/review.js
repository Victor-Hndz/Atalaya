#!/usr/bin/env node
'use strict';
// Recorrido a mano por todas las pantallas de Atalaya (screens.js), una detrás de otra y con la app de verdad: cada paso empieza con
// los datos de ejemplo recién puestos, así que se puede tocar todo. Se marca qué está bien y qué hay que cambiar, con una nota.
//
//   node dev/review.js [--port 6438] [--lang es|en] [--no-open]
//
// Lo marcado se guarda en dev/review-notes.json, que git no sigue. No toca ~/.atalaya, el escritorio, los ajustes de las IA, Docker ni
// las carpetas de OneDrive de este equipo: los datos van a $TEMP/atalaya-review-<puerto>, que se borra al cerrar con Ctrl+C.

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');
const { openInBrowser } = require('../app/browser.js');
const { readExamples, demoUser, fillData, fakeHome } = require('./sample.js');
const { GROUPS, SCREENS, BRIEFS } = require('./screens.js');

const PAGE = path.join(__dirname, 'review.html');
const STATES = ['', 'ok', 'change'];
const BODY_BYTES = 100000;
// Las pantallas que enseñan una respuesta inventada: sus botones no hacen lo que harían de verdad.
const INVENTED = /\bapi = async|\bviews\.\w+ = |\bpackages = |\bbrokenExtensions = |\bguideSetup\b|\bboard\.(columns|ext) = /;

/** @param {string} message @param {number} status */
const fail = (message, status) => Object.assign(new Error(message), { status });

/** @param {http.IncomingMessage} req */
async function readJson(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw fail('content-type must be application/json', 415);
  let text = '';
  for await (const chunk of req.setEncoding('utf8')) {
    text += chunk;
    if (text.length > BODY_BYTES) throw fail('too large', 413);
  }
  try { return JSON.parse(text); } catch { throw fail('invalid JSON', 400); }
}

/** @param {{ root: string, notesFile: string, lang?: string }} options */
function createReview({ root, notesFile, lang: firstLang = 'es' }) {
  const computer = fakeHome(root);
  const cloud = path.join(root, 'OneDrive');
  fs.mkdirSync(cloud);
  const services = {
    docker: { run: async () => { throw fail('docker is not running', 409); } },
    places: async () => [{ name: 'OneDrive', path: cloud, ready: true }],
  };
  // Si el fichero está mal escrito se para aquí, antes de escribir encima.
  /** @type {Record<string, { state: string, note: string, view: string }>} */
  const notes = fs.existsSync(notesFile) ? JSON.parse(fs.readFileSync(notesFile, 'utf8')) : {};
  /** @type {http.Server | null} */
  let app = null;
  let count = 0;

  // Otra Atalaya con los datos de ejemplo, en una carpeta nueva: Windows puede tardar en soltar la anterior.
  /** @param {{ lang?: string, theme?: string }} choice */
  function restart({ lang, theme }) {
    app?.close();
    try { if (count) fs.rmSync(path.join(root, String(count)), { recursive: true, force: true }); } catch { /* Se borra al cerrar. */ }
    const dataDir = path.join(root, String(++count));
    const code = lang === 'en' ? 'en' : 'es';
    fillData(dataDir, { user: demoUser(code), boards: readExamples(code), prefs: { lang: code, theme: theme === 'dark' ? 'dark' : 'light', board: 'demo-web' } });
    app = createServer(dataDir, { ...computer, services });
    // No escucha: las peticiones le llegan de este servidor, así la página y el recorrido son del mismo origen.
    app.address = () => server.address();
  }

  /** @param {any} body */
  function saveNote({ screen, state, note, view }) {
    if (!Object.hasOwn(SCREENS, screen)) throw fail(`unknown screen: ${screen}`, 400);
    if (!STATES.includes(state) || typeof note !== 'string') throw fail('state or note is not valid', 400);
    if (state || note.trim()) notes[screen] = { state, note, view: String(view ?? '') };
    else delete notes[screen];
    fs.writeFileSync(notesFile, `${JSON.stringify(notes, null, 2)}\n`);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!/^\/review(\/|$)/.test(url.pathname)) {
      // Los pasos de cada pantalla se ejecutan dentro de la página con eval, que ella no permite: aquí sí.
      const writeHead = res.writeHead.bind(res);
      const policy = 'content-security-policy';
      if (url.pathname === '/') res.writeHead = (/** @type {number} */ status, /** @type {any} */ headers) => writeHead(status, { ...headers, ...(headers[policy] && { [policy]: headers[policy].replace("script-src 'self'", "script-src 'self' 'unsafe-eval'") }) });
      return app?.emit('request', req, res);
    }
    const reply = (/** @type {number} */ status, /** @type {unknown} */ body) => res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body));
    try {
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) throw fail('host not allowed', 403);
      const route = `${req.method} ${url.pathname}`;
      if (route === 'GET /review') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(fs.readFileSync(PAGE));
      if (route === 'GET /review/screens') {
        const screens = Object.entries(GROUPS).flatMap(([group, list]) => Object.entries(list).map(([name, steps]) => ({ group, name, steps, brief: BRIEFS[name], invented: INVENTED.test(steps) })));
        return reply(200, { lang: firstLang, screens, notes });
      }
      if (route === 'POST /review/restart') { restart(await readJson(req)); return reply(200, {}); }
      if (route === 'PUT /review/notes') { saveNote(await readJson(req)); return reply(200, {}); }
      throw fail('route not found', 404);
    } catch (e) {
      if (!e.status) console.error(e);
      return reply(e.status ?? 500, { error: e.message });
    }
  });
  restart({ lang: firstLang });

  const close = server.close.bind(server);
  server.close = (done) => {
    app?.close();
    server.closeAllConnections();
    return close(done);
  };
  return server;
}

function main() {
  const args = process.argv.slice(2);
  /** @param {string} name @param {string} value */
  const option = (name, value) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : value);
  const port = Number(option('port', '6438'));
  const root = path.join(os.tmpdir(), `atalaya-review-${port}`);
  const url = `http://127.0.0.1:${port}/review`;
  fs.rmSync(root, { recursive: true, force: true });
  const notesFile = path.join(__dirname, 'review-notes.json');
  const server = createReview({ root, notesFile, lang: option('lang', 'es') });
  server.on('error', (/** @type {NodeJS.ErrnoException} */ e) => {
    console.error(e.code === 'EADDRINUSE' ? `El puerto ${port} está ocupado: ¿el recorrido ya está abierto en ${url}?` : e.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Recorrido: ${url}\nTus notas: ${notesFile}\nCiérralo con Ctrl+C.`);
    if (!args.includes('--no-open')) openInBrowser(url);
  });
  const stop = () => {
    server.close();
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Se vacía la próxima vez. */ }
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGHUP', stop);
}

if (require.main === module) main();

module.exports = { createReview };
