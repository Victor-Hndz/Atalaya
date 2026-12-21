'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((ok) => pending.set(id, ok));
}

async function call(name, args) {
  const { result } = await rpc('tools/call', { name, arguments: args });
  return { isError: result.isError === true, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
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
  assert.equal(result.serverInfo.name, 'atalaya');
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
    'save_column', 'delete_column', 'save_epic', 'delete_epic', 'history', 'undo', 'export_markdown', 'import_markdown']) {
    assert.ok(names.includes(name), name);
  }
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object', t.name);
    assert.ok(t.description, t.name);
  }
  assert.deepEqual(tools.find((t) => t.name === 'update_card').inputSchema.required, ['board', 'card', 'version']);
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
  await call('save_epic', { board: boardId, epic: epic.id, cards: [loose.id] });
  assert.deepEqual(await titles({ epic: epic.id }), ['Suelta del MCP', 'De épica del MCP']);
});

test('an old version comes back as an error with the current version', async () => {
  const card = (await call('create_card', { board: boardId, title: 'Choque' })).data.card;
  await call('update_card', { board: boardId, card: card.id, version: card.version, title: 'Choque 2' });
  const stale = await call('update_card', { board: boardId, card: card.id, version: card.version, title: 'pisado' });
  assert.ok(stale.isError);
  assert.match(stale.text, /409/);
  assert.match(stale.text, /"version": 2/);
  assert.ok((await call('delete_card', { board: boardId, card: card.id, version: card.version })).isError);
  assert.ok(!(await call('delete_card', { board: boardId, card: card.id, version: 2 })).isError);
});

test('Markdown import previews first and applies only with apply', async () => {
  const content = '## Columns\n### Pendiente\n- id: todo\n- [ ] Importada por el MCP\n';
  const preview = (await call('import_markdown', { board: boardId, content })).data;
  assert.equal(preview.plan.create.length, 1);
  assert.equal((await call('search_cards', { board: boardId, text: 'importada' })).data.cards.length, 0);
  await call('import_markdown', { board: boardId, content, apply: true });
  assert.equal((await call('search_cards', { board: boardId, text: 'importada' })).data.cards.length, 1);
  assert.match((await call('export_markdown', { board: boardId })).data.content, /Importada por el MCP/);
});

test('the tools of the extensions are listed with the board and call their routes', async () => {
  const { tools } = (await rpc('tools/list')).result;
  const summary = tools.find((t) => t.name === 'hours_summary');
  assert.ok(summary, 'hours_summary');
  assert.deepEqual(summary.inputSchema.required, ['board']);
  assert.ok(tools.find((t) => t.name === 'azure_prs_unlink').inputSchema.required.includes('key'));
  await fetch(`${base}/api/boards/${boardId}/extensions`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hours: {} }) });
  const workday = (await call('hours_set_workday', { board: boardId, holidays: [{ date: '2026-12-25', reason: 'Navidad' }] })).data.workday;
  assert.deepEqual(workday.holidays, [{ date: '2026-12-25', reason: 'Navidad' }]);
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

test('an unreachable Atalaya is an error result, not a crash', async () => {
  const other = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'atalaya-mcp.js')], { env: { ...process.env, ATALAYA_URL: 'http://127.0.0.1:1' } });
  const line = await new Promise((ok) => {
    readline.createInterface({ input: other.stdout }).once('line', ok);
    other.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_boards', arguments: {} } })}\n`);
  });
  other.kill();
  const { result } = JSON.parse(line);
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Atalaya/);
});
