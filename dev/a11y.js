#!/usr/bin/env node
'use strict';
// Repaso de accesibilidad (WCAG 2.2 AA) de la página: abre la demo en un Edge o Chrome sin ventana, recorre sus pantallas y diálogos
// en claro y oscuro y a varios tamaños, y mide lo que se puede medir. Termina con error si algo falla.
//
//   node dev/a11y.js [--port 6471] [--lang es|en] [--only <parte del nombre de una pantalla>] [--web: la web pública de web/]
//
// Mide: contraste del texto (1.4.3) y de los campos (1.4.11), tamaño de lo que se pulsa (2.5.8), nombres (4.1.2, 2.5.3), títulos y
// estructura (1.3.1), que nada se salga a 320 px (1.4.10) o con más espacio en el texto (1.4.12), y con el tabulador, que el foco
// se vea y no quede tapado (2.4.7, 2.4.11). En la web, además, que ningún texto vaya encima de un dibujo (1.4.3), a 12 anchos. Lo demás de WCAG pide a una persona: docs/ia/accessibility.md dice cómo se ha mirado.

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { findBrowser } = require('../app/browser.js');

const args = process.argv.slice(2);
const option = (name, value) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : value);
const port = Number(option('port', 6471));
const lang = option('lang', 'es');
const only = option('only', '');
const web = args.includes('--web');
const LIMIT_MS = 180000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Lo que se mide dentro de la página. Devuelve frases con lo que falla.
function audit({ reflow, web }) {
  const problems = new Set();
  const top = [...document.querySelectorAll('dialog[open]')].at(-1);
  const menu = document.querySelector('.menu:popover-open');
  const root = menu ?? top ?? document.body;
  const name = (n) => `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${typeof n.className === 'string' && n.className ? `.${n.className.trim().split(/\s+/).join('.')}` : ''} "${(n.getAttribute('aria-label') || n.textContent || n.value || '').trim().slice(0, 28)}"`;
  const shown = (n) => n.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true }) && n.getBoundingClientRect().width > 0;
  const nodes = [...root.querySelectorAll('*')].filter((n) => !n.closest('svg') && shown(n));

  const cv = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const over = (color, under) => { cv.globalAlpha = 1; cv.fillStyle = `rgb(${under})`; cv.fillRect(0, 0, 1, 1); cv.fillStyle = color; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const lum = (c) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const chain = (n) => { const list = []; for (let x = n; x; x = x.parentElement) { list.unshift(x); if (x.matches('dialog, .menu, .toast')) break; } return list; };
  const pageBg = over(getComputedStyle(document.body).backgroundColor, [255, 255, 255]);
  // El fondo que se ve detrás de un elemento y cuánto lo apagan sus opacidades.
  const behind = (n) => chain(n).reduce((bg, x) => {
    const s = getComputedStyle(x);
    const flat = s.backgroundImage.match(/^linear-gradient\((.+?\)), \1\)/)?.[1];
    return over(flat ?? s.backgroundColor, bg);
  }, pageBg);
  const fade = (n) => chain(n).reduce((o, x) => o * Number(getComputedStyle(x).opacity), 1);
  const mix = (fg, bg, o) => fg.map((v, i) => v * o + bg[i] * (1 - o));
  const contrast = (n, color) => { const bg = behind(n); return ratio(mix(over(color, bg), bg, fade(n)), bg); };

  for (const n of nodes) {
    const s = getComputedStyle(n);
    if (n.disabled || n.closest(':disabled, [aria-disabled=true]')) continue;
    const text = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    const field = n.matches('input:not([type=checkbox], [type=radio], [type=color], [type=file], [type=hidden]), select, textarea');
    if (text || (field && n.value)) {
      const size = parseFloat(s.fontSize);
      const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
      const got = contrast(n, s.color);
      if (got < need && !n.matches('option') && fade(n) > 0.05) problems.add(`1.4.3 contraste ${got.toFixed(1)}: ${name(n)}`);
    }
    if (field && n.placeholder && !n.value) {
      const got = contrast(n, getComputedStyle(n, '::placeholder').color);
      if (got < 4.5) problems.add(`1.4.3 contraste ${got.toFixed(1)} del texto de ayuda: ${name(n)}`);
    }
    if (field && !n.matches('.big-title, .brand-text select')) {
      const got = ratio(over(s.borderTopColor, behind(n.parentElement)), behind(n.parentElement));
      if (got < 3) problems.add(`1.4.11 borde ${got.toFixed(1)}: ${name(n)}`);
    }
  }

  const targets = [...root.querySelectorAll('button, a[href], select, input:not([type=hidden]), textarea, summary, [tabindex="0"]')].filter((n) => shown(n) && !n.disabled && fade(n) > 0.01);
  const box = (n) => { const l = n.closest('label') ?? (n.id && document.querySelector(`label[for="${CSS.escape(n.id)}"]`)); const a = (n.closest('.title')?.closest('.card') ?? n).getBoundingClientRect(); if (!l || !n.matches('input[type=checkbox], input[type=file]')) return a; const b = l.getBoundingClientRect(); return b.width * b.height > a.width * a.height ? b : a; };
  const boxes = targets.map(box);
  targets.forEach((n, i) => {
    const b = boxes[i];
    if (Math.min(b.width, b.height) >= 23.9) return;
    // Excepción de 2.5.8: un círculo de 24 px en su centro que no toca a ningún otro.
    const [x, y] = [b.left + b.width / 2, b.top + b.height / 2];
    const near = boxes.some((o, j) => j !== i && !n.contains(targets[j]) && !targets[j].contains(n) && Math.hypot(Math.max(o.left - x, 0, x - o.right), Math.max(o.top - y, 0, y - o.bottom)) < 12);
    if (near) problems.add(`2.5.8 mide ${b.width.toFixed(0)}×${b.height.toFixed(0)}: ${name(n)}`);
  });
  for (const n of targets) {
    if (n.matches('[tabindex="0"]:not(button, a, input, select, textarea, summary, [role])')) problems.add(`4.1.2 se enfoca y no dice qué es: ${name(n)}`);
    if (n.parentElement.closest('button, a[href], [role=button]')) problems.add(`4.1.2 un control dentro de otro: ${name(n)}`);
    const label = n.getAttribute('aria-label');
    const seen = n.matches('button, a') ? n.innerText.trim().replace(/\s+/g, ' ') : '';
    if (label && /\p{L}/u.test(seen) && !label.toLowerCase().includes(seen.toLowerCase())) problems.add(`2.5.3 el nombre no lleva lo que se lee: ${name(n)} / "${seen}"`);
  }

  const ids = [...document.querySelectorAll('[id]')].map((n) => n.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) problems.add(`4.1.2 id repetido: ${id}`);
  for (const n of document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls]')) {
    for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls']) for (const id of (n.getAttribute(a) ?? '').split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) problems.add(`4.1.2 ${a} apunta a nada: ${id}`);
  }
  if (!web && document.documentElement.scrollHeight > innerHeight) problems.add('la página entera se mueve: algo se sale del alto de la ventana');
  if (!document.documentElement.lang) problems.add('3.1.1 falta el idioma');
  const levels = [...(top ?? document).querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((h) => shown(h) && (top || !h.closest('dialog'))).map((h) => [Number(h.tagName[1]), h]);
  if (!menu) levels.forEach(([level, h], i) => { if (level > (levels[i - 1]?.[0] ?? (top ? 1 : level)) + 1) problems.add(`1.3.1 título que salta de nivel: ${name(h)}`); });
  if (!top && levels.filter(([l]) => l === 1).length !== 1) problems.add('1.3.1 tiene que haber un solo h1');

  // Una zona con barra propia en la que apenas cabe nada.
  for (const n of nodes) if (n.scrollHeight > n.clientHeight + 1 && n.clientHeight < 90 && ['auto', 'scroll'].includes(getComputedStyle(n).overflowY) && !n.matches('textarea')) problems.add(`1.4.10 solo deja ver ${n.clientHeight} px: ${name(n)}`);
  if (reflow) {
    if (document.documentElement.scrollWidth > innerWidth) problems.add(`1.4.10 la página se sale ${document.documentElement.scrollWidth - innerWidth} px`);
    // El tablero, las tablas y el código se mueven en horizontal a propósito.
    for (const n of nodes) if (n.scrollWidth > n.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(n).overflowX) && !n.matches('.scroller, .code, pre') && !n.querySelector('table')) problems.add(`1.4.10 hay que mover en horizontal: ${name(n)}`);
    for (const n of targets) { const b = n.getBoundingClientRect(); if ((b.right > innerWidth + 1 || b.left < -1) && !n.closest('.scroller')) problems.add(`1.4.10 fuera de la pantalla (${Math.round(b.left)} a ${Math.round(b.right)}): ${name(n)}`); }
  }
  return [...problems];
}

// El texto que cae encima de un dibujo o una imagen, donde el contraste no se puede dar por bueno. El cielo, que es el fondo de la
// página, no cuenta.
function overDrawing() {
  const found = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.data.trim() || t.parentElement.closest('.skip, .sr')) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    for (const b of range.getClientRects()) for (let x = b.left; x <= b.right; x += 6) for (const y of [b.top + 2, b.top + b.height / 2, b.bottom - 2]) {
      // El botón de subir flota sobre el texto, pero es opaco: no se lee nada a través de su flecha.
      if (document.elementsFromPoint(x, y).some((n) => n.matches('img, svg *') && !n.closest('.to-top'))) found.add(`1.4.3 texto encima de un dibujo: "${t.data.trim().slice(0, 28)}"`);
    }
  }
  return [...found];
}

const SPACED = '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }';
// Más espacio en el texto (1.4.12): nada que se leyera entero puede quedar cortado.
function spacing(css) {
  const cut = () => new Set([...document.querySelectorAll('body *')].filter((n) => n.checkVisibility() && ['hidden', 'clip'].includes(getComputedStyle(n).overflowX) && getComputedStyle(n).textOverflow !== 'ellipsis' && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1) && n.innerText?.trim()));
  const before = cut();
  const style = Object.assign(document.createElement('style'), { textContent: css });
  document.head.append(style);
  const after = [...cut()].filter((n) => !before.has(n)).map((n) => `1.4.12 se corta: ${n.tagName.toLowerCase()}.${n.className} "${n.innerText.trim().slice(0, 28)}"`);
  style.remove();
  return after;
}

// Lo que tiene el foco: si se ve que lo tiene y si algo lo tapa.
function focused() {
  const n = document.activeElement;
  if (!n || n === document.body) return null;
  const looks = (x) => { const s = getComputedStyle(x); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; };
  const b = n.getBoundingClientRect();
  const [x, y] = [Math.min(Math.max(b.left + b.width / 2, 1), innerWidth - 2), Math.min(Math.max(b.top + b.height / 2, 1), innerHeight - 2)];
  const hit = document.elementFromPoint(x, y);
  const id = `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}.${n.className} "${(n.getAttribute('aria-label') || n.textContent || '').trim().slice(0, 28)}"`;
  const ring = looks(n) || [...(n.labels ?? [])].some(looks) || [...document.querySelectorAll(':has(:focus-visible)')].some((p) => p.contains(n) && looks(p));
  const by = hit ? `${hit.tagName.toLowerCase()}${hit.id ? `#${hit.id}` : ''}.${hit.className}` : 'nada';
  return { id, ring, by, hidden: !hit || !(n.contains(hit) || hit.contains(n) || n.closest('label')?.contains(hit) || hit.closest('.card')?.contains(n)) };
}

// Cada pantalla: cómo se llega a ella desde el tablero de ejemplo. Entre una y otra se recarga la página.
// Todas las pantallas piden las mismas: las pestañas comparten el tablero, y una que pidiera otras se las quitaría a las demás.
// Un paquete y una extensión privados, solo en la página.
const PACKAGE = `packages = [{ name: 'obras', title: 'Obras', version: '1.2.0', author: 'Oficina técnica', description: 'El tablero de las obras.', extensions: ['hours'], own: ['obra'], columns: ['Pendiente', 'En obra'], types: ['Obra'], sizes: ['S'], validations: [], boards: 1, private: true, compatible: true, origin: { source: 'C:/Empresa/Extensiones/Atalaya/obras.zip', repo: '', commit: 'a1b2c3d4' } }];`;
// Un Docker de mentira: la comprobación no depende del de este equipo.
// Todas las pantallas con extensiones activan las mismas: las pestañas comparten el tablero, y una no puede quitarle a otra la suya.
const EXTENSIONS = "await api('PUT', boardUrl('/extensions'), { git: {}, github: {}, hours: {}, docker: {}, share: {} }); await load(); await w(200);";
const DOCKER = (environments, problem = '') => `${EXTENSIONS} const real = api; api = async (method, url, body) => (url.endsWith('/docker/environments') ? { version: '2.1.0', inside: false, problem: '${problem}', environments: ${environments} } : real(method, url, body)); hooks.docker.header(extContext('docker'))[0].click(); while (!document.querySelector('#viewBody .stack > *')) await w(50);`;
const SCREENS = {
  tablero: '',
  'una línea por tarjeta': 'prefs.compact = true; render();',
  'colores claros': "for (const x of [...board.columns, ...board.epics]) x.color = '#ffff00'; prefs.groupBy = { '*': 'owner' }; render();",
  'colores oscuros': "for (const x of [...board.columns, ...board.epics]) x.color = '#000080'; prefs.groupBy = { '*': 'owner' }; render();",
  'una épica': "setView('E-1');",
  sueltas: 'setView(L.LOOSE);',
  archivo: 'setView(L.ARCHIVE);',
  'ver archivadas': "$('showArchived').click();",
  'filtros sin resultado': "prefs.filters = { text: 'zzz' }; render();",
  'columnas estrechas': "prefs.filters = { type: 'error', hideEmpty: true }; render();",
  'menú Vista': "$('viewBtn').click();",
  'menú de tableros': "if (narrowScreen.matches) showSide(true); $('board').click();",
  'menú de una tarjeta': "document.querySelector('.card .more-btn')?.click();",
  'alta rápida': "document.querySelector('.quick').click();",
  tarjeta: "await openCard('T-2');",
  'tarjeta nueva': 'await openCard(null);',
  columna: 'openColumn(board.columns[1]);',
  ajustes: 'openBoard();',
  'colores elegidos': "const all = L.SWATCHES; board.columns = all.map((color, i) => ({ id: 'c' + i, name: 'Fase ' + i, role: '', color })); board.epics = all.map((color, i) => ({ ...board.epics[0], id: 'E-' + (i + 1), title: 'Épica ' + i, color, groups: [], archived: false })); const base = board.cards[0]; board.cards = all.map((color, i) => { board.people['p' + i] = { name: 'Persona ' + i, color }; return { ...base, id: 'T-' + (i + 1), epic: 'E-' + (i + 1), group: '', column: 'c' + i, owners: ['p' + i], parent: '', dependsOn: [], archived: false }; }); render();",
  importar: 'openImport();',
  épicas: "openEpics('E-1');",
  catálogos: 'openCatalogs();',
  'catálogos, quitar uno en uso': "openCatalogs(); const used = [...document.querySelectorAll('#catalogTypes li')].find((li) => board.cards.some((c) => c.type === li.querySelector('input').value)); used.querySelector('button:last-child').click(); if (!document.querySelector('.rows .gone')) throw new Error('la demo no tiene tipos en uso');",
  historial: 'await openHistory();',
  atajos: 'openKeys();',
  usuario: 'openMe();',
  'usuario, otro color': "openMe(); document.querySelector('#meSwatches .other-color').click();",
  'volver arriba': "$('scroller').scrollTop = 9999; document.querySelector('main').scrollTop = 9999;",
  pregunta: "ask({ title: 'Borrar', text: '¿Seguro?', danger: true });",
  'pregunta con texto': "ask({ title: 'Nombre', input: true });",
  aviso: "toast('Un aviso de prueba');",
  'aviso de rehacer': "toast(t('undone', describeStep({ change: { kind: 'card', id: 'T-2', before: null, after: board.cards[0] }, count: 3 })), 'x', 'redo'); $('redoBtn').hidden = false;",
  'sin conexión': 'setOnline(false);',
  bienvenida: 'await openGuide();',
  'extensiones: lista': 'openExtensions();',
  'extensiones: instalar otra': `catalog.git.origin = { source: 'https://github.com/ana/git', repo: 'ana/git', commit: 'a1b2c3d4' }; openExtensions(INSTALL);`,
  'extensiones: una que no funciona y una obsoleta': `brokenExtensions = [{ name: 'vieja', version: '0.3.0', author: 'Ana', atalaya: '>=1.0.0 <2.0.0', boards: 1, programs: [], how: {}, origin: { source: 'https://github.com/ana/vieja', repo: 'ana/vieja', commit: 'a1b2c3d4' }, problem: 'extension vieja needs Atalaya >=1.0.0 <2.0.0' }];
    catalog.hours.deprecated = 'Usa otra'; openExtensions('vieja'); await w(100); $('extList').querySelector('button').focus();`,
  'guía: este equipo': "await openGuide(); showGuideTab('computer');",
  'diagnóstico': 'await openDiagnosis(); document.querySelector("#viewBody details").open = true;',
  'diagnóstico: algo falla': `catalog.git.origin = { source: 'https://github.com/ana/git', repo: 'ana/git', commit: 'a1b2c3d4' }; const real = api; api = async (method, url, body) => (url.endsWith('/diagnosis') ? { report: 'Atalaya 2.1.0', checks: [{ level: 'ok', id: 'dData', args: [3, 40] }, { level: 'bad', id: 'dExtBroken', args: ['vieja', 'extension vieja needs Atalaya >=1.0.0 <2.0.0'] }, { level: 'warn', id: 'dProgram', args: ['gh', 'github'] }] } : real(method, url, body)); await openDiagnosis();`,
  'novedades': 'await openNews();',
  'guía: desde Microsoft Store': `await openGuide(); showGuideTab('computer'); guideSetup.shortcuts = { startup: 'none' }; guideSetup.update.kind = 'store'; renderGuide();`,
  'guía: hay versión nueva': `await openGuide(); showGuideTab('computer'); Object.assign(guideSetup.update, { kind: 'portable', canInstall: true, latest: { version: '9.0.0', url: 'https://example.com/', size: 1, notes: { es: '## Qué cambia\\n\\n- Una cosa.', en: '## What changes\\n\\n- One thing.' } } });
    $('updateBtn').hidden = false; $('updateBtn').textContent = t('newVersion', '9.0.0'); renderGuide(); $('guideBody').scrollTop = 9999;`,
  'guía: IA': "await openGuide('ai'); for (const d of document.querySelectorAll('#guideBody details')) d.open = true;",
  'guía: IA conectada a otra Atalaya': `await openGuide('ai'); Object.assign(guideSetup.ai.clients[0], { state: 'other', detected: true, other: { folder: 'C:/Users/ana/Documents/Atalaya', url: 'http://127.0.0.1:6431' } });
    Object.assign(guideSetup.ai.clients[1], { state: 'other', detected: true, other: { folder: 'C:/Users/ana/Documents/Atalaya', url: '' } }); renderGuide();`,
  tour: 'await startTour();',
  'tour, tarjeta': 'await startTour(); await tourGo(3);',
  'tablero vacío': "const made = await api('POST', '/api/boards', { title: 'Vacío', lang }); prefs.board = made.board.id; await load();",
  extensiones: EXTENSIONS,
  'extensiones, tarjeta': `${EXTENSIONS} await openCard('T-2');`,
  'extensiones, resumen de horas': `${EXTENSIONS} hooks.hours.keys.r(extContext('hours'));`,
  'extensiones, jornada': `${EXTENSIONS} document.querySelector('#extHeader button.chip, #extHeader .chip')?.click();`,
  'extensiones, compartir': `${EXTENSIONS} [...document.querySelectorAll('#extHeader button')].at(-1).click(); while (!document.querySelector('#viewBody details')) await w(50);`,
  'extensiones, compartido': `${EXTENSIONS} views.share = { shared: true, online: true, folder: 'C:/OneDrive/Atalaya - Web', epic: '', node: 'ana-pc', entries: 3, recent: {}, presence: [], encrypted: true, private: ['hours'] }; render(); [...document.querySelectorAll('#extHeader button')].at(-1).click();`,
  'extensiones, GitHub': `${EXTENSIONS} board.cards[0].pulls = ['#7']; views.github = { repo: 'acme/web', url: 'https://github.com/acme/web', base: 'main', at: '2026-12-21T10:00:00Z', error: '', runs: [{ name: 'CI', state: 'ok', url: '#' }, { name: 'Lint', state: 'bad', url: '#' }], prs: [{ key: '#7', title: 'Alta de clientes', state: 'OPEN', conflicts: true, review: 'APPROVED', url: '#', branch: 'alta', base: 'main', checks: { ok: 1, pending: 0, failed: [{ name: 'test', url: '#' }] } }, { key: '#6', title: 'Pie', state: 'MERGED', url: '#', branch: 'pie', base: 'main', checks: { ok: 1, pending: 0, failed: [] } }] }; render(); document.querySelector('#extHeader button').click();`,
  'extensiones: paquete': `${PACKAGE} openExtensions('@obras');`,
  'extensiones: añadir un paquete': `${PACKAGE} const real = api; api = async (method, url, body) => (url.endsWith('/package') ? {
      add: [{ kind: 'column', name: 'En obra' }, { kind: 'extension', name: 'hours' }, { kind: 'setting', name: 'hours', key: 'zona' }],
      keep: [{ kind: 'sizes', name: 'S', mine: 2, theirs: 5 }, { kind: 'role', name: 'En curso', mine: '', theirs: 'site' }], problems: [] } : real(method, url, body));
    board.mode = 'shared'; openExtensions('@obras'); await addPackage(packages[0]);`,
  'entorno: la franja de uno de pruebas': "showEnvironment({ name: 'pruebas', test: true });",
  'entorno: la franja de uno aparte': "showEnvironment({ name: 'trabajo', test: false });",
  'entornos en Docker': `${DOCKER("[{ id: 'atalaya-pruebas', name: 'pruebas', port: 6441, url: 'http://127.0.0.1:6441/', test: true, running: true, version: '2.0.0', boards: [{ id: 'a', title: 'Web' }] }, { id: 'atalaya-trabajo', name: 'trabajo', port: 6442, url: 'http://127.0.0.1:6442/', test: false, running: false, version: '', boards: [] }]")} for (const d of document.querySelectorAll('#viewBody details')) d.open = true;`,
  'entornos, sin Docker': DOCKER('[]', 'docker is not running'),
  'compartir, unirse': `${EXTENSIONS} views.share = { shared: false }; render(); const real = api; api = async (method, url, body) => (url.endsWith('/places') ? { places: [], create: 'x', boards: [{ id: 'a', title: 'Atalaya - Web', encrypted: true, folder: 'C:/OneDrive/Atalaya - Web', here: '' }, { id: 'b', title: 'De siempre', epic: '', by: 'ana', name: 'Ana', folder: 'C:/OneDrive', here: '' }] } : real(method, url, body)); [...document.querySelectorAll('#extHeader button')].at(-1).click(); while (!document.querySelector('#viewBody textarea')) await w(50); for (const d of document.querySelectorAll('#viewBody details')) d.open = true;`,
  'compartir, sin cifrar y sin clave': `${EXTENSIONS} views.share = { shared: true, online: true, folder: 'C:/OneDrive/Atalaya - Web', epic: '', entries: 3, recent: {}, presence: [], encrypted: false }; render(); [...document.querySelectorAll('#extHeader button')].find((b) => b.textContent.startsWith('⇄')).click(); await w(100); document.querySelector('#viewBody .note').after(Object.assign(document.createElement('p'), { className: 'note tone-bad', textContent: 'Falta la clave de este tablero en este equipo.' }));`,
  'extensiones, compartir con una privada': `${EXTENSIONS} views.share = { shared: false, private: ['hours'] }; render(); [...document.querySelectorAll('#extHeader button')].at(-1).click(); while (!document.querySelector('#viewBody fieldset + p, #viewBody fieldset + label')) await w(50);`,
  'extensiones, ficha de GitHub': `${EXTENSIONS} openExtensions('github'); $('extBody').scrollTop = 9999;`,
  'extensiones, ficha de Compartir': `${EXTENSIONS} openExtensions('share'); $('extBody').scrollTop = 9999;`,
  // Solo en la página: las demás pantallas, que van a la vez, cambian el mismo tablero.
  'extensiones, ajustes de Azure': `${EXTENSIONS} board.extensions['azure-prs'] = { organization: 'https://dev.azure.com/acme', projects: ['Web'] }; openExtensions('azure-prs');
    $('extBody').querySelector('details').open = true; $('extBody').scrollTop = 9999;`,
};
// Los dibujos crecen con la ventana: también las pantallas muy anchas y los dos lados de cada cambio de diseño.
const WIDTHS = [320, 375, 640, 820, 821, 1000, 1280, 1600, 1920, 2560, 3440, 3840];
const SIZES = [{ width: 1440, height: 900 }, { width: 1100, height: 800 }, { width: 375, height: 812 }, { width: 320, height: 640 }, { width: 320, height: 256 }];

// La web pública, servida desde la memoria: solo se contesta con los ficheros que ha creado, nunca con una ruta que llegue de fuera.
function serveWeb(folder) {
  const { build } = require('../web/build.js');
  build(folder);
  const files = new Map(fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
    const file = path.join(f.parentPath, f.name);
    return [`/${path.relative(folder, file).split(path.sep).join('/')}`, fs.readFileSync(file)];
  }));
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  const server = http.createServer((req, res) => {
    const name = req.url.endsWith('/') ? `${req.url}index.html` : req.url;
    if (!files.has(name)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(name)] ?? 'application/octet-stream' }).end(files.get(name));
  }).listen(port, '127.0.0.1');
  return { kill: () => { server.close(); server.closeAllConnections(); } };
}

async function main() {
  const program = findBrowser();
  if (!program) throw new Error('No encuentro Edge ni Chrome.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-a11y-'));
  const demo = web ? serveWeb(path.join(profile, 'web')) : spawn(process.execPath, [path.join(__dirname, 'demo.js'), '--port', String(port), '--lang', lang], { stdio: 'ignore' });
  const browser = spawn(program, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  browser.stderr.on('data', (text) => { said = `${said}${text}`.slice(-2000); });
  try {
    const url = `http://127.0.0.1:${port}/`;
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; !fs.existsSync(portFile); i++) { if (i > 300 || browser.exitCode !== null) throw new Error(`El navegador no arranca. ${said}`); await wait(100); }
    for (let i = 0; !web && !(await fetch(`${url}api/boards/demo-web`).catch(() => null))?.ok; i++) { if (i > 100) throw new Error('La demo no arranca.'); await wait(100); }
    const debug = `http://127.0.0.1:${fs.readFileSync(portFile, 'utf8').split('\n')[0]}`;
    // Cada tamaño y tema va en su pestaña, a la vez. Las que cambian el tablero usan todas los mismos datos y piden lo mismo.
    const runs = [...SIZES.map((size) => ({ size, theme: 'light' })), { size: SIZES[0], theme: 'dark' }, { size: SIZES[2], theme: 'dark' }];
    // Todas las de la web: una página nueva se comprueba sin apuntarla aquí.
    const pages = Object.fromEntries(Object.keys(require('../web/build.js').PAGES).map((name) => [name, `${lang}/${name}.html`]));
    // La demo es la página de siempre, que ya se repasa sin --web: aquí, lo que solo tiene ella.
    // Más abajo, con el apartado marcado en el índice y el botón de subir.
    pages['guide, a mitad'] = `${lang}/guide.html#import`;
    pages['menú'] = `${lang}/start.html`;
    if (web) pages.demo = `${lang}/demo/index.html`;
    const screens = Object.entries(web ? pages : SCREENS).filter(([name]) => name.includes(only));
    const found = new Map();
    let checks = 0;
    const late = setTimeout(() => { console.error(`Más de ${LIMIT_MS / 1000} s: ${checks} pantallas hechas.`); browser.kill(); demo.kill(); process.exit(2); }, LIMIT_MS).unref();
    await Promise.all(runs.map(async ({ size, theme }) => {
      const page = await openTab(debug);
      await page.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: size.width === 375 });
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: theme }] });
      const where = `${size.width}×${size.height} ${theme === 'dark' ? 'oscuro' : 'claro'}`;
      const note = (screen, list) => { for (const x of list) { if (!found.has(x)) found.set(x, new Set()); found.get(x).add(`${screen} (${where})`); } };
      for (const [screen, steps] of screens) {
        await page.go(web ? url + steps : url);
        // El menú de las pantallas estrechas; en las anchas no hay botón.
        if (web && screen === 'menú') await page.run("{ const b = document.querySelector('.open-menu'); if (b.checkVisibility()) b.click(); }");
        // Lo que cada pantalla cambia no se guarda: savePrefs no llega al servidor.
        // Tampoco escucha lo que cambian las demás pestañas, que comparten el tablero: repintar a medias mueve el foco.
        if (!web) await page.run(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); savePrefs = () => {}; events.onmessage = null; Object.assign(prefs, { board: 'demo-web', theme: '${theme}', view: {}, groupBy: {}, filters: {}, compact: false, sideHidden: false, folded: [] }); await load(); ${steps} await w(120); })()`);
        note(screen, await page.run(`(${audit})(${JSON.stringify({ reflow: size.width <= 375, web })})`));
        const names = await page.send('Accessibility.getFullAXTree');
        note(screen, names.nodes.filter((n) => !n.ignored && ['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'spinbutton', 'dialog', 'img', 'heading', 'ColorWell', 'Date'].includes(n.role?.value) && !n.name?.value?.trim()).map((n) => `4.1.2 sin nombre: ${n.role.value}`));
        if (size.width === 1440 && theme === 'light') note(screen, await page.run(`(${spacing})(${JSON.stringify(SPACED)})`));
        // Los iconos de la aplicación, que la demo enseña, no son los dibujos de la web.
        if (web && screen !== 'demo' && size.width === 1440 && theme === 'light') {
          for (const spaced of [false, true]) {
            if (spaced) await page.run(`document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(SPACED)} }))`);
            for (const width of WIDTHS) {
              // Alta, para que quepa entera la parte con dibujos.
              await page.send('Emulation.setDeviceMetricsOverride', { width, height: 2600, deviceScaleFactor: 1, mobile: false });
              for (const x of await page.run(`(${overDrawing})()`)) note(`${screen}, a ${width} px de ancho${spaced ? ' y con más espacio en el texto' : ''}`, [x]);
            }
          }
          await page.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false });
          await page.go(url + steps);
        }
        // El recorrido del tabulador, en un tamaño grande y en uno pequeño.
        if (theme === 'light' && [1440, 375].includes(size.width)) {
          const seen = new Set();
          for (let i = 0; i < 60; i++) {
            await page.key('Tab', 9);
            const at = await page.run(`(${focused})()`);
            if (!at || seen.has(at.id)) { if (at) break; continue; }
            seen.add(at.id);
            if (!at.ring) note(screen, [`2.4.7 el foco no se ve: ${at.id}`]);
            if (at.hidden) note(screen, [`2.4.11 el foco queda tapado por ${at.by}: ${at.id}`]);
          }
        }
        checks++;
      }
      note('consola', page.errors.map((x) => `error en la página: ${x}`));
    }));
    clearTimeout(late);
    for (const [problem, places] of [...found].sort(([a], [b]) => a.localeCompare(b))) console.log(`${problem}\n    ${[...places].slice(0, 3).join(' · ')}${places.size > 3 ? ` · y ${places.size - 3} más` : ''}`);
    console.log(`\n${found.size ? `${found.size} problemas` : 'Sin problemas'} en ${checks} pantallas (${screens.length} por ${runs.length} tamaños y temas).`);
    process.exitCode = found.size ? 1 : 0;
  } finally {
    browser.kill();
    demo.kill();
    await wait(500);
    for (const folder of [profile, path.join(os.tmpdir(), `atalaya-demo-${port}`)]) try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows puede tardar en soltarla. */ }
  }
}

// Conexión con el navegador por su protocolo de depuración, con el WebSocket de Node.
async function connect(url, onEvent = () => {}) {
  const socket = new WebSocket(url);
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  const pending = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method) return onEvent(method, params);
    const [ok, no] = pending.get(id);
    pending.delete(id);
    if (error) no(new Error(error.message)); else ok(result);
  };
  return (method, params = {}) => new Promise((ok, no) => { pending.set(++last, [ok, no]); socket.send(JSON.stringify({ id: last, method, params })); });
}

// Una pestaña en su propio contexto: en el mismo, a partir de la sexta no quedan conexiones con el servidor, porque cada página
// deja una abierta para enterarse de los cambios.
async function openTab(debug) {
  const browser = await connect((await (await fetch(`${debug}/json/version`)).json()).webSocketDebuggerUrl);
  const { browserContextId } = await browser('Target.createBrowserContext');
  const { targetId } = await browser('Target.createTarget', { url: 'about:blank', browserContextId });
  const page = { errors: [] };
  let loaded = () => {};
  page.send = await connect(`${debug.replace('http', 'ws')}/devtools/page/${targetId}`, (method, params) => {
    if (method === 'Page.loadEventFired') loaded();
    // El aviso de cambios sin guardar al recargar.
    if (method === 'Page.javascriptDialogOpening') page.send('Page.handleJavaScriptDialog', { accept: true });
    if (method === 'Runtime.exceptionThrown') page.errors.push(params.exceptionDetails.exception?.description?.split('\n')[0] ?? params.exceptionDetails.text);
  });
  page.run = async (expression) => {
    const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description ?? exceptionDetails.text}\n${expression.slice(0, 300)}`);
    return result.value;
  };
  page.go = async (url) => {
    // Ir a otro apartado de la misma página no la carga de nuevo: se sale antes de ella.
    if (url.includes('#')) await page.go('about:blank');
    const done = new Promise((ok) => { loaded = ok; });
    await page.send('Page.navigate', { url });
    await done;
    for (let i = 0; !web && i < 50 && !(await page.run('typeof board === "object" && Boolean(board) && Boolean(document.querySelector("#columns > *"))')); i++) await wait(50);
  };
  page.key = async (key, code) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code }); };
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  // Todas las pestañas se comportan como la que está delante: sin esto no enseñan el foco.
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  return page;
}

main().catch((e) => { console.error(e.message); process.exitCode = 2; });
