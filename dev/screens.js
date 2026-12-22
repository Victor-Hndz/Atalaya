'use strict';
// Todas las pantallas de la página, por apartados: cómo se llega a cada una desde el tablero de ejemplo. Las usan el repaso de
// accesibilidad (a11y.js), que las recorre solo, y el recorrido a mano (review.js), en este mismo orden. Una pantalla nueva se apunta aquí.

// Entre una y otra se recarga la página. Todas las pantallas con extensiones activan las mismas: en a11y.js las pestañas comparten
// el tablero, y una no puede quitarle a otra la suya.
const EXTENSIONS = "await api('PUT', boardUrl('/extensions'), { git: {}, github: {}, hours: {}, docker: {}, share: {} }); await load(); await w(200);";
// Un paquete y una extensión privados, solo en la página.
const PACKAGE = `packages = [{ name: 'obras', title: 'Obras', version: '1.2.0', author: 'Oficina técnica', description: 'El tablero de las obras.', extensions: ['hours'], own: ['obra'], columns: ['Pendiente', 'En obra'], types: ['Obra'], sizes: ['S'], validations: [], boards: 1, private: true, compatible: true, origin: { source: 'C:/Empresa/Extensiones/Atalaya/obras.zip', repo: '', commit: 'a1b2c3d4' } }];`;
// Un Docker de mentira: no depende del de este equipo.
const DOCKER = (environments, problem = '') => `${EXTENSIONS} const real = api; api = async (method, url, body) => (url.endsWith('/docker/environments') ? { version: '2.1.0', inside: false, problem: '${problem}', environments: ${environments} } : real(method, url, body)); hooks.docker.header(extContext('docker'))[0].click(); while (!document.querySelector('#viewBody .stack > *')) await w(50);`;

/** @type {Record<string, Record<string, string>>} */
const GROUPS = {
  'El tablero': {
    tablero: '',
    'una línea por tarjeta': 'prefs.compact = true; render();',
    'menú lateral oculto': "prefs.sideHidden = true; applySide();",
    'menú de tableros': "if (narrowScreen.matches) showSide(true); $('board').click();",
    'menú Vista': "$('viewBtn').click();",
    'agrupado por épica': "prefs.groupBy = { '*': 'epic' }; render();",
    'agrupado por etiqueta': "prefs.groupBy = { '*': 'tag' }; render();",
    'agrupado por persona': "prefs.groupBy = { '*': 'owner' }; render();",
    'una épica': "setView('E-1');",
    'una épica, por grupos': "prefs.groupBy = { 'E-1': 'group' }; setView('E-1');",
    sueltas: 'setView(L.LOOSE);',
    archivo: 'setView(L.ARCHIVE);',
    'archivo, épicas': "prefs.archiveTab = 'epics'; setView(L.ARCHIVE);",
    'archivo, sueltas': "prefs.archiveTab = 'loose'; setView(L.ARCHIVE);",
    'ver archivadas': "$('showArchived').click();",
    'filtros abiertos en pantalla estrecha': "$('filtersBtn').click();",
    'filtros sin resultado': "prefs.filters = { text: 'zzz' }; render();",
    'columnas estrechas': "prefs.filters = { type: 'error', hideEmpty: true }; render();",
    'volver arriba': "$('scroller').scrollTop = 9999; document.querySelector('main').scrollTop = 9999;",
    'tablero vacío': "const made = await api('POST', '/api/boards', { title: 'Vacío', lang }); prefs.board = made.board.id; await load();",
    'colores claros': "for (const x of [...board.columns, ...board.epics]) x.color = '#ffff00'; prefs.groupBy = { '*': 'owner' }; render();",
    'colores oscuros': "for (const x of [...board.columns, ...board.epics]) x.color = '#000080'; prefs.groupBy = { '*': 'owner' }; render();",
    'colores elegidos': "const all = L.SWATCHES; board.columns = all.map((color, i) => ({ id: 'c' + i, name: 'Fase ' + i, role: '', color })); board.epics = all.map((color, i) => ({ ...board.epics[0], id: 'E-' + (i + 1), title: 'Épica ' + i, color, groups: [], archived: false })); const base = board.cards[0]; board.cards = all.map((color, i) => { board.people['p' + i] = { name: 'Persona ' + i, color }; return { ...base, id: 'T-' + (i + 1), epic: 'E-' + (i + 1), group: '', column: 'c' + i, owners: ['p' + i], parent: '', dependsOn: [], archived: false }; }); render();",
  },
  Tarjetas: {
    'alta rápida': "document.querySelector('.quick').click();",
    'tarjeta nueva': 'await openCard(null);',
    tarjeta: "await openCard('T-2');",
    'tarjeta con subtareas': "await openCard('T-8');",
    'menú de una tarjeta': "document.querySelector('.card .more-btn')?.click();",
    'historial de una tarjeta': "await openHistory('T-2');",
  },
  'Épicas y columnas': {
    épicas: "openEpics('E-1');",
    'épica nueva': 'openEpics();',
    'pasar sueltas a una épica': 'openToEpic();',
    columna: 'openColumn(board.columns[1]);',
  },
  Ajustes: {
    ajustes: 'openBoard();',
    catálogos: 'openCatalogs();',
    'catálogos, quitar uno en uso': "openCatalogs(); const used = [...document.querySelectorAll('#catalogTypes li')].find((li) => board.cards.some((c) => c.type === li.querySelector('input').value)); used.querySelector('button:last-child').click(); if (!document.querySelector('.rows .gone')) throw new Error('la demo no tiene tipos en uso');",
    importar: 'openImport();',
    'importar, lo que va a cambiar': "openImport(); $('importForm').content.value = (await api('GET', boardUrl('/export?format=json'))).content; $('importForm').requestSubmit(); while (!$('importPlan').firstChild) await w(50);",
    usuario: 'openMe();',
    'usuario, otro color': "openMe(); document.querySelector('#meSwatches .other-color').click();",
  },
  'Historial, atajos y avisos': {
    historial: 'await openHistory();',
    atajos: 'openKeys();',
    pregunta: "ask({ title: 'Borrar', text: '¿Seguro?', danger: true });",
    'pregunta con texto': "ask({ title: 'Nombre', input: true });",
    aviso: "toast('Un aviso de prueba');",
    'aviso de rehacer': "toast(t('undone', describeStep({ change: { kind: 'card', id: 'T-2', before: null, after: board.cards[0] }, count: 3 })), 'x', 'redo'); $('redoBtn').hidden = false;",
    'sin conexión': 'setOnline(false);',
  },
  'Guía y ayuda': {
    bienvenida: 'await openGuide();',
    tour: 'await startTour();',
    'tour, tarjeta': 'await startTour(); await tourGo(3);',
    'guía: este equipo': "await openGuide(); showGuideTab('computer');",
    'guía: hay versión nueva': `await openGuide(); showGuideTab('computer'); Object.assign(guideSetup.update, { kind: 'portable', canInstall: true, latest: { version: '9.0.0', url: 'https://example.com/', size: 1, notes: { es: '## Qué cambia\\n\\n- Una cosa.', en: '## What changes\\n\\n- One thing.' } } });
      $('updateBtn').hidden = false; $('updateBtn').textContent = t('newVersion', '9.0.0'); renderGuide(); $('guideBody').scrollTop = 9999;`,
    'guía: desde Microsoft Store': `await openGuide(); showGuideTab('computer'); guideSetup.shortcuts = { startup: 'none' }; guideSetup.update.kind = 'store'; renderGuide();`,
    'guía: IA': "await openGuide('ai'); for (const d of document.querySelectorAll('#guideBody details')) d.open = true;",
    'guía: IA conectada a otra Atalaya': `await openGuide('ai'); Object.assign(guideSetup.ai.clients[0], { state: 'other', detected: true, other: { folder: 'C:/Users/ana/Documents/Atalaya', url: 'http://127.0.0.1:6431' } });
      Object.assign(guideSetup.ai.clients[1], { state: 'other', detected: true, other: { folder: 'C:/Users/ana/Documents/Atalaya', url: '' } }); renderGuide();`,
    'novedades': 'await openNews();',
    'diagnóstico': 'await openDiagnosis(); document.querySelector("#viewBody details").open = true;',
    'diagnóstico: algo falla': `catalog.git.origin = { source: 'https://github.com/ana/git', repo: 'ana/git', commit: 'a1b2c3d4' }; const real = api; api = async (method, url, body) => (url.endsWith('/diagnosis') ? { report: 'Atalaya 2.1.0', checks: [{ level: 'ok', id: 'dData', args: [3, 40] }, { level: 'bad', id: 'dExtBroken', args: ['vieja', 'extension vieja needs Atalaya >=1.0.0 <2.0.0'] }, { level: 'warn', id: 'dProgram', args: ['gh', 'github'] }] } : real(method, url, body)); await openDiagnosis();`,
  },
  Extensiones: {
    'extensiones: lista': 'openExtensions();',
    'extensiones: instalar otra': `catalog.git.origin = { source: 'https://github.com/ana/git', repo: 'ana/git', commit: 'a1b2c3d4' }; openExtensions(INSTALL);`,
    'extensiones: una que no funciona y una obsoleta': `brokenExtensions = [{ name: 'vieja', version: '0.3.0', author: 'Ana', atalaya: '>=1.0.0 <2.0.0', boards: 1, programs: [], how: {}, origin: { source: 'https://github.com/ana/vieja', repo: 'ana/vieja', commit: 'a1b2c3d4' }, problem: 'extension vieja needs Atalaya >=1.0.0 <2.0.0' }];
      catalog.hours.deprecated = 'Usa otra'; openExtensions('vieja'); await w(100); $('extList').querySelector('button').focus();`,
    'extensiones: paquete': `${PACKAGE} openExtensions('@obras');`,
    'extensiones: añadir un paquete': `${PACKAGE} const real = api; api = async (method, url, body) => (url.endsWith('/package') ? {
        add: [{ kind: 'column', name: 'En obra' }, { kind: 'extension', name: 'hours' }, { kind: 'setting', name: 'hours', key: 'zona' }],
        keep: [{ kind: 'sizes', name: 'S', mine: 2, theirs: 5 }, { kind: 'role', name: 'En curso', mine: '', theirs: 'site' }], problems: [] } : real(method, url, body));
      board.mode = 'shared'; openExtensions('@obras'); await addPackage(packages[0]);`,
    extensiones: EXTENSIONS,
    'extensiones, tarjeta': `${EXTENSIONS} await openCard('T-2');`,
    'extensiones, jornada': `${EXTENSIONS} document.querySelector('#extHeader button.chip, #extHeader .chip')?.click();`,
    'extensiones, resumen de horas': `${EXTENSIONS} hooks.hours.keys.r(extContext('hours'));`,
    'extensiones, GitHub': `${EXTENSIONS} board.cards[0].pulls = ['#7']; views.github = { repo: 'acme/web', url: 'https://github.com/acme/web', base: 'main', at: '2026-12-21T10:00:00Z', error: '', runs: [{ name: 'CI', state: 'ok', url: '#' }, { name: 'Lint', state: 'bad', url: '#' }], prs: [{ key: '#7', title: 'Alta de clientes', state: 'OPEN', conflicts: true, review: 'APPROVED', url: '#', branch: 'alta', base: 'main', checks: { ok: 1, pending: 0, failed: [{ name: 'test', url: '#' }] } }, { key: '#6', title: 'Pie', state: 'MERGED', url: '#', branch: 'pie', base: 'main', checks: { ok: 1, pending: 0, failed: [] } }] }; render(); document.querySelector('#extHeader button').click();`,
    'extensiones, ficha de GitHub': `${EXTENSIONS} openExtensions('github'); $('extBody').scrollTop = 9999;`,
    // Solo en la página: las demás pantallas, que en a11y.js van a la vez, cambian el mismo tablero.
    'extensiones, ajustes de Azure': `${EXTENSIONS} board.extensions['azure-prs'] = { organization: 'https://dev.azure.com/acme', projects: ['Web'] }; openExtensions('azure-prs');
      $('extBody').querySelector('details').open = true; $('extBody').scrollTop = 9999;`,
  },
  'Compartir un tablero': {
    'extensiones, ficha de Compartir': `${EXTENSIONS} openExtensions('share'); $('extBody').scrollTop = 9999;`,
    'extensiones, compartir': `${EXTENSIONS} [...document.querySelectorAll('#extHeader button')].at(-1).click(); while (!document.querySelector('#viewBody details')) await w(50);`,
    'extensiones, compartir con una privada': `${EXTENSIONS} views.share = { shared: false, private: ['hours'] }; render(); [...document.querySelectorAll('#extHeader button')].at(-1).click(); while (!document.querySelector('#viewBody fieldset + p, #viewBody fieldset + label')) await w(50);`,
    'compartir, unirse': `${EXTENSIONS} views.share = { shared: false }; render(); const real = api; api = async (method, url, body) => (url.endsWith('/places') ? { places: [], create: 'x', boards: [{ id: 'a', title: 'Atalaya - Web', encrypted: true, folder: 'C:/OneDrive/Atalaya - Web', here: '' }, { id: 'b', title: 'De siempre', epic: '', by: 'ana', name: 'Ana', folder: 'C:/OneDrive', here: '' }] } : real(method, url, body)); [...document.querySelectorAll('#extHeader button')].at(-1).click(); while (!document.querySelector('#viewBody textarea')) await w(50); for (const d of document.querySelectorAll('#viewBody details')) d.open = true;`,
    'extensiones, compartido': `${EXTENSIONS} views.share = { shared: true, online: true, folder: 'C:/OneDrive/Atalaya - Web', epic: '', node: 'ana-pc', entries: 3, recent: {}, presence: [], encrypted: true, private: ['hours'] }; render(); [...document.querySelectorAll('#extHeader button')].at(-1).click();`,
    'compartir, sin cifrar y sin clave': `${EXTENSIONS} views.share = { shared: true, online: true, folder: 'C:/OneDrive/Atalaya - Web', epic: '', entries: 3, recent: {}, presence: [], encrypted: false }; render(); [...document.querySelectorAll('#extHeader button')].find((b) => b.textContent.startsWith('⇄')).click(); await w(100); document.querySelector('#viewBody .note').after(Object.assign(document.createElement('p'), { className: 'note tone-bad', textContent: 'Falta la clave de este tablero en este equipo.' }));`,
  },
  Entornos: {
    'entorno: la franja de uno de pruebas': "showEnvironment({ name: 'pruebas', test: true });",
    'entorno: la franja de uno aparte': "showEnvironment({ name: 'trabajo', test: false });",
    'entornos en Docker': `${DOCKER("[{ id: 'atalaya-pruebas', name: 'pruebas', port: 6441, url: 'http://127.0.0.1:6441/', test: true, running: true, version: '2.0.0', boards: [{ id: 'a', title: 'Web' }] }, { id: 'atalaya-trabajo', name: 'trabajo', port: 6442, url: 'http://127.0.0.1:6442/', test: false, running: false, version: '', boards: [] }]")} for (const d of document.querySelectorAll('#viewBody details')) d.open = true;`,
    'entornos, sin Docker': DOCKER('[]', 'docker is not running'),
  },
};
/** @type {Record<string, string>} */
const SCREENS = Object.assign({}, ...Object.values(GROUPS));

module.exports = { GROUPS, SCREENS };
