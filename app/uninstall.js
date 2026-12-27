'use strict';
// Quita Atalaya de este equipo, cuando la persona lo pide desde la página: lo que dejó fuera de su carpeta (accesos, arranque y conexión
// con las IA), la carpeta si es la portátil y, solo si también lo pide, los datos. Se borra por su nombre lo que es de Atalaya: si en la
// carpeta hay algo más, se queda, y la carpeta con ello. Un repositorio, o una carpeta que no es la portátil, no se borra nunca.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { openInBrowser } = require('./browser.js');
const { createVault } = require('./protect.js');
const { kindOf } = require('./update.js');

// Lo que lleva la carpeta portátil: dev/build-portable.js comprueba que no falte nada aquí. runtime va el último, que tiene el programa en marcha.
const APP = ['app', 'core', 'docs', 'extensions', 'mcp', 'package.json', 'LICENSE', 'Dockerfile', '.dockerignore', 'compose.yaml', 'LEEME - README.txt', 'Atalaya.cmd', 'Atalaya.command', 'atalaya.sh', '.previous', 'runtime'];
// Lo que Atalaya escribe en la carpeta de datos, con los temporales de una escritura a medias.
const DATA = /^(boards|backups|deleted|ext|extensions|packages|key|server\.sock|atalaya\.log|atalaya-[0-9a-f]{8}\.ico|vault-lost-\d+\.json|(config|prefs|vault)\.json(\.[\d-]+\.tmp)?)$/;

const piecesOf = (dir, mine) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(mine).map((name) => path.join(dir, name)) : []);

// Lo que queda dentro de una pieza, de dentro afuera. No entra en los enlaces: lo de otro sitio no es de Atalaya.
function inside(file) {
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isDirectory()) return [file];
  return [...fs.readdirSync(file).flatMap((name) => inside(path.join(file, name))), file];
}

// Borra las piezas y la carpeta si queda vacía. Devuelve lo que no se ha podido, en el orden en que hay que borrarlo.
function erase(dir, pieces) {
  for (const piece of pieces) try { fs.rmSync(piece, { recursive: true, force: true }); } catch { /* en uso: se devuelve */ }
  const left = pieces.filter((piece) => fs.lstatSync(piece, { throwIfNoEntry: false }));
  try { fs.rmdirSync(dir); } catch { /* no está vacía, o Windows la tiene en uso */ }
  return [...left.flatMap(inside), ...(fs.existsSync(dir) ? [dir] : [])];
}

// Windows no borra un programa en marcha: lo que queda lo borra PowerShell cuando este proceso ya no está. Borra esa lista y nada más,
// y una carpeta solo si está vacía. Prueba durante dos minutos, por si una IA tiene abierto el MCP. Lo borrado sale de la lista en el momento:
// si en ese rato se instala otra Atalaya en la misma carpeta, es la nueva.
function eraseLater(files) {
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  // En una línea y sin comillas dobles: pasa por cmd. PowerShell sin consola termina sin hacer nada, y «start» le da una, minimizada.
  const script = [
    "$left = $env:ATALAYA_LEFT -split '\\|';",
    'for ($i = 0; $i -lt 240; $i++) { $left = @($left | Where-Object { Test-Path -LiteralPath $_ }); if (!$left) { break };',
    '$left = @(foreach ($x in $left) { try { if (Test-Path -LiteralPath $x -PathType Container) { [IO.Directory]::Delete($x) } else { [IO.File]::Delete($x) } } catch { $x } });',
    'Start-Sleep -Milliseconds 500 }',
  ].join(' ');
  const powershell = [path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script];
  spawn(path.join(system, 'cmd.exe'), ['/d', '/c', 'start', '/min', ...powershell], { cwd: os.tmpdir(), env: { ...process.env, ATALAYA_LEFT: files.join('|') }, detached: true, windowsHide: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

// options: root, execPath, later y open se cambian en los tests.
/** @param {{ dataDir: string, desktop: any, connector: any, container?: any, root?: string, execPath?: string, later?: (files: string[]) => void, open?: (url: string) => void }} options */
function createUninstaller({ dataDir, desktop, connector, container, root = path.join(__dirname, '..'), execPath, later = eraseLater, open = openInBrowser }) {
  const kind = kindOf(root, container, execPath);
  return {
    // Con el servidor en marcha: los accesos y las IA que abren esta copia. Los de otra copia no se tocan. Devuelve las IA que no ha podido cambiar.
    async disconnect() {
      const shortcuts = await desktop.list();
      for (const [name, state] of Object.entries(shortcuts ?? {})) if (['here', 'old'].includes(state)) await desktop.set(name, false);
      return { kind, folder: root, dataDir, failed: connector.forget() };
    },
    // Con el servidor ya cerrado, que es cuando nadie escribe.
    erase(data) {
      // La clave de firmar extensiones se queda, y con ella lo que la abre.
      const signs = fs.existsSync(path.join(dataDir, 'signing-key.pem'));
      if (data && !signs) createVault(dataDir).forget();
      // Windows no borra la carpeta en la que está un programa.
      process.chdir(os.tmpdir());
      const left = [
        ...(data ? erase(dataDir, piecesOf(dataDir, (name) => DATA.test(name) && !(signs && name === 'vault.json'))) : []),
        ...(kind === 'portable' ? erase(root, APP.map((name) => path.join(root, name)).filter((file) => fs.existsSync(file))) : []),
      ];
      // La de Microsoft Store solo la puede quitar Windows.
      if (kind === 'store') open('ms-settings:appsfeatures');
      if (left.length && process.platform === 'win32') later(left);
      return left;
    },
  };
}

module.exports = { APP, createUninstaller };
