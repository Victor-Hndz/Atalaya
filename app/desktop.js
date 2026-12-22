'use strict';
// Cómo se abre Atalaya en este equipo: un acceso (en el escritorio; en Linux, en el menú de aplicaciones) y el arranque con la sesión.
// Todo va en carpetas del propio usuario: no hace falta ser administrador. En Windows son accesos directos; en macOS y Linux, ficheros
// de texto. Dentro de Docker no hay ninguno, y desde Microsoft Store solo el arranque: su icono ya está en el menú Inicio.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { commandOf, fromStore, load } = require('./store.js');

const LAUNCHER = path.join(__dirname, 'launch.js');
const ICON = path.join(__dirname, 'atalaya.ico');
// Windows recuerda cada icono por su ruta y sigue enseñando el antiguo aunque el fichero cambie: el nombre lleva su huella.
const iconName = () => `atalaya-${crypto.createHash('sha256').update(fs.readFileSync(ICON)).digest('hex').slice(0, 8)}.ico`;
const notFound = (kind) => Object.assign(new Error(`shortcut not found: ${kind}`), { status: 404 });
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

// Cada formato escapa a su manera: la carpeta de Atalaya puede llevar espacios, comillas o un «$».
const forShell = (text) => `'${text.replaceAll("'", "'\\''")}'`;
const forXml = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
// La especificación de .desktop escapa dos veces, como argumento entre comillas y como texto: una barra delante son dos, y una barra, cuatro.
const forEntry = (text) => `"${text.replace(/["`$\\%]/g, (c) => ({ '%': '%%', '\\': '\\\\\\\\' })[c] ?? `\\\\${c}`)}"`;

const entry = (args) => `[Desktop Entry]
Type=Application
Name=Atalaya
Exec=${args.map(forEntry).join(' ')}
Icon=${path.join(__dirname, 'atalaya.svg').replaceAll('\\', '\\\\')}
Terminal=false
Categories=Office;ProjectManagement;
`;
// Arranca con una consola de sesión (-l) para que tenga el PATH del usuario: sin él no encontraría gh ni git de Homebrew. El servidor
// se separa del lanzador (detached), así que launchd no lo cierra al acabar este.
const agent = (args) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>atalaya</string>
<key>ProgramArguments</key><array>${['/bin/zsh', '-lc', 'exec "$0" "$@"', ...args].map((x) => `<string>${forXml(x)}</string>`).join('')}</array>
<key>RunAtLoad</key><true/>
</dict></plist>
`;
const FILES = {
  linux: { desktop: { name: 'atalaya.desktop', text: entry, quote: forEntry }, startup: { name: 'atalaya.desktop', text: entry, quote: forEntry } },
  darwin: {
    desktop: { name: 'Atalaya.command', text: (args) => `#!/bin/sh\nexec ${args.map(forShell).join(' ')}\n`, quote: forShell, mode: 0o755 },
    startup: { name: 'atalaya.plist', text: agent, quote: forXml },
  },
};

function foldersOf(platform, home) {
  if (platform === 'darwin') return { desktop: path.join(home, 'Desktop'), startup: path.join(home, 'Library', 'LaunchAgents') };
  const base = (name, standard) => (home === os.homedir() && process.env[name]) || path.join(home, standard);
  return { desktop: path.join(base('XDG_DATA_HOME', '.local/share'), 'applications'), startup: path.join(base('XDG_CONFIG_HOME', '.config'), 'autostart') };
}

function textFiles(formats, folders) {
  const pathOf = (kind) => path.join(folders[kind], formats[kind].name);
  const stateOf = (kind) => {
    if (!fs.existsSync(pathOf(kind))) return 'none';
    return fs.readFileSync(pathOf(kind), 'utf8').includes(formats[kind].quote(LAUNCHER)) ? 'here' : 'other';
  };
  return {
    list: async () => ({ desktop: stateOf('desktop'), startup: stateOf('startup') }),
    async set(kind, on) {
      if (!Object.hasOwn(KINDS, kind)) throw notFound(kind);
      const file = pathOf(kind);
      if (!on) return fs.rmSync(file, { force: true });
      try {
        fs.mkdirSync(folders[kind], { recursive: true });
        fs.writeFileSync(file, formats[kind].text([process.execPath, LAUNCHER, ...(kind === 'startup' ? ['--no-open'] : [])]), { mode: formats[kind].mode ?? 0o644 });
      } catch (e) {
        throw Object.assign(new Error(`the shortcut could not be created: ${e.message}`), { status: 409 });
      }
    },
  };
}

/** @param {{ folders?: Record<string, string>, home?: string, dataDir?: string, container?: string | boolean, platform?: NodeJS.Platform, store?: boolean }} [options] */
function createDesktop({ folders, home = os.homedir(), dataDir = path.join(home, '.atalaya'), container = false, platform = process.platform, store = fromStore() } = {}) {
  if (container) return { list: async () => null, set: async (kind) => { throw notFound(kind); } };
  if (platform !== 'win32') return textFiles(FILES[platform] ?? FILES.linux, folders ?? foldersOf(platform, home));
  // El escritorio puede estar en OneDrive: se pregunta a Windows, una vez.
  /** @type {Promise<Record<string, string>> | null | undefined} */
  let known = folders && Promise.resolve(folders);
  const places = () => {
    known ??= powershell("@{desktop=[Environment]::GetFolderPath('Desktop'); startup=[Environment]::GetFolderPath('Startup')} | ConvertTo-Json -Compress").then(JSON.parse);
    known.catch(() => { known = null; });
    return known;
  };
  const linkOf = async (kind) => path.join((await places())[kind], 'Atalaya.lnk');
  const { command, args } = commandOf('app/launch.js', store);
  // Con -e, lo que va detrás de «--» es para Atalaya y no para Node.
  const line = `${args.map((x) => (x === '-e' ? x : `"${x}"`)).join(' ')}${store ? ' --' : ''}`;
  const target = store ? load('app/launch.js') : LAUNCHER;
  // here: abre esta carpeta; old: también, pero con el logo de antes; other: es de otra copia de Atalaya; none: no hay.
  const stateOf = async (kind) => {
    const link = await linkOf(kind);
    if (!fs.existsSync(link)) return 'none';
    const has = (text) => fs.readFileSync(link).includes(Buffer.from(text, 'utf16le'));
    return !has(target) ? 'other' : has(iconName()) ? 'here' : 'old';
  };

  return {
    list: async () => ({ ...(store ? {} : { desktop: await stateOf('desktop') }), startup: await stateOf('startup') }),
    async set(kind, on) {
      if (!Object.hasOwn(KINDS, kind) || (store && kind === 'desktop')) throw notFound(kind);
      const link = await linkOf(kind);
      if (!on) return fs.rmSync(link, { force: true });
      const icon = path.join(dataDir, iconName());
      fs.mkdirSync(dataDir, { recursive: true });
      fs.copyFileSync(ICON, icon);
      // WindowStyle 7: la ventana de consola del lanzador, que dura un segundo, sale minimizada.
      await powershell(`$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:ATALAYA_LINK)
        $link.TargetPath = $env:ATALAYA_NODE; $link.Arguments = $env:ATALAYA_ARGS; $link.WorkingDirectory = $env:ATALAYA_DIR
        $link.IconLocation = $env:ATALAYA_ICON; $link.WindowStyle = 7; $link.Description = 'Atalaya'; $link.Save()`, {
        ATALAYA_LINK: link, ATALAYA_NODE: command, ATALAYA_ARGS: `${line}${KINDS[kind].args}`, ATALAYA_DIR: store ? home : path.dirname(__dirname), ATALAYA_ICON: `${icon},0`,
      });
    },
  };
}

module.exports = { createDesktop, formats: { forShell, forXml, forEntry } };
