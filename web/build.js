#!/usr/bin/env node
'use strict';
// Crea la web pública (GitHub Pages) en dist/web: las páginas de web/pages en cada idioma, con la cabecera y el pie comunes, y el
// catálogo de extensiones sacado de sus extension.json y su how.<idioma>.md. Sin dependencias; la publica .github/workflows/pages.yml.
//
//   node web/build.js [--out dist/web]
//
// En una página: la primera línea es <!-- título | descripción -->; {{version}}, {{repo}}, {{catalog}} y {{community}} se rellenan.

const fs = require('node:fs');
const path = require('node:path');
const { version, repository, homepage } = require('../package.json');
const { howBlocks } = require('../core/page/logic.js');

const ROOT = path.join(__dirname, '..');
const LANGS = { es: 'Español', en: 'English' };
const NAV = { index: ['Inicio', 'Home'], start: ['Empezar', 'Get started'], guide: ['Guía', 'Guide'], extensions: ['Extensiones', 'Extensions'] };
// Estas van en el pie, no en el menú.
const FOOT = { accessibility: ['Accesibilidad', 'Accessibility'], privacy: ['Privacidad', 'Privacy'] };
const PAGES = { ...NAV, ...FOOT };
const T = {
  es: { skip: 'Ir al contenido', sample: 'Código', menu: 'Páginas', lang: 'Idioma', code: 'Código fuente', bug: 'Avisar de un fallo', license: 'Licencia MIT', needs: 'Necesita', ai: 'Tu IA puede usar', for: 'Para quién', program: 'el programa {0}', role: 'una columna con el rol «{0}»', ext: 'la extensión {0}', source: 'Ver su código', install: 'Dirección para instalarla', by: 'De {0}', none: 'Todavía no hay ninguna publicada. La primera puede ser la tuya.' },
  en: { skip: 'Skip to the content', sample: 'Code', menu: 'Pages', lang: 'Language', code: 'Source code', bug: 'Report a problem', license: 'MIT license', needs: 'Needs', ai: 'Your AI can use', for: 'Who it is for', program: 'the program {0}', role: 'a column with the role "{0}"', ext: 'the {0} extension', source: 'See its code', install: 'Address to install it', by: 'By {0}', none: 'None has been published yet. The first one can be yours.' },
};
const ORDER = ['share', 'hours', 'git', 'github', 'azure-prs'];

const read = (...parts) => fs.readFileSync(path.join(__dirname, ...parts), 'utf8');
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const about = (manifest, lang) => manifest.about?.[lang] ?? manifest.about?.en ?? { title: manifest.name, text: manifest.description ?? '' };
const manifestOf = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'extensions', name, 'extension.json'), 'utf8'));
const bundled = () => fs.readdirSync(path.join(ROOT, 'extensions')).filter((n) => fs.existsSync(path.join(ROOT, 'extensions', n, 'extension.json'))).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));

// El «cómo se usa» de una extensión, el mismo texto que enseña la aplicación, como HTML.
function how(text) {
  const inline = (parts) => parts.map((p) => (p.strong ? `<strong>${escape(p.strong)}</strong>` : p.code ? `<code>${escape(p.code)}</code>` : p.href ? `<a href="${escape(p.href)}">${escape(p.text)}</a>` : escape(p.text))).join('');
  return howBlocks(text).map((b) => (b.kind === 'p' ? `<p>${inline(b.items[0])}</p>` : `<${b.kind}>\n${b.items.map((parts) => `<li>${inline(parts)}</li>`).join('\n')}\n</${b.kind}>`)).join('\n');
}

function catalog(lang) {
  const t = T[lang];
  return bundled().map((name) => {
    const manifest = manifestOf(name);
    const { title, text, for: who } = about(manifest, lang);
    const needs = [...(manifest.requires ?? []).map((x) => t.ext.replace('{0}', about(manifestOf(x), lang).title)), ...(manifest.roles ?? []).map((x) => t.role.replace('{0}', x)), ...(manifest.programs ?? []).map((x) => t.program.replace('{0}', `<code>${escape(x)}</code>`))];
    const server = path.join(ROOT, 'extensions', name, 'server.js');
    const tools = ((fs.existsSync(server) && require(server).tools) || []).map((x) => `<code>${x.name}</code>`);
    const facts = [[t.for, who && escape(who)], [t.needs, needs.join(', ')], [t.ai, tools.join(', ')]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    return `<article class="ext" id="${name}">
<h3>${escape(title)}</h3>
<p>${escape(text)}</p>
${how(fs.readFileSync(path.join(ROOT, 'extensions', name, `how.${lang}.md`), 'utf8'))}
${facts && `<dl>${facts}</dl>`}
<p><a href="${repository.url}/tree/main/extensions/${name}">${t.source}<span class="sr">: ${escape(title)}</span></a></p>
</article>`;
  }).join('\n');
}

// Las de otras personas: community.json, [{ "source": dirección en GitHub, "title": {es, en}, "text": {es, en}, "author" }].
function community(lang) {
  const t = T[lang];
  const list = JSON.parse(read('community.json'));
  if (!list.length) return `<p class="empty">${t.none}</p>`;
  return list.map(({ source, title, text, author }) => `<article class="ext">
<h3>${escape(title[lang])}</h3>
<p class="tag">${escape(t.by.replace('{0}', author))}</p>
<p>${escape(text[lang])}</p>
<dl><dt>${t.install}</dt><dd><code>${escape(source)}</code></dd></dl>
</article>`).join('\n');
}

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
<meta property="og:title" content="${title}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${homepage}img/social.png">
<link rel="icon" href="../img/logo.svg" type="image/svg+xml">
${Object.keys(LANGS).map((l) => `<link rel="alternate" hreflang="${l}" href="${homepage}${l}/${file.replace('./', '')}">`).join('\n')}
<link rel="stylesheet" href="../style.css">
</head>
<body class="${page}">
<a class="skip" href="#content">${t.skip}</a>
<header>
<a class="brand" href="./"><img src="../img/logo.svg" alt="" width="30" height="30">Atalaya</a>
<nav aria-label="${t.menu}">
${links(NAV)}
</nav>
<div class="langs" role="group" aria-label="${t.lang}">
${other}
</div>
</header>
<main id="content">
${body}
</main>
<footer>
<span>Atalaya ${version}</span>
${links(FOOT)}
<a href="${repository.url}">${t.code}</a>
<a href="${repository.url}/issues/new/choose">${t.bug}</a>
<a href="${repository.url}/blob/main/LICENSE">${t.license}</a>
</footer>
</body>
</html>
`;
}

function build(out) {
  fs.rmSync(out, { recursive: true, force: true });
  for (const lang of Object.keys(LANGS)) {
    fs.mkdirSync(path.join(out, lang), { recursive: true });
    for (const page of Object.keys(PAGES)) {
      const text = read('pages', lang, `${page}.html`);
      const [, title, description] = /^<!-- (.+?) \| (.+?) -->/.exec(text);
      const fill = { version, repo: repository.url, catalog: () => catalog(lang), community: () => community(lang) };
      const body = text.slice(text.indexOf('-->') + 3).trim().replace(/\{\{(\w+)\}\}/g, (_, key) => (typeof fill[key] === 'function' ? fill[key]() : fill[key]));
      // Un trozo de código que se mueve en horizontal se tiene que poder alcanzar con el teclado (WCAG 2.1.1), y decir qué es.
      const named = body.replaceAll('<pre>', `<pre tabindex="0" role="group" aria-label="${T[lang].sample}">`);
      fs.writeFileSync(path.join(out, lang, `${page}.html`), layout(lang, page, { title, description, body: named }));
    }
  }
  fs.mkdirSync(path.join(out, 'img'));
  for (const file of fs.readdirSync(path.join(ROOT, 'docs', 'img'))) fs.copyFileSync(path.join(ROOT, 'docs', 'img', file), path.join(out, 'img', file));
  for (const file of ['style.css', 'index.html']) fs.copyFileSync(path.join(__dirname, file), path.join(out, file));
  return out;
}

module.exports = { build, bundled, LANGS, PAGES };

if (require.main === module) {
  const at = process.argv.indexOf('--out');
  console.log(build(path.resolve(at > 0 ? process.argv[at + 1] : path.join(ROOT, 'dist', 'web'))));
}
