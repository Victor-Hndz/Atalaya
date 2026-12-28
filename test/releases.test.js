'use strict';
// Las novedades de cada versión y el diagnóstico.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');
const { notesOf, versions, problemsOf, bodyOf, readBody } = require('../app/releases.js');
const { diagnose, diskOf } = require('../app/diagnose.js');
const { version } = require('../package.json');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-releases-'));
let server;
const api = async (method, url, body) => (await fetch(`http://127.0.0.1:${server.address().port}/api/${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();

before(async () => {
  // Una extensión privada (de una carpeta) y una rota, con nombres que no deben salir en ningún informe.
  for (const [name, atalaya] of [['clientes-acme', '>=2.0.0'], ['nominas-acme', '>=1.0.0 <2.0.0']]) {
    const dir = path.join(root, 'data', 'extensions', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'extension.json'), JSON.stringify({ name, version: '1.0.0', atalaya, programs: ['acme-cli'], description: 'x' }));
    fs.writeFileSync(path.join(dir, '.origin.json'), JSON.stringify({ source: path.join(root, 'red', name), commit: 'a'.repeat(40), private: true }));
  }
  server = createServer(path.join(root, 'data'), { timers: false, home: path.join(root, 'home') });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
});
after(() => { server.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }); });

test('every version says what changes, what to do and what extension publishers do, in both languages', () => {
  assert.ok(versions().includes(version), `write docs/releases/${version}.es.md and .en.md`);
  assert.deepEqual(versions().flatMap((v) => problemsOf(v)), []);
  const dir = path.join(root, 'notas');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, '3.0.0.es.md'), '## Qué cambia\n\n- Algo.\n\n## Qué tienes que hacer\n\n## Si publicas extensiones\n\nNada.\n');
  assert.deepEqual(problemsOf('3.0.0', dir).filter((p) => p.includes('.es.')), ['docs/releases/3.0.0.es.md: falta «Qué tienes que hacer»'], 'an empty section is a missing one');
  assert.equal(problemsOf('3.0.0', dir).length, 4);
  fs.appendFileSync(path.join(dir, '3.0.0.es.md'), '\n[aquí](guide.html)\n');
  assert.equal(problemsOf('3.0.0', dir).length, 5, 'a relative link goes nowhere on GitHub');
});

test('the note of a release is read back by language, without what GitHub adds', () => {
  assert.deepEqual(readBody(`${bodyOf(version)}\n## What's Changed\n* algo`), notesOf(version));
  assert.deepEqual(readBody('una nota escrita a mano'), { en: '', es: '' });
  assert.deepEqual(readBody(undefined), { en: '', es: '' });
});

test('the page gets the notes of the version that is running', async () => {
  assert.deepEqual(await api('GET', 'app/notes'), { version, notes: notesOf(version) });
});

test('the check-up finds what is wrong, and its report carries nothing private', async () => {
  const { board } = await api('POST', 'boards', { title: 'Proyecto Secreto' });
  await api('POST', `boards/${board.id}/cards`, { title: 'Despedir a Paco' });
  await api('PUT', `boards/${board.id}/extensions`, { 'clientes-acme': {} });
  const { checks, report } = await api('GET', 'app/diagnosis');
  const ids = checks.map((c) => `${c.level} ${c.id}`);
  for (const id of ['ok dData', 'bad dExtBroken', 'warn dProgram', 'ok dVersionUnknown', 'ok dAiNone']) assert.ok(ids.includes(id), `${id} in ${ids}`);
  assert.deepEqual(checks.find((c) => c.id === 'dProgram').args, ['acme-cli', 'clientes-acme'], 'the user does see it');
  assert.doesNotMatch(report, /acme|Secreto|Paco/i);
  for (const secret of [os.homedir(), root, os.userInfo().username, os.hostname()]) assert.ok(!report.toLowerCase().includes(secret.toLowerCase()), secret);
  assert.match(report, /Extensions on: 1 private/);
  assert.match(report, /Not working: 1 private/);
  assert.deepEqual(fs.readdirSync(path.join(root, 'data')).filter((f) => f.startsWith('.diagnosis')), []);
});

test('each thing that can go wrong has its check', () => {
  const base = {
    version: '2.1.0', updates: 'off', lang: 'es', boards: [{ cards: [], extensions: { quitada: {} } }], data: { writable: false, size: 0, free: 1 }, extensions: [{ name: 'vieja', version: '1', active: true, deprecated: 'usa otra', programs: [{ name: 'gh', found: true }] }], broken: [], packages: [],
    setup: { shortcuts: { desktop: 'other', startup: 'none' }, update: { kind: 'git', checked: 'x', error: 'no', latest: { version: '2.2.0' } }, ai: { clients: [{ name: 'A', state: 'connected' }, { name: 'B', state: 'other' }, { name: 'C', state: 'unreadable' }] } },
  };
  const ids = (more) => diagnose({ ...base, ...more }).checks.map((c) => c.id);
  assert.deepEqual(ids(), ['dDataLocked', 'dDiskUnknown', 'dVersionOld', 'dUpdateError', 'dExtOld', 'dExtMissing', 'dPrograms', 'dAiOther', 'dAiUnreadable', 'dAi', 'dShortcut']);
  assert.equal(ids({ data: { writable: true, size: 0, free: 1 } })[0], 'dDataSpace');
  assert.equal(ids({ data: { writable: true, size: 0, free: null } })[0], 'dData');
  const wrong = diagnose({ ...base, data: { writable: true, size: 0, free: null }, unreadable: [{ id: 'x', title: 'Secreto', file: 'a', copy: true }, { id: 'y', title: 'Otro', file: 'c', copy: false }], lost: [{ title: 'Secreto', lines: 2 }] });
  assert.deepEqual(wrong.checks.slice(0, 3).map((c) => c.id), ['dBoard', 'dBoardAlone', 'dHistory']);
  assert.match(wrong.report, /Not readable: 2 boards, 2 lines of history/);
  assert.doesNotMatch(wrong.report, /Secreto|Otro/);
});

test('the disk of the data: encrypted, not encrypted or unknown on each system, and never in the report', async () => {
  const state = (dir, platform, answers, more = {}) => diskOf(dir, { platform, release: '6.1', run: async (exe, args, env) => [answers].flat()[/lsblk/.test(exe) ? 1 : 0], ...more });
  for (const [expected, dir, platform, answers, more] of [
    ['on', 'C:\\Users\\ana', 'win32', '1'], ['off', 'C:\\Users\\ana', 'win32', '2'], ['off', 'D:\\x', 'win32', '5'], ['unknown', 'C:\\x', 'win32', '3'], ['unknown', 'C:\\x', 'win32', ''], ['unknown', '\\\\server\\share', 'win32', '1'],
    ['on', '/Users/ana', 'darwin', 'FileVault is On.'], ['off', '/Users/ana', 'darwin', 'FileVault is Off.'], ['unknown', '/Users/ana', 'darwin', ''], ['unknown', '/Volumes/usb/x', 'darwin', 'FileVault is On.'],
    ['on', '/home/ana', 'linux', ['/dev/mapper/home', 'lvm\ncrypt\npart\ndisk']], ['off', '/home/ana', 'linux', ['/dev/sda2', 'part\ndisk']], ['unknown', '/home/ana', 'linux', ['/dev/sda2', '']], ['unknown', '/home/ana', 'linux', ['tank/home', 'disk']], ['unknown', '/home/ana', 'linux', ''],
    ['unknown', '/data', 'linux', ['/dev/sda2', 'part\ndisk'], { container: true }], ['unknown', '/home/ana', 'linux', ['/dev/sdc', 'disk'], { release: '5.15-microsoft-standard-WSL2' }], ['unknown', '/home/ana', 'freebsd', '1'],
  ]) assert.equal(await state(dir, platform, answers, more), expected, `${platform} ${dir} ${answers}`);

  const base = { version: '2.3.0', updates: 'off', lang: 'es', boards: [], data: { writable: true, size: 0, free: null }, extensions: [], broken: [], packages: [], setup: { update: { kind: 'git' }, ai: { clients: [] } } };
  const reports = new Set();
  for (const [disk, platform, id] of [['on', 'win32', 'ok dDisk'], ['unknown', 'win32', 'ok dDiskUnknown'], ['off', 'win32', 'warn dDiskWindows'], ['off', 'darwin', 'warn dDiskMac'], ['off', 'linux', 'warn dDiskLinux']]) {
    const { checks, report } = diagnose({ ...base, disk, platform });
    assert.ok(checks.some((c) => `${c.level} ${c.id}` === id), id);
    reports.add(report);
  }
  assert.equal(reports.size, 1, 'the report, which is public, is the same');
  assert.doesNotMatch([...reports][0], /encrypt|bitlocker|filevault/i);
});

test('the answers for the OpenSSF badge have a value it admits and point to files that exist', () => {
  const root = path.join(__dirname, '..');
  const answers = Object.entries(JSON.parse(fs.readFileSync(path.join(root, '.bestpractices.json'), 'utf8')));
  for (const [key, value] of answers) {
    if (key.endsWith('_status')) assert.ok(['Met', 'Unmet', 'N/A'].includes(value), key);
    for (const [, file] of value.matchAll(/\/(?:blob|tree)\/main\/([^\s,#]+)/g)) assert.ok(fs.existsSync(path.join(root, file.replace(/\.$/, ''))), `${key}: ${file}`);
  }
});
