'use strict';
// Lo que dice la ficha de Microsoft Store en cada idioma, sus capturas y las respuestas del envío. pictures.js lo convierte en una página para
// copiarlo a Partner Center, y test/listing.test.js comprueba los límites. Sin direcciones en la descripción: van en su campo.

const WEB = 'https://victor-hndz.github.io/Atalaya/';
const LIMITS = { short: 270, description: 10000, feature: 200, features: 20, terms: 7, term: 40, caption: 200, shots: 10, trust: 500 };

/** @typedef {{ lang: string, name: string, short: string, description: string, features: string[], terms: string[] }} Listing */
/** @type {Record<string, Listing>} */
const LISTINGS = {
  es: {
    lang: 'español', name: 'Atalaya Kanban',
    short: 'Organiza tus tareas y proyectos en un tablero Kanban que funciona en tu equipo, sin cuenta y sin subir nada a la nube. Compártelo cifrado con quien quieras y, si te apetece, deja que tu IA lo use también.',
    description: `Atalaya es un tablero Kanban para organizar tareas y proyectos sin que salgan de tu equipo. No pide cuenta, no tiene publicidad y no recoge estadísticas. Se abre en tu navegador o, si lo prefieres, en su propia ventana.

Mira cómo va todo
Pon las columnas que necesites y mueve las tarjetas entre ellas. Agrúpalas en épicas para ver cuánto falta, marca las que están bloqueadas y di cuáles dependen de otras. Lo terminado pasa a un archivo, donde lo puedes consultar.

Cambia sin miedo
Cada cambio queda en el historial, con su autor y su fecha. Deshaz los tuyos con Ctrl+Z y rehazlos con Ctrl+Y.

Comparte sin servidor
Basta con una carpeta que todos tengáis sincronizada, por ejemplo la de OneDrive. El tablero va cifrado y solo lo abre quien tenga tu invitación. Si dos personas cambian lo mismo a la vez, Atalaya guarda los dos valores y eliges tú.

Trabaja con tu IA, si quieres
Atalaya no incluye ninguna IA. Si ya usas una aplicación compatible con MCP, como Claude o GitHub Copilot, puedes conectarla para que consulte y cambie tus tableros. Viene desconectada: la conectas y la desconectas tú.

Añade solo lo que uses
Las extensiones incluidas suman horas de trabajo, pull requests de GitHub, Azure DevOps y más. Las activas en cada tablero y las quitas cuando quieras. Algunas necesitan programas que instalas aparte, y Atalaya te dice cuáles.

Para todo el mundo
Funciona con el ratón o solo con el teclado, en claro u oscuro, en español y en inglés.

Tus datos
Los tableros son ficheros de tu carpeta de usuario. Atalaya solo sale a internet para lo que tú actives. Al desinstalarla, tus tableros se quedan en la carpeta .atalaya de tu usuario: bórrala si no los quieres. Antes de desinstalar, desactiva el arranque con el equipo y desconecta tu IA en «Guía y ayuda».

Atalaya es software libre, con licencia MIT.`,
    features: [
      'Tableros privados o compartidos, con las columnas que quieras',
      'Épicas con su progreso, subtareas, dependencias, fechas de entrega y tarjetas bloqueadas o en pausa',
      'Historial de cada cambio, con deshacer, rehacer y volver a un momento anterior',
      'Resumen de lo que se hizo ayer, para copiarlo en tu reunión',
      'Tableros compartidos y cifrados por una carpeta sincronizada, sin servidor, con permisos para cada persona',
      'Aviso cuando dos personas cambian lo mismo, sin perder ninguno de los dos cambios',
      'Conexión opcional con tu aplicación de IA por MCP',
      'Horas de trabajo según tu jornada, con vacaciones y festivos',
      'Pull requests de GitHub y Azure DevOps en sus tarjetas',
      'Importa y exporta en Markdown o en JSON',
      'Se maneja entera con el teclado',
      'Tema claro y oscuro, en español y en inglés',
      'Sin cuenta, sin publicidad y sin estadísticas de uso',
    ],
    terms: ['kanban', 'tablero de tareas', 'gestor de tareas', 'gestión de proyectos', 'tareas pendientes', 'productividad', 'trabajo en equipo'],
  },
  en: {
    lang: 'inglés', name: 'Atalaya Kanban',
    short: 'Organise your tasks and projects in a Kanban board that runs on your computer, with no account and nothing uploaded to the cloud. Share it encrypted with whoever you want and, if you like, let your AI use it too.',
    description: `Atalaya is a Kanban board to organise tasks and projects without them leaving your computer. It asks for no account, shows no ads and collects no usage data. It opens in your browser or, if you prefer, in its own window.

See where everything stands
Set up the columns you need and move cards between them. Group cards into epics to see how much is left, mark the blocked ones and say which depend on others. Finished work goes to an archive, where you can look it up.

Change things without fear
Every change is kept in the history, with its author and date. Undo yours with Ctrl+Z and redo them with Ctrl+Y.

Share with no server
A folder you all have in sync is enough, such as one in OneDrive. The board is encrypted, and only people with your invitation can open it. If two people change the same thing at once, Atalaya keeps both values and you choose.

Work with your AI, if you want
Atalaya does not include any AI. If you already use an app that supports MCP, such as Claude or GitHub Copilot, you can connect it to read and change your boards. It comes disconnected: you connect it and disconnect it.

Add only what you use
The included extensions add working hours, GitHub pull requests, Azure DevOps and more. Turn them on board by board and remove them whenever you like. Some need programs that you install separately, and Atalaya tells you which.

For everyone
It works with a mouse or only the keyboard, light or dark, in English and Spanish.

Your data
Boards are files in your user folder. Atalaya only goes to the internet for what you turn on. When you uninstall it, your boards stay in the .atalaya folder of your user: delete it if you do not want them. Before uninstalling, turn off the start with the computer and disconnect your AI in "Guide and help".

Atalaya is open source, under the MIT license.`,
    features: [
      'Private or shared boards, with the columns you want',
      'Epics with their progress, subtasks, dependencies, due dates and blocked or paused cards',
      'A history of every change, with undo, redo and going back to an earlier moment',
      'A summary of what was done yesterday, to copy into your meeting',
      'Shared, encrypted boards through a synced folder, with no server and with permissions for each person',
      'A warning when two people change the same thing, without losing either change',
      'Optional connection with your AI app through MCP',
      'Working hours based on your workday, with vacations and holidays',
      'GitHub and Azure DevOps pull requests on their cards',
      'Import and export as Markdown or JSON',
      'Works entirely with the keyboard',
      'Light and dark themes, in English and Spanish',
      'No account, no ads and no usage data collected',
    ],
    terms: ['kanban', 'task board', 'task manager', 'project management', 'to-do list', 'productivity', 'teamwork'],
  },
};

// Lo que se rellena una vez, igual para los dos idiomas. Lo leen personas de Microsoft: va en inglés.
const SUBMISSION = {
  privacy: `${WEB}en/privacy.html`,
  website: WEB,
  support: 'https://github.com/Victor-Hndz/Atalaya/issues',
  license: 'https://github.com/Victor-Hndz/Atalaya/blob/main/LICENSE',
  copyright: '© 2026 Víctor Hernández',
  runFullTrust: "Atalaya is a packaged Win32 desktop app built on Node.js. It needs runFullTrust to run node.exe, which starts a web server that only listens on 127.0.0.1 and opens its page in the browser. It reads and writes the user's boards, in .atalaya in their profile or in a folder they choose. Only if the user asks, it adds its entry to an AI app's settings, starts with the computer, or runs git, gh, az or docker if installed. It never asks for administrator rights and installs no drivers or services.",
  notes: `Thank you for reviewing Atalaya. No account, login or special hardware is needed.

HOW TO TEST
1. Open "Atalaya Kanban" from the Start menu. A console window may show for a moment. The app opens in the default browser at http://127.0.0.1:6431.
2. The welcome explains the app and offers a guided tour. You can close it at any time.
3. Press "New card" (or the N key), give it a title and save. Drag it to another column, or use its "..." menu.
4. "History", in the side menu, shows every change. Ctrl+Z undoes the last one.
5. To close the app: "Guide and help", tab "On your computer", "Close Atalaya". Closing the browser tab leaves it running in the background, so that it opens at once the next time.

GOOD TO KNOW
- The web server only accepts connections from this computer. Nothing is published on the network.
- Extensions are optional and are turned on board by board. The included ones are part of the package. The user can also add others from GitHub, a folder or a .zip file: Atalaya first shows what will be installed, who publishes it and that it is a program with the user's permissions, and does nothing until the user accepts. They add features to the board and do not change what the app is for (policies 10.1.5 and 10.2.2).
- The app contains no generative AI and calls no AI service. The user can connect an AI app they already have, which then reads and changes the boards through a local connection (MCP).
- Shared boards go through a folder that the user chooses and syncs on their own. They are encrypted, only people with the invitation can open them, and there is no public content.
- Uninstalling keeps the user's boards, in the .atalaya folder of their user profile. The start with the computer and the entry of the AI app, if the user turned them on, are removed from "Guide and help" before uninstalling. The Store description says so.`,
};

// Lo que se elige en cada pantalla de Partner Center, en su orden, con el porqué de lo que no es evidente. Lo lee quien publica.
/** @type {Record<string, [string, string][]>} */
const CHOICES = {
  'Precios y disponibilidad': [
    ['Mercados', 'Todos, como viene.'],
    ['Visibilidad', 'Disponible y visible en la Store, como viene.'],
    ['Programación', 'Lo antes posible, como viene.'],
    ['Precio base', 'Gratis.'],
    ['Prueba gratuita', 'Ninguna.'],
  ],
  Propiedades: [
    ['Categoría', 'Productividad.'],
    ['Categoría secundaria', 'Empresa y, si pide subcategoría, la de gestión de proyectos (Project management).'],
    ['¿Accede a información personal, la recopila o la transmite?', 'Sí. Guarda el nombre de la persona y sus tableros en su equipo, y a un programa de escritorio la Store le exige siempre la política de privacidad.'],
    ['Teléfono y dirección', 'Opcional en una cuenta individual. No hace falta.'],
    ['Permite hacer compras', 'Sin marcar.'],
    ['Se ha probado que cumple las directrices de accesibilidad', 'Marcado: probado a mano el 23-12-2026 con Narrador, la Lupa, el teclado en pantalla, el contraste alto, la escala al 200 % y solo el teclado. Si la página cambia mucho, hay que repetirlo.'],
    ['Instalar en otras unidades', 'Marcado, como viene.'],
    ['Copias de seguridad automáticas en OneDrive', 'Como viene. Los tableros están en la carpeta del usuario, no en los datos de la aplicación.'],
    ['Entrada de lápiz', 'Sin marcar.'],
    ['Incorpora IA generativa', 'Sin marcar: Atalaya no lleva ninguna IA ni llama a ninguna. La conecta la persona, con su propia aplicación. Se explica en las notas.'],
    ['Requisitos del sistema', 'Nada obligatorio.'],
  ],
  'Clasificación por edades': [
    ['Categoría', 'La de utilidades, productividad, comunicación u otras. No es un juego, ni una red social, ni un navegador.'],
    ['Violencia, miedo, sexo, lenguaje malsonante, drogas, apuestas', 'No, en todas.'],
    ['¿Los usuarios pueden comunicarse o intercambiar contenido?', 'Sí: un tablero se puede compartir con las personas que se inviten. No hay nada público ni gente desconocida.'],
    ['¿Comparte la ubicación?', 'No.'],
    ['¿Se pueden comprar bienes digitales?', 'No.'],
    ['¿Da acceso sin límites a internet?', 'No.'],
  ],
  Paquetes: [
    ['Fichero', 'El .msix del artefacto «store» de la publicación. No el que se crea en este equipo.'],
    ['Familias de dispositivos', 'Solo Windows de escritorio.'],
    ['Idiomas de la ficha', 'Al subir el paquete salen «Spanish» y «English», sin país. Son los que hay que rellenar.'],
  ],
  'Opciones de envío': [
    ['Publicación', '«No publicar hasta que seleccione Publicar ahora». Así la web y el anuncio salen a la vez que la Store.'],
  ],
};

/** @typedef {{ name: string, es: string, en: string, theme?: string, wide?: boolean, steps: string }} Shot  steps: cómo se llega, como en dev/screens.js. wide: la ventana grande, para que quepa el tablero. */
/** @type {Shot[]} */
const SHOTS = [
  { name: 'tablero', es: 'Todo el proyecto de un vistazo, con las tarjetas agrupadas por épica.', en: 'The whole project at a glance, with cards grouped by epic.', wide: true, steps: "prefs.groupBy = { '*': 'epic' }; render();" },
  { name: 'tarjeta', es: 'Cada tarjeta reúne lo que hace falta: responsables, prioridad, dependencias y comprobaciones.', en: 'Each card has all you need: owners, priority, dependencies and checks.', steps: "await openCard('T-5');" },
  { name: 'oscuro', es: 'También en oscuro. Las tarjetas bloqueadas dicen por qué.', en: 'In dark too. Blocked cards say why.', theme: 'dark', wide: true, steps: "prefs.groupBy = { '*': '' }; render();" },
  { name: 'compartido', es: 'Comparte un tablero cifrado por una carpeta sincronizada, sin servidor.', en: 'Share an encrypted board through a synced folder, with no server.', wide: true,
    steps: `const real = api; api = async (method, url, body) => (url.endsWith('/invite') ? { code: 'x' } : real(method, url, body)); board.mode = 'shared';
      views.share = { shared: true, online: true, folder: 'C:/Users/Ana/OneDrive/Atalaya', epic: '', node: 'ana-pc', entries: 48, recent: {}, encrypted: true, private: [], presence: [{ by: 'luis', name: 'Luis', node: 'luis-pc', color: '#c2410c', card: 'T-5', field: '' }, { by: 'eva', name: 'Eva', node: 'eva-pc', color: '#15803d', card: '', field: '' }] };
      render(); [...document.querySelectorAll('#extHeader button')].at(-1).click(); await w(200); for (const d of document.querySelectorAll('#viewBody details')) d.open = d === document.querySelector('#viewBody details');` },
  { name: 'historial', es: 'Todos los cambios quedan guardados, y los tuyos se pueden deshacer.', en: 'Every change is kept, and you can undo yours.', steps: 'await openHistory();' },
  { name: 'horas', es: 'Con la extensión de horas, sabes cuánto tiempo ha llevado cada tarjeta.', en: 'With the hours extension, you know how long each card took.', wide: true, steps: "await openRecap(); $('recap-recapLastWeek').click(); await w(300);" },
  { name: 'ia', es: 'Si quieres, conecta tu IA con un botón y desconéctala cuando te apetezca.', en: 'If you want, connect your AI with one button and disconnect it whenever you like.', steps: `await openGuide('ai'); for (const c of guideSetup.ai.clients) Object.assign(c, { file: c.file.replace(/^.*?home(?=[\\\\/])/, 'C:\\\\Users\\\\Ana'), detected: true });
      guideSetup.ai.clients[1].state = 'connected'; renderGuide();` },
  { name: 'extensiones', es: 'Añade solo lo que uses, tablero a tablero.', en: 'Add only what you use, board by board.', steps: "openExtensions('hours');" },
];

// El tablero de las capturas: nadie necesita saber de programación para entenderlo. Cada texto, en español y en inglés.
/** @param {string} lang @param {Date} [now] */
function sampleBoard(lang, now = new Date()) {
  const t = (/** @type {string} */ both) => both.split(' | ')[lang === 'es' ? 0 : 1];
  // Los pasos de lo terminado son de la semana pasada, para el resumen de horas; lo que está en curso empezó ayer, para que no se pase de lo estimado.
  const at = (/** @type {number} */ day, /** @type {number} */ hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - 7 + day, hour).toISOString();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 9).toISOString();
  const checks = ['Presupuesto aprobado | Budget approved', 'Revisado | Reviewed', 'Fotos hechas | Photos taken'].map(t);
  /** @type {[string, string, string, Record<string, any>?][]} */
  const cards = [
    ['todo', 'E-1', 'Elegir las lámparas del salón | Choose the lamps for the dining room', { size: 'S', owners: ['eva'], type: 0 }],
    ['todo', 'E-2', 'Menú del día de la primera semana | Set menu for the first week', { size: 'M', owners: ['luis'], type: 0, priority: 'high' }],
    ['todo', 'E-3', 'Invitaciones para el barrio | Invitations for the neighbourhood', { size: 'S', owners: ['eva', 'ana'], type: 0, dependsOn: ['T-8'] }],
    ['todo', 'E-3', 'Música para la inauguración | Music for the opening', { size: 'S', owners: ['luis'], type: 2, priority: 'low' }],
    ['doing', 'E-1', 'Montar la barra | Build the counter', { size: 'L', owners: ['ana', 'luis'], type: 0, priority: 'high', dependsOn: ['T-10'], ok: 2, since: yesterday,
      description: 'Barra de roble de 4 metros, con enchufes por dentro.\n\n- Medir otra vez antes de cortar.\n- Dejar sitio para la cafetera y el molinillo. | A 4-metre oak counter, with sockets on the inside.\n\n- Measure again before cutting.\n- Leave room for the coffee machine and the grinder.' }],
    ['doing', 'E-2', 'Probar tres cafés de tueste local | Taste three locally roasted coffees', { size: 'L', owners: ['ana'], type: 2, ok: 1, since: yesterday }],
    ['doing', 'E-1', 'Licencia de la terraza | Licence for the terrace', { size: 'L', owners: ['ana'], type: 0, blocked: 'El ayuntamiento responde el lunes | The council answers on Monday', since: yesterday }],
    ['review', 'E-3', 'Cartel de la fachada | Sign for the front', { size: 'M', owners: ['eva'], type: 0, ok: 2, steps: [['doing', 0, 11], ['review', 0, 17]] }],
    ['review', 'E-2', 'Carta de desayunos | Breakfast menu', { size: 'M', owners: ['luis', 'eva'], type: 0, ok: 2, steps: [['doing', 2, 9], ['review', 2, 15]] }],
    ['done', 'E-1', 'Instalación eléctrica | Electrical wiring', { size: 'L', owners: ['luis'], type: 0, ok: 3, steps: [['doing', 0, 8], ['done', 1, 14]] }],
    ['done', 'E-1', 'Pintar las paredes | Paint the walls', { size: 'M', owners: ['ana', 'eva'], type: 0, ok: 3, steps: [['doing', 3, 9], ['done', 3, 17]] }],
    ['done', 'E-2', 'La nevera hace ruido | The fridge is noisy', { size: 'S', owners: ['ana'], type: 1, ok: 1, steps: [['doing', 4, 9], ['done', 4, 11]] }],
  ];
  return {
    id: 'ficha', title: t('Abrir la cafetería | Opening the café'), mode: 'private', next: { T: cards.length + 1, E: 4 },
    columns: [['todo', 'Pendiente | To do', 'todo', '#8a94a6'], ['doing', 'En curso | Doing', 'doing', '#2f6fde'], ['review', 'En revisión | In review', 'review', '#d98a1c'], ['done', 'Hecho | Done', 'done', '#2e9d5b']].map(([id, name, role, color]) => ({ id, name: t(name), role, color })),
    catalogs: { types: ['tarea | task', 'avería | fault', 'idea | idea'].map(t), sizes: [{ id: 'S', hours: 2 }, { id: 'M', hours: 8 }, { id: 'L', hours: 24 }], validations: checks },
    people: { ana: { name: 'Ana', color: '#2f6fde' }, luis: { name: 'Luis', color: '#c2410c' }, eva: { name: 'Eva', color: '#15803d' } },
    epics: [['E-1', 'El local | The premises', '#7c3aed'], ['E-2', 'La carta | The menu', '#0891b2'], ['E-3', 'La inauguración | Opening day', '#be185d']].map(([id, title, color]) => ({ id, title: t(title), color, description: '', groups: [], completed: false, archived: false })),
    extensions: { hours: {}, share: {} },
    cards: cards.map(([column, epic, title, { size, type, ok, steps = [], since = '', blocked = '', description = '', ...rest } = {}], i) => ({
      id: `T-${i + 1}`, title: t(title), column, order: i + 1, epic, size, estimateH: { S: 2, M: 8, L: 24 }[/** @type {'S' | 'M' | 'L'} */ (size)], type: t(['tarea | task', 'avería | fault', 'idea | idea'][type]), creator: 'ana', version: 1,
      ...(blocked ? { blocked: t(blocked) } : {}), ...(description ? { description: t(description) } : {}),
      ...(ok ? { validations: checks.map((name, n) => ({ name, ok: n < ok })) } : {}),
      steps: since ? [{ column, at: since }] : steps.map(([to, day, hour]) => ({ column: to, at: at(day, hour) })), ...(column === 'done' ? { doneAt: at(steps.at(-1)[1], steps.at(-1)[2]) } : {}), ...rest,
    })),
  };
}

// El historial de sus tarjetas, según sus pasos: el resumen sale de él.
/** @param {ReturnType<typeof sampleBoard>} board */
const historyOf = (board) => board.cards.flatMap((card) => card.steps.map((step, i) => {
  const at = (/** @type {string} */ column) => ({ ...card, column, updatedAt: step.at, updatedBy: card.owners[0] });
  return { id: `${card.id}-${i}`, at: step.at, by: card.owners[0], changes: [{ kind: 'card', id: card.id, before: at(card.steps[i - 1]?.column ?? 'todo'), after: at(step.column) }] };
})).sort((a, b) => (a.at < b.at ? -1 : 1));

module.exports = { historyOf, LIMITS, LISTINGS, SUBMISSION, CHOICES, SHOTS, sampleBoard };
