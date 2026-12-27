'use strict';
// Entornos de Atalaya en Docker, cada uno con su nombre, su puerto y su volumen. No comparten nada, así que pueden estar en marcha a la
// vez, también con la Atalaya de siempre. Lo usan el lanzador (--docker) y la extensión docker.
//
// Docker se maneja siempre desde fuera: dentro del contenedor no está, ni se monta docker.sock, que daría el control de todo el equipo.
// Lo que hay que saber de cada entorno está en las etiquetas que le pone compose.yaml; no se guarda en ningún otro sitio.

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { HEADER, KEY, keyOf, linkTo } = require('./key.js');
const { version: VERSION } = require('../package.json');

const ROOT = path.join(__dirname, '..');
// Es parte del nombre del contenedor, del volumen y del equipo (hostname).
const NAME = /^[a-z0-9]([a-z0-9-]{0,18}[a-z0-9])?$/;
// Lejos de los puertos del lanzador (6431 a 6435) y de la demo (6439 y 6440).
const PORTS = Array.from({ length: 50 }, (_, i) => 6441 + i);
const MAIN_PORT = 6431;
const START_MS = 30000;
const FIELDS = ['.Names', '.State', '.Label "atalaya.env"', '.Label "atalaya.port"', '.Label "atalaya.test"'].map((x) => `{{${x}}}`).join('\t');

const fail = (message, status = 409) => Object.assign(new Error(message), { status });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const idOf = (name) => (name ? `atalaya-${name}` : 'atalaya');

function runDocker(args, env = {}) {
  return new Promise((ok, ko) => {
    // La primera vez descarga la imagen de Node.
    execFile('docker', args, { cwd: ROOT, env: { ...process.env, ...env }, windowsHide: true, timeout: 5 * 60000, maxBuffer: 16e6 }, (e, out, err) => {
      if (!e) return ok(out);
      if (e.code === 'ENOENT') return ko(fail('docker is not installed'));
      const text = String(err || e.message).trim();
      if (/docker daemon|docker API|docker_engine|docker\.sock/i.test(text)) return ko(fail('docker is not running'));
      ko(fail(`docker: ${text.split('\n').at(-1)?.trim()}`));
    });
  });
}

const isFree = (port) => new Promise((ok) => {
  const probe = net.createServer().once('error', () => ok(false)).once('listening', () => probe.close(() => ok(true)));
  probe.listen(port, '127.0.0.1');
});

// lang: en qué idioma empieza un entorno nuevo. run, request y free se cambian en los tests, que nunca llaman a Docker.
function createEnvironments({ lang: locale = Intl.DateTimeFormat().resolvedOptions().locale, run = runDocker, request = fetch, free = isFree } = {}) {
  // La clave de un entorno está en su volumen: la lee Docker. Cambia si se vacía, y entonces la de antes no demuestra nada.
  const keys = new Map();
  const readFrom = (env) => async () => {
    if (!keys.has(env.id)) keys.set(env.id, (await run(['exec', env.id, 'cat', '/home/node/.atalaya/key']).catch(() => '')).trim());
    return KEY.test(keys.get(env.id)) ? keys.get(env.id) : '';
  };
  const withKey = async (env, work) => work().catch((e) => {
    if (!keys.delete(env.id)) throw e;
    return work();
  });
  const noAnswer = (env) => () => { throw fail(`${env.id} does not answer`); };
  const ask = async (env, route, body) => {
    const key = await withKey(env, () => keyOf(env.url, { request, readFrom: readFrom(env) })).catch(noAnswer(env));
    const headers = { 'content-type': 'application/json', ...(key && { [HEADER]: key }) };
    const res = await request(`${env.url}api/${route}`, { headers, ...(body && { method: 'POST', body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) }).catch(noAnswer(env));
    const data = await res.json();
    if (!res.ok) throw fail(data.error ?? `${env.id} answered ${res.status}`, res.status);
    return data;
  };
  const compose = (env, ...args) => run(['compose', '-p', env.id, '-f', path.join(ROOT, 'compose.yaml'), ...args], {
    ATALAYA_ENV: env.name, ATALAYA_PORT: String(env.port), ATALAYA_TEST: env.test ? '1' : '', ATALAYA_IMAGE: `atalaya:${VERSION}`, ATALAYA_LANG: locale.startsWith('es') ? 'es_ES.UTF-8' : 'en_US.UTF-8',
    // Sin ella, los días y las horas serían los de compose.yaml, no los de este equipo.
    TZ: process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  // --build: con el código de esta carpeta, para que el entorno sea de la misma versión que quien lo crea.
  const up = (env) => compose(env, 'up', '-d', '--build', '--wait');

  async function containers() {
    const out = await run(['ps', '-a', '--filter', 'label=atalaya.env', '--format', FIELDS]);
    return out.split(/\r?\n/).filter(Boolean).map((line) => {
      const [id, state, name = '', port = '', test = ''] = line.split('\t');
      return { id, name, port: Number(port), url: `http://127.0.0.1:${port}/`, test: test === '1', running: state === 'running' };
    }).sort((a, b) => a.id.localeCompare(b.id));
  }
  async function find(id) {
    const env = (await containers()).find((x) => x.id === id);
    if (!env) throw fail(`environment not found: ${id}`, 404);
    return env;
  }

  return {
    find,
    // La dirección que abre su página con la clave: vale una vez.
    link: async (id) => {
      const env = await find(id);
      return withKey(env, () => linkTo(env.url, { request, readFrom: readFrom(env) })).catch(noAnswer(env));
    },
    // Con la versión y los tableros de los que están en marcha.
    list: async () => Promise.all((await containers()).map(async (env) => {
      if (!env.running) return { ...env, version: '', boards: [] };
      const [app, found] = await Promise.all([ask(env, 'app'), ask(env, 'boards')]).catch(() => [{}, {}]);
      return { ...env, version: app.version ?? '', boards: (found.boards ?? []).map(({ id, title }) => ({ id, title })) };
    })),
    async create({ name = '', test = false }) {
      if (name && !NAME.test(name)) throw fail('the name is written with lower case letters, numbers and hyphens, up to 20', 400);
      const others = await containers();
      if (others.some((x) => x.name === name)) throw fail(`there is already an environment called ${name || 'atalaya'}`);
      let port;
      // Uno parado no ocupa su puerto, pero lo querrá al arrancar.
      for (const candidate of name ? PORTS : [MAIN_PORT, ...PORTS]) {
        if (!others.some((x) => x.port === candidate) && await free(candidate)) { port = candidate; break; }
      }
      if (!port) throw fail('there is no free port');
      await up({ id: idOf(name), name, port, test: test === true });
      return find(idOf(name));
    },
    async start(id) {
      const env = await find(id);
      await run(['start', id]);
      for (const limit = Date.now() + START_MS; Date.now() < limit; await wait(200)) {
        if (await ask(env, 'app').then(() => true, () => false)) return find(id);
      }
      throw fail(`${id} does not answer`);
    },
    stop: async (id) => { await find(id); await run(['stop', id]); },
    update: async (id) => { await up(await find(id)); },
    // Borra los datos: solo en uno de pruebas.
    async empty(id) {
      const env = await find(id);
      if (!env.test) throw fail('only a test environment can be emptied');
      await compose(env, 'down', '-v');
      await up(env);
    },
    // El de pruebas se va con sus datos. En otro, el volumen se queda: al crear uno con el mismo nombre vuelven sus tableros.
    async remove(id) {
      const env = await find(id);
      await compose(env, 'down', ...(env.test ? ['-v'] : []));
    },
    // Vale parado o en marcha: Atalaya escribe cada fichero entero y lo cambia de una vez.
    async backup(id, dir) {
      await find(id);
      fs.mkdirSync(dir, { recursive: true });
      await run(['cp', `${id}:/home/node/.atalaya/.`, dir]);
      return dir;
    },
    boardOf: async (id, board) => (await ask(await find(id), `boards/${encodeURIComponent(board)}/export?format=json`)).content,
    // Entra como tablero nuevo: nunca cambia uno que ya esté.
    sendBoard: async (id, content, lang) => {
      const { board, plan } = await ask(await find(id), 'boards', { content, lang, apply: true });
      return { title: board.title, left: plan.ignore.filter((x) => x.kind === 'extension').map((x) => x.id) };
    },
  };
}

// Para el lanzador: el que ya esté, o uno nuevo con ese nombre.
async function openEnvironment(name, environments = createEnvironments()) {
  const found = await environments.find(idOf(name)).catch((e) => { if (e.status !== 404) throw e; });
  const env = !found ? await environments.create({ name }) : found.running ? found : await environments.start(found.id);
  return { ...env, link: await environments.link(env.id) };
}

module.exports = { createEnvironments, openEnvironment, VERSION };
