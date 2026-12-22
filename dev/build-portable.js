#!/usr/bin/env node
'use strict';
// Crea la carpeta portátil para Windows: Atalaya con el node.exe que ejecuta este script, para usarla sin instalar nada y sin ser
// administrador. Deja dist/Atalaya/, dist/Atalaya-<versión>-win-<arquitectura>.zip y, al lado, la lista de lo que lleva dentro
// (.cdx.json), para saber si un fallo conocido de Node o de sus bibliotecas afecta a esa versión.
//
//   node dev/build-portable.js [--out dist]

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { version } = require('../package.json');

if (process.platform !== 'win32') {
  console.error('La carpeta portátil lleva el Node de este equipo: hay que crearla en Windows.');
  process.exit(1);
}

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const out = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(root, 'dist'));
const folder = path.join(out, 'Atalaya');
const zip = path.join(out, `Atalaya-${version}-win-${process.arch}.zip`);
const list = zip.replace(/\.zip$/, '.cdx.json');
const license = path.join(path.dirname(process.execPath), 'LICENSE');
if (!fs.existsSync(license)) {
  console.error(`Falta ${license}: la licencia de Node tiene que ir con node.exe. Usa un Node instalado desde nodejs.org.`);
  process.exit(1);
}

// En ASCII: la consola de cada equipo usa su propia página de códigos.
const START = `@echo off
if not exist "%~dp0runtime\\node.exe" (
  echo.
  echo  Primero extrae el zip entero: clic derecho en el, "Extraer todo", y abre Atalaya desde la carpeta extraida.
  echo  First extract the whole zip: right click on it, "Extract all", and open Atalaya from the extracted folder.
  echo.
  pause
  exit /b 1
)
start "Atalaya" /min "%~dp0runtime\\node.exe" "%~dp0app\\launch.js"
`;

const README = `ATALAYA ${version}

ESPAÑOL
1. Extrae el zip entero y deja la carpeta «Atalaya» donde quieras (por ejemplo, en Documentos).
2. Haz doble clic en «Atalaya». Se abre en tu navegador; no se instala nada ni hacen falta permisos de administrador.
   Si Windows pregunta es porque el zip viene de internet y no va firmado. Para que no pregunte, antes de extraerlo: clic derecho
   en el zip, «Propiedades», marca «Desbloquear» y acepta.
3. La primera vez, la bienvenida te ayuda a poner tu nombre y a crear un acceso directo con su icono en el escritorio.

Para actualizar: en «Guía y ayuda», «En tu equipo», elige si quieres que Atalaya busque versiones nuevas. A mano: cierra Atalaya con «Cerrar Atalaya» y cambia esta carpeta por la nueva, con el mismo nombre y en el mismo sitio.
Tus datos no están aquí, sino en la carpeta .atalaya de tu usuario.
Para quitarla: en «Guía y ayuda» quita el acceso directo y el arranque con Windows, ciérrala y borra esta carpeta.

ENGLISH
1. Extract the whole zip and leave the "Atalaya" folder wherever you like (for example, in Documents).
2. Double-click "Atalaya". It opens in your browser; nothing is installed and no administrator rights are needed.
   If Windows asks, it is because the zip comes from the internet and is not signed. So that it does not ask, before extracting
   it: right click on the zip, "Properties", tick "Unblock" and accept.
3. The first time, the welcome helps you set your name and create a desktop shortcut with its icon.

To update: in "Guide and help", "On your computer", choose whether Atalaya looks for new versions. By hand: close Atalaya with "Close Atalaya" and replace this folder with the new one, same name and same place.
Your data is not here but in the .atalaya folder of your user.
To remove it: in "Guide and help" remove the shortcut and the start with Windows, close it and delete this folder.
`;

// Lo que lleva el zip, en formato CycloneDX: Atalaya no tiene dependencias, así que es ella, Node y las bibliotecas de Node.
function bom() {
  const { node, modules, napi, ...libraries } = process.versions;
  const part = (name, number, extra = {}) => ({ type: 'library', 'bom-ref': `${name}@${number}`, name, version: number, purl: `pkg:generic/${name}@${encodeURIComponent(number)}`, ...extra });
  const licenses = [{ license: { id: 'MIT' } }];
  const atalaya = part('atalaya', version, { type: 'application', purl: `pkg:github/victor-hndz/atalaya@v${version}`, licenses });
  const runtime = part('node', node, { type: 'platform', cpe: `cpe:2.3:a:nodejs:node.js:${node}:*:*:*:lts:*:*:*`, licenses });
  const inside = Object.entries(libraries).filter(([, number]) => number).map(([name, number]) => part(name, number));
  const ref = (item) => item['bom-ref'];
  return {
    bomFormat: 'CycloneDX', specVersion: '1.6', serialNumber: `urn:uuid:${crypto.randomUUID()}`, version: 1,
    metadata: { timestamp: new Date().toISOString(), component: atalaya },
    components: [runtime, ...inside],
    dependencies: [{ ref: ref(atalaya), dependsOn: [ref(runtime)] }, { ref: ref(runtime), dependsOn: inside.map(ref) }],
  };
}

// Windows no deja borrar un programa en marcha: se prueba primero con node.exe para no dejar la carpeta a medias.
try {
  fs.rmSync(path.join(folder, 'runtime', 'node.exe'), { force: true });
} catch {
  console.error(`Atalaya está en marcha desde ${folder}: ciérrala con «Cerrar Atalaya» y vuelve a probar.`);
  process.exit(1);
}
fs.rmSync(folder, { recursive: true, force: true });
for (const file of [zip, list]) fs.rmSync(file, { force: true });
fs.mkdirSync(path.join(folder, 'runtime'), { recursive: true });
for (const dir of ['app', 'core', 'extensions', 'mcp', path.join('docs', 'ia')]) {
  fs.cpSync(path.join(root, dir), path.join(folder, dir), { recursive: true, filter: (file) => !file.endsWith('.test.js') });
}
for (const file of ['package.json', 'LICENSE']) fs.copyFileSync(path.join(root, file), path.join(folder, file));
fs.copyFileSync(process.execPath, path.join(folder, 'runtime', 'node.exe'));
fs.copyFileSync(license, path.join(folder, 'runtime', 'LICENSE'));
fs.writeFileSync(path.join(folder, 'Atalaya.cmd'), START.replace(/\n/g, '\r\n'));
fs.writeFileSync(path.join(folder, 'LEEME - README.txt'), `\uFEFF${README.replace(/\n/g, '\r\n')}`);
// El tar de Windows también hace zip; el de Git no.
execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', out, 'Atalaya']);
fs.writeFileSync(list, `${JSON.stringify(bom(), null, 2)}\n`);
console.log(`${folder}\n${zip} (${Math.round(fs.statSync(zip).size / 1e6)} MB, Node ${process.version})`);
