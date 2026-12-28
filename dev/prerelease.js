#!/usr/bin/env node
'use strict';
// Las pruebas de antes de publicar una versión, por carriles, y un solo informe con todos: qué está bien, qué falla y qué no se ha probado.
//
//   node dev/prerelease.js [--only webkit,linux] [--lang es|en] [--no-open]
//
// El informe queda en dist/prerelease/index.html y vale para el código tal como estaba: al cambiar algo, lo anterior deja de contar.
// Con --only se repiten unos carriles y se conservan los demás. Los de las IA (claude, copilot, antigravity y codex)
// gastan del plan de quien los lanza: solo si se piden así. Nunca usa ~/.atalaya, el escritorio ni los ajustes de las IA de este equipo.

const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { openInBrowser } = require('../app/browser.js');
const { AIS, run: runAi } = require('./prerelease/ai.js');
const { version } = require('../package.json');

/** @typedef {{ name: string, ok: boolean | null, detail?: string, shot?: string }} Check  ok es null si no se ha podido probar. */
/** @typedef {{ name: string, size?: string, shots?: string, checks: Check[] }} Group */
/** @typedef {{ mark: string, seconds: number, groups: Group[] }} Result */

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist', 'prerelease');
// Tres a la vez: con más, los navegadores van tan justos que tardan más y fallan por tiempo.
const AT_ONCE = 3;
const LANE_MS = 5 * 60000;

/** @param {string} type */
const browser = (type) => (/** @type {string} */ lang) => require('./prerelease/browsers.js').run({ out, type, lang });
// asked: solo si se pide por su nombre; mientras tanto sale en el informe como no ejecutado.
/** @type {Record<string, { title: string, asked?: boolean, ms?: number, alone?: boolean, away?: boolean, run: (lang: string) => Promise<Group[]> }>} */
const LANES = {
  // El más largo, el primero.
  a11y: { title: 'Accesibilidad de la página', run: commands({ 'todas las pantallas': ['dev/a11y.js'] }) },
  chromium: { title: 'Edge o Chrome', run: browser('chromium') },
  firefox: { title: 'Firefox', run: browser('firefox') },
  webkit: { title: 'WebKit (parecido a Safari)', run: browser('webkit') },
  linux: { title: 'Ubuntu y Fedora, carpeta portátil', run: () => require('./prerelease/linux.js').run({ out }) },
  tests: { title: 'Tests y tipos, en este equipo', run: commands({ tests: ['--test', '**/*.test.js'], tipos: ['dev/types/node_modules/typescript/bin/tsc', '-p', 'dev/types'] }) },
  web: { title: 'Accesibilidad de la web', run: commands({ 'en español': ['dev/a11y.js', '--web', '--lang', 'es', '--port', '6472'], 'en inglés': ['dev/a11y.js', '--web', '--lang', 'en', '--port', '6473'] }) },
  // Las de test/safety.test.js y test/random.test.js, largas: en cada cambio van cortas.
  safety: { title: 'Cortes, muchos a la vez y tableros compartidos al azar', run: () => { process.env.ATALAYA_LONG = '1'; return commands({ aguanta: ['--test', 'test/safety.test.js', 'test/random.test.js'] })(); } },
  // Sin nadie más: con otros a la vez, los tiempos no valen.
  bench: { title: 'Rendimiento, comparado con el que enseña la web', alone: true, run: commands({ 'nada ha empeorado mucho': ['dev/bench.js'] }) },
  // Con más tiempo, porque antes arranca un teléfono, y sin nadie más: con otros a la vez no da abasto y falla por tiempo.
  android: { title: 'Chrome en un Android', ms: 11 * 60000, alone: true, run: (lang) => require('./prerelease/android.js').run({ out, lang }) },
  // Se prueba en los Mac de GitHub: aquí solo se espera, sin quitarle sitio a los demás.
  safari: { title: 'Safari en Mac, iPhone y iPad', ms: 2 * 60 * 60000, away: true, run: () => require('./prerelease/safari-github.js').run({ out }) },
  // Encargos a una IA de verdad, por MCP.
  ...Object.fromEntries(Object.entries(AIS).map(([ai, { title }]) => [ai, { title: `${title}, con encargos por MCP`, asked: true, run: () => runAi({ out, ai }) }])),
};
// Lo que ningún carril prueba todavía. Quitar de aquí lo que pase a tener el suyo.
const MISSING = [
  'Azure DevOps de verdad, si ha cambiado su extensión: node dev/demo.js --azure, con los pasos de docs/ia/azure-test.md',
  'Un iPhone y un iPad de verdad en la mano, y lo que el simulador no deja: girarlo y guardar un fichero',
  'La carpeta portátil en macOS: la prueban macos.yml y release.yml',
  'Samsung Internet y Firefox en un Android, y un teléfono de verdad en la mano',
  'Las IA que solo tienen ventana, a mano: Claude Desktop, VS Code y Cursor. Y los chats del navegador (Microsoft Copilot, Gemini, ChatGPT), con copiar y pegar',
  'Windows recién instalado y el paquete de Microsoft Store: lo prueba release.yml',
  'La imagen de Docker: la prueba ci.yml',
  'A mano: npm run review, un lector de pantalla, los avisos de Windows y macOS al abrir la descarga, y la ventana propia',
];

// Órdenes de Node que ya terminan con error si algo falla.
/** @param {Record<string, string[]>} list */
function commands(list) {
  return async () => {
    if ('tipos' in list && !fs.existsSync(path.join(root, list.tipos[0]))) execFileSync('npm', ['ci', '--prefix', 'dev/types', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: root, stdio: 'ignore', shell: process.platform === 'win32' });
    const checks = await Promise.all(Object.entries(list).map(async ([name, args]) => {
      const { code, said } = await start(args);
      const failed = said.split('\n').filter((x) => /^\s*(✖|not ok)|error TS/.test(x));
      return { name, ok: code === 0, ...(code ? { detail: (failed.length ? failed : said.trim().split('\n')).slice(0, 12).join('\n') } : {}) };
    }));
    return [{ name: `${process.platform} ${process.arch}, Node ${process.version}`, checks }];
  };
}

/** @param {string[]} args @param {number} [ms] @returns {Promise<{ code: number | null, said: string }>} */
function start(args, ms = LANE_MS) {
  return new Promise((done) => {
    const child = spawn(process.execPath, args, { cwd: root, windowsHide: true, timeout: ms });
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { said += text; });
    child.on('error', (e) => done({ code: 1, said: e.message }));
    child.on('close', (code) => done({ code: code ?? 1, said: code === null ? `${said}\nparado: más de ${ms / 60000} minutos` : said }));
  });
}

// Lo que identifica al código probado es su contenido, también lo que aún no está en un commit: hacer el commit no lo cambia. Lo calcula
// git con un índice aparte, sin tocar el de verdad.
function markOf() {
  const index = path.join(out, `${process.pid}.index`);
  /** @param {string[]} args */
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_INDEX_FILE: index } }).trim();
  try {
    git('read-tree', 'HEAD');
    git('add', '--all');
    return git('write-tree').slice(0, 12);
  } finally { fs.rmSync(index, { force: true }); }
}

/** @param {string} id */
const fileOf = (id) => path.join(out, `${id}.json`);
/** @param {string} id @param {string} mark @returns {Result | null} */
function resultOf(id, mark) {
  try {
    const result = JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
    return result.mark === mark ? result : null;
  } catch { return null; }
}
/** @param {Result | null} result */
function stateOf(result) {
  const checks = result?.groups.flatMap((g) => g.checks) ?? [];
  if (checks.every((c) => c.ok === null)) return 'none';
  return checks.some((c) => c.ok === false) ? 'bad' : checks.some((c) => c.ok === null) ? 'part' : 'ok';
}

const WORDS = { ok: '✓ bien', bad: '✗ falla', part: '◐ bien, con algo sin probar', none: '– no ejecutado' };
const text = (/** @type {unknown} */ value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** @param {Record<string, Result | null>} results @param {string} mark @param {string[]} screens */
function report(results, mark, screens) {
  const states = Object.values(results).map(stateOf);
  const count = (/** @type {string} */ state) => states.filter((s) => s === state).length;
  const verdict = count('bad') ? `Hay fallos en ${count('bad')} de ${states.length} carriles` : count('none') ? `Sin fallos, pero faltan ${count('none')} carriles por ejecutar` : count('part') ? 'Sin fallos, pero algo no se ha podido probar' : 'Sin fallos en todos los carriles';
  const lanes = Object.entries(results).map(([id, result]) => {
    const state = stateOf(result);
    const groups = (result?.groups ?? []).map((g) => `<h3>${text(g.name)}</h3><ul>${g.checks.map((c) => `<li class="${c.ok === null ? 'part' : c.ok ? 'ok' : 'bad'}">${c.ok === null ? '– no probado:' : c.ok ? '✓' : '✗'} ${text(c.name)}${c.detail ? `<pre>${text(c.detail)}</pre>` : ''}${c.shot ? `<a href="${text(c.shot)}">captura del fallo</a>` : ''}</li>`).join('')}</ul>`).join('');
    return `<details${state === 'bad' ? ' open' : ''}><summary><b>${text(LANES[id].title)}</b> <span class="${state}">${WORDS[state]}</span>${result ? ` <small>${result.seconds} s</small>` : ` <code>node dev/prerelease.js --only ${id}</code>`}</summary>${groups}</details>`;
  }).join('\n');
  const withShots = Object.entries(results).flatMap(([id, result]) => (result?.groups ?? []).filter((g) => g.shots).map((g) => ({ ...g, title: `${LANES[id].title}, ${g.size}` })));
  const pictures = withShots.length ? `<h2>Cada pantalla en cada navegador</h2><p>Lo que ninguna medida ve: míralas por encima.</p>${screens.map((name, i) => `<details><summary>${text(name)}</summary><div class="shots">${withShots.map((g) => `<figure><a href="${g.shots}/${i}.jpg"><img loading="lazy" src="${g.shots}/${i}.jpg" alt="${text(`${name}, ${g.title}`)}"></a><figcaption>${text(g.title)}</figcaption></figure>`).join('')}</div></details>`).join('\n')}` : '';
  return `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Atalaya ${version}: pruebas previas</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:1100px;margin:32px auto;padding:0 16px}summary{cursor:pointer;padding:6px 0}ul{list-style:none;padding-left:16px}pre{white-space:pre-wrap;margin:4px 0 8px 20px}.ok{color:light-dark(#17692f,#7fd99a)}.bad{color:light-dark(#b3261e,#ffb4ab)}.part{color:light-dark(#7a4b00,#f2c069)}.shots{display:flex;flex-wrap:wrap;gap:12px;align-items:end}figure{margin:0}img{height:260px;border:1px solid #8886}</style>
<h1>Atalaya ${version}: pruebas previas</h1><p><b>${verdict}.</b> Código: ${text(mark)}. ${text(new Date().toLocaleString('es'))}.</p>
<h2>Carriles</h2>${lanes}
<h2>Lo que esto no prueba</h2><ul>${MISSING.map((x) => `<li>– ${text(x)}</li>`).join('')}</ul>
${pictures}</html>\n`;
}

async function main() {
  const args = process.argv.slice(2);
  /** @param {string} name @param {string} value */
  const option = (name, value) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : value);
  const lang = option('lang', 'es');
  fs.mkdirSync(out, { recursive: true });
  const mark = markOf();

  // El proceso de un carril.
  const own = option('lane', '');
  if (own) {
    const from = Date.now();
    const groups = await LANES[own].run(lang).catch((e) => [{ name: 'el carril', checks: [{ name: 'termina', ok: false, detail: e.message }] }]);
    fs.writeFileSync(fileOf(own), JSON.stringify({ mark, seconds: Math.round((Date.now() - from) / 1000), groups }));
    return;
  }

  const wanted = option('only', Object.keys(LANES).filter((id) => !LANES[id].asked).join()).split(',');
  const unknown = wanted.filter((id) => !Object.hasOwn(LANES, id));
  if (unknown.length) throw new Error(`No hay ningún carril ${unknown.join(', ')}. Hay: ${Object.keys(LANES).join(', ')}.`);
  /** @param {string} id */
  const runLane = async (id) => {
    fs.rmSync(fileOf(id), { force: true });
    const { said } = await start([__filename, '--lane', id, '--lang', lang], LANES[id].ms);
    const result = resultOf(id, mark);
    // Sin resultado: se ha caído, o alguien ha cambiado el código mientras tanto.
    if (!result) fs.writeFileSync(fileOf(id), JSON.stringify({ mark, seconds: 0, groups: [{ name: 'el carril', checks: [{ name: 'termina con el mismo código', ok: false, detail: said.trim().slice(-800) || 'el código ha cambiado mientras se probaba' }] }] }));
    console.log(`${WORDS[stateOf(resultOf(id, mark))]}  ${LANES[id].title}`);
  };
  const away = Promise.all(wanted.filter((id) => LANES[id].away).map(runLane));
  const queue = wanted.filter((id) => !LANES[id].alone && !LANES[id].away).values();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (const id of queue) await runLane(id); }));
  for (const id of wanted.filter((x) => LANES[x].alone)) await runLane(id);
  await away;

  const results = Object.fromEntries(Object.keys(LANES).map((id) => [id, resultOf(id, mark)]));
  const file = path.join(out, 'index.html');
  fs.writeFileSync(file, report(results, mark, Object.keys(require('./screens.js').SCREENS)));
  for (const [id, result] of Object.entries(results)) for (const g of result?.groups ?? []) for (const c of g.checks) if (c.ok === false) console.log(`\n✗ ${LANES[id].title} › ${g.name} › ${c.name}\n  ${c.detail ?? ''}`);
  console.log(`\nInforme: ${file}`);
  if (!args.includes('--no-open')) openInBrowser(file);
  if (Object.values(results).some((r) => stateOf(r) === 'bad')) process.exitCode = 1;
}

module.exports = { stateOf, report, LANES };

if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 2; });
