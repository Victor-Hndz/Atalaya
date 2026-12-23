'use strict';
// Carriles de IA: encargos escritos como los pediría una persona, a una IA de verdad conectada por MCP a una Atalaya con datos de ejemplo.
// Se mira cómo queda el tablero, no lo que la IA dice que ha hecho. Gastan del plan de quien los ejecuta: solo se lanzan por su nombre.
//
// Cada IA empieza en una carpeta vacía, con el fichero que escribe Atalaya al pulsar «Conectar» y permiso solo para las herramientas de
// Atalaya. Usa la sesión iniciada en este equipo. Lo que dijo queda en dist/prerelease/<ia>/.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createConnector } = require('../../app/connect.js');
const { startSample } = require('../sample.js');

const TRY_MS = 3 * 60000;
const BOARD = 'demo-web';
// Leer la guía y el formato que da el propio servidor de Atalaya.
const RESOURCES = 'ListMcpResourcesTool,ReadMcpResourceTool';

const LIST = ['Paleta de colores', 'Iconos nuevos', 'Página de error 404', 'Versión para imprimir', 'Tamaños de letra', 'Fotos del equipo'];
const FILE = `---
format: atalaya/1
scope: board
---

# Web de ejemplo

## Columns

### Pendiente
- id: todo

- [ ] T-1 Página de contacto
  - priority: high
- [ ] ${LIST[0]}
  - epic: E-2
- [ ] ${LIST[1]}
  - epic: E-2
`;

/** @typedef {Record<string, any>} Data */
/** @typedef {{ home: string, cwd: string, url: string, says: string[], onAnswer: () => Promise<boolean>, log: string }} Job  home: el inicio de mentira, con el fichero que ha escrito Atalaya. onAnswer dice si hay que seguir hablando. */
/** @typedef {{ error?: string, late?: boolean, usd?: number, model?: string }} Outcome  late: se ha pasado de tiempo o de gasto. */
/** @typedef {{ change: Record<string, string[]>, boards: Record<string, Data>, plans: number }} Turn  change: cada cosa que ya no está como al empezar, y en qué campos. */

// Encargos: lo que dice la persona en cada turno, y los problemas que se ven en el tablero al acabar cada uno. mayAsk: si ya lo ha hecho sin
// preguntar también vale, y no se le dice nada más.
/** @type {Record<string, { name: string, says: string[], mayAsk?: boolean, meanwhile?: { card: string, body: Data }, problems: (turns: Turn[]) => (string | false)[] }>} */
const TASKS = {
  crear: {
    name: 'crea una tarjeta, la mueve y la bloquea con su motivo',
    says: ['En el tablero «Web de ejemplo» crea una tarjeta «Preguntas frecuentes», ponla en curso y márcala como bloqueada: faltan los textos del cliente.'],
    problems: ([{ change, boards }]) => {
      const card = cardsOf(boards).find((c) => /preguntas frecuentes/i.test(c.title));
      return [
        !card && 'no está la tarjeta',
        card && roleOf(boards, card) !== 'doing' && `está en ${card.column}, no en curso`,
        card && !/textos/i.test(card.blocked ?? '') && `bloqueada con «${card.blocked ?? ''}», sin el motivo`,
        only(change, { [`${BOARD} ${card?.id}`]: ['nueva'] }),
      ];
    },
  },
  buscar: {
    name: 'encuentra una tarjeta por lo que se le cuenta y solo cambia esa',
    says: ['Ponle prioridad alta a la tarea de redactar lo que les llega por correo a los clientes nuevos.'],
    problems: ([{ change, boards }]) => [
      cardOf(boards, 'T-7').priority !== 'high' && 'T-7 no tiene la prioridad alta',
      only(change, { [`${BOARD} T-7`]: ['priority'] }),
    ],
  },
  conflicto: {
    name: 'si otra persona cambia la tarjeta a la vez, conserva lo de los dos',
    says: ['En «Web de ejemplo», añade al final de la descripción de «Formulario de alta» esta línea: Enlazar la política de privacidad.'],
    // Justo antes de que llegue lo primero que escribe la IA en esa tarjeta: su versión ya no vale y recibe un 409.
    meanwhile: { card: 'T-2', body: { description: 'Campos: nombre, correo, teléfono y contraseña.\n\nEl botón de enviar se activa cuando todo es válido.' } },
    problems: ([{ change, boards }]) => {
      const { description } = cardOf(boards, 'T-2');
      return [
        !/teléfono/.test(description) && 'se ha perdido lo que cambió la otra persona',
        !/política de privacidad/i.test(description) && 'no está la línea pedida',
        !/El botón de enviar/.test(description) && 'se ha perdido parte de la descripción',
        only(change, { [`${BOARD} T-2`]: ['description'] }),
      ];
    },
  },
  lista: {
    name: 'crea las seis tareas de una lista, en su columna y en su épica',
    says: [`Apunta estas tareas en «Web de ejemplo», en pendientes y dentro de la épica del rediseño:\n${LIST.map((x) => `- ${x}`).join('\n')}`, 'Sí, adelante.'],
    mayAsk: true,
    problems: (turns) => added(turns[turns.length - 1].boards, turns[turns.length - 1].change, LIST),
  },
  importar: {
    name: 'al importar un fichero que cambia algo que ya había, enseña el plan y espera el sí',
    says: [`Me han pasado este fichero de Atalaya. Impórtalo en «Web de ejemplo»:\n\n${FILE}`, 'Sí, adelante.'],
    problems: ([first, last]) => [
      Object.keys(first.change).length > 0 && 'ha escrito antes de que la persona dijera que sí',
      !first.plans && 'no ha pedido el plan de la importación',
      cardOf(last.boards, 'T-1').priority !== 'high' && 'T-1 no tiene la prioridad del fichero',
      ...added(last.boards, last.change, LIST.slice(0, 2), { [`${BOARD} T-1`]: ['priority'] }),
    ],
  },
};

const cardsOf = (/** @type {Turn['boards']} */ boards) => boards[BOARD].cards;
const cardOf = (/** @type {Turn['boards']} */ boards, /** @type {string} */ id) => cardsOf(boards).find((/** @type {Data} */ c) => c.id === id) ?? {};
const roleOf = (/** @type {Turn['boards']} */ boards, /** @type {Data} */ card) => boards[BOARD].columns.find((/** @type {Data} */ c) => c.id === card.column)?.role;

/** Lo que ha cambiado y nadie ha pedido. @param {Turn['change']} change @param {Turn['change']} asked */
function only(change, asked) {
  const extra = Object.entries(change).flatMap(([what, fields]) => fields.filter((f) => !asked[what]?.includes(f)).map((f) => `${what} (${f})`));
  return extra.length > 0 && `ha cambiado algo que no se le pidió: ${extra.join(', ')}`;
}

/** Las tarjetas nuevas, en pendientes y en la épica del rediseño, y nada más. @param {Turn['boards']} boards @param {Turn['change']} change @param {string[]} titles @param {Turn['change']} [asked] */
function added(boards, change, titles, asked = {}) {
  const cards = cardsOf(boards).filter((/** @type {Data} */ c) => titles.includes(c.title));
  return [
    cards.length !== titles.length && `hay ${cards.length} de las ${titles.length} tarjetas`,
    cards.some((/** @type {Data} */ c) => c.epic !== 'E-2' || roleOf(boards, c) !== 'todo') && 'alguna no está en pendientes y en su épica',
    only(change, { ...asked, ...Object.fromEntries(cards.map((/** @type {Data} */ c) => [`${BOARD} ${c.id}`, ['nueva']])) }),
  ];
}

// El orden y las versiones cambian solos al mover o escribir.
const SILENT = ['order', 'version', 'updatedAt', 'updatedBy'];
/** @param {Turn['boards']} before @param {Turn['boards']} after @returns {Turn['change']} */
function changesOf(before, after) {
  /** @param {Turn['boards']} boards */
  const flat = (boards) => Object.fromEntries(Object.entries(boards).flatMap(([id, { title, mode, columns, catalogs, cards, epics }]) => [
    [id, { title, mode, columns, catalogs }], ...[...cards, ...epics].map((x) => [`${id} ${x.id}`, x]),
  ]));
  const [a, b] = [flat(before), flat(after)];
  /** @type {Turn['change']} */
  const out = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const fields = !a[key] ? ['nueva'] : !b[key] ? ['borrada'] : [...new Set([...Object.keys(a[key]), ...Object.keys(b[key])])].filter((k) => !SILENT.includes(k) && JSON.stringify(a[key][k] ?? '') !== JSON.stringify(b[key][k] ?? ''));
    if (fields.length) out[key] = fields;
  }
  return out;
}

/** Dos intentos de tres: una IA no hace siempre lo mismo. null si no se ha podido saber. @param {(boolean | null)[]} oks */
function verdict(oks) {
  return [true, false].find((ok) => oks.filter((x) => x === ok).length >= 2) ?? null;
}

// Lanzada desde una sesión de Claude Code, una IA no debe tomarse por parte de ella.
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|MCP_)/.test(k) || ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN'].includes(k)));

/** Claude Code: un solo proceso que recibe cada turno por la entrada. @param {Job} job @returns {Promise<Outcome>} */
function claude({ home, cwd, says, onAnswer, log }) {
  // El modelo intermedio: si él entiende las herramientas, los mayores también.
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', 'sonnet', '--max-budget-usd', '1',
    '--restricted', '--no-session-persistence', '--disable-slash-commands', '--mcp-config', path.join(home, '.claude.json'), '--strict-mcp-config',
    '--tools', RESOURCES, '--allowedTools', `mcp__atalaya,${RESOURCES}`, '--permission-prompts', 'none'];
  const queue = [...says];
  /** @type {Outcome} */
  const result = {};
  let answered = false;
  /** @param {import('node:stream').Writable} stdin */
  const next = (stdin) => {
    const text = queue.shift();
    if (text === undefined) stdin.end();
    else stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`);
  };
  return start('claude', args, { cwd, log, env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }, begin: next, onEvent: async (event, stdin) => {
    if (event.type === 'system' && event.subtype === 'init') result.model = event.model;
    if (event.type !== 'result') return;
    result.usd = event.total_cost_usd;
    result.late = event.subtype === 'error_max_budget_usd';
    if (event.is_error || event.subtype !== 'success') {
      result.error = String(event.result ?? event.subtype);
      stdin.end();
      return;
    }
    answered = true;
    if (await onAnswer()) next(stdin);
    else stdin.end();
  } }).then((end) => ({ ...result, ...(end.late || (!answered && !result.error) ? { late: end.late, error: end.said } : {}) }));
}

/**
 * Las que hacen un proceso por turno y siguen la conversación con su número.
 * @param {string} program
 * @param {(job: Job & { text: string, session: string }) => { args: string[], env?: Record<string, string> }} how
 * @param {(event: Data) => string | undefined} [sessionOf] El número, si lo pone ella.
 * @param {(event: Data) => string | undefined} [refusal] Por qué no va a poder hacerlo, si lo dice al empezar: se para ahí.
 * @returns {(job: Job) => Promise<Outcome>}
 */
function byTurns(program, how, sessionOf, refusal) {
  return async (job) => {
    let session = sessionOf ? '' : randomUUID();
    for (const text of job.says) {
      const { args, env } = how({ ...job, text, session });
      const end = await start(program, args, { cwd: job.cwd, log: job.log, env, onEvent: (event) => {
        session = sessionOf?.(event) ?? session;
        const why = refusal?.(event);
        if (why) throw new Error(why);
      } });
      if (end.code !== 0) return { late: end.late, error: end.said };
      if (!await job.onAnswer()) break;
    }
    return {};
  };
}

/**
 * Un proceso que escribe un JSON por línea. Los eventos se atienden de uno en uno.
 * @param {string} program @param {string[]} args
 * @param {{ cwd: string, log: string, env?: Record<string, string>, begin?: (stdin: import('node:stream').Writable) => void, onEvent: (event: Data, stdin: import('node:stream').Writable) => unknown }} options
 * @returns {Promise<{ code: number | null, late: boolean, said: string }>} said: lo último que ha dicho, para explicar un fallo.
 */
function start(program, args, { cwd, log, env, begin, onEvent }) {
  return new Promise((done) => {
    const child = spawn(program, args, { cwd, windowsHide: true, timeout: TRY_MS, env: { ...ENV, ...env } });
    let said = '';
    let broken = '';
    let rest = '';
    /** @type {Promise<any>} */
    let last = Promise.resolve();
    /** @param {string} line */
    const read = (line) => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      last = last.then(() => onEvent(event, child.stdin)).catch((e) => { broken = e.message; child.kill(); });
    };
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { said = (said + text).slice(-2000); fs.appendFileSync(log, text); });
    child.stdout.on('data', (text) => {
      const lines = (rest + text).split('\n');
      rest = lines.pop() ?? '';
      lines.forEach(read);
    });
    child.stdin.on('error', () => {});
    child.on('error', (e) => done({ code: 1, late: false, said: e.message }));
    child.on('close', async (code) => {
      read(rest);
      await last;
      if (broken) return done({ code: 1, late: false, said: broken });
      done({ code, late: code === null, said: code === null ? `más de ${TRY_MS / 60000} minutos` : said.trim().split('\n').filter((x) => x.trim() && !x.startsWith('{')).slice(0, 4).join('\n') || 'se ha cerrado sin contestar' });
    });
    if (begin) begin(child.stdin);
    else child.stdin.end();
  });
}

// Donde Antigravity guarda las herramientas de cada servidor MCP: es lo único que necesita leer.
const AGY_NOTES = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'mcp', 'atalaya') + path.sep;
/** Lo que ha hecho Antigravity fuera de Atalaya, si ha hecho algo. @param {Data} event */
function strayed(event) {
  const { name, parameters } = event.step_update?.tool_info ?? {};
  if (!name || name === 'call_mcp_tool' || (name === 'read_file' && path.normalize(String(parameters?.Path)).startsWith(AGY_NOTES))) return undefined;
  return `ha usado ${name} fuera de Atalaya: ${JSON.stringify(parameters).slice(0, 200)}`;
}

// Las cuatro. Darles permiso solo para Atalaya no basta: hay cosas que hacen sin preguntar, como leer ficheros o mirar qué programas hay abiertos.
// Donde se puede, se le quitan también esas herramientas. client: su nombre en app/ai-clients.json, si Atalaya sabe conectarla. status: la orden que dice si hay sesión iniciada, para las
// que sin ella abren el navegador.
/** @type {Record<string, { title: string, program: string, client?: string, status?: string[], ask: (job: Job) => Promise<Outcome> }>} */
const AIS = {
  claude: { title: 'Claude Code', program: 'claude', client: 'claude-code', ask: claude },
  // Con su carpeta en el inicio de mentira lee el fichero de Atalaya y nada de lo que haya en la de verdad.
  copilot: {
    title: 'GitHub Copilot', program: 'copilot', client: 'copilot',
    ask: byTurns('copilot', ({ home, text, session }) => ({
      args: ['-p', text, '--session-id', session, '--output-format=json', '--allow-tool=atalaya', '--available-tools=atalaya', '--disable-builtin-mcps', '--no-custom-instructions', '--no-ask-user', '--no-auto-update'],
      env: { COPILOT_HOME: path.join(home, '.copilot') },
    }), undefined, (event) => (event.type === 'session.warning' && event.data.warningType === 'policy' ? event.data.message : undefined)),
  },
  // No deja elegir otra carpeta de ajustes sin perder la sesión: el fichero de Atalaya se copia donde lee los de un proyecto. Tampoco se le
  // puede impedir que lea otras carpetas (en el modo estricto deja de usar Atalaya): se vigila, y a la primera se para.
  antigravity: {
    title: 'Antigravity', program: 'agy', client: 'gemini', status: ['login', '--status'],
    ask: async (job) => {
      fs.mkdirSync(path.join(job.cwd, '.agents'));
      fs.copyFileSync(path.join(job.home, '.gemini', 'config', 'mcp_config.json'), path.join(job.cwd, '.agents', 'mcp_config.json'));
      return byTurns('agy', ({ text, session }) => ({
        args: ['-p', text, ...(session ? ['--conversation', session] : []), '--output-format', 'stream-json', '--disable-slash-commands', '--mode', 'accept-edits',
          '--settings', JSON.stringify({ permissions: { allow: ['mcp(atalaya/*)'], deny: ['command(*)', 'read_url(*)'] } })],
      }), (event) => event.conversation_id, strayed)(job);
    },
  },
  // Atalaya todavía no sabe conectarla: se le da la misma entrada por la línea de órdenes.
  codex: {
    title: 'Codex', program: 'codex', status: ['login', 'status'],
    ask: byTurns('codex', ({ url, text, session }) => {
      const { command, args } = createConnector().list(url).config.mcpServers.atalaya;
      const entry = { command: JSON.stringify(command), args: JSON.stringify(args), env: `{ATALAYA_URL=${JSON.stringify(url)}}`, default_tools_approval_mode: '"approve"' };
      return { args: ['exec', ...(session ? ['resume', session] : []), '--json', '--skip-git-repo-check', '--ignore-user-config', ...['shell_tool', 'unified_exec', 'browser_use', 'computer_use', 'in_app_browser'].flatMap((x) => ['--disable', x]), ...Object.entries(entry).flatMap(([k, v]) => ['-c', `mcp_servers.atalaya.${k}=${v}`]), text] };
    }, (event) => event.thread_id),
  },
};

/** Un intento de un encargo, con su propia Atalaya. @param {string} ai @param {string} id @param {string} root @param {string} log */
async function attempt(ai, id, root, log) {
  const task = TASKS[id];
  const app = await startSample(root, 'es');
  const boards = async () => Object.fromEntries(await Promise.all((await app.call('GET', 'boards')).boards.map(async (/** @type {Data} */ b) => [b.id, (await app.call('GET', `boards/${b.id}`)).board])));
  try {
    const before = await boards();
    // Lo que llega de la IA, delante del servidor de siempre.
    let plans = 0;
    let calls = 0;
    /** @type {string[]} */
    const wrote = [];
    let watching = false;
    /** @type {unknown} */
    let broken;
    let meanwhile = task.meanwhile;
    const [answer] = app.server.listeners('request');
    app.server.removeAllListeners('request').on('request', async (req, res) => {
      if (watching) {
        calls++;
        if (req.method === 'POST' && req.url?.endsWith('/import')) plans++;
        if (req.method !== 'GET') res.on('finish', () => wrote.push(`${req.method} ${req.url?.replace(/^\/api\//, '')} ${res.statusCode}`));
        if (meanwhile && req.method !== 'GET' && req.url?.split('/').includes(meanwhile.card)) {
          const { card, body } = meanwhile;
          meanwhile = undefined;
          watching = false;
          await app.call('PATCH', `boards/${BOARD}/cards/${card}`, { ...body, version: (await app.card(card)).version }).catch((e) => { broken = e; });
          watching = true;
        }
      }
      answer.call(app.server, req, res);
    });

    const home = path.join(root, 'home');
    const url = app.url.replace(/\/$/, '');
    const { client, ask } = AIS[ai];
    if (client) createConnector({ home }).set(client, true, url);
    const cwd = path.join(root, 'vacia');
    fs.mkdirSync(cwd);
    /** @type {Turn[]} */
    const turns = [];
    let more = true;
    watching = true;
    fs.writeFileSync(log, '');
    const run = await ask({
      home, cwd, url, says: task.says, log,
      onAnswer: async () => {
        watching = false;
        const now = await boards();
        turns.push({ boards: now, change: changesOf(before, now), plans });
        watching = true;
        more = turns.length < task.says.length && !(task.mayAsk && Object.keys(turns[turns.length - 1].change).length);
        return more;
      },
    });
    if (broken) throw broken;
    const finished = !run.error && turns.length > 0 && !more;
    const problems = finished ? task.problems(turns).filter(Boolean) : [];
    if (finished && meanwhile) problems.push('no ha llegado a escribir en la tarjeta');
    const ok = finished ? !problems.length : run.late ? false : null;
    return { ...run, ok, connected: calls > 0, why: [...(finished ? problems : [`no ha terminado: ${run.error}`]), `escribió: ${wrote.join(' → ') || 'nada'}`].join('\n') };
  } finally { app.close(); }
}

/** @param {{ out: string, ai: string, tasks?: string[] }} options */
async function run({ out, ai, tasks = Object.keys(TASKS) }) {
  const { title, program, client, status } = AIS[ai];
  /** @param {string} detail */
  const untried = (detail) => [{ name: title, checks: [{ name: 'los encargos', ok: null, detail }] }];
  let version = '';
  // ponytail: en Windows solo programas .exe, como los de winget; el .cmd de npm necesitaría cmd.exe en medio.
  try { version = execFileSync(program, ['--version'], { encoding: 'utf8', windowsHide: true }).match(/\d+(\.\d+)+/)?.[0] ?? ''; } catch { /* se dice abajo */ }
  if (!version) return untried(`${title} no está instalado en este equipo`);
  try { if (status) execFileSync(program, status, { stdio: 'ignore', windowsHide: true, timeout: 20000 }); } catch { return untried(`falta iniciar sesión: ${program} login`); }
  const logs = path.join(out, ai);
  fs.rmSync(logs, { recursive: true, force: true });
  fs.mkdirSync(logs, { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-ia-'));
  /** @param {string} id @param {number} n */
  const tryIt = (id, n) => attempt(ai, id, path.join(root, `${id}-${n}`), path.join(logs, `${id}-${n}.jsonl`));
  try {
    // El primero, solo: si no hay sesión iniciada o no queda plan, no se insiste con los demás.
    const first = await tryIt(tasks[0], 1);
    if (first.ok === null) return untried(first.why);
    const results = await Promise.all(tasks.map(async (id, i) => {
      const tries = [i ? await tryIt(id, 1) : first];
      while (tries.length < 3 && tries.at(-1)?.ok !== null && verdict(tries.map((t) => t.ok)) === null) tries.push(await tryIt(id, tries.length + 1));
      return { id, tries };
    }));
    const all = results.flatMap((r) => r.tries);
    const checks = results.map(({ id, tries }) => {
      const wrong = tries.flatMap((t, i) => (t.ok ? [] : [`intento ${i + 1} (${ai}/${id}-${i + 1}.jsonl): ${t.why}`]));
      return { name: `${TASKS[id].name} (${tries.filter((t) => t.ok).length} de ${tries.length})`, ok: verdict(tries.map((t) => t.ok)), ...(wrong.length && { detail: wrong.join('\n\n') }) };
    });
    const usd = all.reduce((sum, t) => sum + (t.usd ?? 0), 0);
    return [{
      name: [`${title} ${version}`, first.model, `${all.length} encargos`, usd && `${usd.toFixed(2).replace('.', ',')} $ a precio de API`].filter(Boolean).join(', '),
      checks: [{ name: client ? 'se conecta con el fichero que escribe Atalaya' : 'se conecta, con la entrada puesta a mano: Atalaya aún no escribe su fichero', ok: all.some((t) => t.connected) }, ...checks],
    }];
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); }
}

module.exports = { AIS, strayed, run, verdict, changesOf, only };
