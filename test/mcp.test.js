'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const { createServer } = require('../core/server.js');

let dataDir;
let server;
let base;
let mcp;
let boardId;
const pending = new Map();
const notices = [];
let nextId = 1;

// az grabado para la búsqueda en Azure: nunca se llama al real.
async function fakeAz(args) {
  if (args[0] === 'account') return 'ana@example.com';
  if (args[0] === 'boards') return [{ id: 41, fields: { 'System.Title': 'Desde Azure', 'System.WorkItemType': 'Task', 'System.State': 'New' } }];
  if (args[2] === 'list') return args.includes('--creator') ? [{ number: 40, title: 'Mía', draft: false, repo: 'Shop', project: 'Sales' }] : [];
  throw new Error('not recorded');
}

function rpc(method, params) {
  const id = nextId++;
  mcp.stdin.write(`${id === 1 ? '\uFEFF' : ''}${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((ok) => pending.set(id, ok));
}

async function call(name, args) {
  const { result } = await rpc('tools/call', { name, arguments: args });
  return { isError: result.isError === true, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
}

// Otro MCP, sin saludar: lo que se le manda tal cual, y todo lo que contesta.
function launch(url) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js')], { env: { ...process.env, ATALAYA_URL: url } });
  const messages = [];
  const waiting = [];
  readline.createInterface({ input: child.stdout }).on('line', (line) => { messages.push(JSON.parse(line)); for (const go of waiting.splice(0)) go(); });
  const write = (msg) => child.stdin.write(`${JSON.stringify(msg)}\n`);
  const until = async (found) => {
    while (!messages.some(found)) await new Promise((ok) => waiting.push(ok));
    return messages.find(found);
  };
  const send = (id, method, params) => { write({ jsonrpc: '2.0', id, method, params }); return until((m) => m.id === id); };
  return { child, messages, write, until, send };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-mcp-'));
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ user: { id: 'ana', name: 'Ana', color: '#cc3333' } }));
  server = createServer(dataDir, { services: { az: fakeAz } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  mcp = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js')], { env: { ...process.env, ATALAYA_URL: base } });
  readline.createInterface({ input: mcp.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.id === undefined) notices.push(msg.method);
    pending.get(msg.id)?.(msg);
  });
  boardId = (await (await fetch(`${base}/api/boards`)).json()).boards[0].id;
});

after(() => {
  mcp.kill();
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('initialize gives the server info, the capabilities and the usage rules', async () => {
  const { result } = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(result.protocolVersion, '2025-06-18');
  assert.deepEqual([result.serverInfo.name, result.serverInfo.version], ['atalaya', require('../package.json').version]);
  assert.ok(!('resultType' in result), 'what the 2026-07-28 adds is only for those who speak it');
  assert.ok(result.capabilities.tools && result.capabilities.resources);
  assert.match(result.instructions, /version/);
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  assert.deepEqual((await rpc('ping')).result, {});
  assert.equal((await rpc('nope')).error.code, -32601);
});

test('tools/list has every tool with a JSON input schema', async () => {
  const { tools } = (await rpc('tools/list')).result;
  const names = tools.map((t) => t.name);
  for (const name of ['list_boards', 'get_board', 'get_card', 'search_cards', 'create_card', 'update_card', 'move_card', 'delete_card',
    'save_column', 'delete_column', 'save_epic', 'delete_epic', 'history', 'undo', 'redo', 'export_markdown', 'import_markdown']) {
    assert.ok(names.includes(name), name);
  }
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object', t.name);
    assert.ok(t.description, t.name);
  }
  assert.deepEqual(tools.find((t) => t.name === 'update_card').inputSchema.required, ['board', 'card', 'version']);
  // La IA lo lee entero en cada conversación. Si pasa de aquí, que sea por algo que lo valga.
  assert.ok(JSON.stringify(tools).length < 17000, `${JSON.stringify(tools).length} characters`);
});

test('a card is created, found, moved to a position and edited with its version', async () => {
  const first = (await call('create_card', { board: boardId, title: 'Primera' })).data.card;
  const card = (await call('create_card', { board: boardId, title: 'Desde el MCP', tags: ['ia'] })).data.card;
  assert.deepEqual(card.owners, ['ana']);
  const found = (await call('search_cards', { board: boardId, text: 'mcp' })).data.cards;
  assert.deepEqual(found.map((c) => c.id), [card.id]);
  const moved = (await call('move_card', { board: boardId, card: card.id, version: card.version, position: 0 })).data.card;
  const todo = (await call('search_cards', { board: boardId, column: 'todo' })).data.cards;
  assert.deepEqual(todo.map((c) => c.id), [card.id, first.id]);
  const edited = (await call('update_card', { board: boardId, card: card.id, version: moved.version, priority: 'high' })).data.card;
  assert.equal(edited.version, moved.version + 1);
  assert.ok((await call('update_card', { board: boardId, card: card.id, priority: 'low' })).isError);
});

test('loose cards are found with epic "", archived ones only on request, and they become an epic with save_epic', async () => {
  const loose = (await call('create_card', { board: boardId, title: 'Suelta del MCP' })).data.card;
  const old = (await call('create_card', { board: boardId, title: 'Suelta archivada del MCP' })).data.card;
  await call('update_card', { board: boardId, card: old.id, version: old.version, archived: true });
  const { epic } = (await call('save_epic', { board: boardId, title: 'Con suelta' })).data;
  await call('create_card', { board: boardId, title: 'De épica del MCP', epic: epic.id });
  const titles = async (args) => (await call('search_cards', { board: boardId, text: 'del mcp', ...args })).data.cards.map((c) => c.title);
  assert.deepEqual(await titles({ epic: '' }), ['Suelta del MCP']);
  assert.deepEqual(await titles({ epic: '', archived: true }), ['Suelta archivada del MCP']);
  assert.deepEqual((await titles({ includeArchived: true })).sort(), ['De épica del MCP', 'Suelta archivada del MCP', 'Suelta del MCP']);
  await call('save_epic', { board: boardId, epic: epic.id, version: epic.version, cards: [loose.id] });
  assert.deepEqual(await titles({ epic: epic.id }), ['Suelta del MCP', 'De épica del MCP']);
});

test('an old version comes back as an error with the current version', async () => {
  const card = (await call('create_card', { board: boardId, title: 'Choque' })).data.card;
  await call('update_card', { board: boardId, card: card.id, version: card.version, title: 'Choque 2' });
  const stale = await call('update_card', { board: boardId, card: card.id, version: card.version, title: 'pisado' });
  assert.ok(stale.isError);
  assert.match(stale.text, /409/);
  assert.match(stale.text, /"version":2/);
  assert.ok((await call('delete_card', { board: boardId, card: card.id, version: card.version })).isError);
  assert.ok(!(await call('delete_card', { board: boardId, card: card.id, version: 2 })).isError);

  const { columns: [column], catalogs } = (await call('get_board', { board: boardId })).data.board;
  assert.match((await call('save_column', { board: boardId, column: column.id, version: 'vieja', color: '#112233' })).text, new RegExp(`409[^]*Current column:[^]*"version":"${column.version}"`));
  assert.match((await call('set_catalogs', { board: boardId, version: 'vieja', types: ['Otro'] })).text, new RegExp(`409[^]*Current catalogs:[^]*"version":"${catalogs.version}"`));
});

test('an id that would go up the address is refused: deleting the card ".." is not deleting the board', async () => {
  // El último tablero no se puede borrar de ninguna forma: aquí hay dos.
  const other = (await call('save_board', { title: 'Otro' })).data.board.id;
  for (const id of ['..', '.', '']) {
    for (const [tool, args] of [['delete_card', { board: other, card: id, version: 1 }], ['delete_epic', { board: other, epic: id, version: 1 }], ['delete_column', { board: other, column: id, version: 1 }], ['get_board', { board: id }]]) {
      assert.ok((await call(tool, args)).isError, `${tool} ${id}`);
    }
  }
  assert.ok(!(await call('get_board', { board: other })).isError);
  await fetch(`${base}/api/boards/${other}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' });
});

test('an epic is changed and deleted with its version, like a card', async () => {
  const { epic } = (await call('save_epic', { board: boardId, title: 'Con versión' })).data;
  assert.match((await call('save_epic', { board: boardId, epic: epic.id, title: 'Sin versión' })).text, /version/);
  const second = (await call('save_epic', { board: boardId, epic: epic.id, version: epic.version, description: 'dos' })).data.epic;
  const stale = await call('save_epic', { board: boardId, epic: epic.id, version: epic.version, description: 'pisada' });
  assert.ok(stale.isError);
  assert.match(stale.text, /^409[^]*Current epic:[^]*"description":"dos"/);
  assert.match((await call('delete_epic', { board: boardId, epic: epic.id, version: epic.version })).text, /^409/);
  assert.equal((await call('delete_epic', { board: boardId, epic: epic.id, version: second.version })).isError, false);
});

test('a card is blocked with a reason, found by it and unblocked', async () => {
  const { card } = (await call('create_card', { board: boardId, title: 'Espera a alguien' })).data;
  const blocked = (await call('update_card', { board: boardId, card: card.id, version: card.version, blocked: 'falta el acceso' })).data.card;
  const found = (await call('search_cards', { board: boardId, blocked: true })).data.cards;
  assert.deepEqual(found.map((c) => [c.id, c.blocked]), [[card.id, 'falta el acceso']]);
  await call('update_card', { board: boardId, card: card.id, version: blocked.version, blocked: '' });
  assert.deepEqual((await call('search_cards', { board: boardId, blocked: true })).data.cards, []);
  assert.ok((await call('search_cards', { board: boardId, blocked: false })).data.cards.every((c) => !('blocked' in c)));
  const now = (await call('get_card', { board: boardId, card: card.id })).data.card;
  const dated = (await call('update_card', { board: boardId, card: card.id, version: now.version, due: '2027-01-14' })).data.card;
  const due = async (day) => (await call('search_cards', { board: boardId, dueBy: day })).data.cards.map((c) => [c.id, c.due]);
  assert.deepEqual([await due('2027-01-13'), await due('2027-01-14')], [[], [[card.id, '2027-01-14']]]);
  assert.match((await call('search_cards', { board: boardId, dueBy: 'enero' })).text, /invalid date \(enero\)/);
  await call('update_card', { board: boardId, card: card.id, version: dated.version, paused: 'después de la beta' });
  assert.deepEqual((await call('search_cards', { board: boardId, paused: true })).data.cards.map((c) => [c.id, c.paused]), [[card.id, 'después de la beta']]);
  assert.ok((await call('search_cards', { board: boardId, paused: false })).data.cards.every((c) => c.id !== card.id && !('paused' in c)));
});

test('a column gets a limit, and moving a card over it says so', async () => {
  const doing = async () => (await call('get_board', { board: boardId })).data.board.columns.find((c) => c.role === 'doing');
  const before = await doing();
  await call('save_column', { board: boardId, column: before.id, version: before.version, limit: 1 });
  assert.equal((await doing()).limit, 1);
  const cards = [];
  for (const title of ['Una', 'Otra']) cards.push((await call('create_card', { board: boardId, title })).data.card);
  const move = async ({ id, version }) => (await call('move_card', { board: boardId, card: id, version, column: before.id })).data.warnings;
  const [first, second] = [await move(cards[0]), await move(cards[1])];
  assert.match(second.join(), new RegExp(`^column ".+" has ${before.cardCount + 2} cards, over its limit of 1$`));
  assert.equal(first.length, before.cardCount ? 1 : 0);
  await call('save_column', { board: boardId, column: before.id, version: (await doing()).version, limit: 0 });
  assert.ok(!('limit' in await doing()));
});

test('an argument the tool does not know is refused instead of being lost', async () => {
  const wrong = await call('create_card', { board: boardId, title: 'Con errata', owner: 'luis' });
  assert.ok(wrong.isError);
  assert.match(wrong.text, /unknown argument: owner/);
  assert.deepEqual((await call('search_cards', { board: boardId, text: 'Con errata' })).data.cards, []);
});

test('get_board is a summary without cards or extension data; full gives the exact board', async () => {
  const { epic } = (await call('save_epic', { board: boardId, title: 'Contada' })).data;
  await call('create_card', { board: boardId, title: 'una', epic: epic.id });
  await call('create_card', { board: boardId, title: 'dos', epic: epic.id, column: 'done' });
  const parked = (await call('save_epic', { board: boardId, title: 'Aparcada', archived: true })).data.epic;
  const { board } = (await call('get_board', { board: boardId })).data;
  for (const field of ['cards', 'ext', 'next']) assert.ok(!(field in board), field);
  assert.ok(board.columns.every((c) => 'role' in c && Number.isInteger(c.cardCount)));
  const summary = board.epics.find((e) => e.id === epic.id);
  assert.deepEqual([summary.cardCount, summary.doneCount, summary.version], [2, 1, 1]);
  assert.ok(!board.epics.some((e) => e.id === parked.id));
  assert.deepEqual(board.archivedEpics.find((e) => e.id === parked.id), { id: parked.id, title: 'Aparcada', version: parked.version });
  const exact = (await (await fetch(`${base}/api/boards/${boardId}`)).json()).board;
  assert.deepEqual((await call('get_board', { board: boardId, full: true })).data.board, exact);
});

test('history says only what changed in each write; full gives the whole states', async () => {
  const { card } = (await call('create_card', { board: boardId, title: 'Con historia', description: 'larga' })).data;
  await call('update_card', { board: boardId, card: card.id, version: card.version, priority: 'high' });
  const [edit, creation] = (await call('history', { board: boardId, card: card.id })).data.entries;
  assert.deepEqual(edit.changes, [{ kind: 'card', id: card.id, title: 'Con historia', changed: { priority: { before: 'medium', after: 'high' } } }]);
  assert.deepEqual(creation.changes, [{ kind: 'card', id: card.id, title: 'Con historia', created: true }]);
  assert.deepEqual([edit.by, typeof edit.at], ['ana', 'string']);
  assert.equal((await call('history', { board: boardId, card: card.id, full: true })).data.entries[0].changes[0].after.description, 'larga');
});

test('what is changed through the MCP says which AI it was, and undo does not touch what the user did on the page', async () => {
  const { card } = (await call('create_card', { board: boardId, title: 'De la IA' })).data;
  const url = `${base}/api/boards/${boardId}/cards/${card.id}`;
  await fetch(url, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'De la persona', version: card.version }) });
  const [mine, hers] = (await call('history', { board: boardId, limit: 2 })).data.entries;
  assert.deepEqual([mine.with, hers.with], [undefined, 'test']);
  const refused = await call('undo', { board: boardId });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /the user on the page.*De la persona/);
  assert.ok(refused.text.includes(`change: "${mine.id}"`));
  assert.equal((await call('undo', { board: boardId, change: mine.id })).data.entry.undoes, mine.id);
  assert.equal((await call('undo', { board: boardId })).data.entry.undoes, hers.id, 'its own, without asking');
  // Cada una se presenta a su manera: el nombre que se enseña es el de «Conectar una IA», y sin nombre también se distingue.
  for (const [clientInfo, name] of [[{ name: 'claude-ai' }, 'Claude Desktop'], [{ name: 'otra', title: 'Otra IA' }, 'Otra IA'], [undefined, 'MCP']]) {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo });
    await call('create_card', { board: boardId, title: name });
    assert.equal((await call('history', { board: boardId, limit: 1 })).data.entries[0].with, name);
  }
});

test('Markdown import previews first and applies only with apply', async () => {
  const content = '## Columns\n### Pendiente\n- id: todo\n- [ ] Importada por el MCP\n';
  const preview = (await call('import_markdown', { board: boardId, content })).data;
  assert.equal(preview.plan.create.length, 1);
  assert.equal((await call('search_cards', { board: boardId, text: 'importada' })).data.cards.length, 0);
  await call('import_markdown', { board: boardId, content, apply: true });
  assert.equal((await call('search_cards', { board: boardId, text: 'importada' })).data.cards.length, 1);
  assert.match((await call('export_markdown', { board: boardId })).data.content, /Importada por el MCP/);
  // De otro tablero, como nuevo; con match, cambia la del mismo número.
  const other = `---\nboard: otro\n---\n${content.replace('- [ ]', '- [ ] T-1')}`;
  const plans = [];
  for (const more of [{}, { match: true }]) plans.push((await call('import_markdown', { board: boardId, content: other, ...more })).data.plan);
  assert.deepEqual(plans.map((plan) => [plan.create.map((x) => x.from), plan.change.map((x) => x.id)]), [[['T-1'], []], [[], ['T-1']]]);
});

test('an extension is enabled from the MCP: only then its fields and tools are listed, and the client is told', async () => {
  const listed = async () => (await rpc('tools/list')).result.tools;
  const before = await listed();
  assert.ok(!before.some((t) => t.name === 'hours_summary'), 'no board uses it');
  assert.equal(before.find((t) => t.name === 'update_card').inputSchema.properties.branch, undefined);
  const { extension } = before.find((t) => t.name === 'enable_extension').inputSchema.properties;
  assert.ok(extension.enum.includes('github') && /github: .*owner\/name/.test(extension.description), 'the installed ones are offered');

  const enable = (args) => call('enable_extension', { board: boardId, ...args });
  assert.match((await enable({ extension: 'azure-prs' })).text, /needs columns with roles|needs the extensions/);
  assert.match((await enable({ extension: 'nope' })).text, /extension not found: nope/);
  assert.match((await enable({ extension: 'share', settings: { folder: 'C:/elsewhere', id: 'x' } })).text, /changed by the user/);
  const told = notices.length;
  assert.deepEqual((await enable({ extension: 'github', settings: { repo: 'ana/web' } })).data.extensions, { github: { repo: 'ana/web' } });
  assert.deepEqual((await enable({ extension: 'git' })).data.extensions, { github: { repo: 'ana/web' }, git: {} }, 'the others stay');
  assert.deepEqual((await enable({ extension: 'github', settings: { other: 1 } })).data.extensions.github, { repo: 'ana/web', other: 1 }, 'the other settings stay');
  assert.equal(notices.slice(told).filter((m) => m === 'notifications/tools/list_changed').length, 2, 'once per change of the list');
  assert.equal((await listed()).find((t) => t.name === 'update_card').inputSchema.properties.branch.type, 'string');
});

test('the tools of the extensions are listed when a board uses them and call their routes', async () => {
  for (const role of ['in-review', 'merged']) await call('save_column', { board: boardId, name: role, role });
  for (const extension of ['hours', 'git', 'github', 'azure-prs']) await call('enable_extension', { board: boardId, extension });
  const { tools } = (await rpc('tools/list')).result;
  const summary = tools.find((t) => t.name === 'hours_summary');
  assert.ok(summary, 'hours_summary');
  assert.deepEqual(summary.inputSchema.required, ['board']);
  assert.ok(tools.find((t) => t.name === 'azure_prs_unlink').inputSchema.required.includes('key'));
  const readOnly = tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort();
  assert.deepEqual(readOnly, ['azure_prs_list', 'azure_search', 'board_recap', 'export_markdown', 'get_board', 'get_card', 'github_status', 'github_versions', 'history', 'hours_summary', 'list_boards', 'search_cards']);
  await fetch(`${base}/api/boards/${boardId}/extensions`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hours: {} }) });
  const workday = (await call('hours_set_workday', { board: boardId, holidays: [{ date: '2026-12-25', reason: 'Navidad' }] })).data.workday;
  assert.deepEqual(workday.holidays, [{ date: '2026-12-25', reason: 'Navidad' }]);
  const recap = (await call('board_recap', { board: boardId, from: '2000-01-01', to: '2099-01-01' })).data;
  assert.ok(recap.created > 0 && recap.cards.every((c) => c.id && c.to) && recap.extensions.hours, 'with the hours of the extension');
  const result = (await call('hours_summary', { board: boardId, from: '2026-12-01', to: '2026-12-02' })).data;
  assert.deepEqual([result.from, result.to], ['2026-12-01', '2026-12-02']);
  const off = await call('azure_prs_unlink', { board: boardId, key: 'PR-1' });
  assert.ok(off.isError);
  assert.match(off.text, /not active/);
});

test('Azure from the MCP: search read only, link to a card and create a card from a work item only once', async () => {
  const json = { 'content-type': 'application/json' };
  const board = (await (await fetch(`${base}/api/boards`, { method: 'POST', headers: json, body: JSON.stringify({ title: 'Azure' }) })).json()).board.id;
  for (const role of ['in-review', 'merged']) await fetch(`${base}/api/boards/${board}/columns`, { method: 'POST', headers: json, body: JSON.stringify({ name: role, role }) });
  const settings = { git: {}, 'azure-prs': { organization: 'https://dev.azure.com/example', projects: ['Sales'] } };
  assert.equal((await fetch(`${base}/api/boards/${board}/extensions`, { method: 'PUT', headers: json, body: JSON.stringify(settings) })).status, 200);
  const { tools } = (await rpc('tools/list')).result;
  for (const name of ['azure_search', 'azure_link', 'azure_work_item_card']) assert.match(tools.find((t) => t.name === name).description, /only when the user asks/i, name);
  const [sales] = (await call('azure_search', { board })).data.projects;
  assert.deepEqual([sales.prs[0].key, sales.workItems[0].key, sales.workItems[0].cards], ['PR-40', 'WI-41', []]);
  const card = (await call('create_card', { board, title: 'Destino' })).data.card;
  assert.deepEqual((await call('azure_link', { board, card: card.id, pr: { number: 40, project: 'Sales', repo: 'Shop' } })).data.card.prs, ['PR-40']);
  const created = (await call('azure_work_item_card', { board, workItem: sales.workItems[0] })).data.card;
  assert.deepEqual([created.title, created.workItems], ['Desde Azure', ['WI-41']]);
  const again = await call('azure_work_item_card', { board, workItem: sales.workItems[0] });
  assert.ok(again.isError);
  assert.match(again.text, new RegExp(`409.*${created.id}`));
  assert.deepEqual((await call('azure_search', { board })).data.projects[0].workItems[0].cards, [created.id]);

  // Los campos de las extensiones se ven y se escriben como los del núcleo; los que solo escribe la extensión no se ofrecen.
  const fields = tools.find((t) => t.name === 'update_card').inputSchema.properties;
  assert.deepEqual([fields.branch.type, fields.files.type, fields.prs.type, fields.adjustH.minimum, fields.steps, fields.conflicts], ['string', 'array', 'array', undefined, undefined, undefined]);
  assert.match(fields.branch.description, /git/);
  assert.equal(tools.find((t) => t.name === 'save_epic').inputSchema.properties.pr.type, 'string');
  const coded = (await call('update_card', { board, card: created.id, version: created.version, branch: 'feature/x', commit: 'abc1234', files: ['a.js'], prs: ['PR-40'] })).data.card;
  assert.deepEqual([coded.branch, coded.commit, coded.files, coded.prs], ['feature/x', 'abc1234', ['a.js'], ['PR-40']]);
  assert.equal((await call('save_epic', { board, title: 'Con PR', pr: 'PR-40' })).data.epic.pr, 'PR-40');
});

test('started before Atalaya, the client is told to read the tools again once it answers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-mcp-late-'));
  const probe = createServer(dir, { timers: false });
  await new Promise((ok) => probe.listen(0, '127.0.0.1', ok));
  const { port } = probe.address();
  await new Promise((ok) => probe.close(ok));
  const { child: other, messages, ...line } = launch(`http://127.0.0.1:${port}`);
  const send = async (...request) => (await line.send(...request)).result;
  let late;
  try {
    assert.equal((await send(1, 'initialize', {})).capabilities.tools.listChanged, true);
    assert.ok(!(await send(2, 'tools/list')).tools.some((t) => t.name === 'hours_summary'));
    late = createServer(dir, { timers: false });
    await new Promise((ok) => late.listen(port, '127.0.0.1', ok));
    for (const id of [3, 4]) await send(id, 'tools/call', { name: 'list_boards', arguments: {} });
    assert.equal(messages.filter((m) => m.method === 'notifications/tools/list_changed').length, 1);
    const { boards } = JSON.parse((await send(6, 'tools/call', { name: 'list_boards', arguments: {} })).content[0].text);
    await send(7, 'tools/call', { name: 'enable_extension', arguments: { board: boards[0].id, extension: 'hours' } });
    assert.ok((await send(5, 'tools/list')).tools.some((t) => t.name === 'hours_summary'));
  } finally {
    other.kill();
    late?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the settings of a board are changed with their version, and each extension without touching the others', async () => {
  const { id } = (await call('save_board', { title: 'Con ajustes' })).data.board;
  const { version } = (await call('get_board', { board: id })).data.board;
  assert.match((await call('save_board', { board: id, title: 'Sin versión' })).text, /missing argument: version/);
  assert.equal((await call('save_board', { board: id, title: 'Primero', version })).data.board.title, 'Primero');
  const refused = await call('save_board', { board: id, title: 'Segundo', version });
  assert.match(refused.text, /changed since version/);
  assert.match(refused.text, /"title":\s*"Primero"/);
  for (const [extension, settings] of [['git', { base: 'main' }], ['hours', undefined], ['git', { otra: 1 }]]) await call('enable_extension', { board: id, extension, settings });
  assert.deepEqual((await call('get_board', { board: id })).data.board.extensions, { git: { base: 'main', otra: 1 }, hours: {} });
});

test('resources: the usage guide and the Markdown format', async () => {
  const { resources } = (await rpc('resources/list')).result;
  assert.deepEqual(resources.map((r) => r.uri).sort(), ['atalaya://guide', 'atalaya://markdown-format']);
  const guide = (await rpc('resources/read', { uri: 'atalaya://guide' })).result.contents[0];
  assert.equal(guide.mimeType, 'text/markdown');
  assert.match(guide.text, /version/);
  assert.match((await rpc('resources/read', { uri: 'atalaya://markdown-format' })).result.contents[0].text, /atalaya\/1/);
  assert.ok((await rpc('resources/read', { uri: 'atalaya://nope' })).error);
});

test('a search with many cards comes cut, and it says how many there are and how to go on', async () => {
  const content = `# Grande\n\n## Columns\n\n### Pendiente\n- id: todo\n\n${Array.from({ length: 130 }, (_, i) => `- [ ] T-${i + 1} Una de muchas`).join('\n')}\n`;
  const { id } = (await (await fetch(`${base}/api/boards`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, apply: true }) })).json()).board;
  const search = async (args) => (await call('search_cards', { board: id, ...args })).data;
  const first = await search({});
  assert.deepEqual([first.cards.length, first.total], [100, 130]);
  assert.match(first.cut, /100 of 130.*offset: 100/);
  const rest = await search({ offset: 100 });
  assert.deepEqual([rest.cards.length, rest.total, rest.cut], [30, 130, undefined]);
  assert.equal(new Set([...first.cards, ...rest.cards].map((c) => c.id)).size, 130);
  const some = await search({ text: 'muchas', limit: 3, offset: 10 });
  assert.deepEqual([some.cards.map((c) => c.id), some.total], [['T-11', 'T-12', 'T-13'], 130]);
  assert.match(some.cut, /offset: 13/);
  assert.deepEqual(await search({ text: 'T-130' }), { total: 1, cards: rest.cards.slice(-1) });
  for (const wrong of [{ limit: -1 }, { limit: 1.5 }, { offset: '10' }]) assert.match((await call('search_cards', { board: id, ...wrong })).text, /limit and offset/);
});

test('an Atalaya that takes the connection and does not answer is an error that says so; a change may have been made', async (t) => {
  let quiet = true;
  const stuck = http.createServer((req, res) => {
    const known = { '/api/app': { locked: false }, '/api/extensions': { extensions: [] } }[req.url?.split('?')[0] ?? ''];
    if (known && !quiet) return res.end(JSON.stringify(known));
    // A medias también es no contestar: no se toma por una respuesta vacía.
    if (req.url?.includes('half')) res.write('{"board":');
  });
  await new Promise((ok) => stuck.listen(0, '127.0.0.1', ok));
  // Los plazos, cien veces más cortos.
  const faster = "const wait = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = (ms) => wait(ms / 100); require(process.argv[1]);";
  const other = spawn(process.execPath, ['-e', faster, path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js')], { env: { ...process.env, ATALAYA_URL: `http://127.0.0.1:${/** @type {any} */ (stuck.address()).port}` } });
  t.after(() => { other.kill(); stuck.closeAllConnections(); stuck.close(); });
  const lines = readline.createInterface({ input: other.stdout });
  const ask = async (name, args) => {
    const line = new Promise((ok) => lines.once('line', ok));
    other.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })}\n`);
    const { result } = JSON.parse(await line);
    return result.isError ? result.content[0].text : 'no error';
  };
  assert.match(await ask('list_boards', {}), /does not answer/);
  quiet = false;
  for (const board of ['x', 'half']) assert.match(await ask('get_board', { board }), /does not answer.*open it again\.$/, board);
  assert.match(await ask('create_card', { board: 'x', title: 'y' }), /does not answer.*may have been made/);
});

test('an unreachable Atalaya is an error result, not a crash', async () => {
  const other = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js')], { env: { ...process.env, ATALAYA_URL: 'http://127.0.0.1:1' } });
  const line = await new Promise((ok) => {
    readline.createInterface({ input: other.stdout }).once('line', ok);
    other.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'azure_prs_list', arguments: { board: 'x' } } })}\n`);
  });
  other.kill();
  const { result } = JSON.parse(line);
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Atalaya is not reachable/, 'also for the tools of the extensions, which are not known without the server');
});

test('the 2026-07-28 protocol: no greeting, each request says its version and who it is, and nothing is remembered', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-mcp-alone-'));
  const own = createServer(dir, { timers: false });
  await new Promise((ok) => own.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${own.address().port}`;
  const read = async (route) => (await fetch(`${url}/api/boards${route}`)).json();
  const board = (await read('')).boards[0].id;
  const { child, messages, write, until, send } = launch(url);
  const META = 'io.modelcontextprotocol/';
  const meta = (more = {}) => ({ _meta: { [`${META}protocolVersion`]: '2026-07-28', [`${META}clientCapabilities`]: {}, ...more } });
  const codex = meta({ [`${META}clientInfo`]: { name: 'codex', version: '1' } });
  const create = (title) => ({ name: 'create_card', arguments: { board, title } });
  try {
    const { result } = await send('a', 'server/discover', codex);
    assert.deepEqual([result.resultType, result.supportedVersions[0], typeof result.ttlMs, result.cacheScope], ['complete', '2026-07-28', 'number', 'private']);
    assert.ok(result.capabilities.tools && result.capabilities.resources && /version/.test(result.instructions));
    assert.equal(result._meta[`${META}serverInfo`].name, 'atalaya');
    const list = (await send('b', 'tools/list', codex)).result;
    assert.deepEqual([list.resultType, typeof list.ttlMs, list.cacheScope], ['complete', 'number', 'private']);
    assert.deepEqual(list.tools, (await send('b2', 'tools/list')).result.tools, 'the same as for the others');
    for (const [id, params, name] of [['c', { ...codex, ...create('Una') }, 'Codex'], ['d', { ...meta(), ...create('Otra') }, 'MCP']]) {
      const made = (await send(id, 'tools/call', params)).result;
      assert.deepEqual([made.resultType, made.isError, 'ttlMs' in made], ['complete', undefined, false]);
      assert.equal((await read(`/${board}/history?limit=1`)).entries[0].with, name);
    }
    const unknown = (await send('e', 'tools/list', meta({ [`${META}protocolVersion`]: '1900-01-01' }))).error;
    assert.deepEqual([unknown.code, unknown.data], [-32022, { supported: result.supportedVersions, requested: '1900-01-01' }]);
    assert.equal((await send('f', 'tools/list', { _meta: { [`${META}protocolVersion`]: '2026-07-28' } })).error.code, -32602, 'without what the client can do');
    assert.equal((await send('g', 'server/discover')).error.code, -32602);
    const gone = (await send('h', 'resources/read', { ...codex, uri: 'atalaya://nope' })).error;
    assert.deepEqual([gone.code, gone.data], [-32602, { uri: 'atalaya://nope' }]);
    // Los avisos, solo a quien los pide y mientras los quiera.
    const enable = (id, on) => fetch(`${url}/api/boards/${board}/extensions`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(on ? { hours: {} } : {}) })
      .then(() => send(id, 'tools/call', { ...codex, name: 'list_boards', arguments: {} }));
    const told = () => messages.filter((m) => m.method === 'notifications/tools/list_changed');
    await enable('i', true);
    assert.deepEqual(told(), []);
    write({ jsonrpc: '2.0', id: 'j', method: 'subscriptions/listen', params: { ...codex, notifications: { toolsListChanged: true, promptsListChanged: true } } });
    const subscription = { [`${META}subscriptionId`]: 'j' };
    assert.deepEqual((await until((m) => m.method === 'notifications/subscriptions/acknowledged')).params, { _meta: subscription, notifications: { toolsListChanged: true } });
    await enable('k', false);
    assert.deepEqual(told().map((m) => m.params), [{ _meta: subscription }]);
    write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'j' } });
    await enable('l', true);
    await enable('m', false);
    assert.equal(told().length, 1);
    assert.ok(!messages.some((m) => m.id === 'j'), 'a cancelled request has no answer');
  } finally {
    child.kill();
    own.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the earlier protocols: the version asked for, or the newest of them; several requests at once are answered together', async () => {
  const { child, messages, write, until, send } = launch(base);
  try {
    for (const [id, asked, given] of [[1, '2025-11-25', '2025-11-25'], [2, '2024-11-05', '2024-11-05'], [3, '2026-07-28', '2025-11-25'], [4, '1900-01-01', '2025-11-25'], [5, '2025-03-26', '2025-03-26']]) {
      assert.equal((await send(id, 'initialize', { protocolVersion: asked, capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result.protocolVersion, given);
    }
    write([{ jsonrpc: '2.0', id: 6, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 7, method: 'nope' }]);
    const batch = await until(Array.isArray);
    assert.deepEqual(batch.map((m) => [m.jsonrpc, m.id, m.result ?? m.error.code]), [['2.0', 6, {}], ['2.0', 7, -32601]]);
    // Lo que no es una petición no lo para, y lo que se cancela no se contesta.
    for (const odd of [null, 5, [], [null], {}]) write(odd);
    write({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'list_boards', arguments: {} } });
    write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 8 } });
    await send(9, 'tools/call', { name: 'list_boards', arguments: {} });
    assert.ok(!messages.some((m) => m.id === 8));
    assert.equal(messages.length, 7);
  } finally {
    child.kill();
  }
});
