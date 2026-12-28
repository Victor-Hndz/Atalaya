'use strict';
// El az de verdad para la demo (dev/demo.js --azure): enseña cada orden, no deja pasar ninguna que no sea de leer y, antes de empezar, mira
// que az esté, que en este sistema reciba los argumentos tal como se escriben y que haya sesión. Cómo hacer la prueba entera: docs/ia/azure-test.md

const { exec, execFile } = require('node:child_process');
const { api } = require('../extensions/azure-prs/server.js');

const READS = /^(version|account show|repos pr (show|list|policy list)|boards query|rest)( |$)/;
// az rest es GET si no se dice otra cosa.
const isRead = (args) => READS.test(args.join(' ')) && !args.some((a) => /^(--method|-m|--body|-b)(=|$)/.test(a));

/** @param {(text: string) => void} [say] */
const realAz = (say = console.log) => async (args) => {
  if (!isRead(args)) throw new Error(`no es de solo lectura: az ${args.slice(0, 3).join(' ')}`);
  // Sin títulos ni direcciones: la salida se puede pegar en una incidencia.
  const name = args.slice(0, args.findIndex((a) => a.startsWith('-'))).join(' ');
  const started = Date.now();
  try {
    const found = await api.runAz(args);
    say(`  az ${name}: bien, ${Date.now() - started} ms`);
    return found;
  } catch (e) {
    say(`  az ${name}: MAL, ${e.message}`);
    throw e;
  }
};

// Lo que un tablero ajeno usaría para colar opciones: con --debug, az escribe los argumentos que ha recibido, y no llega a llamar a nadie.
const TRICKY = ['version', '--debug', '--query', 'x\\', '--query', 'a --organization https://evil.example', '--query', '%2F%20 ^&|<> (z)'];
const received = () => new Promise((done) => {
  const end = (e, out, err) => done(String(err).split('\n').find((line) => line.includes('Command arguments:')) ?? '');
  if (process.platform === 'win32') exec(api.lineOf(TRICKY), { env: { ...process.env, ...api.PERCENT }, windowsHide: true }, end);
  else execFile('az', TRICKY, end);
});
const asPython = (args) => `[${args.map((a) => `'${a.replaceAll('\\', '\\\\')}'`).join(', ')}]`;

/** @param {ReturnType<typeof realAz>} az @returns {Promise<string[]>} lo que falta; vacío si está todo */
async function checkAz(az) {
  const version = await az(['version', '-o', 'json']).catch(() => null);
  if (!version) return ['az no está instalado o no arranca: https://learn.microsoft.com/cli/azure/install-azure-cli'];
  const missing = [];
  console.log(`az ${version['azure-cli']}, azure-devops ${version.extensions?.['azure-devops'] ?? 'sin instalar'}`);
  if (!version.extensions?.['azure-devops']) missing.push('falta la extensión: az extension add --name azure-devops');
  const line = await received();
  if (!line.includes(asPython(TRICKY))) missing.push(`az no recibe los argumentos como se escriben (es un fallo de Atalaya): ${line.trim() || 'no los ha dicho'}`);
  else console.log('Los argumentos llegan tal como se escriben.');
  await az(['account', 'show', '--query', 'user.name', '-o', 'json']).catch(() => missing.push('no hay sesión: az login --allow-no-subscriptions'));
  return missing;
}

module.exports = { realAz, checkAz, isRead };
