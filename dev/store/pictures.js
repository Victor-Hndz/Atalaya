#!/usr/bin/env node
'use strict';
// Las imágenes de Microsoft Store, hechas con el Edge o el Chrome de este equipo.
//
//   node dev/store/pictures.js --icons     los iconos del paquete, en dev/store/icons: van en git, porque la CI los necesita
//   node dev/store/pictures.js             la ficha, en dist/listing: capturas, imágenes y una página con cada texto listo para copiar
//
// Las capturas salen de la Atalaya de esta carpeta con el tablero de listing.js: se repiten con cada versión y no van en git.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { findBrowser } = require('../../app/browser.js');
const { createServer } = require('../../core/server.js');
const { tower: watchtower } = require('../../web/drawings.js');
const { openTab } = require('../a11y.js');
const { fakeHome, fillData } = require('../sample.js');
const { version } = require('../../package.json');
const identity = require('./identity.json');
const { CHOICES, LISTINGS, SHOTS, SUBMISSION, historyOf, sampleBoard } = require('./listing.js');

const root = path.join(__dirname, '..', '..');
const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));
const LOGO = fs.readFileSync(path.join(root, 'app', 'atalaya.svg'), 'utf8').match(/ d="([^"]+)"/)?.[1];
const FIRE = '#b43a07', FIRE_NIGHT = '#ffab45';

/** @param {(tab: () => Promise<any>) => Promise<void>} work */
async function withBrowser(work) {
  const program = findBrowser();
  if (!program) throw new Error('No encuentro Edge ni Chrome.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-store-'));
  const browser = spawn(program, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; !fs.existsSync(portFile); i++) { if (i > 300) throw new Error('El navegador no arranca.'); await wait(100); }
    const debug = `http://127.0.0.1:${fs.readFileSync(portFile, 'utf8').split('\n')[0]}`;
    await work(() => openTab(debug));
  } finally {
    browser.kill();
    await wait(500);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows puede tardar en soltarla. */ }
  }
}

/** @param {any} page @param {string} file */
async function shoot(page, file) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

// Un dibujo a su tamaño exacto, sin fondo.
/** @param {any} page @param {string} svg @param {{ width: number, height: number, file: string }} to */
async function draw(page, svg, { width, height, file }) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  await page.run(`document.body.style.margin = 0; document.body.innerHTML = ${JSON.stringify(svg)}; new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  await shoot(page, file);
}

// La torre sola, para ponerla sobre el fondo de Windows, o blanca sobre una placa naranja, que se ve igual sobre cualquier fondo.
const tower = (/** @type {number} */ size, /** @type {string} */ color) => `<svg xmlns="http://www.w3.org/2000/svg" style="display:block" width="${size}" height="${size}" viewBox="2 2 28 28"><path fill="${color}" fill-rule="evenodd" d="${LOGO}"/></svg>`;
const plate = (/** @type {number} */ size, /** @type {number} */ corner = 0) => `<svg xmlns="http://www.w3.org/2000/svg" style="display:block" width="${size}" height="${size}" viewBox="0 0 32 32"><rect width="32" height="32" rx="${corner}" fill="${FIRE}"/><path transform="translate(16 16) scale(.62) translate(-16 -16)" fill="#fff" fill-rule="evenodd" d="${LOGO}"/></svg>`;

// Con estos nombres elige Windows el tamaño y el tema. «unplated» es el de la barra de tareas oscura, y «lightunplated», el de la clara.
async function icons() {
  const out = path.join(__dirname, 'icons');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out);
  /** @type {Record<string, (size: number) => string>} */
  const list = {};
  for (const scale of [100, 200, 400]) {
    for (const base of [50, 150]) list[`${base}.scale-${scale} ${base * scale / 100}`] = (size) => plate(size);
    list[`44.scale-${scale} ${44 * scale / 100}`] = (size) => plate(size, 6);
  }
  for (const size of [16, 24, 32, 48, 256]) {
    list[`44.targetsize-${size} ${size}`] = (px) => plate(px, 6);
    list[`44.targetsize-${size}_altform-unplated ${size}`] = (px) => tower(px, FIRE_NIGHT);
    list[`44.targetsize-${size}_altform-lightunplated ${size}`] = (px) => tower(px, FIRE);
  }
  await withBrowser(async (tab) => {
    const page = await tab();
    for (const [key, make] of Object.entries(list)) {
      const [name, px] = key.split(' ');
      await draw(page, make(Number(px)), { width: Number(px), height: Number(px), file: path.join(out, `${name}.png`) });
    }
  });
  console.log(`${Object.keys(list).length} iconos en ${out}`);
}

// Las torres de la web, de día. Las medidas van en 1600 de ancho; el tercio de abajo queda sin nada importante, porque la Store escribe encima.
// Filas de olivos en la ladera de delante, para que no sea una mancha lisa.
const olives = (/** @type {number} */ top, /** @type {number} */ bottom) => {
  let all = '';
  for (let y = top, size = 9; y < bottom; y += size * 3.4, size *= 1.16) for (let x = size; x < 1600; x += size * 5.2) all += `<ellipse cx="${x.toFixed(1)}" cy="${(y + Math.sin(x / 150) * 9).toFixed(1)}" rx="${size.toFixed(1)}" ry="${(size * .8).toFixed(1)}"/>`;
  return `<g fill="#4d7146">${all}</g>`;
};

/** @param {{ width: number, height: number, tall: number, base: number, scale: number, smoke: number, title?: number }} size */
function scene({ width, height, tall, base, scale, smoke, title }) {
  const hill = (/** @type {string} */ name, /** @type {number} */ y, /** @type {string} */ curve) => `<path class="${name}" transform="translate(0 ${y})" d="${curve}V${tall}H0Z"/>`;
  const font = fs.readFileSync(path.join(root, 'web', 'fonts', fs.readdirSync(path.join(root, 'web', 'fonts')).find((f) => /rokkitt.*woff2$/i.test(f)) ?? '')).toString('base64');
  return `<style>@font-face { font-family: Rokkitt; src: url(data:font/woff2;base64,${font}); font-weight: 750; }
.far { fill: #a9c0b8 } .middle { fill: #87a487 } .close { fill: #64865a } .front { fill: #3f5f3a } .stone { fill: #ecd9a6 } .shade { fill: #d2b878 } .hole { fill: #35382c }
.joint { fill: none; stroke: #a38a50; stroke-width: 3 } .ladder { fill: none; stroke: #35382c; stroke-width: 3.5 } .smoke { fill: #fff; opacity: .92 } .fire { fill: none }</style>
<svg xmlns="http://www.w3.org/2000/svg" style="display:block" width="${width}" height="${height}" viewBox="0 0 1600 ${tall}">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe4ee"/><stop offset=".7" stop-color="#eef3ea"/></linearGradient></defs>
<rect width="1600" height="${tall}" fill="url(#sky)"/>
${hill('far', base - 200, 'M0 44C200 0 380 32 560 -2S900 -28 1100 6S1450 -42 1600 -26')}
${watchtower(1490, base - 206, scale * .16)}${watchtower(180, base - 172, scale * .13)}
${hill('middle', base - 120, 'M0 48C220 0 420 52 640 12S1000 28 1200 -6S1500 8 1600 -26')}
${watchtower(420, base - 78, scale * .3, { near: true })}
${hill('close', base - 50, 'M0 40C240 34 520 60 820 18S1300 -4 1600 -10')}
${watchtower(1240, base - 24, scale * .42, { near: true })}
${hill('front', base - 20, 'M0 70C300 64 480 40 700 12S960 0 1100 18S1400 70 1600 64')}
${olives(base + 95, tall)}
${watchtower(800, base, scale, { near: true, smoke })}
${title ? `<path transform="translate(${800 - title * 1.05} ${title * .9}) scale(${title * .066})" fill="${FIRE}" fill-rule="evenodd" d="${LOGO}"/><text x="800" y="${title * 4}" text-anchor="middle" font-family="Rokkitt" font-weight="750" font-size="${title}" fill="#1d2a20">${identity.title}</text>` : ''}
</svg>`;
}

// Atalaya con el tablero de la ficha, en un equipo de mentira.
/** @param {string} folder @param {string} lang */
async function startBoard(folder, lang) {
  const dataDir = path.join(folder, 'datos');
  fillData(dataDir, { user: { id: 'ana', name: 'Ana', color: '#2f6fde' }, boards: [sampleBoard(lang)], history: historyOf, prefs: { lang, theme: 'light', board: 'ficha' } });
  const server = createServer(dataDir, { ...fakeHome(folder), services: { places: async () => [] } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`;
  // Unos cuantos cambios de verdad, para el historial.
  const call = async (/** @type {string} */ id, /** @type {object} */ body) => {
    const { board } = await (await fetch(`${url}api/boards/ficha`)).json();
    const res = await fetch(`${url}api/boards/ficha/cards/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, version: board.cards.find((/** @type {any} */ c) => c.id === id).version }) });
    if (!res.ok) throw new Error(`${id}: ${res.status} ${await res.text()}`);
  };
  await call('T-1', { priority: 'high' });
  await call('T-4', { size: 'M' });
  await call('T-9', { column: 'doing' });
  await call('T-9', { column: 'review' });
  await call('T-3', { owners: ['eva', 'ana', 'luis'] });
  await call('T-1', { priority: 'medium' });
  await call('T-6', { priority: 'high' });
  await call('T-2', { priority: 'medium' });
  // Repartidos entre las personas y las horas, que aquí se han hecho todos a la vez.
  const file = path.join(dataDir, 'boards', 'ficha.history.jsonl');
  const entries = fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  /** @type {[string, number, number, number][]} */
  const who = [['ana', 3, 10, 12], ['luis', 3, 16, 40], ['luis', 2, 9, 5], ['eva', 2, 12, 31], ['ana', 2, 17, 3], ['eva', 1, 9, 48], ['luis', 1, 11, 20], ['ana', 1, 16, 15]];
  const when = (/** @type {number} */ days, /** @type {number} */ hour, /** @type {number} */ minute) => { const d = new Date(); d.setDate(d.getDate() - days); d.setHours(hour, minute); return d.toISOString(); };
  fs.writeFileSync(file, entries.map((entry, i) => `${JSON.stringify({ ...entry, by: who[i][0], at: when(who[i][1], who[i][2], who[i][3]), ...(i === entries.length - 1 ? { via: 'mcp' } : {}) })}\n`).join(''));
  return { url, close: () => { server.close(); server.closeAllConnections(); } };
}

// La página con todo, en el orden de Partner Center: cada texto con su botón de copiar y cada imagen con su sitio.
function sheet() {
  const text = (/** @type {string} */ s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  const copy = (/** @type {string} */ label, /** @type {string} */ value) => `<div class="field"><div class="head"><b>${text(label)}</b> <small>${value.length} letras</small> <button type="button" aria-label="Copiar: ${text(label)}">Copiar</button></div><pre>${text(value)}</pre></div>`;
  const choose = (/** @type {string} */ name) => `<dl>${CHOICES[name].map(([what, answer]) => `<dt>${text(what)}</dt><dd>${text(answer)}</dd>`).join('')}</dl>`;
  const picture = (/** @type {string} */ file, /** @type {string} */ label) => `<figure><a href="${file}"><img src="${file}" alt="" loading="lazy"></a><figcaption>${text(label)}<br><code>${file}</code></figcaption></figure>`;
  const parts = {
    'Precios y disponibilidad': choose('Precios y disponibilidad'),
    Propiedades: choose('Propiedades') + copy('URL de la política de privacidad', SUBMISSION.privacy) + copy('Sitio web', SUBMISSION.website) + copy('Contacto de soporte', SUBMISSION.support),
    'Clasificación por edades': choose('Clasificación por edades'),
    Paquetes: choose('Paquetes'),
    ...Object.fromEntries(Object.entries(LISTINGS).map(([lang, l]) => [`Ficha en ${l.lang}`, [
      copy('Nombre del producto', l.name), copy('Descripción', l.description), copy('Descripción breve', l.short),
      '<h3>Características, una en cada casilla</h3>', ...l.features.map((x, i) => copy(`Característica ${i + 1}`, x)),
      '<h3>Capturas de escritorio, en este orden</h3>', ...SHOTS.map((s, i) => `<div class="shot">${picture(`${lang}/${i + 1}-${s.name}.png`, `Captura ${i + 1}`)}${copy(`Texto de la captura ${i + 1}`, s[/** @type {'es' | 'en'} */ (lang)])}</div>`),
      '<h3>Logotipos, los mismos en los dos idiomas</h3><div class="logos">', picture('logos/1x1-icono-300.png', 'Icono de la aplicación 1:1, 300 × 300'), picture('logos/2x3-poster-1440x2160.png', 'Póster 2:3'), picture('logos/1x1-caja-2160.png', 'Imagen de caja 1:1'), picture('logos/16x9-portada-3840x2160.png', 'Imagen destacada 16:9 (Super hero art)'), '</div>',
      '<h3>Términos de búsqueda, uno en cada casilla</h3>', ...l.terms.map((x, i) => copy(`Término ${i + 1}`, x)),
      copy('Copyright y marcas', SUBMISSION.copyright), copy('Términos de licencia adicionales', SUBMISSION.license),
      '<p>«Novedades de esta versión» se queda vacío la primera vez.</p>',
    ].join('')])),
    'Opciones de envío': choose('Opciones de envío') + copy('Por qué necesita runFullTrust', SUBMISSION.runFullTrust) + copy('Notas para la certificación', SUBMISSION.notes),
  };
  const id = (/** @type {number} */ i) => `p${i + 1}`;
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ficha de ${text(identity.title)} ${version}</title><style>
:root { color-scheme: light dark; --line: light-dark(#d4d2ca, #3b3b40); --soft: light-dark(#f4f3ef, #222226); --main: light-dark(#4338ca, #a5b4fc) }
body { font: 16px/1.55 system-ui, sans-serif; max-width: 960px; margin: 0 auto; padding: 32px 20px 80px }
h2 { margin-top: 56px; border-top: 4px solid var(--main); padding-top: 14px } h3 { margin-top: 32px }
a { color: var(--main) } dt { font-weight: 600; margin-top: 12px } dd { margin: 2px 0 0 }
.field { border: 1px solid var(--line); border-radius: 10px; margin: 12px 0; overflow: hidden } .head { display: flex; gap: 10px; align-items: center; padding: 8px 12px; background: var(--soft) } .head small { margin-right: auto }
pre { margin: 0; padding: 12px; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit }
button { font: inherit; min-width: 96px; padding: 4px 12px; border: 1px solid var(--main); border-radius: 8px; background: none; color: var(--main); cursor: pointer }
figure { margin: 12px 0 } img { max-width: 100%; border: 1px solid var(--line); border-radius: 6px } .shot { margin-bottom: 32px } .logos { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; align-items: start }
</style></head><body>
<h1>Ficha de ${text(identity.title)} ${version}</h1>
<p>Todo lo que pide Partner Center, en su orden. Los nombres de sus apartados pueden variar un poco.</p>
<ol>${Object.keys(parts).map((name, i) => `<li><a href="#${id(i)}">${name}</a></li>`).join('')}</ol>
${Object.entries(parts).map(([name, html], i) => `<section id="${id(i)}"><h2>${i + 1}. ${name}</h2>${html}</section>`).join('\n')}
<script>
document.addEventListener('click', async ({ target }) => {
  if (target.tagName !== 'BUTTON') return;
  const pre = target.closest('.field').querySelector('pre');
  try { await navigator.clipboard.writeText(pre.textContent); } catch { getSelection().selectAllChildren(pre); document.execCommand('copy'); }
  target.textContent = 'Copiado'; setTimeout(() => { target.textContent = 'Copiar'; }, 1500);
});
</script></body></html>
`;
}

async function listing() {
  const out = path.join(root, 'dist', 'listing');
  fs.rmSync(out, { recursive: true, force: true });
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-ficha-'));
  try {
    await withBrowser(async (tab) => {
      const art = async () => {
        const page = await tab();
        fs.mkdirSync(path.join(out, 'logos'), { recursive: true });
        const file = (/** @type {string} */ name) => path.join(out, 'logos', `${name}.png`);
        await draw(page, plate(300), { width: 300, height: 300, file: file('1x1-icono-300') });
        await draw(page, scene({ width: 1440, height: 2160, tall: 2400, base: 1590, scale: 1.75, smoke: .24, title: 175 }), { width: 1440, height: 2160, file: file('2x3-poster-1440x2160') });
        await draw(page, scene({ width: 2160, height: 2160, tall: 1600, base: 1100, scale: 1.15, smoke: .2, title: 130 }), { width: 2160, height: 2160, file: file('1x1-caja-2160') });
        await draw(page, scene({ width: 3840, height: 2160, tall: 900, base: 660, scale: 1.15, smoke: .4 }), { width: 3840, height: 2160, file: file('16x9-portada-3840x2160') });
      };
      const pictures = Object.keys(LISTINGS).map(async (lang) => {
        fs.mkdirSync(path.join(out, lang), { recursive: true });
        const app = await startBoard(path.join(temp, lang), lang);
        try {
          const page = await tab();
          await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
          for (const [i, { name, theme = 'light', wide, steps }] of SHOTS.entries()) {
            // Siempre 2560 × 1440.
            await page.send('Emulation.setDeviceMetricsOverride', { width: wide ? 1600 : 1280, height: wide ? 900 : 720, deviceScaleFactor: wide ? 1.6 : 2, mobile: false });
            await page.go(app.url);
            await page.run(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); savePrefs = () => {}; events.onmessage = null; Object.assign(prefs, { theme: '${theme}', view: {}, groupBy: {}, filters: {}, folded: [] }); document.documentElement.dataset.theme = '${theme}'; await load(); ${steps} await w(300); document.activeElement?.blur(); await w(100); })()`);
            if (page.errors.length) throw new Error(`${lang}, ${name}: ${page.errors[0]}`);
            await shoot(page, path.join(out, lang, `${i + 1}-${name}.png`));
          }
        } finally {
          app.close();
        }
      });
      await Promise.all([art(), ...pictures]);
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  }
  fs.writeFileSync(path.join(out, 'index.html'), sheet());
  console.log(`${SHOTS.length} capturas por idioma y las imágenes, de la ${version}, en ${out}`);
}

module.exports = { withBrowser, shoot, draw, plate, tower };

if (require.main === module) (process.argv.includes('--icons') ? icons : listing)().catch((e) => { console.error(e.message); process.exitCode = 1; });
