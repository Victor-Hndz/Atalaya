#!/usr/bin/env node
'use strict';
// Comprueba la versión recién publicada como la recibe una persona: una carpeta portátil antigua la encuentra en GitHub, comprueba su
// huella, se cambia por ella y arranca. Lo pasa release.yml en cada sistema al terminar de publicar.
//
//   node dev/check-release.js     la versión de package.json tiene que ser la última publicada

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { HEADER, readKey } = require('../app/key.js');
const { createUpdater, fileOf } = require('../app/update.js');
const { version, repository } = require('../package.json');

const PORT = 6458;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// GitHub limita las preguntas sin sesión por dirección, y los equipos de la CI la comparten.
const withToken = (url, options) => fetch(url, process.env.GH_TOKEN && url.startsWith('https://api.github.com/') ? { ...options, headers: { ...options.headers, authorization: `Bearer ${process.env.GH_TOKEN}` } } : options);

/** @param {{ expected?: string, request?: any, tries?: number }} [options] */
async function checkRelease({ expected = version, request = withToken, tries = 10 } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya release '));
  const root = path.join(temp, 'Atalaya');
  const node = path.join(root, 'runtime', path.basename(process.execPath));
  try {
    fs.mkdirSync(path.dirname(node), { recursive: true });
    fs.copyFileSync(process.execPath, node);
    fs.writeFileSync(path.join(root, 'package.json'), '{"name": "atalaya", "version": "0.0.1"}');
    const updater = createUpdater({ repository: repository.url, root, execPath: node, request });
    let found = await updater.check();
    // GitHub puede tardar un poco en dar por última la recién publicada.
    for (let i = 1; i < tries && found.latest?.version !== expected; i++) { await wait(6000); found = await updater.check(); }
    assert.equal(found.latest?.version, expected, `la última publicada es ${found.latest?.version ?? 'ninguna'}, no ${expected}`);
    assert.ok(found.canInstall, 'no está el fichero de este sistema');
    assert.ok(found.latest.notes.es && found.latest.notes.en, 'faltan las novedades en los dos idiomas');
    const link = await request(`${repository.url}/releases/latest/download/${fileOf('')}`, { method: 'HEAD' });
    assert.ok(link.ok, `el enlace de la web y del README no baja nada: ${link.status}`);
    await updater.install();
    execFileSync(node, [path.join(root, 'app', 'launch.js'), '--no-open', '--port', String(PORT), '--data', path.join(temp, 'datos')], { stdio: 'inherit' });
    const url = `http://127.0.0.1:${PORT}/api/app`;
    const app = await (await fetch(url)).json();
    await fetch(`${url}/stop`, { method: 'POST', headers: { 'content-type': 'application/json', [HEADER]: readKey(path.join(temp, 'datos')) }, body: '{}' });
    assert.equal(app.version, expected);
    for (let i = 0; i < 50 && await fetch(url).then(() => true, () => false); i++) await wait(100);
    return found.latest.url;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

module.exports = { checkRelease };

if (require.main === module) checkRelease().then((url) => console.log(`${process.platform} ${process.arch}: ${url} se instala y arranca`), (e) => { console.error(e.message); process.exitCode = 1; });
