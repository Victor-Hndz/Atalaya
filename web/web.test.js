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
        if (/^https?:/.test(link)) continue;
        const [file, hash] = link.split('#');
        let target = path.posix.join(lang, file || `${page}.html`);
        if (target.endsWith('/')) target += 'index.html';
        assert.ok(fs.existsSync(path.join(out, target)), where);
        if (hash) assert.ok(hash === 'content' || ids(target).includes(hash), where);
      }
    }
  }
});

test('the web loads nothing from other servers, and each font comes with its license', () => {
  const css = html('style.css');
  const files = all(css, /url\(["']?([^"')]+)/g);
  assert.ok(files.length);
  for (const file of files) assert.ok(!/^(https?:)?\/\//.test(file) && fs.existsSync(path.join(out, file)), file);
  for (const font of files.filter((f) => f.startsWith('fonts/'))) assert.match(html(font.replace('.woff2', '-OFL.txt')), /SIL Open Font License/, font);
  for (const lang of Object.keys(LANGS)) for (const page of Object.keys(PAGES)) assert.doesNotMatch(html(`${lang}/${page}.html`), /<script|<link rel="stylesheet" href="http|<img src="http/, page);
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
  for (const lang of Object.keys(LANGS)) for (const name of bundled()) assert.match(html(`${lang}/extensions.html`), new RegExp(`id="${name}"[^>]*>(?:(?!</article>)[\\s\\S])*<ol>`), `${lang} ${name}`);
});

test('an extension of someone else enters the catalog with its reviewed commit, and only if it can be reviewed', async () => {
  const { execFileSync } = require('node:child_process');
  const { community: run } = require('./community.js');
  const { community: show } = require('./build.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-community-test-'));
  const list = path.join(root, 'community.json');
  const commit = 'a'.repeat(40);
  const good = { name: 'client', version: '1.0.0', author: 'Ana <b>', license: 'MIT', atalaya: '>=2.1.0', uses: ['team'], about: { es: { title: 'Cliente', text: 'De quién es.' }, en: { title: 'Client', text: 'Whose it is.' } } };
  const publish = (files) => {
    fs.rmSync(path.join(root, 'repo-x'), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, 'repo-x'));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, 'repo-x', name), typeof text === 'string' ? text : JSON.stringify(text));
    execFileSync('tar', ['-czf', 'repo.tar.gz', 'repo-x'], { cwd: root });
  };
  const request = async (url) => new Response(url.includes('/commits/') ? commit : url.startsWith('https://api.') ? '{"owner":{"id":1}}' : fs.readFileSync(path.join(root, 'repo.tar.gz')));
  fs.writeFileSync(list, '[]');

  publish({ 'extension.json': { name: 'client', version: '1.0.0' }, 'page.js': `${'x;'.repeat(600)}` });
  const bad = (await run(['add', 'ana/client'], { request, list })).join('\n');
  for (const reason of [/about\.en\.title/, /author/, /license/, /atalaya must say/, /too long to be reviewed/]) assert.match(bad, reason);
  assert.equal(fs.readFileSync(list, 'utf8'), '[]');

  publish({ 'extension.json': good, 'page.js': '// nada' });
  assert.deepEqual(await run(['add', 'ana/client'], { request, list }), []);
  const entries = JSON.parse(fs.readFileSync(list, 'utf8'));
  assert.equal(entries[0].source, `https://github.com/ana/client/tree/${commit}`);
  assert.deepEqual(await run([], { request, list }), []);
  const page = show('es', entries);
  assert.match(page, new RegExp(`href="http://127\\.0\\.0\\.1:6431/#install=https%3A%2F%2Fgithub\\.com%2Fana%2Fclient%2Ftree%2F${commit}"`));
  assert.match(page, /data-use="team"[\s\S]*De Ana &lt;b&gt;/);

  fs.writeFileSync(list, JSON.stringify([{ ...entries[0], author: 'Otra' }]));
  assert.match((await run([], { request, list })).join(), /does not say the same/);
  fs.rmSync(root, { recursive: true, force: true });
});
