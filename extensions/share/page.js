'use strict';
// Compartir: botón para compartir el tablero o una épica, o unirse a uno de una carpeta; estado y personas conectadas; quién
// edita cada tarjeta (con su color) y cambios de otras personas resaltados un rato. Al abrir una tarjeta compartida se avisa a
// los demás de qué tarjeta y qué campo se editan, y se renueva mientras el detalle sigue abierto.
(() => {
  const TEXTS = {
    es: {
      share: '⇄ Compartir…', shareHint: 'Compartir este tablero o una épica por una carpeta compartida (OneDrive, SharePoint, unidad de red)',
      shared: '⇄ Compartido', sharedHint: 'Estado de la compartición y personas conectadas', offline: 'sin carpeta',
      folder: 'Carpeta compartida', folderHelp: 'Ruta completa de una carpeta que todos tengáis sincronizada, p. ej. la de OneDrive del equipo.',
      scope: 'Qué se comparte', whole: 'El tablero entero', epic: 'Solo la épica {0}', start: 'Compartir', started: 'Tablero compartido',
      join: 'Unirse a uno de la carpeta', joinHelp: 'Para unirte, usa un tablero vacío (sin tarjetas ni épicas): se llena con el compartido.',
      search: 'Buscar', none: 'No hay tableros compartidos en esa carpeta.', joinOne: 'Unirme', joined: 'Unido al tablero compartido',
      guideTitle: 'Compartir tableros', guideLead: 'Varias personas usan el mismo tablero, cada una desde su Atalaya. No hace falta ningún servidor: basta una carpeta que todas tengáis sincronizada, como una de OneDrive, SharePoint o la red.',
      guideFirst: 'Si el tablero es tuyo', guideFirstSteps: ['Crea una carpeta en OneDrive (o donde trabajéis) y compártela con tu equipo con permiso para editar.', 'En el Explorador de archivos, entra en ella, haz clic en la barra de direcciones y copia la ruta.', 'Pulsa «Compartir este tablero», pega la ruta y elige si compartes el tablero entero o solo una épica.'],
      guideOthers: 'Si te han invitado', guideOthersSteps: ['Comprueba que la carpeta compartida se sincroniza en tu equipo y copia su ruta, igual que arriba.', 'Crea un tablero nuevo, sin tarjetas, y activa en él esta extensión.', 'Pulsa «Unirme a un tablero», pega la ruta y usa «Unirse a uno de la carpeta».'],
      guideAfter: 'Después', guideAfterFacts: ['Los cambios llegan cuando la carpeta se sincroniza.', 'Arriba ves quién está conectado y, en cada tarjeta, quién la edita.', 'Si dos personas cambian lo mismo a la vez no se pierde nada: la tarjeta se marca con ⚠ y eliges con qué quedarte.', 'Sin conexión puedes seguir trabajando: se junta todo al volver.'],
      guideShare: 'Compartir este tablero', guideJoin: 'Unirme a un tablero', guideStatus: 'Ver cómo está compartido',
      by: 'de {0}', onlyEpic: 'épica {0}', where: 'Carpeta: {0}', what: 'Se comparte: {0}', node: 'Este equipo: {0} · {1} entradas en los diarios',
      people: 'Conectados ahora', nobody: 'Nadie más conectado.', editing: 'editando {0}', editingField: 'editando {0} ({1})', online: 'conectado',
      stop: 'Dejar de compartir', stopConfirm: 'Este tablero se queda como está ahora y deja de sincronizarse. Los demás siguen con el compartido. ¿Seguir?', stopped: 'El tablero ya no se comparte',
      busy: '{0} está editando esta tarjeta', busyField: '{0} está editando esta tarjeta ({1})', changedBy: 'Cambiado por {0}',
      conflict: '⚠ Conflicto', conflictHint: 'Cambiado a la vez por {0}: {1}', conflictIn: 'Conflicto en «{0}»',
      conflictHelp: 'Se cambió a la vez en dos sitios. Está puesto el último valor; elige con cuál quedarte.',
      yours: 'Tuyo', theirs: 'De {0}', keepThis: 'Quedarme con este', merge: 'Fusionar a mano…', saveMerge: 'Guardar la fusión',
      empty: '(vacío)', resolved: 'Conflicto resuelto', deletedTitle: 'Recuperada tras borrarse',
      deletedHelp: '{0} la borró ({1}), pero se editó después sin saberlo y ha vuelto.', keep: 'Mantenerla', remove: 'Borrarla', removed: 'Tarjeta borrada',
      fields: {
        title: 'título', description: 'descripción', column: 'columna', priority: 'prioridad', type: 'tipo', size: 'talla', estimateH: 'estimación',
        epic: 'épica', group: 'grupo', parent: 'subtarea de', blocked: 'bloqueada', archived: 'archivada',
      },
      values: { high: 'Alta', medium: 'Media', low: 'Baja', true: 'sí', false: 'no' },
    },
    en: {
      share: '⇄ Share…', shareHint: 'Share this board or an epic through a shared folder (OneDrive, SharePoint, network drive)',
      shared: '⇄ Shared', sharedHint: 'Sharing status and people connected', offline: 'no folder',
      folder: 'Shared folder', folderHelp: 'Full path of a folder you all have in sync, e.g. the team OneDrive folder.',
      scope: 'What is shared', whole: 'The whole board', epic: 'Only the epic {0}', start: 'Share', started: 'Board shared',
      join: 'Join one in the folder', joinHelp: 'To join, use an empty board (no cards or epics): it fills with the shared one.',
      search: 'Search', none: 'No shared boards in that folder.', joinOne: 'Join', joined: 'Joined the shared board',
      guideTitle: 'Share boards', guideLead: 'Several people use the same board, each from their own Atalaya. No server is needed: a folder you all have in sync is enough, such as one in OneDrive, SharePoint or the network.',
      guideFirst: 'If the board is yours', guideFirstSteps: ['Create a folder in OneDrive (or wherever you work) and share it with your team with permission to edit.', 'In File Explorer, open it, click the address bar and copy the path.', 'Press "Share this board", paste the path and choose whether to share the whole board or only an epic.'],
      guideOthers: 'If you were invited', guideOthersSteps: ['Check that the shared folder syncs on your computer and copy its path, as above.', 'Create a new board, with no cards, and enable this extension on it.', 'Press "Join a board", paste the path and use "Join one in the folder".'],
      guideAfter: 'Afterwards', guideAfterFacts: ['Changes arrive when the folder syncs.', 'At the top you see who is connected and, on each card, who is editing it.', 'If two people change the same thing at once nothing is lost: the card is marked with ⚠ and you choose what to keep.', 'You can go on working offline: everything is merged when you are back.'],
      guideShare: 'Share this board', guideJoin: 'Join a board', guideStatus: 'See how it is shared',
      by: 'by {0}', onlyEpic: 'epic {0}', where: 'Folder: {0}', what: 'Shared: {0}', node: 'This computer: {0} · {1} journal entries',
      people: 'Connected now', nobody: 'Nobody else connected.', editing: 'editing {0}', editingField: 'editing {0} ({1})', online: 'connected',
      stop: 'Stop sharing', stopConfirm: 'This board stays as it is now and stops syncing. The others go on with the shared one. Go on?', stopped: 'The board is no longer shared',
      busy: '{0} is editing this card', busyField: '{0} is editing this card ({1})', changedBy: 'Changed by {0}',
      conflict: '⚠ Conflict', conflictHint: 'Changed at the same time by {0}: {1}', conflictIn: 'Conflict in “{0}”',
      conflictHelp: 'It was changed in two places at once. The last value is applied; choose which one to keep.',
      yours: 'Yours', theirs: '{0}\'s', keepThis: 'Keep this one', merge: 'Merge by hand…', saveMerge: 'Save the merge',
      empty: '(empty)', resolved: 'Conflict resolved', deletedTitle: 'Back after being deleted',
      deletedHelp: '{0} deleted it ({1}), but it was edited afterwards without knowing and came back.', keep: 'Keep it', remove: 'Delete it', removed: 'Card deleted',
      fields: {
        title: 'title', description: 'description', column: 'column', priority: 'priority', type: 'type', size: 'size', estimateH: 'estimate',
        epic: 'epic', group: 'group', parent: 'subtask of', blocked: 'blocked', archived: 'archived',
      },
      values: { high: 'High', medium: 'Medium', low: 'Low', true: 'yes', false: 'no' },
    },
  };
  const tx = (ctx, key, ...args) => String(TEXTS[ctx.lang]?.[key] ?? TEXTS.en[key]).replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
  // Detalle abierto: qué tarjeta y campo se anuncian, y el temporizador que lo renueva.
  let session = null;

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

  function personChip(ctx, p, text) {
    const node = ctx.el('span', 'chip', text);
    node.style.setProperty('--c', p.color || 'var(--muted)');
    node.style.setProperty('--cs', `color-mix(in srgb, ${p.color || 'var(--muted)'} 16%, transparent)`);
    return node;
  }

  function field(ctx, label, input, help) {
    const node = ctx.el('label', 'wide');
    node.append(ctx.el('span', '', label), input);
    if (help) node.append(ctx.el('small', 'muted', help));
    return node;
  }

  function joinList(ctx, folder, boards) {
    if (!boards.length) return ctx.el('p', 'muted', tx(ctx, 'none'));
    const list = ctx.el('ul', 'list');
    for (const b of boards) {
      const item = ctx.el('li', 'row');
      const text = ctx.el('span', '', b.title);
      text.append(ctx.el('span', 'sub', [b.epic && tx(ctx, 'onlyEpic', `${b.epic} ${b.epicTitle}`), tx(ctx, 'by', b.name || b.by)].filter(Boolean).join(' · ')));
      item.append(text, ctx.el('span', 'spacer'), ctx.button(tx(ctx, 'joinOne'), () => ctx.run(ctx.api('POST', ctx.url('join'), { folder, id: b.id }).then(() => {
        ctx.toast(tx(ctx, 'joined'));
        ctx.closeView();
        ctx.refresh();
      })), 'primary'));
      list.append(item);
    }
    return list;
  }

  function openShare(ctx, joining = false) {
    const folder = ctx.el('input');
    folder.placeholder = 'C:\\Users\\…\\OneDrive\\…';
    const scope = ctx.el('select');
    scope.append(new Option(tx(ctx, 'whole'), ''), ...ctx.board.epics.filter((e) => !e.archived).map((e) => new Option(tx(ctx, 'epic', `${e.id} ${e.title}`), e.id)));
    const start = ctx.button(tx(ctx, 'start'), () => ctx.run(ctx.api('POST', ctx.url('start'), { folder: folder.value, epic: scope.value }).then(() => {
      ctx.toast(tx(ctx, 'started'));
      ctx.closeView();
      ctx.refresh();
    })), 'primary');
    const found = ctx.el('div', 'stack');
    const search = ctx.button(tx(ctx, 'search'), () => ctx.run(ctx.api('GET', ctx.url(`folder?path=${encodeURIComponent(folder.value)}`)).then(({ boards }) => found.replaceChildren(joinList(ctx, folder.value, boards)))));
    const join = ctx.el('details', 'box');
    join.open = joining;
    join.append(ctx.el('summary', '', tx(ctx, 'join')), ctx.el('p', 'muted', tx(ctx, 'joinHelp')), search, found);
    const panel = ctx.el('div', 'panel');
    panel.append(field(ctx, tx(ctx, 'folder'), folder, tx(ctx, 'folderHelp')), field(ctx, tx(ctx, 'scope'), scope), ctx.el('div', 'row'), join);
    panel.querySelector('.row').append(ctx.el('span', 'spacer'), start);
    ctx.openView(tx(ctx, 'shareHint'), panel);
  }

  // Pestaña de la guía de la página: aparece al activar la extensión.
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
    return { title: texts.guideTitle, nodes: [ctx.el('p', '', texts.guideLead), columns, ctx.el('h3', 'muted', texts.guideAfter), list('ul', 'facts', texts.guideAfterFacts)] };
  }

  function presenceLine(ctx, p) {
    const item = ctx.el('li', 'row');
    const doing = p.card ? tx(ctx, p.field ? 'editingField' : 'editing', p.card, p.field) : tx(ctx, 'online');
    item.append(personChip(ctx, p, p.name || p.by), ctx.el('span', 'muted', doing));
    return item;
  }

  function openStatus(ctx) {
    const v = ctx.view;
    const epic = ctx.board.epics.find((e) => e.id === v.epic);
    const panel = ctx.el('div', 'panel');
    panel.append(
      ctx.el('div', 'subline', tx(ctx, 'where', v.folder)),
      ctx.el('div', 'subline', tx(ctx, 'what', v.epic ? tx(ctx, 'epic', `${v.epic} ${epic?.title ?? ''}`) : tx(ctx, 'whole'))),
      ctx.el('div', 'subline', tx(ctx, 'node', v.node, v.entries)),
      ctx.el('h3', '', tx(ctx, 'people')),
    );
    if (v.presence.length) {
      const list = ctx.el('ul', 'list');
      list.append(...v.presence.map((p) => presenceLine(ctx, p)));
      panel.append(list);
    } else panel.append(ctx.el('p', 'muted', tx(ctx, 'nobody')));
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
      dot.style.color = p.color || 'var(--muted)';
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
    errors: { es: [
      [/^folder must be an absolute path$/, 'escribe la ruta entera de la carpeta, como C:\\Users\\…'], [/^folder not found: (.+)$/, 'no existe la carpeta $1'],
      [/^the folder is inside a git repository .+$/, 'la carpeta está dentro de un repositorio de git que no la ignora: elige otra'],
      [/^this board is already shared$/, 'este tablero ya está compartido'], [/^this board is not shared$/, 'este tablero no está compartido'],
      [/^join from an empty board: .+$/, 'únete desde un tablero vacío: este ya tiene tarjetas o épicas'], [/^shared board not found: .+$/, 'en esa carpeta no está ese tablero compartido'],
      [/^no conflict on (\S+) of (\S+)$/, 'ese conflicto de $2 ya está resuelto'], [/^value must be one of the values in conflict.*$/, 'elige uno de los valores en conflicto'],
    ] },
    guide,
    header: (ctx) => {
      if (!ctx.view.shared) {
        const share = ctx.button(tx(ctx, 'share'), () => openShare(ctx), 'ghost');
        share.title = tx(ctx, 'shareHint');
        return [share];
      }
      const status = ctx.button(`${tx(ctx, 'shared')}${ctx.view.online ? '' : ` · ${tx(ctx, 'offline')}`}`, () => openStatus(ctx), 'ghost');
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
