// @ts-check
'use strict';
// Los tableros abiertos y lo que se les puede pedir: las rutas /api/boards, /api/me y /api/prefs, cada escritura con su versión y su
// apunte en el historial, y los ganchos de las extensiones. No sabe de ficheros ni de HTTP: guarda en el store que le dan. En el
// servidor es el disco (server.js); en la demo de la web, la memoria del navegador (web/demo.js).
/** @import { Board, Card, Change, Column, Entry, Epic, Kind, Lang, Manifest, ServerContext, ExtensionServer, User } from '../extensions/atalaya' */
(() => {
  /** @type {typeof import('./rules.js')} */
  const {
    MODES, CARD_DEFAULTS, EPIC_DEFAULTS, SYSTEM_LANG, startTexts, httpError, newBoard, upgrade, syncCards, syncEpics,
    SETTING_TYPES, fieldDefaults, cleanColor, cleanCard, checkCard, cleanColumn, columnWith, cleanEpic, cleanCatalogs, cleanRename,
    cardsToRename, setInCards, checkVersion, stamped, cardsToMove, moveIntoEpic, endOrder, stateOf, setState, sameState,
    undoSteps, statesBefore, toolName, dayOf, checkDay, recap, touch, renumber, slug, toMarkdown, parseImport, mergeImport, applyImport, arrivalWarnings,
  } = typeof module === 'object' ? require('./rules.js') : /** @type {any} */ (globalThis).AtalayaRules;

  /**
   * @typedef {{ name: string, private?: boolean, origin?: object | null, package?: string, manifest: Manifest, server: ExtensionServer }} Extension
   * @typedef {{ save(board: Board, entry?: Entry): void, history(boardId: string): Entry[], remove(boardId: string): void, saveUser(user: User): void, savePrefs(prefs: object): void }} Store
   */

  // store.save: el tablero y, si lo hay, el apunte de su historial: los dos o ninguno.
  // list: los tableros guardados; unreadable: los que no se han podido leer, para decirlo. registry y packages: las extensiones y los paquetes que hay, por nombre. notify(id): ese tablero ha
  // cambiado. forExtension(ext): lo que el equipo pone en el contexto de cada extensión (su carpeta, cómo escribir en ella).
  /**
   * @param {{ list?: Board[], unreadable?: { id: string, title: string }[], user: User, prefs?: Record<string, any>, store: Store, registry?: Map<string, Extension>, packages?: Map<string, { manifest: Record<string, any> }>,
   *   now?: () => Date, services?: Record<string, any>, notify?: (boardId: string) => void, forExtension?: (ext: Extension) => object }} options
   */
  function createBoards({ list = [], unreadable = [], user, prefs = {}, store, registry = new Map(), packages = new Map(), now = () => new Date(), services = {}, notify = () => {}, forExtension = () => ({}) }) {
    /** @param {Extension} ext */
    const nameInLogs = (ext) => (ext.private ? 'a private extension' : ext.name);
    /** @param {Board} board @returns {Extension[]} */
    const activeOf = (board) => Object.keys(board.extensions).map((n) => registry.get(n)).filter((e) => e !== undefined);
    /** @param {Board} board @param {'card' | 'epic'} kind */
    const specsOf = (board, kind) => Object.assign({}, ...activeOf(board).map((e) => e.manifest.fields?.[kind] ?? {}));
    // Los campos de las extensiones activas que falten se rellenan con su valor por defecto, sin pasar por el historial.
    /** @param {Board} board */
    const fillDefaults = (board) => {
      const card = fieldDefaults(specsOf(board, 'card'));
      const epic = fieldDefaults(specsOf(board, 'epic'));
      board.cards = board.cards.map((c) => ({ ...structuredClone(card), ...c }));
      board.epics = board.epics.map((e) => ({ ...structuredClone(epic), ...e }));
      return board;
    };

    // Lo que una extensión deja guardar en el tablero de sus datos (su keep), que en uno compartido ven todos. Se aplica al abrirlo y en
    // cada escritura, también a lo que llega de otro equipo o de una copia.
    /** @param {string} name @param {any} data */
    const keep = (name, data) => (data && registry.get(name)?.server.keep?.(data)) ?? data;
    /** @param {Board} board @param {string[]} [names] */
    const keepOnly = (board, names = Object.keys(board.ext)) => {
      for (const name of names) if (board.ext[name]) board.ext[name] = keep(name, board.ext[name]);
      return board;
    };
    /** @param {{ kind: string }[]} changes */
    const extensionsIn = (changes) => changes.filter((c) => c.kind.startsWith('ext:')).map((c) => c.kind.slice(4));

    // Lo que llega de otro equipo no pasa por cleanCard: un campo que falta, o que no es de su tipo, queda con su valor por defecto. Si no,
    // una tarjeta rota no dejaría abrir el tablero.
    /** @type {Record<string, (v: any, usual: any) => boolean>} */
    const FITS = { text: (v) => typeof v === 'string', list: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'), number: (v) => Number.isFinite(v), object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v), json: (v, usual) => Array.isArray(v) || !Array.isArray(usual) };
    /** @param {Board} board @param {'card' | 'epic'} kind @param {Record<string, any>} item */
    const mend = (board, kind, item) => {
      const specs = specsOf(board, kind);
      for (const [f, value] of Object.entries({ ...(kind === 'card' ? CARD_DEFAULTS : EPIC_DEFAULTS), ...fieldDefaults(specs) })) {
        if (item[f] === undefined || (specs[f] && !FITS[specs[f].type](item[f], value))) item[f] = structuredClone(value);
      }
    };

    // El título, el modo y el plazo de archivado, con la marca de lo que dicen, como las columnas.
    /** @param {Board} board */
    const settingsOf = (board) => stamped(stateOf(board, 'board', null));

    // Extensiones de un tablero: todas existen y el tablero tiene las columnas con los roles que piden.
    /** @param {Board} board @param {any} map */
    const checkExtensions = (board, map) => {
      if (!map || typeof map !== 'object' || Array.isArray(map)) throw httpError('extensions must be an object {name: settings}');
      for (const [name, settings] of Object.entries(map)) {
        const ext = registry.get(name);
        // Una que ya tenía el tablero y ya no se carga (desinstalada a mano, o de otra versión de Atalaya) se queda como estaba.
        if (!ext && Object.hasOwn(board.extensions, name) && JSON.stringify(settings) === JSON.stringify(board.extensions[name])) continue;
        if (!ext) throw httpError(`extension not found: ${name}`);
        if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw httpError(`settings of ${name} must be an object`);
        for (const [key, spec] of Object.entries(ext.manifest.settings ?? {})) {
          if (settings[key] !== undefined && !SETTING_TYPES[spec.type](settings[key])) throw httpError(`setting ${key} of ${name} must be a ${spec.type === 'list' ? 'list of texts' : spec.type}`);
        }
        // Los de una exclusiva (share: en qué carpeta se comparte) solo los pone ella: ni la API, ni una IA, ni un paquete.
        if (ext.manifest.exclusive && Object.keys(settings).length && JSON.stringify(settings) !== JSON.stringify(board.extensions[name])) throw httpError(`the settings of ${name} are only changed from its own panel`);
        const missing = (ext.manifest.roles ?? []).filter((role) => !board.columns.some((c) => c.role === role));
        if (missing.length) throw httpError(`extension ${name} needs columns with roles: ${missing.join(', ')}`);
        const required = (ext.manifest.requires ?? []).filter((other) => !map[other]);
        if (required.length) throw httpError(`extension ${name} needs the extensions: ${required.join(', ')}`);
      }
      return structuredClone(map);
    };

    // Una columna tal como la trae un paquete, que lo ha escrito otra persona: su límite tiene que ser un número.
    /** @param {Partial<Column>} column */
    const seedColumn = (column) => columnWith({ id: crypto.randomUUID().slice(0, 8), name: '', role: '', color: '', ...column }, cleanColumn({ limit: column.limit }));

    // Lo que un paquete añade a un tablero que ya existe. Solo añade: lo que choca se queda como lo tiene el tablero (keep), y lo que
    // impide que funcione se dice antes (problems). next: las partes que cambian, [[kind, valor]…].
    /** @param {Board} board @param {Record<string, any>} manifest @returns {{ add: object[], keep: object[], problems: string[], next: [kind: any, value: any][] }} */
    const planPackage = (board, manifest) => {
      const seed = manifest.board ?? {};
      /** @type {[object[], object[], string[]]} */
      const [add, keep, problems] = [[], [], []];
      const after = structuredClone({ columns: board.columns, catalogs: board.catalogs, extensions: board.extensions });
      /** @param {unknown} a @param {unknown} b */
      const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      /** @param {unknown} x */
      const lower = (x) => String(x).toLowerCase();
      // Una columna es la misma si tiene el mismo rol o, sin él, el mismo nombre; las nuevas van detrás de la que les precede.
      let at = 0;
      for (const column of seed.columns ?? []) {
        let twin = after.columns.findIndex((c) => column.role && c.role === column.role);
        if (twin < 0) twin = after.columns.findIndex((c) => lower(c.name) === lower(column.name));
        if (twin >= 0) {
          const mine = after.columns[twin];
          if (column.role && mine.role !== column.role) keep.push({ kind: 'role', name: mine.name, mine: mine.role, theirs: column.role });
          at = twin + 1;
          continue;
        }
        const id = !column.id || after.columns.some((c) => c.id === column.id) ? crypto.randomUUID().slice(0, 8) : column.id;
        after.columns.splice(at++, 0, seedColumn({ ...column, id }));
        add.push({ kind: 'column', name: column.name });
      }
      for (const list of /** @type {const} */ (['types', 'validations'])) {
        for (const name of seed.catalogs?.[list] ?? []) {
          if (after.catalogs[list].some((x) => lower(x) === lower(name))) continue;
          after.catalogs[list].push(name);
          add.push({ kind: list, name });
        }
      }
      for (const size of seed.catalogs?.sizes ?? []) {
        const mine = after.catalogs.sizes.find((s) => s.id === size.id);
        if (!mine) { after.catalogs.sizes.push({ ...size }); add.push({ kind: 'sizes', name: size.id }); }
        else if (mine.hours !== size.hours) keep.push({ kind: 'sizes', name: size.id, mine: mine.hours, theirs: size.hours });
      }
      for (const [name, settings] of Object.entries(manifest.extensions ?? {})) {
        const mine = after.extensions[name];
        if (!mine) { after.extensions[name] = structuredClone(settings); add.push({ kind: 'extension', name }); continue; }
        for (const [key, value] of Object.entries(settings)) {
          if (mine[key] === undefined) { mine[key] = structuredClone(value); add.push({ kind: 'setting', name, key }); }
          else if (!equal(mine[key], value)) keep.push({ kind: 'setting', name, key, mine: mine[key], theirs: value });
        }
      }
      /** @type {[string, any][]} */
      const next = Object.entries(after).filter(([kind, value]) => !equal(value, board[/** @type {keyof typeof after} */ (kind)]));
      for (const [name, data] of Object.entries(seed.ext ?? {})) {
        if (!Object.keys(board.ext[name] ?? {}).length) { next.push([`ext:${name}`, structuredClone(data)]); add.push({ kind: 'data', name }); }
        else if (!equal(board.ext[name], data)) keep.push({ kind: 'data', name });
      }
      try { checkExtensions({ ...board, ...after, extensions: board.extensions }, after.extensions); } catch (e) { problems.push(e.message); }
      return { add, keep, problems, next };
    };

    /** @param {string} id */
    const getBoard = (id) => {
      const board = boards.get(id);
      if (!board) throw httpError(`board not found: ${id}`, 404);
      return board;
    };
    /** @param {Board} board @param {'card' | 'epic'} kind @param {string} id */
    const find = (board, kind, id) => {
      const item = stateOf(board, kind, id);
      if (!item) throw httpError(`${kind} not found: ${id}`, 404);
      return item;
    };

    // Lo que recibe cada gancho de una extensión. touch y commit escriben como el núcleo. Lo que escribe una tarea periódica
    // (auto) queda con via: <extensión> y no se deshace con undo; una ruta puede marcarlo igual con commit({via}).
    /** @param {Board} board @param {Extension} ext @param {Change[]} changes @param {{ auto?: boolean, [more: string]: any }} [options] @returns {any} */
    const context = (board, ext, changes, { auto = false, with: tool = '', ...extra } = {}) => ({
      board,
      name: ext.name,
      user,
      // Idioma de la página, para los textos que una extensión deja en el tablero.
      lang: prefs.lang || SYSTEM_LANG,
      services,
      error: httpError,
      now,
      config: board.extensions[ext.name] ?? {},
      data: () => (board.ext[ext.name] ??= {}),
      touch: (/** @type {Kind} */ kind, /** @type {string | null} */ id = null) => touch(board, changes, kind, id),
      commit: (more = {}) => {
        const entry = commit(board, changes, { ...(auto ? { via: ext.name } : {}), ...(tool ? { with: tool } : {}), ...more });
        changes.length = 0;
        return entry;
      },
      column: (/** @type {string} */ role) => board.columns.find((c) => c.role === role),
      rank: (/** @type {string} */ columnId) => board.columns.findIndex((c) => c.id === columnId),
      move: (/** @type {Card} */ card, /** @type {string} */ column) => {
        touch(board, changes, 'card', card.id);
        Object.assign(card, { column, order: endOrder(board, column, card.id) });
      },
      createCard: (/** @type {Partial<Card>} */ fields) => createCard(board, changes, fields),
      // Sustituye (o quita, con null) una tarjeta, una épica o una parte del tablero, pasando por el historial.
      set: (/** @type {Kind} */ kind, /** @type {string | null} */ id, /** @type {any} */ value) => {
        touch(board, changes, kind, id);
        setState(board, kind, id, value);
        if (kind === 'extensions') fillDefaults(board);
      },
      use: (/** @type {string} */ name) => registry.get(name)?.server.api,
      keep,
      // Lo que al compartir no sale de este equipo: las extensiones privadas del tablero, con sus campos, y los ajustes private.
      unshared: () => {
        const active = activeOf(board);
        /** @param {Extension} e @param {'card' | 'epic'} kind */
        const keys = (e, kind) => Object.keys(e.manifest.fields?.[kind] ?? {});
        return {
          extensions: active.filter((e) => e.private).map((e) => ({ name: e.name, card: keys(e, 'card'), epic: keys(e, 'epic') })),
          settings: Object.fromEntries(active.map((e) => [e.name, Object.entries(e.manifest.settings ?? {}).filter(([, s]) => s.private).map(([key]) => key)])),
        };
      },
      // Si otro miembro de un tablero compartido puede encenderla o cambiar sus ajustes sin más ('free'): solo las que no hacen más que
      // cambiar el tablero. Las que usan un programa con la sesión de la persona, o ha instalado ella, hay que aceptarlas ('ask'). Una que
      // aquí no está ('missing') tampoco se apunta: al instalarla se encendería sola, con los ajustes de otro.
      consentOf: (/** @type {string} */ name) => {
        const e = registry.get(name);
        return !e ? 'missing' : e.manifest.programs?.length || e.origin || e.package || e.private ? 'ask' : 'free';
      },
      // Los demás tableros, solo para mirar sus ajustes.
      others: () => [...boards.values()].filter((b) => b !== board).map(({ id, title, extensions }) => ({ id, title, config: structuredClone(extensions[ext.name] ?? {}) })),
      ...forExtension(ext),
      notify: () => notify(board.id),
      ...extra,
    });
    // Crea una tarjeta sin cerrar la escritura: la usan la API y las extensiones (ctx.createCard).
    /** @param {Board} board @param {Change[]} changes @param {Record<string, any>} body */
    const createCard = (board, changes, body) => {
      const specs = specsOf(board, 'card');
      const clean = cleanCard(body, specs);
      if (!clean.title) throw httpError('title is required');
      // Sin version ni updatedAt todavía: los pone commit.
      /** @type {Card} */
      const card = /** @type {any} */ ({
        id: `T-${board.next.T}`,
        ...structuredClone(CARD_DEFAULTS),
        ...fieldDefaults(specs),
        column: board.columns[0].id,
        validations: board.catalogs.validations.map((name) => ({ name, ok: false })),
        creator: user.id,
        owners: [user.id],
        createdAt: now().toISOString(),
        ...clean,
      });
      // Una subtarea hereda de su padre la épica y el grupo si no trae los suyos, y los campos de extensión con inherit.
      const parent = board.cards.find((c) => c.id === card.parent);
      if (parent && clean.epic === undefined) Object.assign(card, { epic: parent.epic, group: clean.group ?? parent.group });
      for (const [f, spec] of Object.entries(specs)) if (parent && spec.inherit && clean[f] === undefined) card[f] = structuredClone(parent[f]);
      if (clean.size && clean.estimateH === undefined) card.estimateH = board.catalogs.sizes.find((s) => s.id === clean.size)?.hours ?? 0;
      if (clean.order === undefined) card.order = endOrder(board, card.column);
      checkCard(board, card);
      validateCard(board, card, body, null);
      board.next.T++;
      touch(board, changes, 'card', card.id);
      board.cards.push(card);
      renumber(board, changes, card.column);
      return card;
    };
    // Si una extensión falla a medias, lo que tocó vuelve a como estaba.
    /** @param {Board} board @param {Change[]} changes */
    const rollback = (board, changes) => {
      for (const c of [...changes].reverse()) setState(board, c.kind, c.id, structuredClone(c.before));
      changes.length = 0;
    };
    // Las tarjetas que apuntan a algo que no está en el tablero: su columna, su épica, su tipo…
    /** @param {Board} board */
    const broken = (board, byId = new Map(board.cards.map((c) => [c.id, c]))) => board.cards.filter((card) => {
      try { return checkCard(board, card, byId); } catch { return true; }
    }).map((card) => card.id);

    // Qué cambiaría al volver a como estaba el tablero justo después de una entrada del historial, sin escribir nada. Las extensiones y
    // sus ajustes no vuelven (kept): encender una, o dónde se comparte el tablero, se decide aparte. Tampoco el modo.
    /** @param {Board} board @param {Entry[]} since lo que ha pasado después @returns {{ changes: Entry['changes'], kept: boolean }} */
    const planBack = (board, since) => {
      const shared = board.mode === 'shared';
      // Antes de compartirlo o de unirse, el tablero era otro: volver ahí cambiaría a todos lo que nunca vieron.
      if (shared && since.some((e) => e.changes.some((c) => c.kind === 'board' && c.before?.mode !== c.after?.mode))) throw httpError('the board was not shared yet then', 409);
      const next = structuredClone(board);
      /** @type {Change[]} */
      const changes = [];
      const states = statesBefore(since);
      for (const { kind, id, before } of states.filter((c) => c.kind !== 'extensions')) {
        touch(next, changes, kind, id);
        setState(next, kind, id, structuredClone(kind === 'board' ? { ...before, mode: board.mode } : before));
      }
      if (shared && !next.cards.length && !next.epics.length && board.cards.length + board.epics.length) throw httpError('that would empty the shared board for everyone', 409);
      checkExtensions(next, next.extensions);
      keepOnly(next, extensionsIn(changes));
      const already = broken(board);
      const lost = broken(next).find((card) => !already.includes(card));
      if (lost) throw httpError(`the history is not complete: ${lost} would point to something that is gone`, 409);
      syncCards(next, changes, now().toISOString());
      syncEpics(next, changes);
      return {
        changes: changes.map((c) => ({ ...c, after: structuredClone(stateOf(next, c.kind, c.id)) })).filter((c) => !sameState(c.before, c.after)),
        kept: states.some((c) => c.kind === 'extensions' && !sameState(c.before, board.extensions)),
      };
    };

    /** @param {'validateCard' | 'validateEpic'} hook @returns {(board: Board, item: any, input: any, before: any) => void} */
    const validateWith = (hook) => (board, item, input, before) => {
      for (const ext of activeOf(board)) ext.server[hook]?.(item, input, context(board, ext, [], { before }));
    };
    const validateCard = validateWith('validateCard');
    const validateEpic = validateWith('validateEpic');

    // Cierra una escritura: sube la versión de las tarjetas y épicas cambiadas, guarda, apunta en el historial y avisa a las páginas.
    // Antes, onChange de cada extensión activa puede completar lo cambiado, salvo al deshacer y al importar una copia JSON (hooks
    // false), que ya traen lo que completaron las extensiones.
    // Una escritura ajena (foreign: la trae una extensión de otro sitio, p. ej. otro equipo) tampoco pasa por onChange, y sus
    // tarjetas conservan el autor y la hora que traen: solo sube su versión. Después de guardar, onCommit de cada extensión
    // activa recibe la entrada.
    let written = '';
    // La IA de la petición en curso; vacío, la página.
    let client = '';
    // Lo próximo que se puede deshacer y rehacer en cada tablero, para que la página lo diga sin leer el historial cada vez.
    const steps = new Map();
    /** @param {string} id @param {Entry} entry @param {boolean} [back] */
    const brief = (id, { changes, with: tool }, back = false) => ({ id, change: back ? { ...changes[0], before: changes[0].after, after: changes[0].before } : changes[0], count: changes.length, ...(tool && { with: tool }) });
    /** @param {Board} board */
    const nextSteps = (board) => {
      if (!steps.has(board.id)) {
        const { undo, redo } = undoSteps(store.history(board.id), user.id);
        const last = [...undo].at(-1);
        const undone = [...redo].at(-1);
        steps.set(board.id, { undo: last ? brief(last[0], last[1]) : null, redo: undone ? brief(undone[0], undone[1], true) : null });
      }
      return steps.get(board.id);
    };
    /** @param {Board} board @param {Change[]} changes @param {Partial<Entry>} [extra] @param {boolean} [hooks] @param {boolean} [sweep] @returns {Entry | null} */
    const commit = (board, changes, extra = {}, hooks = !extra.undoes && !extra.redoes && !extra.foreign, sweep = false) => {
      try {
        if (hooks) for (const ext of activeOf(board)) ext.server.onChange?.(changes.slice(), context(board, ext, changes, { via: extra.via ?? '' }));
        keepOnly(board, extensionsIn(changes));
      } catch (e) {
        rollback(board, changes);
        throw e;
      }
      const at = now().toISOString();
      if (extra.foreign) {
        for (const { kind, id } of changes) {
          const item = kind === 'card' || kind === 'epic' ? stateOf(board, kind, id) : null;
          if (item) mend(board, /** @type {'card' | 'epic'} */ (kind), item);
        }
      }
      syncCards(board, changes, at, sweep);
      syncEpics(board, changes);
      /** @type {Entry['changes']} */
      const done = [];
      for (const change of changes) {
        const current = stateOf(board, change.kind, change.id);
        if (sameState(change.before, current)) continue;
        const version = (change.before?.version ?? current?.version ?? 0) + 1;
        if (change.kind === 'epic' && current) current.version = version;
        if (change.kind === 'card' && current) Object.assign(current, extra.foreign ? { version } : { version, updatedAt: at, updatedBy: user.id });
        done.push({ ...change, after: structuredClone(current) });
      }
      if (!done.length) return null;
      // Lo que alguna extensión no deja hacer a esta persona (share, en un tablero con permisos). Vale también para deshacer e importar.
      const why = extra.foreign ? '' : activeOf(board).map((ext) => ext.server.refuses?.({ changes: done, ...extra }, context(board, ext, []))).find(Boolean);
      if (why) {
        rollback(board, changes);
        throw httpError(why, 403);
      }
      const people = structuredClone(board.people);
      board.people[user.id] = { name: user.name, color: user.color };
      // Con qué IA lo ha hecho la persona. Lo que se escribe solo (via) no lo hace nadie, y de lo de otro equipo lo dice quien lo trae.
      const tool = toolName(extra.foreign ? extra.with : extra.via ? '' : extra.with ?? client);
      /** @type {Entry} */
      const entry = { id: crypto.randomUUID(), at, by: user.id, changes: done, ...extra, with: tool || undefined };
      // Si no se puede guardar, el tablero en memoria vuelve a como estaba: memoria, disco e historial siguen iguales.
      try {
        store.save(board, entry);
      } catch (e) {
        rollback(board, changes);
        board.people = people;
        throw e;
      }
      written = entry.id;
      if (entry.undoes || entry.redoes) steps.delete(board.id);
      else if (entry.by === user.id && !entry.via) steps.set(board.id, { undo: brief(entry.id, entry), redo: null });
      notify(board.id);
      for (const ext of activeOf(board).filter((e) => e.server.onCommit)) {
        try {
          ext.server.onCommit?.(entry, context(board, ext, []));
        } catch (e) {
          console.error('Atalaya: onCommit of %s failed on %s:', nameInLogs(ext), board.title, ext.private ? e.message : e);
        }
      }
      return entry;
    };

    /** @param {string} route @param {string[]} ids @param {URLSearchParams} query */
    const read = (route, ids, query) => {
      switch (route) {
        case 'me': return { user };
        case 'prefs': return { prefs };
        case 'boards': return { boards: [...boards.values()].map(({ id, title, mode }) => ({ id, title, mode })), ...(unreadable.length ? { unreadable: unreadable.map(({ id, title }) => ({ id, title })) } : {}) };
        case 'boards/:': {
          const board = getBoard(ids[0]);
          // Una extensión que falla no deja sin abrir el tablero.
          /** @param {Extension} e */
          const viewOf = (e) => {
            try { return e.server.view?.(context(board, e, [])); } catch (error) {
              console.error('Atalaya: view of %s failed on %s: %s', nameInLogs(e), board.title, error.message);
              return {};
            }
          };
          const views = Object.fromEntries(activeOf(board).filter((e) => e.server.view).map((e) => [e.name, viewOf(e)]));
          return { board: { ...board, version: settingsOf(board).version, columns: board.columns.map(stamped), catalogs: stamped(board.catalogs) }, views, ...nextSteps(board) };
        }
        case 'boards/:/history': {
          getBoard(ids[0]);
          const cardId = query.get('card');
          const limit = Number(query.get('limit')) || 200;
          const entries = store.history(ids[0]).filter((e) => !cardId || e.changes.some((c) => c.kind === 'card' && c.id === cardId));
          return { entries: entries.reverse().slice(0, limit) };
        }
        // Lo que se hizo entre dos días; sin fechas, el último con cambios. Cada extensión activa puede añadir lo suyo (recap).
        case 'boards/:/recap': {
          const board = getBoard(ids[0]);
          const [from, to] = ['from', 'to'].map((name) => query.get(name) ?? '');
          for (const day of [from, to]) if (day) checkDay(day);
          if (from && to && from > to) throw httpError(`the period ends before it starts: ${from}, ${to}`);
          const found = recap(board, store.history(board.id), { from, to, today: dayOf(now()) });
          /** @type {Record<string, any>} */
          const extensions = {};
          for (const ext of activeOf(board).filter((e) => e.server.recap)) {
            try { extensions[ext.name] = ext.server.recap?.(context(board, ext, []), { from: found.from, to: found.to }); } catch (e) {
              console.error('Atalaya: recap of %s failed on %s: %s', nameInLogs(ext), board.title, ext.private ? '' : e.message);
            }
          }
          return { ...found, extensions };
        }
        case 'boards/:/export': {
          const board = getBoard(ids[0]);
          const format = query.get('format') ?? 'md';
          if (format === 'json') return { content: `${JSON.stringify(board, null, 2)}\n`, filename: `${slug(board.title)}.json` };
          if (format !== 'md') throw httpError('format must be md or json');
          const epic = query.get('epic') ?? undefined;
          const card = query.get('card') ?? undefined;
          if (epic) find(board, 'epic', epic);
          if (card) find(board, 'card', card);
          return { content: toMarkdown(board, { epic, card }, specsOf(board, 'card')), filename: `${slug(board.title)}${epic || card ? `-${(epic || card || '').toLowerCase()}` : ''}.md` };
        }
        default: throw httpError('route not found', 404);
      }
    };

    /** @param {string} route @param {string[]} ids @param {Record<string, any>} body @returns {[status: number, result: Record<string, any>]} */
    const write = (route, ids, body) => {
      if (route === 'PATCH me') {
        const name = body.name === undefined ? user.name : String(body.name).trim();
        if (!name) throw httpError('name cannot be empty');
        user = { ...user, name, color: body.color === undefined ? user.color : cleanColor(body.color) || user.color };
        store.saveUser(user);
        return [200, { user }];
      }
      // Se mezclan por clave: dos pestañas que cambian cosas distintas no se pisan. Lo que significa cada una es cosa de la página.
      if (route === 'PATCH prefs') {
        if (!body.prefs || typeof body.prefs !== 'object' || Array.isArray(body.prefs)) throw httpError('prefs must be an object');
        prefs = { ...prefs, ...body.prefs };
        store.savePrefs(prefs);
        return [200, { prefs }];
      }
      // Con content, el tablero nuevo sale de una exportación: sin apply solo dice qué crearía.
      if (route === 'POST boards' && body.content !== undefined) {
        const model = parseImport(body.content);
        const board = { ...newBoard(), columns: [], catalogs: { types: [], sizes: [], validations: [] } };
        board.title = String(body.title ?? model.title ?? '').trim() || startTexts(body.lang).imported;
        if (MODES.includes(model.mode)) board.mode = model.mode;
        if (Number.isFinite(model.archiveAfterH) && model.archiveAfterH >= 0) board.archiveAfterH = model.archiveAfterH;
        // De un JSON el tablero nuevo trae su paquete y sus extensiones, menos las que no existen aquí y las exclusivas (exclusive
        // en extension.json): su configuración es solo del tablero original. Con la de share, la copia escribiría en la carpeta
        // compartida y devolvería a todos los valores viejos.
        /** @param {string} name */
        const exclusive = (name) => registry.get(name)?.manifest.exclusive === true;
        const names = Object.keys(model.extensions ?? {});
        const left = names.filter((name) => !registry.has(name) || exclusive(name));
        board.extensions = Object.fromEntries(names.filter((name) => !left.includes(name)).map((name) => [name, model.extensions[name]]));
        if (left.some(exclusive)) board.mode = 'private';
        board.package = packages.has(model.package) ? model.package : '';
        const specs = { card: specsOf(board, 'card'), epic: specsOf(board, 'epic') };
        const { next, plan } = mergeImport(board, model, user.id, specs);
        // Lo que se enciende, con sus ajustes: los ha elegido quien hizo la copia, y puede leer con la sesión de esta persona.
        plan.create.push(...Object.entries(board.extensions).map(([name, settings]) => ({ kind: 'extension', id: name, title: name, settings })));
        plan.ignore.push(...left.map((name) => ({ kind: 'extension', id: name, title: name, reason: exclusive(name) ? 'stays only on the original board' : 'extension not installed' })));
        if (!next.columns.length) throw httpError('the import has no columns');
        board.extensions = checkExtensions(next, board.extensions);
        if (body.apply !== true) return [200, { plan }];
        boards.set(board.id, board);
        /** @type {Change[]} */
        const changes = [];
        applyImport(board, next, plan, changes);
        commit(board, changes, {}, !model.exact);
        return [201, { board, plan }];
      }
      // Con package, el tablero nace con lo que siembra el paquete: columnas con rol, catálogos, extensiones y sus datos.
      if (route === 'POST boards') {
        const board = newBoard(String(body.title ?? '').trim(), body.lang);
        if (!board.title) throw httpError('title is required');
        if (body.mode !== undefined && !MODES.includes(body.mode)) throw httpError(`mode must be one of ${MODES.join(', ')}`);
        board.mode = body.mode ?? 'private';
        if (body.package !== undefined) {
          const pkg = packages.get(body.package);
          if (!pkg) throw httpError(`package not found: ${body.package}`);
          const seed = pkg.manifest.board ?? {};
          board.package = pkg.manifest.name;
          if (seed.columns?.length) board.columns = seed.columns.map((/** @type {Partial<Column>} */ c) => seedColumn(c));
          board.catalogs = { ...board.catalogs, ...structuredClone(seed.catalogs ?? {}) };
          board.ext = structuredClone(seed.ext ?? {});
          board.extensions = checkExtensions(board, pkg.manifest.extensions ?? {});
        }
        store.save(board);
        boards.set(board.id, board);
        notify(board.id);
        return [201, { board }];
      }

      const board = getBoard(ids[0]);
      /** @type {Change[]} */
      const changes = [];
      /** @param {any} map @returns {[status: number, result: Record<string, any>]} */
      const saveExtensions = (map) => {
        const extensions = checkExtensions(board, map);
        touch(board, changes, 'extensions');
        // La que se apaga cierra antes lo que tenga a medias. Si falla, se apaga igual: quizá sea por eso por lo que se apaga.
        for (const ext of activeOf(board).filter((e) => !Object.hasOwn(extensions, e.name))) {
          const start = changes.length;
          try {
            ext.server.onTurnOff?.(context(board, ext, changes));
          } catch (e) {
            rollback(board, changes.splice(start));
            console.error('Atalaya: onTurnOff of %s failed on %s:', nameInLogs(ext), board.title, ext.private ? e.message : e);
          }
        }
        board.extensions = extensions;
        fillDefaults(board);
        commit(board, changes);
        return [200, { extensions: board.extensions }];
      };
      switch (route) {
        case 'PATCH boards/:': {
          checkVersion('board', settingsOf(board), body.version);
          const title = body.title === undefined ? board.title : String(body.title).trim();
          if (!title) throw httpError('title cannot be empty');
          if (body.mode !== undefined && !MODES.includes(body.mode)) throw httpError(`mode must be one of ${MODES.join(', ')}`);
          const archiveAfterH = body.archiveAfterH ?? board.archiveAfterH;
          if (typeof archiveAfterH !== 'number' || !Number.isFinite(archiveAfterH) || archiveAfterH < 0) throw httpError('archiveAfterH must be a number of hours ≥ 0');
          touch(board, changes, 'board');
          Object.assign(board, { title, mode: body.mode ?? board.mode, archiveAfterH });
          commit(board, changes);
          return [200, { board: { ...board, version: settingsOf(board).version } }];
        }
        case 'PUT boards/:/extensions':
          return saveExtensions(body);
        // Una sola, sin tocar las demás: lo que llega se junta con los ajustes que tenga, y null quita uno. from dice cómo estaban para quien
        // escribe: si otro ha cambiado desde entonces uno de los que manda, o la ha quitado, 409 con los de ahora.
        case 'PATCH boards/:/extensions/:': {
          const { settings, from } = body;
          if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw httpError(`settings of ${ids[1]} must be an object`);
          const now = Object.hasOwn(board.extensions, ids[1]) ? board.extensions[ids[1]] : null;
          /** @param {unknown} a @param {unknown} b */
          const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
          if (from && (!now || Object.entries(settings).some(([key, value]) => !same(now[key], from[key]) && !same(now[key], value)))) {
            throw httpError(`the settings of ${ids[1]} have changed`, 409, { settings: now });
          }
          return saveExtensions({ ...board.extensions, [ids[1]]: Object.fromEntries(Object.entries({ ...now, ...settings }).filter(([, value]) => value !== null)) });
        }
        case 'DELETE boards/:/extensions/:':
          return saveExtensions(Object.fromEntries(Object.entries(board.extensions).filter(([name]) => name !== ids[1])));
        // Un paquete en un tablero que ya existe: sin apply, solo dice qué añadiría, qué se queda como está y qué lo impide.
        case 'POST boards/:/package': {
          const pkg = packages.get(body.package);
          if (!pkg) throw httpError(`package not found: ${body.package}`, 404);
          const { next, ...plan } = planPackage(board, pkg.manifest);
          if (body.apply !== true) return [200, plan];
          if (plan.problems.length) throw httpError(plan.problems[0], 409);
          for (const [kind, value] of next) {
            touch(board, changes, kind);
            setState(board, kind, null, value);
          }
          board.package ||= pkg.manifest.name;
          fillDefaults(board);
          commit(board, changes);
          return [200, plan];
        }
        case 'DELETE boards/:': {
          if (boards.size === 1) throw httpError('the last board cannot be deleted', 409);
          store.remove(board.id);
          boards.delete(board.id);
          notify(board.id);
          return [200, { deleted: board.id }];
        }

        case 'POST boards/:/columns':
        case 'PATCH boards/:/columns/:': {
          const clean = cleanColumn(body);
          const old = board.columns.find((c) => c.id === ids[1]);
          if (ids[1] && !old) throw httpError(`column not found: ${ids[1]}`, 404);
          if (old) checkVersion('column', stamped(old), body.version);
          if (!old && !clean.name) throw httpError('name is required');
          const column = columnWith(old ?? { id: crypto.randomUUID().slice(0, 8), name: '', role: '', color: '' }, clean);
          if (column.role && board.columns.some((c) => c.role === column.role && c.id !== column.id)) throw httpError(`role already used by another column: ${column.role}`);
          touch(board, changes, 'columns');
          // Reordenar es dar otra posición (index) a la columna.
          const rest = board.columns.filter((c) => c.id !== column.id);
          const index = Number.isInteger(body.index) ? body.index : old ? board.columns.indexOf(old) : rest.length;
          rest.splice(Math.max(0, Math.min(index, rest.length)), 0, column);
          board.columns = rest;
          commit(board, changes);
          return [old ? 200 : 201, { column: stamped(column) }];
        }
        case 'DELETE boards/:/columns/:': {
          const old = board.columns.find((c) => c.id === ids[1]);
          if (!old) throw httpError(`column not found: ${ids[1]}`, 404);
          checkVersion('column', stamped(old), body.version);
          if (board.columns.length === 1) throw httpError('the last column cannot be deleted', 409);
          const inside = board.cards.filter((c) => c.column === ids[1]).sort((a, b) => a.order - b.order);
          if (inside.length && !body.moveTo) throw httpError(`column ${ids[1]} has ${inside.length} cards: say where to move them (moveTo)`, 409, { cards: inside.length });
          if (inside.length && (body.moveTo === ids[1] || !board.columns.some((c) => c.id === body.moveTo))) throw httpError(`invalid moveTo: ${body.moveTo}`);
          touch(board, changes, 'columns');
          for (const card of inside) {
            touch(board, changes, 'card', card.id);
            Object.assign(card, { column: body.moveTo, order: endOrder(board, body.moveTo, card.id) });
          }
          board.columns = board.columns.filter((c) => c.id !== ids[1]);
          commit(board, changes);
          return [200, { deleted: ids[1] }];
        }

        case 'PUT boards/:/catalogs': {
          checkVersion('catalogs', stamped(board.catalogs), body.version);
          const clean = cleanCatalogs(body);
          const catalogs = { ...board.catalogs, ...clean };
          const { rename = {} } = body;
          const checks = cleanRename(rename.validations, catalogs.validations);
          const moves = [
            ...(clean.types ? cardsToRename(board.cards, 'type', rename.types, catalogs.types) : []),
            ...(clean.sizes ? cardsToRename(board.cards, 'size', rename.sizes, catalogs.sizes.map((s) => s.id)) : []),
            ...board.cards.filter((c) => c.validations.some((v) => checks.get(v.name))).map((card) => {
              const list = card.validations.map((v) => ({ ...v, name: checks.get(v.name) || v.name }));
              return { card, field: 'validations', value: list.filter((v, i) => list.findIndex((x) => x.name === v.name) === i) };
            }),
          ];
          touch(board, changes, 'catalogs');
          board.catalogs = catalogs;
          setInCards(board, changes, moves);
          commit(board, changes);
          return [200, { catalogs: stamped(board.catalogs) }];
        }

        case 'POST boards/:/epics': {
          const clean = cleanEpic(body, specsOf(board, 'epic'));
          if (!clean.title) throw httpError('title is required');
          /** @type {Epic} */
          const epic = /** @type {any} */ ({ id: `E-${board.next.E}`, ...structuredClone(EPIC_DEFAULTS), ...fieldDefaults(specsOf(board, 'epic')), ...clean });
          validateEpic(board, epic, body, null);
          const moving = cardsToMove(board, body.cards);
          board.next.E++;
          touch(board, changes, 'epic', epic.id);
          board.epics.push(epic);
          moveIntoEpic(board, changes, moving, epic.id);
          commit(board, changes);
          return [201, { epic }];
        }
        case 'PATCH boards/:/epics/:': {
          const epic = find(board, 'epic', ids[1]);
          checkVersion('epic', epic, body.version);
          const clean = cleanEpic(body, specsOf(board, 'epic'));
          const moves = clean.groups ? cardsToRename(board.cards.filter((c) => c.epic === epic.id), 'group', body.rename?.groups, clean.groups.map((/** @type {{ code: string }} */ g) => g.code)) : [];
          const next = { ...epic, ...clean };
          validateEpic(board, next, body, epic);
          const moving = cardsToMove(board, body.cards);
          touch(board, changes, 'epic', epic.id);
          Object.assign(epic, next);
          setInCards(board, changes, moves);
          moveIntoEpic(board, changes, moving, epic.id);
          commit(board, changes);
          return [200, { epic }];
        }
        case 'DELETE boards/:/epics/:': {
          checkVersion('epic', find(board, 'epic', ids[1]), body.version);
          const own = board.cards.filter((c) => c.epic === ids[1]);
          if (own.length) throw httpError(`epic ${ids[1]} has ${own.length} cards: move them first`, 409);
          touch(board, changes, 'epic', ids[1]);
          setState(board, 'epic', ids[1], null);
          commit(board, changes);
          return [200, { deleted: ids[1] }];
        }

        case 'POST boards/:/cards': {
          const card = createCard(board, changes, body);
          commit(board, changes);
          return [201, { card, warnings: arrivalWarnings(board, card) }];
        }
        case 'PATCH boards/:/cards/:': {
          const card = find(board, 'card', ids[1]);
          checkVersion('card', card, body.version);
          const clean = cleanCard(body, specsOf(board, 'card'));
          if (clean.size && clean.estimateH === undefined && clean.size !== card.size) clean.estimateH = board.catalogs.sizes.find((s) => s.id === clean.size)?.hours ?? 0;
          const moved = clean.column !== undefined && clean.column !== card.column;
          if (moved && clean.order === undefined) clean.order = endOrder(board, clean.column, card.id);
          const next = { ...card, ...clean };
          checkCard(board, next);
          validateCard(board, next, body, card);
          touch(board, changes, 'card', card.id);
          Object.assign(card, next);
          renumber(board, changes, card.column);
          commit(board, changes);
          return [200, { card, warnings: moved ? arrivalWarnings(board, card) : [] }];
        }
        case 'DELETE boards/:/cards/:': {
          const card = find(board, 'card', ids[1]);
          checkVersion('card', card, body.version);
          const children = board.cards.filter((c) => c.parent === ids[1]);
          if (children.length) throw httpError(`${ids[1]} has subtasks: ${children.map((c) => c.id).join(', ')}`, 409);
          touch(board, changes, 'card', ids[1]);
          setState(board, 'card', ids[1], null);
          for (const other of board.cards.filter((c) => c.dependsOn.includes(ids[1]))) {
            touch(board, changes, 'card', other.id);
            other.dependsOn = other.dependsOn.filter((x) => x !== ids[1]);
          }
          commit(board, changes);
          return [200, { deleted: ids[1] }];
        }

        // match: las del mismo número son la misma tarjeta, y cambian. Lo normal, menos si el fichero es de otro tablero, que cuenta los suyos
        // aparte: entonces todo entra como nuevo.
        case 'POST boards/:/import': {
          if (body.match !== undefined && typeof body.match !== 'boolean') throw httpError('match must be true or false');
          const specs = { card: specsOf(board, 'card'), epic: specsOf(board, 'epic') };
          const model = parseImport(body.content, specs.card);
          const match = body.match ?? (!model.board || model.board === board.id);
          const { next, plan } = mergeImport(board, model, user.id, specs, (b, card) => validateCard(b, card, card, board.cards.find((c) => c.id === card.id) ?? null), !match);
          if (body.apply !== true) return [200, { plan, match }];
          applyImport(board, next, plan, changes);
          return [200, { plan, match, entry: commit(board, changes, {}, !model.exact) }];
        }

        // Deshace el último cambio propio que siga sin deshacer, o el que se pida (change), solo si nadie ha tocado después lo que
        // cambió. Rehacer es lo mismo con la entrada que lo deshizo.
        case 'POST boards/:/undo':
        case 'POST boards/:/redo': {
          const kind = route.endsWith('undo') ? 'undo' : 'redo';
          /** @type {Map<string, Entry>} */
          const found = undoSteps(store.history(board.id), user.id)[kind];
          const id = body.change ?? [...found.keys()].at(-1);
          const step = found.get(id);
          if (!step) throw httpError(`nothing to ${kind}`, 404);
          /** @param {string} what */
          const refuse = (what) => httpError(`${what} changed afterwards: ${kind} it by hand`, 409);
          const changed = step.changes.find((c) => !sameState(stateOf(board, c.kind, c.id), c.after));
          if (changed) throw refuse(changed.id ?? changed.kind);
          const before = broken(board);
          for (const c of step.changes) touch(board, changes, c.kind, c.id);
          for (const c of [...step.changes].reverse()) setState(board, c.kind, c.id, structuredClone(c.before));
          // Una tarjeta que se quedaría apuntando a algo que ya no está (la épica nueva en la que se ha metido, su tipo…).
          const lost = broken(board).find((card) => !before.includes(card));
          if (lost) {
            rollback(board, changes);
            throw refuse(lost);
          }
          const entry = commit(board, changes, { [kind === 'undo' ? 'undoes' : 'redoes']: id });
          fillDefaults(board);
          return [200, { entry }];
        }
        // Vuelve a como estaba el tablero justo después de una entrada (to; 'start', antes de la primera), en una sola escritura que se deshace como otra cualquiera. Sin
        // apply solo dice qué cambiaría y cuál es la última entrada (last): con ella, no se aplica si ha cambiado algo desde entonces.
        case 'POST boards/:/back': {
          const entries = store.history(board.id);
          const at = entries.findIndex((e) => e.id === body.to);
          if (at < 0 && body.to !== 'start') throw httpError('that moment is not in the history', 404);
          const last = entries.at(-1)?.id;
          if (body.last !== undefined && body.last !== last) throw httpError('the board has changed meanwhile: look again at what would change', 409);
          const plan = planBack(board, entries.slice(at + 1));
          if (body.apply !== true) return [200, { ...plan, last }];
          for (const { kind, id, after } of plan.changes) {
            touch(board, changes, kind, id);
            setState(board, kind, id, after);
          }
          const entry = commit(board, changes, { back: body.to }, false);
          fillDefaults(board);
          return [200, { entry }];
        }
        default: throw httpError('route not found', 404);
      }
    };

    // El barrido de las sueltas que han cumplido su plazo en done es del núcleo: queda con via auto-archive y no se deshace.
    const sweepBoards = () => {
      for (const board of boards.values()) {
        try {
          commit(board, [], { via: 'auto-archive' }, false, true);
        } catch (e) {
          // En un tablero en el que solo se puede mirar, lo archiva otro.
          if (e.status !== 403) console.error(`Atalaya: auto-archive failed on ${board.title}: ${e.message}`);
        }
      }
    };

    // Una petición: el método, los trozos de la dirección sin /api (boards/<id>/cards/<id> es la ruta "boards/:/cards/:"), lo que va detrás
    // de la interrogación (URLSearchParams) y el cuerpo; from es la IA que lo pide, si no es la página. Devuelve [estado, respuesta] o lanza el
    // error con su status.
    /** @param {string} method @param {string[]} parts @param {URLSearchParams} query @param {Record<string, any>} body @param {string} [from] @returns {[status: number, result: Record<string, any>]} */
    const handle = (method, parts, query, body, from = '') => {
      const route = parts.map((p, i) => (i % 2 ? ':' : p)).join('/');
      const ids = parts.filter((_, i) => i % 2);
      if (method === 'GET') return [200, read(route, ids, query)];
      written = '';
      client = from;
      try {
        const [status, result] = write(`${method} ${route}`, ids, body);
        // Lo apuntado en el historial por esta escritura, para poder deshacer justo eso.
        if (written && !result.entry) result.change = written;
        return [status, result];
      } finally {
        client = '';
      }
    };

    // Un tablero que no se podía leer, desde su última copia: encima va lo último que el historial apuntó de cada cosa, así que no se pierde
    // lo de después. Si con eso quedara algo colgado, la copia sola.
    /** @param {Board} copy */
    const recover = (copy) => {
      /** @param {Board} board */
      const open = (board) => keepOnly(fillDefaults(upgrade(board)));
      const history = store.history(copy.id);
      const whole = open(structuredClone(copy));
      for (const { changes } of history) for (const c of changes) setState(whole, c.kind, c.id, structuredClone(c.after));
      // Un id que ya se usó no vuelve a salir, aunque su tarjeta se borrara.
      for (const { kind, id } of history.flatMap((e) => e.changes)) {
        const prefix = kind === 'card' ? 'T' : kind === 'epic' ? 'E' : null;
        if (prefix) whole.next[prefix] = Math.max(whole.next[prefix], Number(String(id).split('-')[1]) + 1 || 0);
      }
      const board = broken(whole).length ? open(copy) : open(whole);
      store.save(board);
      boards.set(board.id, board);
      return board;
    };

    const boards = new Map(list.map((b) => [b.id, keepOnly(fillDefaults(upgrade(b)))]));
    if (!boards.size) {
      const board = newBoard();
      store.save(board);
      boards.set(board.id, board);
    }
    return { boards, handle, context, rollback, getBoard, fillDefaults, activeOf, nameInLogs, recover, sweep: sweepBoards, prefs: () => prefs };
  }

  if (typeof module === 'object') module.exports = { createBoards };
  else /** @type {any} */ (globalThis).AtalayaBoards = { createBoards };
})();
