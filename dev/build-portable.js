#!/usr/bin/env node
'use strict';
// Crea la carpeta portátil del sistema en que se ejecuta (Windows, macOS o Linux): Atalaya con el Node que ejecuta este script, para
// usarla sin instalar nada y sin ser administrador. Deja dist/Atalaya/ y dist/Atalaya-<versión>-<sistema>-<arquitectura>.zip (o .tar.gz)
// y, al lado, la lista de lo que lleva dentro (.cdx.json), para saber si un fallo conocido de Node o de sus bibliotecas le afecta.
//
//   node dev/build-portable.js [--out dist]

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { APP } = require('../app/uninstall.js');
const { fileOf } = require('../app/update.js');
const { version } = require('../package.json');

const windows = process.platform === 'win32';
const mac = process.platform === 'darwin';
const NODE = windows ? 'node.exe' : 'node';
// En macOS, un .command se abre con doble clic.
const OPENER = windows ? 'Atalaya.cmd' : mac ? 'Atalaya.command' : 'atalaya.sh';

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const out = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(root, 'dist'));
const folder = path.join(out, 'Atalaya');
const file = path.join(out, fileOf(version));
const list = file.replace(/\.(zip|tar\.gz)$/, '.cdx.json');
// Junto a node.exe en Windows; en los demás, un nivel más arriba de bin/node.
const bin = path.dirname(process.execPath);
const license = [bin, path.dirname(bin)].map((dir) => path.join(dir, 'LICENSE')).find((name) => fs.existsSync(name));
if (!license) {
  console.error(`Falta el fichero LICENSE junto a ${process.execPath}: la licencia de Node tiene que ir con él. Usa un Node de nodejs.org.`);
  process.exit(1);
}

// En ASCII: la consola de cada equipo usa su propia página de códigos.
const START = windows ? `@echo off
if not exist "%~dp0runtime\\node.exe" (
  echo.
  echo  Primero extrae el zip entero: clic derecho en el, "Extraer todo", y abre Atalaya desde la carpeta extraida.
  echo  First extract the whole zip: right click on it, "Extract all", and open Atalaya from the extracted folder.
  echo.
  pause
  exit /b 1
)
start "Atalaya" /min "%~dp0runtime\\node.exe" "%~dp0app\\launch.js"
` : `#!/bin/sh
cd "$(dirname "$0")" && exec ./runtime/node app/launch.js "$@"
`;

// Lo único que cambia de un sistema a otro en las instrucciones.
const OPEN = windows ? {
  es: `1. Extrae el zip entero y deja la carpeta «Atalaya» donde quieras (por ejemplo, en Documentos).
2. Haz doble clic en «Atalaya». Se abre en tu navegador; no se instala nada ni hacen falta permisos de administrador.
   Si Windows pregunta es porque el zip viene de internet y no va firmado. Para que no pregunte, antes de extraerlo: clic derecho
   en el zip, «Propiedades», marca «Desbloquear» y acepta.
3. La primera vez, la bienvenida te ayuda a poner tu nombre y a crear un acceso directo con su icono en el escritorio.`,
  en: `1. Extract the whole zip and leave the "Atalaya" folder wherever you like (for example, in Documents).
2. Double-click "Atalaya". It opens in your browser; nothing is installed and no administrator rights are needed.
   If Windows asks, it is because the zip comes from the internet and is not signed. So that it does not ask, before extracting
   it: right click on the zip, "Properties", tick "Unblock" and accept.
3. The first time, the welcome helps you set your name and create a desktop shortcut with its icon.`,
} : mac ? {
  es: `1. Deja la carpeta «Atalaya» donde quieras (por ejemplo, en Documentos).
2. Haz doble clic en «Atalaya.command». Se abre en tu navegador; no se instala nada ni hacen falta permisos de administrador.
   Si macOS no deja abrirla es porque la descargaste con el navegador y no va firmada por un desarrollador de Apple. Descárgala con
   la orden de https://victor-hndz.github.io/Atalaya/es/start.html, o autorízala en Ajustes del Sistema, «Privacidad y seguridad».
3. La primera vez, la bienvenida te ayuda a poner tu nombre y a crear un acceso en el escritorio.`,
  en: `1. Leave the "Atalaya" folder wherever you like (for example, in Documents).
2. Double-click "Atalaya.command". It opens in your browser; nothing is installed and no administrator rights are needed.
   If macOS does not let you open it, it is because you downloaded it with the browser and no Apple developer signed it. Download it
   with the command in https://victor-hndz.github.io/Atalaya/en/start.html, or allow it in System Settings, "Privacy & Security".
3. The first time, the welcome helps you set your name and create a shortcut on the desktop.`,
} : {
  es: `1. Deja la carpeta «Atalaya» donde quieras (por ejemplo, en tu carpeta personal).
2. Ejecuta ./atalaya.sh en esa carpeta. Se abre en tu navegador; no se instala nada ni hace falta ser administrador.
3. La primera vez, la bienvenida te ayuda a poner tu nombre y a añadirla al menú de aplicaciones, con su icono.`,
  en: `1. Leave the "Atalaya" folder wherever you like (for example, in your home folder).
2. Run ./atalaya.sh in that folder. It opens in your browser; nothing is installed and you do not need to be an administrator.
3. The first time, the welcome helps you set your name and add it to the applications menu, with its icon.`,
};

const README = `ATALAYA ${version}

ESPAÑOL
${OPEN.es}

Para actualizar: en «Guía y ayuda», «En tu equipo», elige si quieres que Atalaya busque versiones nuevas. A mano: cierra Atalaya con «Cerrar Atalaya» y cambia esta carpeta por la nueva, con el mismo nombre y en el mismo sitio.
Tus datos no están aquí, sino en la carpeta .atalaya de tu usuario.
Para quitarla: en «Guía y ayuda», «En tu equipo», pulsa «Desinstalar». Tus tableros se quedan, salvo que elijas borrarlos también.

ENGLISH
${OPEN.en}

To update: in "Guide and help", "On your computer", choose whether Atalaya looks for new versions. By hand: close Atalaya with "Close Atalaya" and replace this folder with the new one, same name and same place.
Your data is not here but in the .atalaya folder of your user.
To remove it: in "Guide and help", "On your computer", press "Uninstall". Your boards stay, unless you choose to delete them too.
`;

// Lo que lleva la carpeta, en formato CycloneDX: Atalaya no tiene dependencias, así que es ella, Node y las bibliotecas de Node.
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
  fs.rmSync(path.join(folder, 'runtime', NODE), { force: true });
} catch {
  console.error(`Atalaya está en marcha desde ${folder}: ciérrala con «Cerrar Atalaya» y vuelve a probar.`);
  process.exit(1);
}
fs.rmSync(folder, { recursive: true, force: true });
for (const old of [file, list]) fs.rmSync(old, { force: true });
fs.mkdirSync(path.join(folder, 'runtime'), { recursive: true });
for (const dir of ['app', 'core', 'extensions', 'mcp', path.join('docs', 'ia'), path.join('docs', 'releases')]) {
  fs.cpSync(path.join(root, dir), path.join(folder, dir), { recursive: true, filter: (file) => !file.endsWith('.test.js') });
}
// Con los tres últimos se crean entornos en Docker desde la propia carpeta (app/docker.js).
for (const name of ['package.json', 'LICENSE', 'Dockerfile', '.dockerignore', 'compose.yaml']) fs.copyFileSync(path.join(root, name), path.join(folder, name));
fs.copyFileSync(process.execPath, path.join(folder, 'runtime', NODE));
fs.copyFileSync(license, path.join(folder, 'runtime', 'LICENSE'));
const lines = (text) => (windows ? text.replace(/\n/g, '\r\n') : text);
fs.writeFileSync(path.join(folder, OPENER), lines(START));
fs.writeFileSync(path.join(folder, 'LEEME - README.txt'), `${windows ? '\uFEFF' : ''}${lines(README)}`);
for (const name of [OPENER, path.join('runtime', NODE)]) fs.chmodSync(path.join(folder, name), 0o755);
// Lo que no esté en su lista se quedaría en el equipo al desinstalar.
const unknown = fs.readdirSync(folder).filter((name) => !APP.includes(name));
if (unknown.length) throw new Error(`Falta en APP, de app/uninstall.js: ${unknown.join(', ')}`);
// El tar de Windows también hace zip; el de Git no. En macOS, COPYFILE_DISABLE evita los ficheros «._» con atributos del equipo.
execFileSync(windows ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', [windows ? '-acf' : '-czf', file, '-C', out, 'Atalaya'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
fs.writeFileSync(list, `${JSON.stringify(bom(), null, 2)}\n`);
console.log(`${folder}\n${file} (${Math.round(fs.statSync(file).size / 1e6)} MB, Node ${process.version})`);
