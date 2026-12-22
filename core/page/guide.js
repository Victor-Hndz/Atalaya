'use strict';
// Guía de la página: bienvenida, extensiones, este equipo y conexión con las IA, más la pestaña que aporte cada extensión activa
// (gancho guide de su page.js), y el tour guiado. Se carga antes que el código de index.html, del que usa sus funciones ($, el,
// button, t, api…); aquí solo hay textos y funciones.
const GUIDE_TEXTS = {
  es: {
    guide: 'Guía y ayuda', gWelcome: 'Bienvenida', gComputer: 'En tu equipo', gAi: 'Conectar una IA', gNext: 'Siguiente', gBack: 'Atrás', gStart: 'Empezar a usarla', gTour: 'Hacer el tour',
    gLead: 'Atalaya es tu tablero de tareas. Apunta lo que tienes que hacer en tarjetas y muévelas de columna según avances.',
    gFact1: 'Cada proyecto puede tener su tablero. Dentro, las tareas grandes se agrupan en épicas.',
    gFact2: 'Tus tableros se guardan en este equipo. Nada sale a internet si tú no lo activas.', gPrivacy: 'Privacidad',
    gFact3: 'Cada cambio queda en el historial y se puede deshacer con Ctrl+Z.',
    gAbout: 'Sobre ti', gAboutHelp: 'Se guarda solo. Puedes cambiarlo cuando quieras en tu nombre, abajo a la izquierda.', gTheme: 'Aspecto', gThemeAuto: 'Como el sistema', gThemeLight: 'Claro', gThemeDark: 'Oscuro',
    gExtLead: 'Atalaya viene sencilla. Las extensiones le añaden funciones: activa solo las que necesites. Van por tablero y se pueden quitar cuando quieras.',
    gExtBoard: 'Tablero: {0}', gExtHow: 'Cómo se usa →', gExtHowWeb: 'Cómo se usa', gExtNeeds: 'Antes hace falta: {0}', gNeedExt: 'activar «{0}»', gNeedRole: 'una columna con el rol «{0}»',
    gExtOff: 'Quitarla', gExtOffTitle: '¿Quitar «{0}» de este tablero?', gExtOffText: 'Se pierde su configuración en este tablero. Las tarjetas no se borran.',
    gComputerLead: 'Cómo se abre Atalaya en este equipo, dónde están tus datos y cómo se actualiza.',
    gDesktop: 'Acceso directo en el escritorio', gDesktopHelp: 'Un icono de Atalaya. Al hacer doble clic se pone en marcha, si no lo estaba, y se abre en el navegador.', gCreate: 'Crear acceso directo', gCreated: 'Acceso directo creado',
    gStartup: 'Abrir al encender el equipo', gStartupHelp: 'Atalaya arranca sola con Windows, sin abrir ninguna ventana. Así tu IA la encuentra siempre en marcha.', gActivate: 'Activar', gActivated: 'Activado',
    gRemove: 'Quitar', gOther: 'Abre la Atalaya de otra carpeta', gUseThis: 'Que abra esta', gMove: 'Si mueves la carpeta de Atalaya a otro sitio, ábrela desde allí, vuelve aquí y pulsa «Que abra esta».',
    gData: 'Tus datos', gDataHelp: 'Están en {0}, aparte de la carpeta de Atalaya: puedes cambiarla por una versión nueva sin perder nada.', gCopyPath: 'Copiar la ruta',
    gInstall: 'Instalar otra extensión', gInstallHelp: 'Las publica quien las hace, en GitHub. Pega la dirección de su repositorio: verás qué es y de quién antes de instalar nada.', gInstallList: 'Ver las publicadas', gInstallUrl: 'Dirección en GitHub', gInstallLook: 'Ver la extensión', gInstallTitle: '¿Instalar «{0}»?', gInstallAgain: '¿Actualizar «{0}»?',
    gInstallText: 'De {0}, versión {1}, commit {2}.', gInstallTrust: 'Una extensión es un programa: puede leer y cambiar tus tableros y los ficheros de tu usuario. Sigue solo si te fías de quien la publica.', gInstallOther: 'Sustituye a la que tienes, que es de {0}.',
    gInstallOk: 'Instalar', gInstalled: '«{0}» está instalada: actívala aquí cuando quieras.', gUpToDateExt: 'Ya tienes lo último de «{0}».', gFrom: 'De {0} · {1}', gFromFolder: 'Puesta a mano en la carpeta de extensiones', gExtUpdate: 'Buscar cambios', gExtRemove: 'Desinstalar', gExtRemoveTitle: '¿Desinstalar «{0}»?', gExtRemoveText: 'Lo que haya guardado en tus tableros se conserva, por si la instalas otra vez.',
    gUpdates: 'Actualizaciones', gUpdatesHelp: 'Si quieres, una vez al día pregunta a GitHub cuál es la última versión. No envía nada tuyo.', gUpdatesMode: 'Versiones nuevas', gUpdatesOff: 'No buscarlas', gUpdatesNotify: 'Avisarme', gUpdatesAuto: 'Instalarlas solas, con Atalaya cerrada en el navegador',
    gUpdatesCheck: 'Buscar ahora', gUpdatesNow: 'Actualizar ahora', gUpdatesWait: 'Actualizando: la página se recargará sola…', gUpdatesNews: 'Qué cambia', gUpToDate: 'Tienes la última versión', gUpdatesGit: 'Esta copia es un clon del repositorio. Se actualiza en su carpeta con:', gUpdatesDocker: 'Se actualiza en la carpeta de compose.yaml con:', gUpdatesOther: 'Descárgala y cambia la carpeta de Atalaya por la nueva.', gCopied: 'Copiado',
    closeApp: 'Cerrar Atalaya', closeAppHelp: 'Atalaya sigue en marcha aunque cierres el navegador. Con esto se apaga del todo.', closeAppText: 'Se apaga en este equipo. Tus datos están guardados. Para volver a abrirla, haz doble clic en su acceso directo.', closedTitle: 'Atalaya está cerrada', closedText: 'Tus datos están guardados. Ya puedes cerrar esta pestaña. Si vuelves a abrir Atalaya, esta página sigue donde estaba.',
    gAiLead: 'Conecta tu IA y podrás pedirle cosas como «¿qué tengo pendiente?» o «crea una tarjeta para revisar el informe». Verá y cambiará tus tableros, y todo lo que haga quedará en el historial.', gAiPrivacy: 'Qué llega a la IA',
    gAiHere: 'En este equipo', gConnect: 'Conectar', gPrepare: 'Dejar preparada', gDisconnect: 'Desconectar', gConnected: 'Conectada', gOtherAi: 'Conectada a otra Atalaya', gOtherAiHelp: 'Usa los tableros de {0}. No está rota: cámbiala solo si quieres que use los de esta.', gOtherFolder: 'Conectada desde otra carpeta', gOtherFolderHelp: 'Usa estos tableros, con el programa de {0}. Si esa carpeta ya no existe, cámbiala a esta.', gSwitch: 'Cambiar a esta', gNotSeen: 'No la veo en este equipo', gUnreadable: 'Su configuración hay que cambiarla a mano',
    gConnectedToast: 'Listo. Cierra {0} y vuelve a abrirla para que vea Atalaya.', gDisconnectedToast: '{0} ya no usa Atalaya.',
    gAnyAi: 'Otra IA con MCP', gAnyAiHelp: 'Cualquier programa que admita servidores MCP locales vale. Pega esto en su configuración:', gCopyConfig: 'Copiar la configuración',
    gChats: 'Un chat en el navegador ({0}…)', gChatsHelp: 'No llegan a un programa de tu equipo: copia el tablero, pégalo en el chat con lo que quieras y trae aquí su respuesta. Al pegarlo, el contenido del tablero sale de tu equipo hacia ese servicio.',
    gCopyBoard: '1. Copiar el tablero', gPasteAnswer: '2. Pegar la respuesta', gCopiedBoard: 'Tablero copiado: pégalo en el chat y escribe debajo lo que quieres',
    gPrompt: 'Este es mi tablero de tareas en el formato Markdown de Atalaya. Ayúdame con lo que te pida al final. Si hay que cambiar o crear algo, responde con un único bloque de código en ese mismo formato, solo con lo nuevo o cambiado: conserva la cabecera, las secciones y los identificadores (T-1, E-1) de lo que ya existe, y deja sin identificador las tarjetas nuevas («- [ ] Título»). No inventes columnas, tipos ni tallas.',
    gLoading: 'Mirando qué hay en este equipo…',
    tourEnd: 'Salir del tour', tourDone: 'Terminar', tourCount: '{0} de {1}',
    tour_board: ['Tus tableros', 'Aquí cambias de tablero. Ten uno por proyecto, o uno solo para todo. «Nuevo tablero», más abajo, crea otro. El botón de al lado, o la tecla M, oculta este menú.'],
    tour_columns: ['Las columnas', 'Cada columna es una fase: pendiente, en curso, hecho. Arrastra una tarjeta a otra columna cuando avance, o usa su menú «⋯» si prefieres no arrastrar. Con doble clic en el nombre de una columna lo cambias, y con «+» añades otra.'],
    tour_newCard: ['Crear una tarjeta', 'Una tarjeta es una tarea. Créala con este botón o con la tecla N. También puedes pasar el ratón por una columna y pulsar «＋ Añadir».'],
    tour_card: ['Dentro de una tarjeta', 'Basta con el título. Lo demás es opcional: prioridad, talla, propietarios, de qué otras tarjetas depende o por qué está bloqueada. Haz clic en cualquier tarjeta para abrirla.'],
    tour_epics: ['Las épicas', 'Una épica reúne las tarjetas de un objetivo grande y enseña cuánto llevas. Cuando todas están hechas, se completa y se archiva sola.'],
    tour_fixed: ['Sueltas y Archivo', '«Sueltas» son las tarjetas sin épica. En «Archivo» está lo terminado: nada se pierde y puedes restaurarlo.'],
    tour_filters: ['Buscar y filtrar', 'Busca con la tecla / y filtra por tipo, prioridad, etiqueta o persona. En «Vista» eliges cómo se agrupan las tarjetas y qué se oculta.'],
    tour_ext: ['Botones de las extensiones', 'Las extensiones que actives ponen aquí sus botones, por ejemplo para compartir el tablero o ver las horas.'],
    tour_undo: ['Deshacer sin miedo', 'Este botón, o Ctrl+Z, deshace tu último cambio, y al señalarlo dice cuál es. Con Ctrl+Y lo rehaces. En «Historial» ves quién cambió qué y cuándo.'],
    tour_settings: ['Ajustes del tablero', 'Cambia el nombre, activa extensiones, importa o exporta. En «Catálogos» defines tus tipos de tarea y tus tallas.'],
    tour_me: ['Tu nombre y tu color', 'Así apareces en las tarjetas. Al lado cambias entre el modo claro y el oscuro, y debajo el idioma.'],
    tour_guide: ['La guía, siempre a mano', 'Aquí vuelves a la bienvenida, al tour y a conectar tu IA. Eso es todo: crea tu primera tarjeta.'],
  },
  en: {
    guide: 'Guide and help', gWelcome: 'Welcome', gComputer: 'On your computer', gAi: 'Connect an AI', gNext: 'Next', gBack: 'Back', gStart: 'Start using it', gTour: 'Take the tour',
    gLead: 'Atalaya is your task board. Write what you have to do on cards and move them from column to column as you progress.',
    gFact1: 'Each project can have its own board. Inside, big goals are grouped in epics.',
    gFact2: 'Your boards are kept on this computer. Nothing goes out to the internet unless you turn it on.', gPrivacy: 'Privacy',
    gFact3: 'Every change is kept in the history and can be undone with Ctrl+Z.',
    gAbout: 'About you', gAboutHelp: 'It is saved as you go. Change it any time from your name, at the bottom left.', gTheme: 'Look', gThemeAuto: 'Same as the system', gThemeLight: 'Light', gThemeDark: 'Dark',
    gExtLead: 'Atalaya starts simple. Extensions add features to it: enable only the ones you need. They are chosen per board and you can remove them at any time.',
    gExtBoard: 'Board: {0}', gExtHow: 'How to use it →', gExtHowWeb: 'How to use it', gExtNeeds: 'First you need: {0}', gNeedExt: 'to enable "{0}"', gNeedRole: 'a column with the role "{0}"',
    gExtOff: 'Remove it', gExtOffTitle: 'Remove "{0}" from this board?', gExtOffText: 'Its settings on this board are lost. No card is deleted.',
    gComputerLead: 'How Atalaya opens on this computer, where your data is and how it is updated.',
    gDesktop: 'Desktop shortcut', gDesktopHelp: 'An Atalaya icon. A double click starts it, if it was not running, and opens it in the browser.', gCreate: 'Create shortcut', gCreated: 'Shortcut created',
    gStartup: 'Open when the computer starts', gStartupHelp: 'Atalaya starts with Windows, with no window. That way your AI always finds it running.', gActivate: 'Enable', gActivated: 'Enabled',
    gRemove: 'Remove', gOther: 'Opens the Atalaya of another folder', gUseThis: 'Make it open this one', gMove: 'If you move the Atalaya folder somewhere else, open it from there, come back here and press "Make it open this one".',
    gData: 'Your data', gDataHelp: 'It is in {0}, apart from the Atalaya folder: you can replace that folder with a new version and lose nothing.', gCopyPath: 'Copy the path',
    gInstall: 'Install another extension', gInstallHelp: 'Whoever makes them publishes them on GitHub. Paste the address of the repository: you will see what it is and whose before anything is installed.', gInstallList: 'See the published ones', gInstallUrl: 'Address on GitHub', gInstallLook: 'See the extension', gInstallTitle: 'Install "{0}"?', gInstallAgain: 'Update "{0}"?',
    gInstallText: 'From {0}, version {1}, commit {2}.', gInstallTrust: 'An extension is a program: it can read and change your boards and the files of your user. Go on only if you trust whoever publishes it.', gInstallOther: 'It replaces the one you have, which is from {0}.',
    gInstallOk: 'Install', gInstalled: '"{0}" is installed: turn it on here when you want.', gUpToDateExt: 'You already have the latest of "{0}".', gFrom: 'From {0} · {1}', gFromFolder: 'Put by hand in the extensions folder', gExtUpdate: 'Look for changes', gExtRemove: 'Uninstall', gExtRemoveTitle: 'Uninstall "{0}"?', gExtRemoveText: 'What it has saved in your boards is kept, in case you install it again.',
    gUpdates: 'Updates', gUpdatesHelp: 'If you want, once a day it asks GitHub which is the latest version. It sends nothing of yours.', gUpdatesMode: 'New versions', gUpdatesOff: 'Do not look for them', gUpdatesNotify: 'Tell me', gUpdatesAuto: 'Install them on their own, while Atalaya is closed in the browser',
    gUpdatesCheck: 'Look now', gUpdatesNow: 'Update now', gUpdatesWait: 'Updating: the page will reload on its own…', gUpdatesNews: 'What changes', gUpToDate: 'You have the latest version', gUpdatesGit: 'This copy is a clone of the repository. Update it in its folder with:', gUpdatesDocker: 'Update it in the folder of compose.yaml with:', gUpdatesOther: 'Download it and replace the Atalaya folder with the new one.', gCopied: 'Copied',
    closeApp: 'Close Atalaya', closeAppHelp: 'Atalaya keeps running even if you close the browser. This turns it off completely.', closeAppText: 'It is turned off on this computer. Your data is saved. To open it again, double-click its shortcut.', closedTitle: 'Atalaya is closed', closedText: 'Your data is saved. You can close this tab now. If you open Atalaya again, this page goes on where it was.',
    gAiLead: 'Connect your AI and ask it things like "what do I have pending?" or "create a card to review the report". It will see and change your boards, and everything it does is kept in the history.', gAiPrivacy: 'What reaches the AI',
    gAiHere: 'On this computer', gConnect: 'Connect', gPrepare: 'Get it ready', gDisconnect: 'Disconnect', gConnected: 'Connected', gOtherAi: 'Connected to another Atalaya', gOtherAiHelp: 'It uses the boards of {0}. It is not broken: switch it only if you want it to use the ones here.', gOtherFolder: 'Connected from another folder', gOtherFolderHelp: 'It uses these boards, with the program in {0}. If that folder no longer exists, switch it to this one.', gSwitch: 'Switch to this one', gNotSeen: 'Not found on this computer', gUnreadable: 'Its settings have to be changed by hand',
    gConnectedToast: 'Done. Close {0} and open it again so that it sees Atalaya.', gDisconnectedToast: '{0} no longer uses Atalaya.',
    gAnyAi: 'Another AI with MCP', gAnyAiHelp: 'Any program that accepts local MCP servers will do. Paste this in its settings:', gCopyConfig: 'Copy the settings',
    gChats: 'A chat in the browser ({0}…)', gChatsHelp: 'They cannot reach a program on your computer: copy the board, paste it in the chat with what you want and bring the answer here. When you paste it, the content of the board leaves your computer for that service.',
    gCopyBoard: '1. Copy the board', gPasteAnswer: '2. Paste the answer', gCopiedBoard: 'Board copied: paste it in the chat and write below what you want',
    gPrompt: 'This is my task board in the Atalaya Markdown format. Help me with what I ask at the end. If something has to be changed or created, answer with a single code block in that same format, only with what is new or changed: keep the front matter, the sections and the ids (T-1, E-1) of what already exists, and leave new cards without an id ("- [ ] Title"). Do not make up columns, types or sizes.',
    gLoading: 'Checking what is on this computer…',
    tourEnd: 'Leave the tour', tourDone: 'Finish', tourCount: '{0} of {1}',
    tour_board: ['Your boards', 'Switch boards here. Have one per project, or a single one for everything. "New board", further down, creates another. The button next to it, or the M key, hides this menu.'],
    tour_columns: ['The columns', 'Each column is a stage: to do, doing, done. Drag a card to another column as it progresses, or use its "⋯" menu if you prefer not to drag. Double-click the name of a column to change it, and use "+" to add one.'],
    tour_newCard: ['Create a card', 'A card is a task. Create it with this button or the N key. You can also hover over a column and press "＋ Add".'],
    tour_card: ['Inside a card', 'A title is enough. The rest is optional: priority, size, owners, which other cards it depends on or why it is blocked. Click any card to open it.'],
    tour_epics: ['Epics', 'An epic groups the cards of a big goal and shows how far you are. When all of them are done, it is completed and archived on its own.'],
    tour_fixed: ['Loose and Archive', '"Loose" are the cards without an epic. "Archive" has what is finished: nothing is lost and you can restore it.'],
    tour_filters: ['Search and filter', 'Search with the / key and filter by type, priority, tag or person. In "View" you choose how cards are grouped and what is hidden.'],
    tour_ext: ['Extension buttons', 'The extensions you enable put their buttons here, for example to share the board or see the hours.'],
    tour_undo: ['Undo without fear', 'This button, or Ctrl+Z, undoes your last change, and pointing at it tells which one. Ctrl+Y redoes it. "History" shows who changed what and when.'],
    tour_settings: ['Board settings', 'Change the name, enable extensions, import or export. In "Catalogs" you define your task types and sizes.'],
    tour_me: ['Your name and colour', 'This is how you appear on the cards. Next to it you switch between light and dark mode, and below it the language.'],
    tour_guide: ['The guide, always at hand', 'Come back here for the welcome, the tour and to connect your AI. That is all: create your first card.'],
  },
};

let guideTab = 'welcome';
// GET /api/app/setup: accesos directos, IA y carpeta de datos; null hasta que llega.
let guideSetup = null;

const paragraph = (text, className = '') => el('p', className, text);

function guidePanel(title, text, ...actions) {
  const panel = el('section', 'panel');
  const row = el('div', 'row');
  row.append(...actions);
  panel.append(el('h3', '', title), paragraph(text, 'muted'), row);
  return panel;
}

// Las que trae Atalaya están explicadas en su web; las de un paquete o instaladas, no.
const isBundled = (name) => !catalog[name]?.package && !catalog[name]?.origin;

// ---------- Pestañas ----------
function guideTabs() {
  return [
    { id: 'welcome', title: t('gWelcome'), body: guideWelcome, docs: 'guide' },
    { id: 'extensions', title: t('extensions'), body: guideExtensions, docs: 'extensions' },
    ...fromHooks('guide').filter(([, part]) => part).map(([name, part]) => ({ id: `ext.${name}`, title: part.title, body: () => part.nodes, docs: name === 'share' ? 'guide#share' : isBundled(name) ? `extensions#${name}` : '' })),
    { id: 'computer', title: t('gComputer'), body: guideComputer, docs: 'start#update' },
    { id: 'ai', title: t('gAi'), body: guideAi, docs: 'guide#ai' },
  ];
}

function renderGuideTabs() {
  const tabs = guideTabs();
  if (!tabs.some((x) => x.id === guideTab)) guideTab = 'extensions';
  const at = tabs.findIndex((x) => x.id === guideTab);
  $('guideTabs').replaceChildren(...tabs.map((x) => {
    const b = button(x.title, () => showGuideTab(x.id));
    b.setAttribute('aria-pressed', String(x.id === guideTab));
    return b;
  }));
  $('guideDocs').dataset.docs = tabs[at].docs || 'guide';
  applyDocs([$('guideDocs')]);
  $('guideBack').hidden = at === 0;
  $('guideNext').textContent = t(at === tabs.length - 1 ? 'gStart' : 'gNext');
  return { tabs, at };
}

function renderGuide() {
  const { tabs, at } = renderGuideTabs();
  $('guideBody').replaceChildren(...tabs[at].body());
}

function showGuideTab(id) {
  guideTab = id;
  renderGuide();
  $('guideBody').scrollTop = 0;
}

function stepGuide(step) {
  const { tabs, at } = renderGuideTabs();
  const next = tabs[at + step];
  if (next) showGuideTab(next.id);
  else $('guideDialog').close();
}

async function openGuide(tab = 'welcome') {
  guideTab = tab;
  renderGuide();
  openDialog($('guideDialog'), $('guideNext'));
  await loadGuideSetup();
}

// Lo de este equipo tarda un momento: al llegar se pinta, sin tocar la pestaña que se está leyendo salvo que dependa de ello.
async function loadGuideSetup(request = api('GET', '/api/app/setup')) {
  guideSetup = await request;
  if (!$('guideDialog').open) return;
  if (['computer', 'ai'].includes(guideTab)) renderGuide();
}

function guideWelcome() {
  const facts = el('ul', 'facts');
  facts.append(...['gFact1', 'gFact2', 'gFact3'].map((key) => el('li', '', t(key))));
  facts.children[1].append(' ', docsLink('privacy', t('gPrivacy')));
  const saveMe = (patch) => run(api('PATCH', '/api/me', patch).then(({ user }) => { me = user; render(); }));
  const name = Object.assign(el('input'), { value: me.name, autocomplete: 'name' });
  name.addEventListener('change', () => {
    if (name.value.trim()) saveMe({ name: name.value });
    else name.value = me.name;
  });
  const color = Object.assign(el('input'), { type: 'hidden' });
  const colors = el('div', 'swatches');
  swatches(colors, color, me.color);
  for (const event of ['click', 'change']) colors.addEventListener(event, () => { if (color.value !== me.color) saveMe({ color: color.value }); });
  const theme = el('div', 'segmented');
  const paintTheme = () => theme.replaceChildren(...[['', 'gThemeAuto'], ['light', 'gThemeLight'], ['dark', 'gThemeDark']].map(([value, key]) => {
    const b = button(t(key), () => { prefs.theme = value; savePrefs(); applyTheme(); paintTheme(); });
    b.setAttribute('aria-pressed', String(prefs.theme === value));
    return b;
  }));
  paintTheme();
  const field = (label, input, tag = 'label') => {
    const node = el(tag, 'field');
    node.append(el('span', '', label), input);
    return node;
  };
  const about = el('section', 'panel');
  const fields = el('div', 'fields');
  fields.append(field(t('name'), name), field(t('language'), langPicker(), 'div'), field(t('color'), colors, 'div'), field(t('gTheme'), theme, 'div'));
  about.append(el('h3', '', t('gAbout')), fields, paragraph(t('gAboutHelp'), 'muted'));
  return [paragraph(t('gLead'), 'big'), facts, about];
}

// Lo que le falta a un tablero para poder activar una extensión, dicho para una persona; vacío si no falta nada.
function extensionNeeds(x, target = board) {
  const { requires, roles } = L.missingFor(x, target);
  return [...requires.map((name) => t('gNeedExt', aboutExtension(catalog[name] ?? { name }).title)), ...roles.map((role) => t('gNeedRole', role))].join(' · ');
}

async function toggleExtension(x, on) {
  const extensions = { ...board.extensions };
  if (on) extensions[x.name] = {};
  else {
    const configured = Object.keys(extensions[x.name] ?? {}).length;
    if (configured && !(await ask({ title: t('gExtOffTitle', aboutExtension(x).title), text: t('gExtOffText'), ok: t('gExtOff'), danger: true }))) return;
    delete extensions[x.name];
  }
  await api('PUT', boardUrl('/extensions'), extensions);
  await load();
}

function guideExtensions() {
  const list = el('ul', 'list');
  // Primero las activas y las que ya se pueden activar.
  const later = (x) => !(x.name in board.extensions) && extensionNeeds(x) !== '';
  list.append(...Object.values(catalog).sort((a, b) => later(a) - later(b)).map((x) => {
    const { title, text } = aboutExtension(x);
    const active = x.name in board.extensions;
    const needs = active ? '' : extensionNeeds(x);
    const item = el('li');
    const box = Object.assign(el('input'), { type: 'checkbox', checked: active, disabled: needs !== '', id: `gx-${x.name}` });
    box.addEventListener('change', () => run(toggleExtension(x, box.checked)).finally(renderGuide));
    const name = Object.assign(el('label', '', title), { htmlFor: box.id });
    const how = active && hooks[x.name]?.guide ? button(t('gExtHow'), () => showGuideTab(`ext.${x.name}`), 'link') : isBundled(x.name) ? docsLink(`extensions#${x.name}`, t('gExtHowWeb')) : el('span');
    item.append(box, name, how, el('span', 'sub', text));
    if (needs) item.append(el('span', 'sub', t('gExtNeeds', needs)));
    if (x.origin) {
      const row = el('span', 'row sub');
      row.append(
        el('span', '', x.origin.repo ? t('gFrom', x.origin.repo, x.origin.commit.slice(0, 7)) : t('gFromFolder')),
        ...(x.origin.source ? [button(t('gExtUpdate'), () => run(installExtension(x.origin.source)))] : []),
        button(t('gExtRemove'), () => run(removeExtension(x)), 'ghost'),
      );
      item.append(row);
    }
    return item;
  }));
  return [paragraph(t('gExtLead')), el('span', 'chip', t('gExtBoard', board.title)), list, installBox()];
}

function installBox() {
  const box = el('details', 'box');
  const form = el('form', 'row');
  const source = Object.assign(el('input'), { type: 'text', required: true, placeholder: 'https://github.com/…', autocomplete: 'off', spellcheck: false });
  source.setAttribute('aria-label', t('gInstallUrl'));
  form.append(source, Object.assign(el('button', 'primary', t('gInstallLook')), { type: 'submit' }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    form.lastChild.disabled = true;
    run(installExtension(source.value)).finally(() => { form.lastChild.disabled = false; });
  });
  box.append(el('summary', '', t('gInstall')), paragraph(t('gInstallHelp'), 'muted'), docsLink('extensions#community', t('gInstallList')), form);
  return box;
}

// Primero se enseña qué es y de quién; al aceptar se instala ese mismo commit.
async function installExtension(source) {
  const found = await api('POST', '/api/app/extensions', { source });
  const { title, text } = aboutExtension(found);
  const again = found.installed;
  if (again?.commit === found.commit) return toast(t('gUpToDateExt', title));
  const other = again?.repo && again.repo !== found.repo ? t('gInstallOther', again.repo) : '';
  const ok = await ask({
    title: t(again ? 'gInstallAgain' : 'gInstallTitle', title), ok: t(again ? 'gUpdatesNow' : 'gInstallOk'),
    text: [text, [t('gInstallText', found.repo, found.version || '—', found.commit.slice(0, 7)), other].filter(Boolean).join(' '), t('gInstallTrust')].filter(Boolean).join('\n\n'),
  });
  if (!ok) return;
  await api('POST', '/api/app/extensions', { source: found.source, commit: found.commit });
  // Su código de la página ya estaba cargado: solo se cambia recargando.
  if (again && loadedScripts.has(found.name)) return location.reload();
  await load();
  renderGuide();
  document.getElementById(`gx-${found.name}`)?.focus();
  toast(t('gInstalled', title));
}

async function removeExtension(x) {
  const { title } = aboutExtension(x);
  if (!(await ask({ title: t('gExtRemoveTitle', title), text: t('gExtRemoveText'), ok: t('gExtRemove'), danger: true }))) return;
  await api('DELETE', `/api/app/extensions/${x.name}`, {});
  await load();
  renderGuide();
  $('guideNext').focus();
}

function guideComputer() {
  if (!guideSetup) return [paragraph(t('gComputerLead')), paragraph(t('gLoading'), 'muted')];
  const set = (kind, on) => run(loadGuideSetup(api('PUT', `/api/app/shortcuts/${kind}`, { on })));
  const actions = (kind, create, created) => {
    const state = guideSetup.shortcuts[kind];
    const remove = button(t('gRemove'), () => set(kind, false), 'ghost');
    if (state === 'here') return [el('span', 'chip t2', `✓ ${t(created)}`), remove];
    if (state === 'other') return [el('span', 'chip t3', t('gOther')), button(t('gUseThis'), () => set(kind, true), 'primary'), remove];
    return [button(t(create), () => set(kind, true), 'primary')];
  };
  const grid = el('div', 'panels');
  // Fuera de Windows no hay accesos directos que crear.
  if (guideSetup.shortcuts) {
    grid.append(
      guidePanel(t('gDesktop'), t('gDesktopHelp'), ...actions('desktop', 'gCreate', 'gCreated')),
      guidePanel(t('gStartup'), t('gStartupHelp'), ...actions('startup', 'gActivate', 'gActivated')),
    );
  }
  grid.append(
    updatesPanel(guideSetup.update),
    guidePanel(t('gData'), t('gDataHelp', guideSetup.dataDir), button(t('gCopyPath'), () => copy(guideSetup.dataDir, t('gCopied')))),
  );
  if (!$('closeBtn').hidden) grid.append(guidePanel(t('closeApp'), t('closeAppHelp'), button(t('closeApp'), () => run(closeApp()))));
  return [paragraph(t('gComputerLead')), grid, ...(guideSetup.shortcuts ? [paragraph(t('gMove'), 'muted')] : [])];
}

function updatesPanel({ kind, latest, checked, canInstall }) {
  const mode = el('select');
  options(mode, [['off', t('gUpdatesOff')], ['notify', t('gUpdatesNotify')], ...(kind === 'portable' ? [['auto', t('gUpdatesAuto')]] : [])], prefs.updates);
  mode.addEventListener('change', () => { prefs.updates = mode.value; savePrefs(); });
  const label = el('label', 'field');
  label.append(el('span', '', t('gUpdatesMode')), mode);
  const ask = (install) => (e) => {
    e.target.disabled = true;
    if (install) toast(t('gUpdatesWait'));
    run(loadGuideSetup(api('POST', '/api/app/update', { install })).then(() => (install ? null : loadApp()))).finally(() => { e.target.disabled = false; });
  };
  const how = { git: ['gUpdatesGit', 'git pull'], docker: ['gUpdatesDocker', 'docker compose pull && docker compose up -d'], other: ['gUpdatesOther'] }[canInstall ? '' : kind === 'portable' ? 'other' : kind];
  const news = latest && Object.assign(el('a', 'button', t('gUpdatesNews')), { href: latest.url, target: '_blank', rel: 'noopener', title: t('newTab') });
  const panel = guidePanel(t('gUpdates'), t('gUpdatesHelp'), ...(latest
    ? [el('span', 'chip t3', t('newVersion', latest.version)), news, ...(canInstall ? [button(t('gUpdatesNow'), ask(true), 'primary')] : [])]
    : [...(checked ? [el('span', 'chip t2', `✓ ${t('gUpToDate')}`)] : []), button(t('gUpdatesCheck'), ask(false))]));
  panel.lastElementChild.before(label);
  if (latest && how) panel.append(paragraph(t(how[0]), 'muted'), ...(how[1] ? [el('pre', 'code', how[1])] : []));
  return panel;
}

function guideAi() {
  if (!guideSetup) return [paragraph(t('gAiLead')), paragraph(t('gLoading'), 'muted')];
  const { clients, chats, config } = guideSetup.ai;
  const set = (client, on) => run(loadGuideSetup(api('PUT', `/api/app/ai/${client.id}`, { on })).then(() => toast(t(on ? 'gConnectedToast' : 'gDisconnectedToast', client.name))));
  const list = el('ul', 'list');
  list.append(...[...clients].sort((a, b) => b.detected - a.detected).map((c) => {
    const item = el('li');
    const row = el('span', 'row');
    if (c.state === 'connected') row.append(el('span', 'chip t2', `✓ ${t('gConnected')}`), button(t('gDisconnect'), () => set(c, false), 'ghost'));
    else if (c.state === 'other') row.append(el('span', 'chip t3', t(c.other.url ? 'gOtherAi' : 'gOtherFolder')), button(t('gSwitch'), () => set(c, true)));
    else if (c.state === 'unreadable') row.append(el('span', 'chip t3', t('gUnreadable')));
    else if (c.detected) row.append(button(t('gConnect'), () => set(c, true), 'primary'));
    else row.append(el('span', 'chip', t('gNotSeen')), button(t('gPrepare'), () => set(c, true)));
    item.append(el('span', `dot ${c.state === 'connected' ? 't2' : ''}`), el('b', '', c.name), row, el('span', 'sub', c.file));
    if (c.state === 'other') item.append(el('span', 'sub', t(c.other.url ? 'gOtherAiHelp' : 'gOtherFolderHelp', [c.other.url, c.other.folder].filter(Boolean).join(' · '))));
    return item;
  }));
  const text = JSON.stringify(config, null, 2);
  const any = el('details', 'box');
  any.append(el('summary', '', t('gAnyAi')), paragraph(t('gAnyAiHelp'), 'muted'), el('pre', 'code', text), button(t('gCopyConfig'), () => copy(text, t('gCopied'))));
  const chat = el('details', 'box');
  const row = el('div', 'row');
  row.append(button(t('gCopyBoard'), () => run(copyBoardForChat()), 'primary'), button(t('gPasteAnswer'), openImport));
  chat.append(el('summary', '', t('gChats', chats.join(', '))), paragraph(t('gChatsHelp'), 'muted'), row);
  // Desde un contenedor no se ven las IA de este equipo: queda el texto para copiar.
  any.open = !clients.length;
  const lead = paragraph(t('gAiLead'));
  lead.append(' ', docsLink('privacy#ai', t('gAiPrivacy')));
  return [lead, ...(clients.length ? [el('h3', 'muted', t('gAiHere')), list] : []), any, chat];
}

async function copyBoardForChat() {
  const { content } = await api('GET', boardUrl('/export?format=md'));
  await copy(`${t('gPrompt')}\n\n\`\`\`markdown\n${content.trim()}\n\`\`\`\n\n`, t('gCopiedBoard'));
}

// ---------- Cerrar Atalaya ----------
async function closeApp() {
  if (!(await ask({ title: `${t('closeApp')}?`, text: t('closeAppText'), ok: t('closeApp') }))) return;
  await savingPrefs;
  await api('POST', '/api/app/stop', {});
  if ($('guideDialog').open) $('guideDialog').close();
  $('closedNote').hidden = false;
}

// ---------- Tour ----------
// Cada paso señala un elemento de la página. side: está en la barra lateral; card: dentro del detalle de una tarjeta nueva, que se
// abre para enseñarlo y se cierra sin guardar.
const TOUR = [
  { id: 'board', target: '#board', side: true }, { id: 'columns', target: '#scroller' }, { id: 'newCard', target: '#newCardBtn' },
  { id: 'card', target: '#cardDialog .drawer-body', card: true }, { id: 'epics', target: '#newEpicBtn', side: true }, { id: 'fixed', target: '#fixedList', side: true },
  { id: 'filters', target: '#filters' }, { id: 'ext', target: '#extHeader > *' }, { id: 'undo', target: '#undoBtn' },
  { id: 'settings', target: '#boardBtn', side: true }, { id: 'me', target: '#meBtn', side: true }, { id: 'guide', target: '#guideBtn', side: true },
];
let tour = null;

async function startTour() {
  if ($('guideDialog').open) $('guideDialog').close();
  // La vista de todas las tarjetas: en el Archivo no hay columnas que enseñar.
  if (currentView()) setView('');
  tour = { steps: TOUR.filter((s) => s.card || document.querySelector(s.target)), at: 0, frame: 0 };
  await tourGo(0);
}

async function tourGo(at) {
  const step = tour.steps[at];
  const dialog = $('tourDialog');
  tour.at = at;
  if (Boolean(step.card) !== $('cardDialog').open) {
    if (step.card) await openCard(null);
    else closeTourCard();
  }
  $('side').classList.toggle('open', Boolean(step.side) && narrowScreen.matches);
  applySide(Boolean(step.side));
  const [title, text] = TEXTS[lang][`tour_${step.id}`];
  $('tourTitle').textContent = title;
  $('tourText').textContent = text;
  $('tourCount').textContent = t('tourCount', at + 1, tour.steps.length);
  $('tourBack').disabled = at === 0;
  $('tourNext').textContent = t(at === tour.steps.length - 1 ? 'tourDone' : 'gNext');
  // Encima de todo: también de la tarjeta que se acaba de abrir.
  if (dialog.open && step.card) raiseDialog(dialog);
  else openDialog(dialog);
  document.querySelector(step.target).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('tourNext').focus({ preventScroll: true });
  placeTour();
}

// Sigue al elemento en cada fotograma: la barra lateral y la tarjeta entran con animación, y la ventana puede cambiar de tamaño.
function placeTour() {
  if (!tour || !$('tourDialog').open) return;
  cancelAnimationFrame(tour.frame);
  const target = document.querySelector(tour.steps[tour.at].target)?.getBoundingClientRect();
  if (target) {
    const bubble = $('tourBubble');
    const at = L.placeBubble(target, { width: bubble.offsetWidth, height: bubble.offsetHeight }, { width: innerWidth, height: innerHeight });
    Object.assign($('tourRing').style, { left: `${at.ring.left}px`, top: `${at.ring.top}px`, width: `${at.ring.width}px`, height: `${at.ring.height}px` });
    Object.assign(bubble.style, { left: `${at.bubble.left}px`, top: `${at.bubble.top}px` });
  }
  tour.frame = requestAnimationFrame(placeTour);
}

function tourStep(step) {
  const at = tour.at + step;
  if (at >= tour.steps.length) $('tourDialog').close();
  else run(tourGo(at));
}

function closeTourCard() {
  snapshots.delete($('cardDialog'));
  $('cardDialog').close('cancel');
}

function endTour() {
  if (!tour) return;
  cancelAnimationFrame(tour.frame);
  if (tour.steps[tour.at].card && $('cardDialog').open) closeTourCard();
  tour = null;
  closeSide();
  applySide();
}
