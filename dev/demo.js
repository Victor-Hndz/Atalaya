#!/usr/bin/env node
'use strict';
// Entorno de pruebas local: arranca Atalaya con los tableros de ejemplo en $TEMP/atalaya-demo-<puerto>, que se vacía al
// arrancar y se borra al cerrar con Ctrl+C. Si la pestaña del terminal se cierra con la X, Windows no avisa al proceso y la
// carpeta queda hasta la siguiente demo en ese puerto. Nunca toca ~/.atalaya, ni el escritorio, ni los ajustes de las IA de este equipo.
//
//   node dev/demo.js [--port 6439] [--lang es|en] [--keep] [--package <carpeta>] [--dos-usuarios] [--azure-falso]
//   node dev/demo.js --azure https://dev.azure.com/<organización> --proyectos "A,B"
//
// --lang elige el idioma de los datos de ejemplo y de la página; sin él, el del sistema.
//
// --azure-falso cambia az por respuestas grabadas (dev/examples/azure.json): nunca llama a Azure. Crea un tablero
// "Demo Azure" con azure-prs y dos proyectos de ejemplo, y con --package vale para los proyectos del paquete. Cada
// proyecto recibe las mismas PRs y work items, con el número desplazado en 1000 por proyecto.
//
// --azure, en cambio, usa el az de este equipo con tu sesión, solo para leer: crea el tablero "Demo Azure" con esa organización y esos
// proyectos (dev/azure-real.js; la prueba entera, en docs/ia/azure-test.md).
//
// --keep conserva la carpeta al cerrar. --package carga un paquete (atalaya-package.json) y crea con él un tablero
// "Demo <paquete>" con tarjetas inventadas. --dos-usuarios levanta dos servidores, Ana en el puerto y Luis en el siguiente,
// cada uno con su carpeta de datos (ana/ y luis/), sobre una misma carpeta compartida (shared/): el primer tablero de
// ejemplo de Ana se comparte y Luis se une a él desde un tablero vacío.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../core/server.js');
const { realAz, checkAz } = require('./azure-real.js');
const { readExamples, demoUser, fillData, fakeHome } = require('./sample.js');

const args = process.argv.slice(2);
const port = Number(args.includes('--port') ? args[args.indexOf('--port') + 1] : 6439);
const two = args.includes('--dos-usuarios');
const root = path.join(os.tmpdir(), `atalaya-demo-${port}`);
const shared = path.join(root, 'shared');
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root);
const systemLang = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('es') ? 'es' : 'en';
const lang = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : systemLang;
const examples = readExamples(lang);
const pkg = args.includes('--package') ? path.resolve(args[args.indexOf('--package') + 1]) : '';
const users = two
  ? [{ id: 'ana', name: 'Ana', color: '#cc3333' }, { id: 'luis', name: 'Luis', color: '#2f9e44' }]
  : [demoUser(lang)];
const fakeAzure = args.includes('--azure-falso') ? JSON.parse(fs.readFileSync(path.join(__dirname, 'examples', 'azure.json'), 'utf8')) : null;
const fakeProjects = [];
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] ?? '' : '');
const realAzure = args.includes('--azure') ? { organization: option('--azure'), projects: option('--proyectos').split(',').map((p) => p.trim()).filter(Boolean) } : null;

// Respuestas grabadas de az para buscar y para leer una PR enlazada; lo que no se reconoce contesta vacío.
async function fakeAz(azArgs) {
  const value = (name) => azArgs[azArgs.indexOf(name) + 1];
  const line = azArgs.join(' ');
  if (line.startsWith('account show')) return fakeAzure.user;
  if (line.startsWith('repos pr list') || line.startsWith('boards query')) {
    const project = value('--project');
    if (!fakeProjects.includes(project)) fakeProjects.push(project);
    const shift = 1000 * fakeProjects.indexOf(project);
    if (azArgs[0] === 'boards') {
      return fakeAzure.workItems.map((w) => ({ id: w.id + shift, fields: { 'System.Title': w.title, 'System.WorkItemType': w.type, 'System.State': w.state } }));
    }
    const role = azArgs.includes('--creator') ? 'creator' : 'reviewer';
    return fakeAzure.prs.filter((p) => p.roles.includes(role)).map((p) => ({ number: p.number + shift, title: p.title, draft: p.draft, repo: p.repo, project }));
  }
  if (line.startsWith('repos pr show')) {
    const id = Number(value('--id'));
    const project = fakeProjects[Math.floor(id / 1000)] ?? 'Sales';
    const pr = fakeAzure.prs.find((p) => p.number === id % 1000) ?? fakeAzure.prs[0];
    const web = `https://dev.azure.com/example/${project}/_git/${pr.repo}`;
    return {
      pullRequestId: id, title: pr.title, status: 'active', mergeStatus: 'succeeded', isDraft: pr.draft, sourceRefName: 'refs/heads/features/demo', targetRefName: 'refs/heads/main',
      creationDate: '2026-12-01T09:00:00Z', closedDate: null, lastMergeCommit: null, reviewers: [{ vote: 10 }, { vote: 0 }],
      repository: { id: 'demo', name: pr.repo, project: { name: project }, url: 'https://dev.azure.com/example/demo/_apis/git/repositories/demo', webUrl: web },
    };
  }
  if (line.startsWith('repos pr policy')) return [];
  const url = value('--url');
  if (url.includes('/iterations/')) return { changeEntries: [] };
  if (url.includes('/iterations')) return { value: [{}] };
  if (url.includes('/refs?')) return { n: 0 };
  if (url.includes('build/builds')) return { value: [] };
  return { c: [] };
}

async function seedAzure(base) {
  const { board } = await call(base, 'POST', '/api/boards', { title: 'Demo Azure' });
  for (const [name, role, index] of [['En revisión', 'in-review', 2], ['Integrada', 'merged', 3]]) await call(base, 'POST', `/api/boards/${board.id}/columns`, { name, role, index });
  await call(base, 'PUT', `/api/boards/${board.id}/catalogs`, { types: ['feature', 'bug', 'task'] });
  await call(base, 'PUT', `/api/boards/${board.id}/extensions`, { git: {}, 'azure-prs': realAzure ?? { organization: 'https://dev.azure.com/example', projects: ['Sales', 'Support'], typeMap: { 'User Story': 'feature' } } });
  await call(base, 'POST', `/api/boards/${board.id}/cards`, { title: 'Carrito entre sesiones' });
  if (!realAzure) return console.log('Tablero "Demo Azure" con az falso (dev/examples/azure.json)');
  const { projects } = await call(base, 'GET', `/api/boards/${board.id}/ext/azure-prs/search`);
  for (const p of projects) console.log(`${p.project}: ${p.error || `${p.prs.length} pull requests y ${p.workItems.length} work items míos`}`);
  console.log('Tablero "Demo Azure" con tu Azure de verdad: sigue con docs/ia/azure-test.md');
}

async function call(base, method, url, body) {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${url}: ${data.error}`);
  return data;
}

async function seedPackage(base) {
  const { name } = JSON.parse(fs.readFileSync(path.join(pkg, 'atalaya-package.json'), 'utf8'));
  const { board } = await call(base, 'POST', '/api/boards', { title: `Demo ${name}`, package: name });
  const [first, , doing] = board.columns;
  const epic = (await call(base, 'POST', `/api/boards/${board.id}/epics`, { title: 'Pedidos en línea', groups: [{ code: '1', title: 'Carrito' }] })).epic;
  await call(base, 'POST', `/api/boards/${board.id}/cards`, { title: 'Validar el código postal', column: first.id, epic: epic.id, group: '1', size: 'S' });
  await call(base, 'POST', `/api/boards/${board.id}/cards`, { title: 'Guardar el carrito entre sesiones', column: doing.id, epic: epic.id, group: '1', estimateH: 6 });
  await call(base, 'POST', `/api/boards/${board.id}/cards`, { title: 'Revisar los textos de la portada', column: first.id, blocked: 'esperando los textos' });
  console.log(`Tablero "Demo ${name}" con el paquete ${pkg}`);
}

// Ana comparte su primer tablero en la carpeta compartida y Luis se une desde el tablero vacío con el que arranca.
/** @param {string[]} bases */
async function seedSharing([ana, luis]) {
  const [first] = (await call(ana, 'GET', '/api/boards')).boards;
  const { board } = await call(ana, 'GET', `/api/boards/${first.id}`);
  await call(ana, 'PUT', `/api/boards/${first.id}/extensions`, { ...board.extensions, share: {} });
  await call(ana, 'POST', `/api/boards/${first.id}/ext/share/start`, { folder: shared });
  const { code } = await call(ana, 'GET', `/api/boards/${first.id}/ext/share/invite`);
  const [empty] = (await call(luis, 'GET', '/api/boards')).boards;
  await call(luis, 'PUT', `/api/boards/${empty.id}/extensions`, { share: {} });
  await call(luis, 'POST', `/api/boards/${empty.id}/ext/share/join`, { folder: shared, invite: code });
  console.log(`"${first.title}" compartido en ${shared}`);
}

// Los accesos directos y la conexión con las IA se prueban en una carpeta de mentira.
const computer = fakeHome(root);
const servers = users.map((user, i) => {
  const dataDir = two ? path.join(root, user.id) : root;
  fillData(dataDir, { user, packages: pkg ? [pkg] : [], boards: i === 0 ? examples : [], prefs: { lang } });
  return { user, dataDir, base: `http://127.0.0.1:${port + i}`, server: createServer(dataDir, { ...computer, ...(fakeAzure ? { services: { az: fakeAz } } : realAzure ? { services: { az: realAz() } } : {}) }) };
});
if (two) fs.mkdirSync(shared);

Promise.all(servers.map(({ server }, i) => new Promise((ok) => server.listen(port + i, '127.0.0.1', () => ok(null))))).then(async () => {
  for (const s of servers) console.log(`Atalaya (demo${two ? `, ${s.user.name}` : ''}): ${s.base}/ - ${s.dataDir}`);
  try {
    if (pkg) await seedPackage(servers[0].base);
    if (realAzure) for (const what of await checkAz(realAz())) throw new Error(what);
    if (fakeAzure || realAzure) await seedAzure(servers[0].base);
    if (two) await seedSharing(servers.map((s) => s.base));
  } catch (e) {
    console.error(`No se pudo preparar la demo: ${e.message}`);
  }
});

function stop() {
  for (const { server } of servers) server.close();
  if (!args.includes('--keep')) fs.rmSync(root, { recursive: true, force: true });
  process.exit(0);
}
// Ctrl+C; SIGHUP al cerrar el terminal en Linux y macOS.
process.on('SIGINT', stop);
process.on('SIGHUP', stop);
