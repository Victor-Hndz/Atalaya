#!/usr/bin/env node
'use strict';
// Crea la web pública (GitHub Pages) en dist/web: las páginas de web/pages en cada idioma, con la cabecera y el pie comunes, y el
// catálogo de extensiones sacado de sus extension.json y su how.<idioma>.md. Sin dependencias; la publica .github/workflows/pages.yml.
//
//   node web/build.js [--out dist/web]
//
// En una página: la primera línea es <!-- título | descripción -->; {{version}}, {{repo}}, {{filter}}, {{catalog}}, {{community}}, {{releases}}, {{land}}, {{door}} y lo
// medido (figures) se rellenan. La portada compone sus partes; en las demás, el título y la entradilla van sobre el horizonte.

const fs = require('node:fs');
const path = require('node:path');
const { version, repository, homepage } = require('../package.json');
const { textBlocks } = require('../core/page/logic.js');
const { versions, notesOf } = require('../app/releases.js');
const { touchesOf } = require('../app/touches.js');
const { land, ridge, door } = require('./drawings.js');

const ROOT = path.join(__dirname, '..');
const LANGS = { es: 'Español', en: 'English' };
const NAV = { index: ['Inicio', 'Home'], start: ['Empezar', 'Get started'], guide: ['Guía', 'Guide'], extensions: ['Extensiones', 'Extensions'] };
// Estas van en el pie, no en el menú.
const FOOT = { 'kanban-mcp': ['Con tu IA', 'With your AI'], 'trello-alternative': ['Frente a Trello', 'Compared with Trello'], releases: ['Novedades', 'What is new'], performance: ['Rendimiento', 'Performance'], accessibility: ['Accesibilidad', 'Accessibility'], privacy: ['Privacidad', 'Privacy'] };
const PAGES = { ...NAV, ...FOOT };
const LOCALES = { es: 'es_ES', en: 'en_US' };
const T = {
  es: { skip: 'Ir al contenido', menu: 'Páginas', lang: 'Idioma', open: 'Menú', dark: 'Pasar a modo oscuro', light: 'Pasar a modo claro', up: 'Volver arriba', code: 'Código fuente', bug: 'Avisar de un fallo', license: 'Licencia MIT', needs: 'Necesita', touches: 'Qué toca', programs: 'ejecuta {0}', sites: 'se conecta a {0}', folders: 'lee o escribe {0}', inside: 'nada fuera de Atalaya', noCode: 'nada: no lleva código', ai: 'Tu IA puede usar', for: 'Para quién', program: 'el programa {0}', role: 'una columna con el rol «{0}»', ext: 'la extensión {0}', source: 'Ver su código', by: 'De {0}', how: 'Cómo se usa', version: 'Versión {0}', works: 'Atalaya {0}', since: 'Atalaya {0} o posterior', pkg: 'Paquete', print: 'Firma', reviewed: 'Revisada en el commit {0}', install: 'Instalar en Atalaya', installHelp: 'Con Atalaya abierta en este equipo, deja escrita su dirección; tú decides si se instala. Si no se abre, copia la dirección y pégala en <strong>Extensiones</strong>, <strong>Instalar otra</strong>:', show: 'Enséñame', all: 'Todas', uses: { team: 'Para trabajar en equipo', time: 'Para medir el tiempo', code: 'Para programar' }, none: 'Todavía no hay ninguna publicada. La primera puede ser la tuya.' },
  en: { skip: 'Skip to the content', menu: 'Pages', lang: 'Language', open: 'Menu', dark: 'Switch to dark mode', light: 'Switch to light mode', up: 'Back to top', code: 'Source code', bug: 'Report a problem', license: 'MIT license', needs: 'Needs', touches: 'What it touches', programs: 'runs {0}', sites: 'connects to {0}', folders: 'reads or writes {0}', inside: 'nothing outside Atalaya', noCode: 'nothing: it has no code', ai: 'Your AI can use', for: 'Who it is for', program: 'the program {0}', role: 'a column with the role "{0}"', ext: 'the {0} extension', source: 'See its code', by: 'By {0}', how: 'How it is used', version: 'Version {0}', works: 'Atalaya {0}', since: 'Atalaya {0} or later', pkg: 'Package', print: 'Signature', reviewed: 'Reviewed at commit {0}', install: 'Install in Atalaya', installHelp: 'With Atalaya open on this computer, it leaves its address written; you decide whether to install it. If it does not open, copy the address and paste it in <strong>Extensions</strong>, <strong>Install another</strong>:', show: 'Show me', all: 'All', uses: { team: 'For working as a team', time: 'For measuring time', code: 'For programming' }, none: 'None has been published yet. The first one can be yours.' },
};
const ORDER = ['share', 'hours', 'git', 'github', 'azure-prs', 'docker'];

const read = (...parts) => fs.readFileSync(path.join(__dirname, ...parts), 'utf8');
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const about = (manifest, lang) => manifest.about?.[lang] ?? manifest.about?.en ?? { title: manifest.name, text: manifest.description ?? '' };
const manifestOf = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'extensions', name, 'extension.json'), 'utf8'));
const bundled = () => fs.readdirSync(path.join(ROOT, 'extensions')).filter((n) => fs.existsSync(path.join(ROOT, 'extensions', n, 'extension.json'))).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));

// El «cómo se usa» de una extensión, el mismo texto que enseña la aplicación, como HTML.
function how(text, heading = 'h4') {
  const inline = (parts) => parts.map((p) => (p.strong ? `<strong>${inline(p.strong)}</strong>` : p.em ? `<em>${inline(p.em)}</em>` : p.code ? `<code>${escape(p.code)}</code>` : p.href ? `<a href="${escape(p.href)}">${inline(p.parts)}</a>` : escape(p.ref ?? p.text))).join('');
  const html = (blocks) => blocks.map((b) => {
    if (b.kind === 'code') return `<pre><code>${escape(b.text)}</code></pre>`;
    if (b.parts) return b.kind === 'h' ? `<${heading}>${inline(b.parts)}</${heading}>` : `<p>${inline(b.parts)}</p>`;
    return `<${b.kind}>\n${b.items.map(({ blocks: [first, ...rest] }) => `<li>${inline(first.parts)}${html(rest)}</li>`).join('\n')}\n</${b.kind}>`;
  }).join('\n');
  return html(textBlocks(text));
}

// Filtra sin JavaScript: el estilo esconde lo que no es del uso elegido (style.css).
function filter(lang) {
  const t = T[lang];
  const choice = (id, text) => `<label><input type="radio" name="use" id="use-${id}"${id === 'all' ? ' checked' : ''}> ${text}</label>`;
  return `<fieldset class="filter"><legend>${t.show}</legend>${choice('all', t.all)}${Object.entries(t.uses).map(([id, text]) => choice(id, text)).join('')}</fieldset>`;
}

// Qué toca su código (app/touches.js). En el catálogo no entra nada que haga algo sin declararlo.
function touched(touches, lang) {
  const t = T[lang];
  const parts = ['programs', 'sites', 'folders'].filter((kind) => touches[kind]).map((kind) => t[kind].replace('{0}', touches[kind].what.map((x) => (x[lang] ? escape(x[lang]) : `<code>${escape(x)}</code>`)).join(', ')));
  return parts.join('; ') || (touches.server || touches.page ? t.inside : t.noCode);
}

// La ficha de una extensión o un paquete. data es su extension.json (o lo que guarda de él community.json).
/** @param {string} lang @param {{ data: Record<string, any>, touches: Record<string, any>, usage?: string, tools?: string[], id?: string, extra?: string[][], end?: string }} item */
function sheet(lang, { data, touches, usage = '', tools = [], id = '', extra = [], end = '' }) {
  const t = T[lang];
  const { title, text, for: who } = about(data, lang);
  const titleOf = (name) => (bundled().includes(name) ? about(manifestOf(name), lang).title : name);
  const needs = [...(data.requires ?? []).map((x) => t.ext.replace('{0}', escape(titleOf(x)))), ...(data.roles ?? []).map((x) => t.role.replace('{0}', escape(x))), ...(data.programs ?? []).map((x) => t.program.replace('{0}', `<code>${escape(x)}</code>`))];
  const facts = [[t.for, who && escape(who)], [t.needs, needs.join(', ')], [t.touches, touched(touches, lang)], [t.ai, tools.map((x) => `<code>${escape(x)}</code>`).join(', ')], ...extra].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const line = [data.kind === 'package' && t.pkg, t.version.replace('{0}', data.version), t.by.replace('{0}', data.author), data.license, data.atalaya && (/^>=\S+$/.test(data.atalaya) ? t.since.replace('{0}', data.atalaya.slice(2)) : t.works.replace('{0}', data.atalaya))].filter(Boolean);
  return `<article class="ext"${id && ` id="${id}"`} data-use="${escape((data.uses ?? []).join(' '))}">
<h3>${escape(title)}</h3>
<p class="small facts">${line.map((x) => `<span>${escape(x)}</span>`).join(' ')}</p>
<p>${escape(text)}</p>
${facts && `<dl>${facts}</dl>`}
${usage && `<details><summary>${t.how}<span class="sr">: ${escape(title)}</span></summary>\n${usage}\n</details>`}
${end}
</article>`;
}

function catalog(lang) {
  const t = T[lang];
  return bundled().map((name) => {
    const data = manifestOf(name);
    const server = path.join(ROOT, 'extensions', name, 'server.js');
    return sheet(lang, {
      data, id: name, touches: touchesOf(path.join(ROOT, 'extensions', name)),
      usage: how(fs.readFileSync(path.join(ROOT, 'extensions', name, `how.${lang}.md`), 'utf8')),
      tools: ((fs.existsSync(server) && require(server).tools) || []).map((x) => x.name),
      end: `<p><a href="${repository.url}/tree/main/extensions/${name}">${t.source}<span class="sr">: ${escape(about(data, lang).title)}</span></a></p>`,
    });
  }).join('\n');
}

// Las de otras personas: community.json, que escribe y comprueba web/community.js. El enlace solo rellena la dirección en la Atalaya de
// quien lo pulsa: 6431 es el puerto de siempre.
function community(lang, list = JSON.parse(read('community.json'))) {
  const t = T[lang];
  if (!list.length) return `<p class="empty">${t.none}</p>`;
  return list.map((data) => sheet(lang, {
    data, touches: data.touches, usage: how(data.how?.[lang] ?? ''),
    extra: [[t.print, data.key && `<code>${escape(data.key.slice(0, 16))}</code>`]],
    end: `<p><a class="button" href="http://127.0.0.1:6431/#install=${encodeURIComponent(data.source)}">${t.install}<span class="sr">: ${escape(about(data, lang).title)}</span></a></p>
<p class="small">${t.installHelp} <code>${escape(data.source)}</code></p>
<p><a href="${escape(data.source)}">${t.reviewed.replace('{0}', escape(data.source.split('/tree/')[1].slice(0, 7)))}<span class="sr">: ${escape(about(data, lang).title)}</span></a></p>`,
  })).join('\n');
}

// Lo que cuenta cada versión: docs/releases (app/releases.js).
const releases = (lang) => versions().map((v) => `<h2 id="v${v}">${T[lang].version.replace('{0}', v)}</h2>\n${how(notesOf(v)[lang], 'h3')}`).join('\n');

// Lo que midió dev/bench.js. Cada gráfico es una tabla con una barra bajo cada número: se lee igual sin verla, y sin JavaScript.
const BARS = {
  es: { cards: 'Tarjetas', open: 'Abrir', live: 'Ver un cambio', save: 'Guardar', speed: 'Tiempo según las tarjetas del tablero, en ms', archived: 'Tiempo con 200 tarjetas a la vista, en ms', kept: 'Archivo', what: 'Qué recibe', size: 'Caracteres', reading: 'Texto que recibe una IA', ai: { connect: 'Al conectarse: qué puede hacer y las reglas', board: 'El tablero: columnas, épicas y cuánto llevan', search: 'La lista de sus tarjetas', full: 'Todo, con cada campo de cada tarjeta' } },
  en: { cards: 'Cards', open: 'Open', live: 'See a change', save: 'Save', speed: 'Time by the cards on the board, in ms', archived: 'Time with 200 cards in view, in ms', kept: 'Archive', what: 'What it receives', size: 'Characters', reading: 'Text that an AI receives', ai: { connect: 'On connecting: what it can do and the rules', board: 'The board: columns, epics and their progress', search: 'The list of its cards', full: 'Everything, with each field of each card' } },
};
/** @param {string} lang */
function figures(lang) {
  const t = BARS[lang];
  const bench = JSON.parse(read('benchmarks.json'));
  const n = (/** @type {number} */ value) => Math.round(value).toLocaleString(lang);
  const cell = (value, most) => `<td>${n(value)}<span class="bar" style="width:${(value / most * 100).toFixed(1)}%"></span></td>`;
  const table = (caption, heads, rows) => `<table class="bars">\n<caption>${caption}</caption>\n<thead><tr>${heads.map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead>\n<tbody>\n${rows.map(([name, values, most]) => `<tr><th scope="row">${name}</th>${values.map((v) => cell(v, most)).join('')}</tr>`).join('\n')}\n</tbody>\n</table>`;
  const slowest = Math.max(...bench.sizes.flatMap(({ open, live, save }) => [open, live, save]));
  const slowArchived = Math.max(...bench.archived.flatMap(({ open, live, save }) => [open, live, save]));
  return {
    archived: table(t.archived, [t.kept, t.open, t.live, t.save], bench.archived.map(({ archived, open, live, save }) => [n(archived), [open, live, save], slowArchived])),
    speed: table(t.speed, [t.cards, t.open, t.live, t.save], bench.sizes.map(({ cards, open, live, save }) => [n(cards), [open, live, save], slowest])),
    reading: table(t.reading, [t.what, t.size], Object.entries(t.ai).map(([key, name]) => [name, [bench.ai[key]], bench.ai.full])),
    ...Object.fromEntries(['memory', 'start', 'undo', 'replay'].map((key) => [key, n(bench[key])])),
    slowest: n(bench.sizes.at(-1).live), measured: bench.version, node: bench.node, system: escape(bench.system), cpu: escape(bench.cpu.replace(/ \d+-Core Processor$/, '')),
    date: new Date(bench.date).toLocaleDateString(lang, { dateStyle: 'long', timeZone: 'UTC' }),
  };
}

// El título y la entradilla, y debajo el horizonte.
const inner = (body) => `${body.replace(/^<h1>.*<\/h1>\n<p class="lead">.*<\/p>/, (top) => `<div class="top">\n<div>\n${top}\n</div>\n${ridge()}\n</div>\n<div class="page">`)}\n</div>`;

const ICONS = {
  moon: '<path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.2 8.2 0 1 0 20 14.2z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  lines: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
};
const icon = (name) => `<svg class="icon ${name}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// La dirección de una página, la misma en su canonical, en los idiomas y en el sitemap. La de la portada no lleva fichero.
const addressOf = (lang, page) => `${homepage}${lang}/${page === 'index' ? '' : `${page}.html`}`;
// Sin idioma conocido (x-default), la portada es la que lo elige; las demás, en inglés.
const languages = (page) => [...Object.keys(LANGS).map((l) => [l, addressOf(l, page)]), ['x-default', page === 'index' ? homepage : addressOf('en', page)]]
  .map(([l, href]) => `<link rel="alternate" hreflang="${l}" href="${href}">`).join('\n');

// Qué es Atalaya, para los buscadores. Sin valoraciones: no las hay, y Google solo enseña estrellas con ellas.
const product = (lang, description) => JSON.stringify({
  '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Atalaya Kanban', description, url: addressOf(lang, 'index'), inLanguage: Object.keys(LANGS),
  applicationCategory: 'BusinessApplication', operatingSystem: 'Windows 10, macOS 13.5, Linux', softwareVersion: version, isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' }, license: `${repository.url}/blob/main/LICENSE`, downloadUrl: `${repository.url}/releases/latest`,
  releaseNotes: addressOf(lang, 'releases'), image: `${homepage}img/social.png`, screenshot: `${homepage}img/board.${lang}.png`, sameAs: repository.url,
}).replace(/</g, '\\u003c');

function layout(lang, page, { title, description, body }) {
  const t = T[lang];
  const file = page === 'index' ? './' : `${page}.html`;
  const links = (pages) => Object.entries(pages).map(([id, names]) => `<a href="${id === 'index' ? './' : `${id}.html`}"${id === page ? ' aria-current="page"' : ''}>${names[lang === 'es' ? 0 : 1]}</a>`).join('\n');
  const other = Object.keys(LANGS).map((l) => (l === lang ? `<span aria-current="true">${LANGS[l]}</span>` : `<a href="../${l}/${file}" hreflang="${l}" lang="${l}">${LANGS[l]}</a>`)).join('\n');
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${addressOf(lang, page)}">
${languages(page)}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Atalaya Kanban">
<meta property="og:url" content="${addressOf(lang, page)}">
<meta property="og:locale" content="${LOCALES[lang]}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${homepage}img/social.png">
<meta property="og:image:alt" content="Atalaya Kanban">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="../img/logo.svg" type="image/svg+xml">
${page === 'index' ? `<script type="application/ld+json">${product(lang, description)}</script>\n` : ''}<link rel="stylesheet" href="../style.css">
<script src="../web.js"></script>
</head>
<body class="${page}" id="top">
<a class="skip" href="#content">${t.skip}</a>
<header>
<a class="brand" href="./"><img src="../img/logo.svg" alt="" width="30" height="30">Atalaya Kanban</a>
<div class="menu" id="menu" popover>
<nav aria-label="${t.menu}">
${links(NAV)}
</nav>
<div class="langs" role="group" aria-label="${t.lang}">
${other}
</div>
</div>
<button type="button" id="theme" aria-label="${t.dark}" data-dark="${t.dark}" data-light="${t.light}">${icon('moon')}${icon('sun')}</button>
<button type="button" class="open-menu" popovertarget="menu">${icon('lines')}${t.open}</button>
</header>
<main id="content">
${body}
<div class="to-top"><a href="#top" aria-label="${t.up}" title="${t.up}">${icon('up')}</a></div>
</main>
<footer>
<span>Atalaya Kanban ${version}</span>
${links(FOOT)}
<a href="${repository.url}">${t.code}</a>
<a href="${repository.url}/issues/new/choose">${t.bug}</a>
<a href="${repository.url}/blob/main/LICENSE">${t.license}</a>
</footer>
</body>
</html>
`;
}

// La demo que se prueba sin instalar nada: la página de Atalaya tal cual, con demo.js en el lugar del servidor. Se copian también las
// reglas del tablero y los ejemplos, así que siempre es la versión que se publica.
function demo(out) {
  const page = fs.readFileSync(path.join(ROOT, 'core', 'page', 'index.html'), 'utf8');
  const first = '<script src="/logic.js"></script>';
  if (!page.includes(first)) throw new Error('core/page/index.html: no encuentro dónde poner la demo');
  const { url: bugs } = require('../package.json').bugs;
  fs.mkdirSync(path.join(out, 'demo'), { recursive: true });
  for (const file of ['rules.js', 'boards.js', 'page/logic.js', 'page/icons.js', 'page/guide.js', 'page/events.js']) fs.copyFileSync(path.join(ROOT, 'core', file), path.join(out, 'demo', path.basename(file)));
  fs.copyFileSync(path.join(__dirname, 'demo.js'), path.join(out, 'demo', 'demo.js'));
  for (const lang of Object.keys(LANGS)) {
    const examples = JSON.parse(fs.readFileSync(path.join(ROOT, 'dev', 'examples', lang === 'es' ? 'demo.json' : 'demo.en.json'), 'utf8'));
    fs.writeFileSync(path.join(out, 'demo', `examples.${lang}.js`), `globalThis.AtalayaExamples = ${JSON.stringify(examples)};\n${fs.readFileSync(path.join(ROOT, 'dev', 'examples', 'yesterday.js'), 'utf8')}`);
    const data = Object.entries({ lang, version, homepage, repository: repository.url, bugs }).map(([key, value]) => `data-${key}="${escape(value)}"`).join(' ');
    const before = ['rules.js', 'boards.js', `examples.${lang}.js`].map((file) => `<script src="../../demo/${file}"></script>`);
    fs.mkdirSync(path.join(out, lang, 'demo'), { recursive: true });
    fs.writeFileSync(path.join(out, lang, 'demo', 'index.html'), page
      .replace('<html lang="es">', `<html lang="${lang}">`)
      .replace('<title>Atalaya</title>', `<title>Atalaya Kanban · demo</title>\n<meta name="robots" content="noindex">`)
      .replace(first, () => [...before, `<script src="../../demo/demo.js" ${data}></script>`, first].join('\n'))
      .replace(/<script src="\/(\w+\.js)">/g, '<script src="../../demo/$1">'));
  }
}

function build(out) {
  fs.rmSync(out, { recursive: true, force: true });
  for (const lang of Object.keys(LANGS)) {
    fs.mkdirSync(path.join(out, lang), { recursive: true });
    for (const page of Object.keys(PAGES)) {
      const text = read('pages', lang, `${page}.html`);
      const [, title, description] = /^<!-- (.+?) \| (.+?) -->/.exec(text) ?? [];
      const fill = { version, repo: repository.url, filter: () => filter(lang), catalog: () => catalog(lang), community: () => community(lang), releases: () => releases(lang), land, door, ...figures(lang) };
      const body = text.slice(text.indexOf('-->') + 3).trim().replace(/\{\{(\w+)\}\}/g, (_, key) => (typeof fill[key] === 'function' ? fill[key]() : fill[key]));
      // Las teclas que se pulsan a la vez van juntas, con un + detrás de la primera.
      const named = body.replace(/(<kbd>[^<]+<\/kbd>) ((?:<kbd>[^<]+<\/kbd> ?)+)(?<! )/g, '<span class="combo">$1<span class="plus">+</span>$2</span>');
      fs.writeFileSync(path.join(out, lang, `${page}.html`), layout(lang, page, { title, description, body: page === 'index' ? named : inner(named) }));
    }
  }
  demo(out);
  for (const folder of ['img', 'fonts']) fs.cpSync(path.join(__dirname, folder), path.join(out, folder), { recursive: true });
  for (const file of ['logo.svg', 'social.png']) fs.copyFileSync(path.join(ROOT, 'docs', 'img', file), path.join(out, 'img', file));
  for (const file of ['style.css', 'web.js']) fs.copyFileSync(path.join(__dirname, file), path.join(out, file));
  const fill = { homepage, languages: languages('index'), base: new URL(homepage).pathname };
  for (const file of ['index.html', '404.html']) fs.writeFileSync(path.join(out, file), read(file).replace(/\{\{(\w+)\}\}/g, (_, key) => fill[key]));
  // Se da de alta en Google Search Console y en Bing. Sin robots.txt: solo cuenta en la raíz del dominio, que es de GitHub.
  fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(LANGS).flatMap((l) => Object.keys(PAGES).map((page) => `<url><loc>${addressOf(l, page)}</loc></url>`)).join('\n')}\n</urlset>\n`);
  return out;
}

module.exports = { build, bundled, community, LANGS, PAGES, USES: Object.keys(T.es.uses) };

if (require.main === module) {
  const at = process.argv.indexOf('--out');
  console.log(build(path.resolve(at > 0 ? process.argv[at + 1] : path.join(ROOT, 'dist', 'web'))));
}
