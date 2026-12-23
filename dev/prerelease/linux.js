'use strict';
// Carril de Linux: la carpeta portátil, hecha en un Linux de verdad, en un Ubuntu y un Fedora recién instalados: sin Node ni nada
// nuestro, y con una persona que no es administradora. Lo que se hace dentro está en in-linux.js.

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const exec = promisify(execFile);
const root = path.join(__dirname, '..', '..');
const DISTROS = ['ubuntu:latest', 'fedora:latest'];
const USER = 'ana';
const docker = (...args) => exec('docker', args, { maxBuffer: 1e7 }).then(({ stdout }) => stdout, (e) => { throw new Error((e.stderr || e.message).trim().split('\n').slice(-3).join(' · ')); });

/** @param {{ out: string }} options */
async function run({ out }) {
  const folder = path.join(out, 'linux');
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  await docker('info', '--format', '{{.ServerVersion}}');
  // El Node de la imagen oficial, como el que usa release.yml.
  await docker('run', '--rm', '-v', `${root}:/repo:ro`, '-v', `${folder}:/out`, 'node:24-slim', 'node', '/repo/dev/build-portable.js', '--out', '/out');
  const file = fs.readdirSync(folder).find((name) => name.endsWith('.tar.gz'));
  if (!file) throw new Error('no se ha creado la carpeta portátil');
  return Promise.all(DISTROS.map(async (image) => {
    const script = [
      `useradd -m ${USER}`, `mkdir "/home/${USER}/con espacio"`, `tar -xzf /in/atalaya.tar.gz -C "/home/${USER}/con espacio"`, `chown -R ${USER} /home/${USER}`,
      `cd / && HOME=/home/${USER} exec "/home/${USER}/con espacio/Atalaya/runtime/node" /in/check.js`,
    ].join(' && ');
    try {
      const said = await docker('run', '--rm', '--pull', 'always', '--quiet', '-v', `${path.join(folder, file)}:/in/atalaya.tar.gz:ro`, '-v', `${path.join(__dirname, 'in-linux.js')}:/in/check.js:ro`, image, 'bash', '-c', script);
      return JSON.parse(said.trim().split('\n').at(-1) ?? '');
    } catch (e) {
      return { name: image, checks: [{ name: 'la prueba termina', ok: false, detail: e.message }] };
    }
  }));
}

module.exports = { run };
