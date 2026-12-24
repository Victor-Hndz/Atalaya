'use strict';
// Diagnóstico: qué está bien, qué no y qué hacer, y un informe para pegar en una incidencia. Solo mira: no cambia nada ni sale a
// internet. El informe es público, así que nunca lleva títulos, rutas del equipo, nombres de personas ni nada de una extensión privada.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LOW_SPACE = 500e6;

function sizeOf(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) try { total += fs.statSync(path.join(entry.parentPath, entry.name)).size; } catch { /* un temporal que ya no está */ }
  }
  return total;
}

// Se prueba a escribir de verdad: los permisos de Windows no siempre se ven de otra forma.
function canWrite(dir) {
  const file = path.join(dir, `.diagnosis-${process.pid}.tmp`);
  try {
    fs.writeFileSync(file, 'x');
    fs.rmSync(file);
    return true;
  } catch { return false; }
}

const dataOf = (dir) => {
  /** @type {number | null} */
  let free = null;
  try { const s = fs.statfsSync(dir); free = s.bavail * s.bsize; } catch { /* no todos los discos lo dicen */ }
  return { writable: canWrite(dir), size: sizeOf(dir), free };
};

// Lo que recibe es lo que ya enseña la página: GET /api/extensions, /api/packages y /api/app/setup, más boards y data (dataOf).
// Cada comprobación: level (ok, warn o bad), id del texto de la página (guide.js) y sus datos.
// unreadable: los tableros que no se han podido leer (title, file y copy, su última copia); lost: las líneas ilegibles de cada historial.
/** @param {Record<string, any>} found */
function diagnose({ version, updates, boards, data, setup, extensions, broken, packages, lang, unreadable = [], lost = [] }) {
  const checks = [];
  const add = (level, id, ...args) => checks.push({ level, id, args });
  const cards = boards.reduce((n, b) => n + b.cards.length, 0);
  const mb = (n) => (n / 1e6).toFixed(n < 1e8 ? 1 : 0);

  if (!data.writable) add('bad', 'dDataLocked');
  else if (data.free !== null && data.free < LOW_SPACE) add('warn', 'dDataSpace', mb(data.free));
  else if (!unreadable.length) add('ok', 'dData', boards.length, cards);
  for (const x of unreadable) add('bad', x.copy ? 'dBoard' : 'dBoardAlone', x.title, x.file, x.copy);
  for (const x of lost) add('warn', 'dHistory', x.title, x.lines);

  const { update } = setup;
  if (update.kind === 'store') add('ok', 'dVersionStore', version);
  else if (update.latest) add('warn', 'dVersionOld', version, update.latest.version);
  else add('ok', update.checked ? 'dVersion' : 'dVersionUnknown', version);
  if (update.error) add('warn', 'dUpdateError', update.error);

  for (const x of broken) add('bad', 'dExtBroken', x.name, x.problem);
  for (const x of extensions.filter((e) => e.active && e.deprecated)) add('warn', 'dExtOld', x.name);
  const known = new Set([...extensions, ...broken].map((x) => x.name));
  for (const name of new Set(boards.flatMap((b) => Object.keys(b.extensions)))) if (!known.has(name)) add('warn', 'dExtMissing', name);
  if (!checks.some((c) => c.id.startsWith('dExt'))) add('ok', 'dExt', extensions.length);

  const programs = extensions.filter((x) => x.active).flatMap((x) => x.programs.map((p) => ({ ...p, by: x.name, private: x.private })));
  for (const p of programs.filter((x) => !x.found)) add('warn', 'dProgram', p.name, p.by);
  if (programs.length && programs.every((p) => p.found)) add('ok', 'dPrograms', [...new Set(programs.map((p) => p.name))].join(', '));

  const inState = (state) => setup.ai.clients.filter((c) => c.state === state).map((c) => c.name);
  for (const name of inState('other')) add('warn', 'dAiOther', name);
  for (const name of inState('unreadable')) add('warn', 'dAiUnreadable', name);
  if (inState('connected').length) add('ok', 'dAi', inState('connected').join(', '));
  else if (!checks.some((c) => c.id.startsWith('dAi'))) add('ok', 'dAiNone');

  if (setup.shortcuts && Object.values(setup.shortcuts).includes('other')) add('warn', 'dShortcut');

  const shown = (list, text) => {
    const hidden = list.filter((x) => x.private).length;
    return [...list.filter((x) => !x.private).map(text), ...(hidden ? [`${hidden} private`] : [])].join(', ') || 'none';
  };
  const report = [
    `Atalaya ${version} (${update.kind})`,
    `System: ${process.platform} ${os.release()} ${process.arch}, Node ${process.version}, language ${lang}`,
    `Data: ${boards.length} boards, ${cards} cards, ${mb(data.size)} MB, ${data.writable ? 'writable' : 'NOT writable'}${data.free === null ? '' : `, ${mb(data.free)} MB free`}`,
    ...(unreadable.length || lost.length ? [`Not readable: ${unreadable.length} boards, ${lost.reduce((n, x) => n + x.lines, 0)} lines of history`] : []),
    `Updates: ${updates}, latest ${update.latest?.version ?? (update.checked ? version : 'not checked')}`,
    `Extensions on: ${shown(extensions.filter((x) => x.active), (x) => `${x.name} ${x.version}`)}`,
    `Extensions installed: ${shown(extensions.filter((x) => x.origin), (x) => `${x.name} ${x.version}`)}`,
    `Packages: ${shown(packages, (x) => `${x.name} ${x.version}`)}`,
    `Not working: ${shown(broken, (x) => `${x.name} ${x.version}`)}`,
    `Programs: ${[...new Set(programs.filter((p) => !p.private).map((p) => `${p.name} ${p.found ? 'found' : 'MISSING'}`))].join(', ') || 'none'}`,
    `AI: ${setup.ai.clients.filter((c) => c.detected || c.state !== 'none').map((c) => `${c.name} ${c.state}`).join(', ') || 'none'}`,
  ].join('\n');
  return { checks, report };
}

module.exports = { diagnose, dataOf };
