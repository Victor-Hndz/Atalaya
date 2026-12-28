#!/usr/bin/env node
'use strict';
// Guarda las claves (de los tableros compartidos, con la que firma este equipo y la de firmar extensiones) protegidas con la cuenta del
// sistema: quien copie la carpeta de datos no puede usarlas con otra cuenta ni en otro equipo. No protege de un programa que use tu misma
// cuenta, ni los textos de los tableros.
//
//   node app/protect.js <carpeta nueva> [--data <carpeta de datos>]     guarda ahí una copia sin proteger, para llevarla a otro equipo
//
// El sistema guarda una sola clave (DPAPI en Windows, el Llavero en Mac, el almacén de claves en Linux) y con ella se cifran las demás: así
// solo hay que llamarlo una vez. vault.json dice cómo pedírsela. Sin almacén, como en Docker, las claves se guardan sin proteger.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const MARK = 'atalaya-protected 1 ';
const VAULT = 'vault.json';
const NAME = 'Atalaya Kanban';
const KEY = /^[\w-]{43}$/;
const RETRY_MS = 60000;
const fail = (message, status = 503) => Object.assign(new Error(message), { status });

// Lo secreto va por la entrada del programa: los argumentos los ve cualquiera del equipo.
function runProgram(exe, args, input = '') {
  const { status, stdout, stderr, error } = spawnSync(exe, args, { input, encoding: 'utf8', windowsHide: true, timeout: 15000 });
  return { status, out: String(stdout ?? '').trim(), err: error ? error.message : String(stderr ?? '').trim(), missing: /** @type {any} */ (error)?.code === 'ENOENT' };
}

// El almacén de claves del sistema, o null si no hay. put devuelve lo que hay que guardar en vault.json; get, la clave, o '' si con esta cuenta
// no se puede abrir. Un fallo que puede ser de un momento (el almacén bloqueado, el programa que no contesta) es una excepción.
// keychain: otro llavero, para los tests.
/** @param {{ platform?: string, container?: any, run?: typeof runProgram, keychain?: string }} [options] */
function systemStore({ platform = process.platform, container = false, run = runProgram, keychain = '' } = {}) {
  if (container) return null;
  const ask = (done, lost) => {
    if (done.status === 0 && done.out) return done.out;
    if (lost) return '';
    throw new Error(done.err || `it ended with ${done.status}`);
  };
  if (platform === 'win32') {
    const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const dpapi = (what, data) => run(exe, ['-NoProfile', '-NonInteractive', '-Command', [
      "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Security;",
      '$data = [Convert]::FromBase64String([Console]::In.ReadToEnd());',
      `try { $data = [Security.Cryptography.ProtectedData]::${what}($data, $null, 'CurrentUser') } catch [Security.Cryptography.CryptographicException] { exit 3 };`,
      '[Console]::Out.Write([Convert]::ToBase64String($data))',
    ].join(' ')], data);
    return {
      how: 'windows',
      put: (id, key) => ask(dpapi('Protect', Buffer.from(key).toString('base64')), false),
      get: (id, box) => { const done = dpapi('Unprotect', box); return Buffer.from(ask(done, done.status === 3), 'base64').toString(); },
      drop: () => {},
    };
  }
  if (platform === 'darwin') {
    const exe = '/usr/bin/security';
    const where = keychain ? [keychain] : [];
    return {
      how: 'mac',
      put: (id, key) => { run(exe, ['-i'], `add-generic-password -a ${id} -s "${NAME}" -w ${key}${keychain && ` "${keychain}"`}\n`); return ''; },
      get: (id) => { const done = run(exe, ['find-generic-password', '-a', id, '-s', NAME, '-w', ...where]); return ask(done, done.status === 44); },
      drop: (id) => { run(exe, ['delete-generic-password', '-a', id, '-s', NAME, ...where]); },
    };
  }
  if (platform !== 'linux') return null;
  const which = (id) => ['application', 'atalaya', 'id', id];
  return {
    how: 'linux',
    put: (id, key) => { run('secret-tool', ['store', `--label=${NAME}`, ...which(id)], key); return ''; },
    // Si no está, termina con 1 y sin decir nada.
    get: (id) => { const done = run('secret-tool', ['lookup', ...which(id)]); return ask(done, done.missing || (done.status === 1 && !done.err)); },
    drop: (id) => { run('secret-tool', ['clear', ...which(id)]); },
  };
}

/** @param {string} dataDir @param {{ store?: ReturnType<typeof systemStore>, now?: () => number }} [options] */
function createVault(dataDir, { store = systemStore(), now = Date.now } = {}) {
  const file = path.join(dataDir, VAULT);
  /** @type {Buffer | null} */
  let key = null;
  // open: se puede usar; lost: con esta cuenta no se abre; later: ahora no contesta; '': aún no hay, o no se ha mirado.
  let state = '';
  let retry = 0;
  let failed = false;
  let plain = false;

  function look() {
    if (state === 'open' || state === 'lost' || (state === 'later' && now() < retry)) return state;
    let text = '';
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
      if (e.code === 'ENOENT') return (state = '');
      retry = now() + RETRY_MS;
      return (state = 'later');
    }
    let saved;
    try { saved = JSON.parse(text); } catch { /* a medias: no se llegó a usar */ }
    if (!store || saved?.how !== store.how || typeof saved.id !== 'string') return (state = 'lost');
    try {
      const found = store.get(saved.id, saved.box);
      if (!KEY.test(found)) return (state = 'lost');
      key = Buffer.from(found, 'base64url');
      return (state = 'open');
    } catch (e) {
      console.error(`Atalaya: the protected keys could not be opened: ${e.message}`);
      retry = now() + RETRY_MS;
      return (state = 'later');
    }
  }

  // La clave del sistema no se usa hasta que él mismo la ha devuelto: lo que se cifre con ella tiene que poder abrirse mañana.
  function create() {
    if (!store || failed) return false;
    const id = crypto.randomUUID();
    const fresh = crypto.randomBytes(32).toString('base64url');
    try {
      const box = store.put(id, fresh);
      if (store.get(id, box) !== fresh) throw new Error('the system did not give back what it kept');
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify({ how: store.how, id, box }, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
    } catch (e) {
      // La ha creado a la vez otro programa de Atalaya: vale la suya.
      if (e.code === 'EEXIST') return look() === 'open';
      failed = true;
      console.error(`Atalaya: the keys are kept unprotected: ${e.message}`);
      return false;
    }
    key = Buffer.from(fresh, 'base64url');
    state = 'open';
    return true;
  }

  function seal(text) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', /** @type {Buffer} */ (key), iv);
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return MARK + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  }
  function unseal(sealed) {
    const data = Buffer.from(sealed.slice(MARK.length), 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', /** @type {Buffer} */ (key), data.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  }

  // Sustituye al fichero solo cuando lo nuevo se ha podido leer.
  function put(target, text) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, key ? seal(text) : text, { mode: 0o600, flush: true });
      const back = fs.readFileSync(tmp, 'utf8');
      if ((key ? unseal(back) : back) !== text) throw fail(`${target} could not be written`, 500);
      fs.renameSync(tmp, target);
    } finally { fs.rmSync(tmp, { force: true }); }
    if (!key) plain = true;
  }

  const opens = (text) => { try { unseal(text); return true; } catch { return false; } };

  return {
    // Lo que guarda un fichero; '' si no está. Si estaba sin proteger, lo protege. Si no se puede abrir, es un error y no se toca nada.
    /** @param {string} target @returns {string} */
    read(target) {
      let text = '';
      try { text = fs.readFileSync(target, 'utf8').trim(); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; }
      if (text.startsWith(MARK)) {
        if (look() !== 'open') throw fail('the protected keys of this computer cannot be opened with this account');
        return unseal(text);
      }
      if (!text) return '';
      try {
        if (look() === 'open' || (state === '' && create())) put(target, text);
        else plain = true;
      } catch { plain = true; }
      return text;
    },
    // Una que no se puede abrir no se borra: se aparta, por si la cuenta la vuelve a abrir.
    /** @param {string} target @param {string} text */
    write(target, text) {
      if (look() === 'later') throw fail('the protected keys of this computer cannot be opened now: try again in a minute');
      const aside = (name, extension = '') => fs.renameSync(name, `${name.slice(0, name.length - extension.length)}-lost-${now()}${extension}`);
      if (state === 'lost') {
        aside(file, '.json');
        state = '';
      }
      if (state === '') create();
      const old = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').trim() : '';
      if (old.startsWith(MARK) && !opens(old)) aside(target);
      put(target, text);
    },
    // Para el diagnóstico: on, off (alguna va sin proteger), closed (no se abren) o '' si no hay ninguna.
    status() {
      const seen = look();
      return seen === 'lost' || seen === 'later' ? 'closed' : plain ? 'off' : seen === 'open' ? 'on' : '';
    },
    // Al borrar los datos: lo que quedó en el almacén del sistema.
    forget() {
      try { store?.drop(JSON.parse(fs.readFileSync(file, 'utf8')).id); } catch { /* no hay */ }
    },
  };
}

// Los ficheros protegidos de una carpeta de datos.
function protectedIn(dataDir) {
  return ['signing-key.pem', ...(fs.existsSync(path.join(dataDir, 'ext')) ? fs.readdirSync(path.join(dataDir, 'ext'), { recursive: true }).map((name) => path.join('ext', String(name))) : [])]
    .filter((name) => { try { return ['', '.pem', '.json'].includes(path.extname(name)) && fs.readFileSync(path.join(dataDir, name), 'utf8').startsWith(MARK); } catch { return false; } });
}

// Copia sin proteger, con las mismas carpetas: para usarla en otro equipo basta con ponerla en la carpeta de datos.
function copyKeys(dataDir, target, vault = createVault(dataDir)) {
  if (fs.existsSync(target)) throw fail(`${target} already exists`, 409);
  // Antes de escribir nada, que se abran todas. Las que se apartaron por no abrirse no cuentan.
  const found = protectedIn(dataDir).filter((name) => !/-lost-\d+$/.test(name)).map((name) => [name, vault.read(path.join(dataDir, name))]);
  for (const [name, text] of found) {
    fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(target, name), text, { mode: 0o600, flag: 'wx' });
  }
  return found.map(([name]) => name);
}

module.exports = { MARK, systemStore, createVault, copyKeys };

if (require.main === module) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--data');
  const [dataDir] = at < 0 ? [path.join(os.homedir(), '.atalaya')] : args.splice(at, 2).slice(1);
  if (args.length !== 1 || !dataDir) {
    console.error('Uso / Usage: node app/protect.js <carpeta nueva / new folder> [--data <carpeta de datos / data folder>]');
    process.exit(1);
  }
  try {
    const target = path.resolve(args[0]);
    const names = copyKeys(path.resolve(dataDir), target);
    console.log(names.length
      ? `${target}\n${names.join('\n')}\n\nEsta copia va sin proteger: quien la tenga puede entrar en tus tableros compartidos y firmar como tú. Con Atalaya cerrada, ponla en la carpeta .atalaya del otro equipo y después bórrala de donde la hayas dejado. Es para cambiar de equipo: no firmes con ella en dos a la vez. En el segundo, únete con la invitación.\nThis copy is not protected: whoever has it can get into your shared boards and sign as you. With Atalaya closed, put it in the .atalaya folder of the other computer and then delete it from wherever you left it. It is for moving to another computer: do not sign with it on two at once. On the second one, join with the invitation.`
      : 'No hay ninguna clave protegida. / There is no protected key.');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
