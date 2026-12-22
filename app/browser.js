'use strict';
// Abre la página: en el navegador de siempre o, si la persona lo ha elegido en «En tu equipo», en su propia ventana. La ventana
// es la de Edge o Chrome con --app, sin pestañas ni barra de direcciones: ni Electron ni nada que instalar.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// Dónde se instala cada uno. Edge va primero en Windows, que ya lo trae.
const BROWSERS = {
  win32: ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].filter((v) => process.env[v]).flatMap((v) => ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'].map((p) => path.join(process.env[v] ?? '', p))),
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
}[process.platform] ?? ['/usr/bin/google-chrome', '/usr/bin/microsoft-edge', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
const findBrowser = () => BROWSERS.find((file) => fs.existsSync(file));

function run(command, args, failed = () => {}) {
  spawn(command, args, { detached: true, stdio: 'ignore' }).on('error', failed).unref();
}

function openInBrowser(target) {
  const [command, ...args] = { win32: ['explorer.exe'], darwin: ['open'] }[process.platform] ?? ['xdg-open'];
  run(command, [...args, target]);
}

// Las preferencias las escribe el servidor; aquí solo se leen, y si no se puede se abre como siempre.
function wantsWindow(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, 'prefs.json'), 'utf8')).ownWindow === true;
  } catch {
    return false;
  }
}

function openPage(url, dataDir, { browser = findBrowser(), start = run, normal = openInBrowser } = {}) {
  if (!browser || !wantsWindow(dataDir)) return normal(url);
  start(browser, [`--app=${url}`], () => normal(url));
}

module.exports = { findBrowser, openInBrowser, openPage };
