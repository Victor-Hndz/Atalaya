'use strict';
// Los datos de ejemplo de la demo (demo.js) y del recorrido (review.js), y un equipo de mentira para que nada de lo que se pulse en
// ellos cambie el de verdad.

const fs = require('node:fs');
const path = require('node:path');
const { saveBoard } = require('../core/server.js');

/** @param {string} lang */
const readExamples = (lang) => JSON.parse(fs.readFileSync(path.join(__dirname, 'examples', lang === 'es' ? 'demo.json' : 'demo.en.json'), 'utf8'));

// Usuario de ejemplo: no se enseña el del sistema.
/** @param {string} lang */
const demoUser = (lang) => ({ id: 'demo', name: lang === 'es' ? 'Demo Usuaria' : 'Demo User', color: '#2f6fde' });

/** @param {string} dataDir @param {{ user: object, packages?: string[], boards?: any[], prefs: object }} data */
function fillData(dataDir, { user, packages = [], boards = [], prefs }) {
  fs.mkdirSync(dataDir, { recursive: true });
  for (const board of boards) saveBoard(dataDir, board);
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

module.exports = { readExamples, demoUser, fillData, fakeHome };
