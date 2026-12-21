#!/usr/bin/env node
'use strict';
// Servidor MCP de Atalaya por stdio (JSON-RPC 2.0, un mensaje por línea), sin SDK ni dependencias.
// No toca los ficheros: todo pasa por la API HTTP, así el servidor de Atalaya sigue siendo el único escritor.
//
//   ATALAYA_URL=http://127.0.0.1:6431 node mcp/atalaya-mcp.js

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const BASE = (process.env.ATALAYA_URL || 'http://127.0.0.1:6431').replace(/\/+$/, '');
const VERSION = '0.6.0';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DOCS = path.join(__dirname, '..', 'docs', 'ia');

const INSTRUCTIONS = [
  'Atalaya is the user\'s local Kanban board. Work only through these tools; never edit its files.',
  '- Start with list_boards, then search_cards or get_board. Ids: boards are UUIDs, cards T-n, epics E-n, columns short ids.',
  '- Every change to a card (update_card, move_card, delete_card) needs the card\'s current version. If it fails with 409, someone changed the card: read the current card in the error, check that your change still makes sense and retry with its version. Never retry blindly.',
  '- Columns are found by role (todo, doing, done…), not by name: names are the user\'s and can change.',
  '- A card without epic is a loose card (search_cards with epic: ""). Loose cards in done are archived by the server after the board\'s archiveAfterH hours; archived cards are left out of search_cards unless asked.',
  '- To create or change many things at once, write Markdown (resource atalaya://markdown-format) and call import_markdown: first without apply to show the plan to the user, then with apply: true.',
  '- Every write is in the history and can be undone with undo (only the last own change, one at a time).',
  '- Do not delete cards, columns or epics unless the user asked for it.',
  '- On a shared board a card may carry conflicts (get_card: card.conflicts; search_cards lists the fields): two people changed the same thing at once. Tell the user what clashed and who wrote each value. Resolve it (resolve_conflict) only when the user asks, with the value they chose.',
  'Full guide: resource atalaya://guide.',
].join('\n');

const RESOURCES = [
  { uri: 'atalaya://guide', name: 'guide', title: 'How to use Atalaya', file: 'using-atalaya.md' },
  { uri: 'atalaya://markdown-format', name: 'markdown-format', title: 'Atalaya Markdown format (atalaya/1)', file: 'markdown-format.md' },
];

const id = (description) => ({ type: 'string', description });
const list = (description) => ({ type: 'array', items: { type: 'string' }, description });
const BOARD = id('Board id (from list_boards).');
const CARD_FIELDS = {
  title: id('Title.'),
  description: id('Long text, Markdown allowed.'),
  column: id('Column id. Look it up by role in get_board.'),
  epic: id('Epic id (E-n), or "" for none.'),
  group: id('Group code inside the epic, or "" for none.'),
  parent: id('Parent card id for a subtask, or "" for none. A new subtask takes the epic and group of its parent.'),
  priority: { type: 'string', enum: ['high', 'medium', 'low'] },
  tags: list('Tags. Replaces the whole list.'),
  dependsOn: list('Ids of the cards this one waits for. Replaces the whole list.'),
  owners: list('User ids; the first is the main owner. Replaces the whole list.'),
  type: id('Type from the board catalog, or "".'),
  size: id('Size id from the board catalog, or "". Sets estimateH if it is not given.'),
  estimateH: { type: 'number', minimum: 0, description: 'Estimate in hours.' },
  validations: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, ok: { type: 'boolean' } }, required: ['name'] }, description: 'Checklist. Replaces the whole list.' },
  archived: { type: 'boolean', description: 'Archived cards are hidden from the board. A loose card (no epic) is archived by the server when it has been in the done-role column for the board\'s archiveAfterH hours.' },
};
const VERSION_FIELD = { type: 'integer', description: 'The card version you read. A different current version gives a 409 error with the current card.' };

const enc = encodeURIComponent;
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const pick = (args, keys) => Object.fromEntries(keys.filter((k) => args[k] !== undefined).map((k) => [k, args[k]]));

async function api(method, url, body) {
  let res;
  try {
    res = await fetch(`${BASE}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    throw new Error(`Atalaya is not reachable at ${BASE} (${e.cause?.code ?? e.message}). Ask the user to start it: node core/server.js`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`${res.status}: ${data.error ?? res.statusText}`), { card: data.card });
  return data;
}

const getBoard = async (board) => (await api('GET', `/api/boards/${enc(board)}`)).board;

async function getCard(board, cardId) {
  const card = (await getBoard(board)).cards.find((c) => c.id === cardId);
  if (!card) throw new Error(`404: card not found: ${cardId}`);
  return card;
}

const TOOLS = [
  {
    name: 'list_boards',
    description: 'List the boards (id, title, mode) and the current user.',
    inputSchema: schema({}),
    run: async () => ({ ...(await api('GET', '/api/boards')), ...(await api('GET', '/api/me')) }),
  },
  {
    name: 'get_board',
    description: 'The whole board: columns (with roles), catalogs, people, epics with groups and all cards.',
    inputSchema: schema({ board: BOARD }, ['board']),
    run: async ({ board }) => ({ board: await getBoard(board) }),
  },
  {
    name: 'get_card',
    description: 'One card with all its fields and its version.',
    inputSchema: schema({ board: BOARD, card: id('Card id (T-n).') }, ['board', 'card']),
    run: async ({ board, card }) => ({ card: await getCard(board, card) }),
  },
  {
    name: 'search_cards',
    description: 'Find cards, sorted by column and position. All filters are optional and combined. Archived cards (by themselves or through their epic) are left out unless includeArchived or archived.',
    inputSchema: schema({
      board: BOARD,
      text: id('Text in the id, title or description (case insensitive).'),
      column: id('Column id.'),
      epic: id('Epic id, or "" for the loose cards (no epic).'),
      owner: id('User id, or "me".'),
      tag: id('Tag.'),
      archived: { type: 'boolean', description: 'true: only archived cards; false: only the others (the default).' },
      includeArchived: { type: 'boolean', description: 'Archived and not archived cards.' },
    }, ['board']),
    run: async ({ board: boardId, text, column, epic, owner, tag, archived, includeArchived }) => {
      const board = await getBoard(boardId);
      const me = owner === 'me' ? (await api('GET', '/api/me')).user.id : owner;
      const archivedEpics = new Set(board.epics.filter((e) => e.archived).map((e) => e.id));
      const columns = board.columns.map((c) => c.id);
      const needle = text?.toLowerCase();
      const cards = board.cards
        .filter((c) => (!needle || `${c.id} ${c.title} ${c.description}`.toLowerCase().includes(needle))
          && (!column || c.column === column) && (epic === undefined || c.epic === epic) && (!me || c.owners.includes(me))
          && (!tag || c.tags.includes(tag)) && (includeArchived || (c.archived || archivedEpics.has(c.epic)) === (archived === true)))
        .sort((a, b) => columns.indexOf(a.column) - columns.indexOf(b.column) || a.order - b.order)
        .map(({ id: cardId, title, column: col, epic: e, group, parent, priority, owners, tags, archived: a, version, conflicts }) => ({
          id: cardId, title, column: col, epic: e, group, parent, priority, owners, tags, archived: a, version,
          ...(Object.keys(conflicts ?? {}).length && { conflicts: Object.keys(conflicts) }),
        }));
      return { cards };
    },
  },
  {
    name: 'create_card',
    description: 'Create a card. Without column it goes to the first column; it goes to the bottom of its column. The current user is creator and owner unless owners is given.',
    inputSchema: schema({ board: BOARD, ...CARD_FIELDS }, ['board', 'title']),
    run: async ({ board, ...fields }) => api('POST', `/api/boards/${enc(board)}/cards`, fields),
  },
  {
    name: 'update_card',
    description: 'Change some fields of a card. Only the fields given change. Use move_card to change column or position.',
    inputSchema: schema({ board: BOARD, card: id('Card id (T-n).'), version: VERSION_FIELD, ...CARD_FIELDS }, ['board', 'card', 'version']),
    run: async ({ board, card, ...fields }) => api('PATCH', `/api/boards/${enc(board)}/cards/${enc(card)}`, fields),
  },
  {
    name: 'move_card',
    description: 'Move a card to another column and/or position. position 0 is the top; without position it goes to the bottom.',
    inputSchema: schema({
      board: BOARD,
      card: id('Card id (T-n).'),
      version: VERSION_FIELD,
      column: id('Target column id. Without it the card stays in its column.'),
      position: { type: 'integer', minimum: 0, description: 'Place among the other cards of the target column.' },
    }, ['board', 'card', 'version']),
    run: async ({ board: boardId, card: cardId, version, column, position }) => {
      const board = await getBoard(boardId);
      const card = board.cards.find((c) => c.id === cardId);
      if (!card) throw new Error(`404: card not found: ${cardId}`);
      const target = column ?? card.column;
      const others = board.cards.filter((c) => c.column === target && c.id !== cardId).sort((a, b) => a.order - b.order);
      const at = Math.min(position ?? others.length, others.length);
      const [prev, next] = [others[at - 1], others[at]];
      // Orden fraccionario: la media de las vecinas; el servidor renumera si se quedan pegadas.
      const order = prev && next ? (prev.order + next.order) / 2 : prev ? prev.order + 1 : next ? next.order - 1 : 1;
      return api('PATCH', `/api/boards/${enc(boardId)}/cards/${enc(cardId)}`, { version, column: target, order });
    },
  },
  {
    name: 'delete_card',
    description: 'Delete a card. Only when the user asked for it. A card with subtasks cannot be deleted.',
    inputSchema: schema({ board: BOARD, card: id('Card id (T-n).'), version: VERSION_FIELD }, ['board', 'card', 'version']),
    run: async ({ board, card, version }) => api('DELETE', `/api/boards/${enc(board)}/cards/${enc(card)}`, { version }),
  },
  {
    name: 'save_column',
    description: 'Create a column (without column) or change one: name, role, color or place (index, 0 is the left).',
    inputSchema: schema({
      board: BOARD,
      column: id('Column id to change. Leave it out to create one.'),
      name: id('Name. Required to create.'),
      role: id('Role, unique in the board: lowercase letters, digits and dashes (todo, doing, done…). "" for none.'),
      color: id('#rrggbb or "".'),
      index: { type: 'integer', minimum: 0 },
    }, ['board']),
    run: async ({ board, column, ...fields }) => (column
      ? api('PATCH', `/api/boards/${enc(board)}/columns/${enc(column)}`, fields)
      : api('POST', `/api/boards/${enc(board)}/columns`, fields)),
  },
  {
    name: 'delete_column',
    description: 'Delete a column. Only when the user asked for it. If it has cards, moveTo says where they go.',
    inputSchema: schema({ board: BOARD, column: id('Column id.'), moveTo: id('Column id for its cards.') }, ['board', 'column']),
    run: async ({ board, column, moveTo }) => api('DELETE', `/api/boards/${enc(board)}/columns/${enc(column)}`, pick({ moveTo }, ['moveTo'])),
  },
  {
    name: 'save_epic',
    description: 'Create an epic (without epic) or change one. completed is computed by the server: an epic whose cards are all in the done-role column is completed and archived.',
    inputSchema: schema({
      board: BOARD,
      epic: id('Epic id to change. Leave it out to create one.'),
      title: id('Title. Required to create.'),
      description: id('Long text.'),
      color: id('#rrggbb or "".'),
      archived: { type: 'boolean' },
      groups: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, title: { type: 'string' } }, required: ['code'] }, description: 'Groups of the epic. Replaces the whole list.' },
      cards: list('Ids of cards to move into this epic (without group), in the same write; for loose cards that grew into an epic.'),
    }, ['board']),
    run: async ({ board, epic, ...fields }) => (epic
      ? api('PATCH', `/api/boards/${enc(board)}/epics/${enc(epic)}`, fields)
      : api('POST', `/api/boards/${enc(board)}/epics`, fields)),
  },
  {
    name: 'delete_epic',
    description: 'Delete an epic without cards. Only when the user asked for it.',
    inputSchema: schema({ board: BOARD, epic: id('Epic id.') }, ['board', 'epic']),
    run: async ({ board, epic }) => api('DELETE', `/api/boards/${enc(board)}/epics/${enc(epic)}`, {}),
  },
  {
    name: 'set_catalogs',
    description: 'Replace the card types, sizes or validations of a board. A type or size in use cannot be removed.',
    inputSchema: schema({
      board: BOARD,
      types: list('Card types.'),
      sizes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, hours: { type: 'number', minimum: 0 } }, required: ['id', 'hours'] } },
      validations: list('Default checklist of a new card.'),
    }, ['board']),
    run: async ({ board, ...fields }) => api('PUT', `/api/boards/${enc(board)}/catalogs`, fields),
  },
  {
    name: 'save_board',
    description: 'Create a board (without board) or rename it and set how long loose cards stay in done before they are archived.',
    inputSchema: schema({
      board: id('Board id to change. Leave it out to create one.'), title: id('Title.'), mode: { type: 'string', enum: ['private', 'shared'] },
      archiveAfterH: { type: 'number', minimum: 0, description: 'Hours a loose card stays in the done-role column before it is archived; 0 archives it on arrival. Default 24.' },
    }, ['title']),
    run: async ({ board, ...fields }) => (board ? api('PATCH', `/api/boards/${enc(board)}`, fields) : api('POST', '/api/boards', fields)),
  },
  {
    name: 'history',
    description: 'Last writes of a board or of one card, newest first: who, when, and the state before and after.',
    inputSchema: schema({ board: BOARD, card: id('Only the writes of this card.'), limit: { type: 'integer', minimum: 1, description: 'Default 20.' } }, ['board']),
    run: async ({ board, card, limit = 20 }) => api('GET', `/api/boards/${enc(board)}/history?limit=${enc(limit)}${card ? `&card=${enc(card)}` : ''}`),
  },
  {
    name: 'undo',
    description: 'Undo the last own change of the board that is not undone yet. Fails with 409 if someone changed the same thing afterwards.',
    inputSchema: schema({ board: BOARD }, ['board']),
    run: async ({ board }) => api('POST', `/api/boards/${enc(board)}/undo`, {}),
  },
  {
    name: 'export_markdown',
    description: 'Export a board, one epic or one card with its subtasks as Markdown (format atalaya/1), or the exact board as JSON.',
    inputSchema: schema({ board: BOARD, epic: id('Only this epic.'), card: id('Only this card and its subtasks.'), format: { type: 'string', enum: ['md', 'json'], description: 'Default md.' } }, ['board']),
    run: async ({ board, epic, card, format = 'md' }) => api('GET', `/api/boards/${enc(board)}/export?format=${enc(format)}${epic ? `&epic=${enc(epic)}` : ''}${card ? `&card=${enc(card)}` : ''}`),
  },
  {
    name: 'import_markdown',
    description: 'Merge a Markdown (atalaya/1) or JSON export into a board, or into a new board without board. Without apply it only returns the plan {create, change, ignore}: show it to the user, then call again with apply: true. Nothing is deleted.',
    inputSchema: schema({
      board: id('Board id. Leave it out to create a new board.'),
      content: id('The Markdown or JSON text.'),
      apply: { type: 'boolean', description: 'Write the plan. Default false.' },
      title: id('Title of the new board (only without board).'),
    }, ['content']),
    run: async ({ board, ...fields }) => (board ? api('POST', `/api/boards/${enc(board)}/import`, fields) : api('POST', '/api/boards', fields)),
  },
];

// Herramientas de las extensiones: las declara cada una (GET /api/extensions) y cada una llama a una ruta suya del tablero.
// Los :parámetros de la ruta salen de los argumentos; el resto va en la query (GET) o en el cuerpo.
async function extensionTools() {
  let extensions;
  try {
    ({ extensions } = await api('GET', '/api/extensions'));
  } catch {
    return [];
  }
  return extensions.flatMap((ext) => ext.tools.map((tool) => {
    const [method, pattern = ''] = tool.route.split(' ');
    const own = tool.inputSchema ?? {};
    return {
      name: tool.name,
      description: `${tool.description} Extension ${ext.name}: only on boards that have it enabled.`,
      inputSchema: { ...own, type: 'object', properties: { board: BOARD, ...own.properties }, required: ['board', ...(own.required ?? [])] },
      run: async ({ board, ...args }) => {
        const route = pattern.split('/').filter(Boolean).map((part) => {
          if (!part.startsWith(':')) return part;
          const value = args[part.slice(1)];
          delete args[part.slice(1)];
          return enc(value);
        }).join('/');
        const url = `/api/boards/${enc(board)}/ext/${enc(ext.name)}/${route}`;
        if (method !== 'GET') return api(method, url, args);
        const query = new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)])).toString();
        return api('GET', query ? `${url}?${query}` : url);
      },
    };
  }));
}

async function callTool({ name, arguments: args = {} } = {}) {
  const tool = TOOLS.find((t) => t.name === name) ?? (await extensionTools()).find((t) => t.name === name);
  if (!tool) throw Object.assign(new Error(`unknown tool: ${name}`), { code: -32602 });
  const text = (value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];
  const missing = tool.inputSchema.required.filter((k) => args[k] === undefined || args[k] === null || args[k] === '');
  if (missing.length) return { content: text(`missing argument: ${missing.join(', ')}`), isError: true };
  try {
    return { content: text(await tool.run(args)) };
  } catch (e) {
    return { content: text(e.card ? `${e.message}\nCurrent card:\n${JSON.stringify(e.card, null, 2)}` : e.message), isError: true };
  }
}

function readResource({ uri } = {}) {
  const resource = RESOURCES.find((r) => r.uri === uri);
  if (!resource) throw Object.assign(new Error(`unknown resource: ${uri}`), { code: -32002 });
  return { contents: [{ uri, mimeType: 'text/markdown', text: fs.readFileSync(path.join(DOCS, resource.file), 'utf8') }] };
}

async function handle(method, params) {
  switch (method) {
    case 'initialize': return {
      protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {}, resources: {} },
      serverInfo: { name: 'atalaya', title: 'Atalaya', version: VERSION },
      instructions: INSTRUCTIONS,
    };
    case 'ping': return {};
    case 'tools/list': return { tools: [...TOOLS, ...(await extensionTools())].map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
    case 'tools/call': return callTool(params);
    case 'resources/list': return { resources: RESOURCES.map(({ uri, name, title }) => ({ uri, name, title, mimeType: 'text/markdown' })) };
    case 'resources/read': return readResource(params);
    default: throw Object.assign(new Error(`method not found: ${method}`), { code: -32601 });
  }
}

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: 'parse error' } });
  }
  // Sin id es una notificación: no lleva respuesta.
  if (msg.id === undefined || msg.id === null) return;
  try {
    send({ id: msg.id, result: await handle(msg.method, msg.params) });
  } catch (e) {
    send({ id: msg.id, error: { code: e.code ?? -32603, message: e.message } });
  }
});
