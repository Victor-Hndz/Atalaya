// @ts-check
'use strict';
// Las reglas de un tablero: con qué nace, qué vale en cada campo, qué se completa o se archiva solo, qué se deshace, y cómo se exporta y
// se importa. Funciones sobre el tablero en memoria, sin disco ni red: valen en Node y en el navegador (la demo de la web).
/** @import { Board, Card, Catalogs, Change, Column, Entry, Epic, FieldSpecs, Kind, Lang, Validation } from '../extensions/atalaya' */
/** @typedef {Epic['groups'][number]} Group @typedef {Catalogs['sizes'][number]} Size */
(() => {
  const MODES = ['private', 'shared'];
  const PRIORITIES = ['high', 'medium', 'low'];
  const COLOR = /^#[0-9a-f]{6}$/i;
  const ROLE = /^[a-z][a-z0-9-]*$/;
  const CARD_TEXTS = ['title', 'description', 'column', 'epic', 'group', 'parent', 'type', 'size', 'due', 'blocked', 'paused'];
  // owners: el primero es el principal.
  const CARD_LISTS = ['tags', 'dependsOn', 'owners'];
  const CARD_DEFAULTS = {
    title: '', description: '', column: '', order: 0, epic: '', group: '', parent: '', priority: 'medium',
    tags: [], dependsOn: [], type: '', size: '', estimateH: 0, due: '', validations: [], blocked: '', paused: '', creator: '', owners: [], archived: false, doneAt: '',
  };
  // Horas que una tarjeta suelta pasa en la columna done antes de archivarse sola (0: al llegar).
  const ARCHIVE_AFTER_H = 24;

  // Tipos de los campos que declaran las extensiones en extension.json, con su valor por defecto.
  const FIELD_TYPES = { text: '', list: [], number: 0, object: {}, json: null };
  const EPIC_DEFAULTS = { title: '', color: '', description: '', groups: [], completed: false, archived: false };
  // Con qué nace un tablero, en el idioma de la página que lo crea o, si no se sabe, en el del sistema.
  const START_TEXTS = {
    es: { title: 'Mi tablero', imported: 'Importado', todo: 'Pendiente', doing: 'En curso', done: 'Hecho', types: ['tarea', 'error', 'mejora'], validations: ['Probado', 'Revisado'] },
    en: { title: 'My board', imported: 'Imported', todo: 'To do', doing: 'Doing', done: 'Done', types: ['task', 'bug', 'improvement'], validations: ['Tested', 'Reviewed'] },
  };
  const SYSTEM_LANG = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('es') ? 'es' : 'en';
  /** @param {string} [lang] una que no esté cuenta como si no se dijera */
  const startTexts = (lang) => (Object.hasOwn(START_TEXTS, lang ?? '') ? START_TEXTS[/** @type {Lang} */ (lang)] : START_TEXTS[SYSTEM_LANG]);
  /** @param {{ types: string[], validations: string[] }} texts @returns {Catalogs} */
  const startCatalogs = ({ types, validations }) => ({ types: [...types], sizes: [{ id: 'S', hours: 2 }, { id: 'M', hours: 8 }, { id: 'L', hours: 24 }], validations: [...validations] });
  // Lo que cambia en cada escritura y no cuenta para saber si una tarjeta es la misma.
  const META = ['version', 'updatedAt', 'updatedBy'];

  /** @param {string} message */
  function httpError(message, status = 400, extra = {}) {
    return Object.assign(new Error(message), { status, extra });
  }

  // T-12 → 12.
  /** @param {unknown} id */
  function idNumber(id) {
    return Number(String(id ?? '').split('-')[1]) || 0;
  }

  /** @param {string} [title] @param {Lang} [lang] @returns {Board} */
  function newBoard(title, lang) {
    const texts = startTexts(lang);
    return {
      id: crypto.randomUUID(),
      title: title ?? texts.title,
      mode: 'private',
      archiveAfterH: ARCHIVE_AFTER_H,
      package: '',
      extensions: {},
      ext: {},
      next: { T: 1, E: 1 },
      columns: [
        { id: 'todo', name: texts.todo, role: 'todo', color: '' },
        { id: 'doing', name: texts.doing, role: 'doing', color: '' },
        { id: 'done', name: texts.done, role: 'done', color: '' },
      ],
      catalogs: startCatalogs(texts),
      people: {},
      epics: [],
      cards: [],
    };
  }

  // Completa los campos que falten en tableros guardados antes de que existieran.
  /** @param {any} board como se guardó @returns {Board} */
  function upgrade(board) {
    /** @param {{ id: string }[]} list */
    const nextId = (list) => Math.max(0, ...list.map((x) => idNumber(x.id))) + 1;
    board.epics ??= [];
    board.next ??= { T: nextId(board.cards), E: nextId(board.epics) };
    board.catalogs ??= startCatalogs(startTexts());
    board.people ??= {};
    board.package ??= '';
    board.extensions ??= {};
    board.ext ??= {};
    board.archiveAfterH ??= ARCHIVE_AFTER_H;
    board.columns = board.columns.map((/** @type {Column} */ c) => ({ ...{ role: '', color: '' }, ...c }));
    board.epics = board.epics.map((/** @type {Epic} */ e) => ({ ...structuredClone(EPIC_DEFAULTS), ...{ version: 1 }, ...e }));
    // Una tarjeta hecha de antes toma como llegada a done su última edición.
    const done = doneColumns(board);
    board.cards = board.cards.map((/** @type {Card} */ { owner, ...c }) => ({
      ...structuredClone(CARD_DEFAULTS),
      ...{ owners: owner ? [owner] : [], doneAt: done.has(c.column) ? c.updatedAt || c.createdAt || new Date().toISOString() : '' }, ...c,
    }));
    return board;
  }

  /** @param {Board} board */
  function doneColumns(board) {
    return new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
  }

  // Llegada a done (doneAt) y archivado de las sueltas. En cada escritura: una tarjeta que llega a done o se restaura estando
  // en done apunta la hora (salvo si la escritura ya trae otra, como la de otro equipo), y una suelta que llega se archiva si
  // el tablero no tiene plazo. Con sweep (el barrido periódico), se archivan las sueltas que llevan en done el plazo del tablero.
  /** @param {Board} board @param {Change[]} changes @param {string} at */
  function syncCards(board, changes, at, sweep = false) {
    const done = doneColumns(board);
    for (const card of board.cards) {
      const before = changes.find((c) => c.kind === 'card' && c.id === card.id)?.before;
      const arrived = done.has(card.column) && !card.doneAt;
      const restored = before?.archived && !card.archived && done.has(card.column) && card.doneAt === before.doneAt;
      if (arrived || restored || (!done.has(card.column) && card.doneAt)) {
        touch(board, changes, 'card', card.id);
        card.doneAt = done.has(card.column) ? at : '';
        // Terminada ya no está en pausa.
        if (arrived) card.paused = '';
      }
      if (card.epic || card.archived || !card.doneAt) continue;
      const due = sweep ? board.archiveAfterH > 0 && Date.parse(at) - Date.parse(card.doneAt) >= board.archiveAfterH * 36e5 : arrived && board.archiveAfterH === 0;
      if (!due) continue;
      touch(board, changes, 'card', card.id);
      card.archived = true;
    }
  }

  // Una épica con tarjetas, todas en la columna con rol done, se completa y se archiva; si vuelve a tener algo pendiente, se reabre y
  // sale del archivo: si no, lo pendiente quedaría oculto. Archivar a mano una épica sin completar no cambia aquí.
  /** @param {Board} board @param {Change[]} changes */
  function syncEpics(board, changes) {
    const done = new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
    for (const epic of board.epics) {
      const cards = board.cards.filter((c) => c.epic === epic.id);
      const completed = cards.length > 0 && cards.every((c) => done.has(c.column));
      if (completed === epic.completed) continue;
      touch(board, changes, 'epic', epic.id);
      epic.completed = completed;
      epic.archived = completed;
    }
  }

  /** @type {Record<string, (v: any) => boolean>} */
  const SETTING_TYPES = { text: (v) => typeof v === 'string', number: (v) => Number.isFinite(v), boolean: (v) => typeof v === 'boolean', list: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string') };

  /** @param {FieldSpecs} specs */
  function fieldDefaults(specs) {
    return Object.fromEntries(Object.entries(specs).map(([f, s]) => [f, structuredClone(s.default ?? FIELD_TYPES[s.type])]));
  }

  // Campos de extensión que llegan por la API, según su tipo; los readOnly solo los escribe la propia extensión, salvo al importar
  // una exportación JSON (exact), que es una copia del tablero.
  // data es lo que ha llegado, sin mirar todavía.
  /** @param {Record<string, any>} data @param {FieldSpecs} specs @param {Record<string, any>} clean */
  function cleanFields(data, specs, clean, exact = false) {
    for (const [f, spec] of Object.entries(specs)) {
      const value = data[f];
      if ((spec.readOnly && !exact) || value === undefined) continue;
      if (spec.type === 'text') clean[f] = String(value ?? '').trim();
      else if (spec.type === 'list') clean[f] = toList(value);
      else if (spec.type === 'number') {
        if (value === null || value === '') continue;
        clean[f] = Number(value);
        if (!Number.isFinite(clean[f]) || (!spec.signed && clean[f] < 0)) throw httpError(`${f} must be a number${spec.signed ? '' : ' ≥ 0'}`);
      } else {
        if (spec.type === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value))) throw httpError(`${f} must be an object`);
        if (Array.isArray(spec.default) && !Array.isArray(value)) throw httpError(`${f} must be a list`);
        clean[f] = structuredClone(value);
      }
    }
    return clean;
  }

  /** @param {unknown} value @returns {string[]} */
  function toList(value) {
    const list = Array.isArray(value) ? value : String(value ?? '').split(',');
    return [...new Set(list.map((x) => String(x).trim()).filter(Boolean))];
  }

  /** @param {unknown} value */
  function cleanColor(value) {
    const color = String(value ?? '').trim();
    if (color && !COLOR.test(color)) throw httpError(`invalid color: ${color} (use #rrggbb)`);
    return color;
  }

  /** @param {Record<string, any>} clean @param {string} field */
  function requireText(clean, field) {
    if (clean[field] !== undefined && !clean[field]) throw httpError(`${field} cannot be empty`);
  }

  /** @param {Record<string, any>} data @param {FieldSpecs} [specs] */
  function cleanCard(data, specs = {}, exact = false) {
    const clean = cleanFields(data, specs, {}, exact);
    for (const f of CARD_TEXTS) if (data[f] !== undefined) clean[f] = String(data[f] ?? '').trim();
    for (const f of CARD_LISTS) if (data[f] !== undefined) clean[f] = toList(data[f]);
    if (data.priority !== undefined) {
      if (!PRIORITIES.includes(data.priority)) throw httpError(`priority must be one of ${PRIORITIES.join(', ')}`);
      clean.priority = data.priority;
    }
    for (const f of ['order', 'estimateH']) {
      if (data[f] === undefined || data[f] === null || data[f] === '') continue;
      clean[f] = Number(data[f]);
      if (!Number.isFinite(clean[f]) || (f === 'estimateH' && clean[f] < 0)) throw httpError(`${f} must be a number${f === 'estimateH' ? ' ≥ 0' : ''}`);
    }
    if (data.validations !== undefined) {
      if (!Array.isArray(data.validations)) throw httpError('validations must be a list of {name, ok}');
      clean.validations = data.validations
        .filter((/** @type {any} */ v) => String(v?.name ?? '').trim())
        .map((/** @type {any} */ v) => ({ name: String(v.name).trim(), ok: v.ok === true }));
    }
    if (data.archived !== undefined) {
      if (typeof data.archived !== 'boolean') throw httpError('archived must be true or false');
      clean.archived = data.archived;
    }
    // doneAt lo pone el servidor; solo una copia exacta (JSON) trae el suyo.
    if (exact && typeof data.doneAt === 'string') clean.doneAt = data.doneAt;
    if (clean.due) checkDay(clean.due);
    requireText(clean, 'title');
    return clean;
  }

  // Más subtareas dentro de otras que estas no las hace nadie; sin límite, un bucle entre las de encima no acabaría nunca.
  const MAX_LEVELS = 100;
  /** @param {Board} board @param {Card} card @param {Map<string, Card>} [byId] las tarjetas del tablero, para quien comprueba muchas */
  function checkCard(board, card, byId = new Map(board.cards.map((c) => [c.id, c]))) {
    if (!board.columns.some((c) => c.id === card.column)) throw httpError(`column not found: ${card.column}`);
    const epic = card.epic ? board.epics.find((e) => e.id === card.epic) : null;
    if (card.epic && !epic) throw httpError(`epic not found: ${card.epic}`);
    if (card.group && !epic) throw httpError('a group needs its epic');
    if (card.group && !epic?.groups.some((g) => g.code === card.group)) throw httpError(`epic ${card.epic} has no group ${card.group}`);
    if (card.type && !board.catalogs.types.includes(card.type)) throw httpError(`type not in the catalog: ${card.type}`);
    if (card.size && !board.catalogs.sizes.some((s) => s.id === card.size)) throw httpError(`size not in the catalog: ${card.size}`);
    for (const other of card.dependsOn) {
      if (other === card.id) throw httpError(`${card.id} cannot depend on itself`);
      if (!byId.has(other)) throw httpError(`card not found: ${other}`);
    }
    for (let p = /** @type {string | undefined} */ (card.parent), level = 1; p; p = byId.get(p)?.parent, level++) {
      if (p === card.id) throw httpError(`${card.id} cannot be a subtask of itself or of its subtasks`);
      if (!byId.has(p)) throw httpError(`card not found: ${p}`);
      if (level > MAX_LEVELS) throw httpError(`${card.id} is inside too many subtasks`);
    }
  }

  /** @param {Record<string, any>} data */
  function cleanColumn(data) {
    /** @type {Partial<Column>} */
    const clean = {};
    if (data.name !== undefined) clean.name = String(data.name ?? '').trim();
    if (data.role !== undefined) {
      clean.role = String(data.role ?? '').trim();
      if (clean.role && !ROLE.test(clean.role)) throw httpError(`invalid role: ${clean.role} (lowercase letters, digits and dashes)`);
    }
    if (data.color !== undefined) clean.color = cleanColor(data.color);
    if (data.limit !== undefined) {
      clean.limit = Number(data.limit ?? 0);
      if (!Number.isInteger(clean.limit) || clean.limit < 0) throw httpError('limit must be a whole number ≥ 0');
    }
    requireText(clean, 'name');
    return clean;
  }

  // La columna con lo que cambia. Sin límite (0) no lleva el campo, como las de antes de que lo hubiera.
  /** @param {Column} column @param {Partial<Column>} clean @returns {Column} */
  function columnWith(column, clean) {
    const { limit, ...rest } = { ...column, ...clean };
    return limit ? { ...rest, limit } : rest;
  }

  /** @param {Record<string, any>} data @param {FieldSpecs} [specs] */
  function cleanEpic(data, specs = {}, exact = false) {
    const clean = cleanFields(data, specs, {}, exact);
    for (const f of ['title', 'description']) if (data[f] !== undefined) clean[f] = String(data[f] ?? '').trim();
    if (data.color !== undefined) clean.color = cleanColor(data.color);
    if (data.archived !== undefined) {
      if (typeof data.archived !== 'boolean') throw httpError('archived must be true or false');
      clean.archived = data.archived;
    }
    if (data.groups !== undefined) {
      if (!Array.isArray(data.groups)) throw httpError('groups must be a list of {code, title}');
      clean.groups = data.groups
        .map((/** @type {any} */ g) => ({ code: String(g?.code ?? '').trim(), title: String(g?.title ?? '').trim() }))
        .filter((/** @type {Group} */ g) => g.code);
      if (new Set(clean.groups.map((/** @type {Group} */ g) => g.code)).size !== clean.groups.length) throw httpError('repeated group codes');
    }
    requireText(clean, 'title');
    return clean;
  }

  /** @param {Record<string, any>} data */
  function cleanCatalogs(data) {
    /** @type {Partial<Catalogs>} */
    const clean = {};
    for (const f of /** @type {const} */ (['types', 'validations'])) if (data[f] !== undefined) clean[f] = toList(data[f]);
    if (data.sizes !== undefined) {
      if (!Array.isArray(data.sizes)) throw httpError('sizes must be a list of {id, hours}');
      const sizes = data.sizes.map((/** @type {any} */ s) => ({ id: String(s?.id ?? '').trim(), hours: s?.hours === null || s?.hours === '' ? NaN : Number(s?.hours) }));
      if (sizes.some((/** @type {Size} */ s) => !s.id || !Number.isFinite(s.hours) || s.hours < 0)) throw httpError('each size needs an id and hours ≥ 0');
      if (new Set(sizes.map((/** @type {Size} */ s) => s.id)).size !== sizes.length) throw httpError('repeated size ids');
      clean.sizes = sizes;
    }
    return clean;
  }

  // Lo que se pone en las tarjetas en lugar de un tipo, una talla, un grupo o una validación que cambia de nombre o se quita:
  // {antes: después}, con '' para dejarlas sin él.
  /** @param {unknown} map @param {string[]} kept */
  function cleanRename(map, kept) {
    const clean = new Map(Object.entries(map ?? {}).map(([from, to]) => [from, String(to ?? '').trim()]));
    const unknown = [...clean.values()].find((to) => to && !kept.includes(to));
    if (unknown !== undefined) throw httpError(`rename: ${unknown} is not in the list`);
    return clean;
  }

  // Las tarjetas a las que hay que cambiar ese campo. Se niega si alguna se quedaría con uno que ya no está en la lista.
  /** @param {Card[]} cards @param {string} field @param {unknown} map @param {string[]} kept */
  function cardsToRename(cards, field, map, kept) {
    const renames = cleanRename(map, kept);
    const moves = cards.filter((c) => c[field]).map((card) => ({ card, field, value: renames.get(card[field]) ?? card[field] }));
    const lost = moves.find(({ value }) => value && !kept.includes(value));
    if (lost) throw httpError(`${field} ${lost.value} is used by ${lost.card.id}`, 409);
    return moves.filter(({ card, value }) => value !== card[field]);
  }

  /** @param {Board} board @param {Change[]} changes @param {{ card: Card, field: string, value: any }[]} moves */
  function setInCards(board, changes, moves) {
    for (const { card, field, value } of moves) {
      touch(board, changes, 'card', card.id);
      card[field] = value;
    }
  }

  // Quien escribe manda la versión que leyó: si ya hay otra, 409 con lo actual. Sin versión se acepta.
  /** @param {string} kind @param {{ id?: string, version: unknown }} item @param {unknown} version */
  function checkVersion(kind, item, version) {
    if (version !== undefined && version !== item.version) throw httpError(`${item.id ?? kind} changed since version ${version}`, 409, { [kind]: item });
  }

  // Las columnas y los catálogos no guardan versión: es una huella de su contenido, que basta para saber si otro los ha cambiado.
  /** @template {object} T @param {T} item @returns {T & { version: string }} */
  const stamped = (item) => ({ ...item, version: fingerprint(JSON.stringify(Object.entries(item).sort())) });

  // FNV-1a de 32 bits: solo dice si algo ha cambiado, no protege nada. En el navegador no hay un sha256 que conteste al momento.
  /** @param {string} text */
  function fingerprint(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  // Tarjetas que se pasan a una épica al crearla o editarla (cards: [ids]), p. ej. sueltas que han crecido.
  /** @param {Board} board @param {string[]} [ids] */
  function cardsToMove(board, ids) {
    if (ids === undefined) return [];
    if (!Array.isArray(ids)) throw httpError('cards must be a list of card ids');
    const missing = ids.find((id) => !board.cards.some((c) => c.id === id));
    if (missing !== undefined) throw httpError(`card not found: ${missing}`);
    return board.cards.filter((c) => ids.includes(c.id));
  }

  /** @param {Board} board @param {Change[]} changes @param {Card[]} cards @param {string} epicId */
  function moveIntoEpic(board, changes, cards, epicId) {
    for (const card of cards.filter((c) => c.epic !== epicId)) {
      touch(board, changes, 'card', card.id);
      Object.assign(card, { epic: epicId, group: '' });
    }
  }

  /** @param {Board} board @param {string} column @param {string} [exceptId] */
  function endOrder(board, column, exceptId) {
    return Math.max(0, ...board.cards.filter((c) => c.column === column && c.id !== exceptId).map((c) => c.order)) + 1;
  }

  // Estado de lo que toca una escritura: una tarjeta o épica por id, o las columnas, los catálogos o el título, modo y plazo de archivado.
  // Los datos de tablero de una extensión van en board.ext[nombre] y su tipo es "ext:<nombre>".
  /** @param {Board} board @param {Kind} kind @param {string | null} id @returns {any} */
  function stateOf(board, kind, id) {
    if (kind === 'card' || kind === 'epic') return board[`${kind}s`].find((x) => x.id === id) ?? null;
    if (kind === 'board') return { title: board.title, mode: board.mode, archiveAfterH: board.archiveAfterH };
    if (kind.startsWith('ext:')) return board.ext[kind.slice(4)] ?? null;
    return board[/** @type {'columns' | 'catalogs' | 'extensions'} */ (kind)];
  }

  /** @param {Board} board @param {Kind} kind @param {string | null} id @param {any} value */
  function setState(board, kind, id, value) {
    if (kind === 'board') return Object.assign(board, value);
    if (kind.startsWith('ext:')) {
      if (value === null) delete board.ext[kind.slice(4)];
      else board.ext[kind.slice(4)] = value;
      return;
    }
    if (kind !== 'card' && kind !== 'epic') return (board[/** @type {'columns' | 'catalogs' | 'extensions'} */ (kind)] = value);
    const list = board[`${kind}s`];
    const i = list.findIndex((x) => x.id === id);
    if (value === null) {
      if (i >= 0) list.splice(i, 1);
    } else if (i >= 0) list[i] = value;
    else list.push(value);
  }

  // El orden de los campos no cuenta: al abrir Atalaya, los de las extensiones quedan los primeros.
  /** @param {any} a @param {any} b */
  function sameState(a, b) {
    /** @param {any} x */
    const strip = (x) => (x && !Array.isArray(x) ? Object.entries(x).filter(([k]) => !META.includes(k)).sort(([p], [q]) => (p < q ? -1 : 1)) : x);
    return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
  }

  // Guarda el estado previo de lo que se va a cambiar, una sola vez por escritura.
  // Lo que esa persona puede deshacer y rehacer, en orden: de cada cambio, la última entrada que lo hizo o lo deshizo. Un cambio
  // propio nuevo cierra el rehacer. Lo que escribe una extensión por su cuenta (via) no cuenta.
  /** @param {Entry[]} entries @param {string} userId */
  function undoSteps(entries, userId) {
    const undo = new Map();
    const redo = new Map();
    for (const entry of entries) {
      if (entry.by !== userId || entry.via) continue;
      if (entry.undoes) {
        undo.delete(entry.undoes);
        redo.set(entry.undoes, entry);
        continue;
      }
      if (entry.redoes) redo.delete(entry.redoes);
      else redo.clear();
      undo.set(entry.redoes ?? entry.id, entry);
    }
    return { undo, redo };
  }

  // Con qué IA se hizo un cambio. El nombre lo pone un programa, de este equipo o de otro: en una línea y corto.
  /** @param {unknown} name */
  const toolName = (name) => [...(typeof name === 'string' ? name : '').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim()].slice(0, 40).join('');

  // Cómo estaba, tras las primeras entradas del historial, lo que ha cambiado en las demás (since): de cada cosa, su primer «antes».
  /** @param {Entry[]} since @returns {Change[]} */
  function statesBefore(since) {
    const first = new Map();
    for (const { kind, id, before } of since.flatMap((e) => e.changes)) if (!first.has(`${kind} ${id}`)) first.set(`${kind} ${id}`, { kind, id, before });
    return [...first.values()];
  }

  // El día de una hora (AAAA-MM-DD) en el reloj de este equipo, no en UTC; vacío si no es una hora.
  /** @param {string | number | Date} at */
  function dayOf(at) {
    const d = new Date(at);
    return Number.isNaN(+d) ? '' : [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  }

  // Si es un día suelto (AAAA-MM-DD) que existe, sin hora ni zona: con ellas, en otro país sería el de antes. Se mira igual en todos los equipos.
  /** @param {string} day */
  const isDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(Date.parse(`${day}T00:00Z`) || 0).toISOString().startsWith(day);
  /** @param {string} day */
  function checkDay(day) {
    if (!isDay(day)) throw httpError(`invalid date (${day}), use YYYY-MM-DD`);
  }

  // Las tarjetas a la vista: ni archivadas ni de una épica archivada.
  /** @param {Board} board */
  function shownCards(board) {
    const archived = new Set(board.epics.filter((e) => e.archived).map((e) => e.id));
    return board.cards.filter((c) => !c.archived && !archived.has(c.epic));
  }

  // Lo que se hizo entre dos días (incluidos), sacado del historial; sin fechas, en el último día con cambios antes de hoy. De cada
  // tarjeta, solo dónde empezó y dónde acabó. No cuenta lo deshecho ni lo que se archiva solo. Lo que llegó de otro equipo (foreign)
  // es del día en que se hizo y de quien lo hizo, no de cuando llegó.
  /** @param {Board} board @param {Entry[]} entries @param {{ from?: string, to?: string, today: string }} days */
  function recap(board, entries, { from = '', to = '', today }) {
    const undone = new Set();
    const names = new Map();
    for (const { undoes, redoes, changes } of entries) {
      if (undoes) undone.add(undoes);
      if (redoes) undone.delete(redoes);
      for (const c of changes) if (c.kind === 'columns') for (const column of [...(c.before ?? []), ...(c.after ?? [])]) names.set(column.id, column.name);
    }
    for (const column of board.columns) names.set(column.id, column.name);
    /** @param {Card | null} card */
    const quiet = (card) => card && { ...card, order: 0, doneAt: '' };
    const events = entries.filter((e) => !undone.has(e.id) && !e.undoes && !e.redoes && e.via !== 'auto-archive').flatMap((e) => e.changes
      .filter((c) => c.kind === 'card' && !sameState(quiet(c.before), quiet(c.after)))
      .map(({ id, before, after }) => (e.foreign && after ? { id, before, after, day: dayOf(after.updatedAt), by: after.updatedBy, via: '', with: after.updatedBy === e.by ? e.with : '' }
        : { id, before, after, day: dayOf(e.at), by: e.by, via: e.foreign ? '' : e.via ?? '', with: e.with })));
    const last = () => events.reduce((day, e) => (e.day < today && e.day > day ? e.day : day), '') || dayOf(Date.parse(`${today}T12:00:00`) - 864e5);
    const start = from || to || last();
    const end = to || start;
    /** @param {string} day */
    const within = (day) => day >= start && day <= end;

    /** @type {Map<string | null, typeof events>} */
    const touched = new Map();
    for (const e of events.filter((x) => within(x.day))) touched.set(e.id, [...(touched.get(e.id) ?? []), e]);
    const done = new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
    /** @param {string} id */
    const place = (id) => board.columns.findIndex((c) => c.id === id);
    const cards = [];
    const changed = [];
    for (const [id, list] of touched) {
      const after = list[list.length - 1].after;
      if (!list[0].before && !after) continue;
      const created = !list[0].before && within(dayOf(list[0].after.createdAt));
      // Una que llega ya hecha de otro sitio (importar, unirse a un tablero) no se ha creado ni movido hoy.
      const before = list[0].before ?? (created ? null : list[0].after);
      if (after && before?.column === after.column) {
        changed.push(id);
        continue;
      }
      const moves = list.filter((e) => e.before?.column !== e.after?.column);
      const now = board.cards.find((c) => c.id === id);
      const tools = [...new Set(moves.flatMap((e) => e.with || []))];
      cards.push({
        id, title: (now ?? after ?? before).title, from: before ? names.get(before.column) ?? before.column : '', to: after ? names.get(after.column) ?? after.column : '',
        ...(after && done.has(after.column) && !done.has(before?.column) && { finished: true }), ...(created && { created: true }), ...(!now && { gone: true }),
        by: [...new Set(moves.filter((e) => !e.via).map((e) => e.by))], via: [...new Set(moves.map((e) => e.via).filter(Boolean))], ...(tools.length && { with: tools }),
        place: after ? place(after.column) : -1,
      });
    }
    // Lo terminado, delante; después, lo que está más cerca de acabar; al final, lo borrado.
    cards.sort((a, b) => Number(Boolean(b.finished)) - Number(Boolean(a.finished)) || b.place - a.place);
    const shown = shownCards(board);
    return {
      from: start, to: end, today,
      finished: cards.filter((c) => c.finished).length,
      moved: cards.filter((c) => !c.finished && !c.created && c.to).length,
      created: cards.filter((c) => c.created).length,
      cards: cards.map(({ place: _, ...c }) => c), changed,
      due: shown.filter((c) => c.due && c.due <= today && !done.has(c.column)).sort((a, b) => (a.due < b.due ? -1 : 1)).map(({ id, title, due }) => ({ id, title, due })),
      blocked: shown.filter((c) => c.blocked).map(({ id, title, blocked }) => ({ id, title, blocked })),
    };
  }

  /** @param {Board} board @param {Change[]} changes @param {Kind} kind @param {string | null} [id] */
  function touch(board, changes, kind, id = null) {
    if (!changes.some((c) => c.kind === kind && c.id === id)) changes.push({ kind, id, before: structuredClone(stateOf(board, kind, id)) });
  }

  // El orden es fraccionario (al soltar entre dos, la media); si dos quedan casi pegados, la columna se renumera.
  /** @param {Board} board @param {Change[]} changes @param {string} column */
  function renumber(board, changes, column) {
    const list = board.cards.filter((c) => c.column === column).sort((a, b) => a.order - b.order);
    if (list.every((c, i) => i === 0 || c.order - list[i - 1].order >= 1e-6)) return;
    list.forEach((c, i) => {
      if (c.order === i + 1) return;
      touch(board, changes, 'card', c.id);
      c.order = i + 1;
    });
  }

  // Exportar e importar. El formato Markdown está descrito en docs/ia/markdown-format.md.
  const MD_CARD_FIELDS = ['priority', 'type', 'size', 'estimateH', 'due', 'epic', 'group', 'parent', 'dependsOn', 'tags', 'owners', 'creator', 'validations', 'blocked', 'paused', 'archived'];
  // De las extensiones activas solo van al Markdown los campos de texto, lista y número que no son readOnly.
  const MD_EXT_TYPES = ['text', 'list', 'number'];

  /** @param {FieldSpecs} specs */
  function markdownFields(specs) {
    return Object.entries(specs).filter(([, s]) => MD_EXT_TYPES.includes(s.type) && !s.readOnly).map(([f]) => f);
  }

  /** @param {string} text */
  function indent(text) {
    return text.split('\n').map((line) => (line ? `  ${line}` : ''));
  }

  /** @param {string} text */
  function slug(text) {
    return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
  }

  // Un texto en una línea, y una lista en otra: una coma dentro de un elemento (un tipo «Diseño, web») va con \ delante, y la \ también.
  /** @param {unknown} value */
  const oneLine = (value) => String(value).split('\n').map((x) => x.trim()).filter(Boolean).join(' ');
  /** @param {unknown[]} items */
  const listLine = (items) => items.map((x) => oneLine(x).replace(/[\\,]/g, '\\$&')).join(', ');
  /** @param {string} line */
  const readList = (line) => (line.match(/(?:\\[\\,]|[^,])+/g) ?? []).map((x) => x.trim().replace(/\\([\\,])/g, '$1')).filter(Boolean);

  // Las sueltas van en su sección y llevan su columna en una línea.
  /** @param {Board} board @param {Card} card @param {FieldSpecs} specs */
  function cardToMarkdown(board, card, specs) {
    const done = board.columns.find((c) => c.id === card.column)?.role === 'done';
    const lines = [`- [${done ? 'x' : ' '}] ${card.id} ${oneLine(card.title)}`, ...(card.epic ? [] : [`  - column: ${card.column}`])];
    /** @type {Record<string, any>} */
    const defaults = { ...CARD_DEFAULTS, ...fieldDefaults(specs) };
    for (const f of [...MD_CARD_FIELDS, ...markdownFields(specs)]) {
      const value = card[f] ?? defaults[f];
      // owners vacío se escribe: al importar, sin la línea la tarjeta nueva sería de quien importa. Y validations: tendría las del catálogo.
      const kept = f === 'owners' || (f === 'validations' && board.catalogs.validations.length > 0);
      if (!kept && JSON.stringify(value) === JSON.stringify(defaults[f])) continue;
      const text = f === 'validations' ? listLine(value.map((/** @type {Validation} */ v) => `[${v.ok ? 'x' : ' '}] ${v.name}`)) : typeof value === 'boolean' ? (value ? 'yes' : 'no') : Array.isArray(value) ? listLine(value) : oneLine(value);
      lines.push(`  - ${f}: ${text}`.trimEnd());
    }
    if (card.description) lines.push('', ...indent(card.description));
    return [...lines, ''];
  }

  /** @param {Epic} epic */
  function epicToMarkdown(epic) {
    const lines = [`### ${epic.id} ${oneLine(epic.title)}`];
    if (epic.color) lines.push(`- color: ${epic.color}`);
    lines.push(`- archived: ${epic.archived ? 'yes' : 'no'}`, `- completed: ${epic.completed ? 'yes' : 'no'}`);
    for (const g of epic.groups) lines.push(`- group: ${oneLine(g.code).replace(/[\\ ]/g, '\\$&')} ${oneLine(g.title)}`.trimEnd());
    if (epic.description) lines.push('', ...indent(epic.description));
    return [...lines, ''];
  }

  // Un tablero entero, una épica (sus tarjetas) o una tarjeta (con sus subtareas); siempre con las columnas, los catálogos y las personas.
  /** @param {Board} board @param {{ epic?: string, card?: string }} [only] @param {FieldSpecs} [specs] */
  function toMarkdown(board, { epic, card } = {}, specs = {}) {
    let { cards, epics } = board;
    let scope = 'board';
    if (card) {
      const ids = new Set([card]);
      for (let grew = true; grew;) {
        grew = false;
        for (const c of board.cards) {
          if (!ids.has(c.parent) || ids.has(c.id)) continue;
          ids.add(c.id);
          grew = true;
        }
      }
      cards = cards.filter((c) => ids.has(c.id));
      epics = epics.filter((e) => cards.some((c) => c.epic === e.id));
      scope = `card ${card}`;
    } else if (epic) {
      cards = cards.filter((c) => c.epic === epic);
      epics = epics.filter((e) => e.id === epic);
      scope = `epic ${epic}`;
    }
    const { types, sizes, validations } = board.catalogs;
    /** @param {Card} c */
    const columnIndex = (c) => board.columns.findIndex((col) => col.id === c.column);
    const loose = cards.filter((c) => !c.epic).sort((a, b) => columnIndex(a) - columnIndex(b) || a.order - b.order);
    return [
      '---', 'format: atalaya/1', `board: ${board.id}`, `mode: ${board.mode}`, `scope: ${scope}`, '---', '',
      `# ${oneLine(board.title)}`, '',
      '## Catalogs', `- types: ${listLine(types)}`, `- sizes: ${listLine(sizes.map((s) => `${s.id} ${s.hours}`))}`, `- validations: ${listLine(validations)}`, '',
      '## People', ...Object.entries(board.people).map(([id, p]) => `- ${id}: ${oneLine(p.name)} ${p.color}`), '',
      '## Epics', '', ...epics.flatMap(epicToMarkdown),
      '## Columns', '',
      ...board.columns.flatMap((col) => [
        `### ${oneLine(col.name)}`, `- id: ${col.id}`, ...(col.role ? [`- role: ${col.role}`] : []), ...(col.color ? [`- color: ${col.color}`] : []), ...(col.limit ? [`- limit: ${col.limit}`] : []), '',
        ...cards.filter((c) => c.column === col.id && c.epic).sort((a, b) => a.order - b.order).flatMap((c) => cardToMarkdown(board, c, specs)),
      ]),
      ...(loose.length ? ['## Loose', '', ...loose.flatMap((c) => cardToMarkdown(board, c, specs))] : []),
    ].join('\n');
  }

  // Lee el Markdown a bloques: cabeceras, líneas "- campo: valor" y texto sangrado de dos espacios (la descripción).
  /** @param {string} text @param {FieldSpecs} [specs] */
  function fromMarkdown(text, specs = {}) {
    const extraFields = markdownFields(specs);
    const lists = [...CARD_LISTS, ...extraFields.filter((f) => specs[f].type === 'list')];
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    /** @type {Record<string, any>} */
    const model = { columns: [], epics: [], cards: [] };
    let start = 0;
    const end = lines[0].trim() === '---' ? lines.findIndex((line, i) => i > 0 && line.trim() === '---') : -1;
    if (end > 0) {
      for (const line of lines.slice(1, end)) {
        const m = /^(mode|board):\s*(\S+)/.exec(line);
        if (m) model[m[1]] = m[2];
      }
      start = end + 1;
    }
    /** @typedef {{ kind: string, heading: string, fields: string[][], text: string[], inFields: boolean, column?: Block | null, model?: object }} Block */
    /** @param {string} kind @returns {Block} */
    const block = (kind, heading = '') => ({ kind, heading, fields: [], text: [], inFields: true });
    /** @type {Block[]} */
    const items = [];
    let section = '';
    /** @type {Block | null} */
    let item = null;
    /** @type {Block | null} */
    let column = null;
    for (const line of lines.slice(start)) {
      let m = /^(#{1,3}) (.*)$/.exec(line);
      if (m) {
        const [, level, title] = m;
        item = null;
        if (level === '#') model.title = title.trim();
        else if (level === '##') {
          section = title.trim().toLowerCase();
          if (section === 'catalogs' || section === 'people') items.push((item = block(section)));
        } else if (section === 'epics' || section === 'columns') {
          items.push((item = block(section.slice(0, -1), title.trim())));
          if (item.kind === 'column') column = item;
        }
        continue;
      }
      m = /^- \[[ xX]\] (.*)$/.exec(line);
      if (m) {
        items.push((item = { ...block('card', m[1].trim()), column: section === 'columns' ? column : null }));
        continue;
      }
      if (!item) continue;
      // El id de una persona sale de su usuario en el equipo, que en Windows puede llevar espacios.
      const field = (item.kind === 'card' ? /^ {2}- ([^:\s]+):\s?(.*)$/ : item.kind === 'people' ? /^- ([^:]+):\s?(.*)$/ : /^- ([^:\s]+):\s?(.*)$/).exec(line);
      if (item.inFields && field) {
        item.fields.push([field[1], field[2].trim()]);
        continue;
      }
      item.inFields = false;
      if (!line.trim()) {
        if (item.text.length) item.text.push('');
      } else if (line.startsWith('  ')) item.text.push(line.slice(2));
      else if (item.kind !== 'card') item.text.push(line);
    }

    const cardFields = Object.fromEntries([...MD_CARD_FIELDS, 'column', ...extraFields].map((f) => [f.toLowerCase(), f]));
    for (const it of items) {
      const f = Object.fromEntries(it.fields);
      const description = it.text.length ? it.text.join('\n').trim() : undefined;
      if (it.kind === 'catalogs') {
        model.catalogs = {
          types: f.types && readList(f.types),
          validations: f.validations && readList(f.validations),
          // Las horas, al final: el nombre de una talla puede llevar espacios.
          sizes: f.sizes === undefined ? undefined : readList(f.sizes).map((s) => {
            const words = s.split(/\s+/);
            return words.length > 1 ? { id: words.slice(0, -1).join(' '), hours: Number(words.at(-1)) } : { id: s, hours: 0 };
          }),
        };
      } else if (it.kind === 'people') {
        model.people = Object.fromEntries(it.fields.map(([id, value]) => {
          const color = /#[0-9a-f]{6}$/i.exec(value)?.[0];
          return [id, { name: value.slice(0, color ? -color.length : undefined).trim() || id, color }];
        }));
      } else if (it.kind === 'epic') {
        const [, id, title] = /^(?:(E-\d+)\s+)?(.*)$/.exec(it.heading) ?? [];
        const groups = it.fields.filter(([k]) => k === 'group').map(([, v]) => {
          const code = /^(?:\\[\\ ]|\S)+/.exec(v)?.[0] ?? '';
          return { code: code.replace(/\\([\\ ])/g, '$1'), title: v.slice(code.length).trim() };
        });
        model.epics.push({ id, title, color: f.color, archived: f.archived === undefined ? undefined : /^(yes|true)$/i.test(f.archived), groups, description });
      } else if (it.kind === 'column') {
        model.columns.push((it.model = { id: f.id, name: it.heading, role: f.role, color: f.color, limit: f.limit }));
      } else {
        const [, id, title] = /^(?:(T-\d+)\s+)?(.*)$/.exec(it.heading) ?? [];
        /** @type {Record<string, any>} */
        const card = { id, title, description, columnOf: it.column?.model };
        for (const [key, value] of it.fields) {
          const name = cardFields[key.toLowerCase()];
          if (!name) continue;
          if (name === 'archived') card.archived = /^(yes|true)$/i.test(value);
          else if (name !== 'validations') card[name] = lists.includes(name) ? readList(value) : value;
          else card.validations = readList(value).map((v) => {
            const check = /^\[([ xX]?)\]\s*(.*)$/.exec(v);
            return check ? { name: check[2], ok: check[1].toLowerCase() === 'x' } : { name: v, ok: false };
          });
        }
        model.cards.push(card);
      }
    }
    return model;
  }

  /** @param {unknown} content @param {FieldSpecs} [specs] @returns {Record<string, any>} */
  function parseImport(content, specs = {}) {
    if (typeof content !== 'string' || !content.trim()) throw httpError('content is required: a Markdown or JSON export');
    if (!content.trim().startsWith('{')) return fromMarkdown(content, specs);
    let data;
    try {
      data = JSON.parse(content);
    } catch {
      throw httpError('invalid JSON file');
    }
    const b = data.board ?? data;
    // JSON es la copia exacta: trae también el paquete, las extensiones activas, sus datos y los campos readOnly.
    const model = {
      exact: true, board: typeof b.id === 'string' ? b.id : '', title: b.title, mode: b.mode, archiveAfterH: b.archiveAfterH, catalogs: b.catalogs, people: b.people, columns: b.columns ?? [], epics: b.epics ?? [], cards: b.cards ?? [],
      package: typeof b.package === 'string' ? b.package : '', extensions: b.extensions ?? {}, ext: b.ext ?? {},
    };
    if (![model.columns, model.epics, model.cards].every(Array.isArray)) throw httpError('columns, epics and cards must be lists');
    if (![...model.columns, ...model.epics, ...model.cards].every((x) => typeof x === 'object' && x !== null)) throw httpError('each column, epic and card must be an object');
    if ([model.extensions, model.ext].some((x) => typeof x !== 'object' || x === null || Array.isArray(x))) throw httpError('extensions and ext must be objects');
    return model;
  }

  // Con más cifras, el siguiente número libre dejaría de ser exacto y las tarjetas nuevas saldrían todas con el mismo.
  const IDS = { card: /^T-\d{1,8}$/, epic: /^E-\d{1,8}$/ };

  /**
   * from: el número que tenía en el fichero lo que entra como nuevo. was: el título de antes, si cambia.
   * @typedef {{ kind: string, id: string | null, title: string, from?: string, was?: string, fields?: string[], reason?: string, settings?: Record<string, any> }} PlanItem
   * @typedef {{ create: PlanItem[], change: PlanItem[], ignore: PlanItem[] }} Plan
   */

  // Prepara lo que viene de otro tablero: sus números son los de allí, y aquí serían los de otras tarjetas. Cada tarjeta y cada épica recibe uno
  // libre, y los enlaces entre ellas pasan a los nuevos; los que salen del fichero se quitan. Las columnas son las de aquí con su rol o su nombre,
  // y se quedan como están, igual que las tallas: solo se añade lo que falta. Cambia el modelo; devuelve los números de antes y lo que se quita.
  /** @param {Board} board @param {Record<string, any>} model @returns {{ from: Map<string, string>, left: PlanItem[] }} */
  function asNew(board, model) {
    const from = new Map();
    /** @param {'card' | 'epic'} kind @param {any[]} list @param {string} letter @param {number} next @returns {Map<string, string>} */
    const free = (kind, list, letter, next) => {
      const ids = new Map();
      for (const id of list.map((x) => String(x.id ?? '')).filter((x) => IDS[kind].test(x)).sort((a, b) => idNumber(a) - idNumber(b))) {
        if (ids.has(id)) continue;
        ids.set(id, `${letter}-${next++}`);
        from.set(`${kind} ${ids.get(id)}`, id);
      }
      for (const x of list) x.id = x.id ? ids.get(String(x.id)) ?? x.id : `${letter}-${next++}`;
      return ids;
    };
    const cards = free('card', model.cards, 'T', board.next.T);
    const epics = free('epic', model.epics, 'E', board.next.E);
    const titles = new Map(model.epics.map((/** @type {any} */ e) => [String(e.title ?? '').trim().toLowerCase(), e.id]));

    const columns = new Map();
    const used = new Set(model.cards.map((/** @type {any} */ c) => c.columnOf ?? c.column));
    model.columns = model.columns.filter((/** @type {any} */ col) => {
      const name = String(col.name ?? '').trim().toLowerCase();
      const mine = board.columns.find((c) => c.role && c.role === col.role) ?? board.columns.find((c) => c.name.toLowerCase() === name) ?? board.columns.find((c) => c.id === col.id);
      if (!mine) return used.has(col) || used.has(col.id);
      columns.set(col.id, mine.id);
      Object.assign(col, { limit: 0 }, mine);
      return true;
    });
    if (Array.isArray(model.catalogs?.sizes)) model.catalogs.sizes = model.catalogs.sizes.filter((/** @type {any} */ s) => !board.catalogs.sizes.some((x) => x.id === String(s?.id ?? '').trim()));
    model.ext = {};

    /** @type {PlanItem[]} */
    const left = [];
    // El orden de allí no vale entre las de aquí: van detrás, en el mismo orden.
    model.cards.sort((/** @type {any} */ a, /** @type {any} */ b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    for (const card of model.cards) {
      delete card.order;
      if (columns.has(card.column)) card.column = columns.get(card.column);
      const [parent, epic] = [card.parent, card.epic].map((x) => String(x ?? '').trim());
      const dependsOn = toList(card.dependsOn);
      const lost = new Set([parent, ...dependsOn].filter((id) => id && !cards.has(id)));
      if (parent) card.parent = cards.get(parent) ?? '';
      if (dependsOn.length) card.dependsOn = dependsOn.flatMap((id) => cards.get(id) ?? []);
      const moved = epic && (epics.get(epic) ?? titles.get(epic.toLowerCase()));
      if (moved) card.epic = moved;
      else if (IDS.epic.test(epic)) {
        lost.add(epic);
        Object.assign(card, { epic: '', group: '' });
      }
      if (lost.size) left.push({ kind: 'card', id: card.id, title: String(card.title ?? ''), reason: `links to what is not in the file: ${[...lost].join(', ')}` });
    }
    return { from, left };
  }

  // Fusiona lo importado con una copia del tablero y dice qué se crea, cambia o ignora. Lo que falta en el fichero no se toca.
  // specs son los campos de las extensiones activas y validate sus comprobaciones de tarjeta: de una exportación JSON entran también sus campos
  // readOnly y sus datos de tablero (ext). Con fresh, todo entra como nuevo y no cambia nada de lo que hay.
  /**
   * @param {Board} board @param {Record<string, any>} model @param {string} userId @param {{ card: FieldSpecs, epic: FieldSpecs }} [specs]
   * @param {(board: Board, card: Card) => void} [validate] @param {boolean} [fresh]
   * @returns {{ next: Board, plan: Plan }}
   */
  function mergeImport(board, model, userId, specs = { card: {}, epic: {} }, validate = () => {}, fresh = false) {
    const { from, left: ignore } = fresh ? asNew(board, model) : { from: new Map(), left: /** @type {PlanItem[]} */ ([]) };
    const next = structuredClone(board);
    const seen = new Set();
    /** @param {string} kind @param {string | null | undefined} id @param {string | undefined} title @param {any} e */
    const skip = (kind, id, title, e) => ignore.push({ kind, id: id ?? null, title: title ?? '', reason: e.message });

    if (model.catalogs) {
      try {
        const clean = cleanCatalogs(model.catalogs);
        next.catalogs.types = toList([...next.catalogs.types, ...(clean.types ?? [])]);
        next.catalogs.validations = toList([...next.catalogs.validations, ...(clean.validations ?? [])]);
        for (const size of clean.sizes ?? []) {
          const old = next.catalogs.sizes.find((s) => s.id === size.id);
          if (old) old.hours = size.hours;
          else next.catalogs.sizes.push(size);
        }
        seen.add('catalogs');
      } catch (e) {
        skip('catalogs', null, '', e);
      }
    }
    for (const [id, p] of Object.entries(model.people ?? {})) {
      if (!next.people[id] && p?.name) next.people[id] = { name: String(p.name), color: COLOR.test(p.color ?? '') ? p.color : '#888888' };
    }

    for (const col of model.columns) {
      try {
        // En una copia exacta, una columna sin límite dice que no lo tenía.
        const clean = cleanColumn(model.exact ? { limit: 0, ...col } : col);
        const id = col.id ? String(col.id) : '';
        if (id && !/^[\w-]+$/.test(id)) throw httpError(`invalid column id: ${id}`);
        const old = next.columns.find((c) => (id ? c.id === id : c.name.toLowerCase() === clean.name?.toLowerCase()));
        if (!old && !clean.name) throw httpError('name is required');
        const column = columnWith(old ?? { id: id || crypto.randomUUID().slice(0, 8), name: '', role: '', color: '' }, clean);
        if (column.role && next.columns.some((c) => c.role === column.role && c.id !== column.id)) throw httpError(`role already used by another column: ${column.role}`);
        if (old) next.columns[next.columns.indexOf(old)] = column;
        else next.columns.push(column);
        col.resolved = column.id;
        seen.add(`column ${column.id}`);
      } catch (e) {
        skip('column', col.id, col.name, e);
      }
    }

    for (const data of model.epics) {
      try {
        const { groups = [], ...clean } = cleanEpic(data, specs.epic, model.exact);
        const id = data.id ? String(data.id) : '';
        if (id && !IDS.epic.test(id)) throw httpError(`invalid epic id: ${id}`);
        const old = next.epics.find((e) => (id ? e.id === id : e.title.toLowerCase() === clean.title?.toLowerCase()));
        if (!old && !clean.title) throw httpError('title is required');
        const epic = /** @type {Epic} */ (old ?? { id: id || `E-${next.next.E}`, ...structuredClone(EPIC_DEFAULTS), ...fieldDefaults(specs.epic) });
        Object.assign(epic, clean);
        for (const group of groups) {
          const same = epic.groups.find((g) => g.code === group.code);
          if (same) same.title = group.title;
          else epic.groups.push(group);
        }
        if (!old) next.epics.push(epic);
        next.next.E = Math.max(next.next.E, idNumber(epic.id) + 1);
        seen.add(`epic ${epic.id}`);
      } catch (e) {
        skip('epic', data.id, data.title, e);
      }
    }

    // Los ids nuevos sin número empiezan después de todos los del fichero, para no chocar con uno que venga más abajo.
    next.next.T = Math.max(next.next.T, ...model.cards.map((/** @type {any} */ c) => (IDS.card.test(c.id ?? '') ? idNumber(c.id) + 1 : 0)));
    const now = new Date().toISOString();
    let imported = [];
    for (const data of model.cards) {
      try {
        const clean = cleanCard(data, specs.card, model.exact);
        if (data.columnOf) {
          if (!data.columnOf.resolved) throw httpError(`column ignored: ${data.columnOf.name}`);
          clean.column = data.columnOf.resolved;
        }
        // La épica, por su id o por su título: una nueva del mismo fichero todavía no tiene id que escribir.
        const named = clean.epic && !next.epics.some((e) => e.id === clean.epic) && next.epics.find((e) => e.title.toLowerCase() === clean.epic.toLowerCase());
        if (named) clean.epic = named.id;
        const id = data.id ? String(data.id) : '';
        if (id && !IDS.card.test(id)) throw httpError(`invalid card id: ${id}`);
        const old = id ? next.cards.find((c) => c.id === id) : undefined;
        const wasIn = Boolean(old) && (clean.column === undefined || clean.column === old?.column);
        let card = /** @type {Card} */ (old);
        if (old) Object.assign(old, clean);
        else {
          if (!clean.title) throw httpError('title is required');
          card = /** @type {any} */ ({
            id: id || `T-${next.next.T++}`,
            ...structuredClone(CARD_DEFAULTS),
            ...fieldDefaults(specs.card),
            column: next.columns[0]?.id ?? '',
            validations: next.catalogs.validations.map((name) => ({ name, ok: false })),
            creator: String(data.creator ?? '').trim() || userId,
            owners: [userId],
            createdAt: typeof data.createdAt === 'string' ? data.createdAt : now,
            ...clean,
          });
          next.cards.push(card);
        }
        imported.push({ card, wasIn, hasOrder: clean.order !== undefined, loose: !data.columnOf });
        seen.add(`card ${card.id}`);
      } catch (e) {
        skip('card', data.id, data.title, e);
      }
    }

    // Una tarjeta que no pasa las comprobaciones vuelve a como estaba, y se repasan las que dependían de ella. Un enlace a una que no está no
    // deja fuera a quien lo lleva: entra sin él.
    /** @type {Map<Card, string[]>} */
    const unlinked = new Map();
    const byId = new Map(next.cards.map((c) => [c.id, c]));
    const users = Map.groupBy(imported.flatMap(({ card }) => [card.parent, ...card.dependsOn].map((id) => ({ id, card }))), (x) => x.id);
    const queue = imported.map((x) => x.card);
    const out = new Set();
    for (const card of queue) {
      if (out.has(card)) continue;
      const lost = [card.parent, ...card.dependsOn].filter((id) => id && !byId.has(id));
      if (lost.length) {
        unlinked.set(card, [...(unlinked.get(card) ?? []), ...lost]);
        Object.assign(card, { parent: byId.has(card.parent) ? card.parent : '', dependsOn: card.dependsOn.filter((id) => byId.has(id)) });
      }
      try {
        checkCard(next, card, byId);
        validate(next, card);
      } catch (e) {
        const original = structuredClone(board.cards.find((c) => c.id === card.id) ?? null);
        setState(next, 'card', card.id, original);
        if (original) byId.set(card.id, original);
        else byId.delete(card.id);
        skip('card', card.id, card.title, e);
        seen.delete(`card ${card.id}`);
        out.add(card);
        for (const x of users.get(card.id) ?? []) queue.push(x.card);
      }
    }
    imported = imported.filter((x) => !out.has(x.card));
    for (const [card, ids] of unlinked) if (!out.has(card)) skip('card', card.id, card.title, { message: `without its links to cards that are not here: ${ids.join(', ')}` });

    // Sin orden explícito, cuenta la posición en el fichero: se respeta el orden actual mientras coincida y las demás se colocan entre sus vecinas.
    // Las sueltas van en otra sección: su sitio entre las de las épicas no se sabe por el fichero.
    const byPlace = Map.groupBy(imported.filter((x) => !x.hasOrder), (x) => `${x.loose} ${x.card.column}`);
    for (const list of byPlace.values()) {
      const { column } = list[0].card;
      let last = -Infinity;
      const own = new Set(list.map((x) => x.card));
      const bottom = next.cards.reduce((max, c) => (c.column === column && !own.has(c) ? Math.max(max, c.order) : max), 0);
      list.forEach((x, i) => {
        if (x.wasIn && x.card.order > last) {
          last = x.card.order;
          return;
        }
        const after = list.slice(i + 1).find((y) => y.wasIn && y.card.order > last)?.card.order;
        if (after !== undefined) x.card.order = last === -Infinity ? after - 1 : (last + after) / 2;
        else x.card.order = last === -Infinity ? bottom + 1 : last + 1;
        last = x.card.order;
      });
    }
    syncEpics(next, []);

    /** @type {Plan} */
    const plan = { create: [], change: [], ignore };
    next.ext ??= {};
    for (const name of model.exact ? Object.keys(board.extensions ?? {}) : []) {
      if (model.ext[name] === undefined || JSON.stringify(model.ext[name]) === JSON.stringify(board.ext?.[name])) continue;
      next.ext[name] = structuredClone(model.ext[name]);
      plan[board.ext?.[name] === undefined ? 'create' : 'change'].push({ kind: 'ext', id: name, title: name });
    }
    /** @param {string} kind @param {string | null} id @param {string} title @param {any} before @param {any} after */
    const report = (kind, id, title, before, after) => {
      const was = from.get(`${kind} ${id}`);
      if (!before) return plan.create.push({ kind, id, title, ...(was && { from: was }) });
      const fields = Object.keys({ ...before, ...after }).filter((k) => !META.includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      const old = before.title ?? before.name ?? '';
      if (fields.length) plan.change.push({ kind, id, title, fields, ...(old !== title && { was: old }) });
      else if (seen.has(id ? `${kind} ${id}` : kind)) plan.ignore.push({ kind, id, title, reason: 'unchanged' });
    };
    if (seen.has('catalogs')) report('catalogs', null, '', board.catalogs, next.catalogs);
    for (const c of next.columns) report('column', c.id, c.name, board.columns.find((x) => x.id === c.id), c);
    for (const e of next.epics) report('epic', e.id, e.title, board.epics.find((x) => x.id === e.id), e);
    for (const c of next.cards) report('card', c.id, c.title, board.cards.find((x) => x.id === c.id), c);
    return { next, plan };
  }

  // Pasa al tablero lo que el plan crea o cambia, con touch para que quede en el historial; el commit lo hace quien llama.
  /** @param {Board} board @param {Board} next @param {Plan} plan @param {Change[]} changes */
  function applyImport(board, next, plan, changes) {
    const items = [...plan.create, ...plan.change];
    for (const kind of /** @type {const} */ (['columns', 'catalogs'])) {
      if (!items.some((x) => `${x.kind}s` === kind || x.kind === kind)) continue;
      touch(board, changes, kind);
      setState(board, kind, null, structuredClone(next[kind]));
    }
    for (const x of items.filter((i) => i.kind === 'epic' || i.kind === 'card')) {
      const kind = /** @type {Kind} */ (x.kind);
      touch(board, changes, kind, x.id);
      setState(board, kind, x.id, structuredClone(stateOf(next, kind, x.id)));
    }
    for (const x of items.filter((i) => i.kind === 'ext')) {
      touch(board, changes, `ext:${x.id}`);
      board.ext[x.title] = structuredClone(next.ext[x.title]);
    }
    Object.assign(board.next, next.next);
    Object.assign(board.people, next.people);
    for (const column of new Set(items.filter((x) => x.kind === 'card').map((x) => stateOf(board, 'card', x.id).column))) renumber(board, changes, column);
  }

  // Avisos al llegar una tarjeta a su columna: que depende de otras sin terminar, si es la de rol doing o más allá, y que con ella
  // la columna pasa de su límite.
  /** @param {Board} board @param {Card} card */
  function arrivalWarnings(board, card) {
    const place = board.columns.findIndex((c) => c.id === card.column);
    const done = new Set(board.columns.filter((c) => c.role === 'done').map((c) => c.id));
    const open = place < board.columns.findIndex((c) => c.role === 'doing') ? [] : card.dependsOn.filter((id) => !done.has(board.cards.find((c) => c.id === id)?.column ?? ''));
    const { name, limit = 0 } = board.columns[place];
    const inside = shownCards(board).filter((c) => c.column === card.column).length;
    return [
      ...(open.length ? [`${card.id} depends on unfinished cards: ${open.join(', ')}`] : []),
      ...(limit && inside > limit ? [`column "${name}" has ${inside} cards, over its limit of ${limit}`] : []),
    ];
  }

  const api = {
    META, MODES, CARD_DEFAULTS, FIELD_TYPES, EPIC_DEFAULTS, SYSTEM_LANG, startTexts, httpError, newBoard, upgrade, syncCards,
    syncEpics, SETTING_TYPES, fieldDefaults, cleanColor, cleanCard, checkCard, cleanColumn, columnWith, cleanEpic, cleanCatalogs,
    cleanRename, cardsToRename, setInCards, checkVersion, stamped, cardsToMove, moveIntoEpic, endOrder, stateOf, setState,
    sameState, undoSteps, statesBefore, toolName, dayOf, isDay, checkDay, recap, touch, renumber, slug, toMarkdown, parseImport, mergeImport, applyImport, arrivalWarnings,
  };
  if (typeof module === 'object') module.exports = api;
  else /** @type {any} */ (globalThis).AtalayaRules = api;
})();
