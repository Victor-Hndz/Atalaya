'use strict';
// Safari de verdad en un Mac, y en el iPhone y el iPad de sus simuladores. Corre en los Mac de GitHub (.github/workflows/safari.yml):
//
//   node dev/prerelease/safari.js mac|iPhone|iPad [es|en]
//
// Playwright no maneja Safari: se usa safaridriver, el programa de Apple que ya trae macOS, con una página que se maneja igual que la de
// Playwright, para que el recorrido de browsers.js sirva tal cual. Lo que safaridriver no sabe hacer se prueba en el Safari normal.

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { startSample } = require('../sample.js');
const { serveWeb } = require(path.join(__dirname, '..', 'a11y.js'));
const { runJourney, runScreens, runWeb, until, wait, line } = require('./browsers.js');

// Cada safaridriver, en un puerto nuevo: al cerrarlo, un proceso suyo puede quedarse con el anterior.
let port = 4799;
// La primera vez que se usa el simulador, un Mac de GitHub puede tardar más de dos minutos en contestar.
const BOOT_MS = 5 * 60000;
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
/** @param {string} program @param {string[]} args @param {number} [ms] */
const sh = (program, args, ms = 120000) => execFileSync(program, args, { encoding: 'utf8', timeout: ms, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** @param {string} method @param {string} route @param {any} [body] @param {number} [ms] */
async function driver(method, route, body, ms = 60000) {
  const what = `${method} ${route.replace(/^\/session\/[^/]+/, '')}`;
  // Con http y no con fetch: si safaridriver se cierra justo al conectar, el fetch de Node tira el proceso entero (setTypeOfService EINVAL).
  const text = await new Promise((ok, fail) => {
    const req = http.request({ host: '127.0.0.1', port, path: route, method, agent: false, headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(ms) }, (res) => {
      let all = '';
      res.setEncoding('utf8').on('data', (d) => { all += d; }).on('end', () => ok(all)).on('error', fail);
    });
    req.on('error', fail).end(body && JSON.stringify(body));
  }).catch((e) => { throw Object.assign(new Error(`safaridriver no contesta a ${what}: ${e.name === 'AbortError' ? `${ms / 1000} s` : e.code ?? e.message}`), { hung: e.name === 'AbortError' }); });
  const { value } = JSON.parse(text);
  if (value?.error) throw new Error(`${value.error}: ${value.message} (${what})`);
  return value;
}

// En la página: el elemento de un selector, con los dos añadidos de Playwright que se usan aquí. Con «seen», solo si se ve.
const PICK = `(css, seen) => {
  for (const one of css.split(', ')) {
    const text = /:has-text\\("(.*?)"\\)/.exec(one)?.[1];
    const visible = seen || one.includes(':visible');
    for (const n of document.querySelectorAll(one.replace(/:has-text\\(".*?"\\)|:visible/g, ''))) {
      if ((!text || n.textContent.includes(text)) && (!visible || n.checkVisibility({ visibilityProperty: true }))) return n;
    }
  }
  return null;
}`;

/** Una sesión de safaridriver que se usa como un contexto de Playwright: newPage() y cerrar. Solo hay una ventana. @param {any} wanted @param {{ touch: boolean }} options */
async function openSafari(wanted, { touch }) {
  const { sessionId, capabilities } = await driver('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari', ...wanted } } }, 180000);
  const ask = (/** @type {string} */ method, /** @type {string} */ route, /** @type {any} */ body = undefined, /** @type {number | undefined} */ ms = undefined) => driver(method, `/session/${sessionId}${route}`, body, ms);
  // Un minuto sin contestar es una sesión colgada, y no vuelve: lo que quede falla enseguida, para abrir otra en vez de agotar el tiempo.
  /** @type {Error | undefined} */
  let lost;
  const send = async (/** @type {string} */ method, /** @type {string} */ route, /** @type {any} */ body = undefined, /** @type {number | undefined} */ ms = undefined) => {
    if (lost) throw lost;
    try { return await ask(method, route, body, ms); } catch (e) { if (/** @type {any} */ (e).hung && !ms) lost = /** @type {Error} */ (e); throw e; }
  };
  await send('POST', '/timeouts', { script: 30000, pageLoad: 45000 });

  // Toques dados, y los que el simulador, por ir lento, alargó hasta que Safari los tomó por una pulsación larga.
  const taps = { all: 0, missed: 0 };
  let typed = true;

  const newPage = () => {
    let patience = 8000;
    let still = false;
    /** @type {Record<string, ((x: any) => void)[]>} */
    const heard = {};
    // Los valores van en «arg», nunca dentro del código: si code es un texto, los lee en arguments[0].
    const evaluate = async (/** @type {any} */ code, /** @type {any} */ arg = null) => {
      const call = typeof code === 'function' ? `(${code})(arguments[0])` : `(${code})`;
      const { value, thrown, errors } = await send('POST', '/execute/async', { args: [arg], script: `const done = arguments[arguments.length - 1]; const end = (r) => done({ ...r, errors: (window.__errors ?? []).splice(0) }); try { Promise.resolve(${call}).then((value) => end({ value }), (e) => end({ thrown: \`\${e} \${e?.stack ?? ''}\` })); } catch (e) { end({ thrown: \`\${e} \${e?.stack ?? ''}\` }); }` });
      for (const message of errors) for (const tell of heard.pageerror ?? []) tell(new Error(message));
      if (thrown) throw new Error(thrown);
      return value;
    };
    const waitFor = async (/** @type {string} */ what, /** @type {() => Promise<any>} */ ok) => {
      for (const end = Date.now() + patience; ;) {
        const value = await ok();
        if (value) return value;
        if (Date.now() > end) throw new Error(`no se cumple en ${patience / 1000} s: ${what}`);
        await wait(100);
      }
    };
    // La dirección, sin ejecutar nada en la página. Mientras cambia de una a otra, Safari puede decir que no tiene ventana.
    const address = () => send('GET', '/url', undefined, 10000).catch(() => '');
    // Quieto, a la vista y sin nada encima: lo mismo que espera Playwright antes de pulsar. Lo último: si es un enlace a otra página.
    const spot = (/** @type {string} */ css) => waitFor(`se puede pulsar ${css}`, () => evaluate(`(async () => {
      const n = (${PICK})(arguments[0], true);
      if (!n || n.disabled) return null;
      if (window.__clicks === undefined) { window.__clicks = window.__downs = 0; addEventListener('click', () => { window.__clicks++; }, true); addEventListener('pointerdown', () => { window.__downs++; }, true); }
      const box = () => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      let [x, y] = box();
      const free = () => { const top = document.elementFromPoint(x, y); return top && (n.contains(top) || top.contains(n)); };
      // Fuera de la ventana, o debajo de algo que no se mueve, como el pie.
      if (!free()) { n.scrollIntoView({ block: 'center', inline: 'center' }); [x, y] = box(); }
      await new Promise((r) => setTimeout(r, 80));
      const [a, b] = box();
      const link = n.closest('a[href]');
      const leaves = Boolean(link && !link.target && !link.hasAttribute('download') && link.origin + link.pathname !== location.origin + location.pathname);
      // En un simulador lento pueden pasar 80 ms sin dibujar nada: quieto es también que no se esté moviendo nada de lo que lo contiene.
      const moving = document.getAnimations().some((m) => m.playState === 'running' && m.effect?.target?.contains(n));
      return a === x && b === y && !moving && free() ? [Math.round(x), Math.round(y), leaves] : null;
    })()`, css));
    // En el campo que tiene el foco. Si las teclas no llegan, se rellena desde la página y el informe lo cuenta.
    const keys = async (/** @type {string} */ text) => {
      const field = await send('GET', '/element/active');
      await send('POST', `/element/${field[ELEMENT]}/value`, { text });
      for (let i = 0; i < 30; i++) { if (await evaluate('document.activeElement.value === arguments[0]', text)) return; await wait(100); }
      typed = false;
      await evaluate(`(() => { const n = document.activeElement; n.value = arguments[0]; n.dispatchEvent(new Event('input', { bubbles: true })); })()`, text);
    };
    const seen = (/** @type {string} */ css) => evaluate(`Boolean((${PICK})(arguments[0], true))`, css);
    const page = {
      evaluate,
      close: async () => {},
      // Un simulador va más despacio, y eso no es un fallo.
      setDefaultTimeout: (/** @type {number} */ ms) => { patience = touch ? Math.max(ms, 20000) : ms; },
      emulateMedia: async () => { still = true; },
      on: (/** @type {string} */ event, /** @type {(x: any) => void} */ tell) => { (heard[event] ??= []).push(tell); },
      goto: async (/** @type {string} */ url) => {
        // Tras pasar de una página a otra con un enlace, por un momento Safari dice que no tiene ventana.
        // Y un simulador recién encendido puede no cargar a tiempo la primera página: se le pide otra vez, una sola.
        for (let left = 5, slow = touch; ; left--) {
          try { await send('POST', '/url', { url }); break; } catch (e) {
            const late = /^Error: timeout:/.test(String(e));
            if (!left || !(late ? slow : /no such window/.test(String(e)))) throw e;
            if (late) slow = false;
            await wait(500);
          }
        }
        await evaluate(`(() => { window.__errors = []; addEventListener('error', (e) => __errors.push(e.message)); addEventListener('unhandledrejection', (e) => __errors.push(String(e.reason)));
          if (!${still}) return;
          const media = matchMedia; window.matchMedia = (q) => (q.includes('reduced-motion') ? { matches: true, addEventListener() {}, removeEventListener() {} } : media.call(window, q));
          document.head.append(Object.assign(document.createElement('style'), { textContent: '*, *::before, *::after, dialog::backdrop { animation: none !important; transition: none !important }' })); })()`);
      },
      waitForFunction: (/** @type {string} */ code) => waitFor(code, () => evaluate(`Boolean(${code})`)),
      waitForSelector: (/** @type {string} */ css) => waitFor(css, () => seen(css)),
      waitForURL: (/** @type {string} */ end) => waitFor(end, async () => (await address()).split(/[?#]/)[0].endsWith(end.replace('**', ''))),
      locator: (/** @type {string} */ css) => ({ isVisible: () => seen(css) }),
      click: async (/** @type {string} */ css) => {
        taps.all++;
        for (let left = 2; ; left--) {
          const [x, y, leaves] = await spot(css);
          const before = leaves ? await address() : await evaluate('[window.__clicks, window.__downs]');
          // Sin pausa entre bajar y subir, y soltando lo que quedara de antes.
          const tap = () => send('POST', '/actions', { actions: [{ type: 'pointer', id: touch ? 'dedo' : 'raton', parameters: { pointerType: touch ? 'touch' : 'mouse' }, actions: [{ type: 'pointerMove', x, y, duration: 0, origin: 'viewport' }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] }, leaves ? 15000 : undefined);
          if (leaves) {
            // La página se va: ejecutar algo en ella mientras tanto deja colgado a safaridriver, o tira la sesión. Se mira solo la dirección.
            // Se suelta enseguida: si no, en el simulador es una pulsación larga.
            await tap().catch(() => {});
            await send('DELETE', '/actions', undefined, 10000).catch(() => {});
            let gone = false;
            for (let i = 0; i < 50 && !gone; i++) { const now = await address(); gone = Boolean(now) && now !== before; if (!gone) await wait(100); }
            if (gone) return void await waitFor('la página nueva está cargada', () => evaluate('document.readyState === "complete"'));
          } else {
            await tap();
            await send('DELETE', '/actions');
            // En el simulador el toque puede llegar tarde, y repetirlo antes serían dos: el segundo cierra el menú que abrió el primero.
            // Se repite cuando la página ya ha visto el dedo y no lo tomó por un clic, o si en 20 segundos no ha llegado.
            for (let i = 0, seen = 0; i < (touch ? 200 : 25) && seen < 25; i++) {
              const [clicks, downs] = await evaluate('[window.__clicks, window.__downs]');
              if (clicks > before[0]) return;
              if (downs > before[1]) seen++;
              await wait(100);
            }
          }
          await evaluate('getSelection().removeAllRanges()');
          if (!left) break;
        }
        // Se sigue con un clic de la propia página, para probar lo demás, y el informe lo cuenta.
        taps.missed++;
        // Con espera, para que la página conteste antes de irse si es un enlace.
        await evaluate(`(() => { const n = (${PICK})(arguments[0], true); setTimeout(() => n.click(), 50); })()`, css);
      },
      fill: async (/** @type {string} */ css, /** @type {string} */ text) => {
        await page.waitForSelector(css);
        await evaluate(`(() => { const n = (${PICK})(arguments[0].css, true); n.focus(); n.value = arguments[0].text; for (const e of ['input', 'change']) n.dispatchEvent(new Event(e, { bubbles: true })); })()`, { css, text });
      },
      focus: async (/** @type {string} */ css) => { await page.waitForSelector(css); await evaluate(`(${PICK})(arguments[0], true).focus()`, css); },
      type: keys,
      keyboard: { press: async (/** @type {string} */ combo) => {
        const CODES = { Alt: '\uE00A', Shift: '\uE008', Control: '\uE009', ArrowRight: '\uE014', ArrowLeft: '\uE012', Enter: '\uE007', Escape: '\uE00C' };
        const list = combo.split('+').map((k) => CODES[/** @type {keyof typeof CODES} */ (k)] ?? k);
        await send('POST', '/actions', { actions: [{ type: 'key', id: 'teclado', actions: [...list.map((value) => ({ type: 'keyDown', value })), ...list.toReversed().map((value) => ({ type: 'keyUp', value }))] }] });
      } },
      screenshot: async (/** @type {{ path: string, type?: string }} */ { path: file, type }) => {
        fs.writeFileSync(`${file}.png`, Buffer.from(await send('GET', '/screenshot'), 'base64'));
        // Las del iPad pesan varios megas cada una.
        if (type === 'jpeg') { sh('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '60', '-Z', '1400', `${file}.png`, '--out', file]); fs.rmSync(`${file}.png`); } else fs.renameSync(`${file}.png`, file);
      },
    };
    return page;
  };
  return { capabilities, send, newPage, taps, typed: () => typed, close: () => send('DELETE', '') };
}

// La misma página, pasando por aquí para meterle un script nuestro que cuenta lo que ve: así se prueba el Safari normal, sin safaridriver.
/** @param {any} app @param {string} code */
async function spy(app, code) {
  const target = new URL(app.url);
  /** @type {any[]} */
  const said = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/__dato') {
      let body = '';
      req.on('data', (d) => { body += d; }).on('end', () => { said.push(JSON.parse(body)); res.end('{}'); });
      return;
    }
    const up = http.request({ host: '127.0.0.1', port: target.port, path: req.url, method: req.method, headers: { ...req.headers, host: target.host, ...(req.headers.origin && { origin: target.origin }), 'accept-encoding': 'identity' } }, (from) => {
      if (!from.headers['content-type']?.includes('text/html')) { res.writeHead(from.statusCode ?? 500, from.headers); from.pipe(res); return; }
      let html = '';
      from.setEncoding('utf8').on('data', (d) => { html += d; }).on('end', () => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`${html}<script>(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); while (!document.querySelector('.card')) await w(100); await w(1500); const dato = await (${code})(w); await fetch('/__dato', { method: 'POST', body: JSON.stringify(dato) }); })()</script>`);
      });
    });
    up.on('error', () => res.destroy());
    req.pipe(up);
  }).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', () => ok(null)));
  return {
    url: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`,
    said: async (/** @type {number} */ ms) => { for (const end = Date.now() + ms; !said.length;) { if (Date.now() > end) throw new Error('la página no contesta'); await wait(300); } return said[0]; },
    close: () => { server.close(); server.closeAllConnections(); },
  };
}

// safaridriver no sabe arrastrar (selecciona el texto) ni combinar teclas. Con el ratón y el teclado del sistema, en el Safari normal, es
// como lo hace una persona. where: dónde se pulsa, contado desde la página; swift: lo que se hace ahí.
/** @param {any} app @param {string} root @param {string} where @param {(at: Record<string, number>) => string} swift @param {() => Promise<boolean>} done */
async function byHand(app, root, where, swift, done) {
  const page = await spy(app, `async () => { const top = screenY + outerHeight - innerHeight; ${where} }`);
  try {
    sh('open', ['-a', 'Safari', page.url]);
    const file = path.join(root, 'a-mano.swift');
    fs.writeFileSync(file, `import CoreGraphics
import Foundation
func mouse(_ type: CGEventType, _ x: Double, _ y: Double, _ pause: UInt32) { CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left)!.post(tap: .cghidEventTap); usleep(pause) }
func key(_ code: CGKeyCode, _ flags: CGEventFlags) { for down in [true, false] { let e = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)!; e.flags = flags; e.post(tap: .cghidEventTap); usleep(80000) } }
${swift(await page.said(60000))}
`);
    sh('swift', [file], 180000);
    await until('queda guardado', done);
  } finally { page.close(); }
}

const BY_HAND = {
  'mover arrastrando, con el ratón': (/** @type {any} */ app, /** @type {string} */ root) => byHand(app, root, `
    const card = document.querySelector('.card[data-id=T-1]');
    card.scrollIntoView({ block: 'center' });
    const from = card.getBoundingClientRect();
    const to = document.querySelector('.cell[data-column=review][data-lane="' + card.closest('.cell').dataset.lane + '"]').getBoundingClientRect();
    return { x: screenX + from.x + from.width / 2, y: top + from.y + 12, to: screenX + to.x + to.width / 2 };`,
  ({ x, y, to }) => `mouse(.mouseMoved, ${x}, ${y}, 300000)
mouse(.leftMouseDown, ${x}, ${y}, 500000)
for i in 1...30 { mouse(.leftMouseDragged, ${x} + ${to - x} * Double(i) / 30, ${y}, 40000) }
usleep(600000)
mouse(.leftMouseUp, ${to}, ${y}, 300000)`,
  async () => (await app.card('T-1')).column === 'review'),
  // Se pulsa antes en el título de la página, para que las teclas vayan a ella y no a la barra de direcciones.
  'mover con el teclado': (/** @type {any} */ app, /** @type {string} */ root) => byHand(app, root, `
    addEventListener('mouseup', () => setTimeout(() => document.querySelector('.card[data-id=T-2] .title').focus(), 200));
    const title = document.querySelector('h1').getBoundingClientRect();
    return { x: screenX + title.x + 10, y: top + title.y + title.height / 2 };`,
  ({ x, y }) => `mouse(.mouseMoved, ${x}, ${y}, 300000)
mouse(.leftMouseDown, ${x}, ${y}, 80000)
mouse(.leftMouseUp, ${x}, ${y}, 800000)
key(124, .maskAlternate)`,
  async () => (await app.card('T-2')).column === 'doing'),
};

// Los de tamaño normal: el iPad grande enseña la página como un ordenador.
const MODELS = { iPhone: /^iPhone \d+$/, iPad: /^iPad \(/ };
// Un aparato de cada, con el iOS más nuevo de los que trae este Mac.
/** @param {keyof typeof MODELS} kind */
function startDevice(kind) {
  /** @type {Record<string, { name: string, udid: string }[]>} */
  const all = JSON.parse(sh('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], BOOT_MS)).devices;
  const numbers = (/** @type {string} */ id) => (/iOS-(\d+)-(\d+)/.exec(id) ?? []).slice(1).map(Number);
  const [system] = Object.keys(all).filter((id) => numbers(id).length && all[id].some((d) => MODELS[kind].test(d.name))).sort((a, b) => numbers(b)[0] - numbers(a)[0] || numbers(b)[1] - numbers(a)[1]);
  if (!system) throw new Error(`este Mac no trae ningún simulador de ${kind}`);
  const { name, udid } = /** @type {{ name: string, udid: string }} */ (all[system].find((d) => MODELS[kind].test(d.name)));
  sh('xcrun', ['simctl', 'boot', udid], BOOT_MS);
  sh('xcrun', ['simctl', 'bootstatus', udid, '-b'], 10 * 60000);
  return { name: `${name}, iOS ${numbers(system).join('.')}`, simctl: (/** @type {string} */ command, /** @type {string[]} */ ...args) => sh('xcrun', ['simctl', command, udid, ...args], 180000), udid };
}

const SIZES = { mac: 'ordenador', iPhone: 'móvil', iPad: 'tableta' };

// El simulador cierra Safari de vez en cuando, y sin sesión falla todo lo que queda aunque la página esté bien: se abre otra y esa parte
// se repite, una sola vez. Si es la página la que lo tira, vuelve a pasar y sale como fallo.
/** @template T @param {() => Promise<T>} run @param {() => Promise<boolean>} alive @param {() => Promise<void>} reopen */
async function twiceIfLost(run, alive, reopen) {
  const found = await run();
  if (await alive()) return found;
  await reopen();
  return run();
}

/** @param {keyof typeof SIZES} part @param {{ out: string, lang: string }} options */
async function runPart(part, { out, lang }) {
  const size = SIZES[part];
  const shots = path.join(out, 'capturas', `safari-${part}`);
  fs.rmSync(shots, { recursive: true, force: true });
  fs.mkdirSync(shots, { recursive: true });
  // En macOS la carpeta temporal de siempre es demasiado larga para el cerrojo de los datos.
  const root = fs.mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : os.tmpdir(), 'atalaya-safari-'));
  const web = await serveWeb(path.join(root, 'web'), 0);
  const [clean, normal] = await Promise.all(['pantallas', 'a-mano'].map((name) => startSample(path.join(root, name), lang)));
  // Sale según pasa, con la hora de GitHub: el resto del informe solo se escribe al final.
  const say = (/** @type {string} */ text) => console.log(`· ${text}`);
  // Hasta que contesta. Recién cerrado el anterior, a veces se cierra solo nada más arrancar: se vuelve a intentar.
  const startDriver = async () => {
    for (let left = 5; ; left--) {
      const child = spawn('safaridriver', ['-p', String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
      let said = '';
      child.stderr.on('data', (d) => { said += d; });
      child.on('error', (e) => { said += e.message; });
      for (const end = Date.now() + 20000; Date.now() < end && child.exitCode === null && !child.signalCode; await wait(200)) {
        if (await driver('GET', '/status', undefined, 5000).then(() => true, () => false)) return child;
      }
      const why = `safaridriver no arranca en el puerto ${port}: ${child.exitCode === null ? 'no contesta' : `se cierra con ${child.exitCode}`} ${line(new Error(said.trim()))}`;
      say(why);
      await stopDriver(child);
      if (!left) throw new Error(why);
      port++;
      await wait(5000);
    }
  };
  const stopDriver = async (/** @type {import('node:child_process').ChildProcess} */ child) => {
    if (child.exitCode !== null || child.signalCode) return;
    const gone = new Promise((ok) => child.once('exit', ok));
    child.kill();
    const slow = setTimeout(() => child.kill('SIGKILL'), 5000);
    await gone;
    clearTimeout(slow);
  };
  let safaridriver = await startDriver();
  /** @type {any[]} */
  const checks = [];
  const group = { name: part, size, shots: `capturas/safari-${part}`, checks };
  const step = async (/** @type {string} */ name, /** @type {() => any} */ run) => { try { await run(); checks.push({ name, ok: true }); return true; } catch (e) { checks.push({ name, ok: false, detail: line(e) }); return false; } };
  let device;
  try {
    if (part !== 'mac') {
      device = startDevice(part);
      group.name = device.name;
      // Además de probarlo, calienta: la primera vez Safari tarda más de lo que safaridriver le espera. Aquí sí salen la barra de direcciones y el teclado.
      const { simctl } = device;
      const page = await spy(normal, `async (w) => { document.querySelector('#newCardBtn').click(); await w(1500); return { bottom: Math.round(document.querySelector('#cardForm button[value=save]').getBoundingClientRect().bottom), height: innerHeight }; }`);
      await step('en el Safari normal, «Guardar» cabe en la pantalla', async () => {
        // Recién encendido puede ir tan lento que no abra la página: se le pide otra vez.
        let seen;
        for (let left = 3; !seen; left--) { try { simctl('openurl', page.url); seen = await page.said(120000); } catch (e) { if (!left) throw e; } }
        const { bottom, height } = seen;
        if (bottom > height) throw new Error(`acaba ${bottom - height} px por debajo`);
      });
      page.close();
    }
    const wanted = device ? { platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': device.udid } : {};
    /** @type {any[]} */
    const sessions = [];
    const now = () => sessions.at(-1);
    // Un intento a medias, o una sesión que se cae, deja a Safari emparejado con ella y no admite otra: se cierran los dos. Safari se abre
    // antes de pedir la sesión, que en frío tarda más de lo que safaridriver le espera. Con restart, además se reinicia el simulador.
    const reset = async (/** @type {boolean} */ restart) => {
      await stopDriver(safaridriver);
      port++;
      if (device) {
        const { simctl } = device;
        const quiet = (/** @type {string} */ command, /** @type {string[]} */ ...args) => { try { simctl(command, ...args); } catch { /* ya estaba cerrado */ } };
        if (restart) quiet('shutdown'); else quiet('terminate', 'com.apple.mobilesafari');
        simctl('bootstatus', '-b');
        quiet('openurl', clean.url);
        await wait(restart ? 30000 : 10000);
      }
      safaridriver = await startDriver();
    };
    const open = async () => {
      for (let left = 3; ; left--) {
        try { sessions.push(await openSafari(wanted, { touch: Boolean(device) })); say('sesión de Safari abierta'); break; } catch (e) {
          say(`Safari no abre la sesión: ${line(e)}`);
          if (!left) throw e;
          await reset(left < 3);
        }
      }
      if (!device) await now().send('POST', '/window/rect', { width: 1440, height: 900 });
    };
    const alive = () => now().send('GET', '/url').then(() => true, () => false);
    const survive = async (/** @type {() => Promise<any[]>} */ run) => { checks.push(...await twiceIfLost(run, alive, async () => { say('se ha caído la sesión de Safari'); await reset(false); await open(); })); };
    await open();
    const { capabilities } = now();
    group.name = `${device ? device.name : `macOS ${capabilities['safari:platformVersion']}`}, Safari ${capabilities.browserVersion}`;
    await survive(() => runWeb({ context: now(), url: web.url, size, lang, shots }));
    await survive(async () => {
      // Con datos nuevos cada vez: el recorrido cambia el tablero.
      const app = await startSample(path.join(root, `recorrido-${sessions.length}`), lang);
      try { return await runJourney(now(), { type: device ? 'ios' : 'safari', size, app, shots, download: device ? readBlob : readDownloads }); } finally { app.close(); }
    });
    await survive(() => runScreens(now(), { size, app: clean, shots, tabs: 1, ms: 45000, tries: 2 }));
    const [all, missed] = ['all', 'missed'].map((key) => sessions.reduce((sum, x) => sum + x.taps[key], 0));
    const typed = sessions.every((x) => x.typed());
    if (!device && missed) checks.push({ name: 'pulsar con el ratón', ok: null, detail: `Safari no tomó por un clic ${missed} de ${all}: esos se pulsaron desde la página` });
    if (sessions.length > 1) checks.push({ name: 'Safari sigue abierto hasta el final', ok: null, detail: `se cerró ${sessions.length - 1} veces y lo que se estaba probando se repitió en otra sesión` });
    if (device) checks.push({ name: 'pulsar con el dedo', ok: missed ? null : true, ...(missed && { detail: `el simulador alargó ${missed} de ${all} toques y Safari no los tomó por un clic: esos se pulsaron desde la página` }) });
    if (device) checks.push({ name: 'escribir con el teclado', ok: typed ? true : null, ...(!typed && { detail: 'las teclas no llegan al simulador: el texto se puso desde la página' }) });
    await now().close().catch(() => {});
    if (!device) for (const [name, run] of Object.entries(BY_HAND)) await step(`en el Safari normal, ${name}`, () => run(normal, root));
  } catch (e) {
    checks.push({ name: 'termina', ok: false, detail: line(e) });
  } finally {
    safaridriver.kill();
    for (const x of [clean, normal]) x.close();
    web.kill();
    try { device?.simctl('shutdown'); } catch { /* el Mac se borra al terminar */ }
    fs.rmSync(root, { recursive: true, force: true });
  }
  for (const c of checks) if ('shot' in c && path.isAbsolute(c.shot)) c.shot = path.relative(out, c.shot).split(path.sep).join('/');
  return group;
}

/** @param {any} _page @param {() => Promise<void>} press */
async function readDownloads(_page, press) {
  const folder = path.join(os.homedir(), 'Downloads');
  const before = new Set(fs.readdirSync(folder));
  await press();
  let name;
  await until('el fichero está en Descargas', () => { name = fs.readdirSync(folder).find((f) => !before.has(f) && f.endsWith('.json')); return Boolean(name); });
  const file = path.join(folder, String(name));
  const content = fs.readFileSync(file, 'utf8');
  fs.rmSync(file);
  return content;
}

// En el iPhone y el iPad, lo que se guarda queda dentro del simulador: se lee el contenido antes de que Safari lo descargue.
/** @param {any} page @param {() => Promise<void>} press */
async function readBlob(page, press) {
  await page.evaluate("(() => { const make = URL.createObjectURL; URL.createObjectURL = (b) => { b.text().then((t) => { window.__blob = t; }); return make.call(URL, b); }; HTMLAnchorElement.prototype.click = () => {}; })()");
  await press();
  await page.waitForFunction('window.__blob');
  return page.evaluate('window.__blob');
}

module.exports = { runPart, openSafari, twiceIfLost, PICK };

if (require.main === module) {
  const [part, lang = 'es'] = process.argv.slice(2);
  if (!Object.hasOwn(SIZES, part)) throw new Error(`Uso: node dev/prerelease/safari.js ${Object.keys(SIZES).join('|')}`);
  const out = path.join(__dirname, '..', '..', 'dist', 'prerelease');
  runPart(/** @type {keyof typeof SIZES} */ (part), { out, lang }).then((group) => {
    fs.writeFileSync(path.join(out, `safari-${part}.json`), JSON.stringify(group));
    for (const c of group.checks) console.log(`${c.ok === null ? '–' : c.ok ? '✓' : '✗'} ${c.name}${c.detail ? `: ${c.detail}` : ''}`);
    process.exit(group.checks.some((c) => c.ok === false) ? 1 : 0);
  });
}
