'use strict';
// Actualizaciones: nunca se pregunta a GitHub de verdad ni se toca esta carpeta. La «descarga» es una carpeta temporal.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');
const { createUpdater, fileOf, swap, kindOf } = require('../app/update.js');

const REPO = 'https://github.com/ana/atalaya';
const ZIP = Buffer.from('el zip');
let root;
let app;
let release;
let asked;

const write = (dir, files) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
};
const folder = (version) => ({ 'package.json': JSON.stringify({ name: 'atalaya', version }), 'core/server.js': version, 'runtime/node.exe': `node de ${version}`, 'Atalaya.cmd': version });
const text = (name) => fs.readFileSync(path.join(app, name), 'utf8');
const request = async (url) => {
  asked.push(url);
  if (url.endsWith('/releases/latest')) return release ? Response.json(release) : new Response('', { status: 404 });
  return new Response(ZIP);
};
const published = (version, extra = {}) => ({
  tag_name: `v${version}`, html_url: `${REPO}/releases/tag/v${version}`,
  assets: [{ name: `Atalaya-${version}-win-x64.zip`, size: ZIP.length, digest: `sha256:${crypto.createHash('sha256').update(ZIP).digest('hex')}`, browser_download_url: `${REPO}/releases/download/v${version}/Atalaya-${version}-win-x64.zip`, ...extra }],
});
const options = (more = {}) => ({ repository: REPO, root: app, execPath: path.join(app, 'runtime', 'node.exe'), platform: 'win32', arch: 'x64', request, extract: async (_, dir) => write(path.join(dir, 'Atalaya'), folder('9.0.0')), ...more });
const updater = (more) => createUpdater(options(more));

before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-update-')); });
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }));
beforeEach(() => {
  app = path.join(root, crypto.randomUUID(), 'Atalaya');
  write(app, { ...folder('2.1.0'), 'notas.txt': 'mías' });
  release = published('9.0.0');
  asked = [];
});

test('it finds a newer release, installs it and leaves alone what is not of Atalaya', async () => {
  const u = updater();
  assert.equal(u.due(), true);
  const { latest, canInstall } = await u.check();
  assert.deepEqual([latest.version, latest.url, canInstall, u.due()], ['9.0.0', `${REPO}/releases/tag/v9.0.0`, true, false]);
  assert.equal(await u.install(), '9.0.0');
  assert.deepEqual([text('core/server.js'), text('runtime/node.exe'), text('Atalaya.cmd'), text('notas.txt')], ['9.0.0', 'node de 9.0.0', '9.0.0', 'mías']);
  assert.ok(!fs.existsSync(path.join(app, '.previous', 'new')), 'the download is not kept');
});

test('each system takes its own file of the release, and none when it is not there', async () => {
  const names = [fileOf('9.0.0', 'win32', 'x64'), fileOf('9.0.0', 'darwin', 'arm64'), fileOf('9.0.0', 'darwin', 'x64'), fileOf('9.0.0', 'linux', 'x64')];
  assert.deepEqual(names, ['Atalaya-9.0.0-win-x64.zip', 'Atalaya-9.0.0-mac-arm64.tar.gz', 'Atalaya-9.0.0-mac-x64.tar.gz', 'Atalaya-9.0.0-linux-x64.tar.gz']);
  assert.deepEqual([fileOf('', 'win32', 'x64'), fileOf('', 'linux', 'x64')], ['Atalaya-win-x64.zip', 'Atalaya-linux-x64.tar.gz'], 'the copy without the number, for the links');
  release.assets = names.map((name) => ({ ...release.assets[0], name, browser_download_url: `${REPO}/releases/download/v9.0.0/${name}` }));
  for (const [platform, arch, name] of [['win32', 'x64', names[0]], ['darwin', 'arm64', names[1]], ['darwin', 'x64', names[2]], ['linux', 'x64', names[3]]]) {
    const node = platform === 'win32' ? 'node.exe' : 'node';
    write(app, { ...folder('2.1.0'), [`runtime/${node}`]: 'node' });
    const u = updater({ platform, arch, execPath: path.join(app, 'runtime', node), extract: async (_, dir) => write(path.join(dir, 'Atalaya'), { ...folder('9.0.0'), [`runtime/${node}`]: `node de ${name}` }) });
    assert.equal((await u.check()).canInstall, true);
    asked = [];
    await u.install();
    assert.deepEqual([asked[0].endsWith(name), text(`runtime/${node}`)], [true, `node de ${name}`]);
  }
  write(app, folder('2.1.0'));
  const { latest, canInstall } = await updater({ platform: 'linux', arch: 'arm64' }).check();
  assert.deepEqual([latest.version, canInstall], ['9.0.0', false], 'it says there is a new one, to download by hand');
});

test('the copy of Microsoft Store never asks GitHub nor changes itself: Windows updates it', async () => {
  write(app, { 'AppxManifest.xml': '' });
  const u = updater();
  assert.equal(u.due(), false);
  await assert.rejects(u.check(), /Microsoft Store/);
  await assert.rejects(u.install(), /nothing to install/);
  assert.deepEqual([asked, u.state().canInstall], [[], false]);
});

test('nothing newer, or nothing published yet, is not an error and installs nothing', async () => {
  for (const value of [published('2.1.0'), published('2.0.9'), null]) {
    release = value;
    const u = updater();
    assert.equal((await u.check()).latest, null);
    await assert.rejects(u.install(), /nothing to install/);
  }
});

test('a file that is not the published one, or comes from somewhere else, is never installed', async () => {
  for (const [extra, reason] of [[{ digest: `sha256:${'0'.repeat(64)}` }, /not the published one/], [{ digest: undefined }, /fingerprint/], [{ browser_download_url: 'https://example.com/Atalaya-9.0.0-win-x64.zip' }, /nothing to install/]]) {
    release = published('9.0.0', extra);
    const u = updater();
    await u.check();
    await assert.rejects(u.install(), reason);
    assert.equal(text('core/server.js'), '2.1.0');
  }
  const other = updater({ extract: async (_, dir) => write(path.join(dir, 'Atalaya'), folder('8.0.0')) });
  release = published('9.0.0');
  await other.check();
  await assert.rejects(other.install(), /not an Atalaya folder/);
  assert.equal(text('core/server.js'), '2.1.0');
});

test('if a piece cannot be put in place, all of them go back', async () => {
  const fresh = path.join(root, 'nueva');
  write(fresh, { ...folder('9.0.0') });
  const real = fs.renameSync;
  fs.renameSync = (from, to) => { if (String(from) === path.join(fresh, 'runtime', 'node.exe')) throw Object.assign(new Error('no'), { code: 'EXDEV' }); return real(from, to); };
  try {
    await assert.rejects(swap(app, fresh), /everything is as it was/);
  } finally {
    fs.renameSync = real;
  }
  assert.deepEqual([text('core/server.js'), text('runtime/node.exe'), text('Atalaya.cmd'), text('package.json')], ['2.1.0', 'node de 2.1.0', '2.1.0', folder('2.1.0')['package.json']]);
});

test('only the portable folder updates itself; a clone and a container are told how', () => {
  assert.equal(kindOf(app, false, path.join(app, 'runtime', 'node.exe')), 'portable');
  assert.equal(kindOf(app, true), 'docker');
  write(app, { 'AppxManifest.xml': '' });
  assert.equal(kindOf(app, false, path.join(app, 'runtime', 'node.exe')), 'store', 'it carries its own Node too, but its folder is read only');
  fs.rmSync(path.join(app, 'AppxManifest.xml'));
  assert.equal(kindOf(app, false, '/usr/bin/node'), 'other');
  fs.mkdirSync(path.join(app, '.git'));
  assert.equal(kindOf(app, false, '/usr/bin/node'), 'git');
});

test('the server asks GitHub only with permission, and installs on its own only while no page is open', async () => {
  const opened = [];
  const server = createServer(path.join(root, 'server'), { timers: false, onStop: () => {}, relaunch: (x) => opened.push(x), update: options() });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const send = (method, url, body) => fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  try {
    await server.updateTask();
    assert.deepEqual(asked, []);
    await send('PATCH', '/prefs', { prefs: { updates: 'auto' } });
    const page = new AbortController();
    const events = await fetch(`${base}/events`, { signal: page.signal });
    await server.updateTask();
    assert.equal((await (await fetch(`${base}/app`)).json()).update, '9.0.0');
    assert.equal(text('core/server.js'), '2.1.0', 'a page is open: it is told, not changed');
    const reader = events.body.getReader();
    let received = '';
    while (!received.includes('event: app')) received += new TextDecoder().decode((await reader.read()).value);
    page.abort();
    for (let i = 0; i < 50 && !opened.length; i++) { await server.updateTask(); await new Promise((ok) => setTimeout(ok, 20)); }
    assert.equal(text('core/server.js'), '9.0.0');
    assert.equal(opened.length, 1);
    assert.equal(asked.filter((url) => url.endsWith('/latest')).length, 1, 'once a day');
  } finally {
    server.close();
  }
});
