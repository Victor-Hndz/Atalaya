'use strict';
// Los datos de ejemplo de la demo (demo.js) y del recorrido (review.js) y las pruebas previas (prerelease/), y un equipo de mentira para que nada de lo que se pulse en
// ellos cambie el de verdad.

const fs = require('node:fs');
const path = require('node:path');
const { createServer, saveBoard } = require('../core/server.js');
const { withDates, yesterdayOf } = require('./examples/yesterday.js');

/** @param {string} lang */
const readExamples = (lang) => JSON.parse(fs.readFileSync(path.join(__dirname, 'examples', lang === 'es' ? 'demo.json' : 'demo.en.json'), 'utf8'));

// Usuario de ejemplo: no se enseña el del sistema.
/** @param {string} lang */
const demoUser = (lang) => ({ id: 'demo', name: lang === 'es' ? 'Demo Usuaria' : 'Demo User', color: '#2f6fde' });

/** @param {string} dataDir @param {{ user: object, packages?: string[], boards?: any[], history?: (board: any) => any[], prefs: object }} data */
function fillData(dataDir, { user, packages = [], boards = [], history = yesterdayOf, prefs }) {
  fs.mkdirSync(dataDir, { recursive: true });
  for (const board of boards.map((x) => withDates(x))) {
    saveBoard(dataDir, board);
    const entries = history(board);
    if (entries.length) fs.writeFileSync(path.join(dataDir, 'boards', `${board.id}.history.jsonl`), entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
  }
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ user, packages }));
  // Sin la bienvenida, para ir directo al tablero; sigue en «Guía y ayuda».
  fs.writeFileSync(path.join(dataDir, 'prefs.json'), JSON.stringify({ welcomed: true, ...prefs }));
}

// Las carpetas del usuario que se le pasan a createServer: el escritorio, el inicio y los ajustes de las IA.
/** @param {string} root */
function fakeHome(root) {
  const home = path.join(root, 'home');
  const folders = { desktop: path.join(home, 'Desktop'), startup: path.join(home, 'Startup') };
  for (const dir of Object.values(folders)) fs.mkdirSync(dir, { recursive: true });
  return { home, folders };
}

// Una Atalaya con los datos de ejemplo, en un equipo de mentira.
/** @param {string} root @param {string} lang */
async function startSample(root, lang) {
  const dataDir = path.join(root, 'datos');
  fillData(dataDir, { user: demoUser(lang), boards: readExamples(lang), prefs: { lang, theme: 'light', board: 'demo-web' } });
  const server = createServer(dataDir, { ...fakeHome(root), services: { docker: { run: async () => { throw Object.assign(new Error('docker is not running'), { status: 409 }); } }, places: async () => [] } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`;
  const call = async (/** @type {string} */ method, /** @type {string} */ route, /** @type {any} */ body = undefined) => {
    const res = await fetch(`${url}api/${route}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${await res.text()}`);
    return res.json();
  };
  const cards = async () => (await call('GET', 'boards/demo-web')).board.cards;
  return { url, server, call, cards, card: async (id) => (await cards()).find((c) => c.id === id), close: () => { server.close(); server.closeAllConnections(); } };
}

module.exports = { readExamples, demoUser, fillData, fakeHome, startSample };
