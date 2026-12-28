#!/usr/bin/env node
'use strict';
// Repaso de accesibilidad (WCAG 2.2 AA) de la página: abre la demo en un Edge o Chrome sin ventana, recorre sus pantallas y diálogos
// en claro y oscuro y a varios tamaños, y mide lo que se puede medir. Termina con error si algo falla.
//
//   node dev/a11y.js [--port 6471] [--lang es|en] [--only <parte del nombre de una pantalla, o de MORE>] [--web: la web pública de web/]
//
// Mide: contraste del texto (1.4.3) y de los campos (1.4.11), tamaño de lo que se pulsa (2.5.8), nombres (4.1.2, 2.5.3), títulos y
// estructura (1.3.1), que nada se salga a 320 px (1.4.10) o con más espacio en el texto (1.4.12), y con el tabulador, que el foco
// se vea y no quede tapado (2.4.7, 2.4.11). En la web, además, que ningún texto vaya encima de un dibujo (1.4.3), a 12 anchos. Lo demás de WCAG pide a una persona: docs/ia/accessibility.md dice cómo se ha mirado.

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { findBrowser } = require('../app/browser.js');
const { SCREENS, UNSAVED } = require('./screens.js');

const args = process.argv.slice(2);
const option = (name, value) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : value);
const port = Number(option('port', 6471));
const lang = option('lang', 'es');
const only = option('only', '');
const web = args.includes('--web');
const LIMIT_MS = 360000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Lo que se mide dentro de la página. Devuelve frases con lo que falla.
function audit({ reflow, web }) {
  const problems = new Set();
  const top = [...document.querySelectorAll('dialog[open]')].at(-1);
  const menu = document.querySelector('.menu:popover-open');
  const root = menu ?? top ?? document.body;
  const name = (n) => `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${typeof n.className === 'string' && n.className ? `.${n.className.trim().split(/\s+/).join('.')}` : ''} "${(n.getAttribute('aria-label') || n.textContent || n.value || '').trim().slice(0, 28)}"`;
  const shown = (n) => n.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true }) && n.getBoundingClientRect().width > 0;
  const nodes = [...root.querySelectorAll('*')].filter((n) => !n.closest('svg') && shown(n));

  // Los colores se mezclan aquí y no en un lienzo: leer un lienzo falla en el Safari de un iPhone o un iPad que va lento.
  const colors = new Map();
  // [rojo, verde, azul, opacidad], de 0 a 255 y de 0 a 1. Lo que el navegador no da en sRGB (oklch…) se le pide mezclado consigo mismo.
  const parse = (color) => {
    if (!colors.has(color)) {
      const [, space, list] = /^(rgba?|color)\((?:srgb )?([-\d.e, /%]+)\)$/.exec(color) ?? [];
      if (space) {
        const [r, g, b, a = 1] = list.split(/[\s,/]+/).map(Number);
        colors.set(color, [...[r, g, b].map((v) => Math.min(255, Math.max(0, space === 'color' ? v * 255 : v))), a]);
      } else {
        const probe = document.documentElement.appendChild(document.createElement('i'));
        probe.style.color = `color-mix(in srgb, ${color}, ${color})`;
        const plain = getComputedStyle(probe).color;
        probe.remove();
        if (plain === color) throw new Error(`no sé leer el color ${color}`);
        colors.set(color, parse(plain));
      }
    }
    return colors.get(color);
  };
  const over = (color, under) => { const [r, g, b, a] = parse(color); return [r, g, b].map((v, i) => Math.round(v * a + under[i] * (1 - a))); };
  const lum = (c) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const chain = (n) => { const list = []; for (let x = n; x; x = x.parentElement) { list.unshift(x); if (x.matches('dialog, .menu, .toast')) break; } return list; };
  const pageBg = over(getComputedStyle(document.body).backgroundColor, [255, 255, 255]);
  // El fondo que se ve detrás de un elemento y cuánto lo apagan sus opacidades.
  const behind = (n) => chain(n).reduce((bg, x) => {
    const s = getComputedStyle(x);
    const flat = s.backgroundImage.match(/^linear-gradient\((.+?\)), \1\)/)?.[1];
    return over(flat ?? s.backgroundColor, bg);
  }, pageBg);
  const fade = (n) => chain(n).reduce((o, x) => o * Number(getComputedStyle(x).opacity), 1);
  const mix = (fg, bg, o) => fg.map((v, i) => v * o + bg[i] * (1 - o));
  const contrast = (n, color) => { const bg = behind(n); return ratio(mix(over(color, bg), bg, fade(n)), bg); };

  for (const n of nodes) {
    const s = getComputedStyle(n);
    if (n.disabled || n.closest(':disabled, [aria-disabled=true]')) continue;
    const text = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    const field = n.matches('input:not([type=checkbox], [type=radio], [type=color], [type=file], [type=hidden]), select, textarea');
    if (text || (field && n.value)) {
      const size = parseFloat(s.fontSize);
      const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
      const got = contrast(n, s.color);
      if (got < need && !n.matches('option') && fade(n) > 0.05) problems.add(`1.4.3 contraste ${got.toFixed(1)}: ${name(n)}`);
    }
    if (field && n.placeholder && !n.value) {
      const got = contrast(n, getComputedStyle(n, '::placeholder').color);
      if (got < 4.5) problems.add(`1.4.3 contraste ${got.toFixed(1)} del texto de ayuda: ${name(n)}`);
    }
    if (field && !n.matches('.big-title, .brand-text select')) {
      const got = ratio(over(s.borderTopColor, behind(n.parentElement)), behind(n.parentElement));
      if (got < 3) problems.add(`1.4.11 borde ${got.toFixed(1)}: ${name(n)}`);
    }
  }

  const targets = [...root.querySelectorAll('button, a[href], select, input:not([type=hidden]), textarea, summary, [tabindex="0"]')].filter((n) => shown(n) && !n.disabled && fade(n) > 0.01);
  const box = (n) => { const l = n.closest('label') ?? (n.id && document.querySelector(`label[for="${CSS.escape(n.id)}"]`)); const a = (n.closest('.title')?.closest('.card') ?? n).getBoundingClientRect(); if (!l || !n.matches('input[type=checkbox], input[type=file]')) return a; const b = l.getBoundingClientRect(); return b.width * b.height > a.width * a.height ? b : a; };
  const boxes = targets.map(box);
  targets.forEach((n, i) => {
    const b = boxes[i];
    if (Math.min(b.width, b.height) >= 23.9) return;
    // Excepción de 2.5.8: un círculo de 24 px en su centro que no toca a ningún otro.
    const [x, y] = [b.left + b.width / 2, b.top + b.height / 2];
    const near = boxes.some((o, j) => j !== i && !n.contains(targets[j]) && !targets[j].contains(n) && Math.hypot(Math.max(o.left - x, 0, x - o.right), Math.max(o.top - y, 0, y - o.bottom)) < 12);
    if (near) problems.add(`2.5.8 mide ${b.width.toFixed(0)}×${b.height.toFixed(0)}: ${name(n)}`);
  });
  for (const n of targets) {
    if (n.matches('[tabindex="0"]:not(button, a, input, select, textarea, summary, [role])')) problems.add(`4.1.2 se enfoca y no dice qué es: ${name(n)}`);
    if (n.parentElement.closest('button, a[href], [role=button]')) problems.add(`4.1.2 un control dentro de otro: ${name(n)}`);
    const label = n.getAttribute('aria-label');
    const seen = n.matches('button, a') ? n.innerText.trim().replace(/\s+/g, ' ') : '';
    if (label && /\p{L}/u.test(seen) && !label.toLowerCase().includes(seen.toLowerCase())) problems.add(`2.5.3 el nombre no lleva lo que se lee: ${name(n)} / "${seen}"`);
  }

  const ids = [...document.querySelectorAll('[id]')].map((n) => n.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) problems.add(`4.1.2 id repetido: ${id}`);
  for (const n of document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls]')) {
    for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls']) for (const id of (n.getAttribute(a) ?? '').split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) problems.add(`4.1.2 ${a} apunta a nada: ${id}`);
  }
  if (!web && document.documentElement.scrollHeight > innerHeight) problems.add('la página entera se mueve: algo se sale del alto de la ventana');
  // En un teléfono, 100vh cuenta también lo que tapa la barra de direcciones.
  if (!web) for (const n of document.querySelectorAll('dialog[open], .app')) if (n.getBoundingClientRect().bottom > innerHeight + 1) problems.add(`acaba ${Math.round(n.getBoundingClientRect().bottom - innerHeight)} px por debajo de la pantalla: ${name(n)}`);
  // El aviso de un tablero sin tarjetas se lee entero sin mover las columnas.
  for (const n of document.querySelectorAll('.board .empty *')) { const b = n.getBoundingClientRect(); if (b.width && (b.left < 0 || b.right > innerWidth + 1)) problems.add(`1.4.10 el aviso del tablero vacío se sale (${Math.round(b.left)} a ${Math.round(b.right)} de ${innerWidth}): ${name(n)}`); }
  if (!document.documentElement.lang) problems.add('3.1.1 falta el idioma');
  const levels = [...(top ?? document).querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((h) => shown(h) && (top || !h.closest('dialog'))).map((h) => [Number(h.tagName[1]), h]);
  if (!menu) levels.forEach(([level, h], i) => { if (level > (levels[i - 1]?.[0] ?? (top ? 1 : level)) + 1) problems.add(`1.3.1 título que salta de nivel: ${name(h)}`); });
  if (!top && levels.filter(([l]) => l === 1).length !== 1) problems.add('1.3.1 tiene que haber un solo h1');

  // Una zona con barra propia en la que apenas cabe nada.
  for (const n of nodes) if (n.scrollHeight > n.clientHeight + 1 && n.clientHeight < 90 && ['auto', 'scroll'].includes(getComputedStyle(n).overflowY) && !n.matches('textarea')) problems.add(`1.4.10 solo deja ver ${n.clientHeight} px: ${name(n)}`);
  if (reflow) {
    if (document.documentElement.scrollWidth > innerWidth) problems.add(`1.4.10 la página se sale ${document.documentElement.scrollWidth - innerWidth} px`);
    // El tablero, las tablas y el código se mueven en horizontal a propósito.
    for (const n of nodes) if (n.scrollWidth > n.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(n).overflowX) && !n.matches('.scroller, .code, pre') && !n.querySelector('table')) problems.add(`1.4.10 hay que mover en horizontal: ${name(n)}`);
    for (const n of targets) { const b = n.getBoundingClientRect(); if ((b.right > innerWidth + 1 || b.left < -1) && !n.closest('.scroller')) problems.add(`1.4.10 fuera de la pantalla (${Math.round(b.left)} a ${Math.round(b.right)}): ${name(n)}`); }
  }
  return [...problems];
}

// El texto que cae encima de un dibujo o una imagen, donde el contraste no se puede dar por bueno. El cielo, que es el fondo de la
// página, no cuenta.
function overDrawing() {
  const found = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.data.trim() || t.parentElement.closest('.skip, .sr')) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    for (const b of range.getClientRects()) for (let x = b.left; x <= b.right; x += 6) for (const y of [b.top + 2, b.top + b.height / 2, b.bottom - 2]) {
      // El botón de subir flota sobre el texto, pero es opaco: no se lee nada a través de su flecha.
      if (document.elementsFromPoint(x, y).some((n) => n.matches('img, svg *') && !n.closest('.to-top'))) found.add(`1.4.3 texto encima de un dibujo: "${t.data.trim().slice(0, 28)}"`);
    }
  }
  return [...found];
}

const SPACED = '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }';
// Más espacio en el texto (1.4.12): nada que se leyera entero puede quedar cortado.
function spacing(css) {
  const cut = () => new Set([...document.querySelectorAll('body *')].filter((n) => n.checkVisibility() && ['hidden', 'clip'].includes(getComputedStyle(n).overflowX) && getComputedStyle(n).textOverflow !== 'ellipsis' && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1) && n.innerText?.trim()));
  const before = cut();
  const style = Object.assign(document.createElement('style'), { textContent: css });
  document.head.append(style);
  const after = [...cut()].filter((n) => !before.has(n)).map((n) => `1.4.12 se corta: ${n.tagName.toLowerCase()}.${n.className} "${n.innerText.trim().slice(0, 28)}"`);
  style.remove();
  return after;
}

// Lo que tiene el foco: si se ve que lo tiene y si algo lo tapa.
function focused() {
  const n = document.activeElement;
  if (!n || n === document.body) return null;
  const looks = (x) => { const s = getComputedStyle(x); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; };
  const b = n.getBoundingClientRect();
  const [x, y] = [Math.min(Math.max(b.left + b.width / 2, 1), innerWidth - 2), Math.min(Math.max(b.top + b.height / 2, 1), innerHeight - 2)];
  const hit = document.elementFromPoint(x, y);
  const id = `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}.${n.className} "${(n.getAttribute('aria-label') || n.textContent || '').trim().slice(0, 28)}"`;
  const ring = looks(n) || [...(n.labels ?? [])].some(looks) || [...document.querySelectorAll(':has(:focus-visible)')].some((p) => p.contains(n) && looks(p));
  const by = hit ? `${hit.tagName.toLowerCase()}${hit.id ? `#${hit.id}` : ''}.${hit.className}` : 'nada';
  return { id, ring, by, hidden: !hit || !(n.contains(hit) || hit.contains(n) || n.closest('label')?.contains(hit) || hit.closest('.card')?.contains(n)) };
}

// Los dibujos crecen con la ventana: también las pantallas muy anchas y los dos lados de cada cambio de diseño.
const WIDTHS = [320, 375, 640, 820, 821, 1000, 1280, 1600, 1920, 2560, 3440, 3840];
// Lo que se comprueba aparte de las pantallas, cada cosa en su pestaña. Devuelven frases con lo que falla.
const MORE = { 'tema de contraste y avisos': spokenAndForced, 'al repintar': repainted, 'sin guardar': unsaved, 'filtros de cada tablero': ownFilters, 'muchas pestañas': manyTabs };
const SIZES = [{ width: 1440, height: 900 }, { width: 1100, height: 800 }, { width: 375, height: 812 }, { width: 320, height: 640 }, { width: 320, height: 256 }];

// La web pública, servida desde la memoria: solo se contesta con los ficheros que ha creado, nunca con una ruta que llegue de fuera.
async function serveWeb(folder, at) {
  const { build } = require('../web/build.js');
  build(folder);
  const files = new Map(fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
    const file = path.join(f.parentPath, f.name);
    return [`/${path.relative(folder, file).split(path.sep).join('/')}`, fs.readFileSync(file)];
  }));
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  const server = http.createServer((req, res) => {
    // La de «no existe» lleva la dirección completa, con la carpeta de la web publicada.
    const asked = req.url.replace(/^\/Atalaya(?=\/)/, '');
    const name = asked.endsWith('/') ? `${asked}index.html` : asked;
    if (!files.has(name)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(name)] ?? 'application/octet-stream' }).end(files.get(name));
  }).listen(at, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  return { url: `http://127.0.0.1:${server.address().port}/`, kill: () => { server.close(); server.closeAllConnections(); } };
}

async function main() {
  const program = findBrowser();
  if (!program) throw new Error('No encuentro Edge ni Chrome.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-a11y-'));
  const demo = web ? await serveWeb(path.join(profile, 'web'), port) : spawn(process.execPath, [path.join(__dirname, 'demo.js'), '--port', String(port), '--lang', lang], { stdio: 'ignore' });
  const browser = spawn(program, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  browser.stderr.on('data', (text) => { said = `${said}${text}`.slice(-2000); });
  try {
    const url = `http://127.0.0.1:${port}/`;
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; !fs.existsSync(portFile); i++) { if (i > 300 || browser.exitCode !== null) throw new Error(`El navegador no arranca. ${said}`); await wait(100); }
    for (let i = 0; !web && !(await fetch(`${url}api/boards/demo-web`).catch(() => null))?.ok; i++) { if (i > 100) throw new Error('La demo no arranca.'); await wait(100); }
    const debug = `http://127.0.0.1:${fs.readFileSync(portFile, 'utf8').split('\n')[0]}`;
    // Cada tamaño y tema va en su pestaña, a la vez. Las que cambian el tablero usan todas los mismos datos y piden lo mismo.
    const runs = [...SIZES.map((size) => ({ size, theme: 'light' })), { size: SIZES[0], theme: 'dark' }, { size: SIZES[2], theme: 'dark' }];
    // Todas las de la web: una página nueva se comprueba sin apuntarla aquí.
    const pages = Object.fromEntries(Object.keys(require('../web/build.js').PAGES).map((name) => [name, `${lang}/${name}.html`]));
    // Más abajo, con el apartado marcado en el índice y el botón de subir.
    pages['guide, a mitad'] = `${lang}/guide.html#import`;
    pages['menú'] = `${lang}/start.html`;
    // La demo es la página de siempre, que ya se repasa sin --web: aquí, lo que solo tiene ella.
    if (web) Object.assign(pages, { demo: `${lang}/demo/index.html`, 'no existe': '404.html' });
    const screens = Object.entries(web ? pages : SCREENS).filter(([name]) => name.includes(only));
    const found = new Map();
    let checks = 0;
    const late = setTimeout(() => { console.error(`Más de ${LIMIT_MS / 1000} s: ${checks} pantallas hechas.`); browser.kill(); demo.kill(); process.exit(2); }, LIMIT_MS).unref();
    await Promise.all(runs.map(async ({ size, theme }) => {
      const page = await openTab(debug);
      await page.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: size.width === 375 });
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: theme }] });
      const where = `${size.width}×${size.height} ${theme === 'dark' ? 'oscuro' : 'claro'}`;
      const note = (screen, list) => { for (const x of list) { if (!found.has(x)) found.set(x, new Set()); found.get(x).add(`${screen} (${where})`); } };
      for (const [screen, steps] of screens) {
        await page.go(web ? url + steps : url);
        // El menú de las pantallas estrechas; en las anchas no hay botón.
        if (web && screen === 'menú') await page.run("{ const b = document.querySelector('.open-menu'); if (b.checkVisibility()) b.click(); }");
        // Lo que cada pantalla cambia no se guarda: savePrefs no llega al servidor.
        // Tampoco escucha lo que cambian las demás pestañas, que comparten el tablero: repintar a medias mueve el foco.
        if (!web) await page.run(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); savePrefs = () => {}; events.onmessage = null; Object.assign(prefs, { board: 'demo-web', theme: '${theme}', view: {}, groupBy: {}, filters: {}, compact: false, sideHidden: false, folded: [] }); await load(); ${steps} await w(120); })()`);
        note(screen, await page.run(`(${audit})(${JSON.stringify({ reflow: size.width <= 375, web })})`));
        if (!web && await page.run('stack.some(isDirty)') !== UNSAVED.includes(screen)) note(screen, [UNSAVED.includes(screen) ? 'se cierra sin preguntar y pierde lo escrito' : 'pregunta por cambios sin guardar y no se ha escrito nada']);
        const names = await page.send('Accessibility.getFullAXTree');
        note(screen, names.nodes.filter((n) => !n.ignored && ['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'spinbutton', 'dialog', 'img', 'heading', 'ColorWell', 'Date'].includes(n.role?.value) && !n.name?.value?.trim()).map((n) => `4.1.2 sin nombre: ${n.role.value}`));
        if (size.width === 1440 && theme === 'light') note(screen, await page.run(`(${spacing})(${JSON.stringify(SPACED)})`));
        // Los iconos de la aplicación, que la demo enseña, no son los dibujos de la web.
        if (web && screen !== 'demo' && size.width === 1440 && theme === 'light') {
          for (const spaced of [false, true]) {
            if (spaced) await page.run(`document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(SPACED)} }))`);
            for (const width of WIDTHS) {
              // Alta, para que quepa entera la parte con dibujos.
              await page.send('Emulation.setDeviceMetricsOverride', { width, height: 2600, deviceScaleFactor: 1, mobile: false });
              for (const x of await page.run(`(${overDrawing})()`)) note(`${screen}, a ${width} px de ancho${spaced ? ' y con más espacio en el texto' : ''}`, [x]);
            }
          }
          await page.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false });
          await page.go(url + steps);
        }
        // El recorrido del tabulador, en un tamaño grande y en uno pequeño.
        if (theme === 'light' && [1440, 375].includes(size.width)) {
          const seen = new Set();
          for (let i = 0; i < 60; i++) {
            await page.key('Tab', 9);
            const at = await page.run(`(${focused})()`);
            if (!at || seen.has(at.id)) { if (at) break; continue; }
            seen.add(at.id);
            if (!at.ring) note(screen, [`2.4.7 el foco no se ve: ${at.id}`]);
            if (at.hidden) note(screen, [`2.4.11 el foco queda tapado por ${at.by}: ${at.id}`]);
          }
        }
        checks++;
      }
      note('consola', page.errors.map((x) => `error en la página: ${x}`));
    }));
    if (!web) for (const [name, check] of Object.entries(MORE)) {
      if (name.includes(only)) for (const x of await check(await openTab(debug), url, debug)) found.set(x, new Set([name]));
    }
    clearTimeout(late);
    for (const [problem, places] of [...found].sort(([a], [b]) => a.localeCompare(b))) console.log(`${problem}\n    ${[...places].slice(0, 3).join(' · ')}${places.size > 3 ? ` · y ${places.size - 3} más` : ''}`);
    console.log(`\n${found.size ? `${found.size} problemas` : 'Sin problemas'} en ${checks} pantallas (${screens.length} por ${runs.length} tamaños y temas).`);
    process.exitCode = found.size ? 1 : 0;
  } finally {
    browser.kill();
    demo.kill();
    await wait(500);
    // Windows puede tardar en soltarlos, y el perfil del navegador ocupa unos 100 MB.
    for (const folder of [profile, path.join(os.tmpdir(), `atalaya-demo-${port}`)]) {
      await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }).catch((e) => console.error(`No se ha podido borrar ${folder}: ${e.code}`));
    }
  }
}

// Con un tema de contraste de Windows, los colores que se eligen se distinguen y el foco se ve también en lo elegido. Y guardar una tarjeta
// nueva se dice en voz alta fuera del diálogo que se cierra.
async function spokenAndForced(page, url) {
  const problems = [];
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.go(url);
  await page.run("savePrefs = () => {}; openMe(); $('meSwatches').querySelector('.dots button').click();");
  const colors = await page.run("[...document.querySelectorAll('#meSwatches .dots button')].map((b) => getComputedStyle(b).backgroundColor)");
  if (new Set(colors).size !== colors.length) problems.push(`1.4.11 con un tema de contraste, ${colors.length} colores para elegir se ven como ${new Set(colors).size}`);
  await page.key('Tab', 9);
  const ring = (focused) => page.run(`(() => { const b = document.querySelector('#meSwatches [aria-pressed=true]'); b.${focused ? 'focus({ focusVisible: true })' : 'blur()'}; const s = getComputedStyle(b); return s.outline + s.outlineOffset; })()`);
  if (await ring(false) === await ring(true)) problems.push('2.4.7 con un tema de contraste, el foco no se ve en lo elegido');
  await page.go(url);
  await page.run("openCard(null).then(() => { $('cardForm').title.value = 'Se dice'; $('cardForm').requestSubmit(); })");
  await wait(1000);
  const said = await page.run("$('live').closest('dialog') ? '' : $('live').textContent");
  if (!said.includes('Se dice')) problems.push(`4.1.3 al guardar una tarjeta nueva se dice: "${said}"`);
  return problems;
}

// Al repintar solo se rehacen las tarjetas que cambian (cardLook). Tras cada cambio de los que tocan lo que enseña una sin tocar la tarjeta,
// las que se han quedado son iguales que una recién dibujada; y ni la vista ni el foco se mueven.
async function repainted(page, url) {
  // En una pantalla estrecha se desplaza la página, no el tablero.
  await page.send('Emulation.setDeviceMetricsOverride', { ...SIZES[0], deviceScaleFactor: 1, mobile: false });
  await page.go(url);
  return page.run(`(async () => {
    savePrefs = () => {};
    events.onmessage = null;
    Object.assign(prefs, { board: 'demo-web', view: {}, groupBy: {}, folded: [] });
    await load();
    const problems = [];
    const nodes = () => [...document.querySelectorAll('#columns .card')];
    const plain = (node) => { const copy = node.cloneNode(true); copy.classList.remove('enter', 'celebrate'); copy.style.containIntrinsicHeight = ''; if (!copy.getAttribute('style')) copy.removeAttribute('style'); return copy.outerHTML; };
    const check = (name) => {
      for (const node of nodes()) {
        const card = board.cards.find((c) => c.id === node.dataset.id);
        const fresh = plain(drawCard(cardLook(card, board.cards.filter((c) => c.parent === card.id))));
        if (plain(node) !== fresh) return problems.push('una tarjeta se queda anticuada al cambiar ' + name + ': ' + card.id);
      }
    };
    const some = (find) => board.cards.find((c) => cardNode(c.id) && find(c));
    const changes = {
      'el idioma': () => { lang = prefs.lang = lang === 'es' ? 'en' : 'es'; },
      'el nombre de quien la lleva': () => { me.name = 'Otro Nombre'; },
      'el color de otra persona': () => { for (const p of Object.values(board.people)) p.color = '#123456'; },
      'el título de su épica': () => { for (const e of board.epics) e.title += '!'; },
      'el color de su épica': () => { for (const e of board.epics) e.color = '#345678'; },
      'el catálogo de tipos': () => { board.catalogs.types.reverse(); },
      'su columna de hechas': () => { const done = board.columns.find((c) => c.role === 'done'); done.role = ''; board.columns[0].role = 'done'; },
      'aquello de lo que depende': () => { const [a, b] = nodes().map((n) => board.cards.find((c) => c.id === n.dataset.id)); a.dependsOn = [b.id]; b.column = b.column === board.columns[0].id ? board.columns[1].id : board.columns[0].id; },
      'una subtarea': () => { const [a, b] = nodes().slice(2).map((n) => board.cards.find((c) => c.id === n.dataset.id)); a.parent = b.id; a.column = board.columns[0].id; },
      'el permiso': () => { hooks.prueba = { locked: () => 'No' }; board.extensions.prueba = {}; },
      'lo que añade una extensión': () => { hooks.prueba = { badges: (c) => [{ text: c.id }], blocked: () => 'Otro motivo', highlight: () => ({ color: '#ff0000', seconds: 5, title: 'x' }) }; some(() => true).blocked = 'Algo'; },
      'el agrupado': () => { prefs.groupBy['*'] = 'group'; },
      'la vista': () => { delete hooks.prueba; delete board.extensions.prueba; prefs.view[board.id] = board.epics.find((e) => board.cards.some((c) => c.epic === e.id && !c.archived)).id; },
    };
    for (const [name, change] of Object.entries(changes)) { change(); render(); if (!nodes().length) problems.push('sin tarjetas al cambiar ' + name); check(name); }
    prefs.view = {};
    prefs.groupBy = {};
    // Con muchas, para que la vista pueda moverse.
    board.cards.push(...Array.from({ length: 300 }, (_, i) => ({ ...structuredClone(board.cards[i % 5]), id: 'T-' + (1000 + i), order: 1000 + i })));
    render();
    const [first, ...rest] = nodes();
    board.cards.find((c) => c.id === first.dataset.id).title = 'Cambiada';
    const scroller = $('scroller');
    scroller.scrollTop = 2000;
    await new Promise((ok) => setTimeout(ok, 300));
    const top = scroller.scrollTop;
    const last = rest.at(-1);
    last.querySelector('.title').focus({ preventScroll: true });
    render();
    if (first.isConnected || cardNode(first.dataset.id).querySelector('.title').textContent !== 'Cambiada') problems.push('la tarjeta que cambia no se repinta');
    if (rest.some((n) => !n.isConnected)) problems.push('se rehacen tarjetas que no han cambiado');
    if (top < 1000 || scroller.scrollTop !== top) problems.push('la vista se mueve al repintar: de ' + top + ' a ' + scroller.scrollTop);
    if (document.activeElement !== last.querySelector('.title')) problems.push('el foco se pierde al repintar');
    // Lo que hace una que se ha quedado es con la tarjeta de ahora, no con la versión con la que se dibujó.
    board = { ...board, cards: structuredClone(board.cards) };
    render();
    let used = null;
    moveCard = (card) => { used = card; };
    last.querySelector('.title').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }));
    last.querySelector('.title').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }));
    if (!board.cards.includes(used)) problems.push('una tarjeta que se queda actúa con la versión vieja');
    return problems;
  })()`);
}

// Lo escrito no se pierde sin preguntar: ni al cerrar, ni al elegir otra cosa en el mismo diálogo, ni con un cambio que llega de fuera.
async function unsaved(page, url) {
  const problems = [];
  const check = (ok, text) => { if (!ok) problems.push(text); };
  const asks = async () => { await wait(150); return page.run("$('askDialog').open"); };
  const answer = async (button) => { await page.run(`$('${button}').click()`); await wait(150); };
  await page.go(url);
  await page.run(`(async () => {
    savePrefs = () => {};
    Object.assign(prefs, { board: 'demo-web', view: {} });
    await load();
    // Los cambios de fuera se piden aquí, y no cuando avise el servidor: así se sabe cuándo han llegado.
    events.onmessage = null;
    await api('PUT', boardUrl('/extensions'), { git: {}, hours: {}, github: { repo: 'acme/web' } });
    // Una con ajustes de varios tipos, sin depender de las columnas que pide la de Azure.
    window.realApi = api;
    api = async (method, address, body) => {
      const found = await realApi(method, address, body);
      if (address === '/api/extensions') found.extensions.find((x) => x.name === 'git').settings = { base: { type: 'text' }, ramas: { type: 'list' }, corto: { type: 'boolean' } };
      return found;
    };
    await load();
    window.field = (name) => [...document.querySelectorAll('#extBody label')].find((x) => x.textContent.startsWith(name))?.querySelector('input, textarea');
    window.pick = (name) => [...document.querySelectorAll('#extList button')].find((b) => b.textContent.startsWith(aboutExtension(catalog[name]).title)).click();
  })()`);

  await page.run("openCard('T-2').then(() => { $('cardForm').title.value = 'A medias'; })");
  for (let i = 0; i < 10; i++) { await page.key('Escape', 27); await wait(100); }
  await wait(300);
  check(await page.run("$('cardDialog').open && $('cardForm').title.value === 'A medias'"), 'varios Escape seguidos cierran una tarjeta con cambios sin guardar');
  await page.run("for (const dialog of [...stack].reverse()) { snapshots.delete(dialog); dialog.close(); }");

  await page.run("document.querySelector('#extHeader button.chip, #extHeader .chip').click()");
  await wait(300);
  await page.key('Escape', 27);
  check(!await page.run("$('viewDialog').open || $('askDialog').open"), 'la jornada pregunta al cerrarla sin haber cambiado nada');
  await page.run("document.querySelector('#extHeader button.chip, #extHeader .chip').click()");
  await wait(300);
  await page.run("{ const i = document.querySelector('#viewBody input[type=time]'); i.value = '06:15'; i.focus(); }");
  await page.key('Escape', 27);
  check(await asks(), 'la jornada se cierra sin preguntar y se pierde lo cambiado');
  await answer('askCancel');
  check(await page.run("$('viewDialog').open && document.querySelector('#viewBody input[type=time]').value === '06:15'"), 'al quedarse en la jornada se pierde lo cambiado');
  await page.key('Escape', 27);
  await asks();
  await answer('askOk');

  await page.run("openEpics('E-1'); $('epicForm').title.value = 'A medias'; $('epicForm').id.value = 'E-2'; $('epicForm').id.dispatchEvent(new Event('change'))");
  check(await asks(), 'elegir otra épica pierde lo escrito sin preguntar');
  await answer('askCancel');
  check(await page.run("$('epicForm').id.value === 'E-1' && $('epicForm').title.value === 'A medias'"), 'al quedarse en la épica se pierde lo escrito, o el desplegable enseña otra');
  await page.run("$('epicForm').title.value = editingEpic.title; $('epicForm').id.value = 'E-2'; $('epicForm').id.dispatchEvent(new Event('change'))");
  check(!await asks() && await page.run("editingEpic.id === 'E-2'"), 'elegir otra épica sin haber escrito nada pregunta, o no la enseña');
  await page.run("$('epicsDialog').close()");

  // En el propio tablero: el nombre de una columna y el alta rápida, a medio escribir cuando otra persona cambia una tarjeta.
  const type = (text) => page.send('Input.insertText', { text });
  const outside = () => page.run("(async () => { const c = board.cards[0]; await api('PATCH', boardUrl('/cards/' + c.id), { title: c.title + '!', version: c.version }); await load(); })()");
  const nameNow = () => page.run("api('GET', boardUrl()).then((x) => x.board.columns[0].name)");
  const rename = "document.querySelector('.col-head .name').dispatchEvent(new MouseEvent('dblclick'))";
  const [before, card] = [await nameNow(), await page.run('board.cards[0].title')];
  await page.run(rename);
  await type('Pendi');
  await outside();
  await wait(150);
  check(await nameNow() === before, 'un cambio de fuera guarda a medias el nombre de una columna');
  await type('entes');
  check(await page.run("document.activeElement.value") === 'Pendientes', 'un cambio de fuera borra el nombre a medio escribir de una columna, o le quita el foco');
  await page.key('Enter', 13);
  await wait(300);
  check(await nameNow() === 'Pendientes', 'Intro no guarda el nombre de una columna');
  await page.run('load()');
  await page.run(rename);
  await type('Otro');
  await page.key('Escape', 27);
  await wait(150);
  check(await nameNow() === 'Pendientes' && !await page.run("document.querySelector('.col-head input')"), 'Escape guarda el nombre de una columna, o deja el campo abierto');
  await page.run(rename);
  await type(before);
  await page.run("$('newCardBtn').focus()");
  await wait(300);
  check(await nameNow() === before, 'salir del campo no guarda el nombre de una columna');
  await page.run('load()');
  await page.run("document.querySelector('.quick').click()");
  await type('Comprar tornillos');
  await page.run('document.activeElement.setSelectionRange(8, 8)');
  await outside();
  await type('diez ');
  check(await page.run("document.querySelector('.quick-form input')?.value") === 'Comprar diez tornillos', 'un cambio de fuera mueve el cursor del alta rápida, o la cierra');
  await page.run("$('newCardBtn').focus()");
  await outside();
  check(await page.run("document.querySelector('.quick-form input')?.value === 'Comprar diez tornillos' && document.activeElement === $('newCardBtn')"), 'un cambio de fuera borra el alta rápida que no tiene el foco, o se lo da');
  await page.run("document.querySelector('.quick-form input')?.focus()");
  await page.key('Escape', 27);
  check(await page.run("!document.querySelector('.quick-form') && document.activeElement.matches('.quick')"), 'Escape no cierra el alta rápida, o se pierde el foco');
  check(await page.run('board.cards[0].title') === `${card}!!!`, 'los cambios de fuera de esta prueba no han llegado');

  // Un ajuste a medio escribir, y llega un cambio de una tarjeta.
  await page.run("openExtensions('git'); field('base').focus()");
  await type('develop');
  await outside();
  check(await page.run("field('base').value === 'develop' && document.activeElement === field('base')"), 'un cambio de una tarjeta borra el ajuste a medio escribir, o le quita el foco');
  await type('-2');
  check(await page.run("field('base').value") === 'develop-2', 'tras un cambio de fuera, el cursor no sigue donde estaba');
  // Otra persona cambia otro ajuste de la misma: se dice y, al guardar, quedan los dos.
  await page.run("(async () => { await api('PUT', boardUrl('/extensions'), { ...board.extensions, git: { corto: true } }); await load(); })()");
  check(await page.run("Boolean($('extNote'))"), 'no se avisa de que otra persona ha cambiado los mismos ajustes');
  await page.run("{ const save = field('base').form.querySelector('[type=submit]'); save.focus(); save.click(); }");
  await wait(600);
  check(await page.run("JSON.stringify(board.extensions.git)") === '{"corto":true,"base":"develop-2"}', `guardar unos ajustes pisa lo que ha cambiado otra persona: ${await page.run('JSON.stringify(board.extensions.git)')}`);
  check(await page.run("!isDirty($('extDialog')) && !$('extNote') && field('corto').checked"), 'después de guardar, la ficha no enseña lo guardado');
  check(await page.run("document.activeElement === field('base').form.querySelector('[type=submit]')"), 'al guardar los ajustes se pierde el foco');
  // Lo que no se puede guardar sigue a medio escribir.
  await page.run("field(TEXTS[lang].xJson).value = '{'; field('base').form.requestSubmit()");
  check(await page.run("isDirty($('extDialog'))"), 'un JSON que no vale se da por guardado');
  await page.run("pick('hours')");
  check(await asks(), 'elegir otra extensión pierde lo escrito sin preguntar');
  await answer('askOk');
  check(await page.run("extSelected === 'hours' && !isDirty($('extDialog'))"), 'al descartar lo escrito no se enseña la otra extensión');
  // En la de GitHub hay dos formularios: mandar uno no se lleva lo escrito en el otro.
  await page.run("(async () => { pick('github'); await new Promise((ok) => setTimeout(ok, 100)); field(TEXTS[lang].xJson).form.querySelector('input[type=checkbox]').click(); $('extBody').querySelector('form').requestSubmit(); await new Promise((ok) => setTimeout(ok, 600)); await load(); })()");
  check(await page.run("field(TEXTS[lang].xJson)?.form.querySelector('input[type=checkbox]').checked && !$('extNote')"), 'elegir el repositorio de GitHub pierde el ajuste a medio poner, o avisa de un cambio que ha hecho la misma persona');
  // Otra persona la quita del tablero: ya no hay nada que guardar.
  await page.run("(async () => { await api('PUT', boardUrl('/extensions'), { git: {}, hours: {} }); await load(); })()");
  check(await page.run("Boolean($('extNote')) && field(TEXTS[lang].xJson)?.form.querySelector('[type=submit]').disabled"), 'se puede guardar en una extensión que otra persona ha quitado, y volver a ponerla sin querer');
  await page.run("{ const see = $('extNote')?.querySelector('button'); see?.focus(); see?.click(); }");
  check(await page.run("!isDirty($('extDialog')) && !$('extBody').querySelector('form') && $('extBody').contains(document.activeElement)"), 'al ver lo de ahora, la ficha no se repinta o se pierde el foco');
  return problems;
}

// Cada tablero recuerda sus filtros, también al volver a cargar, y nunca se filtra por algo que no se vea.
async function ownFilters(page, url) {
  const problems = [];
  const check = (ok, text) => { if (!ok) problems.push(text); };
  const shows = (type) => page.run(`$('fType').value === '${type}' && $('clearBtn').hidden === ${!type}`);
  const go = (id) => page.run(`(async () => { prefs.board = '${id}'; savePrefs(); await refresh(); await savingPrefs; })()`);
  // Quien viene de una versión anterior trae un filtro para todos.
  await page.go(url);
  await page.run("api('PATCH', '/api/prefs', { prefs: { board: 'demo-web', filters: { type: 'error' } } })");
  await page.go(url);
  check(await shows('error'), 'al actualizar se pierden los filtros que había puestos');
  const other = await page.run("boards.find((b) => b.id !== 'demo-web').id");
  await go(other);
  check(await shows(''), 'los filtros de un tablero se quedan puestos en otro');
  await page.run("{ $('fText').value = 'zzz'; $('fText').dispatchEvent(new Event('input')); }");
  await wait(300);
  await go('demo-web');
  check(await shows('error') && await page.run("$('fText').value === ''"), 'al volver a un tablero no están sus filtros, o están los de otro');
  await go(other);
  await page.go(url);
  check(await page.run("board.id !== 'demo-web' && $('fText').value === 'zzz' && !$('clearBtn').hidden"), 'los filtros de un tablero se pierden al volver a cargar');
  // Se quita del tablero el tipo por el que se filtra.
  await go('demo-web');
  const types = await page.run('board.catalogs.types');
  await page.run("(async () => { await api('PUT', boardUrl('/catalogs'), { types: board.catalogs.types.filter((x) => x !== 'error'), rename: { types: { error: '' } } }); await load(); })()");
  check(await shows('error') && await page.run("!document.querySelector('.card')"), 'se filtra por un tipo que ya no está, y no se ve por cuál');
  await page.run(`(async () => { clearFilters(); await api('PUT', boardUrl('/catalogs'), { types: ${JSON.stringify(types)} }); await api('PATCH', '/api/prefs', { prefs: { ['filters:' + '${other}']: null } }); })()`);
  return problems;
}

// Siete pestañas del mismo navegador, que solo deja seis conexiones a la vez con la misma dirección: todas cargan, guardan y se enteran de lo
// que cambian las demás, también al cerrar la primera. Y si no llega respuesta, se dice.
async function manyTabs(first, url, debug) {
  const problems = [];
  const soon = (promise, ms = 8000) => Promise.race([promise.then(() => true), wait(ms).then(() => false)]);
  const tabs = [first];
  while (tabs.length < 7) tabs.push(await openTab(debug, first.context));
  for (const [i, tab] of tabs.entries()) if (!await soon(tab.go(url))) return [`la pestaña ${i + 1} del mismo navegador no llega a cargar`];
  // A la vista en todas: con el tablero de la demo y lo que haya creado la prueba.
  const seen = async (list, title) => {
    const missing = [];
    await Promise.all(list.map(async (tab) => { if (!await soon((async () => { while (!await tab.run(`board.cards.some((c) => c.title === '${title}')`)) await wait(50); })(), 4000)) missing.push(tabs.indexOf(tab) + 1); }));
    return missing.sort();
  };
  const create = (tab, title) => tab.run(`api('POST', '/api/boards/demo-web/cards', { title: '${title}', column: board.columns[0].id })`);
  await Promise.all(tabs.map((tab) => tab.run("prefs.board = 'demo-web'; load()")));
  if (!await soon(create(tabs.at(-1), 'Desde la séptima'))) return ['con siete pestañas, guardar se queda esperando'];
  let missing = await seen(tabs, 'Desde la séptima');
  if (missing.length) problems.push(`con siete pestañas, no se enteran de los cambios de las demás: ${missing.join(', ')}`);
  await first.send('Page.close');
  await create(tabs[1], 'Sin la primera');
  missing = await seen(tabs.slice(1), 'Sin la primera');
  if (missing.length) problems.push(`al cerrar la primera pestaña, dejan de enterarse de los cambios: ${missing.join(', ')}`);
  // El servidor no contesta a lo que se guarda: se dice, y lo escrito vuelve a su sitio.
  const last = tabs.at(-1);
  await last.send('Fetch.enable', { patterns: [{ urlPattern: '*/cards' }] });
  await last.run("patience = 300; document.querySelector('.quick').click()");
  await last.send('Input.insertText', { text: 'Sin respuesta' });
  await last.run("document.querySelector('.quick-form').requestSubmit()");
  await wait(800);
  if (!await last.run("[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes(TEXTS[lang].notSaved))")) problems.push('si no llega respuesta al guardar, no se dice');
  if (await last.run("document.querySelector('.quick-form input')?.value") !== 'Sin respuesta') problems.push('si no llega respuesta, se pierde lo escrito en el alta rápida');
  return problems;
}

// Conexión con el navegador por su protocolo de depuración, con el WebSocket de Node.
async function connect(url, onEvent = () => {}) {
  const socket = new WebSocket(url);
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  const pending = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method) return onEvent(method, params);
    const [ok, no] = pending.get(id);
    pending.delete(id);
    if (error) no(new Error(error.message)); else ok(result);
  };
  return (method, params = {}) => new Promise((ok, no) => { pending.set(++last, [ok, no]); socket.send(JSON.stringify({ id: last, method, params })); });
}

// Una pestaña como si fuera de otro navegador, con lo suyo guardado aparte, o del mismo que otra si se da su context.
async function openTab(debug, context) {
  const browser = await connect((await (await fetch(`${debug}/json/version`)).json()).webSocketDebuggerUrl);
  const browserContextId = context ?? (await browser('Target.createBrowserContext')).browserContextId;
  const { targetId } = await browser('Target.createTarget', { url: 'about:blank', browserContextId });
  const page = { errors: [], context: browserContextId };
  let loaded = () => {};
  page.send = await connect(`${debug.replace('http', 'ws')}/devtools/page/${targetId}`, (method, params) => {
    if (method === 'Page.loadEventFired') loaded();
    // La página solo dice que Atalaya no contesta: por qué, lo sabe el navegador. Sin nada aquí, pasaron los 30 segundos.
    if (method === 'Log.entryAdded' && params.entry.source === 'network') page.lost = `${params.entry.text} ${params.entry.url}`;
    // El aviso de cambios sin guardar al recargar.
    if (method === 'Page.javascriptDialogOpening') page.send('Page.handleJavaScriptDialog', { accept: true });
    if (method === 'Runtime.exceptionThrown') page.errors.push(params.exceptionDetails.exception?.description?.split('\n')[0] ?? params.exceptionDetails.text);
  });
  page.run = async (expression) => {
    const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error([exceptionDetails.exception?.description ?? exceptionDetails.text, page.lost, expression.slice(0, 300)].filter(Boolean).join('\n'));
    return result.value;
  };
  page.go = async (url) => {
    // Ir a otro apartado de la misma página no la carga de nuevo: se sale antes de ella.
    if (url.includes('#')) await page.go('about:blank');
    const done = new Promise((ok) => { loaded = ok; });
    page.lost = '';
    await page.send('Page.navigate', { url });
    await done;
    // Que sea ya esa página (el aviso de carga puede ser el de la anterior) y, si lleva un tablero, también el de la demo de la web, que esté pintado.
    const ready = `location.href.split('#')[0] === ${JSON.stringify(new URL(url).href.split('#')[0])} && document.readyState === 'complete'
      && (!document.getElementById('columns') || (typeof board === 'object' && Boolean(board) && Boolean(document.querySelector('#columns > *'))))`;
    for (let i = 0; i < 100 && !(await page.run(ready)); i++) await wait(50);
  };
  page.key = async (key, code) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code }); };
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  // Todas las pestañas se comportan como la que está delante: sin esto no enseñan el foco.
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  return page;
}

// audit la usan también prerelease/browsers.js y android.js, en los demás navegadores; openTab, store/pictures.js.
module.exports = { audit, serveWeb, openTab };

if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 2; });
