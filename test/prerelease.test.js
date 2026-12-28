'use strict';
// El informe de las pruebas previas: lo que no se ha probado nunca puede pasar por bueno.

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stateOf, report, LANES } = require('../dev/prerelease.js');
const { verdict, changesOf, only, strayed } = require('../dev/prerelease/ai.js');
const safari = require('../dev/prerelease/safari-github.js');
const { twiceIfLost, openSafari } = require('../dev/prerelease/safari.js');

const result = (...oks) => ({ mark: 'abc', seconds: 1, groups: [{ name: 'g', checks: oks.map((ok) => ({ name: 'algo', ok, detail: ok ? '' : '<b>roto</b>' })) }] });
const all = (value) => Object.fromEntries(Object.keys(LANES).map((id) => [id, value]));

test('a lane is good only when everything in it was tried and passed', () => {
  assert.deepEqual([null, result(), result(null), result(true), result(true, null), result(null, false, true)].map(stateOf), ['none', 'none', 'none', 'ok', 'part', 'bad']);
});

test('the report says what failed and what is missing before anything good', () => {
  assert.match(report(all(result(true)), 'abc', []), /Sin fallos en todos los carriles/);
  assert.match(report({ ...all(result(true)), webkit: result(true, null) }, 'abc', []), /algo no se ha podido probar/);
  assert.match(report({ ...all(result(true)), webkit: null }, 'abc', []), /faltan 1 carriles.*--only webkit/s);
  const bad = report({ ...all(null), linux: result(false) }, 'abc', []);
  assert.match(bad, /Hay fallos en 1 de/);
  assert.ok(bad.includes('&lt;b&gt;roto') && !bad.includes('<b>roto'), 'what a check says is text');
});

test('an AI passes a task with two good tries, and what could not be tried decides nothing', () => {
  assert.deepEqual([[true, true], [true, false, true], [false, true, false], [true, false], [true, null, null], [null, null]].map(verdict), [true, true, false, null, null, null]);
});

test('what an AI changed without being asked shows, also in another board', () => {
  const board = (...cards) => ({ title: 'a', columns: [], catalogs: {}, epics: [], cards });
  const before = { a: board({ id: 'T-1', title: 'uno', order: 1, version: 1 }, { id: 'T-2', title: 'dos' }), b: board({ id: 'T-1', title: 'otra' }) };
  const after = { a: board({ id: 'T-1', title: 'uno', order: 5, version: 2, priority: 'high' }, { id: 'T-3', title: 'tres' }), b: board({ id: 'T-1', title: 'cambiada' }) };
  const change = changesOf(before, after);
  assert.deepEqual(change, { 'a T-1': ['priority'], 'a T-2': ['borrada'], 'b T-1': ['title'], 'a T-3': ['nueva'] });
  assert.equal(only({ 'a T-1': ['priority'] }, { 'a T-1': ['priority'] }), false);
  assert.match(String(only(change, { 'a T-1': ['priority'] })), /a T-2 \(borrada\), b T-1 \(title\), a T-3 \(nueva\)/);
});

test('what spends the plan of the user only runs when it is named', () => {
  assert.deepEqual(Object.keys(LANES).filter((id) => LANES[id].asked), ['claude', 'copilot', 'antigravity', 'codex']);
});

test('an AI that cannot be stopped from reading other folders is caught when it does', () => {
  const tool = (name, parameters) => ({ step_update: { tool_info: { name, parameters } } });
  const notes = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'mcp', 'atalaya');
  assert.deepEqual([{ event: 'init' }, tool('call_mcp_tool', {}), tool('read_file', { Path: path.join(notes, 'get_card.json') })].map(strayed), [undefined, undefined, undefined]);
  for (const bad of [tool('run_command', { CommandLine: 'whoami' }), tool('read_file', { Path: path.join(os.homedir(), '.atalaya', 'config.json') }), tool('read_file', { Path: path.join(notes, '..', '..', 'x') })]) assert.match(String(strayed(bad)), /fuera de Atalaya/);
});

// Un GitHub de mentira: cada vez que se piden las pruebas, lo que le pasa a cada trabajo. true: bien; false: falla; null: sin Mac libre.
async function onGitHub(t, rounds, { dirty = '', pushed = 'abc', runs = [] } = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-test-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const asked = [];
  const done = {};
  const launch = () => { for (const [part, ok] of Object.entries(rounds[Math.min(asked.length, rounds.length - 1)])) if (done[part] !== true) done[part] = ok; };
  if (runs.length) launch();
  const gh = (...args) => {
    const call = args.join(' ');
    if (call.startsWith('auth')) return '';
    if (call.includes('/commits/')) return pushed;
    if (call.startsWith('run list')) return JSON.stringify(runs);
    if (call.startsWith('workflow run')) { launch(); asked.push('nueva'); runs.push({ databaseId: 7, status: 'queued', conclusion: null }); return ''; }
    if (call.startsWith('run rerun')) { launch(); asked.push('otra vez'); return ''; }
    if (call.endsWith('.status')) return 'completed';
    if (call.includes('/jobs')) return JSON.stringify({ jobs: Object.entries(done).map(([part, ok]) => ({ name: `safari (${part})`, status: 'completed', conclusion: ok ? 'success' : ok === null ? 'cancelled' : 'failure', runner_name: ok === null ? '' : 'Mac 1', html_url: 'https://example.com' })) });
    if (call.startsWith('run download')) {
      for (const [part, ok] of Object.entries(done)) if (ok !== null) {
        const folder = path.join(args[args.indexOf('--dir') + 1], `safari-${part}`);
        fs.mkdirSync(ok ? path.join(folder, 'capturas', `safari-${part}`) : folder, { recursive: true });
        fs.writeFileSync(path.join(folder, `safari-${part}.json`), JSON.stringify({ name: part, checks: [{ name: 'algo', ok }] }));
      }
      return '';
    }
    throw new Error(call);
  };
  const groups = await safari.run({ out, gh, git: (...args) => (args[0] === 'status' ? dirty : args[0] === 'rev-parse' ? 'abc' : 'rama'), pause: 0 });
  return { asked, seen: groups.map((g) => g.checks[0].ok), out };
}

test('without a free Mac, Safari is asked for again and is never a failure', async (t) => {
  const bad = { mac: true, iPhone: null, iPad: null };
  const second = await onGitHub(t, [bad, { mac: true, iPhone: true, iPad: true }]);
  assert.deepEqual([second.asked, second.seen], [['nueva', 'otra vez'], [true, true, true]]);
  assert.ok(fs.existsSync(path.join(second.out, 'capturas', 'safari-iPad')));
  const never = await onGitHub(t, [bad]);
  assert.deepEqual([never.asked.length, never.seen], [safari.TRIES, [true, null, null]]);
});

test('what fails in Safari is a failure and is not asked for again', async (t) => {
  const { asked, seen } = await onGitHub(t, [{ mac: true, iPhone: false, iPad: true }]);
  assert.deepEqual([asked, seen], [['nueva'], [true, false, true]]);
});

test('Safari only tries what is on GitHub, and keeps what it already said of the same commit', async (t) => {
  const good = { mac: true, iPhone: true, iPad: true };
  assert.deepEqual((await onGitHub(t, [good], { dirty: ' M a.js' })).seen, [null]);
  assert.deepEqual((await onGitHub(t, [good], { pushed: 'def' })).seen, [null]);
  const again = await onGitHub(t, [good], { runs: [{ databaseId: 5, status: 'completed', conclusion: 'success' }] });
  assert.deepEqual([again.asked, again.seen], [[], [true, true, true]]);
});

test('a Safari session that dies is opened again and that part repeated, only once', async () => {
  const go = async (/** @type {boolean[]} */ lives) => {
    const did = [];
    const found = await twiceIfLost(async () => { did.push('run'); return did.length; }, async () => Boolean(lives.shift()), async () => { did.push('open'); });
    return [found, did.join(' ')];
  };
  assert.deepEqual(await go([true]), [1, 'run']);
  assert.deepEqual(await go([false, false]), [3, 'run open run']);
});

test('in Safari a first page that loads too slowly is asked for once more, and pressing a link runs nothing in the page that is leaving', async (t) => {
  // Un safaridriver de mentira: tras pulsar, y hasta que cambia la dirección, cualquier script se queda sin respuesta, como el de verdad.
  let pressed = false;
  let left = 2;
  let loads = 0;
  const ran = [];
  const driver = http.createServer((req, res) => {
    const answer = (/** @type {any} */ value) => res.end(JSON.stringify({ value }));
    const route = `${req.method} ${req.url?.replace('/session/1', '')}`;
    if (route === 'POST /session') return answer({ sessionId: '1', capabilities: {} });
    if (route === 'POST /url' && (loads++ === 0 || loads > 2)) return answer({ error: 'timeout', message: '' });
    if (route === 'POST /actions') pressed = true;
    if (route === 'GET /url') {
      if (pressed && left-- > 0) return answer({ error: 'no such window', message: '' });
      return answer(`http://x/es/${pressed ? 'guide' : 'index'}.html`);
    }
    if (route === 'POST /execute/async') { const leaving = pressed && left >= 0; ran.push(leaving); return leaving ? undefined : answer({ value: pressed || [5, 5, true], errors: [] }); }
    return answer(null);
  });
  await new Promise((ok) => driver.listen(4799, '127.0.0.1', () => ok(null)));
  t.after(() => { driver.close(); driver.closeAllConnections(); });
  const { newPage, taps } = await openSafari({}, { touch: true });
  const page = newPage();
  await page.goto('http://x/es/index.html');
  assert.equal(loads, 2);
  await assert.rejects(page.goto('http://x/es/index.html'), /timeout/);
  assert.equal(loads, 4);
  ran.length = 0;
  await page.click('nav a');
  await page.waitForURL('**/guide.html');
  assert.deepEqual([ran, taps.missed], [[false, false], 0]);
});

test('in Safari a tap that arrives late is not repeated, and one taken for a long press is', async (t) => {
  // late: lo que tarda en llegar cada toque; long: el primero lo toma por una pulsación larga y no hay clic.
  const how = { late: 0, long: false };
  let [actions, clicks, downs] = [0, 0, 0];
  const driver = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const answer = (/** @type {any} */ value) => res.end(JSON.stringify({ value }));
    const route = `${req.method} ${req.url?.replace('/session/1', '')}`;
    if (route === 'POST /session') return answer({ sessionId: '1', capabilities: {} });
    if (route === 'POST /actions') { const long = how.long && !actions; actions++; setTimeout(() => { downs++; if (!long) clicks++; }, how.late); }
    if (route === 'POST /execute/async') return answer({ value: JSON.parse(body).script.includes('checkVisibility') ? [5, 5, false] : [clicks, downs], errors: [] });
    return answer(null);
  });
  await new Promise((ok) => driver.listen(4799, '127.0.0.1', () => ok(null)));
  t.after(() => { driver.close(); driver.closeAllConnections(); });
  const { newPage, taps } = await openSafari({}, { touch: true });
  how.late = 3000;
  await newPage().click('button');
  assert.deepEqual([actions, clicks], [1, 1]);
  Object.assign(how, { late: 0, long: true });
  actions = 0;
  await newPage().click('button');
  assert.deepEqual([actions, clicks, taps.missed], [2, 2, 0]);
});

test('a screen that gets stuck is opened again, once, and the report says which', async (t) => {
  const { SCREENS } = require('../dev/screens.js');
  const { runScreens } = require('../dev/prerelease/browsers.js');
  const stuck = SCREENS.extensiones;
  const others = Object.keys(SCREENS).filter((name) => name !== 'extensiones').map((name) => [name, SCREENS[name]]);
  for (const [name] of others) delete SCREENS[name];
  t.after(() => { delete SCREENS.extensiones; Object.assign(SCREENS, Object.fromEntries(others), { extensiones: stuck }); });
  const go = async (/** @type {number} */ times, /** @type {string} */ message) => {
    let left = times;
    // Sin then: si no, al esperarla parecería una promesa.
    const page = new Proxy({}, { get: (_, key) => key !== 'then' && (async (/** @type {any} */ code) => {
      if (key !== 'evaluate') return undefined;
      if (typeof code === 'function') return [];
      if (code.includes('savePrefs') && left-- > 0) throw new Error(message);
      return true;
    }) });
    return (await runScreens({ newPage: async () => page }, { size: 'móvil', app: { url: 'x' }, shots: 'x', tabs: 1, tries: 2, ms: 300 })).map((c) => [c.name, c.ok]);
  };
  // Lo que contesta safaridriver, que corta antes que la prueba.
  const late = 'timeout:  (POST /execute/async)';
  assert.deepEqual(await go(1, late), [['las 1 pantallas', true], ['pantallas a la primera', null]]);
  assert.deepEqual(await go(2, late), [['pantallas a la primera', null], ['pantallas', false]]);
  assert.deepEqual(await go(1, 'x is not defined'), [['pantallas', false]], 'an error of the page is never tried again');
});
