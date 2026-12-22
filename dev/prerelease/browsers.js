'use strict';
// Carril de navegadores: la página en Edge (o Chrome), Firefox y WebKit, el motor de Safari, con tamaño de ordenador, tableta y móvil.
// En cada uno se hace el recorrido común con el ratón, el teclado o el dedo, comprobando en la API lo que queda guardado, y se pasa por
// todas las pantallas de dev/screens.js midiendo lo mismo que a11y.js y haciendo una captura. WebKit no es Safari: solo se le parece.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createServer } = require('../../core/server.js');
const { findBrowser } = require('../../app/browser.js');
const { readExamples, demoUser, fillData, fakeHome } = require('../sample.js');
const { SCREENS } = require('../screens.js');
// Por su ruta, para que npm run types no entre en a11y.js, que está excluido.
const { audit } = require(path.join(__dirname, '..', 'a11y.js'));

const SIZES = {
  ordenador: { viewport: { width: 1440, height: 900 } },
  tableta: { viewport: { width: 820, height: 1180 }, hasTouch: true },
  móvil: { viewport: { width: 375, height: 812 }, hasTouch: true },
};
const SCREEN_MS = 15000;
// Pestañas a la vez en cada navegador para las pantallas.
const TABS = 2;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const line = (e) => String(e.message ?? e).replace(/\x1b\[\d+m/g, '').split('\n').filter((x) => x.trim()).slice(0, 3).join(' · ');

// Playwright y sus navegadores, en esta carpeta: en la común del equipo, al instalar borra los que cree que nadie usa.
function playwright() {
  process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
  const wanted = require('./package.json').devDependencies.playwright;
  const folder = path.join(__dirname, 'node_modules', 'playwright');
  const installed = () => { try { return JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).version; } catch { return ''; } };
  if (installed() !== wanted) execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: __dirname, stdio: 'inherit', shell: process.platform === 'win32' });
  // Por su ruta: npm run types se pasa también donde no está instalado.
  const lib = require(folder);
  if (!['firefox', 'webkit'].every((name) => fs.existsSync(lib[name].executablePath()))) execFileSync(process.execPath, [path.join(folder, 'cli.js'), 'install', 'firefox', 'webkit'], { stdio: 'inherit' });
  return lib;
}

// Una Atalaya con los datos de ejemplo, en un equipo de mentira.
async function startSample(root, lang) {
  const dataDir = path.join(root, 'datos');
  fillData(dataDir, { user: demoUser(lang), boards: readExamples(lang), prefs: { lang, theme: 'light', board: 'demo-web' } });
  const server = createServer(dataDir, { ...fakeHome(root), services: { docker: { run: async () => { throw Object.assign(new Error('docker is not running'), { status: 409 }); } }, places: async () => [] } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`;
  const call = async (method, route, body) => {
    const res = await fetch(`${url}api/${route}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${await res.text()}`);
    return res.json();
  };
  const cards = async () => (await call('GET', 'boards/demo-web')).board.cards;
  return { url, call, cards, card: async (id) => (await cards()).find((c) => c.id === id), close: () => { server.close(); server.closeAllConnections(); } };
}

const READY = 'typeof board === "object" && Boolean(board) && Boolean(document.querySelector("#columns > *"))';
async function openPage(context, url) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(line(e)));
  page.on('console', (m) => {
    // Un 409 es la respuesta de siempre a un conflicto: el navegador lo apunta como error, pero la página lo trata.
    if (m.type() === 'error' && !m.text().includes('status of 409')) errors.push(m.text().split('\n')[0]);
  });
  // El aviso de cambios sin guardar al recargar.
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const go = async () => { await page.goto(url); await page.waitForFunction(READY); };
  return { page, errors, go };
}

const until = async (what, ok) => {
  for (let i = 0; i < 60; i++) { if (await ok()) return; await wait(50); }
  throw new Error(`no se cumple: ${what}`);
};

// El recorrido común. Cada paso empieza con la página recién abierta y su propia tarjeta, para que un fallo no arrastre a los demás.
// skip dice por qué un motor no puede probarlo: sale en el informe como no probado, nunca como bueno.
/** @type {Record<string, { on?: string[], skip?: Record<string, string>, run: (t: any) => Promise<void> }>} */
const JOURNEY = {
  'crear una tarjeta': { run: async ({ page, app }) => {
    await page.click('#newCardBtn');
    await page.fill('#cardForm [name=title]', 'Creada en la prueba');
    await page.click('#cardForm button[value=save]');
    await page.waitForSelector('.card:has-text("Creada en la prueba")');
    await until('la tarjeta está guardada', async () => (await app.cards()).some((c) => c.title === 'Creada en la prueba'));
  } },
  'editar una tarjeta': { run: async ({ page, app }) => {
    await page.click('.card[data-id=T-1] .title');
    await page.fill('#cardForm [name=title]', 'Editada en la prueba');
    await page.click('#cardForm button[value=save]');
    await page.waitForSelector('.card[data-id=T-1]:has-text("Editada en la prueba")');
    await until('el título está guardado', async () => (await app.card('T-1')).title === 'Editada en la prueba');
  } },
  'dos cambian lo mismo a la vez': { run: async ({ page, app }) => {
    await page.click('.card[data-id=T-3] .title');
    await page.fill('#cardForm [name=title]', 'La mía');
    await app.call('PATCH', 'boards/demo-web/cards/T-3', { version: (await app.card('T-3')).version, title: 'La de otro' });
    await page.click('#cardForm button[value=save]');
    // Pregunta en vez de pisar lo del otro.
    await page.waitForSelector('#askDialog[open]');
    if ((await app.card('T-3')).title !== 'La de otro') throw new Error('se ha pisado sin preguntar');
    await page.click('#askOk');
    await until('queda la elegida', async () => (await app.card('T-3')).title === 'La mía');
  } },
  'mover con el menú y deshacer': { run: async ({ page, app }) => {
    const { column } = await app.card('T-1');
    await page.click('.card[data-id=T-1] .more-btn');
    await page.click('#cardMenu button:has-text("Hecho"), #cardMenu button:has-text("Done")');
    await until('está en Hecho', async () => (await app.card('T-1')).column === 'done');
    await page.click('#undoBtn');
    await until('vuelve a su columna', async () => (await app.card('T-1')).column === column);
  } },
  'mover con el teclado': { on: ['ordenador'], run: async ({ page, app }) => {
    await page.focus('.card[data-id=T-2] .title');
    await page.keyboard.press('Alt+ArrowRight');
    await until('pasa a la columna siguiente', async () => (await app.card('T-2')).column === 'doing');
    await until('el foco sigue en la tarjeta', () => page.evaluate('document.activeElement?.closest(".card")?.dataset.id === "T-2"'));
  } },
  'mover arrastrando': { on: ['ordenador'], skip: process.platform === 'win32' ? { webkit: 'el WebKit de Windows no entrega los tipos propios al arrastrar; hay que probarlo en Safari' } : {}, run: async ({ page, app }) => {
    const card = page.locator('.card[data-id=T-1]');
    await card.scrollIntoViewIfNeeded();
    const lane = await card.evaluate((n) => n.closest('.cell').dataset.lane);
    const from = await card.boundingBox();
    const to = await page.locator(`.cell[data-column=review][data-lane="${lane}"]`).boundingBox();
    const [x, y, far] = [from.x + from.width / 2, from.y + from.height / 2, to.x + to.width / 2 - from.x - from.width / 2];
    // Poco a poco, como una mano: de un salto, Chromium no empieza a arrastrar.
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + (far * i) / 8, y);
    await page.mouse.up();
    await until('T-1 está en la columna donde se ha soltado', async () => (await app.card('T-1')).column === 'review');
  } },
  'exportar e importar': { run: async ({ page, app, touch }) => {
    if (touch) await page.click('#menuBtn');
    await page.click('#boardBtn');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#exportJsonBtn')]);
    const content = fs.readFileSync(await file.path(), 'utf8');
    const { title } = await app.card('T-4');
    if (!content.includes(JSON.stringify(title))) throw new Error('al fichero le falta una tarjeta');
    await page.click('#importBtn');
    await page.fill('#importForm [name=content]', content.replace(JSON.stringify(title), '"Importada en la prueba"'));
    await page.click('#importForm button[type=submit], #importForm button:not([type])');
    await page.click('#importApplyBtn:enabled');
    await until('el cambio importado está guardado', async () => (await app.card('T-4')).title === 'Importada en la prueba');
  } },
  'ver lo que cambia otro sin recargar': { run: async ({ page, app }) => {
    await app.call('POST', 'boards/demo-web/cards', { title: 'De otra persona' });
    await page.waitForSelector('.card:has-text("De otra persona")');
  } },
  'el tema sigue al recargar': { run: async ({ page, app, go }) => {
    await page.click('#themeBtn');
    await until('la preferencia está guardada', async () => (await app.call('GET', 'prefs')).prefs.theme === 'dark');
    await go();
    if (await page.evaluate('document.documentElement.dataset.theme') !== 'dark') throw new Error('vuelve al tema claro');
    await page.click('#themeBtn');
  } },
  'girar el dispositivo': { on: ['tableta', 'móvil'], run: async ({ page }) => {
    const { width, height } = page.viewportSize();
    await page.setViewportSize({ width: height, height: width });
    await wait(200);
    const over = await page.evaluate('[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]');
    await page.setViewportSize({ width, height });
    if (over.some((x) => x > 0)) throw new Error(`se sale de la pantalla: ${over}`);
  } },
};

async function runJourney(browser, type, size, app, shots) {
  const context = await browser.newContext({ ...SIZES[size], colorScheme: 'light' });
  const { page, errors, go } = await openPage(context, app.url);
  const checks = [];
  for (const [name, step] of Object.entries(JOURNEY)) {
    if (step.on && !step.on.includes(size)) continue;
    if (step.skip?.[type]) { checks.push({ name, ok: null, detail: step.skip[type] }); continue; }
    errors.length = 0;
    try {
      await go();
      await step.run({ page, app, go, touch: size !== 'ordenador' });
      if (errors.length) throw new Error(`error en la página: ${errors[0]}`);
      checks.push({ name, ok: true });
    } catch (e) {
      const shot = `${shots}/fallo-${checks.length}.png`;
      await page.screenshot({ path: shot }).catch(() => {});
      checks.push({ name, ok: false, detail: line(e), shot });
    }
  }
  await context.close();
  return checks;
}

// Todas las pantallas: que se abran sin errores, lo que mide a11y.js y una captura para mirarlas en el informe.
async function runScreens(browser, size, app, shots) {
  const context = await browser.newContext({ ...SIZES[size], colorScheme: 'light', reducedMotion: 'reduce' });
  const pending = Object.entries(SCREENS).entries();
  const problems = new Map();
  await Promise.all(Array.from({ length: TABS }, async () => {
    let { page, errors, go } = await openPage(context, app.url);
    for (const [i, [name, steps]] of pending) {
      const note = (list) => { for (const x of list) problems.set(x, [...(problems.get(x) ?? []), name]); };
      errors.length = 0;
      try {
        await go();
        // Como en a11y.js: lo que elige una pantalla no se guarda, así que cada una empieza igual, ni se escucha a la otra pestaña, que comparte el tablero.
        const open = page.evaluate(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); savePrefs = () => {}; events.onmessage = null; ${steps} await w(120); })()`);
        await Promise.race([open, wait(SCREEN_MS).then(() => { throw new Error(`no se abre en ${SCREEN_MS / 1000} s`); })]);
        note(await page.evaluate(audit, { reflow: size === 'móvil', web: false }));
        note(errors.map((x) => `error en la página: ${x}`));
        await page.screenshot({ path: `${shots}/${i}.jpg`, type: 'jpeg', quality: 60 });
      } catch (e) {
        note([`no se abre: ${line(e)}`]);
        await page.close().catch(() => {});
        ({ page, errors, go } = await openPage(context, app.url));
      }
    }
  }));
  await context.close();
  const total = Object.keys(SCREENS).length;
  if (!problems.size) return [{ name: `las ${total} pantallas`, ok: true }];
  return [...problems].map(([problem, where]) => ({ name: 'pantallas', ok: false, detail: `${problem} — ${where.slice(0, 3).join(', ')}${where.length > 3 ? ` y ${where.length - 3} más` : ''}` }));
}

/** Un solo navegador: prerelease.js abre un proceso para cada uno, que en el mismo se estorban. @param {{ out: string, type: string, lang?: string }} options */
async function run({ out, type, lang = 'es' }) {
  const lib = playwright();
  const executablePath = type === 'chromium' ? findBrowser() : undefined;
  if (type === 'chromium' && !executablePath) throw new Error('no hay Edge ni Chrome en este equipo');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-previas-'));
  const browser = await lib[type].launch({ executablePath });
  try {
    return await Promise.all(Object.keys(SIZES).map(async (size, i) => {
      const shots = path.join(out, 'capturas', `${type}-${i}`);
      fs.rmSync(shots, { recursive: true, force: true });
      fs.mkdirSync(shots, { recursive: true });
      const apps = await Promise.all(['recorrido', 'pantallas'].map((part) => startSample(path.join(root, `${i}-${part}`), lang)));
      try {
        const [journey, screens] = await Promise.all([runJourney(browser, type, size, apps[0], shots), runScreens(browser, size, apps[1], shots)]);
        const checks = [...journey, ...screens].map((c) => ('shot' in c ? { ...c, shot: path.relative(out, c.shot).split(path.sep).join('/') } : c));
        return { name: `${size}, versión ${browser.version()}`, size, shots: `capturas/${type}-${i}`, checks };
      } finally { for (const app of apps) app.close(); }
    }));
  } finally {
    await browser.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

module.exports = { run };
