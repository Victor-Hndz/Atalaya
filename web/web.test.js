'use strict';
// La web pública: los dos idiomas dicen lo mismo, todos los enlaces llevan a algún sitio y todas las extensiones están explicadas.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { fileOf } = require('../app/update.js');
const { version } = require('../package.json');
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

test('search engines get one address per page, the same everywhere, and every page is in the sitemap', () => {
  const { homepage } = require('../package.json');
  const listed = all(html('sitemap.xml'), /<loc>([^<]+)<\/loc>/g);
  const seen = [];
  for (const lang of Object.keys(LANGS)) {
    for (const page of Object.keys(PAGES)) {
      const text = html(`${lang}/${page}.html`);
      const own = all(text, /<link rel="canonical" href="([^"]+)">/g);
      assert.equal(own.length, 1, page);
      seen.push(own[0]);
      assert.deepEqual(all(text, /property="og:url" content="([^"]+)"/g), own);
      const others = Object.fromEntries([...text.matchAll(/hreflang="([^"]+)" href="(https:[^"]+)"/g)].map(([, l, href]) => [l, href]));
      assert.deepEqual(Object.keys(others).sort(), ['en', 'es', 'x-default'], page);
      assert.equal(others[lang], own[0]);
      for (const href of Object.values(others)) assert.ok(fs.existsSync(path.join(out, href.replace(homepage, ''), href.endsWith('/') ? 'index.html' : '')), href);
      const [, title, description] = /<title>([^<]+)<\/title>\n<meta name="description" content="([^"]+)">/.exec(text);
      // Lo que Google enseña sin cortar, más o menos.
      assert.ok(title.length <= 70 && description.length <= 180, `${lang}/${page}: ${title.length}, ${description.length}`);
    }
    const about = JSON.parse(all(html(`${lang}/index.html`), /<script type="application\/ld\+json">(.+?)<\/script>/g)[0]);
    assert.deepEqual([about['@type'], about.softwareVersion, about.offers.price], ['SoftwareApplication', version, 0]);
    for (const image of [about.image, about.screenshot]) assert.ok(fs.existsSync(path.join(out, image.replace(homepage, ''))), image);
  }
  assert.deepEqual(listed.sort(), seen.sort());
  assert.equal(new Set(seen).size, seen.length);
  for (const file of ['index.html', '404.html']) {
    assert.doesNotMatch(html(file), /\{\{|undefined/, file);
    for (const link of all(html(file), /(?:href|src)="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(out, link.replace(homepage, '').replace(new URL(homepage).pathname, ''))), `${file}: ${link}`);
  }
  // Se enseña en cualquier dirección: un enlace que no empiece por la raíz no llevaría a ningún sitio.
  for (const link of all(html('404.html'), /(?:href|src)="([^"]+)"/g)) assert.ok(link.startsWith(new URL(homepage).pathname), link);
});

test('the demo of the web is the page of Atalaya with the rules of the board, and nothing of a server', async () => {
  const vm = require('node:vm');
  for (const lang of Object.keys(LANGS)) {
    const page = html(`${lang}/demo/index.html`);
    const scripts = [...page.matchAll(/<script src="([^"]+)"([^>]*)>/g)];
    for (const [, src] of scripts) assert.ok(fs.existsSync(path.join(out, lang, 'demo', src)), src);
    assert.doesNotMatch(page, /(?:src|href)="\//, 'an address from the root would not work under /Atalaya/');
    // Lo que se carga antes de la página, en un navegador de mentira: contesta a la API como el servidor.
    const at = scripts.findIndex(([, src]) => src.endsWith('/demo.js'));
    const data = Object.fromEntries([...scripts[at][2].matchAll(/data-(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    const world = vm.createContext({ crypto, structuredClone, URL, URLSearchParams, Response, setTimeout, console, Intl, location: { href: `https://example.com/Atalaya/${lang}/demo/` }, localStorage: { removeItem() {} }, document: { currentScript: { dataset: data } }, fetch: () => assert.fail('it goes out of the tab') });
    for (const [, src] of scripts.slice(0, at + 1)) vm.runInContext(fs.readFileSync(path.join(out, lang, 'demo', src), 'utf8'), world);
    const api = async (method, url, body) => { const res = await world.fetch(url, { method, body: body && JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };
    const told = new Promise((ok) => { const events = new world.EventSource('/api/events'); events.onmessage = ok; });

    const { body: { boards } } = await api('GET', '/api/boards');
    assert.equal(boards.length, 2);
    const url = `/api/boards/${boards[0].id}`;
    const { body: { entries: { length: before } } } = await api('GET', `${url}/history`);
    assert.ok((await api('GET', `${url}/recap`)).body.finished > 0, 'the summary of yesterday has something to show');
    const { status, body: { card } } = await api('POST', `${url}/cards`, { title: 'x' });
    assert.equal(status, 201);
    assert.deepEqual(JSON.parse((await told).data), { board: boards[0].id });
    assert.equal((await api('PATCH', `${url}/cards/${card.id}`, { title: 'y', version: card.version })).body.card.title, 'y');
    assert.equal((await api('PATCH', `${url}/cards/${card.id}`, { title: 'z', version: card.version })).status, 409);
    await api('POST', `${url}/undo`, {});
    assert.equal((await api('GET', url)).body.board.cards.find((c) => c.id === card.id).title, 'x');
    assert.equal((await api('GET', `${url}/history`)).body.entries.length, before + 3);
    assert.equal((await api('GET', '/api/app')).body.environment.demo, true);
    assert.equal((await api('GET', '/api/app/setup')).status, 404);
  }
});

const commands = (lang) => all(html(`${lang}/start.html`), /<pre><code>([^<]*releases\/[^<]*)<\/code>/g).map((x) => x.replaceAll('&amp;', '&'));

test('the performance page names no other version than the one that was measured', () => {
  const { version: measured, node } = require('./benchmarks.json');
  for (const lang of Object.keys(LANGS)) {
    const [main] = /<main[\s\S]*<\/main>/.exec(html(`${lang}/performance.html`));
    assert.deepEqual([...new Set(main.match(/\b\d+\.\d+\.\d+\b/g))].sort(), [measured, node].sort(), lang);
  }
});

test('the commands to install download the last release that is out, whatever its number, and the README gives the same one', () => {
  const files = [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64']].map(([system, arch]) => `/releases/latest/download/${fileOf('', system, arch)}`);
  assert.deepEqual(commands('es'), commands('en'));
  assert.deepEqual(commands('es').map((x) => /\/releases\S+/.exec(x)[0]), files);
  for (const name of ['README.md', 'README.es.md']) assert.ok(fs.readFileSync(path.join(__dirname, '..', name), 'utf8').includes(commands('es')[0]), name);
});

test('the command for Windows leaves only the folder and opens it; if the download fails, it leaves nothing', { skip: process.platform !== 'win32' }, async () => {
  const system = path.join(process.env.SystemRoot, 'System32');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya orden-'));
  fs.mkdirSync(path.join(dir, 'Atalaya'));
  fs.writeFileSync(path.join(dir, 'Atalaya', 'Atalaya.cmd'), '@echo off\r\necho si> "%~dp0abierta"\r\n');
  execFileSync(path.join(system, 'tar.exe'), ['-acf', 'x.zip', 'Atalaya'], { cwd: dir });
  const zip = fs.readFileSync(path.join(dir, 'x.zip'));
  // GitHub contesta con otra dirección, donde está el fichero.
  const server = http.createServer((req, res) => (req.url === '/file' ? res.end(zip) : req.url === '/ok' ? res.writeHead(302, { location: '/file' }).end() : res.writeHead(404).end('Not Found'))).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  // El PATH de una consola recién abierta: el tar de Git, si va delante, no sabe de zips.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH')), PATH: system };
  const paste = (where) => new Promise((ok) => {
    const cwd = fs.mkdtempSync(path.join(dir, 'aqui '));
    const shell = spawn(path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', '-'], { cwd, env, stdio: ['pipe', 'ignore', 'ignore'] });
    shell.on('exit', () => ok(fs.readdirSync(cwd, { recursive: true }).sort()));
    shell.stdin.end(`${commands('es')[0].replace(/https:\S+/, `http://127.0.0.1:${server.address().port}${where}`)}\r\n`);
  });
  try {
    assert.deepEqual(await Promise.all([paste('/ok'), paste('/nada')]), [['Atalaya', 'Atalaya\\Atalaya.cmd', 'Atalaya\\abierta'], []]);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('keys pressed together stay together, with a plus after the first one', () => {
  for (const lang of ['es', 'en']) {
    const guide = html(`${lang}/guide.html`);
    assert.ok(guide.includes('<span class="combo"><kbd>Alt</kbd><span class="plus">+</span><kbd>↑</kbd> <kbd>↓</kbd></span></td>'), lang);
    assert.ok(guide.includes('<td><kbd>N</kbd></td>'), lang);
  }
});

test('the web loads nothing from other servers, and each font comes with its license', () => {
  const css = html('style.css');
  const files = all(css, /url\(["']?([^"')]+)/g);
  assert.ok(files.length);
  for (const file of files) assert.ok(!/^(https?:)?\/\//.test(file) && fs.existsSync(path.join(out, file)), file);
  for (const font of files.filter((f) => f.startsWith('fonts/'))) assert.match(html(font.replace('.woff2', '-OFL.txt')), /SIL Open Font License/, font);
  for (const lang of Object.keys(LANGS)) for (const page of Object.keys(PAGES)) assert.doesNotMatch(html(`${lang}/${page}.html`), /<script(?! src="\.\.\/web\.js"><\/script>| type="application\/ld\+json">)|<link rel="stylesheet" href="http|<img src="http/, page);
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
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(root, 'repo-x', name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
    }
    execFileSync('tar', ['-czf', 'repo.tar.gz', 'repo-x'], { cwd: root });
  };
  const request = async (url) => new Response(url.includes('/commits/') ? commit : url.startsWith('https://api.') ? '{"owner":{"id":1}}' : fs.readFileSync(path.join(root, 'repo.tar.gz')));
  fs.writeFileSync(list, '[]');

  publish({ 'extension.json': { name: 'client', version: '1.0.0' }, 'page.js': `${'x;'.repeat(600)}`, 'server.js': "require('fs'); eval(x)" });
  const bad = (await run(['add', 'ana/client'], { request, list })).join('\n');
  for (const reason of [/about\.en\.title/, /author/, /license/, /atalaya must say/, /too long to be reviewed/, /reads or writes files and extension\.json does not say so/, /server\.js: code that cannot be followed/, /how\.es\.md is missing/, /how\.en\.md is missing/]) assert.match(bad, reason);
  assert.equal(fs.readFileSync(list, 'utf8'), '[]');

  // La guía: en los dos idiomas, sin pasarse de largo, y también la de cada extensión de un paquete.
  const guide = { 'how.es.md': 'Elige el **cliente** en la tarjeta.\n\n- [Ayuda](https://example.com/es)\n- [No](javascript:alert(1)) <script>x</script>', 'how.en.md': 'Choose the **client** on the card.' };
  publish({ 'extension.json': good, 'how.es.md': guide['how.es.md'], 'how.en.md': 'x'.repeat(5001) });
  assert.deepEqual(await run(['add', 'ana/client'], { request, list }), ['client: how.en.md has 5001 characters: at most 5000']);
  publish({ 'atalaya-package.json': good, 'extensions/client/extension.json': good, 'extensions/client/how.es.md': 'Así.', 'extensions/client/how.en.md': ' ' });
  assert.deepEqual(await run(['add', 'ana/client'], { request, list }), ['client: extensions/client/how.en.md is missing: how it is used']);

  publish({ 'extension.json': good, 'page.js': '// nada', ...guide });
  assert.deepEqual(await run(['add', 'ana/client'], { request, list }), []);
  const entries = JSON.parse(fs.readFileSync(list, 'utf8'));
  assert.equal(entries[0].source, `https://github.com/ana/client/tree/${commit}`);
  assert.deepEqual(await run([], { request, list }), []);
  const page = show('es', entries);
  assert.match(page, new RegExp(`href="http://127\\.0\\.0\\.1:6431/#install=https%3A%2F%2Fgithub\\.com%2Fana%2Fclient%2Ftree%2F${commit}"`));
  assert.match(page, /data-use="team"[\s\S]*De Ana &lt;b&gt;/);
  assert.match(page, /<details><summary>Cómo se usa[^]*Elige el <strong>cliente<\/strong>[^]*<a href="https:\/\/example\.com\/es">Ayuda<\/a>[^]*&lt;script&gt;/);
  assert.doesNotMatch(page, /href="javascript|<script/);
  assert.match(show('en', entries), /Choose the <strong>client<\/strong> on the card\./);

  fs.writeFileSync(list, JSON.stringify([{ ...entries[0], author: 'Otra' }]));
  assert.match((await run([], { request, list })).join(), /does not say the same/);
  fs.rmSync(root, { recursive: true, force: true });
});
