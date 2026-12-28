'use strict';
// Compartir: botón para compartir el tablero o una épica, o unirse a uno de una carpeta; estado y personas conectadas; quién
// edita cada tarjeta (con su color) y cambios de otras personas resaltados un rato. Al abrir una tarjeta compartida se avisa a
// los demás de qué tarjeta y qué campo se editan, y se renueva mientras el detalle sigue abierto.
(() => {
  const TEXTS = {
    es: {
      share: '⇄ Compartir…', shareHint: 'Compartir este tablero o una épica por una carpeta compartida (OneDrive, SharePoint, unidad de red)',
      shared: '⇄ Compartido', sharedHint: 'Estado de la compartición y personas conectadas', offline: 'sin carpeta',
      folder: 'Ruta de la carpeta', folderHelp: 'En el Explorador de archivos, entra en ella, haz clic en la barra de direcciones y copia la ruta.',
      looking: 'Buscando las carpetas que sincroniza este equipo…', where_: 'Dónde se comparte', willCreate: 'Se creará dentro la carpeta «{0}», solo para este tablero.', notReady: '{0} no parece tener la sesión iniciada en este equipo: iníciala antes, o los cambios no llegarán a nadie.',
      noPlaces: 'No he encontrado ninguna carpeta sincronizada en este equipo. Sirve cualquiera que veáis todos: OneDrive, SharePoint, Dropbox, Google Drive o una unidad de red.', otherFolder: 'Otra carpeta', otherFolderHelp: 'Por ejemplo, una de la red.',
      invite: 'Invitar a otras personas', giveAccess: 'Da acceso a la carpeta «{0}», con permiso para editar. En OneDrive: botón derecho sobre ella y «Compartir». Si es una biblioteca de SharePoint de tu equipo, ya lo tienen.', showFolder: 'Ver la carpeta', sendInvite: 'Envíales la invitación, con los pasos y el código que abre el tablero. Mejor por un chat o un correo que dejarla en la misma carpeta.', copyInvite: 'Copiar la invitación', inviteCopied: 'Invitación copiada: pégala en un correo o un chat',
      invitation: 'Te invito al tablero «{0}» de Atalaya.\n\n1. Te he compartido la carpeta «{1}». Si es de OneDrive, ábrela en la web y pulsa «Agregar acceso directo a Mis archivos»; si no, haz que se sincronice con tu equipo.\n2. Si no tienes Atalaya, descárgala de {2}\n3. En Atalaya, abre «Extensiones», en el menú de la izquierda, y activa «Compartir tableros».\n4. Pulsa «Unirme a un tablero» y pega este mensaje entero. Si acabas de añadir la carpeta, puede tardar un minuto en llegar.\n\nCódigo: {3}\n\nEl tablero va cifrado y este código lo abre: no lo publiques.', invitationPlain: 'Te invito al tablero «{0}» de Atalaya.\n\n1. Te he compartido la carpeta «{1}». Si es de OneDrive, ábrela en la web y pulsa «Agregar acceso directo a Mis archivos»; si no, haz que se sincronice con tu equipo.\n2. Si no tienes Atalaya, descárgala de {2}\n3. En Atalaya, abre «Extensiones», en el menú de la izquierda, y activa «Compartir tableros».\n4. Pulsa «Unirme a un tablero»: «{0}» aparecerá en la lista. Si acabas de añadir la carpeta, puede tardar un minuto.',
      paste: 'Pega aquí la invitación', pasteHelp: 'El mensaje entero, o solo su código. Atalaya busca la carpeta en este equipo.', needsInvite: 'Cifrado: pega su invitación para entrar', folderIf: 'Ruta de la carpeta, si no la encuentra', others: 'Los que hay en tus carpetas',
      sealed: 'Va cifrado: quien vea la carpeta sin la invitación no puede leerlo ni cambiarlo. Sí se ven el nombre de la carpeta y cuándo cambia.', plain: 'Va sin cifrar: se compartió con una versión anterior y lo lee quien vea la carpeta.', encrypt: 'Cifrar este tablero', encryptConfirm: 'Se comparte de nuevo en la misma carpeta, ahora con clave. Después envía la invitación nueva a los demás: hasta que entren con ella siguen en la copia de antes, y lo que cambien allí no te llega.', encrypted: 'Ya va cifrado. Envía la invitación nueva a los demás.',
      old: 'La copia de antes sigue en la carpeta. Cuando todos hayan entrado con la invitación nueva, bórrala.', forget: 'Borrar la copia de antes', forgetConfirm: 'Se borra de la carpeta para todos y no se puede deshacer. Quien no haya entrado con la invitación nueva se queda con su tablero, pero la próxima vez que abra Atalaya volverá a escribir lo suyo en la carpeta, como estaba.', forgotten: 'Copia de antes borrada',
      leaked: 'En la carpeta sigue lo que una versión anterior leyó de Azure DevOps (títulos, ramas, estados), y lo ve quien esté en el tablero. Ahora cada persona lo lee con su sesión. Para quitarlo, actualizad todos y comparte el tablero de nuevo.', again: 'Compartir de nuevo', againConfirm: 'Se comparte otra vez en la misma carpeta, con otra clave y sin lo que se leyó. Después envía la invitación nueva a los demás: hasta que entren con ella siguen en la copia de antes, y lo que cambien allí no te llega.', againDone: 'Compartido de nuevo. Envía la invitación nueva a los demás.',
      locked: 'Falta la clave de este tablero, o no se puede abrir con esta cuenta del equipo, así que no se lee ni se envía nada. La lleva su invitación: pídesela a cualquiera que esté en el tablero.', unlock: 'Abrir el tablero', unlockHelp: 'El mensaje entero, o solo su código. Lo que hayas creado aquí mientras tanto se manda a los demás; en lo que hayas cambiado, se queda lo que tengan ellos.', unlocked: 'El tablero vuelve a estar al día',
      roles: 'Personas y permisos', rolesHelp: 'Quien entra solo puede leer hasta que un dueño le da permiso. Antes de dárselo, pídele su código por teléfono o en persona y comprueba que coincide.',
      owner: 'dueño', editor: 'editor', reader: 'lector', noRole: 'quiere entrar', giveRole: 'Dar permiso', changeRole: 'Cambiar permiso', roleOf: 'Permiso de {0}', roleText: 'Comprueba que {0} te dice este mismo código: {1}', roleDone: '{0}: {1}',
      asOwner: 'Dueño: todo, y reparte los permisos', asEditor: 'Editor: tarjetas y épicas, también borrarlas', asReader: 'Lector: solo mira',
      ignored: 'Cambios suyos que no han entrado porque no tenía permiso: {0}.', myIgnored: 'Cambios tuyos que no han entrado porque ya no tenías permiso: {0}. Están en el historial de este equipo.',
      oneOwner: 'Solo tú repartes permisos. Nombra otro dueño por si pierdes este equipo; si no, habría que compartir el tablero de nuevo.', wantIn: 'quieren entrar: {0}',
      waitTag: 'esperando permiso', readTag: 'solo lectura', waitWhy: 'Solo puedes leer este tablero hasta que te dé permiso {0}.', readWhy: 'En este tablero solo puedes leer. Si necesitas cambiar algo, pide permiso a {0}.', editWhy: 'En este tablero compartido, esto solo lo cambia {0}.', someOwner: 'un dueño', or: ' o ',
      rolesStart: 'Dar un permiso a cada persona', rolesStartHelp: 'Quien entre solo podrá leer hasta que tú le des permiso. Todos necesitan Atalaya 2.3.0 o posterior.', rolesTitle: 'Dar permisos a cada persona', rolesText: 'Ahora, quien tiene la invitación puede cambiar y borrar todo. Con permisos, tú decides quién edita y quién solo mira.', rolesOn: 'Compartir con permisos',
      rolesOnConfirm: 'Se comparte de nuevo en la misma carpeta, con otra clave, y tú serás su dueño. Después envía la invitación nueva a los demás, que necesitan Atalaya 2.3.0 o posterior: hasta que entren con ella y les des permiso siguen en la copia de antes, y lo que cambien allí no te llega.', rolesOnDone: 'Ya va con permisos. Envía la invitación nueva a los demás.', outRoles: 'Si solo quieres que no cambie nada, hazla lectora en «Personas y permisos».',
      signers: 'Quién escribe aquí', signersHelp: 'Cada equipo firma lo que escribe. Para saber que un nombre es de quien dice, pídele su código por teléfono o en persona y confírmalo si coincide. No cambia el tablero, solo lo que ves tú, y vale para todos los que compartáis.', myCode: 'Tu código es {0}. Lo ven los demás junto a tu nombre.',
      me: 'tú', confirmed: 'confirmado', unconfirmed: 'sin confirmar', unsigned: 'sin firmar', invalid: 'firma no válida', wasName: 'Lo confirmaste con el nombre «{0}».', other: 'Otro equipo que dice ser {0}.', broken: 'Falta alguno de sus cambios, o está repetido.',
      unsignedHelp: 'Sus cambios llegan sin firma, como los de una versión anterior a la 2.3.0: no se puede saber de quién son.', invalidKey: 'Firma con otra clave que la que confirmaste. Si ha reinstalado Atalaya, pídele el código nuevo. Si no, alguien se hace pasar por {0}.', invalidLines: 'Hay cambios con el nombre de {0} que no ha firmado su equipo.',
      confirm: 'Confirmar', confirmText: 'Confírmalo solo si {0} te dice este mismo código: {1}', unconfirm: 'Retirar', unconfirmText: '{0} volverá a salir sin confirmar en todos los tableros.', confirmDone: '{0}, confirmado', unconfirmDone: '{0} ya no está confirmado',
      outTitle: 'Quitar a una persona', out: 'Quítale el acceso a la carpeta. Si además puede haber guardado una copia de la invitación y volver a ver la carpeta, comparte el tablero de nuevo: tendrá otra clave.',
      extGo: 'Con el tablero van las extensiones que tiene activas, con sus ajustes: {0}.', extPrivate: 'Extensiones privadas', extPrivateHelp: 'Si no la marcas, su nombre, sus ajustes y sus datos se quedan en este equipo.',
      waiting: '{0} por aceptar', extWaiting: 'Esperan a que las aceptes', extWaitingHelp: 'Otra persona del tablero las ha encendido o ha cambiado sus ajustes. No es solo del tablero: funcionan en tu equipo, con tus programas y tus sesiones (por ejemplo, la de GitHub), y lo que escriben en las tarjetas lo ven todos los que comparten el tablero. Acéptalas solo si esperabas estos ajustes.',
      extNoSettings: 'Sin ajustes.', extMissing: 'No está en este equipo: si la quieres, instálala en «Extensiones» y vuelve aquí.', extAccept: 'Aceptar', extAcceptConfirm: 'Funcionará en tu equipo con tus programas y tus sesiones, y lo que escriba en las tarjetas lo verán los demás del tablero. Ajustes: {0}', extAcceptChoose: 'Funcionará en tu equipo con tus programas y tus sesiones. Elige si además cambia las tarjetas de todos. Puedes cambiarlo después en sus ajustes. Ajustes: {0}', extAccepted: '«{0}» ya está activa con esos ajustes', late: 'Cambios que esperan por venir de un equipo con el reloj adelantado: {0}. Entrarán cuando llegue su hora.',
      extKept: 'Se quedan en este equipo', extSend: 'Compartir también', extSendConfirm: 'Su nombre, sus ajustes y sus datos en las tarjetas irán a la carpeta. No se puede quitar después: los demás ya lo tendrán.', extSent: '«{0}» ya se comparte',
      scope: 'Qué se comparte', whole: 'El tablero entero', epic: 'Solo la épica {0}', start: 'Compartir', started: 'Tablero compartido',
      join: 'Unirse a un tablero compartido', openIt: 'Abrirlo', elsewhere: 'No tengo invitación: buscar en una carpeta',
      search: 'Buscar', none: 'No hay tableros compartidos en esa carpeta.', joinOne: 'Unirme', joined: 'Unido al tablero compartido',
      guideTitle: 'Compartir tableros', guideLead: 'Varias personas usan el mismo tablero, cada una desde su Atalaya. No hace falta ningún servidor: basta una carpeta que todas tengáis sincronizada, como una de OneDrive, SharePoint o la red.',
      guideFirst: 'Si el tablero es tuyo', guideFirstSteps: ['Pulsa «Compartir este tablero» y elige dónde: Atalaya encuentra tus carpetas de OneDrive o SharePoint y crea dentro una para el tablero.', 'Da acceso a esa carpeta a tu equipo, con permiso para editar.', 'Copia la invitación y envíasela: lleva los pasos y el código que abre el tablero, que va cifrado.'],
      guideOthers: 'Si te han invitado', guideOthersSteps: ['Añade a tu OneDrive la carpeta que te han compartido («Agregar acceso directo a Mis archivos»), o haz que se sincronice con tu equipo.', 'Pulsa «Unirme a un tablero» y pega la invitación entera.', 'Se abre como un tablero más; los tuyos no cambian.'],
      guideShare: 'Compartir este tablero', guideJoin: 'Unirme a un tablero', guideStatus: 'Ver cómo está compartido',
      by: 'de {0}', onlyEpic: 'épica {0}', where: 'Carpeta: {0}', what: 'Se comparte: {0}', count: 'Cambios en los diarios: {0}',
      people: 'Conectados ahora', nobody: 'Nadie más conectado.', editing: 'editando {0}', editingField: 'editando {0} ({1})', online: 'conectado',
      stop: 'Dejar de compartir', stopConfirm: 'Este tablero se queda como está ahora y deja de sincronizarse. Los demás siguen con el compartido. ¿Seguir?', stopped: 'El tablero ya no se comparte',
      busy: '{0} está editando esta tarjeta', busyField: '{0} está editando esta tarjeta ({1})', changedBy: 'Cambiado por {0}',
      conflict: '⚠ Conflicto', conflictHint: 'Cambiado a la vez por {0}: {1}', conflictIn: 'Conflicto en «{0}»',
      conflictHelp: 'Se cambió a la vez en dos sitios. Está puesto el último valor; elige con cuál quedarte.',
      yours: 'Tuyo', theirs: 'De {0}', keepThis: 'Quedarme con este', merge: 'Fusionar a mano…', saveMerge: 'Guardar la fusión',
      empty: '(vacío)', resolved: 'Conflicto resuelto', deletedTitle: 'Recuperada tras borrarse',
      deletedHelp: '{0} la borró ({1}), pero se editó después sin saberlo y ha vuelto.', keep: 'Mantenerla', remove: 'Borrarla', removed: 'Tarjeta borrada',
      fields: {
        title: 'título', description: 'descripción', column: 'columna', priority: 'prioridad', type: 'tipo', size: 'talla', estimateH: 'estimación', due: 'fecha de entrega',
        epic: 'épica', group: 'grupo', parent: 'subtarea de', blocked: 'bloqueada', paused: 'en pausa', archived: 'archivada',
      },
      values: { high: 'Alta', medium: 'Media', low: 'Baja', true: 'sí', false: 'no' },
    },
    en: {
      share: '⇄ Share…', shareHint: 'Share this board or an epic through a shared folder (OneDrive, SharePoint, network drive)',
      shared: '⇄ Shared', sharedHint: 'Sharing status and people connected', offline: 'no folder',
      folder: 'Path of the folder', folderHelp: 'In File Explorer, open it, click the address bar and copy the path.',
      looking: 'Looking for the folders this computer syncs…', where_: 'Where to share it', willCreate: 'The folder "{0}" will be created inside, only for this board.', notReady: '{0} does not seem to be signed in on this computer: sign in first, or the changes will not reach anyone.',
      noPlaces: 'I found no synced folder on this computer. Any folder you can all see works: OneDrive, SharePoint, Dropbox, Google Drive or a network drive.', otherFolder: 'Another folder', otherFolderHelp: 'For example, one on the network.',
      invite: 'Invite other people', giveAccess: 'Give access to the folder "{0}", with permission to edit. In OneDrive: right-click it and choose "Share". If it is a SharePoint library of your team, they already have it.', showFolder: 'See the folder', sendInvite: 'Send them the invitation, with the steps and the code that opens the board. A chat or an email is better than leaving it in the same folder.', copyInvite: 'Copy the invitation', inviteCopied: 'Invitation copied: paste it in an email or a chat',
      invitation: 'I invite you to the board "{0}" in Atalaya.\n\n1. I have shared the folder "{1}" with you. If it is in OneDrive, open it on the web and choose "Add shortcut to My files"; if not, make it sync to your computer.\n2. If you do not have Atalaya, download it from {2}\n3. In Atalaya, open "Extensions", in the menu on the left, and turn on "Share boards".\n4. Press "Join a board" and paste this whole message. If you have just added the folder, it may take a minute to arrive.\n\nCode: {3}\n\nThe board is encrypted and this code opens it: do not publish it.', invitationPlain: 'I invite you to the board "{0}" in Atalaya.\n\n1. I have shared the folder "{1}" with you. If it is in OneDrive, open it on the web and choose "Add shortcut to My files"; if not, make it sync to your computer.\n2. If you do not have Atalaya, download it from {2}\n3. In Atalaya, open "Extensions", in the menu on the left, and turn on "Share boards".\n4. Press "Join a board": "{0}" will be in the list. If you have just added the folder, it may take a minute.',
      paste: 'Paste the invitation here', pasteHelp: 'The whole message, or only its code. Atalaya looks for the folder on this computer.', needsInvite: 'Encrypted: paste its invitation to join', folderIf: 'Path of the folder, if it does not find it', others: 'The ones in your folders',
      sealed: 'It is encrypted: whoever sees the folder without the invitation cannot read it or change it. The name of the folder and when it changes can be seen.', plain: 'It is not encrypted: it was shared with an earlier version, and whoever sees the folder can read it.', encrypt: 'Encrypt this board', encryptConfirm: 'It is shared again in the same folder, now with a key. Then send the new invitation to the others: until they join with it they stay on the earlier copy, and what they change there does not reach you.', encrypted: 'It is encrypted now. Send the new invitation to the others.',
      old: 'The earlier copy is still in the folder. When everybody has joined with the new invitation, delete it.', forget: 'Delete the earlier copy', forgetConfirm: 'It is deleted from the folder for everybody and cannot be undone. Whoever has not joined with the new invitation keeps their board, but the next time they open Atalaya it will write their part to the folder again, as it was.', forgotten: 'Earlier copy deleted',
      leaked: 'What an earlier version read from Azure DevOps (titles, branches, states) is still in the folder, and whoever is on the board sees it. Now each person reads it with their own session. To take it out, everybody updates and you share the board again.', again: 'Share again', againConfirm: 'It is shared once more in the same folder, with another key and without what was read. Then send the new invitation to the others: until they join with it they stay on the earlier copy, and what they change there does not reach you.', againDone: 'Shared again. Send the new invitation to the others.',
      locked: 'The key of this board is missing, or it cannot be opened with this account of the computer, so nothing is read or sent. Its invitation carries it: ask anyone on the board for it.', unlock: 'Open the board', unlockHelp: 'The whole message, or only its code. What you created here in the meantime is sent to the others; where you changed something, theirs stays.', unlocked: 'The board is up to date again',
      roles: 'People and permissions', rolesHelp: 'Whoever joins can only read until an owner gives them a permission. Before you give it, ask them for their code by phone or in person and check that it matches.',
      owner: 'owner', editor: 'editor', reader: 'reader', noRole: 'wants to join', giveRole: 'Give permission', changeRole: 'Change permission', roleOf: 'Permission of {0}', roleText: 'Check that {0} tells you this same code: {1}', roleDone: '{0}: {1}',
      asOwner: 'Owner: everything, and gives the permissions', asEditor: 'Editor: cards and epics, deleting them too', asReader: 'Reader: only looks',
      ignored: 'Changes of theirs that did not enter because they had no permission: {0}.', myIgnored: 'Changes of yours that did not enter because you no longer had permission: {0}. They are in the history of this computer.',
      oneOwner: 'Only you give permissions. Name another owner in case you lose this computer; if not, the board would have to be shared again.', wantIn: 'want to join: {0}',
      waitTag: 'waiting for permission', readTag: 'read only', waitWhy: 'You can only read this board until you get permission from {0}.', readWhy: 'On this board you can only read. If you need to change something, ask {0} for permission.', editWhy: 'On this shared board, only {0} can change this.', someOwner: 'an owner', or: ' or ',
      rolesStart: 'Give each person a permission', rolesStartHelp: 'Whoever joins can only read until you give them permission. Everybody needs Atalaya 2.3.0 or later.', rolesTitle: 'Give each person a permission', rolesText: 'Now, whoever has the invitation can change and delete everything. With permissions, you decide who edits and who only looks.', rolesOn: 'Share with permissions',
      rolesOnConfirm: 'It is shared again in the same folder, with another key, and you will be its owner. Then send the new invitation to the others, who need Atalaya 2.3.0 or later: until they join with it and you give them permission they stay on the earlier copy, and what they change there does not reach you.', rolesOnDone: 'It has permissions now. Send the new invitation to the others.', outRoles: 'If you only want them not to change anything, make them a reader in "People and permissions".',
      signers: 'Who writes here', signersHelp: 'Each computer signs what it writes. To know that a name is who it says, ask them for their code by phone or in person and confirm it if it matches. It does not change the board, only what you see, and it counts for all the boards you share with them.', myCode: 'Your code is {0}. The others see it next to your name.',
      me: 'you', confirmed: 'confirmed', unconfirmed: 'not confirmed', unsigned: 'not signed', invalid: 'signature not valid', wasName: 'You confirmed them with the name "{0}".', other: 'Another computer that says it is {0}.', broken: 'One of their changes is missing, or repeated.',
      unsignedHelp: 'Their changes come without a signature, like those of a version before 2.3.0: there is no way to know whose they are.', invalidKey: 'It signs with another key than the one you confirmed. If they have installed Atalaya again, ask them for the new code. If not, someone is posing as {0}.', invalidLines: 'There are changes with the name of {0} that their computer has not signed.',
      confirm: 'Confirm', confirmText: 'Confirm it only if {0} tells you this same code: {1}', unconfirm: 'Withdraw', unconfirmText: '{0} will be shown as not confirmed again on all the boards.', confirmDone: '{0}, confirmed', unconfirmDone: '{0} is no longer confirmed',
      outTitle: 'Remove a person', out: 'Take away their access to the folder. If they may also have kept a copy of the invitation and see the folder again, share the board once more: it will have another key.',
      extGo: 'The extensions turned on in the board go with it, with their settings: {0}.', extPrivate: 'Private extensions', extPrivateHelp: 'If you do not tick it, its name, settings and data stay on this computer.',
      waiting: '{0} to accept', extWaiting: 'Waiting for you to accept them', extWaitingHelp: 'Somebody else on the board has turned them on or changed their settings. It is not only about the board: they work on your computer, with your programs and your sessions (GitHub, for example), and everyone who shares the board sees what they write in the cards. Accept them only if you expected these settings.',
      extNoSettings: 'No settings.', extMissing: 'It is not on this computer: if you want it, install it in "Extensions" and come back here.', extAccept: 'Accept', extAcceptConfirm: 'It will work on your computer with your programs and your sessions, and the others on the board will see what it writes in the cards. Settings: {0}', extAcceptChoose: 'It will work on your computer with your programs and your sessions. Choose whether it also changes the cards of everyone. You can change it later in its settings. Settings: {0}', extAccepted: '"{0}" is now on with those settings', late: 'Changes on hold because they come from a computer whose clock is ahead: {0}. They will come in when their time arrives.',
      extKept: 'They stay on this computer', extSend: 'Share it too', extSendConfirm: 'Its name, its settings and its data in the cards will go to the folder. It cannot be taken back later: the others will already have it.', extSent: '"{0}" is now shared',
      scope: 'What is shared', whole: 'The whole board', epic: 'Only the epic {0}', start: 'Share', started: 'Board shared',
      join: 'Join a shared board', openIt: 'Open it', elsewhere: 'I have no invitation: look in a folder',
      search: 'Search', none: 'No shared boards in that folder.', joinOne: 'Join', joined: 'Joined the shared board',
      guideTitle: 'Share boards', guideLead: 'Several people use the same board, each from their own Atalaya. No server is needed: a folder you all have in sync is enough, such as one in OneDrive, SharePoint or the network.',
      guideFirst: 'If the board is yours', guideFirstSteps: ['Press "Share this board" and choose where: Atalaya finds your OneDrive or SharePoint folders and creates one inside for the board.', 'Give your team access to that folder, with permission to edit.', 'Copy the invitation and send it: it has the steps and the code that opens the board, which is encrypted.'],
      guideOthers: 'If you were invited', guideOthersSteps: ['Add the folder shared with you to your OneDrive ("Add shortcut to My files"), or make it sync to your computer.', 'Press "Join a board" and paste the whole invitation.', 'It opens as one more board; yours do not change.'],
      guideShare: 'Share this board', guideJoin: 'Join a board', guideStatus: 'See how it is shared',
      by: 'by {0}', onlyEpic: 'epic {0}', where: 'Folder: {0}', what: 'Shared: {0}', count: 'Changes in the journals: {0}',
      people: 'Connected now', nobody: 'Nobody else connected.', editing: 'editing {0}', editingField: 'editing {0} ({1})', online: 'connected',
      stop: 'Stop sharing', stopConfirm: 'This board stays as it is now and stops syncing. The others go on with the shared one. Go on?', stopped: 'The board is no longer shared',
      busy: '{0} is editing this card', busyField: '{0} is editing this card ({1})', changedBy: 'Changed by {0}',
      conflict: '⚠ Conflict', conflictHint: 'Changed at the same time by {0}: {1}', conflictIn: 'Conflict in “{0}”',
      conflictHelp: 'It was changed in two places at once. The last value is applied; choose which one to keep.',
      yours: 'Yours', theirs: '{0}\'s', keepThis: 'Keep this one', merge: 'Merge by hand…', saveMerge: 'Save the merge',
      empty: '(empty)', resolved: 'Conflict resolved', deletedTitle: 'Back after being deleted',
      deletedHelp: '{0} deleted it ({1}), but it was edited afterwards without knowing and came back.', keep: 'Keep it', remove: 'Delete it', removed: 'Card deleted',
      fields: {
        title: 'title', description: 'description', column: 'column', priority: 'priority', type: 'type', size: 'size', estimateH: 'estimate', due: 'due date',
        epic: 'epic', group: 'group', parent: 'subtask of', blocked: 'blocked', paused: 'paused', archived: 'archived',
      },
      values: { high: 'High', medium: 'Medium', low: 'Low', true: 'yes', false: 'no' },
    },
  };
  const tx = (ctx, key, ...args) => String(TEXTS[ctx.lang]?.[key] ?? TEXTS.en[key]).replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
  // Detalle abierto: qué tarjeta y campo se anuncian, y el temporizador que lo renueva.
  /** @type {any} */
  let session = null;
  // El contexto del último pintado, para abrir una vista con los datos ya refrescados.
  /** @type {any} */
  let latest = null;

  function report(ctx, card, field) {
    ctx.api('POST', ctx.url('presence'), { card, field }).catch(() => {});
  }

  function endSession() {
    if (!session) return;
    clearInterval(session.timer);
    session.dialog?.removeEventListener('focusin', session.onFocus);
    report(session.ctx, '', '');
    session = null;
  }

  // El color de una persona, con la claridad que hace falta para leerse en cada tema.
  const inkOf = (p) => `oklch(from ${p.color || 'var(--muted)'} clamp(var(--ink-min), l, var(--ink-max)) c h)`;

  function personChip(ctx, p, text) {
    const node = ctx.el('span', 'chip', text);
    node.style.setProperty('--c', inkOf(p));
    node.style.setProperty('--cs', `color-mix(in srgb, ${p.color || 'var(--muted)'} 16%, transparent)`);
    return node;
  }

  function field(ctx, label, input, help) {
    const node = ctx.el('label', 'wide');
    node.append(ctx.el('span', '', label), input);
    if (help) node.append(ctx.el('small', 'muted', help));
    return node;
  }

  // Un tablero ya unido a otro compartido, o con tarjetas suyas, no se toca: se entra desde uno nuevo.
  // b: { invite, folder } o, sin cifrar, { folder, id, title }.
  async function joinBoard(ctx, b) {
    const empty = !ctx.view.shared && !ctx.board.cards.length && !ctx.board.epics.length;
    let { id } = ctx.board;
    if (!empty) {
      ({ board: { id } } = await ctx.api('POST', '/api/boards', { title: b.title ?? tx(ctx, 'join'), lang: ctx.lang }));
      await ctx.api('PUT', `/api/boards/${id}/extensions`, { share: {} });
    }
    try {
      await ctx.api('POST', `/api/boards/${id}/ext/share/join`, b.invite ? { invite: b.invite, folder: b.folder } : { folder: b.folder, id: b.id });
    } catch (e) {
      // El que se había creado para unirse no se queda vacío.
      if (!empty) await ctx.api('DELETE', `/api/boards/${id}`);
      throw e;
    }
    ctx.toast(tx(ctx, 'joined'));
    ctx.closeView();
    return ctx.showBoard(id);
  }

  function joinList(ctx, boards) {
    const list = ctx.el('ul', 'list');
    for (const b of boards) {
      const item = ctx.el('li', 'row');
      const text = ctx.el('span', '', b.title);
      text.append(ctx.el('span', 'sub', b.encrypted ? tx(ctx, 'needsInvite') : [b.epic && tx(ctx, 'onlyEpic', `${b.epic} ${b.epicTitle}`), tx(ctx, 'by', b.name || b.by)].filter(Boolean).join(' · ')));
      const go = b.here
        ? ctx.button(tx(ctx, 'openIt'), () => { ctx.closeView(); ctx.showBoard(b.here); })
        : ctx.button(tx(ctx, 'joinOne'), () => { go.disabled = true; ctx.run(joinBoard(ctx, b)).finally(() => { go.disabled = false; }); }, 'primary');
      go.setAttribute('aria-label', `${go.textContent}: ${b.title}`);
      item.append(text, ctx.el('span', 'spacer'), ...(b.encrypted && !b.here ? [] : [go]));
      list.append(item);
    }
    return list;
  }

  // Dónde compartir: una de las carpetas que este equipo ya sincroniza, con una nueva dentro para este tablero, u otra a mano.
  function placeChoice(ctx, { places, create }) {
    const set = ctx.el('fieldset', 'ext-list');
    set.append(ctx.el('legend', '', tx(ctx, 'where_')));
    const other = Object.assign(ctx.el('input'), { placeholder: 'C:\\Users\\…', spellcheck: false });
    const option = (value, name, ...details) => {
      const label = ctx.el('label');
      const radio = Object.assign(ctx.el('input'), { type: 'radio', name: 'place', value });
      radio.addEventListener('change', update);
      label.append(radio, ctx.el('b', '', name), ...details.filter(Boolean).map((text) => ctx.el('small', '', text)));
      set.append(label);
      return radio;
    };
    const otherBox = field(ctx, tx(ctx, 'folder'), other, tx(ctx, 'folderHelp'));
    const update = () => { otherBox.hidden = set.querySelector('input:checked')?.value !== ''; };
    if (!places.length) set.append(ctx.el('p', 'muted', tx(ctx, 'noPlaces')));
    for (const p of places) option(p.path, p.name, p.path, p.ready ? tx(ctx, 'willCreate', create) : tx(ctx, 'notReady', p.name));
    option('', tx(ctx, 'otherFolder'), places.length ? '' : tx(ctx, 'otherFolderHelp'));
    set.append(otherBox);
    (set.querySelector(`input[value="${CSS.escape(places.find((p) => p.ready)?.path ?? '')}"]`) ?? set.querySelector('input')).checked = true;
    update();
    return { node: set, read: () => { const chosen = set.querySelector('input:checked').value; return chosen ? { folder: chosen, create: true } : { folder: other.value }; } };
  }

  async function openShare(ctx, joining = false) {
    const panel = ctx.el('div', 'panel');
    panel.append(ctx.el('p', 'muted', tx(ctx, 'looking')));
    ctx.openView(tx(ctx, joining ? 'join' : 'guideShare'), panel);
    // Si no se pueden buscar, queda escribir la ruta.
    const found = await ctx.api('GET', ctx.url('places')).catch(() => ({ places: [], boards: [], create: '' }));

    const join = ctx.el('details', 'box');
    // Con uno al que unirse, casi siempre es a lo que se viene.
    join.open = joining || found.boards.some((b) => !b.here);
    const path = Object.assign(ctx.el('input'), { placeholder: 'C:\\Users\\…', spellcheck: false });
    const results = ctx.el('div', 'stack');
    const search = ctx.button(tx(ctx, 'search'), () => ctx.run(ctx.api('GET', ctx.url(`folder?path=${encodeURIComponent(path.value)}`))
      .then(({ boards }) => results.replaceChildren(boards.length ? joinList(ctx, boards) : ctx.el('p', 'muted', tx(ctx, 'none'))))));
    const elsewhere = ctx.el('details');
    elsewhere.append(ctx.el('summary', '', tx(ctx, 'elsewhere')), field(ctx, tx(ctx, 'folder'), path, tx(ctx, 'folderHelp')), search, results);
    // Con la invitación basta: lleva el código, y la carpeta se busca sola.
    const invite = Object.assign(ctx.el('textarea'), { rows: 3, spellcheck: false });
    const where = Object.assign(ctx.el('input'), { placeholder: 'C:\\Users\\…', spellcheck: false });
    const enter = ctx.button(tx(ctx, 'joinOne'), () => {
      enter.disabled = true;
      ctx.run(joinBoard(ctx, { invite: invite.value || '-', folder: where.value.trim() })).finally(() => { enter.disabled = false; });
    }, 'primary');
    const enterRow = ctx.el('div', 'row');
    enterRow.append(ctx.el('span', 'spacer'), enter);
    join.append(ctx.el('summary', '', tx(ctx, 'join')), field(ctx, tx(ctx, 'paste'), invite, tx(ctx, 'pasteHelp')), field(ctx, tx(ctx, 'folderIf'), where, tx(ctx, 'folderHelp')), enterRow,
      ...(found.boards.length ? [ctx.el('h3', '', tx(ctx, 'others')), joinList(ctx, found.boards)] : []), elsewhere);
    if (joining) return panel.replaceChildren(join);

    const place = placeChoice(ctx, found);
    const scope = ctx.el('select');
    scope.append(new Option(tx(ctx, 'whole'), ''), ...ctx.board.epics.filter((e) => !e.archived).map((e) => new Option(tx(ctx, 'epic', `${e.id} ${e.title}`), e.id)));
    // Lo que va con el tablero: las extensiones activas y, solo si se marcan, las privadas.
    const hidden = ctx.view.private ?? [];
    const going = Object.keys(ctx.board.extensions).filter((name) => name !== 'share' && !hidden.includes(name));
    const extras = ctx.el('fieldset', 'ext-list');
    extras.append(ctx.el('legend', '', tx(ctx, 'extPrivate')), ...hidden.map((name) => {
      const label = ctx.el('label');
      label.append(Object.assign(ctx.el('input'), { type: 'checkbox', value: name }), ctx.el('b', '', ctx.extTitle(name)), ctx.el('small', '', tx(ctx, 'extPrivateHelp')));
      return label;
    }));
    const roles = Object.assign(ctx.el('input'), { type: 'checkbox' });
    const withRoles = ctx.el('label', 'check');
    const rolesText = ctx.el('span', '', tx(ctx, 'rolesStart'));
    rolesText.append(ctx.el('small', 'muted', ` ${tx(ctx, 'rolesStartHelp')}`));
    withRoles.append(roles, rolesText);
    const chosen = () => [...extras.querySelectorAll('input:checked')].map((x) => x.value);
    const start = ctx.button(tx(ctx, 'start'), () => ctx.run(ctx.api('POST', ctx.url('start'), { ...place.read(), epic: scope.value, private: chosen(), roles: roles.checked }).then(async () => {
      ctx.toast(tx(ctx, 'started'));
      await ctx.refresh();
      openStatus(latest);
    })), 'primary');
    const row = ctx.el('div', 'row');
    row.append(ctx.el('span', 'spacer'), start);
    panel.replaceChildren(...(join.open ? [join] : []), place.node, field(ctx, tx(ctx, 'scope'), scope), withRoles,
      ...(going.length ? [ctx.el('p', 'muted', tx(ctx, 'extGo', going.map(ctx.extTitle).join(', ')))] : []),
      ...ctx.sharingNotes().map((text) => ctx.el('p', 'note tone-warn', text)), ...(hidden.length ? [extras] : []), row, ...(join.open ? [] : [join]));
  }

  // Lo que falta para que entren los demás: darles acceso a la carpeta y decirles cómo unirse.
  function inviteBox(ctx) {
    const box = ctx.el('details', 'box');
    box.open = !ctx.view.presence.length;
    const name = ctx.view.folder.split(/[\\/]/).at(-1);
    const steps = ctx.el('ol', 'steps');
    const step = (text, button) => { const li = ctx.el('li', '', text); const row = ctx.el('div', 'row'); row.append(button); li.append(row); steps.append(li); };
    step(tx(ctx, 'giveAccess', name), ctx.button(tx(ctx, 'showFolder'), () => ctx.run(ctx.api('POST', ctx.url('show'), {}))));
    // El código se pide antes de pulsar: el navegador solo deja copiar justo al hacerlo.
    let code = '';
    const copy = ctx.button(tx(ctx, 'copyInvite'), () => ctx.copy(tx(ctx, code ? 'invitation' : 'invitationPlain', ctx.board.title, name, ctx.homepage, code), tx(ctx, 'inviteCopied')));
    copy.disabled = true;
    ctx.api('GET', ctx.url('invite')).then((found) => { ({ code } = found); copy.disabled = false; }).catch(() => {});
    step(tx(ctx, 'sendInvite'), copy);
    box.append(ctx.el('summary', '', tx(ctx, 'invite')), steps);
    return box;
  }

  // Su parte en la ficha de la extensión (sección Extensiones): aparece al activarla.
  function guide(ctx) {
    const texts = TEXTS[ctx.lang] ?? TEXTS.en;
    const list = (tag, className, items) => {
      const node = ctx.el(tag, className);
      node.append(...items.map((text) => ctx.el('li', '', text)));
      return node;
    };
    const section = (title, content, action) => {
      const node = ctx.el('section', 'panel');
      const row = ctx.el('div', 'row');
      if (action) row.append(action);
      node.append(ctx.el('h3', '', title), content, row);
      return node;
    };
    const { shared } = ctx.view;
    const columns = ctx.el('div', 'panels');
    columns.append(
      section(texts.guideFirst, list('ol', 'steps', texts.guideFirstSteps), shared ? ctx.button(texts.guideStatus, () => openStatus(ctx)) : ctx.button(texts.guideShare, () => openShare(ctx), 'primary')),
      section(texts.guideOthers, list('ol', 'steps', texts.guideOthersSteps), shared ? null : ctx.button(texts.guideJoin, () => openShare(ctx, true))),
    );
    return { title: texts.guideTitle, nodes: [ctx.el('p', '', texts.guideLead), columns] };
  }

  function presenceLine(ctx, p) {
    const item = ctx.el('li', 'row');
    const doing = p.card ? tx(ctx, p.field ? 'editingField' : 'editing', p.card, p.field) : tx(ctx, 'online');
    item.append(personChip(ctx, p, p.name || p.by), ctx.el('span', 'muted', doing));
    return item;
  }

  // Las privadas que no van a la carpeta, con la opción de compartirlas.
  function privateList(ctx, names) {
    const list = ctx.el('ul', 'list');
    list.append(...names.map((name) => {
      const item = ctx.el('li', 'row');
      const title = ctx.extTitle(name);
      const send = ctx.button(tx(ctx, 'extSend'), async () => {
        if (!(await ctx.ask({ title: `${tx(ctx, 'extSend')}: ${title}`, text: tx(ctx, 'extSendConfirm'), ok: tx(ctx, 'extSend'), danger: true }))) return;
        await ctx.run(ctx.api('POST', ctx.url('private'), { name }).then(() => { ctx.toast(tx(ctx, 'extSent', title)); ctx.closeView(); return ctx.refresh(); }));
      });
      send.setAttribute('aria-label', `${send.textContent}: ${title}`);
      item.append(ctx.el('span', '', title), ctx.el('span', 'spacer'), send);
      return item;
    }));
    return list;
  }

  // Las que ha encendido o cambiado otra persona, con los ajustes que tendrían aquí: se acepta lo que se ve.
  function pendingList(ctx, items) {
    const list = ctx.el('ul', 'list');
    list.append(...items.map(({ name, settings, missing }) => {
      const item = ctx.el('li', 'row');
      const title = ctx.extTitle(name);
      const text = ctx.el('span', '', title);
      text.style.overflowWrap = 'anywhere';
      const chosen = Object.entries(settings).map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join(' · ') || tx(ctx, 'extNoSettings');
      text.append(ctx.el('span', 'sub', chosen));
      if (missing) {
        text.append(ctx.el('span', 'sub', tx(ctx, 'extMissing')));
        item.append(ctx.el('span'), text);
        return item;
      }
      // El panel se abre con el foco en el primer botón: sin preguntar, un Intro daría el permiso.
      const accept = ctx.button(tx(ctx, 'extAccept'), async () => {
        // Quien solo puede leer no elige: su equipo no cambia el tablero de todas formas.
        const choices = lockedBy('card', null, ctx) ? null : ctx.onlyMeChoices(name);
        const answer = await ctx.ask({ title: `${tx(ctx, 'extAccept')}: ${title}`, text: tx(ctx, choices ? 'extAcceptChoose' : 'extAcceptConfirm', chosen), choices, ok: tx(ctx, 'extAccept'), danger: true });
        if (!answer) return;
        await ctx.run(ctx.api('POST', ctx.url('accept'), { name, settings, onlyMe: !choices || answer === 'me' }).then(async () => {
          ctx.toast(tx(ctx, 'extAccepted', title));
          await ctx.refresh();
          openStatus(latest);
        }));
      });
      accept.setAttribute('aria-label', `${accept.textContent}: ${title}`);
      // El texto, en la columna que se estrecha: los ajustes pueden ser largos.
      item.append(ctx.el('span'), text, accept);
      return item;
    }));
    return list;
  }

  async function changeShare(ctx, route, body, done, ...args) {
    await ctx.api('POST', ctx.url(route), body);
    ctx.toast(tx(ctx, done, ...args));
    await ctx.refresh();
    openStatus(latest);
  }

  // La invitación lleva la clave que falta: se pega aquí mismo.
  function unlockBox(ctx) {
    const invite = Object.assign(ctx.el('textarea'), { rows: 3, spellcheck: false });
    const row = ctx.el('div', 'row');
    row.append(ctx.button(tx(ctx, 'unlock'), () => ctx.run(changeShare(ctx, 'unlock', { invite: invite.value }, 'unlocked')), 'primary'));
    return [field(ctx, tx(ctx, 'paste'), invite, tx(ctx, 'unlockHelp')), row];
  }

  // El código de una clave, en grupos de cuatro para leerlo en voz alta.
  const codeText = (print) => (print.match(/.{4}/g) ?? []).join('-');
  // Del que menos se sabe al que más: en el historial manda el primero.
  const STATES = { invalid: 'bad', unsigned: 'warn', unconfirmed: '', confirmed: 'ok', me: 'ok' };

  // Comprobar quién es y darle permiso es un solo paso. Los demás dueños los nombra el primero.
  async function giveRole(ctx, s, name) {
    const roles = [['reader', 'asReader'], ['editor', 'asEditor'], ...(ctx.view.first ? [['owner', 'asOwner']] : [])].filter(([role]) => role !== s.role);
    const role = await ctx.ask({ title: tx(ctx, 'roleOf', name), text: tx(ctx, 'roleText', name, codeText(s.print)), choices: roles.map(([id, key]) => [id, tx(ctx, key)]), ok: tx(ctx, s.role ? 'changeRole' : 'giveRole') });
    if (role) await ctx.run(changeShare(ctx, 'role', { print: s.print, role }, 'roleDone', name, tx(ctx, role)));
  }

  // Por qué no se puede cambiar algo en un tablero con permisos. En una épica compartida, lo demás del tablero es de este equipo.
  function lockedBy(kind, what, ctx) {
    const { role, epic, signers = [] } = ctx.view;
    if (role === undefined || role === 'owner') return '';
    if (kind === 'extensions' && (what?.private || what?.name === 'share')) return '';
    if (role === 'editor' && ['card', 'epic'].includes(kind)) return '';
    if (epic && (kind === 'board' || (kind === 'card' && what?.epic !== epic) || (kind === 'epic' && what?.id !== epic))) return '';
    const owners = signers.filter((s) => s.role === 'owner').map((s) => s.name || s.by);
    return tx(ctx, role === 'editor' ? 'editWhy' : role === 'reader' ? 'readWhy' : 'waitWhy', owners.join(tx(ctx, 'or')) || tx(ctx, 'someOwner'));
  }

  function signerLine(ctx, s) {
    const name = s.name || s.by;
    const withRoles = ctx.view.role !== undefined;
    const item = ctx.el('li');
    // En una sola caja que se parte en líneas: el nombre, el código y el botón no caben juntos en una pantalla estrecha.
    const what = ctx.el('span', 'row');
    what.style.gridColumn = '1 / -1';
    what.append(ctx.el('b', '', name), ctx.el('span', `chip${STATES[s.state] ? ` tone-${STATES[s.state]}` : ''}`, tx(ctx, s.state)));
    // Con permisos, que lo haya comprobado un dueño va con el papel que le ha dado.
    if (withRoles && s.print) {
      if (['confirmed', 'unconfirmed'].includes(s.state)) what.lastChild.remove();
      if (s.state !== 'invalid' || s.role) what.append(ctx.el('span', `chip ${s.role ? 'tone-info' : 'tone-warn'}`, tx(ctx, s.role || 'noRole')));
    }
    if (s.print) what.append(ctx.el('code', '', codeText(s.print)));
    item.append(what);
    if (withRoles) {
      if (s.print && !['me', 'invalid'].includes(s.state) && ctx.view.role === 'owner' && (ctx.view.first || s.role !== 'owner')) {
        const change = ctx.button(tx(ctx, s.role ? 'changeRole' : 'giveRole'), () => giveRole(ctx, s, name), s.role ? 'ghost' : 'primary');
        change.setAttribute('aria-label', `${change.textContent}: ${name}`);
        what.append(ctx.el('span', 'spacer'), change);
      }
    } else if (s.print && s.state !== 'me') {
      const sure = s.state === 'confirmed';
      const change = ctx.button(tx(ctx, sure ? 'unconfirm' : 'confirm'), async () => {
        const text = sure ? tx(ctx, 'unconfirmText', name) : tx(ctx, 'confirmText', name, codeText(s.print));
        if (await ctx.ask({ title: `${tx(ctx, sure ? 'unconfirm' : 'confirm')}: ${name}`, text, ok: tx(ctx, sure ? 'unconfirm' : 'confirm'), danger: sure })) ctx.run(changeShare(ctx, 'confirm', { print: s.print, ok: !sure }, sure ? 'unconfirmDone' : 'confirmDone', name));
      }, 'ghost');
      change.setAttribute('aria-label', `${change.textContent}: ${name}`);
      what.append(ctx.el('span', 'spacer'), change);
    }
    const twin = s.state === 'unconfirmed' && ctx.view.signers.some((x) => x !== s && x.by === s.by && ['me', 'confirmed'].includes(x.state));
    const notes = [
      s.was && tx(ctx, 'wasName', s.was), twin && tx(ctx, 'other', name), s.state === 'unsigned' && tx(ctx, 'unsignedHelp'),
      s.state === 'invalid' && tx(ctx, s.print ? 'invalidKey' : 'invalidLines', name), s.broken && tx(ctx, 'broken'),
      s.ignored && tx(ctx, s.state === 'me' ? 'myIgnored' : 'ignored', s.ignored),
    ].filter(Boolean);
    if (notes.length) item.append(Object.assign(ctx.el('span', 'sub', notes.join(' ')), { style: 'grid-column: 1 / -1' }));
    return item;
  }

  // Lo que se sabe de quien firmó un cambio del historial.
  function signedChip(ctx, signs) {
    const known = signs.map((sign) => ctx.view.signers?.find((s) => s.print === sign) ?? { state: sign, name: '' }).filter((s) => Object.hasOwn(STATES, s.state));
    const worst = Object.keys(STATES).find((state) => known.some((s) => s.state === state));
    if (!worst) return null;
    const chip = ctx.el('span', `chip${STATES[worst] ? ` tone-${STATES[worst]}` : ''}`, tx(ctx, worst));
    chip.title = [...new Set(known.map((s) => [s.name, tx(ctx, s.state)].filter(Boolean).join(': ')))].join(' · ');
    return [chip];
  }

  function openStatus(ctx) {
    const v = ctx.view;
    const epic = ctx.board.epics.find((e) => e.id === v.epic);
    const panel = ctx.el('div', 'panel');
    // Un botón que pregunta, lo hace y vuelve a enseñar cómo queda.
    const act = (key, route, done, className, body = {}) => {
      const row = ctx.el('div', 'row');
      row.append(ctx.button(tx(ctx, key), async () => {
        if (await ctx.ask({ title: tx(ctx, key), text: tx(ctx, `${key}Confirm`), ok: tx(ctx, key), danger: className === 'danger' })) ctx.run(changeShare(ctx, route, body, done));
      }, className));
      return row;
    };
    const why = lockedBy('columns', null, ctx);
    if (why && v.role !== 'editor' && !v.locked) panel.append(ctx.el('p', 'note tone-info', why));
    panel.append(
      ctx.el('div', 'subline', tx(ctx, 'where', v.folder)),
      ctx.el('div', 'subline', tx(ctx, 'what', v.epic ? tx(ctx, 'epic', `${v.epic} ${epic?.title ?? ''}`) : tx(ctx, 'whole'))),
      ctx.el('div', 'subline', tx(ctx, 'count', v.entries)),
      ctx.el('p', v.locked ? 'note tone-bad' : v.encrypted ? 'muted' : 'note tone-warn', tx(ctx, v.locked ? 'locked' : v.encrypted ? 'sealed' : 'plain')),
      ...(v.locked ? unlockBox(ctx) : v.encrypted ? [] : [act('encrypt', 'encrypt', 'encrypted', 'primary')]),
      // Con la copia de antes aún en la carpeta, primero se borra esa.
      ...(v.leaked && v.encrypted && !v.old && (v.role ?? 'owner') === 'owner' ? [ctx.el('p', 'note tone-warn', tx(ctx, 'leaked')), act('again', 'encrypt', 'againDone', 'primary')] : []),
      ...(v.pending?.length ? [ctx.el('h3', '', tx(ctx, 'extWaiting')), ctx.el('p', 'note tone-warn', tx(ctx, 'extWaitingHelp')), pendingList(ctx, v.pending)] : []),
      ...(v.late ? [ctx.el('p', 'note tone-warn', tx(ctx, 'late', v.late))] : []),
      ...(v.old ? [ctx.el('p', 'note tone-warn', tx(ctx, 'old')), act('forget', 'forget', 'forgotten', 'danger')] : []),
      ...(v.online ? [inviteBox(ctx)] : []),
      ...(v.private?.length ? [ctx.el('h3', '', tx(ctx, 'extKept')), privateList(ctx, v.private)] : []),
      ctx.el('h3', '', tx(ctx, 'people')),
    );
    if (v.presence.length) {
      const list = ctx.el('ul', 'list');
      list.append(...v.presence.map((p) => presenceLine(ctx, p)));
      panel.append(list);
    } else panel.append(ctx.el('p', 'muted', tx(ctx, 'nobody')));
    if (v.signers?.length) {
      const list = ctx.el('ul', 'list');
      list.append(...v.signers.map((s) => signerLine(ctx, s)));
      const withRoles = v.role !== undefined;
      panel.append(ctx.el('h3', '', tx(ctx, withRoles ? 'roles' : 'signers')), ctx.el('p', 'muted', tx(ctx, withRoles ? 'rolesHelp' : 'signersHelp')), list);
      if (v.first && v.signers.filter((s) => s.role === 'owner').length < 2) panel.append(ctx.el('p', 'muted', tx(ctx, 'oneOwner')));
      if (!v.signers.some((s) => s.state === 'me')) panel.append(ctx.el('p', 'muted', tx(ctx, 'myCode', codeText(v.print))));
    }
    // Con la copia de antes aún en la carpeta, primero se borra esa.
    if (v.encrypted && !v.locked && v.role === undefined && !v.old && v.online) {
      const roles = ctx.el('details', 'box');
      roles.append(ctx.el('summary', '', tx(ctx, 'rolesTitle')), ctx.el('p', '', tx(ctx, 'rolesText')), act('rolesOn', 'encrypt', 'rolesOnDone', 'primary', { roles: true }));
      panel.append(roles);
    }
    if (v.encrypted && !v.locked) {
      const out = ctx.el('details', 'box');
      out.append(ctx.el('summary', '', tx(ctx, 'outTitle')), ctx.el('p', '', tx(ctx, 'out')), ...(v.role !== undefined ? [ctx.el('p', '', tx(ctx, 'outRoles'))] : []));
      panel.append(out);
    }
    const foot = ctx.el('div', 'row');
    foot.append(ctx.el('span', 'spacer'), ctx.button(tx(ctx, 'stop'), async () => {
      if (!(await ctx.ask({ title: tx(ctx, 'stop'), text: tx(ctx, 'stopConfirm'), ok: tx(ctx, 'stop'), danger: true }))) return;
      await ctx.run(ctx.api('POST', ctx.url('stop'), {}).then(() => {
        ctx.toast(tx(ctx, 'stopped'));
        ctx.closeView();
        ctx.refresh();
      }));
    }, 'ghost danger'));
    panel.append(foot);
    ctx.openView(tx(ctx, 'sharedHint'), panel);
  }

  function personOf(ctx, id) {
    return id === ctx.me.id ? ctx.me : { name: id, color: '', ...ctx.board.people[id] };
  }

  function involved(card) {
    return [...new Set(Object.values(card.conflicts).flatMap((m) => (m.values ? m.values.map((v) => v.by) : [m.by, card.updatedBy])))];
  }

  // Marca en la cara de la tarjeta: un punto del color de cada persona que chocó.
  function conflictBadge(card, ctx) {
    const fields = Object.keys(card.conflicts ?? {});
    if (!fields.length) return null;
    const people = involved(card).map((id) => personOf(ctx, id));
    const node = ctx.el('span', 'chip tone-bad', tx(ctx, 'conflict'));
    for (const p of people) {
      const dot = ctx.el('span', '', ' ●');
      dot.style.color = inkOf(p);
      node.append(dot);
    }
    node.title = tx(ctx, 'conflictHint', people.map((p) => p.name).join(', '), fields.map((f) => fieldName(ctx, f)).join(', '));
    return node;
  }

  function fieldName(ctx, field) {
    return (TEXTS[ctx.lang] ?? TEXTS.en).fields[field] ?? field;
  }

  function valueText(ctx, field, value) {
    if (value === undefined || value === '') return tx(ctx, 'empty');
    if (field === 'column') return ctx.board.columns.find((c) => c.id === value)?.name ?? value;
    const known = (TEXTS[ctx.lang] ?? TEXTS.en).values[String(value)];
    if (known && (field === 'priority' || typeof value === 'boolean')) return known;
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  // Resolver cierra el detalle: el tablero se repinta con la tarjeta ya sin la marca.
  function resolve(ctx, node, card, body) {
    return ctx.run(ctx.api('POST', ctx.url('resolve'), { card: card.id, ...body }).then(() => {
      node.closest('dialog')?.close();
      ctx.toast(tx(ctx, 'resolved'));
      ctx.refresh();
    }));
  }

  function showMerge(text, save, open) {
    text.hidden = false;
    save.hidden = false;
    open.hidden = true;
    text.focus();
  }

  // «Tuyo / suyo» con el color de cada uno y, en un texto libre, fusionar a mano partiendo del valor aplicado.
  function fieldConflict(ctx, card, field, mark) {
    const box = ctx.el('div', 'panel');
    box.append(ctx.el('strong', '', tx(ctx, 'conflictIn', fieldName(ctx, field))), ctx.el('small', 'muted', tx(ctx, 'conflictHelp')));
    for (const v of mark.values) {
      const row = ctx.el('div', 'row');
      const who = v.by === ctx.me.id ? tx(ctx, 'yours') : tx(ctx, 'theirs', personOf(ctx, v.by).name);
      const text = ctx.el('span', '', valueText(ctx, field, v.value));
      text.style.whiteSpace = 'pre-wrap';
      row.append(personChip(ctx, personOf(ctx, v.by), who), text, ctx.el('span', 'spacer'), ctx.button(tx(ctx, 'keepThis'), () => resolve(ctx, box, card, { field, value: v.value }), 'ghost'));
      box.append(row);
    }
    if (typeof card[field] !== 'string' || ['column', 'epic', 'group', 'parent', 'priority', 'type', 'size'].includes(field)) return box;
    const text = ctx.el('textarea');
    text.value = card[field];
    text.rows = 6;
    text.hidden = true;
    const save = ctx.button(tx(ctx, 'saveMerge'), () => resolve(ctx, box, card, { field, value: text.value }), 'primary');
    save.hidden = true;
    const open = ctx.button(tx(ctx, 'merge'), () => showMerge(text, save, open), 'ghost');
    box.append(open, text, save);
    return box;
  }

  function removeCard(ctx, node, card) {
    return ctx.run(ctx.api('DELETE', `/api/boards/${encodeURIComponent(ctx.board.id)}/cards/${encodeURIComponent(card.id)}`, { version: card.version }).then(() => {
      node.closest('dialog')?.close();
      ctx.toast(tx(ctx, 'removed'));
      ctx.refresh();
    }));
  }

  function deletedConflict(ctx, card, mark) {
    const box = ctx.el('div', 'panel');
    const row = ctx.el('div', 'row');
    row.append(ctx.el('span', 'spacer'), ctx.button(tx(ctx, 'remove'), () => removeCard(ctx, box, card), 'ghost danger'), ctx.button(tx(ctx, 'keep'), () => resolve(ctx, box, card, { field: 'deleted' }), 'primary'));
    box.append(ctx.el('strong', '', tx(ctx, 'deletedTitle')), ctx.el('small', 'muted', tx(ctx, 'deletedHelp', personOf(ctx, mark.by).name, new Date(mark.at).toLocaleString(ctx.lang))), row);
    return box;
  }

  function conflictPanels(ctx, card) {
    return Object.entries(card.conflicts ?? {}).map(([field, mark]) => (field === 'deleted' ? deletedConflict(ctx, card, mark) : fieldConflict(ctx, card, field, mark)));
  }

  Atalaya.register('share', {
    locked: lockedBy,
    history: (entry, ctx) => (entry.signs ? signedChip(ctx, entry.signs) : null),
    errors: { es: [
      [/^folder must be an absolute path$/, 'escribe la ruta entera de la carpeta, como C:\\Users\\…'], [/^folder not found: (.+)$/, 'no existe la carpeta $1'],
      [/^the folder is inside a git repository .+$/, 'la carpeta está dentro de un repositorio de git: elige otra'],
      [/^extension not installed: (.+)$/, 'la extensión «$1» no está en este equipo'],
      [/^its settings have changed since .+$/, 'sus ajustes han cambiado desde que los miraste: míralos otra vez'],
      [/^that is not an invitation: .+$/, 'eso no es una invitación: pega el mensaje entero, con su código'], [/^that shared board is not in the folders .+$/, 'ese tablero no está todavía en las carpetas de este equipo: espera a que se sincronice o escribe la ruta de su carpeta'],
      [/^the invitation does not open that board: .+$/, 'esa invitación no abre el tablero: pide otra a quien te invitó'], [/^this board is encrypted: .+$/, 'ese tablero va cifrado: hace falta su invitación'],
      [/^an owner of this shared board has not given you permission yet: .+$/, 'un dueño de este tablero compartido aún no te ha dado permiso: hasta entonces solo puedes leerlo'],
      [/^you can only read this shared board: .+$/, 'en este tablero compartido solo puedes leer: pide permiso a un dueño para cambiarlo'], [/^only an owner of this shared board can change that$/, 'eso solo lo cambia un dueño de este tablero compartido'],
      [/^only the first owner can name or remove other owners$/, 'solo el primer dueño puede nombrar o quitar a otros dueños'], [/^this board is shared without permissions$/, 'este tablero se comparte sin permisos'],
      [/^nobody signs with that code on this board$/, 'nadie firma con ese código en este tablero'], [/^that code is yours$/, 'ese código es el tuyo'],
      [/^delete the earlier copy first$/, 'borra antes de la carpeta la copia de la otra vez'],
      [/^already joined in the board (.+)$/, 'ya estás en ese tablero compartido, en «$1»'], [/^this board is already shared$/, 'este tablero ya está compartido'], [/^this board is not shared$/, 'este tablero no está compartido'], [/^this board is already encrypted$/, 'este tablero ya va cifrado'], [/^that invitation is for another board$/, 'esa invitación es de otro tablero'],
      [/^there is no earlier copy to delete$/, 'ya no hay ninguna copia de antes que borrar'], [/^this board is not missing its key$/, 'a este tablero no le falta la clave'],
      [/^join from an empty board: .+$/, 'únete desde un tablero vacío: este ya tiene tarjetas o épicas'], [/^shared board not found: .+$/, 'en esa carpeta no está ese tablero compartido'],
      [/^no conflict on (\S+) of (\S+)$/, 'ese conflicto de $2 ya está resuelto'], [/^value must be one of the values in conflict.*$/, 'elige uno de los valores en conflicto'],
    ] },
    guide,
    header: (ctx) => {
      latest = ctx;
      if (!ctx.view.shared) {
        const share = ctx.button(tx(ctx, 'share'), () => openShare(ctx), 'ghost');
        share.title = tx(ctx, 'shareHint');
        return [share];
      }
      const waiting = ctx.view.pending?.filter((x) => !x.missing).length;
      const { role, signers = [] } = ctx.view;
      const joining = role === 'owner' ? signers.filter((s) => s.print && !s.role && s.state !== 'invalid').length : 0;
      const status = ctx.button([tx(ctx, 'shared'), !ctx.view.online && tx(ctx, 'offline'), role === '' && tx(ctx, 'waitTag'), role === 'reader' && tx(ctx, 'readTag'), joining && tx(ctx, 'wantIn', joining), waiting && tx(ctx, 'waiting', waiting)].filter(Boolean).join(' · '), () => openStatus(ctx), 'ghost');
      status.title = tx(ctx, 'sharedHint');
      return [status, ...ctx.view.presence.map((p) => Object.assign(personChip(ctx, p, p.name || p.by), { title: p.card ? tx(ctx, 'editing', p.card) : tx(ctx, 'online') }))];
    },
    badges: (card, ctx) => [conflictBadge(card, ctx), ...(ctx.view.presence ?? []).filter((p) => p.card === card.id).map((p) => {
      const node = personChip(ctx, p, `✎ ${p.name || p.by}`);
      node.title = tx(ctx, p.field ? 'busyField' : 'busy', p.name || p.by, p.field);
      return node;
    })].filter(Boolean),
    highlight: (card, ctx) => {
      const mark = ctx.view.recent?.[card.id];
      if (!mark?.seconds) return null;
      const p = ctx.board.people[mark.by] ?? {};
      return { color: p.color || '#888888', seconds: mark.seconds, title: tx(ctx, 'changedBy', p.name || mark.by) };
    },
    detail: (card, ctx) => {
      if (!ctx.view.shared) return null;
      endSession();
      const node = ctx.el('div', 'stack');
      node.append(...conflictPanels(ctx, card));
      for (const p of ctx.view.presence.filter((x) => x.card === card.id)) node.append(personChip(ctx, p, tx(ctx, p.field ? 'busyField' : 'busy', p.name || p.by, p.field)));
      // Quien solo lee no edita: a los demás no les sale en la tarjeta.
      if (lockedBy('card', card, ctx)) return { node, read: () => ({}) };
      session = { ctx, card: card.id, field: '', dialog: null, onFocus: null };
      session.timer = setInterval(() => report(ctx, session.card, session.field), 20000);
      report(ctx, card.id, '');
      setTimeout(() => {
        const dialog = node.closest('dialog');
        if (!dialog || !session) return;
        session.dialog = dialog;
        session.onFocus = (e) => {
          const name = e.target.name || e.target.dataset?.field || '';
          if (!name || !session || name === session.field) return;
          session.field = name;
          report(ctx, session.card, name);
        };
        dialog.addEventListener('focusin', session.onFocus);
        dialog.addEventListener('close', endSession, { once: true });
      });
      return { node, read: () => ({}) };
    },
  });
})();
