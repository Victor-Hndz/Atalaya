'use strict';
// La web pública: los dos idiomas dicen lo mismo, todos los enlaces llevan a algún sitio y todas las extensiones están explicadas.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build, bundled, LANGS, PAGES } = require('./build.js');

let out;
const html = (file) => fs.readFileSync(path.join(out, file), 'utf8');
const all = (text, re) => [...text.matchAll(re)].map((m) => m[1]);
const ids = (file) => all(html(file), /\sid="([^"]+)"/g);

before(() => { out = build(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-web-')), 'web')); });
after(() => fs.rmSync(path.dirname(out), { recursive: true, force: true }));

test('each page has the same sections in both languages, and nothing left to fill in', () => {
  for (const page of Object.keys(PAGES)) {
    assert.deepEqual(ids(`es/${page}.html`), ids(`en/${page}.html`), page);
    for (const lang of Object.keys(LANGS)) assert.doesNotMatch(html(`${lang}/${page}.html`), /\{\{|undefined|<title><\/title>/, `${lang}/${page}`);
  }
});

test('every link to a page, a section, an image or a file of the repository exists', () => {
  const { repository } = require('../package.json');
  for (const lang of Object.keys(LANGS)) {
    for (const page of Object.keys(PAGES)) {
      const text = html(`${lang}/${page}.html`);
      for (const link of all(text, /(?:href|src|srcset)="([^"]+)"/g)) {
        const where = `${lang}/${page}.html → ${link}`;
        const inRepo = /^(?:blob|tree)\/main\/(.+)$/.exec(link.replace(`${repository.url}/`, ''))?.[1];
        if (inRepo) assert.ok(fs.existsSync(path.join(__dirname, '..', inRepo)), where);
        if (/^https:/.test(link)) continue;
        const [file, hash] = link.split('#');
        let target = path.posix.join(lang, file || `${page}.html`);
        if (target.endsWith('/')) target += 'index.html';
        assert.ok(fs.existsSync(path.join(out, target)), where);
        if (hash) assert.ok(hash === 'content' || ids(target).includes(hash), where);
      }
    }
  }
});

test('every link of the application to the web leads to one of its sections', () => {
  const root = path.join(__dirname, '..');
  const files = ['core/page/index.html', 'core/page/guide.js', ...bundled().map((name) => `extensions/${name}/page.js`)];
  const source = files.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  const links = [...all(source, /(?:docsLink\(|docs: |\? )'([a-z]+(?:#[\w-]+)?)'/g), ...all(source, /data-docs="([^"]+)"/g)].filter((l) => l.split('#')[0] in PAGES);
  assert.ok(links.length >= 8, `${links}`);
  for (const link of links) {
    const [page, section] = link.split('#');
    if (section) assert.ok(ids(`es/${page}.html`).includes(section), link);
  }
});

test('the catalog has every extension of the repo, each with how to use it', () => {
  for (const lang of Object.keys(LANGS)) for (const name of bundled()) assert.match(html(`${lang}/extensions.html`), new RegExp(`id="${name}">[\\s\\S]*?<ol>`), `${lang} ${name}`);
});
