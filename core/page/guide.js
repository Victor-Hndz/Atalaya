'use strict';
// Guía de la página: bienvenida, este equipo y conexión con las IA, y el tour guiado. También la sección de extensiones: lista y
// ficha de cada una, con lo que aporte su page.js (gancho guide) si está activa. Se carga antes que el código de index.html, del que usa sus funciones ($, el,
// button, t, api…); aquí solo hay textos y funciones.
const GUIDE_TEXTS = {
  es: {
    guide: 'Guía y ayuda', gWelcome: 'Bienvenida', gComputer: 'En tu equipo', gAi: 'Conectar una IA', gNext: 'Siguiente', gBack: 'Atrás', gStart: 'Empezar a usarla', gTour: 'Hacer el tour',
    gLead: 'Atalaya es tu tablero de tareas. Apunta lo que tienes que hacer en tarjetas y muévelas de columna según avances.',
    gFact1: 'Cada proyecto puede tener su tablero. Dentro, las tareas grandes se agrupan en épicas.',
    gFact2: 'Tus tableros se guardan en este equipo. Nada sale a internet si tú no lo activas.', gPrivacy: 'Privacidad',
    gFact3: 'Cada cambio queda en el historial y se puede deshacer con [[Ctrl+Z]].',
    gAbout: 'Sobre ti', gAboutHelp: 'Se guarda solo. Puedes cambiarlo cuando quieras en tu nombre, abajo a la izquierda.', gTheme: 'Aspecto', gThemeAuto: 'Como el sistema', gThemeLight: 'Claro', gThemeDark: 'Oscuro',
    gExtLead: 'Atalaya viene sencilla. Las extensiones le añaden funciones: activa solo las que necesites. Van por tablero y se pueden quitar cuando quieras.',
    xOpen: 'Ver las extensiones', xLead: 'Añaden funciones a Atalaya. Se instalan en este equipo y se activan tablero a tablero.',
    pBoards: 'Usado en {0} de tus tableros', xHere: 'Activa en este tablero', xNotHere: 'No activa en este tablero', xInstalled: 'Instalada en este equipo', xBoards: 'Activa en {0} de tus tableros', xBroken: 'No funciona',
    xTurnOn: 'Activar en este tablero', xTurnOff: 'Quitar de este tablero', xBy: 'De {0}', xVersion: 'Versión {0}', xBundled: 'Viene con Atalaya', xPackage: 'Del paquete «{0}»', xPrivate: 'Privada', xPrivateHelp: 'No viene de un repositorio público. Su nombre, sus ajustes y sus datos se quedan en este equipo al compartir un tablero, salvo que elijas lo contrario.',
    pkg: 'Paquete', pPrivate: 'Privado', pInstalledHere: 'Instalado en este equipo', pLead: 'Un paquete reúne extensiones, columnas y ajustes ya preparados para una forma de trabajar.', pBrings: 'Qué trae', pColumns: 'Columnas: {0}', pTypes: 'Tipos de tarea: {0}', pSizes: 'Tallas: {0}', pValidations: 'Validaciones: {0}', pExtensions: 'Extensiones activadas: {0}',
    pNew: 'Crear un tablero con él', pAdd: 'Añadirlo a este tablero', pPlan: 'Añadir «{0}» a «{1}»', pAdds: 'Se añade', pKeeps: 'Choca y se queda como lo tienes', pStops: 'No se puede añadir todavía', pNothing: 'Este tablero ya tiene todo lo que trae.', pOnlyAdds: 'Solo añade: nada de lo que hay en el tablero se borra ni se cambia. Se puede deshacer.', pShared: 'Este tablero es compartido: el cambio les llega a los demás, que necesitan tener también estas extensiones.', pDone: '«{0}» añadido al tablero', pOk: 'Añadir', pRemoveText: 'Se van también sus extensiones. Los tableros que creaste con él se quedan como están.',
    plan: {
      column: 'Columna «{0}»', types: 'Tipo de tarea «{0}»', validations: 'Validación «{0}»', sizes: 'Talla «{0}»', extension: 'Extensión «{0}», activada', setting: 'Ajuste «{1}» de «{0}»', data: 'Datos iniciales de «{0}»',
      keep_role: 'La columna «{0}» no tiene el rol «{2}»', keep_sizes: 'Talla «{0}»: sigue con {1} h, no {2} h', keep_setting: 'Ajuste «{3}» de «{0}»: sigue con {1}, no {2}', keep_data: 'Los datos de «{0}»',
    },
    xFor: 'Para quién', xNeeds: 'Qué necesita', xNothing: 'Nada más: se activa y funciona.', xProgram: 'El programa «{0}»', xFound: 'lo tienes', xMissing: 'no está en este equipo',
    xTouches: 'Qué toca', xTouchesHint: 'Sale de leer su código sin ejecutarlo: es una pista, no una garantía.', xTouchesRights: 'Una extensión tiene tus mismos permisos en el equipo.', xTouchesNew: 'Nuevo ·', xTouchesCare: 'Ojo:',
    xNoCode: 'No lleva código.', xOnlyPage: 'Solo cambia la página de Atalaya.', xOnlyServer: 'Trabaja dentro de Atalaya: no se ve que ejecute programas, salga a internet ni lea otros ficheros.',
    xPrograms: 'Ejecuta programas: {0}.', xSites: 'Se conecta a internet: {0}.', xFolders: 'Lee o escribe ficheros: {0}.',
    xProgramsHid: 'ejecuta programas que no declara: {0}.', xSitesHid: 'se conecta a sitios que no declara: {0}.', xProgramsMute: 'ejecuta programas y no dice cuáles.', xSitesMute: 'se conecta a internet y no dice a dónde.', xFoldersMute: 'lee o escribe ficheros y no dice cuáles.', xHidden: 'tiene código que no se puede seguir sin ejecutarlo: {0}.',
    xHow: 'Cómo se usa', xNoHow: 'Quien la hizo no ha escrito cómo se usa.', xDeprecated: 'Obsoleta: {0}', xIncompatible: 'No funciona con esta versión de Atalaya ({1}): necesita {0}.', xProblem: 'No se ha podido cargar: {0}',
    xSettings: 'Ajustes en este tablero', xAdvanced: 'Avanzado', xJson: 'Todos sus ajustes, en JSON', xSave: 'Guardar los ajustes', xSaved: 'Ajustes guardados', xListHelp: 'Separados por comas.',
    xChanged: 'Los ajustes de esta extensión han cambiado mientras escribías. Si guardas, solo se cambia lo que has escrito tú.', xGone: 'Han quitado esta extensión del tablero mientras escribías: ya no hay ajustes que guardar.', xDiscard: 'Descartar lo escrito',
    xBadJson: 'El JSON no es válido: {0}',
    xBoardLine: 'Activas en este tablero: {0}.', xNone: 'Ninguna extensión activa en este tablero.', gExtNeeds: 'Antes hace falta: {0}', gNeedExt: 'activar «{0}»', gNeedRole: 'una columna con el rol «{0}»',
    gOnlyMe: 'Solo para mí: lo veo yo y no cambia las tarjetas', gForAll: 'Para todos: enlaza, mueve y bloquea tarjetas', gOnTitle: 'Activar «{0}» en un tablero compartido', gOnText: 'Elige si lo que haga en las tarjetas llega a todos. Puedes cambiarlo después en sus ajustes.',
    gExtOff: 'Quitarla', gExtOffTitle: '¿Quitar «{0}» de este tablero?', gExtOffText: 'Se pierde su configuración en este tablero. Las tarjetas no se borran.',
    gComputerLead: 'Cómo se abre Atalaya en este equipo, dónde están tus datos y cómo se actualiza.',
    gDesktop: 'Acceso directo en el escritorio', gDesktopHelp: 'Un icono de Atalaya. Al hacer doble clic se pone en marcha, si no lo estaba, y se abre en el navegador.', gCreate: 'Crear acceso directo', gCreated: 'Acceso directo creado',
    gWindow: 'En su propia ventana', gWindowHelp: 'Atalaya se abre como un programa más, sin pestañas ni barra de direcciones. Usa Edge o Chrome, que ya tienes, y se nota la próxima vez que la abras.', gWindowOn: 'Abrir Atalaya en su propia ventana',
    gStartup: 'Abrir al encender el equipo', gMenu: 'En el menú de aplicaciones', gMenuHelp: 'Un icono de Atalaya entre tus programas. Al abrirlo se pone en marcha, si no lo estaba, y se abre en el navegador.', gStartupHelp: 'Atalaya arranca sola cuando entras en tu usuario, sin abrir ninguna ventana. Así tu IA la encuentra siempre en marcha.', gActivate: 'Activar', gActivated: 'Activado',
    gRemove: 'Quitar', gOldIcon: 'Tiene el logo anterior', gNewIcon: 'Poner el nuevo', gOther: 'Abre la Atalaya de otra carpeta', gUseThis: 'Que abra esta', gMove: 'Si mueves la carpeta de Atalaya a otro sitio, ábrela desde allí, vuelve aquí y pulsa «Que abra esta».',
    gData: 'Tus datos', gDataHelp: 'Están en {0}, aparte de la carpeta de Atalaya: puedes cambiarla por una versión nueva sin perder nada.', gCopyPath: 'Copiar la ruta', gCopies: 'Guardar una copia al día de los tableros que cambien: las 7 últimas, en «backups»',
    gInstall: 'Instalar otra', gInstallHelp: 'Sirve para extensiones y para paquetes. Verás qué es y de quién antes de que se instale nada.', gInstallOnly: 'Pega la dirección de una del catálogo. Se instala la versión que alguien ha revisado, y verás qué es y de quién antes.', gOthers: 'Permitir otras extensiones', gOthersHelp: 'Para instalar las de cualquier repositorio, una carpeta o un .zip, como las de tu empresa. No las ha revisado nadie.', gOthersTitle: '¿Permitir otras extensiones?', gOthersText: 'Podrás instalar extensiones que no ha revisado nadie. Una extensión es un programa: puede leer y cambiar tus tableros y los ficheros de tu usuario. Antes de instalar cada una verás de quién es y qué toca.', gOthersOk: 'Permitirlas', gReviewed: 'Está en el catálogo, y alguien ha revisado esta misma versión.', gNotReviewed: 'Esta versión no la ha revisado nadie.', gInstallFile: 'Elegir un fichero .zip', gInstallDrop: 'O suéltalo aquí', gInstallOr: 'O desde GitHub o una carpeta', gInstallNotZip: 'Elige un fichero .zip', gInstallBig: 'El fichero pasa de 20 MB', gInstallPath: 'Para copiar una ruta en Windows: clic derecho en la carpeta o el .zip y «Copiar como ruta de acceso».', gInstallPrivate: 'Un repositorio privado se lee con tu sesión de «gh», si la tienes. Atalaya no guarda ninguna clave.', gInstallList: 'Ver las publicadas', gInstallUrl: 'Dirección en GitHub o ruta', gInstallLook: 'Ver qué es', gInstallTitle: '¿Instalar «{0}»?', gInstallAgain: '¿Actualizar «{0}»?',
    gInstallText: 'De {0}, versión {1}, {2}.', gCommit: 'commit {0}', gPrint: 'huella {0}', gInstallBrings: 'Trae estas extensiones: {0}.', gInstallTrust: 'Una extensión es un programa: puede leer y cambiar tus tableros y los ficheros de tu usuario. Sigue solo si te fías de quien la publica.', gInstallOther: 'Sustituye a la que tienes, que es de {0}.', gSigned: 'Firmada con la clave {0}.', gSignedSame: 'Firmada con la misma clave que la que tienes.', gPublisher: 'Cuidado: la que tienes la publicó otra persona. Puede haber cambiado de manos o que alguien se haga pasar por ella. Pregunta a quien te la dio antes de seguir.', xKey: 'Firma {0}',
    gInstallOk: 'Instalar', gInstalled: '«{0}» está instalada: actívala aquí cuando quieras.', pInstalled: '«{0}» está instalado: crea un tablero con él o añádelo a este.', gUpToDateExt: 'Ya tienes lo último de «{0}».', gFrom: 'De {0} · {1}', gFromFolder: 'Puesta a mano en la carpeta de extensiones', gExtUpdate: 'Buscar cambios', gExtRemove: 'Desinstalar', gExtRemoveTitle: '¿Desinstalar «{0}»?', gExtRemoveText: 'Lo que haya guardado en tus tableros se conserva, por si la instalas otra vez.',
    gUpdates: 'Actualizaciones', gUpdatesHelp: 'Si quieres, una vez al día pregunta a GitHub cuál es la última versión. No envía nada tuyo.', gUpdatesMode: 'Versiones nuevas', gUpdatesOff: 'No buscarlas', gUpdatesNotify: 'Avisarme', gUpdatesAuto: 'Instalarlas solas, con Atalaya cerrada en el navegador',
    gUpdatesCheck: 'Buscar ahora', gUpdatesNow: 'Actualizar ahora', gUpdatesWait: 'Actualizando: la página se recargará sola…', gUpdatesNews: 'Verla en GitHub', gNews: 'Novedades de esta versión', gNewsTitle: 'Novedades de la {0}', gNewsAll: 'Las de todas las versiones',
    dTitle: 'Diagnóstico', dHelp: 'Revisa tus datos, la versión, las extensiones, los programas que necesitan y la conexión con las IA, y te dice qué hacer. No cambia nada.', dRun: 'Revisar ahora', dOk: 'Bien', dWarn: 'Atención', dBad: 'Falla', dNone: 'Todo está bien.', dSome: 'Cosas por mirar: {0}.',
    dReport: 'Informe para avisar de un fallo', dReportHelp: 'Cópialo al avisar de un fallo. No lleva títulos de tarjetas ni de tableros, ni rutas, ni tu nombre, ni las extensiones privadas.', dCopy: 'Copiar el informe',
    dBoard: 'El tablero «{0}» no se puede leer: su fichero está estropeado. Atalaya puede recuperarlo con su última copia y su historial.', dRecover: 'Recuperar el tablero', dRecovered: 'Tablero recuperado: {0}. El fichero estropeado queda aparte, en la carpeta «deleted» de tus datos.', dBoardAlone: 'No se puede leer el tablero «{0}» y no tiene ninguna copia aquí. Si guardaste tú una, cierra Atalaya y ponla en el lugar de {1}. No lo borres: quizá se pueda arreglar.', dHistory: 'En el historial de «{0}» no se pueden leer estas líneas: {1}, seguramente por un corte de luz. Se saltan: el tablero está bien y no tienes que hacer nada.',
    dData: 'Tus datos se leen y se escriben bien. Tableros: {0}; tarjetas: {1}.', dDataLocked: 'No se puede escribir en la carpeta de tus datos: mira sus permisos, o si otro programa la tiene bloqueada. Hasta entonces no se guarda nada.', dDataSpace: 'Quedan {0} MB libres en el disco de tus datos: libera espacio.',
    dDisk: 'El disco de tus datos va cifrado.', dDiskUnknown: 'No se puede saber si el disco de tus datos va cifrado. Compruébalo en los ajustes de tu equipo: Atalaya guarda los tableros sin cifrar.',
    dDiskWindows: 'El disco de tus datos no va cifrado o su protección está en pausa: quien se lleve el equipo puede leer tus tableros. Escribe en Inicio «Administrar BitLocker» o «Cifrado de dispositivo» y actívalo. Guarda la clave de recuperación fuera del equipo: sin ella puedes perderlo todo.',
    dDiskMac: 'El disco de tus datos no va cifrado: quien se lleve el equipo puede leer tus tableros. Activa FileVault en Ajustes del Sistema, «Privacidad y seguridad». Guarda la clave de recuperación fuera del equipo: sin ella puedes perderlo todo.',
    dDiskLinux: 'El disco de tus datos no parece cifrado: quien se lleve el equipo puede leer tus tableros. Lo normal es cifrarlo (LUKS) al instalar el sistema. Si lo haces, haz antes una copia y guarda la clave fuera del equipo: sin ella puedes perderlo todo.',
    dKeys: 'Las claves de tus tableros compartidos están protegidas con tu cuenta del equipo: copiar la carpeta de datos no basta para usarlas.', dKeysPlain: 'Este equipo no tiene dónde proteger las claves de tus tableros compartidos: quien copie la carpeta de datos se las lleva.', dKeysClosed: 'Las claves de tus tableros compartidos no se pueden abrir con esta cuenta, como pasa al cambiar de equipo o al reinstalarlo. Tus tableros siguen aquí: para volver a sincronizar cada uno, ábrelo, entra en «Compartido» y pega su invitación.',
    dVersionStore: 'Tienes la versión {0}. Microsoft Store la actualiza.', dVersion: 'Tienes la última versión, la {0}.', dVersionUnknown: 'Tienes la versión {0}. No se ha mirado si hay otra: puedes hacerlo en «Actualizaciones».', dVersionOld: 'Tienes la {0} y ya está la {1}: actualiza en «Actualizaciones».', dUpdateError: 'La última vez no se pudo actualizar: {0}.',
    dExt: 'Las extensiones funcionan. Disponibles: {0}.', dExtBroken: '«{0}» no funciona: {1}. Busca una versión nueva o desinstálala en «Extensiones».', dExtOld: '«{0}» está obsoleta: su ficha, en «Extensiones», dice qué usar.', dExtMissing: 'Un tablero usa «{0}», que no está en este equipo: instálala, o quítala en los ajustes del tablero.',
    dProgram: 'Falta «{0}», que necesita la extensión «{1}»: instálalo y vuelve a abrir Atalaya.', dPrograms: 'Están los programas que piden tus extensiones: {0}.', dAi: 'Conectada con: {0}.', dAiNone: 'No hay ninguna IA conectada. Es opcional: se hace en «Conectar una IA».', dAiOther: '{0} usa otra copia de Atalaya. Si no ves aquí lo que hace esa IA, es por eso: cámbiala a esta en «Conectar una IA».', dAiUnreadable: 'No se entiende el fichero de configuración de {0}: añade Atalaya a mano, desde «Conectar una IA».',
    dShortcut: 'Un acceso directo abre otra copia de Atalaya: puedes cambiarlo a esta en «En tu equipo».', dLookNews: 'Buscar extensiones nuevas', dNoNews: 'Ninguna tiene cambios.', dHasNews: '{0}: hay cambios (versión {1})', dNoAnswer: '{0}: no se ha podido mirar', gUpToDate: 'Tienes la última versión', gUpdatesGit: 'Esta copia es un clon del repositorio. Se actualiza en su carpeta con:', gUpdatesDocker: 'Se actualiza en la carpeta de compose.yaml con:', gUpdatesEnv: 'Este entorno se actualiza desde tu Atalaya de siempre, en «Entornos».', gUpdatesOther: 'Descárgala y cambia la carpeta de Atalaya por la nueva.', gUpdatesStore: 'Viene de Microsoft Store: Windows la actualiza solo.', gCopied: 'Copiado',
    uninstall: 'Desinstalar Atalaya', uninstallHelp: 'Quita la aplicación, sus accesos directos, el arranque con el equipo y la conexión con tu IA. Tus tableros se quedan guardados, salvo que elijas borrarlos también.',
    uninstallApp: 'Desinstalar', uninstallAll: 'Desinstalar y borrar mis datos', uninstallLinks: 'Se quitan los accesos directos, el arranque con el equipo y la conexión con tu IA.', uninstallCopies: 'También se borra la copia que Atalaya hizo de los ajustes de tu IA antes de cambiarlos, que puede llevar claves: {0}.',
    uninstallPortable: 'Se borra la carpeta {0}; si has guardado en ella algo tuyo, eso se queda.', uninstallStore: 'Después se abren los ajustes de Windows, para que termines allí.', uninstallOther: 'La carpeta {0} no se toca: bórrala tú si ya no la quieres.',
    uninstallKeep: 'Tus tableros se quedan en {0}: si vuelves a instalarla, estarán como ahora.', uninstallData: 'También se borran para siempre todos tus tableros ({0}) con su historial, las extensiones que has instalado y tus preferencias. No se puede deshacer: si quieres guardar algo, expórtalo antes.',
    uninstallShared: 'Lo que has compartido sigue en su carpeta para los demás.', uninstallWord: 'BORRAR', uninstallType: 'Para confirmarlo, escribe {0}, en mayúsculas.',
    uninstalledTitle: 'Atalaya está desinstalada', uninstalledKeep: 'Tus tableros siguen en {0}.', uninstalledData: 'Tus datos se han borrado.', uninstalledPortable: 'Ya puedes cerrar esta pestaña. Si dentro de dos minutos sigue ahí la carpeta {0}, cierra tu IA y bórrala a mano.',
    uninstalledStore: 'Falta un paso: en los ajustes de Windows que se han abierto, busca «Atalaya Kanban» y desinstálala.', uninstalledOther: 'Su carpeta sigue en {0}: bórrala si ya no la quieres.', uninstalledFailed: 'No se ha podido desconectar {0}: quita a mano «atalaya» de su configuración.', uninstalledKept: 'Los ajustes de tu IA no están o no se pueden leer, así que se queda su copia: {0}. Puede llevar claves: bórrala cuando no te haga falta.',
    lockedTitle: 'Falta la llave', lockedText: 'Para que nadie más llegue a tus tableros desde este equipo, Atalaya se abre con su acceso directo o con este botón. Solo hace falta una vez en cada navegador.', lockedOpen: 'Abrir Atalaya', lockedDone: 'Atalaya se ha abierto en otra pestaña. Puedes cerrar esta.', lockedDocker: 'Para que nadie más llegue a tus tableros desde este equipo, la primera vez se abre con una dirección especial. Ejecuta esta orden y abre la que escribe:',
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
    tour_board: ['Tus tableros', 'Aquí cambias de tablero. Ten uno por proyecto, o uno solo para todo. Al final de la lista, «Nuevo tablero» crea otro. El botón de arriba, o la tecla [[M]], oculta este menú.'],
    tour_columns: ['Las columnas', 'Cada columna es una fase: pendiente, en curso, hecho. Arrastra una tarjeta a otra columna cuando avance, o usa su menú «⋯» si prefieres no arrastrar. Con doble clic en el nombre de una columna lo cambias, y con «+» añades otra.'],
    tour_newCard: ['Crear una tarjeta', 'Una tarjeta es una tarea. Créala con este botón o con la tecla [[N]]. También puedes pasar el ratón por una columna y pulsar «＋ Añadir».'],
    tour_card: ['Dentro de una tarjeta', 'Basta con el título. Lo demás es opcional: prioridad, talla, fecha de entrega, propietarios, de qué otras tarjetas depende o por qué está bloqueada. Haz clic en cualquier tarjeta para abrirla.'],
    tour_epics: ['Las épicas', 'Una épica reúne las tarjetas de un objetivo grande y enseña cuánto llevas. Cuando todas están hechas, se completa y se archiva sola.'],
    tour_fixed: ['Sueltas y Archivo', '«Sueltas» son las tarjetas sin épica. En «Archivo» está lo terminado: nada se pierde y puedes restaurarlo.'],
    tour_filters: ['Buscar y filtrar', 'Busca con la tecla [[/]] y filtra por tipo, prioridad, etiqueta o persona. En «Vista» eliges cómo se agrupan las tarjetas y qué se oculta.'],
    tour_ext: ['Botones de las extensiones', 'Las extensiones que actives ponen aquí sus botones, por ejemplo para compartir el tablero o ver las horas.'],
    tour_undo: ['Deshacer sin miedo', 'Este botón, o [[Ctrl+Z]], deshace tu último cambio, y al señalarlo dice cuál es. Con [[Ctrl+Y]] lo rehaces. En «Historial» ves quién cambió qué y cuándo.'],
    tour_settings: ['Ajustes del tablero', 'Cambia el nombre, importa o exporta. En «Catálogos» defines tus tipos de tarea y tus tallas.'],
    tour_extensions: ['Extensiones', 'Añaden funciones, como compartir el tablero o contar horas. Aquí ves cuáles tienes, cómo se usan y las activas en este tablero.'],
    tour_me: ['Tu nombre y tu color', 'Así apareces en las tarjetas. Al lado cambias entre claro y oscuro, y debajo, el idioma.'],
    tour_guide: ['La guía, siempre a mano', 'Aquí vuelves a la bienvenida, al tour y a conectar tu IA. Eso es todo: crea tu primera tarjeta.'],
  },
  en: {
    guide: 'Guide and help', gWelcome: 'Welcome', gComputer: 'On your computer', gAi: 'Connect an AI', gNext: 'Next', gBack: 'Back', gStart: 'Start using it', gTour: 'Take the tour',
    gLead: 'Atalaya is your task board. Write what you have to do on cards and move them from column to column as you progress.',
    gFact1: 'Each project can have its own board. Inside, big goals are grouped in epics.',
    gFact2: 'Your boards are kept on this computer. Nothing goes out to the internet unless you turn it on.', gPrivacy: 'Privacy',
    gFact3: 'Every change is kept in the history and can be undone with [[Ctrl+Z]].',
    gAbout: 'About you', gAboutHelp: 'It is saved as you go. Change it any time from your name, at the bottom left.', gTheme: 'Look', gThemeAuto: 'Same as the system', gThemeLight: 'Light', gThemeDark: 'Dark',
    gExtLead: 'Atalaya starts simple. Extensions add features to it: enable only the ones you need. They are chosen per board and you can remove them at any time.',
    xOpen: 'See the extensions', xLead: 'They add features to Atalaya. They are installed on this computer and turned on board by board.',
    pBoards: 'Used in {0} of your boards', xHere: 'On in this board', xNotHere: 'Not on in this board', xInstalled: 'Installed on this computer', xBoards: 'On in {0} of your boards', xBroken: 'Does not work',
    xTurnOn: 'Turn on in this board', xTurnOff: 'Remove from this board', xBy: 'By {0}', xVersion: 'Version {0}', xBundled: 'Comes with Atalaya', xPackage: 'From the package "{0}"', xPrivate: 'Private', xPrivateHelp: 'It does not come from a public repository. Its name, settings and data stay on this computer when you share a board, unless you choose otherwise.',
    pkg: 'Package', pPrivate: 'Private', pInstalledHere: 'Installed on this computer', pLead: 'A package gathers extensions, columns and settings ready for a way of working.', pBrings: 'What it brings', pColumns: 'Columns: {0}', pTypes: 'Task types: {0}', pSizes: 'Sizes: {0}', pValidations: 'Validations: {0}', pExtensions: 'Extensions turned on: {0}',
    pNew: 'Make a board with it', pAdd: 'Add it to this board', pPlan: 'Add "{0}" to "{1}"', pAdds: 'It adds', pKeeps: 'It clashes and stays as you have it', pStops: 'It cannot be added yet', pNothing: 'This board already has everything it brings.', pOnlyAdds: 'It only adds: nothing on the board is deleted or changed. It can be undone.', pShared: 'This board is shared: the change reaches the others, who need these extensions too.', pDone: '"{0}" added to the board', pOk: 'Add', pRemoveText: 'Its extensions go with it. The boards you made with it stay as they are.',
    plan: {
      column: 'Column "{0}"', types: 'Task type "{0}"', validations: 'Validation "{0}"', sizes: 'Size "{0}"', extension: 'Extension "{0}", turned on', setting: 'Setting "{1}" of "{0}"', data: 'Initial data of "{0}"',
      keep_role: 'The column "{0}" does not have the role "{2}"', keep_sizes: 'Size "{0}": it stays at {1} h, not {2} h', keep_setting: 'Setting "{3}" of "{0}": it stays at {1}, not {2}', keep_data: 'The data of "{0}"',
    },
    xFor: 'Who it is for', xNeeds: 'What it needs', xNothing: 'Nothing else: turn it on and it works.', xProgram: 'The program "{0}"', xFound: 'you have it', xMissing: 'it is not on this computer',
    xTouches: 'What it touches', xTouchesHint: 'It comes from reading its code without running it: it is a hint, not a guarantee.', xTouchesRights: 'An extension has the same permissions as you on the computer.', xTouchesNew: 'New ·', xTouchesCare: 'Careful:',
    xNoCode: 'It has no code.', xOnlyPage: 'It only changes the page of Atalaya.', xOnlyServer: 'It works inside Atalaya: it is not seen to run programs, go to the internet or read other files.',
    xPrograms: 'It runs programs: {0}.', xSites: 'It connects to the internet: {0}.', xFolders: 'It reads or writes files: {0}.',
    xProgramsHid: 'it runs programs it does not declare: {0}.', xSitesHid: 'it connects to sites it does not declare: {0}.', xProgramsMute: 'it runs programs and does not say which.', xSitesMute: 'it connects to the internet and does not say where.', xFoldersMute: 'it reads or writes files and does not say which.', xHidden: 'it has code that cannot be followed without running it: {0}.',
    xHow: 'How to use it', xNoHow: 'Whoever made it has not written how to use it.', xDeprecated: 'Obsolete: {0}', xIncompatible: 'It does not work with this version of Atalaya ({1}): it needs {0}.', xProblem: 'It could not be loaded: {0}',
    xSettings: 'Settings in this board', xAdvanced: 'Advanced', xJson: 'All its settings, in JSON', xSave: 'Save the settings', xSaved: 'Settings saved', xListHelp: 'Separated by commas.',
    xChanged: 'The settings of this extension have changed while you were writing. If you save, only what you wrote changes.', xGone: 'This extension was taken off the board while you were writing: there are no settings left to save.', xDiscard: 'Discard what I wrote',
    xBadJson: 'The JSON is not valid: {0}',
    xBoardLine: 'On in this board: {0}.', xNone: 'No extension is on in this board.', gExtNeeds: 'First you need: {0}', gNeedExt: 'to enable "{0}"', gNeedRole: 'a column with the role "{0}"',
    gOnlyMe: 'Only for me: I see it and it does not change the cards', gForAll: 'For everyone: it links, moves and blocks cards', gOnTitle: 'Turn on "{0}" on a shared board', gOnText: 'Choose whether what it does on the cards reaches everyone. You can change it later in its settings.',
    gExtOff: 'Remove it', gExtOffTitle: 'Remove "{0}" from this board?', gExtOffText: 'Its settings on this board are lost. No card is deleted.',
    gComputerLead: 'How Atalaya opens on this computer, where your data is and how it is updated.',
    gDesktop: 'Desktop shortcut', gDesktopHelp: 'An Atalaya icon. A double click starts it, if it was not running, and opens it in the browser.', gCreate: 'Create shortcut', gCreated: 'Shortcut created',
    gWindow: 'In its own window', gWindowHelp: 'Atalaya opens like any other program, without tabs or an address bar. It uses Edge or Chrome, which you already have, and you will see it the next time you open Atalaya.', gWindowOn: 'Open Atalaya in its own window',
    gStartup: 'Open when the computer starts', gMenu: 'In the applications menu', gMenuHelp: 'An Atalaya icon among your programs. Opening it starts Atalaya, if it was not running, and opens it in the browser.', gStartupHelp: 'Atalaya starts when you sign in to your user, with no window. That way your AI always finds it running.', gActivate: 'Enable', gActivated: 'Enabled',
    gRemove: 'Remove', gOldIcon: 'It has the old logo', gNewIcon: 'Use the new one', gOther: 'Opens the Atalaya of another folder', gUseThis: 'Make it open this one', gMove: 'If you move the Atalaya folder somewhere else, open it from there, come back here and press "Make it open this one".',
    gData: 'Your data', gDataHelp: 'It is in {0}, apart from the Atalaya folder: you can replace that folder with a new version and lose nothing.', gCopyPath: 'Copy the path', gCopies: 'Keep one copy a day of the boards that change: the last 7, in "backups"',
    gInstall: 'Install another', gInstallHelp: 'It works for extensions and for packages. You will see what it is and whose before anything is installed.', gInstallOnly: 'Paste the address of one of the catalog. The version that somebody has reviewed is installed, and you will see what it is and whose before.', gOthers: 'Allow other extensions', gOthersHelp: 'To install those of any repository, a folder or a .zip, such as the ones of your company. Nobody has reviewed them.', gOthersTitle: 'Allow other extensions?', gOthersText: 'You will be able to install extensions that nobody has reviewed. An extension is a program: it can read and change your boards and the files of your user. Before installing each one you will see whose it is and what it touches.', gOthersOk: 'Allow them', gReviewed: 'It is in the catalog, and somebody has reviewed this very version.', gNotReviewed: 'Nobody has reviewed this version.', gInstallFile: 'Choose a .zip file', gInstallDrop: 'Or drop it here', gInstallOr: 'Or from GitHub or a folder', gInstallNotZip: 'Choose a .zip file', gInstallBig: 'The file is larger than 20 MB', gInstallPath: 'To copy a path in Windows: right click on the folder or the .zip and "Copy as path".', gInstallPrivate: 'A private repository is read with your session of "gh", if you have one. Atalaya keeps no key.', gInstallList: 'See the published ones', gInstallUrl: 'Address on GitHub or path', gInstallLook: 'See what it is', gInstallTitle: 'Install "{0}"?', gInstallAgain: 'Update "{0}"?',
    gInstallText: 'From {0}, version {1}, {2}.', gCommit: 'commit {0}', gPrint: 'fingerprint {0}', gInstallBrings: 'It brings these extensions: {0}.', gInstallTrust: 'An extension is a program: it can read and change your boards and the files of your user. Go on only if you trust whoever publishes it.', gInstallOther: 'It replaces the one you have, which is from {0}.', gSigned: 'Signed with the key {0}.', gSignedSame: 'Signed with the same key as the one you have.', gPublisher: 'Careful: the one you have was published by someone else. It may have changed hands, or someone may be posing as them. Ask whoever gave it to you before going on.', xKey: 'Signature {0}',
    gInstallOk: 'Install', gInstalled: '"{0}" is installed: turn it on here when you want.', pInstalled: '"{0}" is installed: make a board with it or add it to this one.', gUpToDateExt: 'You already have the latest of "{0}".', gFrom: 'From {0} · {1}', gFromFolder: 'Put by hand in the extensions folder', gExtUpdate: 'Look for changes', gExtRemove: 'Uninstall', gExtRemoveTitle: 'Uninstall "{0}"?', gExtRemoveText: 'What it has saved in your boards is kept, in case you install it again.',
    gUpdates: 'Updates', gUpdatesHelp: 'If you want, once a day it asks GitHub which is the latest version. It sends nothing of yours.', gUpdatesMode: 'New versions', gUpdatesOff: 'Do not look for them', gUpdatesNotify: 'Tell me', gUpdatesAuto: 'Install them on their own, while Atalaya is closed in the browser',
    gUpdatesCheck: 'Look now', gUpdatesNow: 'Update now', gUpdatesWait: 'Updating: the page will reload on its own…', gUpdatesNews: 'See it on GitHub', gNews: 'What is new in this version', gNewsTitle: 'What is new in {0}', gNewsAll: 'All the versions',
    dTitle: 'Check-up', dHelp: 'It looks at your data, the version, the extensions, the programs they need and the connection with AI apps, and tells you what to do. It changes nothing.', dRun: 'Check now', dOk: 'Fine', dWarn: 'Attention', dBad: 'Fails', dNone: 'Everything is fine.', dSome: 'Things to look at: {0}.',
    dReport: 'Report for telling us about a problem', dReportHelp: 'Copy it when you report a problem. It has no titles of cards or boards, no paths, no name of yours and no private extensions.', dCopy: 'Copy the report',
    dBoard: 'The board "{0}" cannot be read: its file is damaged. Atalaya can get it back with its last copy and its history.', dRecover: 'Get the board back', dRecovered: 'The board is back: {0}. The damaged file is kept apart, in the "deleted" folder of your data.', dBoardAlone: 'The board "{0}" cannot be read and has no copy here. If you kept one, close Atalaya and put it in the place of {1}. Do not delete that file: perhaps it can be mended.', dHistory: 'In the history of "{0}" these lines cannot be read: {1}, probably because of a power cut. They are skipped: the board is fine and you do not have to do anything.',
    dData: 'Your data is read and written well. Boards: {0}; cards: {1}.', dDataLocked: 'The folder of your data cannot be written: look at its permissions, or whether another program has it locked. Until then nothing is saved.', dDataSpace: '{0} MB are left on the disk of your data: free some space.',
    dDisk: 'The disk of your data is encrypted.', dDiskUnknown: 'It is not possible to know whether the disk of your data is encrypted. Check it in the settings of your computer: Atalaya keeps the boards unencrypted.',
    dDiskWindows: 'The disk of your data is not encrypted or its protection is paused: whoever takes the computer can read your boards. Type "Manage BitLocker" or "Device encryption" in Start and turn it on. Keep the recovery key somewhere other than this computer: without it you can lose everything.',
    dDiskMac: 'The disk of your data is not encrypted: whoever takes the computer can read your boards. Turn on FileVault in System Settings, "Privacy & Security". Keep the recovery key somewhere other than this computer: without it you can lose everything.',
    dDiskLinux: 'The disk of your data does not seem to be encrypted: whoever takes the computer can read your boards. It is usually encrypted (LUKS) when the system is installed. If you do it, make a copy first and keep the key somewhere other than this computer: without it you can lose everything.',
    dKeys: 'The keys of your shared boards are protected with your account of the computer: copying the data folder is not enough to use them.', dKeysPlain: 'This computer has nowhere to protect the keys of your shared boards: whoever copies the data folder takes them.', dKeysClosed: 'The keys of your shared boards cannot be opened with this account, as happens when you change computers or reinstall yours. Your boards are still here: to sync each one again, open it, go to "Shared" and paste its invitation.',
    dVersionStore: 'You have version {0}. Microsoft Store updates it.', dVersion: 'You have the latest version, {0}.', dVersionUnknown: 'You have version {0}. Nobody has looked for a newer one: you can, in "Updates".', dVersionOld: 'You have {0} and {1} is out: update in "Updates".', dUpdateError: 'The last update could not be done: {0}.',
    dExt: 'The extensions work. Available: {0}.', dExtBroken: '"{0}" does not work: {1}. Look for a newer version or uninstall it in "Extensions".', dExtOld: '"{0}" is obsolete: its page, in "Extensions", says what to use.', dExtMissing: 'A board uses "{0}", which is not on this computer: install it, or remove it in the board settings.',
    dProgram: '"{0}" is missing, and the extension "{1}" needs it: install it and open Atalaya again.', dPrograms: 'The programs your extensions ask for are here: {0}.', dAi: 'Connected with: {0}.', dAiNone: 'No AI is connected. It is optional: do it in "Connect an AI".', dAiOther: '{0} uses another copy of Atalaya. If you do not see here what that AI does, that is why: switch it to this one in "Connect an AI".', dAiUnreadable: 'The settings file of {0} cannot be understood: add Atalaya by hand, from "Connect an AI".',
    dShortcut: 'A shortcut opens another copy of Atalaya: you can switch it to this one in "On your computer".', dLookNews: 'Look for newer extensions', dNoNews: 'None has changes.', dHasNews: '{0}: there are changes (version {1})', dNoAnswer: '{0}: it could not be checked', gUpToDate: 'You have the latest version', gUpdatesGit: 'This copy is a clone of the repository. Update it in its folder with:', gUpdatesDocker: 'Update it in the folder of compose.yaml with:', gUpdatesEnv: 'This environment is updated from your usual Atalaya, in "Environments".', gUpdatesOther: 'Download it and replace the Atalaya folder with the new one.', gUpdatesStore: 'It comes from Microsoft Store: Windows updates it on its own.', gCopied: 'Copied',
    uninstall: 'Uninstall Atalaya', uninstallHelp: 'Removes the application, its shortcuts, the start with the computer and the connection with your AI. Your boards stay saved, unless you choose to delete them too.',
    uninstallApp: 'Uninstall', uninstallAll: 'Uninstall and delete my data', uninstallLinks: 'The shortcuts, the start with the computer and the connection with your AI are removed.', uninstallCopies: 'The copy Atalaya made of the settings of your AI before changing them, which may carry keys, is deleted too: {0}.',
    uninstallPortable: 'The folder {0} is deleted; if you saved something of yours in it, that stays.', uninstallStore: 'Then the Windows settings open, for you to finish there.', uninstallOther: 'The folder {0} is not touched: delete it yourself if you no longer want it.',
    uninstallKeep: 'Your boards stay in {0}: if you install it again, they will be as they are now.', uninstallData: 'All your boards ({0}) with their history, the extensions you installed and your preferences are also deleted for ever. It cannot be undone: if you want to keep something, export it first.',
    uninstallShared: 'What you shared is still in its folder for the others.', uninstallWord: 'DELETE', uninstallType: 'To confirm it, type {0}, in capitals.',
    uninstalledTitle: 'Atalaya is uninstalled', uninstalledKeep: 'Your boards are still in {0}.', uninstalledData: 'Your data was deleted.', uninstalledPortable: 'You can close this tab now. If the folder {0} is still there in two minutes, close your AI and delete it by hand.',
    uninstalledStore: 'One step left: in the Windows settings that opened, look for "Atalaya Kanban" and uninstall it.', uninstalledOther: 'Its folder is still in {0}: delete it if you no longer want it.', uninstalledFailed: '{0} could not be disconnected: remove "atalaya" from its settings by hand.', uninstalledKept: 'The settings of your AI are missing or cannot be read, so their copy stays: {0}. It may carry keys: delete it when you no longer need it.',
    lockedTitle: 'The key is missing', lockedText: 'So that nobody else gets to your boards from this computer, Atalaya is opened with its shortcut or with this button. It is only needed once in each browser.', lockedOpen: 'Open Atalaya', lockedDone: 'Atalaya has opened in another tab. You can close this one.', lockedDocker: 'So that nobody else gets to your boards from this computer, the first time it is opened with a special address. Run this command and open the one it writes:',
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
    tour_board: ['Your boards', 'Switch boards here. Have one per project, or a single one for everything. "New board", at the end of the list, creates another. The button above, or the [[M]] key, hides this menu.'],
    tour_columns: ['The columns', 'Each column is a stage: to do, doing, done. Drag a card to another column as it progresses, or use its "⋯" menu if you prefer not to drag. Double-click the name of a column to change it, and use "+" to add one.'],
    tour_newCard: ['Create a card', 'A card is a task. Create it with this button or the [[N]] key. You can also hover over a column and press "＋ Add".'],
    tour_card: ['Inside a card', 'A title is enough. The rest is optional: priority, size, due date, owners, which other cards it depends on or why it is blocked. Click any card to open it.'],
    tour_epics: ['Epics', 'An epic groups the cards of a big goal and shows how far you are. When all of them are done, it is completed and archived on its own.'],
    tour_fixed: ['Loose and Archive', '"Loose" are the cards without an epic. "Archive" has what is finished: nothing is lost and you can restore it.'],
    tour_filters: ['Search and filter', 'Search with the [[/]] key and filter by type, priority, tag or person. In "View" you choose how cards are grouped and what is hidden.'],
    tour_ext: ['Extension buttons', 'The extensions you enable put their buttons here, for example to share the board or see the hours.'],
    tour_undo: ['Undo without fear', 'This button, or [[Ctrl+Z]], undoes your last change, and pointing at it tells which one. [[Ctrl+Y]] redoes it. "History" shows who changed what and when.'],
    tour_settings: ['Board settings', 'Change the name, import or export. In "Catalogs" you define your task types and sizes.'],
    tour_extensions: ['Extensions', 'They add features, such as sharing the board or counting hours. Here you see which ones you have, how they are used, and turn them on in this board.'],
    tour_me: ['Your name and colour', 'This is how you appear on the cards. Next to it you switch between light and dark and, below, the language.'],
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

// ---------- Pestañas ----------
function guideTabs() {
  const welcome = { id: 'welcome', icon: 'home', title: t('gWelcome'), body: guideWelcome, docs: 'guide' };
  if (environment?.demo) return [welcome];
  return [
    welcome,
    { id: 'computer', icon: 'monitor', title: t('gComputer'), body: guideComputer, docs: 'start#update' },
    { id: 'ai', icon: 'spark', title: t('gAi'), body: guideAi, docs: 'guide#ai' },
  ];
}

function renderGuideTabs() {
  const tabs = guideTabs();
  if (!tabs.some((x) => x.id === guideTab)) guideTab = 'welcome';
  const at = tabs.findIndex((x) => x.id === guideTab);
  const focused = $('guideTabs').contains(document.activeElement);
  $('guideTabs').replaceChildren(...tabs.map((x) => {
    const b = button('', () => showGuideTab(x.id), 'nav');
    b.append(icon(x.icon), el('span', '', x.title));
    if (x.id === guideTab) b.setAttribute('aria-current', 'true');
    const li = el('li');
    li.append(b);
    return li;
  }));
  if (focused) $('guideTabs').querySelector('[aria-current=true]').focus();
  // En la demo de la web solo hay un apartado.
  $('guideTabs').parentElement.hidden = tabs.length < 2;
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
  appear($('guideBody'));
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
  if (!environment?.demo) await loadGuideSetup();
}

// Lo de este equipo tarda un momento: al llegar se pinta, sin tocar la pestaña que se está leyendo salvo que dependa de ello.
async function loadGuideSetup(request = api('GET', '/api/app/setup')) {
  guideSetup = await request;
  if (!$('guideDialog').open) return;
  if (['computer', 'ai'].includes(guideTab)) renderGuide();
}

function guideWelcome() {
  const facts = el('ul', 'facts');
  facts.append(...['gFact1', 'gFact2', 'gFact3'].map((key) => { const li = el('li'); li.append(...withKeys(t(key))); return li; }));
  if (environment?.demo) facts.children[1].remove();
  else facts.children[1].append(' ', docsLink('privacy', t('gPrivacy')));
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
  const more = guidePanel(t('extensions'), t('gExtLead'), button(t('xOpen'), () => openExtensions()));
  return [paragraph(t('gLead'), 'big'), facts, about, ...(environment?.demo ? [] : [more])];
}

// Lo que le falta a un tablero para poder activar una extensión, dicho para una persona; vacío si no falta nada.
function extensionNeeds(x, target = board) {
  const { requires, roles } = L.missingFor(x, target);
  return [...requires.map((name) => t('gNeedExt', aboutExtension(catalog[name] ?? { name }).title)), ...roles.map((role) => t('gNeedRole', role))].join(' · ');
}

// En un tablero compartido, una que cambia tarjetas por su cuenta puede hacerlo para todos o solo enseñárselo a quien la enciende: lo dice su
// ajuste onlyMe. La primera opción es la que sale marcada: la que haya ahora o, de entrada, la que no cambia nada a nadie.
function onlyMeChoices(name) {
  if (!catalog[name]?.settings?.onlyMe) return null;
  const now = board.extensions[name];
  const choices = [['me', t('gOnlyMe')], ['all', t('gForAll')]];
  return now && !now.onlyMe ? choices.reverse() : choices;
}

async function toggleExtension(x, on) {
  const choices = on && board.mode === 'shared' && onlyMeChoices(x.name);
  const answer = choices ? await ask({ title: t('gOnTitle', aboutExtension(x).title), text: t('gOnText'), choices, ok: t('xTurnOn') }) : 'all';
  if (!answer) return;
  const lost = !on && (Object.keys(board.extensions[x.name] ?? {}).length || isDirty($('extDialog')));
  if (lost && !(await ask({ title: t('gExtOffTitle', aboutExtension(x).title), text: t('gExtOffText'), ok: t('gExtOff'), danger: true }))) return;
  markClean($('extDialog'));
  await (on ? api('PATCH', boardUrl(`/extensions/${x.name}`), { settings: answer === 'me' ? { onlyMe: true } : {} }) : api('DELETE', boardUrl(`/extensions/${x.name}`)));
  await load();
}

// ---------- Extensiones: lista y ficha ----------
// Siempre se distingue instalada en el equipo (todas las de la lista) de activa en este tablero.
let extSelected = '';
const INSTALL = '+';
// Lo escrito en «Instalar otra»: se conserva aunque la sección se vuelva a pintar.
let installSource = '';
// El tablero y los ajustes con los que se pintó la ficha, para avisar si cambian mientras se escribe en ella. Vacío: los acaba de mandar esta página.
let extPainted = '';

function extensionList() {
  const here = (x) => x.name in (board.extensions ?? {});
  const rank = (x) => (x.problem ? 3 : here(x) ? 0 : extensionNeeds(x) ? 2 : 1);
  return [...Object.values(catalog), ...brokenExtensions].sort((a, b) => rank(a) - rank(b) || aboutExtension(a).title.localeCompare(aboutExtension(b).title));
}

async function openExtensions(name = extSelected) {
  if ($('extDialog').open && name !== extSelected && !(await leavePane())) return;
  extSelected = name;
  renderExtensions();
  if (!$('extDialog').open) openDialog($('extDialog'), $('extList').querySelector('[aria-current=true]'));
}

// Antes de cambiar la ficha por otra. Lo que se descarta se da por visto, y así se repinta.
async function leavePane() {
  const ok = await mayLeave($('extDialog'));
  if (ok) markClean($('extDialog'));
  return ok;
}

// Lo de un formulario de la ficha deja de estar a medio escribir: se ha mandado. Lo de los demás, no.
function formSeen(form) {
  if (!snapshots.has($('extDialog'))) return;
  const forms = [...$('extDialog').querySelectorAll('form')];
  const [before, now] = [snapshots.get($('extDialog')), snapshot($('extDialog'))].map((text) => JSON.parse(text));
  before[forms.indexOf(form)] = now[forms.indexOf(form)];
  snapshots.set($('extDialog'), JSON.stringify(before));
}

// Alguien ha cambiado, o quitado del tablero, la extensión en la que se está escribiendo.
function warnPane() {
  const gone = !(extSelected in board.extensions);
  const text = t(gone ? 'xGone' : 'xChanged');
  const note = Object.assign(el('div', 'note tone-warn row'), { id: 'extNote' });
  note.append(el('span', '', text), button(t('xDiscard'), () => { markClean($('extDialog')); renderExtensions(); }));
  $('extNote')?.remove();
  $('extBody').append(note);
  for (const b of $('extBody').querySelectorAll('form [type=submit]')) b.disabled = gone;
  toast(text);
}

function renderExtensions() {
  // Con algo a medio escribir solo se repinta la lista: la ficha espera a que se guarde o se descarte.
  const writing = isDirty($('extDialog'));
  // Los paquetes van detrás, con «@» delante de su nombre para no confundirse con una extensión.
  const list = [...extensionList(), ...packages.map((p) => ({ ...p, id: `@${p.name}` }))];
  const idOf = (x) => x.id ?? x.name;
  if (!writing && extSelected !== INSTALL && !list.some((x) => idOf(x) === extSelected)) extSelected = list[0] ? idOf(list[0]) : INSTALL;
  const focusedItem = $('extList').contains(document.activeElement) ? document.activeElement.dataset.id : null;
  const item = (id, title, state) => {
    const b = button('', async () => {
      if (id === extSelected || !(await leavePane())) return;
      extSelected = id;
      renderExtensions();
      $('extBody').scrollTop = 0;
      appear($('extBody'));
      $('extList').querySelector('[aria-current=true]').focus();
    }, 'nav');
    b.dataset.id = id;
    b.append(el('b', '', title), ...(state ? [el('small', '', state)] : []));
    if (id === extSelected) b.setAttribute('aria-current', 'true');
    const li = el('li');
    li.append(b);
    return li;
  };
  $('extList').replaceChildren(
    ...list.map((x) => item(idOf(x), aboutExtension(x).title, x.problem ? t('xBroken') : x.id ? t('pkg') : x.name in board.extensions ? t('xHere') : '')),
    item(INSTALL, t('gInstall'), ''),
  );
  if (focusedItem !== null) [...$('extList').querySelectorAll('button')].find((b) => b.dataset.id === focusedItem)?.focus({ preventScroll: true });
  const before = extPainted;
  extPainted = JSON.stringify([board.id, board.extensions[extSelected]]);
  if (writing) {
    if (before && before !== extPainted) warnPane();
    return;
  }
  const x = list.find((e) => idOf(e) === extSelected);
  const focused = $('extBody').contains(document.activeElement);
  const submits = () => [...$('extBody').querySelectorAll('[type=submit]:not(:disabled)')];
  const at = submits().indexOf(document.activeElement.form?.querySelector('[type=submit]'));
  $('extBody').replaceChildren(...(!x ? installPane() : x.id ? packagePane(x) : extensionPane(x)));
  // Lo que tenía el foco se ha vuelto a pintar: pasa al botón de guardar de su formulario o, si no era de ninguno, al principal de la ficha.
  if (focused && !$('extBody').contains(document.activeElement)) (submits()[at] ?? $('extBody').querySelector('[data-main]') ?? $('extList').querySelector('[aria-current=true]')).focus();
  markClean($('extDialog'));
}

// Lo común de las fichas: título, versión, de quién, estado, avisos y botones de lo instalado.
function paneHead(x, title, chips) {
  const h = el('h3', '', title);
  if (x.version) h.append(el('small', 'muted', t('xVersion', x.version)));
  const from = x.origin?.repo || x.origin?.source || x.origin?.file;
  const origin = from ? t('gFrom', from, x.origin.commit.slice(0, 7)) : x.origin || x.id ? t('gFromFolder') : x.package ? t('xPackage', x.package) : t('xBundled');
  const states = el('div', 'row');
  states.append(...chips, ...(x.private ? [el('span', 'chip', t(x.id ? 'pPrivate' : 'xPrivate'))] : []));
  const head = el('div', 'stack');
  head.append(h, paragraph([x.author && t('xBy', x.author), x.license, origin, x.origin?.key && t('xKey', x.origin.key.slice(0, 16))].filter(Boolean).join(' · '), 'muted'), states);
  const notes = [];
  if (x.problem) notes.push(paragraph(x.compatible ? t('xProblem', x.problem) : t('xIncompatible', x.atalaya, appVersion), 'note tone-bad'));
  if (x.deprecated) notes.push(paragraph(t('xDeprecated', x.deprecated), 'note tone-warn'));
  return [head, ...notes];
}

const manageButtons = (x) => [
  ...(x.origin?.source ? [button(t('gExtUpdate'), () => run(leavePane().then((ok) => ok && installExtension(x.origin.source))))] : []),
  ...(x.origin ? [button(t('gExtRemove'), () => run(removeExtension(x)), 'ghost danger')] : []),
];

function paneSection(heading, ...nodes) {
  const part = el('section', 'stack');
  part.append(el('h4', '', heading), ...nodes);
  return part;
}

function bullets(items) {
  const list = el('ul');
  list.append(...items.map((text) => el('li', '', text)));
  return list;
}

// Qué toca su código (app/touches.js). care: hace algo que no declara, o no se puede seguir.
/** @returns {{ text: string, care: boolean }[]} */
function touchLines(x) {
  if (!x) return [];
  const lines = [];
  const add = (key, items, care = false) => lines.push({ text: `${care ? `${t('xTouchesCare')} ` : ''}${t(key, items.join(', '))}`, care });
  for (const [kind, key] of [['programs', 'xPrograms'], ['sites', 'xSites'], ['folders', 'xFolders']]) {
    if (!x[kind]) continue;
    const { what, undeclared } = x[kind];
    if (what.length) add(key, what.map((v) => v[lang] ?? v.en ?? v));
    if (undeclared.length) add(undeclared[0] ? `${key}Hid` : `${key}Mute`, undeclared.filter(Boolean), true);
  }
  if (x.hidden.length) add('xHidden', x.hidden, true);
  if (!lines.length) add(x.server ? 'xOnlyServer' : x.page ? 'xOnlyPage' : 'xNoCode', []);
  return lines;
}

const touchSection = (x) => (x.touches ? [paneSection(t('xTouches'), bullets(touchLines(x.touches).map((line) => line.text)), paragraph(`${t('xTouchesHint')} ${t('xTouchesRights')}`, 'muted'))] : []);

// Su ficha: qué es, si está activa aquí, qué necesita, cómo se usa y, si está activa, lo suyo y sus ajustes.
function extensionPane(x) {
  const { title, text, for: who } = aboutExtension(x);
  const here = x.name in board.extensions;
  const needs = here || x.problem ? '' : extensionNeeds(x);
  const head = paneHead(x, title, [
    el('span', 'chip tone-ok', t('xInstalled')),
    el('span', `chip ${here ? 'tone-ok' : ''}`, `${here ? '✓ ' : ''}${t(here ? 'xHere' : 'xNotHere')}`),
    ...(x.boards > (here ? 1 : 0) ? [el('span', 'chip', t('xBoards', x.boards))] : []),
  ]);
  const actions = el('div', 'row');
  // En un tablero compartido con permisos, las que viajan con él son de los dueños.
  const fixed = lockOf('extensions', x);
  if (fixed) head.push(paragraph(fixed, 'note tone-info'));
  if (!x.problem || here) {
    const toggle = button(t(here ? 'xTurnOff' : 'xTurnOn'), () => run(toggleExtension(x, !here)), here ? '' : 'primary');
    toggle.disabled = Boolean(needs);
    if (fixed) lock(toggle, fixed);
    toggle.dataset.main = '';
    actions.append(toggle);
  }
  actions.append(...manageButtons(x));
  if (needs) head.push(paragraph(t('gExtNeeds', needs), 'muted'));
  const wants = [
    ...(x.roles ?? []).map((role) => t('gNeedRole', role)),
    ...(x.requires ?? []).map((name) => t('gNeedExt', aboutExtension(catalog[name] ?? { name }).title)),
    ...(x.programs ?? []).map((p) => `${t('xProgram', p.name)}: ${t(p.found ? 'xFound' : 'xMissing')}`),
  ];
  const parts = [...head, actions, paragraph(text), ...(x.private ? [paragraph(t('xPrivateHelp'), 'muted')] : []), ...(who ? [paneSection(t('xFor'), paragraph(who))] : [])];
  if (!x.problem || wants.length) parts.push(paneSection(t('xNeeds'), wants.length ? bullets(wants) : paragraph(t('xNothing'), 'muted')));
  parts.push(...touchSection(x));
  const how = x.how?.[lang] ?? x.how?.en;
  parts.push(paneSection(t('xHow'), ...(how ? textNodes(how) : [paragraph(t('xNoHow'), 'muted')])));
  if (here && !x.problem) {
    // Lo que su page.js enseña al estar activa (elegir carpeta, repositorio…).
    const own = fromHooks('guide').find(([name]) => name === x.name)?.[1];
    if (own) parts.push(paneSection(own.title, ...own.nodes));
    const settings = settingsForm(x);
    // Los que no salen de este equipo los elige cada persona.
    const mine = Object.values(x.settings ?? {}).some((s) => s.private);
    if (fixed) for (const node of settings.querySelectorAll('input, textarea, button')) node.disabled = !(mine && (node.type === 'submit' || node.closest('[data-own]')));
    settings.classList.toggle('read-only', Boolean(fixed));
    parts.push(settings);
  }
  return parts;
}

const extTitle = (name) => aboutExtension(catalog[name] ?? { name }).title;

// La ficha de un paquete: qué trae, un tablero nuevo con él y añadirlo a este.
function packagePane(p) {
  const { title, text } = aboutExtension(p);
  const actions = el('div', 'row');
  if (!p.problem) {
    const fresh = button(t('pNew'), () => run(newBoard(p.name)), 'primary');
    fresh.dataset.main = '';
    actions.append(fresh, button(t('pAdd'), () => run(addPackage(p))));
  }
  actions.append(...manageButtons(p));
  const brings = [['pExtensions', p.extensions.map(extTitle)], ['pColumns', p.columns], ['pTypes', p.types], ['pSizes', p.sizes], ['pValidations', p.validations]]
    .filter(([, items]) => items.length).map(([key, items]) => t(key, items.join(', ')));
  return [
    ...paneHead(p, title, [el('span', 'chip tone-ok', t('pInstalledHere')), ...(p.boards ? [el('span', 'chip', t('pBoards', p.boards))] : [])]),
    actions, paragraph(text), paragraph(t('pLead'), 'muted'), ...(brings.length ? [paneSection(t('pBrings'), bullets(brings))] : []), ...touchSection(p),
  ];
}

// Añadir un paquete a este tablero: primero se enseña qué añade, qué choca (se queda como está) y qué lo impide.
async function addPackage(p) {
  const { title } = aboutExtension(p);
  const { add, keep, problems } = await api('POST', boardUrl('/package'), { package: p.name });
  const show = (value) => (typeof value === 'object' ? JSON.stringify(value) : value === '' || value === undefined ? '—' : String(value));
  const line = (key, x) => TEXTS[lang].plan[key].replace(/\{(\d)\}/g, (_, i) => [['extension', 'setting', 'data'].includes(x.kind) ? extTitle(x.name) : x.name, key.startsWith('keep') ? show(x.mine) : x.key, show(x.theirs), x.key][i]);
  const parts = [];
  if (problems.length) parts.push(paneSection(t('pStops'), bullets(problems.map(fromServer))));
  if (add.length) parts.push(paneSection(t('pAdds'), bullets(add.map((x) => line(x.kind, x)))));
  if (keep.length) parts.push(paneSection(t('pKeeps'), bullets(keep.map((x) => line(`keep_${x.kind}`, x)))));
  if (!add.length) parts.unshift(paragraph(t('pNothing')));
  else if (!problems.length) {
    if (board.mode === 'shared') parts.push(paragraph(t('pShared'), 'note tone-warn'));
    const foot = el('div', 'row');
    foot.append(button(t('pOk'), () => run(api('POST', boardUrl('/package'), { package: p.name, apply: true }).then(async () => {
      $('viewDialog').close();
      await load();
      $('extBody').querySelector('[data-main]')?.focus();
      toast(t('pDone', title));
    })), 'primary'));
    parts.push(paragraph(t('pOnlyAdds'), 'muted'), foot);
  }
  const body = el('div', 'stack plan');
  body.append(...parts);
  openView(t('pPlan', title, board.title), body);
}

// Un texto con formato (logic.js, textBlocks), siempre como texto: puede ser de otra persona. Los enlaces a la web de Atalaya van a la página de
// este idioma. heading: el nivel de sus títulos donde se pinta. tick(línea, marcada): qué hacer al marcar una casilla; sin él se ven, pero no se
// marcan. open(id): el botón que abre la tarjeta o la épica que nombra, o nada para dejarla en texto.
let ticks = 0;
function textNodes(text, { heading = 'h4', tick, open } = {}) {
  const inline = (parts) => parts.map((p) => {
    if (p.code) return el('code', '', p.code);
    if (p.ref) return open?.(p.ref) ?? document.createTextNode(p.ref);
    if (p.text) return document.createTextNode(p.text);
    const node = p.strong ? el('strong') : p.em ? el('em') : !/^https?:/.test(p.href) ? docsLink(p.href.replace('.html', ''), '')
      : Object.assign(el('a', '', ' ↗'), { href: p.href, target: '_blank', rel: 'noopener noreferrer', title: t('newTab') });
    node.prepend(...inline(p.strong ?? p.em ?? p.parts));
    return node;
  });
  const draw = (blocks) => blocks.map((b) => {
    if (b.kind === 'code') return el('pre', 'code', b.text);
    if (b.parts) {
      const node = el(b.kind === 'h' ? heading : 'p');
      node.append(...inline(b.parts));
      return node;
    }
    const list = el(b.kind, 'steps');
    if (b.start !== undefined) list.start = b.start;
    list.append(...b.items.map((item) => {
      const li = el('li');
      li.append(...draw(item.blocks));
      if (item.done === undefined) return li;
      const words = li.firstChild;
      const box = Object.assign(el('input'), { type: 'checkbox', checked: item.done, disabled: !tick });
      words.id = `tick${++ticks}`;
      box.setAttribute('aria-labelledby', words.id);
      box.addEventListener('change', () => tick(item.line, box.checked));
      // Pulsar el texto también la marca, menos en un enlace o al seleccionarlo para copiarlo.
      words.addEventListener('click', (e) => { if (!e.target.closest('a, button') && !String(getSelection())) box.click(); });
      li.className = 'task';
      li.prepend(box);
      return li;
    }));
    return list;
  });
  return draw(L.textBlocks(text));
}

// Los ajustes que declara en extension.json, en un formulario; lo que no declara, en el JSON de «Avanzado».
function settingsForm(x) {
  // El tablero en el que se pintó, por si se borra mientras se escribe.
  const url = boardUrl(`/extensions/${x.name}`);
  let config = {};
  const form = el('form', 'stack');
  const fields = el('div', 'fields');
  const more = el('div', 'fields');
  const inputs = {};
  for (const [key, spec] of Object.entries(x.settings ?? {})) {
    const label = el('label', spec.type === 'boolean' ? 'check' : 'field');
    if (spec.private) label.dataset.own = '';
    const input = Object.assign(el('input'), spec.type === 'boolean' ? { type: 'checkbox' } : { type: spec.type === 'number' ? 'number' : 'text', placeholder: spec.placeholder ?? '', spellcheck: false });
    if (spec.type === 'number') input.step = 'any';
    inputs[key] = { input, spec };
    const name = el('span', '', spec.label?.[lang] ?? spec.label?.en ?? key);
    label.append(...(spec.type === 'boolean' ? [input, name] : [name, input]));
    const help = [spec.help?.[lang] ?? spec.help?.en, spec.type === 'list' && t('xListHelp')].filter(Boolean).join(' ');
    // Junto a una casilla, la ayuda va debajo de su nombre y no en otra columna.
    if (help) (spec.type === 'boolean' ? name : label).append(...(spec.type === 'boolean' ? [el('br')] : []), el('small', 'muted', help));
    (spec.advanced ? more : fields).append(label);
  }
  const json = Object.assign(el('textarea'), { rows: 6, spellcheck: false });
  const show = () => {
    config = board.extensions[x.name] ?? {};
    for (const [key, { input, spec }] of Object.entries(inputs)) {
      if (spec.type === 'boolean') input.checked = config[key] === true;
      else input.value = spec.type === 'list' ? (config[key] ?? []).join(', ') : config[key] ?? '';
    }
    json.value = JSON.stringify(config, null, 2);
  };
  show();
  const jsonLabel = el('label', 'field');
  jsonLabel.append(el('span', '', t('xJson')), json);
  const advanced = el('details', 'box');
  advanced.append(el('summary', '', t('xAdvanced')), ...(more.children.length ? [more] : []), jsonLabel);
  const save = Object.assign(el('button', 'primary', t('xSave')), { type: 'submit' });
  // Si otra persona ha cambiado lo mismo desde que se pintó, se pregunta. Devuelve null si se queda sin guardar, y 'other' si se ve lo suyo.
  const send = async (settings, from) => {
    try { return await api('PATCH', url, { settings, from }); } catch (err) {
      const now = err.data?.settings;
      if (err.status !== 409 || now === undefined) throw err;
      if (!now) throw new Error(t('xGone'));
      const answer = await askClash(t('someone'), L.clashingFields(settings, from, now), (key) => inputs[key]?.spec.label?.[lang] ?? inputs[key]?.spec.label?.en ?? key, now, settings);
      return answer === true ? send(settings, now) : answer;
    }
  };
  // No se apaga el botón mientras se guarda: perdería el foco.
  let sending = false;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (sending) return;
    let next;
    if (json.value !== JSON.stringify(config, null, 2)) {
      try { next = JSON.parse(json.value || '{}'); } catch (err) {
        // No se manda nada: sigue a medio escribir.
        e.stopPropagation();
        return toast(t('xBadJson', err.message));
      }
    } else {
      next = { ...config };
      for (const [key, { input, spec }] of Object.entries(inputs)) {
        const raw = input.value.trim();
        if (spec.type === 'boolean') next[key] = input.checked;
        else if (spec.type === 'list') next[key] = raw.split(',').map((v) => v.trim()).filter(Boolean);
        else if (spec.type === 'number') next[key] = raw === '' ? undefined : Number(raw);
        else next[key] = raw;
        // Vacío es «el de siempre»: se quita y la extensión usa el suyo.
        if (next[key] === undefined || next[key] === '' || (Array.isArray(next[key]) && !next[key].length) || next[key] === false) delete next[key];
      }
    }
    // Solo va lo que ha cambiado esta persona (null es quitarlo): mientras escribía, otra ha podido cambiar otros ajustes.
    if (next?.constructor === Object) next = L.changedFields({ ...Object.fromEntries(Object.keys(config).map((key) => [key, null])), ...next }, config);
    const unsaved = snapshots.get($('extDialog'));
    sending = true;
    run(send(next, config).then(async (saved) => {
      if (!saved) return snapshots.set($('extDialog'), unsaved);
      await load();
      // Con otra parte de la ficha a medio escribir no se ha repintado: aquí se enseña lo que ha quedado guardado.
      if (form.isConnected) { show(); formSeen(form); }
      if (saved !== 'other') toast(t('xSaved'));
    }, (err) => {
      snapshots.set($('extDialog'), unsaved);
      throw err;
    })).finally(() => { sending = false; });
  });
  const row = el('div', 'row');
  row.append(save);
  form.append(el('h4', '', t('xSettings')), ...(fields.children.length ? [fields] : []), advanced, row);
  return form;
}

function installPane() {
  const form = el('form', 'row');
  // No se pierde al cerrar ni al repintar: installSource lo conserva.
  form.dataset.read = '';
  const source = Object.assign(el('input'), { type: 'text', required: true, placeholder: 'https://github.com/…', autocomplete: 'off', spellcheck: false, value: installSource });
  source.addEventListener('input', () => { installSource = source.value; });
  source.setAttribute('aria-label', t('gInstallUrl'));
  form.append(source, Object.assign(el('button', 'primary', t('gInstallLook')), { type: 'submit' }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    form.lastChild.disabled = true;
    run(installExtension(source.value)).finally(() => { form.lastChild.disabled = false; });
  });
  const zip = Object.assign(el('input'), { type: 'file', accept: '.zip' });
  const drop = el('label', 'drop');
  drop.append(icon('download'), el('b', '', t('gInstallFile')), el('small', 'muted', t('gInstallDrop')), zip);
  for (const [event, on] of [['dragenter', true], ['dragleave', false], ['drop', false]]) drop.addEventListener(event, () => drop.classList.toggle('over', on));
  zip.addEventListener('change', () => {
    const [file] = zip.files;
    if (!file) return;
    run(installFile(file)).finally(() => { zip.value = ''; });
  });
  const box = Object.assign(el('input'), { type: 'checkbox', checked: othersAllowed });
  box.addEventListener('change', () => run(allowOthers(box.checked)));
  const label = el('label', 'check');
  const name = el('span', '', t('gOthers'));
  name.append(el('br'), el('small', 'muted', t('gOthersHelp')));
  label.append(box, name);
  const list = docsLink('extensions#community', t('gInstallList'));
  if (!othersAllowed) return [el('h3', '', t('gInstall')), paragraph(t('gInstallOnly')), form, list, label];
  return [
    el('h3', '', t('gInstall')), paragraph(t('gInstallHelp')), drop,
    paneSection(t('gInstallOr'), form, paragraph(t('gInstallPath'), 'muted'), paragraph(t('gInstallPrivate'), 'muted')), list, label,
  ];
}

// Las que no ha revisado nadie: se permiten a sabiendas. Las ya instaladas siguen igual en los dos casos.
async function allowOthers(on) {
  if (!on || await ask({ title: t('gOthersTitle'), text: t('gOthersText'), ok: t('gOthersOk'), danger: true })) {
    prefs.otherExtensions = on;
    savePrefs();
    await savingPrefs;
  }
  await load();
  $('extBody').querySelector('input[type=checkbox]')?.focus();
}

async function installFile(file) {
  if (!/\.zip$/i.test(file.name)) return toast(t('gInstallNotZip'));
  if (file.size > 20e6) return toast(t('gInstallBig'));
  const url = await new Promise((ok, no) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result));
    reader.onerror = () => no(reader.error);
    reader.readAsDataURL(file);
  });
  await installExtension('', { name: file.name, data: url.slice(url.indexOf(',') + 1) });
}

// Primero se enseña qué es y de quién; al aceptar se instala ese mismo commit.
// file: un .zip elegido en la página ({name, data}), en vez de una dirección.
async function installExtension(source, file) {
  const found = await api('POST', '/api/app/extensions', { source, file });
  const { title, text } = aboutExtension(found);
  const again = found.installed;
  if (!found.compatible) return toast(t('xIncompatible', found.atalaya, appVersion));
  if (again?.commit === found.commit) return toast(t('gUpToDateExt', title));
  const from = (x) => x.repo || x.source || x.file;
  const other = again && from(again) && from(again) !== from(found) ? t('gInstallOther', from(again)) : '';
  const signature = !found.key ? '' : again?.key === found.key ? t('gSignedSame') : t('gSigned', found.key.slice(0, 16));
  const brings = found.own.length ? t('gInstallBrings', found.own.join(', ')) : '';
  const had = touchLines(found.touched).map((line) => line.text);
  const lines = touchLines(found.touches);
  const touches = `${t('xTouches')}:\n${lines.map((line) => `• ${again && found.touched && !had.includes(line.text) ? `${t('xTouchesNew')} ` : ''}${line.text}`).join('\n')}`;
  const ok = await ask({
    title: t(again ? 'gInstallAgain' : 'gInstallTitle', title), ok: t(again ? 'gUpdatesNow' : 'gInstallOk'), danger: found.changed || lines.some((line) => line.care),
    text: [found.changed && t('gPublisher'), text, [found.author && `${t('xBy', found.author)}.`, t('gInstallText', from(found), found.version || '—', t(found.repo ? 'gCommit' : 'gPrint', found.commit.slice(0, 7))), signature, brings, other].filter(Boolean).join(' '), found.deprecated && t('xDeprecated', found.deprecated), touches, `${t('xTouchesHint')} ${t(found.reviewed ? 'gReviewed' : 'gNotReviewed')} ${t('gInstallTrust')}`].filter(Boolean).join('\n\n'),
  });
  if (!ok) return;
  await api('POST', '/api/app/extensions', { source: found.source, commit: found.commit, file });
  // Su código de la página ya estaba cargado: solo se cambia recargando.
  if (again && [found.name, ...found.own].some((name) => loadedScripts.has(name))) return location.reload();
  extSelected = found.kind === 'package' ? `@${found.name}` : found.name;
  installSource = '';
  await load();
  $('extList').querySelector('[aria-current=true]')?.focus();
  toast(t(found.kind === 'package' ? 'pInstalled' : 'gInstalled', title));
}

async function removeExtension(x) {
  const { title } = aboutExtension(x);
  if (!(await ask({ title: t('gExtRemoveTitle', title), text: t(x.id ? 'pRemoveText' : 'gExtRemoveText'), ok: t('gExtRemove'), danger: true }))) return;
  markClean($('extDialog'));
  await api('DELETE', `/api/app/${x.id ? 'packages' : 'extensions'}/${x.name}`, {});
  extSelected = '';
  await load();
  $('extList').querySelector('[aria-current=true]')?.focus();
}

function prefChoice(name, text, checked) {
  const box = Object.assign(el('input'), { type: 'checkbox', checked });
  box.addEventListener('change', () => { prefs[name] = box.checked; savePrefs(); });
  const label = el('label', 'check');
  label.append(box, el('span', '', text));
  return label;
}

function guideComputer() {
  if (!guideSetup) return [paragraph(t('gComputerLead')), paragraph(t('gLoading'), 'muted')];
  const set = (kind, on) => run(loadGuideSetup(api('PUT', `/api/app/shortcuts/${kind}`, { on })));
  const actions = (kind, create, created) => {
    const state = guideSetup.shortcuts[kind];
    const remove = button(t('gRemove'), () => set(kind, false), 'ghost');
    if (state === 'old') return [el('span', 'chip t3', t('gOldIcon')), button(t('gNewIcon'), () => set(kind, true), 'primary'), remove];
    if (state === 'here') return [el('span', 'chip t2', `✓ ${t(created)}`), remove];
    if (state === 'other') return [el('span', 'chip t3', t('gOther')), button(t('gUseThis'), () => set(kind, true), 'primary'), remove];
    return [button(t(create), () => set(kind, true), 'primary')];
  };
  const grid = el('div', 'panels');
  // Dentro de Docker no hay accesos directos que crear.
  const place = guideSetup.system === 'linux' ? 'gMenu' : 'gDesktop';
  const store = guideSetup.update.kind === 'store';
  if (guideSetup.shortcuts) {
    grid.append(
      // Desde Microsoft Store ya tiene su icono en el menú Inicio.
      ...(store ? [] : [guidePanel(t(place), t(`${place}Help`), ...actions('desktop', 'gCreate', 'gCreated'))]),
      guidePanel(t('gStartup'), t('gStartupHelp'), ...actions('startup', 'gActivate', 'gActivated')),
    );
    if (guideSetup.canWindow) grid.append(guidePanel(t('gWindow'), t('gWindowHelp'), prefChoice('ownWindow', t('gWindowOn'), Boolean(prefs.ownWindow))));
  }
  grid.append(
    updatesPanel(guideSetup.update),
    guidePanel(t('gData'), t('gDataHelp', guideSetup.dataDir), prefChoice('copies', t('gCopies'), prefs.copies !== false), button(t('gCopyPath'), () => copy(guideSetup.dataDir, t('gCopied')))),
  );
  grid.append(guidePanel(t('dTitle'), t('dHelp'), button(t('dRun'), () => run(openDiagnosis()))));
  if (!$('closeBtn').hidden) grid.append(guidePanel(t('closeApp'), t('closeAppHelp'), button(t('closeApp'), () => run(closeApp()))),
    guidePanel(t('uninstall'), t('uninstallHelp'), button(t('uninstallApp'), () => run(uninstall(false))), button(t('uninstallAll'), () => run(uninstall(true)), 'danger')));
  return [paragraph(t('gComputerLead')), grid, ...(guideSetup.shortcuts && !store ? [paragraph(t('gMove'), 'muted')] : [])];
}

// Las novedades de la versión que está en marcha: a mano desde «En tu equipo», y solas la primera vez que se abre tras actualizar.
async function openNews() {
  const { version, notes } = await api('GET', '/api/app/notes');
  const body = el('div', 'stack plan');
  body.append(...textNodes(notes[lang], { heading: 'h3' }), docsLink('releases', t('gNewsAll')));
  openView(t('gNewsTitle', version), body);
}

function newsAfterUpdate(version) {
  if (!savedPrefs || !version || prefs.seenVersion === version || stack.length) return;
  const before = prefs.seenVersion;
  prefs.seenVersion = version;
  savePrefs();
  // La primera vez no hay nada anterior con lo que comparar, y al volver a una versión más vieja no hay novedades.
  if (before && before.localeCompare(version, 'en', { numeric: true }) < 0) run(openNews());
}

// ---------- Diagnóstico ----------
async function openDiagnosis() {
  const { checks, report } = await api('GET', '/api/app/diagnosis');
  const tones = { ok: ['ok', '✓', 'dOk'], warn: ['warn', '!', 'dWarn'], bad: ['bad', '✕', 'dBad'] };
  const list = el('ul', 'list');
  const line = ({ level, id, args, recover }) => {
    const [tone, mark, word] = tones[level];
    const item = el('li');
    // Un dato puede ser el nombre de una extensión, que se dice por su título, o un mensaje del servidor.
    const say = (x) => (catalog[x] ? aboutExtension(catalog[x]).title : fromServer(String(x)));
    item.append(el('span', `chip tone-${tone}`, `${mark} ${t(word)}`), el('span', 'wrap', t(id, ...args.map(say))));
    if (recover) item.append(button(t('dRecover'), () => run(recoverBoard(recover)), 'primary'));
    return item;
  };
  const order = Object.keys(tones).reverse();
  list.append(...[...checks].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)).map(line));
  const wrong = checks.filter((c) => c.level !== 'ok').length;
  const text = `${report}\nBrowser: ${navigator.userAgent}`;
  const more = el('details', 'box');
  more.append(el('summary', '', t('dReport')), paragraph(t('dReportHelp'), 'muted'), Object.assign(el('pre', 'code', text), { tabIndex: 0 }), button(t('dCopy'), () => copy(text, t('gCopied'))));
  more.querySelector('pre').setAttribute('role', 'group');
  more.querySelector('pre').setAttribute('aria-label', t('dReport'));
  const body = el('div', 'stack');
  body.append(paragraph(t(wrong ? 'dSome' : 'dNone', wrong)), list, ...newsOfExtensions(), more);
  openView(t('dTitle'), body);
}

async function recoverBoard(id) {
  const { title } = await api('POST', `/api/app/recover/${encodeURIComponent(id)}`, {});
  prefs.board = id;
  savePrefs();
  await load();
  await openDiagnosis();
  toast(t('dRecovered', title));
}

// Las instaladas desde una dirección pueden tener cambios. Mirarlo sale a internet, así que se pide aparte.
function newsOfExtensions() {
  const installed = Object.values(catalog).filter((x) => x.origin?.source && x.origin.repo && (othersAllowed || x.origin.reviewed));
  if (!installed.length) return [];
  const result = paragraph('', 'muted');
  result.setAttribute('role', 'status');
  const ask = button(t('dLookNews'), async () => {
    ask.disabled = true;
    result.textContent = t('gLoading');
    const names = [];
    for (const x of installed) {
      const found = await api('POST', '/api/app/extensions', { source: x.origin.source }).catch(() => null);
      if (!found) names.push(t('dNoAnswer', aboutExtension(x).title));
      else if (found.commit !== x.origin.commit) names.push(t('dHasNews', aboutExtension(x).title, found.version));
    }
    result.textContent = names.join(' · ') || t('dNoNews');
    ask.disabled = false;
  });
  const row = el('div', 'row');
  row.append(ask, result);
  return [row];
}

function updatesPanel({ kind, latest, checked, canInstall }) {
  if (kind === 'store') return guidePanel(t('gUpdates'), t('gUpdatesStore'), button(t('gNews'), () => run(openNews()), 'ghost'));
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
  const how = { git: ['gUpdatesGit', 'git pull'], docker: environment ? ['gUpdatesEnv'] : ['gUpdatesDocker', 'docker compose pull && docker compose up -d'], other: ['gUpdatesOther'] }[canInstall ? '' : kind === 'portable' ? 'other' : kind];
  const news = latest && Object.assign(el('a', 'button', t('gUpdatesNews')), { href: latest.url, target: '_blank', rel: 'noopener', title: t('newTab') });
  const panel = guidePanel(t('gUpdates'), t('gUpdatesHelp'), ...(latest
    ? [el('span', 'chip t3', t('newVersion', latest.version)), news, ...(canInstall ? [button(t('gUpdatesNow'), ask(true), 'primary')] : [])]
    : [...(checked ? [el('span', 'chip t2', `✓ ${t('gUpToDate')}`)] : []), button(t('gUpdatesCheck'), ask(false))]));
  panel.lastElementChild.before(label);
  panel.lastElementChild.append(button(t('gNews'), () => run(openNews()), 'ghost'));
  if (latest?.notes?.[lang]) {
    const box = el('details', 'box');
    box.append(el('summary', '', t('gNewsTitle', latest.version)), ...textNodes(latest.notes[lang]));
    panel.append(box);
  }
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
  showClosed(true);
}

// ---------- Desinstalar ----------
// Antes de nada se dice qué se borra y qué se queda. Los datos no vuelven: para borrarlos hay que escribir una palabra.
async function uninstall(data) {
  const setup = guideSetup ?? await api('GET', '/api/app/setup');
  const how = { portable: 'Portable', store: 'Store' }[setup.update.kind] ?? 'Other';
  const shared = boards.some((b) => b.mode === 'shared');
  const { copies } = setup.ai;
  const text = [t('uninstallLinks'), ...(copies.length ? [t('uninstallCopies', copies.join(', '))] : []), t(`uninstall${how}`, setup.folder), ...(data ? [t('uninstallData', boards.length), ...(shared ? [t('uninstallShared')] : []), t('uninstallType', t('uninstallWord'))] : [t('uninstallKeep', setup.dataDir)])];
  const answer = await ask({ title: t(data ? 'uninstallAll' : 'uninstall'), text: text.join('\n\n'), input: data, word: data ? t('uninstallWord') : '', ok: t(data ? 'uninstallAll' : 'uninstallApp'), danger: true });
  if (!answer) return;
  await savingPrefs;
  const { failed, kept } = await api('POST', '/api/app/uninstall', { data });
  if ($('guideDialog').open) $('guideDialog').close();
  showUninstalled({ data, how, failed, kept, ...setup });
}

function showUninstalled({ data, how, failed, kept, folder, dataDir }) {
  const [title, text] = $('closedNote').querySelectorAll('h2, p');
  title.textContent = t('uninstalledTitle');
  text.textContent = [data ? t('uninstalledData') : t('uninstalledKeep', dataDir), t(`uninstalled${how}`, folder), ...(failed.length ? [t('uninstalledFailed', failed.join(', '))] : []), ...(kept.length ? [t('uninstalledKept', kept.join(', '))] : [])].join(' ');
  showClosed(true);
}

// El aviso tapa la página: lo que queda debajo no recibe el foco ni los atajos.
function showClosed(on) {
  $('closedNote').hidden = !on;
  for (const id of ['skipLink', 'app']) $(id).inert = on;
}

// Este navegador no tiene la clave de Atalaya: la abre el servidor, en el navegador de siempre, o en Docker se pide con una orden.
async function showLocked() {
  const note = $('lockedNote');
  if (!note.hidden) return;
  note.hidden = false;
  for (const id of ['skipLink', 'app']) $(id).inert = true;
  const { canOpen, container } = await api('GET', '/api/app').catch(() => ({}));
  paintLocked({ canOpen, container });
}

function paintLocked({ canOpen, container = '' }) {
  const [title, text, order, open] = $('lockedNote').children;
  title.textContent = t('lockedTitle');
  text.textContent = t(canOpen ? 'lockedText' : 'lockedDocker');
  order.hidden = Boolean(canOpen);
  order.textContent = `docker exec ${container} node app/key.js`;
  open.hidden = !canOpen;
  open.textContent = t('lockedOpen');
  open.onclick = () => run(api('POST', '/api/app/open', {}).then(() => { text.textContent = t('lockedDone'); }));
  open.focus();
}

// ---------- Tour ----------
// Cada paso señala un elemento de la página. side: está en la barra lateral; card: dentro del detalle de una tarjeta nueva, que se
// abre para enseñarlo y se cierra sin guardar.
const TOUR = [
  { id: 'board', target: '#board', side: true }, { id: 'columns', target: '#scroller' }, { id: 'newCard', target: '#newCardBtn' },
  { id: 'card', target: '#cardDialog .drawer-body', card: true }, { id: 'epics', target: '#newEpicBtn', side: true }, { id: 'fixed', target: '#fixedList', side: true },
  { id: 'filters', target: '#filters' }, { id: 'ext', target: '#extHeader > *' }, { id: 'undo', target: '#undoBtn' },
  { id: 'settings', target: '#boardBtn', side: true }, { id: 'extensions', target: '#extBtn', side: true }, { id: 'me', target: '#meBtn', side: true }, { id: 'guide', target: '#guideBtn', side: true },
];
let tour = null;

async function startTour() {
  if ($('guideDialog').open) $('guideDialog').close();
  // La vista de todas las tarjetas: en el Archivo no hay columnas que enseñar.
  if (currentView()) setView('');
  tour = { steps: TOUR.filter((s) => s.card || document.querySelector(`${s.target}:not([hidden])`)), at: 0, frame: 0 };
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
  $('tourText').replaceChildren(...withKeys(text));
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
