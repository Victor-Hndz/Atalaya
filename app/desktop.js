'use strict';
// Accesos directos de Windows, con el icono de Atalaya: uno en el escritorio y otro en la carpeta Inicio del usuario (arranca con
// Windows). Las dos carpetas son del propio usuario: no hace falta ser administrador. En otros sistemas no hay accesos directos.

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const LAUNCHER = path.join(__dirname, 'launch.js');
const ICON = path.join(__dirname, 'atalaya.ico');
const KINDS = { desktop: { folder: 'Desktop', args: '' }, startup: { folder: 'Startup', args: ' --no-open' } };

// Los valores van en variables de entorno, nunca dentro del texto del script.
function powershell(script, env = {}) {
  const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const text = `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`;
  return new Promise((resolve, reject) => {
    execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', text], { env: { ...process.env, ...env }, windowsHide: true, timeout: 30000 }, (e, out, err) => {
      if (e) reject(Object.assign(new Error(`Windows did not create the shortcut: ${String(err).trim().split('\n')[0] || e.message}`), { status: 409 }));
      else resolve(out);
    });
  });
}

function createDesktop({ folders, platform = process.platform } = {}) {
  if (platform !== 'win32') return { list: async () => null, set: async () => { throw Object.assign(new Error('shortcuts are only for Windows'), { status: 404 }); } };
  // El escritorio puede estar en OneDrive: se pregunta a Windows, una vez.
  let known = folders && Promise.resolve(folders);
  const places = () => {
    known ??= powershell("@{desktop=[Environment]::GetFolderPath('Desktop'); startup=[Environment]::GetFolderPath('Startup')} | ConvertTo-Json -Compress").then(JSON.parse);
    known.catch(() => { known = null; });
    return known;
  };
  const linkOf = async (kind) => path.join((await places())[kind], 'Atalaya.lnk');
  // here: abre esta carpeta; other: es de otra copia de Atalaya; none: no hay.
  const stateOf = async (kind) => {
    const link = await linkOf(kind);
    if (!fs.existsSync(link)) return 'none';
    return fs.readFileSync(link).includes(Buffer.from(LAUNCHER, 'utf16le')) ? 'here' : 'other';
  };

  return {
    list: async () => ({ desktop: await stateOf('desktop'), startup: await stateOf('startup') }),
    async set(kind, on) {
      if (!Object.hasOwn(KINDS, kind)) throw Object.assign(new Error(`shortcut not found: ${kind}`), { status: 404 });
      const link = await linkOf(kind);
      if (!on) return fs.rmSync(link, { force: true });
      // WindowStyle 7: la ventana de consola del lanzador, que dura un segundo, sale minimizada.
      await powershell(`$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:ATALAYA_LINK)
        $link.TargetPath = $env:ATALAYA_NODE; $link.Arguments = $env:ATALAYA_ARGS; $link.WorkingDirectory = $env:ATALAYA_DIR
        $link.IconLocation = $env:ATALAYA_ICON; $link.WindowStyle = 7; $link.Description = 'Atalaya'; $link.Save()`, {
        ATALAYA_LINK: link, ATALAYA_NODE: process.execPath, ATALAYA_ARGS: `"${LAUNCHER}"${KINDS[kind].args}`, ATALAYA_DIR: path.dirname(__dirname), ATALAYA_ICON: `${ICON},0`,
      });
    },
  };
}

module.exports = { createDesktop };
