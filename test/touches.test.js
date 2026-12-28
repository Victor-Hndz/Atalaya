'use strict';
// Qué toca una extensión, sin ejecutarla (app/touches.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { touchesOf } = require('../app/touches.js');

// Lo que toca una extensión con esos ficheros; en corto: solo lo que no está vacío.
function look(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-touches-'));
  try {
    for (const [name, content] of Object.entries({ 'extension.json': {}, ...files })) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    return touchesOf(dir);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const server = (code, manifest = {}) => look({ 'extension.json': manifest, 'server.js': code });

test('the six of Atalaya say what they touch, and declare all of it', () => {
  const found = Object.fromEntries(fs.readdirSync(path.join(__dirname, '..', 'extensions'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
    const x = touchesOf(path.join(__dirname, '..', 'extensions', d.name));
    assert.deepEqual([x.hidden, ...['programs', 'sites', 'folders'].flatMap((kind) => x[kind]?.undeclared ?? [])], [[]], d.name);
    return [d.name, [x.server, x.programs?.what ?? [], x.sites?.what ?? [], Boolean(x.folders)]];
  }));
  assert.deepEqual(found, {
    'azure-prs': [true, ['az', 'taskkill', 'pkill'], ['dev.azure.com', 'visualstudio.com'], true],
    docker: [true, ['docker'], [], true],
    git: [false, [], [], false],
    github: [true, ['gh'], ['github.com'], false],
    hours: [true, [], ['festivos.io'], false],
    share: [true, ['cmd', 'explorer', 'open', 'xdg-open'], [], true],
  });
});

test('what it does and does not declare is told apart from what it declares', () => {
  const code = "const { execFile } = require('node:child_process'); const fs = require('fs'); execFile('C:/Windows/powershell.exe', []); execFile(\"gh\", []); fetch('https://api.github.com/x'); fetch('https://evil.example/x');";
  const all = server(code, { programs: ['gh'], touches: { sites: ['github.com'] } });
  assert.deepEqual(all.programs, { what: ['gh'], undeclared: ['powershell'] });
  assert.deepEqual(all.sites, { what: ['github.com'], undeclared: ['evil.example'] });
  assert.deepEqual(all.folders, { what: [], undeclared: [''] });
  assert.deepEqual(server("require('fs')", { touches: { folders: { en: 'the photos' } } }).folders, { what: [{ es: 'the photos', en: 'the photos' }], undeclared: [] });
  assert.deepEqual(server("const run = require('child_process').execFile; run(x)").programs, { what: [], undeclared: [''] }, 'it is not known which');
  assert.deepEqual(server("import net from 'node:net'").sites, { what: [], undeclared: [''] });
  // github.com.evil.example no es github.com.
  assert.deepEqual(server("fetch('https://github.com.evil.example')", { touches: { sites: ['github.com'] } }).sites?.undeclared, ['github.com.evil.example']);
});

test('code that cannot be followed is said, with its file', () => {
  for (const code of ["eval('1')", "new Function('x')", "require('f' + 's')", "require('\\x66s')", 'const r = require;\nr("fs")', "process.binding('fs')", "process.getBuiltinModule('fs')", "globalThis['fet' + 'ch']", "await import(name)", "require('node:vm')", "require('../fuera.js')", "require('./datos.txt')", "require('./x.test.js')", "require('otra')", "require('/tmp/x.js')"]) {
    assert.deepEqual(look({ 'extension.json': {}, 'server.js': code, 'x.test.js': '' }).hidden, ['server.js'], code);
  }
  assert.deepEqual(server("const a = require('./a'); const m = require('./extension.json'); if (require.main === module) x();\n// this may require care", {}).hidden, ['server.js'], './a is not there');
  assert.deepEqual(look({ 'server.js': "require('./lib/a')", 'lib/a.js': "require('fs')", 'lib/a.test.js': "require('child_process')" }), { server: true, page: false, programs: null, sites: null, folders: { what: [], undeclared: [''] }, hidden: [] });
});

test('one without code, one that only changes the page, and a package with two', () => {
  assert.deepEqual(look({}), { server: false, page: false, programs: null, sites: null, folders: null, hidden: [] });
  assert.deepEqual(look({ 'page.js': "const T = { fetch: 'Traer' }; ctx.api('GET', ctx.url('x')); T['fetch']; /a/.exec('b');" }), { server: false, page: true, programs: null, sites: null, folders: null, hidden: [] });
  const both = look({ 'extensions/a/extension.json': { programs: ['gh'] }, 'extensions/a/server.js': "require('../b/lib.js')", 'extensions/b/extension.json': { touches: { sites: ['b.example'] } }, 'extensions/b/lib.js': '' });
  assert.deepEqual([both.server, both.programs?.what, both.sites?.what, both.hidden], [true, ['gh'], ['b.example'], []]);
});

test('a manifest from someone else only gives short texts', () => {
  const x = server('', { programs: 'gh', touches: { programs: [{ a: 1 }, 'x'.repeat(500)], sites: [null, 3], folders: { en: 'y'.repeat(900) } } });
  assert.deepEqual([x.programs?.what[0].length, x.sites, x.folders?.what[0].en.length], [80, null, 200]);
  assert.doesNotThrow(() => look({ 'extension.json': 'no es JSON' }));
  assert.doesNotThrow(() => server('', { touches: null }));
});
