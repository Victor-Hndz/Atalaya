'use strict';
// La aplicación en el equipo: lanzador, cierre, accesos directos de Windows y conexión con las IA. Todo en carpetas temporales:
// ni el escritorio ni la configuración de las IA de quien pasa los tests.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createServer } = require('../core/server.js');
const { HEADER, readKey } = require('../app/key.js');
const { createDesktop, formats } = require('../app/desktop.js');
const { launch, showError } = require('../app/launch.js');
const { openPage } = require('../app/browser.js');
const { createConnector } = require('../app/connect.js');
const { createUninstaller } = require('../app/uninstall.js');
const { ALIAS, commandOf, load } = require('../app/store.js');
const { manifestOf } = require('../dev/build-store.js');

const MCP = path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js');
let root;
let home;
let folders;
let server;
let base;
const json = { 'content-type': 'application/json' };
const api = async (method, url, body) => {
  const res = await fetch(`${base}/api/app${url}`, { method, headers: json, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const ai = (body, id) => body.ai.clients.find((c) => c.id === id);
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

before(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-app-ñ ')));
  home = path.join(root, 'home');
  folders = { desktop: path.join(root, 'Escritorio'), startup: path.join(root, 'Inicio') };
  for (const dir of [home, folders.desktop, folders.startup]) fs.mkdirSync(dir);
  server = createServer(path.join(root, 'data'), { home, folders, timers: false });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});

test('connecting an AI adds only its entry, keeps a copy of the file and can be undone', async () => {
  const file = path.join(home, '.claude.json');
  const original = { theme: 'dark', mcpServers: { other: { command: 'x' } }, projects: { a: 1 } };
  fs.writeFileSync(file, `\uFEFF${JSON.stringify(original)}`);
  assert.deepEqual([ai((await api('GET', '/setup')).body, 'claude-code').state, ai((await api('GET', '/setup')).body, 'claude-code').detected], ['none', true]);

  const connected = await api('PUT', '/ai/claude-code', { on: true });
  assert.equal(ai(connected.body, 'claude-code').state, 'connected');
  const entry = { type: 'stdio', command: process.execPath, args: [MCP], env: { ATALAYA_URL: base } };
  assert.deepEqual(read(file), { ...original, mcpServers: { ...original.mcpServers, atalaya: entry } });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.before-atalaya`, 'utf8').slice(1)), original);

  fs.writeFileSync(file, JSON.stringify({ ...original, mcpServers: { atalaya: { ...entry, args: ['/old/mcp/atalaya-mcp.js'] } } }));
  const state = async () => { const { state: is, other } = ai((await api('GET', '/setup')).body, 'claude-code'); return [is, other]; };
  assert.deepEqual(await state(), ['other', { folder: path.resolve('/old'), url: '' }], 'an entry of another folder is not taken as connected');
  const write = (value) => fs.writeFileSync(file, JSON.stringify({ ...original, mcpServers: { atalaya: value } }));
  write({ ...entry, env: { ATALAYA_URL: 'http://127.0.0.1:6499' } });
  assert.deepEqual(await state(), ['other', { folder: '', url: 'http://127.0.0.1:6499' }], 'nor one of another port: it says which');
  write({ ...entry, env: undefined });
  assert.deepEqual(await state(), ['other', { folder: '', url: 'http://127.0.0.1:6431' }], 'without address, the MCP server uses the default port');
  write({ command: 'docker' });
  assert.deepEqual(await state(), ['other', { folder: '', url: 'http://127.0.0.1:6431' }], 'an entry written by hand does not break the list');

  const removed = await api('PUT', '/ai/claude-code', { on: false });
  assert.equal(ai(removed.body, 'claude-code').state, 'none');
  assert.deepEqual(read(file), { ...original, mcpServers: {} });
  assert.deepEqual(fs.readdirSync(home).sort(), ['.claude.json', '.claude.json.before-atalaya'], 'no temp files left');
});

test('an AI that is not installed yet can be prepared, each one in its own file', async () => {
  const setup = (await api('GET', '/setup')).body;
  assert.equal(ai(setup, 'gemini').detected, false);
  for (const id of ['gemini', 'gemini-cli', 'copilot', 'cursor', 'claude-desktop']) assert.equal(ai((await api('PUT', `/ai/${id}`, { on: true })).body, id).state, 'connected', id);
  assert.deepEqual(read(path.join(home, '.gemini', 'config', 'mcp_config.json')).mcpServers.atalaya.args, [MCP]);
  assert.deepEqual(read(path.join(home, '.gemini', 'settings.json')).mcpServers.atalaya.args, [MCP]);
  assert.deepEqual(read(path.join(home, '.copilot', 'mcp-config.json')).mcpServers.atalaya.tools, ['*']);
  assert.deepEqual(setup.ai.config.mcpServers.atalaya, { command: process.execPath, args: [MCP], env: { ATALAYA_URL: base } }, 'the text to paste in any other AI');
  assert.ok(setup.ai.chats.length);
  assert.equal((await api('PUT', '/ai/unknown', { on: true })).status, 404);
});

test('Codex: only its own table changes in the TOML, and everything else stays letter by letter', async () => {
  const file = path.join(home, '.codex', 'config.toml');
  const text = () => fs.readFileSync(file, 'utf8');
  const codex = async (on) => ai((await (on === undefined ? api('GET', '/setup') : api('PUT', '/ai/codex', { on }))).body, 'codex');
  assert.equal((await codex(true)).state, 'connected', 'without a file yet');
  assert.equal(text(), `[mcp_servers.atalaya]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(MCP)}]\nenv = { ATALAYA_URL = "${base}" }\n`);

  for (const eol of ['\n', '\r\n']) {
    const mine = ['# mine', 'model = "x" # why', 'note = """', '[mcp_servers.atalaya]', '"""', '', '[mcp_servers.other]', "command = 'y'", ''].join(eol);
    const after = ['# about the profile', '[profiles.a]', 'list = [', '  "b",', ']', ''].join(eol);
    fs.writeFileSync(file, mine + after);
    assert.equal((await codex()).state, 'none', 'a table inside a text is not a table');
    assert.equal((await codex(true)).state, 'connected');
    assert.ok(text().startsWith(mine + after));
    assert.equal((await codex(false)).state, 'none');
    assert.equal(text(), mine + after);

    const old = ['[mcp_servers.atalaya] # old', "command = 'node'", 'args = [', "  '/old/mcp/atalaya-mcp.js', # here", ']', '[mcp_servers.atalaya.env]', 'ATALAYA_URL = "http://127.0.0.1:6499"', '', ''].join(eol);
    fs.writeFileSync(file, mine + old + after);
    const { state, other } = await codex();
    assert.deepEqual([state, other], ['other', { folder: path.resolve('/old'), url: 'http://127.0.0.1:6499' }]);
    assert.equal((await codex(true)).state, 'connected');
    assert.equal(text().split('ATALAYA_URL').length, 2, 'the old one goes away, with its subtables');
    assert.equal((await codex(false)).state, 'none');
    assert.equal(text().replace(/\s+/g, ' '), (mine + after).replace(/\s+/g, ' '));
  }

  for (const odd of ['mcp_servers = { other = { command = "x" } }\n', '[mcp_servers]\natalaya = { command = "x" }\n', 'mcp_servers.atalaya.command = "x"\n', 'a = """\nnot closed\n']) {
    fs.writeFileSync(file, odd);
    assert.equal((await codex()).state, 'unreadable', odd);
    assert.equal((await api('PUT', '/ai/codex', { on: true })).status, 409);
    assert.equal(text(), odd);
  }
});

test('a config file that is not plain JSON is left as it was', async () => {
  const file = path.join(home, '.cursor', 'mcp.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ // mine\n "mcpServers": {} }');
  assert.equal(ai((await api('GET', '/setup')).body, 'cursor').state, 'unreadable');
  assert.equal((await api('PUT', '/ai/cursor', { on: true })).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ // mine\n "mcpServers": {} }');
});

test('Claude Desktop on Windows: the file the installed version reads wins over the older places', { skip: process.platform !== 'win32' }, async () => {
  const local = path.join(home, 'AppData', 'Local');
  const current = path.join(local, 'Claude-Data', 'claude_abc', 'claude_desktop_config.json');
  const old = path.join(local, 'Packages', 'Claude_abc', 'LocalCache', 'Roaming', 'Claude');
  fs.mkdirSync(old, { recursive: true });
  fs.mkdirSync(path.dirname(current), { recursive: true });
  fs.writeFileSync(current, '{"preferences":{"a":1}}');
  assert.equal(ai((await api('GET', '/setup')).body, 'claude-desktop').file, current);
  await api('PUT', '/ai/claude-desktop', { on: true });
  assert.deepEqual([read(current).preferences, read(current).mcpServers.atalaya.args], [{ a: 1 }, [MCP]]);
  assert.deepEqual(fs.readdirSync(old), []);
});

test('the shortcuts open this folder with the icon and can be removed', { skip: process.platform !== 'win32' }, async () => {
  assert.deepEqual((await api('GET', '/setup')).body.shortcuts, { desktop: 'none', startup: 'none' });
  const [first, second] = await Promise.all([api('PUT', '/shortcuts/desktop', { on: true }), api('PUT', '/shortcuts/startup', { on: true })]);
  assert.deepEqual([first.status, second.status], [200, 200], JSON.stringify([first.body, second.body]));
  assert.deepEqual((await api('GET', '/setup')).body.shortcuts, { desktop: 'here', startup: 'here' });
  const [desktop, startup] = Object.values(folders).map((dir) => fs.readFileSync(path.join(dir, 'Atalaya.lnk')));
  const has = (buffer, text) => buffer.includes(Buffer.from(text, 'utf16le'));
  // El icono lleva su huella en el nombre: Windows recuerda el antiguo por su ruta.
  const icon = fs.readdirSync(path.join(root, 'data')).find((name) => /^atalaya-[0-9a-f]{8}\.ico$/.test(name));
  assert.ok(icon && has(desktop, icon) && !has(desktop, '--no-open') && has(startup, '--no-open'));
  const link = path.join(folders.desktop, 'Atalaya.lnk');
  fs.writeFileSync(link, Buffer.from(desktop.toString('latin1').replaceAll(Buffer.from(icon, 'utf16le').toString('latin1'), Buffer.from('atalaya-00000000.ico', 'utf16le').toString('latin1')), 'latin1'));
  assert.equal((await api('GET', '/setup')).body.shortcuts.desktop, 'old', 'the logo has changed since it was made');
  await api('PUT', '/shortcuts/desktop', { on: true });
  assert.equal((await api('GET', '/setup')).body.shortcuts.desktop, 'here');
  await api('PUT', '/shortcuts/desktop', { on: false });
  assert.deepEqual((await api('GET', '/setup')).body.shortcuts, { desktop: 'none', startup: 'here' });
  assert.equal((await api('PUT', '/shortcuts/other', { on: true })).status, 404);
});

test('on macOS and Linux the shortcuts are files of the user, and a container has none', async () => {
  for (const [platform, file, startup] of [['darwin', 'Desktop/Atalaya.command', 'Library/LaunchAgents/atalaya.plist'], ['linux', '.local/share/applications/atalaya.desktop', '.config/autostart/atalaya.desktop']]) {
    const desktop = createDesktop({ platform, home });
    const text = (name) => fs.readFileSync(path.join(home, name), 'utf8');
    assert.deepEqual(await desktop.list(), { desktop: 'none', startup: 'none' });
    await desktop.set('desktop', true);
    await desktop.set('startup', true);
    assert.deepEqual(await desktop.list(), { desktop: 'here', startup: 'here' }, platform);
    assert.deepEqual([text(file).includes('--no-open'), text(startup).includes('--no-open')], [false, true]);
    fs.writeFileSync(path.join(home, file), 'otra copia');
    assert.equal((await desktop.list()).desktop, 'other');
    await desktop.set('desktop', false);
    await desktop.set('startup', false);
    assert.deepEqual(await desktop.list(), { desktop: 'none', startup: 'none' });
    await assert.rejects(desktop.set('other', true), /not found/);
  }
  assert.equal(await createDesktop({ container: true }).list(), null);
});

test('a folder with spaces, quotes and symbols is escaped in the way of each format', () => {
  const odd = '/home/ana/it\'s "50%" $HOME `x` & <a> \\b';
  assert.equal(formats.forXml(odd), '/home/ana/it\'s "50%" $HOME `x` &amp; &lt;a&gt; \\b');
  assert.equal(formats.forEntry(odd), '"/home/ana/it\'s \\\\"50%%\\\\" \\\\$HOME \\\\`x\\\\` & <a> \\\\\\\\b"');
  const shell = process.platform === 'win32' ? null : spawnSync('sh', ['-c', `printf %s ${formats.forShell(odd)}`], { encoding: 'utf8' }).stdout;
  assert.equal(shell ?? odd, odd);
  assert.equal(formats.forShell("a'b"), "'a'\\''b'");
});

test('a server started by hand in another program (tests, demo) cannot be stopped from the page', async () => {
  assert.equal((await api('GET', '')).body.canStop, false);
  assert.equal((await api('POST', '/stop', {})).status, 404);
});

const withKey = (dataDir) => ({ ...json, [HEADER]: readKey(dataDir) });

test('the launcher starts Atalaya once, skips a port in use, opens the page and the page can close it', async () => {
  const other = http.createServer((req, res) => res.end('hello'));
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  const { port } = other.address();
  const dataDir = path.join(root, 'launched');
  const opened = [];
  const open = (url) => opened.push(url);
  let running;
  try {
    running = await launch({ port, dataDir, open });
    assert.ok(running.port > port && running.port < port + 5, 'the next free port');
    const again = await launch({ port, dataDir, open });
    assert.equal(again.port, running.port);
    assert.ok(opened.length === 2 && opened.every((url) => url.startsWith(`${running.url}#ticket=`)) && opened[0] !== opened[1], 'each time with its own pass');
    assert.ok(!opened.join().includes(readKey(dataDir)), 'the key is not in the address: other accounts see the programs that run');
    assert.match(await (await fetch(running.url)).text(), /<title>Atalaya<\/title>/);
  } finally {
    other.close();
    if (running) assert.equal((await fetch(`${running.url}api/app/stop`, { method: 'POST', headers: withKey(dataDir), body: '{}' })).status, 200);
  }
  for (let i = 0; i < 50 && await fetch(running.url).then(() => true, () => false); i++) await new Promise((ok) => setTimeout(ok, 50));
  await assert.rejects(fetch(running.url), 'closed');
});

test('a new version takes the place of an older one that is running, with the same data and port; the older one just opens the new one', async () => {
  const repo = path.join(__dirname, '..');
  const old = path.join(root, 'old');
  for (const dir of ['app', 'core', 'extensions']) fs.cpSync(path.join(repo, dir), path.join(old, dir), { recursive: true });
  fs.writeFileSync(path.join(old, 'package.json'), '{"version": "0.9.0"}');
  const older = require(path.join(old, 'app', 'launch.js'));
  const options = { port: 20000 + Math.floor(Math.random() * 20000), dataDir: path.join(root, 'updated'), open: () => {} };
  let running = await older.launch(options);
  try {
    assert.equal(running.version, '0.9.0');
    const boards = async () => (await (await fetch(`${running.url}api/boards`, { headers: withKey(options.dataDir) })).json()).boards.map((b) => b.id);
    const before = await boards();
    const { port } = running;
    running = await launch(options);
    assert.deepEqual([running.version, running.port, await boards()], [read(path.join(repo, 'package.json')).version, port, before]);
    assert.match(fs.readFileSync(path.join(options.dataDir, 'atalaya-previous.log'), 'utf8'), /^Atalaya: http/, 'what the one before wrote is kept');
    running = await older.launch(options);
    assert.notEqual(running.version, '0.9.0', 'never goes back to the older one');
  } finally {
    await fetch(`${running.url}api/app/stop`, { method: 'POST', headers: withKey(options.dataDir), body: '{}' });
    for (let i = 0; i < 50 && await fetch(running.url).then(() => true, () => false); i++) await new Promise((ok) => setTimeout(ok, 50));
  }
});

test('the page opens in its own window only if the user chose it, and in the browser if that fails', () => {
  const dataDir = fs.mkdtempSync(path.join(root, 'window-'));
  const url = 'http://127.0.0.1:6431/';
  const opened = (prefs, options = {}) => {
    if (prefs !== undefined) fs.writeFileSync(path.join(dataDir, 'prefs.json'), prefs);
    const list = [];
    openPage(url, dataDir, { browser: 'edge', start: (command, args) => list.push([command, ...args]), normal: (x) => list.push(x), ...options });
    return list;
  };
  assert.deepEqual(opened(), [url], 'without preferences');
  assert.deepEqual(opened('{"ownWindow":false}'), [url]);
  assert.deepEqual(opened('{"own'), [url], 'half written');
  assert.deepEqual(opened('{"ownWindow":true}'), [['edge', `--app=${url}`]]);
  assert.deepEqual(opened('{"ownWindow":true}', { browser: '' }), [url], 'without Edge or Chrome');
  const list = [];
  openPage(url, dataDir, { browser: 'edge', start: (command, args, failed) => failed(), normal: (x) => list.push(x) });
  assert.deepEqual(list, [url], 'the browser does not start');
});

test('when it cannot start, the launcher says why in a page', async () => {
  const dataDir = path.join(root, 'broken');
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(dataDir, 'config.json'), '{"packages": ["/does/not/exist <x>"]}');
  const error = await launch({ port: 20000 + Math.floor(Math.random() * 20000), dataDir, open: () => assert.fail('nothing to open') }).then(() => null, (e) => e);
  assert.match(error.message, /does/);
  const file = showError(`${error.message} <b>`, () => {});
  assert.match(fs.readFileSync(file, 'utf8'), /&lt;b>/);
  fs.rmSync(path.dirname(file), { recursive: true });
});

test('the container of compose.yaml says its time, so that the page warns if it is another one; nobody else does', async () => {
  const says = async (options) => {
    const box = createServer(fs.mkdtempSync(path.join(root, 'hour-')), { timers: false, ...options });
    await new Promise((ok) => box.listen(0, '127.0.0.1', ok));
    try { return (await (await fetch(`http://127.0.0.1:${box.address().port}/api/app`)).json()).utcOffset; } finally { box.close(); }
  };
  assert.equal(await says({ container: 'atalaya' }), 0 - new Date().getTimezoneOffset());
  assert.deepEqual([await says({}), await says({ container: 'atalaya-pruebas', environment: { name: 'pruebas', test: true } })], [null, null]);
});

test('in a container the AI settings of the host are out of reach: only the text to copy, which goes through docker', () => {
  const connector = require('../app/connect.js').createConnector({ container: 'atalaya' });
  const { clients, config } = connector.list('http://127.0.0.1:6431');
  assert.deepEqual(clients, []);
  assert.deepEqual([config.mcpServers.atalaya.command, ...config.mcpServers.atalaya.args.slice(0, 4)], ['docker', 'exec', '-i', 'atalaya', 'node']);
  assert.throws(() => connector.set('claude-code', true, 'http://127.0.0.1:6431'), /not found/);
});

test('from Microsoft Store, an AI and the start with the computer go through the alias, which outlives each version', async () => {
  const url = 'http://127.0.0.1:6431';
  const other = path.join(root, 'store');
  fs.mkdirSync(path.join(other, 'Startup'), { recursive: true });
  const connector = createConnector({ home: other, store: true });
  connector.set('cursor', true, url);
  const { command, args } = read(path.join(other, '.cursor', 'mcp.json')).mcpServers.atalaya;
  assert.deepEqual([path.basename(command), args], [ALIAS, ['-e', load('mcp/atalaya-mcp.js')]]);
  const cursor = (c) => c.list(url).clients.find((x) => x.id === 'cursor');
  assert.equal(cursor(connector).state, 'connected');
  assert.deepEqual(cursor(createConnector({ home: other, store: false })).other, { folder: 'Microsoft Store', url: '' }, 'another copy says whose it is');

  if (process.platform !== 'win32') return;
  const desktop = createDesktop({ folders: { desktop: other, startup: path.join(other, 'Startup') }, dataDir: other, store: true });
  await desktop.set('startup', true);
  assert.deepEqual(await desktop.list(), { startup: 'here' });
  const link = fs.readFileSync(path.join(other, 'Startup', 'Atalaya.lnk'));
  assert.ok(link.includes(Buffer.from(`-e "${load('app/launch.js')}" -- --no-open`, 'utf16le')));
  await assert.rejects(desktop.set('desktop', true), /not found/, 'its icon is already in the Start menu');
});

test('a script loaded the way of the Store runs, with its options', () => {
  const copy = path.join(root, 'package dir');
  for (const dir of ['app', 'core', 'extensions']) fs.cpSync(path.join(__dirname, '..', dir), path.join(copy, dir), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'package.json'), path.join(copy, 'package.json'));
  fs.mkdirSync(path.join(copy, 'runtime'));
  const node = path.join(copy, 'runtime', path.basename(process.execPath));
  fs.copyFileSync(process.execPath, node);
  const { stderr, status } = spawnSync(node, [...commandOf('app/launch.js', true).args, '--', '--port', 'x', '--no-open', '--data', path.join(root, 'none')], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /NaN/, 'the launcher read the port');
});

test('the manifest of the Store takes only the versions it admits, and escapes who publishes', () => {
  const identity = { title: 'A & B', name: 'A.B', publisher: 'CN="Ana & Cia"', publisherName: 'Ana & <Cia>' };
  const text = manifestOf(identity, '2.1.0', 'x64');
  assert.ok(text.includes('Version="2.1.0.0"') && text.includes('Publisher="CN=&quot;Ana &amp; Cia&quot;"') && text.includes('Ana &amp; &lt;Cia&gt;') && text.includes('<DisplayName>A &amp; B</DisplayName>') && text.includes('DisplayName="A &amp; B"'));
  for (const bad of ['0.9.0', '2.1', '2.1.0-beta.1']) assert.throws(() => manifestOf(identity, bad, 'x64'), /no admite/);
});

// Una carpeta portátil de mentira, con algo de la persona dentro, y otra de datos.
function portable(name) {
  const dir = path.join(root, name);
  const [app, dataDir] = [path.join(dir, 'Atalaya'), path.join(dir, 'datos')];
  const node = path.join(app, 'runtime', path.basename(process.execPath));
  for (const file of [node, path.join(app, 'app', 'launch.js'), path.join(app, 'package.json'), path.join(app, 'docs', 'ia', 'x.md'), path.join(dataDir, 'boards', 'a.json'), path.join(dataDir, 'prefs.json'), path.join(dataDir, 'atalaya-0123abcd.ico'), path.join(dataDir, 'config.json.12-1.tmp')]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{}');
  }
  return { dir, app, dataDir, node };
}
const none = { desktop: { list: async () => null }, connector: { forget: () => ({ failed: [], copies: [], kept: [] }) } };
const erase = (options, data) => {
  const cwd = process.cwd();
  try { return createUninstaller({ ...none, later: () => {}, ...options }).erase(data); } finally { process.chdir(cwd); }
};

test('uninstalling takes away the copies of the settings of the AIs, which may carry keys, unless they are all the person has left', () => {
  const dir = path.join(root, 'copias');
  fs.mkdirSync(dir);
  const file = path.join(dir, '.claude.json');
  const copy = `${file}.before-atalaya`;
  const settings = JSON.stringify({ mcpServers: { other: { command: 'x', env: { TOKEN: 'secret' } } } });
  const connector = createConnector({ home: dir });
  const connect = () => {
    fs.writeFileSync(file, settings);
    connector.set('claude-code', true, 'http://127.0.0.1:1');
    assert.deepEqual(connector.list('http://127.0.0.1:1').copies, [copy]);
  };
  connect();
  assert.deepEqual(connector.forget(), { failed: [], copies: [copy], kept: [] });
  assert.deepEqual([fs.readdirSync(dir), read(file)], [['.claude.json'], JSON.parse(settings)]);
  assert.deepEqual(connector.list('http://127.0.0.1:1').copies, []);

  // Los ajustes se han estropeado, o ya no están.
  for (const [spoil, failed] of [[() => fs.writeFileSync(file, '{"mcpServers": {"atalaya": {"args": ["/x/atalaya-mcp.js'), ['Claude Code']], [() => fs.rmSync(file), []]]) {
    connect();
    spoil();
    assert.deepEqual(connector.forget(), { failed, copies: [], kept: [copy] });
    assert.equal(fs.readFileSync(copy, 'utf8'), settings);
  }
  // Los usa otra Atalaya: ya la quitará ella.
  connect();
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { atalaya: { command: 'node', args: ['/otra/mcp/atalaya-mcp.js'] } } }));
  assert.deepEqual([connector.forget(), fs.existsSync(copy)], [{ failed: [], copies: [], kept: [] }, true]);
});

test('uninstalling deletes the portable folder and, only if asked, the data; what is not of Atalaya stays', () => {
  const one = portable('quitar');
  assert.deepEqual(erase({ dataDir: one.dataDir, root: one.app, execPath: one.node }, false), []);
  assert.deepEqual([fs.existsSync(one.app), fs.readdirSync(one.dataDir).length], [false, 4]);

  const two = portable('quitar todo');
  for (const dir of [two.app, two.dataDir]) fs.writeFileSync(path.join(dir, 'mis notas.txt'), 'mío');
  // Un enlace a otra carpeta: se va el enlace, no lo que hay al otro lado.
  const other = path.join(two.dir, 'otra');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'foto.txt'), 'mío');
  fs.symlinkSync(other, path.join(two.dataDir, 'packages'), 'junction');
  assert.deepEqual(erase({ dataDir: two.dataDir, root: two.app, execPath: two.node }, true), [two.dataDir, two.app]);
  assert.deepEqual([two.app, two.dataDir, other].map((dir) => fs.readdirSync(dir)), [['mis notas.txt'], ['mis notas.txt'], ['foto.txt']]);
});

test('uninstalling never deletes a clone nor another folder that is not the portable one', () => {
  const { app, dataDir } = portable('clon');
  assert.deepEqual(erase({ dataDir, root: app, execPath: process.execPath }, false), []);
  assert.equal(fs.existsSync(path.join(app, 'app', 'launch.js')), true);
});

test('on Windows, what is in use is deleted when the program ends', { skip: process.platform !== 'win32' }, async () => {
  const { app, dataDir, node } = portable('en uso ñ $x');
  fs.copyFileSync(process.execPath, node);
  const script = `require(process.argv[1]).createUninstaller({ dataDir: process.argv[2], root: process.argv[3] }).erase(true)`;
  const ran = spawnSync(node, ['-e', script, path.join(__dirname, '..', 'app', 'uninstall.js'), dataDir, app], { cwd: app, encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stderr);
  for (let i = 0; i < 300 && fs.existsSync(app); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.deepEqual([fs.existsSync(app), fs.existsSync(dataDir)], [false, false]);
});

test('on Windows, an Atalaya installed again in the same folder is not deleted', { skip: process.platform !== 'win32' }, async () => {
  const { app, dataDir, node } = portable('otra vez');
  fs.copyFileSync(process.execPath, node);
  // Con algo de la persona dentro, la carpeta se queda y el borrado sigue probando.
  fs.writeFileSync(path.join(app, 'mis notas.txt'), 'mío');
  const script = `require(process.argv[1]).createUninstaller({ dataDir: process.argv[2], root: process.argv[3] }).erase(true)`;
  assert.equal(spawnSync(node, ['-e', script, path.join(__dirname, '..', 'app', 'uninstall.js'), dataDir, app], { cwd: app }).status, 0);
  for (let i = 0; i < 300 && fs.existsSync(path.dirname(node)); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.equal(fs.existsSync(path.dirname(node)), false);
  // Enseguida, sin darle tiempo a otra vuelta: lo ya borrado no se vuelve a borrar.
  fs.mkdirSync(path.dirname(node));
  fs.writeFileSync(node, 'nueva');
  await new Promise((ok) => setTimeout(ok, 2000));
  assert.equal(fs.existsSync(node), true);
  // Sin nada suyo, el borrado termina.
  fs.rmSync(app, { recursive: true });
});

test('the page uninstalls: first it disconnects this copy, with the server still running, and it deletes when it has ended', async () => {
  const place = path.join(root, 'desinstalar');
  const [own, dataDir] = [path.join(place, 'home'), path.join(place, 'data')];
  fs.mkdirSync(own, { recursive: true });
  const mine = { command: 'node', args: [MCP], env: { ATALAYA_URL: 'http://127.0.0.1:1' } };
  fs.writeFileSync(path.join(own, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { atalaya: mine, other: { command: 'x' } } }));
  fs.mkdirSync(path.join(own, '.cursor'));
  const theirs = { mcpServers: { atalaya: { command: 'node', args: ['/otra/mcp/atalaya-mcp.js'] } } };
  fs.writeFileSync(path.join(own, '.cursor', 'mcp.json'), JSON.stringify(theirs));
  let last;
  const cwd = process.cwd();
  const it = createServer(dataDir, { home: own, folders, timers: false, onStop: (then) => { last = then; } });
  await new Promise((ok) => it.listen(0, '127.0.0.1', ok));
  const post = (body) => fetch(`http://127.0.0.1:${it.address().port}/api/app/uninstall`, { method: 'POST', headers: json, body: JSON.stringify(body) });
  try {
    assert.equal((await post({})).status, 400);
    assert.equal(last, undefined);
    const res = await post({ data: true });
    const { failed, copies, kept } = await res.json();
    assert.deepEqual([res.status, failed, copies, kept], [200, [], [path.join(own, '.claude.json.before-atalaya')], []]);
    assert.deepEqual(read(path.join(own, '.claude.json')), { theme: 'dark', mcpServers: { other: { command: 'x' } } });
    assert.deepEqual(read(path.join(own, '.cursor', 'mcp.json')), theirs);
    assert.equal(fs.existsSync(path.join(dataDir, 'boards')), true, 'nothing is deleted while it runs');
    it.close();
    last();
    assert.equal(fs.existsSync(dataDir), false);
    assert.equal(fs.existsSync(MCP), true, 'the repo is not touched');
  } finally { it.close(); process.chdir(cwd); }
  assert.equal((await api('POST', '/uninstall', { data: true })).status, 404, 'a server that cannot be closed cannot be uninstalled');
});
