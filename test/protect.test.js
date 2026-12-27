'use strict';
// Las claves protegidas con la cuenta del sistema: qué se guarda, qué pasa con otra cuenta y cómo se pasan las de antes.

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MARK, systemStore, createVault, copyKeys } = require('../app/protect.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-protect-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let made = 0;
const folder = () => { const dir = path.join(root, `d${++made}`); fs.mkdirSync(dir); return dir; };
const raw = (file) => fs.readFileSync(file, 'utf8');

// Un almacén por cuenta. how: windows, para poder copiar la carpeta de una a otra.
function account({ broken = () => false } = {}) {
  const kept = new Map();
  let calls = 0;
  return {
    how: 'windows', kept, calls: () => calls,
    put: (id, key) => { calls++; if (broken()) throw new Error('no answer'); kept.set(id, key); return 'caja'; },
    get: (id) => { calls++; if (broken()) throw new Error('no answer'); return kept.get(id) ?? ''; },
    drop: (id) => { kept.delete(id); },
  };
}

test('a key that was unprotected gets protected on its own, and the system is asked only once', () => {
  const dir = folder();
  const file = path.join(dir, 'ext', 'share', 'uno', 'key');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'secreta\n');
  const store = account();
  const vault = createVault(dir, { store });
  assert.equal(vault.status(), '');
  assert.equal(vault.read(file), 'secreta');
  assert.ok(raw(file).startsWith(MARK) && !raw(file).includes('secreta'));
  assert.ok(![...store.kept.values()].some((key) => raw(path.join(dir, 'vault.json')).includes(key)));
  vault.write(path.join(dir, 'otra'), 'dos');
  assert.deepEqual([vault.read(file), vault.read(path.join(dir, 'otra')), vault.read(path.join(dir, 'nada')), vault.status()], ['secreta', 'dos', '', 'on']);
  assert.equal(store.calls(), 2, 'kept and read back');
  const next = createVault(dir, { store });
  assert.deepEqual([next.read(file), next.read(path.join(dir, 'otra')), store.calls()], ['secreta', 'dos', 3]);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['key'], 'no copy is left');
  const text = raw(file);
  fs.writeFileSync(file, text.slice(0, -4) + (text.endsWith('AAAA') ? 'BBBB' : 'AAAA'));
  assert.throws(() => next.read(file), 'changed by hand');
});

test('with another account they cannot be read, nothing is lost by trying, and new ones can be written', () => {
  const dir = folder();
  const file = path.join(dir, 'key');
  const ana = account();
  createVault(dir, { store: ana }).write(file, 'de ana');
  const before = raw(file);
  for (const store of [account(), { ...account(), how: 'mac' }, null]) {
    const other = createVault(dir, { store });
    assert.throws(() => other.read(file), /cannot be opened/);
    assert.equal(other.status(), 'closed');
    assert.equal(raw(file), before);
  }
  const eva = createVault(dir, { store: account() });
  eva.write(file, 'de eva');
  assert.deepEqual([eva.read(file), eva.status()], ['de eva', 'on']);
  const lost = fs.readdirSync(dir).filter((name) => name.includes('-lost-'));
  assert.equal(lost.length, 2, 'the key and its vault are set aside');
  assert.equal(raw(path.join(dir, lost.find((name) => name.startsWith('key')) ?? '')), before);
});

test('if the system does not answer now, nothing is replaced, and it is tried again later', () => {
  const dir = folder();
  const file = path.join(dir, 'key');
  let down = false;
  let clock = 0;
  const store = account({ broken: () => down });
  createVault(dir, { store }).write(file, 'una');
  down = true;
  const vault = createVault(dir, { store, now: () => clock });
  const { error } = console;
  console.error = () => {};
  assert.throws(() => vault.read(file), /cannot be opened/);
  assert.throws(() => vault.write(file, 'dos'), /try again/);
  const calls = store.calls();
  assert.throws(() => vault.read(file));
  assert.equal(store.calls(), calls, 'it is not asked at every step');
  console.error = error;
  down = false;
  clock = 61000;
  assert.deepEqual([vault.read(file), fs.readdirSync(dir).sort()], ['una', ['key', 'vault.json']]);
});

test('without somewhere to keep them, or if it does not give back what it kept, they stay as they were', () => {
  const { error } = console;
  console.error = () => {};
  for (const store of [null, account({ broken: () => true }), { ...account(), get: () => 'otra' }]) {
    const dir = folder();
    const vault = createVault(dir, { store });
    fs.writeFileSync(path.join(dir, 'key'), 'clara');
    assert.equal(vault.read(path.join(dir, 'key')), 'clara');
    vault.write(path.join(dir, 'otra'), 'nueva');
    assert.deepEqual([raw(path.join(dir, 'key')), raw(path.join(dir, 'otra')), vault.status(), fs.existsSync(path.join(dir, 'vault.json'))], ['clara', 'nueva', 'off', false]);
  }
  console.error = error;
  assert.equal(systemStore({ container: 'x' }), null);
});

test('a copy to take to another computer: there it works and gets protected again', () => {
  const dir = folder();
  const vault = createVault(dir, { store: account() });
  const names = ['signing-key.pem', path.join('ext', 'share', 'identity.json'), path.join('ext', 'share', 'uno', 'key')];
  for (const name of names) vault.write(path.join(dir, name), `clave de ${name}`);
  const target = path.join(root, 'copia');
  assert.deepEqual(copyKeys(dir, target, vault).sort(), names.sort());
  assert.throws(() => copyKeys(dir, target, vault), /already exists/);
  const there = createVault(target, { store: account() });
  for (const name of names) {
    assert.equal(raw(path.join(target, name)), `clave de ${name}`);
    assert.equal(there.read(path.join(target, name)), `clave de ${name}`);
    assert.ok(raw(path.join(target, name)).startsWith(MARK));
  }
  const closed = path.join(root, 'copia2');
  assert.throws(() => copyKeys(dir, closed, createVault(dir, { store: account() })));
  assert.equal(fs.existsSync(closed), false);
});

test('Linux: the key goes in through the input, and "it is not there" is not the same as "it does not answer"', () => {
  const kept = new Map();
  let answer = null;
  const seen = [];
  const run = (exe, args, input = '') => {
    seen.push([exe, ...args].join(' '));
    const id = args.at(-1);
    if (answer) return answer;
    if (args[0] === 'store') kept.set(id, input);
    if (args[0] === 'clear') kept.delete(id);
    return { status: args[0] !== 'lookup' || kept.has(id) ? 0 : 1, out: args[0] === 'lookup' ? kept.get(id) ?? '' : '', err: '', missing: false };
  };
  const dir = folder();
  const file = path.join(dir, 'key');
  const vault = () => createVault(dir, { store: systemStore({ platform: 'linux', run }) });
  vault().write(file, 'una');
  assert.equal(vault().read(file), 'una');
  assert.ok(!seen.some((line) => [...kept.values()].some((key) => line.includes(key))));
  const { error } = console;
  console.error = () => {};
  answer = { status: 1, out: '', err: 'Cannot autolaunch D-Bus', missing: false };
  assert.throws(() => vault().write(file, 'dos'), /try again/);
  console.error = error;
  answer = null;
  vault().forget();
  assert.equal(kept.size, 0);
  assert.throws(() => vault().read(file), /cannot be opened/);
});

test('the real one of this system', { skip: !['win32', 'darwin'].includes(process.platform) && 'no key store' }, () => {
  // En Mac, un llavero solo para esto: el de la persona no se toca.
  const keychain = process.platform === 'darwin' ? path.join(root, 'prueba con espacio.keychain-db') : '';
  if (keychain) for (const args of [['create-keychain', '-p', 'x', keychain], ['unlock-keychain', '-p', 'x', keychain]]) execFileSync('/usr/bin/security', args);
  try {
    const store = /** @type {NonNullable<ReturnType<typeof systemStore>>} */ (systemStore({ keychain }));
    const dir = folder();
    const file = path.join(dir, 'key');
    createVault(dir, { store }).write(file, 'secreta ñ');
    assert.ok(raw(file).startsWith(MARK));
    assert.equal(createVault(dir, { store }).read(file), 'secreta ñ');
    // Lo que Windows no puede abrir (de otra cuenta, o cambiado) y lo que no está en el llavero.
    const saved = JSON.parse(raw(path.join(dir, 'vault.json')));
    const box = saved.box && Buffer.from(saved.box, 'base64').fill(7, 60, 70).toString('base64');
    assert.equal(store.get('no-esta', box), '');
    createVault(dir, { store }).forget();
    if (keychain) assert.throws(() => createVault(dir, { store }).read(file), /cannot be opened/);
  } finally {
    if (keychain) execFileSync('/usr/bin/security', ['delete-keychain', keychain]);
  }
});

test('the key for signing extensions: it is kept, and one that does not open is not replaced by another', () => {
  const { sign, signerOf } = require('../app/sign.js');
  const dir = folder();
  const pem = path.join(folder(), 'signing-key.pem');
  fs.writeFileSync(path.join(dir, 'extension.json'), '{"name":"mia"}');
  const signer = sign(dir, pem);
  assert.match(raw(pem), /BEGIN PRIVATE KEY/);
  const store = account();
  const vault = () => createVault(path.dirname(pem), { store });
  assert.equal(sign(dir, pem, vault()), signer, 'the same one, now protected');
  assert.ok(raw(pem).startsWith(MARK));
  assert.deepEqual([sign(dir, pem, vault()), signerOf(dir)], [signer, signer]);
  const before = raw(pem);
  assert.throws(() => sign(dir, pem, createVault(path.dirname(pem), { store: account() })), /cannot be opened/);
  assert.equal(raw(pem), before);
});

test('uninstalling with the data takes the vault away, unless it opens the key for signing extensions', () => {
  const { execFileSync: run } = require('node:child_process');
  const script = 'require(process.argv[1]).createUninstaller({ dataDir: process.argv[2], root: process.argv[3] }).erase(true)';
  for (const [names, left] of [[['vault.json', 'vault-lost-12.json', 'key'], null], [['vault.json', 'signing-key.pem', 'key'], ['signing-key.pem', 'vault.json']]]) {
    const dir = folder();
    for (const name of names) fs.writeFileSync(path.join(dir, name), '{}');
    run(process.execPath, ['-e', script, path.join(__dirname, '..', 'app', 'uninstall.js'), dir, folder()]);
    assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null, left);
  }
});
