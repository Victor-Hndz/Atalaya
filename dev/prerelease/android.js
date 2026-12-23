'use strict';
// Carril de Android: el Chrome de verdad en un teléfono virtual del SDK de Android, que hace también de tableta. Primero la web y su
// demo, que es lo que se abre en un móvil (Atalaya solo se abre en el propio equipo), y después la página, con el recorrido y las
// pantallas del carril de navegadores. Lo que añade a aquel: la barra de direcciones, el teclado en pantalla, los toques y el giro.
//
// El teléfono es propio, en dist/prerelease/android, y se borra al terminar: nunca se toca uno de la persona.

const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync, spawnSync } = require('node:child_process');
const { startSample } = require('../sample.js');
const { playwright, openPage, runJourney, runScreens, until, wait, line } = require('./browsers.js');
const { audit, serveWeb } = require(path.join(__dirname, '..', 'a11y.js'));
const { PAGES } = require('../../web/build.js');

const CHROME = 'com.android.chrome';
const BOOT_MS = 170000;
// Desde que empieza el carril, y menos que su límite en prerelease.js: así da tiempo a apagar el teléfono.
const ALL_MS = 7 * 60000;
const SIZES = { móvil: 'wm size reset; wm density reset', tableta: 'wm size 1600x2560; wm density 320' };
const exe = process.platform === 'win32' ? '.exe' : '';
const abi = process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64';

// Dónde está el SDK y su imagen de Android más nueva con Chrome, o qué falta.
function findSdk() {
  const usual = { win32: [process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk'], darwin: [os.homedir(), 'Library', 'Android', 'sdk'] }[process.platform] ?? [os.homedir(), 'Android', 'Sdk'];
  const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(...usual)].find((x) => x && fs.existsSync(path.join(x, 'emulator', `emulator${exe}`)) && fs.existsSync(path.join(x, 'platform-tools', `adb${exe}`)));
  if (!sdk) return { missing: 'no está el emulador de Android: se instala con Android Studio' };
  const all = path.join(sdk, 'system-images');
  const image = (fs.existsSync(all) ? fs.readdirSync(all) : [])
    .sort((a, b) => parseFloat(b.replace('android-', '')) - parseFloat(a.replace('android-', '')))
    .map((version) => path.join('system-images', version, 'google_apis_playstore', abi)).find((x) => fs.existsSync(path.join(sdk, x, 'system.img')));
  if (!image) return { missing: `falta una imagen de Android con Google Play para ${abi}: se descarga en Android Studio, en Device Manager` };
  if (spawnSync(path.join(sdk, 'emulator', `emulator${exe}`), ['-accel-check'], { windowsHide: true, timeout: 20000 }).status !== 0) return { missing: 'este equipo no deja usar la aceleración del emulador' };
  return { sdk, image };
}

const inUse = (port) => new Promise((done) => {
  const socket = net.connect(port, '127.0.0.1', () => { socket.destroy(); done(true); });
  socket.on('error', () => done(false));
});

// Con paciencia: al apagarse, el emulador tarda en soltar sus ficheros.
const clear = (/** @type {string} */ folder) => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });

/** @param {{ sdk: string, image: string }} found @param {string} folder */
async function startPhone({ sdk, image }, folder) {
  const phone = path.join(folder, 'movil.avd');
  clear(folder);
  fs.mkdirSync(phone, { recursive: true });
  fs.writeFileSync(path.join(folder, 'movil.ini'), `avd.ini.encoding=UTF-8\npath=${phone}\n`);
  fs.writeFileSync(path.join(phone, 'config.ini'), Object.entries({
    'AvdId': 'movil', 'avd.ini.encoding': 'UTF-8', 'PlayStore.enabled': 'true', 'tag.id': 'google_apis_playstore', 'abi.type': abi, 'image.sysdir.1': image + path.sep,
    'hw.cpu.arch': abi === 'x86_64' ? abi : 'arm64', 'hw.cpu.ncore': 4, 'hw.ramSize': 4096, 'disk.dataPartition.size': '6G', 'hw.gpu.enabled': 'yes',
    // Sin teclado físico, para que salga el de la pantalla.
    'hw.keyboard': 'no', 'hw.mainKeys': 'no', 'hw.lcd.width': 1080, 'hw.lcd.height': 2400, 'hw.lcd.density': 420,
  }).map(([k, v]) => `${k}=${v}\n`).join(''));

  const program = path.join(sdk, 'platform-tools', `adb${exe}`);
  const hadServer = await inUse(5037);
  // Sin sus salidas: el proceso que deja en marcha las tendría abiertas y el carril no acabaría nunca.
  execFileSync(program, ['start-server'], { stdio: 'ignore', windowsHide: true });
  let port = 5580;
  while (await inUse(port)) port += 2;
  const serial = `emulator-${port}`;
  const adb = (/** @type {string[]} */ ...args) => execFileSync(program, ['-s', serial, ...args], { encoding: 'utf8', windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const log = path.join(folder, 'emulador.log');
  const out = fs.openSync(log, 'w');
  // Dibuja con el procesador. Con «-gpu host» va más rápido, pero la imagen se congela hasta 20 segundos y los pasos fallan sin motivo.
  const child = spawn(path.join(sdk, 'emulator', `emulator${exe}`), ['-avd', 'movil', '-port', String(port), '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-metrics'], { env: { ...process.env, ANDROID_AVD_HOME: folder, ANDROID_SDK_ROOT: sdk, ANDROID_HOME: sdk }, stdio: ['ignore', out, out], windowsHide: true });
  fs.closeSync(out);
  const ended = new Promise((done) => { child.on('exit', done); child.on('error', done); });
  const stop = async () => {
    try { adb('emu', 'kill'); } catch { child.kill(); }
    await Promise.race([ended, wait(20000)]);
    if (!hadServer) spawnSync(program, ['kill-server'], { stdio: 'ignore', windowsHide: true, timeout: 10000 });
    clear(folder);
  };
  try {
    const from = Date.now();
    const ready = () => { try { return adb('shell', 'getprop', 'sys.boot_completed') === '1'; } catch { return false; } };
    while (!ready()) {
      if (child.exitCode !== null || Date.now() - from > BOOT_MS) throw new Error(`el teléfono virtual no arranca: ${fs.readFileSync(log, 'utf8').trim().split('\n').slice(-3).join(' · ')}`);
      await wait(1000);
    }
    // Sin red ni Google Play, que nada más arrancar se pone a actualizarlo todo: la página llega por el cable.
    // Chrome solo lee sus opciones si es la aplicación que se depura.
    adb('shell', `cmd connectivity airplane-mode enable; pm disable-user --user 0 com.android.vending; am set-debug-app --persistent ${CHROME}`);
  } catch (e) { await stop(); throw e; }
  return { serial, adb, stop };
}

/** @param {{ out: string, lang?: string }} options */
async function run({ out, lang = 'es' }) {
  const from = Date.now();
  const found = findSdk();
  if (!found.sdk) return [{ name: 'Android', checks: [{ name: 'Chrome en un Android', ok: null, detail: found.missing }] }];
  const lib = playwright();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-android-'));
  const web = await serveWeb(path.join(root, 'web'), 0);
  const phone = await startPhone(/** @type {{ sdk: string, image: string }} */ (found), path.join(out, 'android')).catch((e) => { web.kill(); throw e; });
  /** @type {{ close: () => void }[]} */
  const open = [{ close: web.kill }];
  try {
    const groups = [];
    const all = async () => {
      const device = (await lib._android.devices()).find((d) => d.serial() === phone.serial);
      device.setDefaultTimeout(20000);
      const version = `Android ${phone.adb('shell', 'getprop', 'ro.build.version.release')}, Chrome ${phone.adb('shell', `dumpsys package ${CHROME} | grep versionName`).match(/versionName=(\d+)/)?.[1]}`;
      for (const [i, [size, command]] of Object.entries(SIZES).entries()) {
        // Chrome como nuevo: si no, abre otra vez las pestañas del tamaño anterior. Y con permiso, para que no lo pida encima de la página.
        phone.adb('shell', `${command}; pm clear ${CHROME}; pm grant ${CHROME} android.permission.POST_NOTIFICATIONS`);
        await wait(1500);
        const shots = path.join(out, 'capturas', `android-${i}`);
        fs.rmSync(shots, { recursive: true, force: true });
        fs.mkdirSync(shots, { recursive: true });
        // Sin sus avisos de traducir y de estar sin red, que tapan la página o la mueven.
        const context = await device.launchBrowser({ pkg: CHROME, hasTouch: true, viewport: null, args: ['--disable-features=Translate,OfflineIndicatorV2'] });
        const group = { name: `${size}, ${version}`, size, checks: /** @type {any[]} */ ([]) };
        groups.push(group);
        const turn = async () => {
          phone.adb('shell', 'settings put system accelerometer_rotation 0; settings put system user_rotation 1');
          return () => phone.adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
        };
        // El mismo puerto de este equipo, en el teléfono: para la página sigue siendo 127.0.0.1.
        const reach = (/** @type {string} */ url) => phone.adb('reverse', `tcp:${new URL(url).port}`, `tcp:${new URL(url).port}`);
        const typing = () => /mInputShown=true/.test(phone.adb('shell', 'dumpsys', 'input_method'));
        // El teclado tapa la mitad de abajo: se cierra antes de tocar. No con Atrás, que si ya se estaba cerrando cierra el diálogo.
        const beforeTap = async (/** @type {any} */ page) => {
          if (!typing()) return;
          await page.evaluate('document.activeElement?.blur()');
          await until('se cierra el teclado', () => !typing());
        };
        // Un fallo se retrata con la pantalla entera: lo que Chrome o Android ponen encima no sale en la de la página.
        const picture = (/** @type {{ path: string }} */ options) => device.screenshot(options);
        // Playwright no recoge las descargas de Android: se leen de la carpeta del teléfono.
        const download = async (/** @type {any} */ _page, /** @type {() => Promise<void>} */ press) => {
          phone.adb('shell', 'rm -f /sdcard/Download/*');
          await press();
          let name = '';
          await until('el fichero está en Descargas', () => { name = phone.adb('shell', 'ls /sdcard/Download'); return /\.json$/.test(name); });
          return phone.adb('exec-out', `cat '/sdcard/Download/${name}'`);
        };
        // Lo que se escribe entra por el teclado del teléfono, no por Playwright.
        const type = async (/** @type {string} */ text) => {
          await until('sale el teclado', typing);
          phone.adb('shell', 'input', 'text', text.replaceAll(' ', '%s'));
        };
        reach(web.url);
        group.checks.push(...await runWeb({ context, url: web.url, size, lang, type, shots, picture, beforeTap }));

        // Una para el recorrido, que la cambia, y otra para las pantallas.
        const [app, clean] = await Promise.all(['recorrido', 'pantallas'].map((part) => startSample(path.join(root, `${i}-${part}`), lang)));
        open.push(app, clean);
        for (const { url } of [app, clean]) reach(url);
        const journey = await runJourney(context, { type: 'android', size, app, shots, turn, download, picture, beforeTap });
        const screens = size === 'móvil' ? await runScreens(context, { size, app: clean, shots, tabs: 1 }) : [];
        if (screens.length) Object.assign(group, { shots: `capturas/android-${i}` });
        group.checks.push(...[...journey, ...screens].map((c) => ('shot' in c ? { ...c, shot: path.relative(out, c.shot).split(path.sep).join('/') } : c)));
        await context.close();
      }
    };
    let late;
    await Promise.race([all(), new Promise((_, no) => { late = setTimeout(() => no(new Error(`más de ${ALL_MS / 60000} minutos`)), ALL_MS - (Date.now() - from)); })])
      .catch((e) => groups.push({ name: 'Android', checks: [{ name: 'termina', ok: false, detail: line(e) }] }));
    clearTimeout(late);
    return groups;
  } finally {
    for (const x of open) x.close();
    await phone.stop();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

// La web pública y su demo.
async function runWeb({ context, url, size, lang, type, shots, picture, beforeTap }) {
  const { page, errors } = await openPage(context, url, { beforeTap });
  const steps = {
    'la web: todas sus páginas': async () => {
      const problems = [];
      for (const name of Object.keys(PAGES)) {
        await page.goto(`${url}${lang}/${name}.html`);
        problems.push(...(await page.evaluate(audit, { reflow: size === 'móvil', web: true })).map((x) => `${name}: ${x}`));
      }
      if (problems.length) throw new Error(problems.slice(0, 3).join(' · '));
    },
    'la web: ir a otra página con el menú': async () => {
      await page.goto(`${url}${lang}/index.html`);
      if (await page.locator('.open-menu').isVisible()) await page.click('.open-menu');
      await page.click(`nav a[href$="guide.html"]:visible`);
      await page.waitForURL('**/guide.html');
    },
    'la demo: crear una tarjeta con el teclado del teléfono': async () => {
      await page.goto(`${url}${lang}/demo/index.html`);
      await page.waitForSelector('.card');
      await page.click('#newCardBtn');
      await page.click('#cardForm [name=title]');
      await type('Desde el telefono');
      await page.click('#cardForm button[value=save]');
      await page.waitForSelector('.card:has-text("Desde el telefono")');
    },
  };
  const checks = [];
  for (const [name, step] of Object.entries(steps)) {
    errors.length = 0;
    try {
      await step();
      if (errors.length) throw new Error(`error en la página: ${errors[0]}`);
      checks.push({ name, ok: true });
    } catch (e) {
      const shot = path.join(shots, `fallo-web-${checks.length}.png`);
      await picture({ path: shot }).catch(() => {});
      checks.push({ name, ok: false, detail: line(e), shot: `capturas/${path.basename(shots)}/${path.basename(shot)}` });
    }
  }
  await page.close();
  return checks;
}

module.exports = { run, findSdk, startPhone };
