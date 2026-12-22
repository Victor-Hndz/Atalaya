'use strict';
// Atalaya instalada desde Microsoft Store (la prepara dev/build-store.js). Su carpeta cambia de nombre con cada versión y otros programas
// no pueden ejecutar lo que hay dentro, así que desde fuera se llega por un alias de Windows, que es el node.exe del paquete.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ALIAS = 'atalaya-node.exe';

const fromStore = (root = ROOT) => fs.existsSync(path.join(root, 'AppxManifest.xml'));
// La ruta sale del node.exe que se ejecuta: así siempre es la de la versión instalada.
const load = (script) => `require(process.execPath+'/../../${script}')`;

// Con qué se ejecuta un script de Atalaya (por ejemplo, mcp/atalaya-mcp.js) desde fuera: el acceso directo y las IA.
function commandOf(script, store = fromStore()) {
  if (!store) return { command: process.execPath, args: [path.join(ROOT, script)] };
  return { command: path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'WindowsApps', ALIAS), args: ['-e', load(script)] };
}

module.exports = { ALIAS, fromStore, load, commandOf };
