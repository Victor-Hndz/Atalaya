'use strict';
// Carril de IA: encargos escritos como los pediría una persona, a una IA de verdad conectada por MCP a una Atalaya con datos de ejemplo.
// Se mira cómo queda el tablero, no lo que la IA dice que ha hecho. Gasta del plan de quien lo ejecuta: solo se lanza con --only ia.
//
// La IA empieza en una carpeta vacía, sin los ajustes, la memoria ni los servidores MCP de este equipo, y sin más herramientas que las de
// Atalaya. Se conecta con el fichero que escribe Atalaya al pulsar «Conectar». Lo que dijo e hizo queda en dist/prerelease/ia/.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { createConnector } = require('../../app/connect.js');
const { startSample } = require('../sample.js');

// El modelo intermedio: si él entiende las herramientas, los mayores también.
const MODEL = 'sonnet';
const TRY_MS = 3 * 60000;
const TRY_USD = 1;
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
/** @typedef {{ change: Record<string, string[]>, boards: Record<string, Data>, plans: number }} Turn  change: cada cosa que ya no está como al empezar, y en qué campos. */

// Encargos: lo que dice la persona en cada turno, y los problemas que se ven en el tablero al acabar cada uno.
/** @type {Record<string, { name: string, says: string[], meanwhile?: { card: string, body: Data }, problems: (turns: Turn[]) => (string | false)[] }>} */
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
    says: [`Apunta estas tareas en «Web de ejemplo», en pendientes y dentro de la épica del rediseño:\n${LIST.map((x) => `- ${x}`).join('\n')}`],
    problems: ([{ change, boards }]) => added(boards, change, LIST),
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

// Claude Code sin ventana. Con cada respuesta se mira el tablero y se le dice lo siguiente.
/** @param {{ config: string, cwd: string, says: string[], onAnswer: () => Promise<void>, log: string }} options @returns {Promise<{ error?: string, late?: boolean, usd: number, model: string, did: string[] }>} */
function claude({ config, cwd, says, onAnswer, log }) {
  // Lanzado desde otra sesión de Claude Code, esta no debe tomarse por parte de ella.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|MCP_)/.test(k) || ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN'].includes(k)));
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', MODEL, '--max-budget-usd', String(TRY_USD),
    '--restricted', '--no-session-persistence', '--disable-slash-commands', '--mcp-config', config, '--strict-mcp-config', '--tools', RESOURCES, '--allowedTools', `mcp__atalaya,${RESOURCES}`, '--permission-prompts', 'none'];
  return new Promise((done) => {
    const child = spawn('claude', args, { cwd, windowsHide: true, timeout: TRY_MS, env: { ...env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } });
    const queue = [...says];
    const result = { usd: 0, model: '', did: /** @type {string[]} */ ([]) };
    let error = 'se ha cerrado sin contestar';
    let late = false;
    const next = () => {
      const text = queue.shift();
      if (text === undefined) return child.stdin.end();
      child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`);
    };
    /** @param {Data} event */
    const read = async (event) => {
      if (event.type === 'system' && event.subtype === 'init') result.model = event.model;
      if (event.type === 'assistant') for (const part of event.message.content) if (part.type === 'tool_use') result.did.push(part.name.replace('mcp__atalaya__', '')); else if (part.type === 'text') result.did.push(`«${part.text.trim().slice(0, 300)}»`);
      if (event.type !== 'result') return;
      result.usd = event.total_cost_usd ?? result.usd;
      late = event.subtype === 'error_max_budget_usd';
      error = event.is_error || event.subtype !== 'success' ? String(event.result ?? event.subtype).slice(0, 300) : '';
      if (error) return child.stdin.end();
      await onAnswer();
      next();
    };
    fs.writeFileSync(log, '');
    let rest = '';
    /** @type {Promise<any>} */
    let last = Promise.resolve();
    child.stdout.setEncoding('utf8').on('data', (text) => {
      fs.appendFileSync(log, text);
      const lines = (rest + text).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) last = last.then(() => read(JSON.parse(line))).catch((e) => { error = e.message; child.stdin.end(); });
    });
    child.stderr.setEncoding('utf8').on('data', (text) => { fs.appendFileSync(log, text); if (!result.model) error = text.trim().slice(0, 300); });
    child.stdin.on('error', () => {});
    child.on('error', (e) => done({ ...result, error: e.message }));
    child.on('close', async (code) => {
      await last;
      if (code === null) done({ ...result, late: true, error: `más de ${TRY_MS / 60000} minutos` });
      else done({ ...result, late, ...(error && { error }) });
    });
    next();
  });
}

/** Un intento de un encargo, con su propia Atalaya. @param {string} id @param {string} root @param {string} log */
async function attempt(id, root, log) {
  const task = TASKS[id];
  const app = await startSample(root, 'es');
  const boards = async () => Object.fromEntries(await Promise.all((await app.call('GET', 'boards')).boards.map(async (/** @type {Data} */ b) => [b.id, (await app.call('GET', `boards/${b.id}`)).board])));
  try {
    const before = await boards();
    // Lo que llega de la IA, delante del servidor de siempre.
    let plans = 0;
    let calls = 0;
    let watching = false;
    /** @type {unknown} */
    let broken;
    let meanwhile = task.meanwhile;
    const [answer] = app.server.listeners('request');
    app.server.removeAllListeners('request').on('request', async (req, res) => {
      if (watching) {
        calls++;
        if (req.method === 'POST' && req.url?.endsWith('/import')) plans++;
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
    createConnector({ home }).set('claude-code', true, app.url.replace(/\/$/, ''));
    const cwd = path.join(root, 'vacia');
    fs.mkdirSync(cwd);
    /** @type {Turn[]} */
    const turns = [];
    watching = true;
    const run = await claude({
      config: path.join(home, '.claude.json'), cwd, says: task.says, log,
      onAnswer: async () => {
        watching = false;
        const now = await boards();
        turns.push({ boards: now, change: changesOf(before, now), plans });
        watching = true;
      },
    });
    if (broken) throw broken;
    const finished = turns.length === task.says.length;
    const problems = finished ? task.problems(turns).filter(Boolean) : [];
    if (finished && meanwhile) problems.push('no ha llegado a escribir en la tarjeta');
    const ok = finished ? !problems.length : run.late ? false : null;
    return { ...run, ok, connected: calls > 0, why: [...(finished ? problems : [`no ha terminado: ${run.error}`]), `hizo: ${run.did.join(' → ') || 'nada'}`].join('\n') };
  } finally { app.close(); }
}

/** @param {{ out: string, only?: string[] }} options */
async function run({ out, only: ids = Object.keys(TASKS) }) {
  let version = '';
  // ponytail: en Windows solo el claude.exe de sus instaladores; el claude.cmd de npm necesitaría cmd.exe en medio.
  try { version = execFileSync('claude', ['--version'], { encoding: 'utf8', windowsHide: true }).trim(); } catch { /* se dice abajo */ }
  if (!version) return [{ name: 'Claude Code', checks: [{ name: 'los encargos', ok: null, detail: 'Claude Code no está instalado en este equipo' }] }];
  const logs = path.join(out, 'ia');
  fs.mkdirSync(logs, { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-ia-'));
  try {
    const results = await Promise.all(ids.map(async (id) => {
      /** @type {Awaited<ReturnType<typeof attempt>>[]} */
      const tries = [];
      while (tries.length < 2 || (tries.length < 3 && verdict(tries.map((t) => t.ok)) === null && tries.some((t) => t.ok !== null))) {
        const n = tries.length + 1;
        tries.push(await attempt(id, path.join(root, `${id}-${n}`), path.join(logs, `${id}-${n}.jsonl`)));
      }
      return { id, tries };
    }));
    const all = results.flatMap((r) => r.tries);
    const checks = results.map(({ id, tries }) => {
      const good = tries.filter((t) => t.ok).length;
      const wrong = tries.flatMap((t, i) => (t.ok ? [] : [`intento ${i + 1} (ia/${id}-${i + 1}.jsonl): ${t.why}`]));
      return { name: `${TASKS[id].name} (${good} de ${tries.length})`, ok: verdict(tries.map((t) => t.ok)), ...(wrong.length && { detail: wrong.join('\n\n') }) };
    });
    const connected = all.some((t) => t.connected);
    const usd = all.reduce((sum, t) => sum + t.usd, 0).toFixed(2).replace('.', ',');
    return [{
      name: `Claude Code ${version.split(' ')[0]}, ${all.find((t) => t.model)?.model ?? MODEL}; ${all.length} encargos, ${usd} $ a precio de API`,
      checks: [{ name: 'se conecta con el fichero que escribe Atalaya', ok: connected || (all.some((t) => t.ok !== null) ? false : null) }, ...checks],
    }];
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); }
}

module.exports = { run, verdict, changesOf, only };
