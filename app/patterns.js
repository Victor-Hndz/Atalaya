'use strict';
// Expresiones regulares que escribe otra persona, por ejemplo en los ajustes de un tablero importado. Una hecha a propósito puede tardar años
// con un texto corto, y mientras tanto el servidor no atiende a nadie: aquí se corta. La que se corta no se vuelve a probar hasta reiniciar.

const vm = require('node:vm');

const LIMIT_MS = 1000;
const slow = new Set();

// De cada texto, sus grupos con nombre ({} si no tiene) o null si no encaja. El patrón y los textos entran como datos: el código es siempre el mismo.
/** @param {string} pattern @param {string[]} texts @param {string} [flags] @returns {(Record<string, string> | null)[]} */
function matchAll(pattern, texts, flags = '') {
  const id = `${flags} ${pattern}`;
  const tooSlow = () => new Error(`the pattern takes too long: ${String(pattern).slice(0, 80)}`);
  if (slow.has(id)) throw tooSlow();
  try {
    return JSON.parse(vm.runInNewContext('const re = new RegExp(pattern, flags); JSON.stringify(texts.map((text) => { const m = re.exec(text); return m && { ...m.groups }; }))', { pattern, flags, texts }, { timeout: LIMIT_MS }));
  } catch (e) {
    if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new Error(e.message);
    slow.add(id);
    throw tooSlow();
  }
}

module.exports = { matchAll };
