'use strict';
// Lógica pura de la página (sin DOM), para poder probarla con node:test. La página la carga como /logic.js.
(() => {
  // Los colores que se ofrecen, con sus nombres en swatchNames de los textos. Una épica nueva toma el siguiente.
  const SWATCHES = [
    '#1d4ed8', '#0891b2', '#047857', '#65a30d', '#ca8a04', '#c2410c', '#b91c1c', '#be185d', '#7c3aed', '#64748b',
    '#38bdf8', '#2dd4bf', '#4ade80', '#78350f', '#facc15', '#fb923c', '#f87171', '#f472b6', '#a78bfa', '#1f2937',
  ];

  // Texto negro o blanco, el que más se lea sobre ese color de fondo (#rrggbb): el contraste nunca baja de 4,5.
  function inkFor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
    if (!m) return '#ffffff';
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
  }

  // De #rrggbb a [tono 0-359, viveza 0-100, claridad 0-100] y al revés, para elegir un color con mandos.
  function hexToHsl(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    const [l, d] = [(max + min) / 2, max - min];
    const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [Math.round(h * 60) % 360, Math.round(d ? (d / (1 - Math.abs(2 * l - 1))) * 100 : 0), Math.round(l * 100)];
  }
  function hslToHex(h, s, l) {
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const part = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
    return `#${part(0)}${part(8)}${part(4)}`;
  }

  // Días sueltos (AAAA-MM-DD), a mediodía: un cambio de hora no salta de día.
  const dayOf = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const noon = (day) => new Date(`${day}T12:00:00`);
  const daysFrom = (day, n) => { const d = noon(day); d.setDate(d.getDate() + n); return dayOf(d); };
  const mondayOf = (day) => daysFrom(day, -((noon(day).getDay() + 6) % 7));

  // Lo que se dice de una fecha de entrega: en palabras si ya pasó o es hoy o mañana, y si no el día. tone: el de su etiqueta.
  const formats = {};
  function dueLook(due, today, { t, lang }) {
    /** @type {Intl.DateTimeFormatOptions} */
    const day = { day: 'numeric', month: 'short' };
    formats[lang] ??= { near: new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }), day: new Intl.DateTimeFormat(lang, day), year: new Intl.DateTimeFormat(lang, { ...day, year: 'numeric' }) };
    const days = Math.round((Date.parse(due) - Date.parse(today)) / 864e5);
    // La que dejó de otra forma una extensión con un campo del mismo nombre: tal cual, sin que se caiga el tablero.
    if (Number.isNaN(days)) return { text: String(due), tone: '' };
    if (days < 0) return { text: t('dueWas', formats[lang].near.format(days, 'day')), tone: 't5' };
    if (days < 2) return { text: t('due_', formats[lang].near.format(days, 'day')), tone: 't3' };
    return { text: t('dueOn', formats[lang][due.slice(0, 4) === today.slice(0, 4) ? 'day' : 'year'].format(noon(due))), tone: '' };
  }

  // Todo el texto de la tarjeta, también el de los campos de las extensiones, para la búsqueda.
  function searchable(card) {
    return Object.values(card).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])).join(' ').toLowerCase();
  }

  // Vistas fijas del lateral, además de "todas" ('') y de cada épica (su id).
  const LOOSE = '~loose';
  const ARCHIVE = '~archive';

  // Si una tarjeta sale en la vista: la de una épica enseña sus tarjetas, también si la épica está archivada; las demás
  // dejan fuera las archivadas (por sí mismas o por su épica) salvo con showArchived. ctx: {epics, showArchived}.
  function inView(card, view, ctx) {
    const epic = ctx.epics.find((e) => e.id === card.epic);
    if (view && view !== LOOSE) return card.epic === view && (ctx.showArchived || !card.archived);
    if (view === LOOSE && epic) return false;
    return ctx.showArchived || !(card.archived || epic?.archived);
  }

  // Cabecera de la vista: hechas, bloqueadas (con motivo; una dependencia abierta no es un bloqueo) y horas estimadas.
  function summary(cards, ctx) {
    return {
      done: cards.filter(ctx.isDone).length,
      total: cards.length,
      blocked: cards.filter((c) => c.blocked).length,
      paused: cards.filter((c) => c.paused).length,
      estimate: Math.round(cards.reduce((s, c) => s + (c.estimateH || 0), 0) * 100) / 100,
    };
  }

  // Lo archivado por pestaña: epics (épicas archivadas), loose (sueltas archivadas) o all (épicas y tarjetas archivadas por sí
  // mismas). Las tarjetas de una épica archivada van con ella. text busca en id y título.
  function archiveList(board, tab, text) {
    const needle = String(text ?? '').trim().toLowerCase();
    const epics = tab === 'loose' ? [] : board.epics.filter((e) => e.archived).map((item) => ({ kind: 'epic', item }));
    const cards = tab === 'epics' ? [] : board.cards.filter((c) => c.archived && (tab === 'all' || !c.epic)).map((item) => ({ kind: 'card', item }));
    return [...epics, ...cards].filter((x) => !needle || `${x.item.id} ${x.item.title}`.toLowerCase().includes(needle));
  }

  // due: 'overdue' = vencidas y sin hacer, 'week' = las de esta semana, de lunes a domingo, 'none' = sin fecha.
  function dueMatches(card, due, { today, isDone }) {
    if (due === 'none') return !card.due;
    if (due === 'overdue') return Boolean(card.due) && card.due < today && !isDone(card);
    const monday = mondayOf(today);
    return card.due >= monday && card.due <= daysFrom(monday, 6);
  }

  // filters: {text, type, priority, tag, owner ('-' = sin propietario), blocked, paused ('no' = sin las pausadas, 'only' = solo ellas),
  // due, hideDone, ext: {id: value}}.
  // ctx: {isDone(card), today, extFilters: [{id, match(card, value)}]}.
  function cardMatches(card, filters, ctx) {
    const f = filters ?? {};
    const text = String(f.text ?? '').trim().toLowerCase();
    return (!text || searchable(card).includes(text))
      && (!f.type || card.type === f.type)
      && (!f.priority || card.priority === f.priority)
      && (!f.tag || card.tags.includes(f.tag))
      && (!f.owner || (f.owner === '-' ? !card.owners.length : card.owners.includes(f.owner)))
      && (!f.blocked || Boolean(card.blocked))
      && (!f.paused || Boolean(card.paused) === (f.paused === 'only'))
      && (!f.due || dueMatches(card, f.due, ctx))
      && (!f.hideDone || !ctx.isDone(card))
      && (ctx.extFilters ?? []).every((x) => !f.ext?.[x.id] || x.match(card, f.ext[x.id]));
  }

  // Si hay algún filtro puesto, para ofrecer quitarlos.
  function hasFilters(filters) {
    const { ext = {}, ...own } = filters ?? {};
    return [...Object.values(own), ...Object.values(ext)].some(Boolean);
  }

  // Los filtros de un tablero, sin los de una extensión que ya no los ofrece: no filtran, así que tampoco cuentan.
  function shownFilters(filters, extFilters) {
    const { ext = {}, ...own } = filters ?? {};
    return { ...own, ext: Object.fromEntries(Object.entries(ext).filter(([id]) => extFilters.some((x) => x.id === id))) };
  }

  // Cuántos hay puestos de los que se pliegan en una pantalla estrecha: el texto y los del menú Vista tienen su propio sitio.
  function countFilters(filters) {
    const { type, priority, tag, owner, blocked, paused, due, ext = {} } = filters ?? {};
    return [type, priority, tag, owner, blocked, paused, due, ...Object.values(ext)].filter(Boolean).length;
  }

  // Las tarjetas de una columna con límite: todas, aunque un filtro esconda algunas, menos las archivadas. over: cuántas sobran.
  function columnLoad(board, { id, limit }) {
    const archived = new Set(board.epics.filter((e) => e.archived).map((e) => e.id));
    const count = board.cards.filter((c) => c.column === id && !c.archived && !archived.has(c.epic)).length;
    return { count, over: Math.max(0, count - limit) };
  }

  // Columnas que se pintan y su ancho: llenan el ancho con un mínimo de 232 px; las vacías quedan en una tira de 46 px, salvo que
  // lo estén todas.
  function columnTracks(columns, counts, hideEmpty) {
    const blank = !columns.some((c) => counts[c.id]);
    const shown = columns.filter((c) => !hideEmpty || counts[c.id]);
    return {
      shown: shown.map((column) => ({ column, narrow: !blank && !counts[column.id] })),
      template: shown.map((c) => (blank || counts[c.id] ? 'minmax(232px, 1fr)' : '46px')).join(' ') || '1fr',
    };
  }

  // Carriles del tablero. mode '' → uno sin título; 'epic' → uno por épica con tarjetas y "sin épica"; 'group' → uno por grupo
  // de cada épica (la de la vista o las que tienen tarjetas), aunque esté vacío, y "sin grupo". key = "<épica>:<grupo>".
  // Para las sueltas: 'tag' → uno por primera etiqueta (key "#<etiqueta>") y 'owner' → uno por propietario principal
  // (key "@<id>", título labels.person(id)), con un carril para las que no tienen.
  function lanes(cards, epics, mode, epicId, labels) {
    if (!mode) return [{ key: '', title: '', color: '', cards }];
    if (mode === 'tag' || mode === 'owner') {
      const [mark, valueOf, title, none] = mode === 'tag'
        ? ['#', (c) => c.tags[0] ?? '', (v) => v, labels.noTag]
        : ['@', (c) => c.owners[0] ?? '', (v) => labels.person(v), labels.noOwner];
      const values = [...new Set(cards.map(valueOf).filter(Boolean))].sort();
      const list = values.map((v) => ({ key: `${mark}${v}`, title: title(v), color: '', cards: cards.filter((c) => valueOf(c) === v) }));
      const rest = cards.filter((c) => !valueOf(c));
      if (rest.length || !list.length) list.push({ key: mark, title: none, color: '', cards: rest });
      return list;
    }
    const list = [];
    if (mode === 'group') {
      const inView = epicId ? epics.filter((e) => e.id === epicId) : epics.filter((e) => cards.some((c) => c.epic === e.id));
      for (const e of inView) {
        for (const g of e.groups) list.push({ key: `${e.id}:${g.code}`, title: `${inView.length > 1 ? `${e.title} › ` : ''}${g.code} · ${g.title}`, color: e.color, cards: cards.filter((c) => c.epic === e.id && c.group === g.code) });
      }
      const loose = cards.filter((c) => !c.group || !inView.some((e) => e.id === c.epic && e.groups.some((g) => g.code === c.group)));
      if (loose.length || !list.length) list.push({ key: `${epicId ?? ''}:`, title: labels.noGroup, color: '', cards: loose });
      return list;
    }
    for (const e of epics) {
      const own = cards.filter((c) => c.epic === e.id);
      if (own.length) list.push({ key: `${e.id}:`, title: e.title, color: e.color, cards: own });
    }
    const loose = cards.filter((c) => !c.epic || !epics.some((e) => e.id === c.epic));
    if (loose.length || !list.length) list.push({ key: ':', title: labels.noEpic, color: '', cards: loose });
    return list;
  }

  // Lo básico para citar la tarjeta en un chat. ctx: {board, t, badges(card) → textos de las insignias}.
  function shortText(card, ctx) {
    const { board, t } = ctx;
    const epic = board.epics.find((e) => e.id === card.epic);
    const group = epic?.groups.find((g) => g.code === card.group);
    const parts = [
      board.columns.find((c) => c.id === card.column)?.name, card.type, `${t('priority').toLowerCase()} ${t(card.priority).toLowerCase()}`, card.size,
      card.estimateH ? `${card.estimateH} h` : '',
      card.due ? `${t('due')}: ${card.due}` : '',
      epic ? `${t('epic')} «${epic.title}»${group ? ` › ${group.code} ${group.title}` : ''}` : '',
      ...(ctx.badges?.(card) ?? []),
      card.blocked ? `${t('blocked_').toUpperCase()}: ${ctx.blocked?.(card.blocked) ?? card.blocked}` : '',
      card.paused ? `${t('paused').toUpperCase()}: ${card.paused}` : '',
    ].filter(Boolean);
    return `${card.id} · ${card.title}\n${parts.join(' · ')}`;
  }

  // La tarjeta entera como prompt autocontenido. ctx además: {person(id), fields(card) → [[etiqueta, valor]]}.
  function fullText(card, ctx) {
    const { board, t } = ctx;
    const byId = new Map(board.cards.map((c) => [c.id, c]));
    const columnOf = (id) => board.columns.find((c) => c.id === byId.get(id)?.column)?.name ?? '?';
    const lines = [shortText(card, ctx)];
    if (card.owners.length) lines.push(`${t('owners')}: ${card.owners.map((id) => ctx.person(id).name).join(', ')}`);
    if (card.parent) lines.push(`${t('parent')}: ${card.parent} ${byId.get(card.parent)?.title ?? ''}`.trim());
    if (card.dependsOn.length) lines.push(`${t('dependsOn')}: ${card.dependsOn.map((id) => `${id} (${columnOf(id)})`).join(', ')}`);
    const children = board.cards.filter((c) => c.parent === card.id);
    if (children.length) lines.push(`${t('subtasks_')}: ${children.map((c) => `${c.id} ${c.title} (${columnOf(c.id)})`).join('; ')}`);
    if (card.tags.length) lines.push(`${t('tags')}: ${card.tags.join(', ')}`);
    for (const [label, value] of ctx.fields?.(card) ?? []) lines.push(`${label}: ${value}`);
    if (card.description) lines.push('', card.description);
    if (card.validations.length) lines.push('', `${t('validations')}: ${card.validations.map((v) => `${v.ok ? '[x]' : '[ ]'} ${v.name}`).join(' · ')}`);
    lines.push('', t('copyFooter', card.id, board.title));
    return lines.join('\n');
  }

  // Tarjetas que acaban de llegar a una columna con rol done: para la animación.
  function newlyDone(previous, cards, doneColumns) {
    return new Set(cards.filter((c) => previous.has(c.id) && doneColumns.has(c.column) && !doneColumns.has(previous.get(c.id))).map((c) => c.id));
  }

  // Un salto de línea de Windows es el mismo salto: el campo de la descripción los devuelve todos iguales, y abrir y guardar no la cambia.
  // Lo que no está y lo que se quita (null) también son lo mismo.
  const written = (/** @type {unknown} */ value) => JSON.stringify(value ?? null, (_, x) => (typeof x === 'string' ? x.replaceAll('\r\n', '\n') : x));
  const differs = (a, b) => written(a) !== written(b);

  // Lo que cambia un formulario respecto a la tarjeta o épica que se abrió: solo eso se envía.
  function changedFields(values, original) {
    return Object.fromEntries(Object.entries(values).filter(([k, v]) => differs(v, original[k])));
  }

  // La tarjeta a la que se refiere un texto: su id (solo o con el título detrás) o parte del título, si no hay dudas.
  function findCard(cards, text) {
    const wanted = text.trim().toLowerCase();
    const id = /^t-\d+(?=$|\s)/.exec(wanted)?.[0];
    if (id) return cards.find((c) => c.id.toLowerCase() === id) ?? null;
    const exact = cards.filter((c) => c.title.trim().toLowerCase() === wanted);
    const found = exact.length ? exact : cards.filter((c) => c.title.toLowerCase().includes(wanted));
    return found.length === 1 ? found[0] : null;
  }

  // De lo que se envía, los campos que otro ha cambiado desde que se abrió. Lo que ya quedó igual no choca.
  function clashingFields(patch, original, current) {
    return Object.keys(patch).filter((k) => differs(current[k], original[k]) && differs(current[k], patch[k]));
  }

  const META = ['version', 'updatedAt', 'updatedBy', 'order'];

  // El valor de un campo, como se lee: en el historial y al chocar dos cambios.
  function showValue(field, value, { t, board, person, blocked }) {
    if (value === '' || value === null || value === undefined || (Array.isArray(value) && !value.length)) return t('none');
    if (field === 'column') return board.columns.find((c) => c.id === value)?.name ?? value;
    if (field === 'epic') return board.epics.find((e) => e.id === value)?.title ?? value;
    if (field === 'priority' || field === 'mode') return t(value);
    if (field === 'blocked' && blocked) return blocked(value);
    if (field === 'owners' || field === 'creator') return [].concat(value).map((p) => person(p).name).join(', ');
    if (field === 'validations') return `✓ ${value.filter((v) => v.ok).length}/${value.length}`;
    if (typeof value === 'boolean') return t(value ? 'yes' : 'no');
    if (Array.isArray(value)) return value.map((x) => (typeof x === 'object' ? x.name ?? x.code ?? x.id ?? JSON.stringify(x) : x)).join(', ');
    if (typeof value === 'object') return JSON.stringify(value);
    const text = String(value).replace(/\s+/g, ' ');
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }

  // Un cambio del historial en una frase. ctx: {t, board, person(id), label(field), skip(field)}.
  function describeChange(change, ctx) {
    const { t } = ctx;
    const { kind, id, before, after } = change;
    const show = (field, value) => showValue(field, value, ctx);
    if (kind === 'card' || kind === 'epic') {
      if (!before) return t('hCreated', id, after.title);
      if (!after) return t('hDeleted', id, before.title);
      const fields = Object.keys({ ...before, ...after }).filter((k) => !META.includes(k) && !ctx.skip?.(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      const parts = fields.map((k) => (k === 'column' ? t('hMoved', show(k, before[k]), show(k, after[k])) : `${ctx.label(k)}: ${show(k, before[k])} → ${show(k, after[k])}`));
      if (!parts.length) return JSON.stringify(before.order) !== JSON.stringify(after.order) ? t('hReordered', id) : '';
      return `${id} · ${parts.join(' · ')}`;
    }
    if (kind === 'columns') return `${t('columns')}: ${[before, after].map((list) => (list ?? []).map((c) => (c.limit ? `${c.name} (${c.limit})` : c.name)).join(', ')).join(' → ')}`;
    if (kind === 'board') return `${t('board_')}: ${Object.keys({ ...before, ...after }).filter((k) => before?.[k] !== after?.[k]).map((k) => `${ctx.label(k)}: ${show(k, before?.[k])} → ${show(k, after?.[k])}`).join(' · ')}`;
    if (kind.startsWith('ext:')) return t('hExt', kind.slice(4));
    return t('hChanged', t(`${kind}_`));
  }

  // Un cambio que se puede deshacer o rehacer, en una línea: el principal y cuántos más lleva la misma escritura.
  function describeStep({ change, count = 1 }, ctx) {
    const t = (key, ...args) => ctx.t(key.replace(/^h(?=Created|Deleted|Reordered|Changed|Ext)/, 's'), ...args);
    const text = describeChange(change, { ...ctx, t }) || change.id || change.kind;
    const short = text.length > 140 ? `${text.slice(0, 139)}…` : text;
    return count > 1 ? t('andMore', short, count - 1) : short;
  }

  // El resumen de unos días, por dónde acabó cada tarjeta. notes: lo que añade una extensión a cada una (sus horas), también a las que no
  // cambiaron de columna.
  function recapGroups(recap, { t, board, person, via = (/** @type {string} */ name) => name, notes = {} }) {
    const groups = [];
    const add = (title, item) => {
      if (groups[groups.length - 1]?.title !== title) groups.push({ title, items: [] });
      groups[groups.length - 1].items.push(item);
    };
    for (const c of recap.cards) {
      const path = `${c.created ? t('recapNew') : c.from} → ${c.to || t('recapDeleted')}`;
      add(c.to || t('recapDeletedGroup'), { id: c.id, title: c.title, gone: Boolean(c.gone), finished: Boolean(c.finished), note: notes[c.id] ?? '', sub: [path, [...c.by.map((id) => person(id).name), ...(c.with ?? []).map((x) => t('withAi', x)), ...c.via.map(via)].join(', ')].filter(Boolean).join(' · ') });
    }
    const listed = new Set(recap.cards.map((c) => c.id));
    for (const c of board.cards) if (notes[c.id] && !listed.has(c.id)) add(t('recapSame'), { id: c.id, title: c.title, gone: false, finished: false, note: notes[c.id], sub: '' });
    return groups;
  }

  // Y como texto, para copiarlo. name: de qué días es; figures: las cifras que añaden las extensiones.
  function recapText(recap, name, ctx, figures = []) {
    const { t } = ctx;
    const counts = [t('recapCounts', recap.finished, recap.moved, recap.created), ...figures.map((f) => f.join(' '))].join(' · ');
    return [
      `${name} · ${counts}`,
      ...recapGroups(recap, ctx).flatMap(({ title, items }) => ['', `${title}:`, ...items.map((x) => `- ${[`${x.id} ${x.title}`, x.sub, x.note].filter(Boolean).join(' · ')}`)]),
      ...(recap.changed.length ? ['', t('recapChanged', recap.changed.length)] : []),
      ...(recap.due.length ? ['', `${t('recapDue')}:`, ...recap.due.map((c) => `- ${c.id} ${c.title} · ${dueLook(c.due, recap.today, ctx).text}`)] : []),
      ...(recap.blocked.length ? ['', `${t('recapBlocked')}:`, ...recap.blocked.map((c) => `- ${c.id} ${c.title} · ${ctx.blocked(c.blocked)}`)] : []),
    ].join('\n');
  }

  const reverse = (change) => ({ ...change, before: change.after, after: change.before });

  // Lo que está deshecho en un historial (lo más nuevo primero): manda lo último que se hizo con cada cambio.
  function undoneIds(entries) {
    const last = new Map();
    for (const { undoes, redoes } of [...entries].reverse()) if (undoes ?? redoes) last.set(undoes ?? redoes, Boolean(undoes));
    return new Set([...last.keys()].filter((id) => last.get(id)));
  }

  // A cuántas entradas de un historial (lo más nuevo primero) se puede volver: en un tablero compartido, hasta la que lo compartió.
  function reachable(entries, shared) {
    const start = shared ? entries.findIndex((e) => e.changes.some((c) => c.kind === 'board' && c.before?.mode !== c.after?.mode)) : -1;
    return start < 0 ? entries.length : start + 1;
  }

  // Lo que le falta a un tablero para poder activar una extensión: roles de columna y otras extensiones.
  function missingFor(extension, board) {
    return {
      roles: (extension.roles ?? []).filter((role) => !board.columns.some((c) => c.role === role)),
      requires: (extension.requires ?? []).filter((name) => !(name in (board.extensions ?? {}))),
    };
  }

  // El Markdown que se enseña con formato: la descripción de una tarjeta o de una épica, el «cómo se usa» de una extensión (how.<idioma>.md) y las
  // novedades de una versión. Devuelve bloques para pintar como texto: lo de otra persona nunca es HTML. Lo que no conoce se queda como está escrito.
  // Bloques: h y p (parts); code (text), también para las tablas; ul y ol (start, items: cada uno con sus blocks y, si es una casilla, done y la
  // línea del texto en la que está). Trozos (parts): { text }, { code }, { strong } y { em } (con sus trozos), { href, parts } y { ref }, el id de
  // una tarjeta o de una épica.
  // Una lista dentro de otra, hasta seis. Y un texto enorme se deja sin formato, para que no pare la página.
  const DEPTH = 6;
  const PLAIN_OVER = 100000;
  const MARKS = /`([^`\n]+)`|\*\*(?![\s*])([^]{0,2000}?[^\s*])\*\*|\*(?![\s*])([^*\n]*[^*\s])\*(?![\w*])|\[([^[\]]+)\]\(((?:[^\s()]|\([^\s()]*\))+)\)|https?:\/\/(?:[^\s()[\]<>"'`«»“”]|\([^\s()]*\))+|[TE]-\d{1,8}(?![\w-])/g;

  function textParts(text, inLink = false) {
    const parts = [];
    const marks = new RegExp(MARKS);
    let from = 0;
    for (let m = marks.exec(text); m; m = marks.exec(text)) {
      const [all, code, strong, em, label, href] = m;
      const before = text[m.index - 1] ?? '';
      let end = m.index + all.length;
      /** @type {any} */
      let part = null;
      if (code) part = { code };
      else if (strong) part = { strong: textParts(strong, inLink) };
      else if (em) part = /[\w*]/.test(before) ? null : { em: textParts(em, inLink) };
      // Solo a la web o a una página de la de Atalaya (guide.html#share).
      else if (label) part = !inLink && /^(https?:\/\/|[a-z-]+\.html(#[\w-]*)?$)/.test(href) ? { href, parts: textParts(label, true) } : null;
      else if (all.startsWith('http')) {
        while ('.,;:!?*'.includes(text[end - 1])) end--;
        const url = text.slice(m.index, end);
        part = inLink ? null : { href: url, parts: [{ text: url }] };
      } else part = inLink || /[\w/-]/.test(before) ? null : { ref: all };
      // Parecía una marca y no lo era: se sigue desde el carácter siguiente.
      if (!part) { marks.lastIndex = m.index + 1; continue; }
      if (m.index > from) parts.push({ text: text.slice(from, m.index) });
      parts.push(part);
      from = marks.lastIndex = end;
    }
    if (from < text.length) parts.push({ text: text.slice(from) });
    return parts;
  }

  function textBlocks(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n');
    if (source.length > PLAIN_OVER) return [{ kind: 'p', parts: [{ text: source }] }];
    const lines = source.split('\n');
    const root = [];
    const written = [];
    // Las listas que siguen abiertas, de fuera adentro, y el párrafo al que se le suman líneas.
    /** @type {any[]} */
    const open = [];
    /** @type {any} */
    let p = null;
    const write = (blocks, kind, words) => {
      const block = { kind, words };
      blocks.push(block);
      written.push(block);
      return block;
    };
    for (let i = 0; i < lines.length; i++) {
      const words = lines[i].trim();
      if (!words) { p = null; continue; }
      const indent = lines[i].replace(/\S.*$/, '').replaceAll('\t', '    ').length;
      const item = /^([-*+]|\d{1,9}[.)])\s+(.+)$/.exec(words);
      const fence = /^(`{3,}(?=[^`]*$)|~{3,})/.exec(words)?.[1];
      const table = /^\|.*\|$/.test(words);
      const title = /^#{1,6}\s+(.+)$/.exec(words)?.[1];
      if (item) {
        const kind = /\d/.test(item[1]) ? 'ol' : 'ul';
        while (open.length && indent < open.at(-1).indent) open.pop();
        const deeper = open.length && open.length < DEPTH && indent >= open.at(-1).indent + 2;
        if (!open.length || deeper || open.at(-1).list.kind !== kind) {
          if (open.length && !deeper) open.pop();
          const list = { kind, ...(kind === 'ol' && { start: parseInt(item[1], 10) }), items: [] };
          (open.at(-1)?.list.items.at(-1).blocks ?? root).push(list);
          open.push({ indent, list });
        }
        const box = /^\[([ xX])\]\s+(.+)$/.exec(item[2]);
        const blocks = [];
        open.at(-1).list.items.push({ blocks, ...(box && { done: box[1] !== ' ', line: i }) });
        p = write(blocks, 'p', box ? box[2] : item[2]);
        continue;
      }
      if (p && !fence && !table && !title) { p.words += `\n${words}`; continue; }
      // Va dentro del elemento de lista bajo el que está metido; si no, fuera de todas.
      while (open.length && indent < open.at(-1).indent + 2) open.pop();
      const into = open.at(-1)?.list.items.at(-1).blocks ?? root;
      p = null;
      if (title) write(into, 'h', title);
      else if (table) {
        const rows = [words];
        while (/^\|.*\|$/.test((lines[i + 1] ?? '').trim())) rows.push(lines[++i].trim());
        into.push({ kind: 'code', text: rows.join('\n') });
      } else if (fence) {
        const rows = [];
        while (++i < lines.length && !lines[i].trim().startsWith(fence)) rows.push(lines[i].slice(0, indent).trimStart() + lines[i].slice(indent));
        into.push({ kind: 'code', text: rows.join('\n') });
      } else p = write(into, 'p', words);
    }
    for (const block of written) {
      block.parts = textParts(block.words);
      delete block.words;
    }
    return root;
  }

  // El mismo texto con la casilla de esa línea marcada o sin marcar: lo demás no cambia ni en un carácter.
  const tickLine = (text, line, done) => text.split('\n').map((words, i) => (i === line ? words.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]') : words)).join('\n');

  // La respuesta de un chat suele traer el Markdown dentro de un bloque de código, con texto alrededor: se queda el bloque.
  function unfence(text) {
    const block = /^(`{3,})[^\n`]*\n([\s\S]*?)\n\1[ \t]*$/m.exec(String(text).replace(/\r\n/g, '\n'));
    return block && /^(---|#)/.test(block[2].trimStart()) ? `${block[2].trim()}\n` : text;
  }

  // Tour: el marco alrededor del elemento y el globo a su lado (debajo, encima, a la derecha o a la izquierda, lo primero que quepa;
  // si es tan grande que no cabe en ninguno, dentro), siempre dentro de la ventana.
  function placeBubble(target, bubble, view, gap = 12, pad = 6, edge = 8) {
    const clamp = (value, size, limit) => Math.max(edge, Math.min(value, limit - size - edge));
    const left = Math.min(Math.max(2, target.left - pad), view.width - 2);
    const top = Math.min(Math.max(2, target.top - pad), view.height - 2);
    const right = Math.max(left, Math.min(target.right + pad, view.width - 2));
    const bottom = Math.max(top, Math.min(target.bottom + pad, view.height - 2));
    const ring = { left, top, width: right - left, height: bottom - top };
    const places = [
      ['below', bottom + gap + bubble.height + edge <= view.height, left, bottom + gap],
      ['above', top - gap - bubble.height >= edge, left, top - gap - bubble.height],
      ['right', right + gap + bubble.width + edge <= view.width, right + gap, top],
      ['left', left - gap - bubble.width >= edge, left - gap - bubble.width, top],
      ['inside', true, left + (ring.width - bubble.width) / 2, top + (ring.height - bubble.height) / 2],
    ];
    const [side, , x, y] = /** @type {[string, boolean, number, number]} */ (places.find(([, fits]) => fits));
    return { side, ring, bubble: { left: clamp(x, bubble.width, view.width), top: clamp(y, bubble.height, view.height) } };
  }

  const api = { LOOSE, ARCHIVE, dayOf, daysFrom, mondayOf, dueLook, inView, summary, archiveList, SWATCHES, inkFor, hexToHsl, hslToHex, cardMatches, hasFilters, shownFilters, countFilters, columnLoad, columnTracks, lanes, shortText, fullText, newlyDone, changedFields, clashingFields, findCard, showValue, describeChange, describeStep, recapGroups, recapText, reverse, undoneIds, reachable, missingFor, textBlocks, tickLine, unfence, placeBubble };
  if (typeof module === 'object') module.exports = api;
  else globalThis.AtalayaLogic = api;
})();
