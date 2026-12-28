'use strict';
// Carril de navegadores: la página en Edge (o Chrome), Firefox y WebKit, el motor de Safari, con tamaño de ordenador, tableta y móvil.
// En cada uno se hace el recorrido común con el ratón, el teclado o el dedo, comprobando en la API lo que queda guardado, y se pasa por
// todas las pantallas de dev/screens.js midiendo lo mismo que a11y.js y haciendo una captura. WebKit no es Safari: solo se le parece.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { findBrowser } = require('../../app/browser.js');
const { startSample } = require('../sample.js');
const { SCREENS } = require('../screens.js');
// Por su ruta, para que npm run types no entre en a11y.js, que está excluido.
const { PAGES } = require('../../web/build.js');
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

const READY = 'typeof board === "object" && Boolean(board) && Boolean(document.querySelector("#columns > *"))';
// beforeTap: tocar con el dedo en vez de hacer clic, y lo que hay que hacer antes.
/** @param {any} context @param {string} url @param {{ beforeTap?: (page: any) => Promise<void>, still?: boolean }} [options]  still: sin animaciones, para medir. */
async function openPage(context, url, { beforeTap, still } = {}) {
  const page = await context.newPage();
  // El teclado puede salir justo después de mirar si está: entonces no se llega a tocar, y se repite.
  if (beforeTap) page.click = async (selector) => {
    for (let left = 2; ; left--) {
      await beforeTap(page);
      try { return await page.tap(selector, { timeout: 6000 }); } catch (e) { if (!left) throw e; }
    }
  };
  // Un teléfono virtual va más despacio, y eso no es un fallo.
  page.setDefaultTimeout(beforeTap ? 20000 : 8000);
  if (still) await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(line(e)));
  page.on('console', (m) => {
    // Un 409 es la respuesta de siempre a un conflicto: el navegador lo apunta como error, pero la página lo trata.
    if (m.type() === 'error' && !m.text().includes('status of 409')) errors.push(m.text().split('\n')[0]);
  });
  // El aviso de cambios sin guardar al recargar.
  page.on('dialog', (d) => d.accept().catch(() => {}));
  // Sin waitForFunction, que vuelve a mirar con eval, y la página no lo permite. Así su política se prueba de verdad: lo que no la cumpla sale como error.
  const go = async () => { await page.goto(url); await until('la página está lista', () => page.evaluate(READY)); };
  return { page, errors, go };
}

const until = async (what, ok) => {
  for (let i = 0; i < 200; i++) { if (await ok()) return; await wait(50); }
  throw new Error(`no se cumple: ${what}`);
};

// El recorrido común. Cada paso empieza con la página recién abierta y su propia tarjeta, para que un fallo no arrastre a los demás.
// skip dice por qué un motor no puede probarlo: sale en el informe como no probado, nunca como bueno. without: ese carril lo prueba de otra forma.
/** @type {Record<string, { on?: string[], without?: string[], skip?: Record<string, string>, run: (t: any) => Promise<void> }>} */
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
  'mover con el teclado': { on: ['ordenador'], without: ['safari'], run: async ({ page, app }) => {
    await page.focus('.card[data-id=T-2] .title');
    await page.keyboard.press('Alt+ArrowRight');
    await until('pasa a la columna siguiente', async () => (await app.card('T-2')).column === 'doing');
    await until('el foco sigue en la tarjeta', () => page.evaluate('document.activeElement?.closest(".card")?.dataset.id === "T-2"'));
  } },
  'mover arrastrando': { on: ['ordenador'], without: ['safari'], skip: process.platform === 'win32' ? { webkit: 'el WebKit de Windows no entrega los tipos propios al arrastrar; en Safari lo prueba el carril safari' } : {}, run: async ({ page, app }) => {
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
  'exportar e importar': { run: async ({ page, app, touch, download }) => {
    if (touch) await page.click('#menuBtn');
    await page.click('#boardBtn');
    const content = await download(page, () => page.click('#exportJsonBtn'));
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
    // Está en el menú lateral, que en un móvil hay que abrir.
    const change = async () => { if (await page.locator('#menuBtn').isVisible()) await page.click('#menuBtn'); await page.click('#themeBtn'); };
    await change();
    await until('la preferencia está guardada', async () => (await app.call('GET', 'prefs')).prefs.theme === 'dark');
    await go();
    if (await page.evaluate('document.documentElement.dataset.theme') !== 'dark') throw new Error('vuelve al tema claro');
    await change();
  } },
  'girar el dispositivo': { on: ['tableta', 'móvil'], skip: { ios: 'el simulador no se puede girar desde un programa; hay que probarlo en un iPhone' }, run: async ({ page, turn }) => {
    const back = await turn(page);
    await until('la página está apaisada', () => page.evaluate('innerWidth > innerHeight'));
    // Hasta que cabe: el navegador recoloca sus barras después de girar.
    try { await until('girada, cabe en la pantalla', () => page.evaluate('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight')); } finally { await back(); }
  } },
};

// Girar, donde solo es cambiar la ventana de tamaño.
async function turnWindow(page) {
  const { width, height } = page.viewportSize();
  await page.setViewportSize({ width: height, height: width });
  return () => page.setViewportSize({ width, height });
}

async function readDownload(page, press) {
  const [file] = await Promise.all([page.waitForEvent('download'), press()]);
  return fs.readFileSync(await file.path(), 'utf8');
}

/** @param {any} context @param {{ type: string, size: string, app: any, shots: string, turn?: (page: any) => Promise<() => any>, download?: (page: any, press: () => Promise<void>) => Promise<string>, picture?: (options: { path: string }) => Promise<any>, beforeTap?: (page: any) => Promise<void> }} options */
async function runJourney(context, { type, size, app, shots, turn = turnWindow, download = readDownload, picture, beforeTap }) {
  const { page, errors, go } = await openPage(context, app.url, { beforeTap });
  const checks = [];
  for (const [name, step] of Object.entries(JOURNEY)) {
    if ((step.on && !step.on.includes(size)) || step.without?.includes(type)) continue;
    if (step.skip?.[type]) { checks.push({ name, ok: null, detail: step.skip[type] }); continue; }
    errors.length = 0;
    try {
      await go();
      await step.run({ page, app, go, turn, download, touch: size !== 'ordenador' });
      if (errors.length) throw new Error(`error en la página: ${errors[0]}`);
      checks.push({ name, ok: true });
    } catch (e) {
      const shot = `${shots}/fallo-${checks.length}.png`;
      await (picture ? picture({ path: shot }) : page.screenshot({ path: shot })).catch(() => {});
      checks.push({ name, ok: false, detail: line(e), shot });
    }
  }
  await page.close();
  return checks;
}

// Todas las pantallas: que se abran sin errores, lo que mide a11y.js y una captura para mirarlas en el informe.
// tries: un simulador se queda parado a veces, y solo por eso se abre otra vez la misma.
async function runScreens(context, { size, app, shots, tabs = TABS, ms = SCREEN_MS, tries = 1 }) {
  const pending = Object.entries(SCREENS).entries();
  const problems = new Map();
  /** @type {string[]} */
  const again = [];
  await Promise.all(Array.from({ length: tabs }, async () => {
    let { page, errors, go } = await openPage(context, app.url, { still: true });
    for (const [i, [name, steps]] of pending) for (let left = tries - 1; left >= 0; left--) {
      const note = (list) => { for (const x of list) problems.set(x, [...(problems.get(x) ?? []), name]); };
      errors.length = 0;
      try {
        await go();
        // Como en a11y.js: lo que elige una pantalla no se guarda, así que cada una empieza igual, ni se escucha a la otra pestaña, que comparte el tablero.
        const open = page.evaluate(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); savePrefs = () => {}; events.onmessage = null; ${steps} await w(120); })()`);
        await Promise.race([open, wait(ms).then(() => { throw new Error(`no se abre en ${ms / 1000} s`); })]);
        note(await page.evaluate(audit, { reflow: size === 'móvil', web: false }));
        note(errors.map((x) => `error en la página: ${x}`));
        await page.screenshot({ path: `${shots}/${i}.jpg`, type: 'jpeg', quality: 60 });
        break;
      } catch (e) {
        // safaridriver corta antes, con su propio aviso.
        const slow = /no se abre en|^Error: timeout:/.test(String(e));
        if (!slow || !left) { note([`no se abre: ${line(e)}`]); left = 0; } else again.push(name);
        await page.close().catch(() => {});
        ({ page, errors, go } = await openPage(context, app.url, { still: true }));
      }
    }
    await page.close();
  }));
  const total = Object.keys(SCREENS).length;
  /** @type {{ name: string, ok: boolean | null, detail?: string }[]} */
  const repeated = again.length ? [{ name: 'pantallas a la primera', ok: null, detail: `se quedaron paradas y se abrieron otra vez: ${again.join(', ')}` }] : [];
  if (!problems.size) return [{ name: `las ${total} pantallas`, ok: true }, ...repeated];
  return [...repeated, ...[...problems].map(([problem, where]) => ({ name: 'pantallas', ok: false, detail: `${problem} — ${where.slice(0, 3).join(', ')}${where.length > 3 ? ` y ${where.length - 3} más` : ''}` }))];
}

// La web pública y su demo: es lo que se abre en un móvil. type: escribir con el teclado del aparato, si no es el de la página.
/** @param {{ context: any, url: string, size: string, lang: string, shots: string, type?: (text: string) => Promise<void>, picture?: (options: { path: string }) => Promise<any>, beforeTap?: (page: any) => Promise<void> }} options */
async function runWeb({ context, url, size, lang, type, shots, picture, beforeTap }) {
  const { page, errors } = await openPage(context, url, { beforeTap });
  const steps = {
    'la web: todas sus páginas': async () => {
      const problems = [];
      for (const name of Object.keys(PAGES)) {
        await page.goto(`${url}${lang}/${name}.html`);
        problems.push(...(await page.evaluate(audit, { reflow: size === 'móvil', web: true })).map((x) => `${name}: ${x}`));
      }
      if (problems.length) throw new Error(problems.slice(0, 3).join(' · '));
    },
    'la web: ir a otra página con el menú': async () => {
      await page.goto(`${url}${lang}/index.html`);
      if (await page.locator('.open-menu').isVisible()) await page.click('.open-menu');
      await page.click(`nav a[href$="guide.html"]:visible`);
      await page.waitForURL('**/guide.html');
    },
    'la demo: crear una tarjeta': async () => {
      await page.goto(`${url}${lang}/demo/index.html`);
      await page.waitForSelector('.card');
      await page.click('#newCardBtn');
      await page.click('#cardForm [name=title]');
      await (type ?? page.type)('Desde el telefono');
      await page.click('#cardForm button[value=save]');
      await page.waitForSelector('.card:has-text("Desde el telefono")');
    },
  };
  const checks = [];
  for (const [name, step] of Object.entries(steps)) {
    errors.length = 0;
    try {
      await step();
      if (errors.length) throw new Error(`error en la página: ${errors[0]}`);
      checks.push({ name, ok: true });
    } catch (e) {
      const shot = path.join(shots, `fallo-web-${checks.length}.png`);
      await (picture ?? page.screenshot)({ path: shot }).catch(() => {});
      checks.push({ name, ok: false, detail: line(e), shot: `capturas/${path.basename(shots)}/${path.basename(shot)}` });
    }
  }
  await page.close();
  return checks;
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
        const contexts = await Promise.all(apps.map(() => browser.newContext({ ...SIZES[size], colorScheme: 'light' })));
        const [journey, screens] = await Promise.all([runJourney(contexts[0], { type, size, app: apps[0], shots }), runScreens(contexts[1], { size, app: apps[1], shots })]);
        for (const context of contexts) await context.close();
        const checks = [...journey, ...screens].map((c) => ('shot' in c ? { ...c, shot: path.relative(out, c.shot).split(path.sep).join('/') } : c));
        return { name: `${size}, versión ${browser.version()}`, size, shots: `capturas/${type}-${i}`, checks };
      } finally { for (const app of apps) app.close(); }
    }));
  } finally {
    await browser.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

module.exports = { run, playwright, openPage, runJourney, runScreens, runWeb, until, wait, line };
