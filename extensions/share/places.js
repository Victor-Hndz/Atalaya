'use strict';
// Carpetas que este equipo ya sincroniza con otros sitios (OneDrive y bibliotecas de SharePoint, Dropbox, Google Drive, iCloud,
// Nextcloud), para elegir una sin buscar su ruta. Solo lee, y solo cuando alguien abre «Compartir».

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

const isDir = (dir) => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };

// OneDrive apunta en el registro lo que sincroniza de verdad. La página de códigos 65001 es para las rutas con tildes.
function regQuery(key, value) {
  return new Promise((done) => {
    execFile('cmd.exe', ['/d', '/s', '/c', `"chcp 65001>nul & reg query "${key}" /s /v ${value}"`], { windowsHide: true, windowsVerbatimArguments: true, encoding: 'utf8', timeout: 5000 }, (_, out) => done(out ?? ''));
  });
}

// Devuelve [{name, path, ready}]; ready es false si la carpeta está pero su programa no parece tener la sesión iniciada.
// ponytail: Google Drive en Windows es una unidad con letra y no se busca (mirar una unidad de red caída tarda): se escribe a mano.
async function findPlaces({ home = os.homedir(), env = process.env, platform = process.platform, query = regQuery } = {}) {
  const found = [];
  const add = (dir, ready = true) => {
    if (!dir || !isDir(dir)) return;
    const key = path.resolve(dir).toLowerCase();
    if (!found.some((p) => p.path.toLowerCase() === key)) found.push({ name: path.basename(dir), path: path.resolve(dir), ready });
  };
  if (platform === 'win32') {
    const values = await Promise.all([query('HKCU\\Software\\Microsoft\\OneDrive\\Accounts', 'UserFolder'), query('HKCU\\Software\\SyncEngines\\Providers\\OneDrive', 'MountPoint')]);
    for (const m of values.join('\n').matchAll(/^\s+(?:UserFolder|MountPoint)\s+REG_SZ\s+(.+?)\s*$/gm)) add(m[1]);
    for (const name of ['OneDriveCommercial', 'OneDriveConsumer', 'OneDrive']) add(env[name], false);
  }
  // En macOS casi todos cuelgan de aquí: OneDrive-Empresa, GoogleDrive-correo, Dropbox…
  const cloud = path.join(home, 'Library', 'CloudStorage');
  if (platform === 'darwin' && isDir(cloud)) for (const name of fs.readdirSync(cloud)) add(path.join(cloud, name));
  if (platform === 'darwin') add(path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'));
  for (const name of ['Dropbox', 'iCloudDrive', 'Nextcloud']) add(path.join(home, name));
  return found;
}

// Enseña la carpeta, señalada, en el explorador de archivos: con el botón derecho sobre ella se da acceso a los demás.
function showFolder(folder) {
  const [command, args] = process.platform === 'win32' ? ['explorer.exe', [`/select,"${folder}"`]] : process.platform === 'darwin' ? ['open', ['-R', folder]] : ['xdg-open', [path.dirname(folder)]];
  spawn(command, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).on('error', () => {}).unref();
}

// Nombre de la carpeta que se crea para un tablero, sin lo que Windows u OneDrive no admiten.
function folderName(title) {
  const clean = title.replace(/[\\/:*?"<>|#%\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '');
  return `Atalaya - ${clean || 'board'}`;
}

module.exports = { findPlaces, showFolder, folderName };
