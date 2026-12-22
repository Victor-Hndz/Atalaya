'use strict';
// Horas: gastado/estimado y barra en la tarjeta, hoy y la semana en la cabecera, la jornada y el resumen (tecla r) en vistas.
(() => {
  const TEXTS = {
    es: {
      spent: 'Horas gastadas', spentHelp: 'Corrige el total; el reloj sigue sumando dentro de la jornada mientras esté en curso.', ofEstimate: '{0} de {1} h estimadas',
      today: 'Hoy', week: 'Semana', off: 'sin jornada', holiday: 'festivo', vacation: 'vacaciones', workday: 'Jornada y vacaciones', todayHint: 'La jornada de hoy: abre Jornada y vacaciones',
      summary: 'Resumen', summaryHint: 'Lo hecho hoy o esta semana, listo para copiar (R)', save: 'Guardar', from: 'Desde', to: 'Hasta', saved: 'Jornada guardada',
      day: 'Día', start: 'Entrada', end: 'Salida', break: 'Pausa (min)', hours: 'Horas', free: 'Libre', weekly: 'Total semanal', working: 'Día con jornada',
      workdayHelp: 'Las horas de cada día son la salida menos la entrada y la pausa. El reloj de una tarjeta en curso solo corre en esa franja, como mucho esas horas, y nunca en festivos, vacaciones ni días sin jornada.',
      special: 'Jornadas especiales (cada año; una por línea: desde | hasta | horas de L M X J V S D)', vacations: 'Vacaciones (una por línea: desde | hasta | tipo | estado)', holidays: 'Festivos (uno por línea: fecha | motivo)',
      imported: 'Importada el {0}.', periodToday: 'Hoy', periodYesterday: 'Ayer', periodWeek: 'Esta semana', periodLast: 'Semana pasada', period: 'Periodo',
      clockH: 'de reloj', touched: 'tarjetas tocadas', done: 'terminadas', blocked: 'Bloqueadas', nothing: 'Nada que contar en este periodo.', copy: 'Copiar resumen', copied: 'Resumen copiado',
      days: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'],
    },
    en: {
      spent: 'Hours spent', spentHelp: 'Corrects the total; the clock keeps adding within the workday while it is in progress.', ofEstimate: '{0} of {1} h estimated',
      today: 'Today', week: 'Week', off: 'no workday', holiday: 'holiday', vacation: 'vacation', workday: 'Workday and vacations', todayHint: 'Today\'s workday: opens Workday and vacations',
      summary: 'Summary', summaryHint: 'What was done today or this week, ready to copy (R)', save: 'Save', from: 'From', to: 'To', saved: 'Workday saved',
      day: 'Day', start: 'Start', end: 'End', break: 'Break (min)', hours: 'Hours', free: 'Off', weekly: 'Weekly total', working: 'Working day',
      workdayHelp: 'The hours of each day are the end minus the start and the break. The clock of a card in progress only runs within that slot, at most those hours, and never on holidays, vacations or days off.',
      special: 'Special workdays (every year; one per line: from | to | hours of M T W T F S S)', vacations: 'Vacations (one per line: from | to | type | status)', holidays: 'Holidays (one per line: date | reason)',
      imported: 'Imported on {0}.', periodToday: 'Today', periodYesterday: 'Yesterday', periodWeek: 'This week', periodLast: 'Last week', period: 'Period',
      clockH: 'on the clock', touched: 'cards touched', done: 'done', blocked: 'Blocked', nothing: 'Nothing to report in this period.', copy: 'Copy summary', copied: 'Summary copied',
      days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    },
  };
  const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const tx = (ctx, key, ...args) => String(TEXTS[ctx.lang]?.[key] ?? TEXTS.en[key]).replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
  const dayNames = (ctx) => TEXTS[ctx.lang]?.days ?? TEXTS.en.days;
  const hours = (ctx, n) => (Math.round((n ?? 0) * 100) / 100).toLocaleString(ctx.lang);
  const minutes = (clock) => (clock ? Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) : NaN);
  const lines = (text) => text.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter(([a]) => a);
  const ymd = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString('sv'); };

  function field(ctx, label, input, wide = true) {
    const node = ctx.el('label', wide ? 'wide' : '');
    node.append(ctx.el('span', '', label), input);
    return node;
  }

  async function openWorkday(ctx) {
    const { workday } = await ctx.api('GET', ctx.url('workday'));
    const grid = ctx.el('div', 'workday');
    grid.append(...['day', 'start', 'end', 'break', 'hours'].map((k) => ctx.el('b', '', tx(ctx, k))));
    const rows = DAYS.map((name, i) => {
      const day = workday.days[name];
      const dayName = dayNames(ctx)[i];
      const check = Object.assign(ctx.el('input'), { type: 'checkbox', checked: Boolean(day.start), title: tx(ctx, 'working') });
      const label = ctx.el('label', 'check');
      label.append(check, dayName);
      const [start, end, pause] = [['time', day.start], ['time', day.end], ['number', day.start ? day.breakMin : '']].map(([type, value], j) => {
        const input = Object.assign(ctx.el('input'), { type, value });
        if (type === 'number') Object.assign(input, { min: 0, max: 600, step: 5 });
        input.setAttribute('aria-label', `${dayName}, ${tx(ctx, ['start', 'end', 'break'][j])}`);
        return input;
      });
      const total = ctx.el('span', 'h');
      grid.append(label, start, end, pause, total);
      return { name, check, start, end, pause, total, cells: [label, start, end, pause, total] };
    });
    const sum = ctx.el('span');
    const totalBox = ctx.el('div', 'total');
    totalBox.append(ctx.el('span', '', tx(ctx, 'weekly')), sum);
    // Horas de cada día y total semanal, en vivo; un día sin jornada queda atenuado.
    const update = () => {
      let week = 0;
      for (const r of rows) {
        for (const input of [r.start, r.end, r.pause]) input.disabled = !r.check.checked;
        const h = r.check.checked ? (minutes(r.end.value) - minutes(r.start.value) - (Number(r.pause.value) || 0)) / 60 : 0;
        const valid = Number.isFinite(h) && h > 0;
        week += valid ? h : 0;
        r.total.textContent = r.check.checked ? (valid ? `${hours(ctx, h)} h` : '—') : tx(ctx, 'free');
        for (const c of r.cells) c.classList.toggle('off', !r.check.checked);
      }
      sum.textContent = `${hours(ctx, week)} h`;
    };
    grid.addEventListener('input', update);
    update();
    const area = (value, rowsCount, placeholder) => Object.assign(ctx.el('textarea'), { value, rows: rowsCount, spellcheck: false, placeholder });
    const special = area(workday.special.map((s) => `${s.from} | ${s.to} | ${DAYS.map((d) => s.hours[d] ?? 0).join(' ')}`).join('\n'), 2, '07-01 | 08-31 | 7 7 7 7 7 0 0');
    const vacations = area(workday.vacations.map((v) => [v.from, v.to, v.type, v.status].join(' | ').replace(/( \| )+$/, '')).join('\n'), 3, '2026-12-24 | 2026-12-31');
    const holidays = area(workday.holidays.map((h) => `${h.date} | ${h.reason}`).join('\n'), 3, '2026-12-25 | …');
    const save = ctx.button(tx(ctx, 'save'), () => ctx.run(ctx.api('PUT', ctx.url('workday'), {
      days: Object.fromEntries(rows.map((r) => [r.name, r.check.checked ? { start: r.start.value, end: r.end.value, breakMin: Number(r.pause.value) || 0 } : { start: '', end: '' }])),
      special: lines(special.value).map(([from, to, h = '']) => ({ from, to, hours: Object.fromEntries(h.split(/\s+/).map((n, i) => [DAYS[i], Number(n.replace(',', '.')) || 0]).filter(([d]) => d)) })),
      vacations: lines(vacations.value).map(([from, to, type = '', status = '']) => ({ from, to: to || from, type, status })),
      holidays: lines(holidays.value).map(([date, reason = '']) => ({ date, reason })),
    }).then(() => { ctx.toast(tx(ctx, 'saved')); ctx.closeView(); })), 'primary');
    const foot = ctx.el('div', 'row');
    foot.append(ctx.el('span', 'muted', workday.importedAt ? tx(ctx, 'imported', new Date(workday.importedAt).toLocaleString(ctx.lang)) : ''), ctx.el('span', 'spacer'), save);
    ctx.openView(tx(ctx, 'workday'), ctx.el('p', 'muted', tx(ctx, 'workdayHelp')), grid, totalBox,
      field(ctx, tx(ctx, 'special'), special), field(ctx, tx(ctx, 'vacations'), vacations), field(ctx, tx(ctx, 'holidays'), holidays), foot);
  }

  function summaryText(ctx, s, name) {
    const columns = Object.fromEntries(ctx.board.columns.map((c) => [c.id, c.name]));
    return [
      `${name} (${s.from === s.to ? s.from : `${s.from} → ${s.to}`}) · ${hours(ctx, s.hours)} h ${tx(ctx, 'clockH')}`,
      ...s.cards.map((c) => `- ${c.id} ${c.title}${c.hours ? ` · ${hours(ctx, c.hours)} h` : ''}${c.steps.length ? ` · ${c.steps.map((x) => columns[x.column] ?? x.column).join(' → ')}` : ''}`),
      s.done.length ? `${tx(ctx, 'done')}: ${s.done.join(', ')}` : '',
      s.blocked.length ? `${tx(ctx, 'blocked')}: ${s.blocked.map((b) => `${b.id} (${b.blocked})`).join('; ')}` : '',
    ].filter(Boolean).join('\n');
  }

  function openSummary(ctx) {
    const monday = -((new Date().getDay() + 6) % 7);
    const periods = { periodToday: [0, 0], periodYesterday: [-1, -1], periodWeek: [monday, 0], periodLast: [monday - 7, monday - 1] };
    const from = Object.assign(ctx.el('input'), { type: 'date' });
    const to = Object.assign(ctx.el('input'), { type: 'date' });
    from.setAttribute('aria-label', tx(ctx, 'from'));
    to.setAttribute('aria-label', tx(ctx, 'to'));
    const tabs = ctx.el('div', 'segmented');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', tx(ctx, 'period'));
    const out = ctx.el('div', 'stack');
    const columns = Object.fromEntries(ctx.board.columns.map((c) => [c.id, c.name]));
    let current = null;
    let name = '';
    const show = () => ctx.run(ctx.api('GET', ctx.url(`summary?from=${from.value}&to=${to.value}`)).then((s) => {
      current = s;
      const figures = ctx.el('div', 'figures');
      figures.append(...[[`${hours(ctx, s.hours)} h`, tx(ctx, 'clockH')], [s.cards.length, tx(ctx, 'touched')], [s.done.length, tx(ctx, 'done')]].map(([n, label]) => {
        const box = ctx.el('div');
        box.append(ctx.el('b', '', String(n)), ctx.el('small', '', label));
        return box;
      }));
      const time = (at) => new Date(at).toLocaleString(ctx.lang, { weekday: s.from === s.to ? undefined : 'short', hour: '2-digit', minute: '2-digit' });
      const list = ctx.el('ul', 'list');
      list.append(...s.cards.map((c) => {
        const li = ctx.el('li');
        li.append(ctx.button(c.id, () => ctx.openCard(c.id), `chip ${s.done.includes(c.id) ? 'tone-ok' : ''}`), ctx.el('span', '', c.title), ctx.el('b', '', c.hours ? `${hours(ctx, c.hours)} h` : ''),
          ctx.el('span', 'sub', c.steps.map((x) => `${columns[x.column] ?? x.column} ${time(x.at)}`).join(' → ')));
        return li;
      }), ...s.blocked.map((b) => {
        const li = ctx.el('li');
        li.append(ctx.button(b.id, () => ctx.openCard(b.id), 'chip tone-bad'), ctx.el('span', '', b.title), ctx.el('span'), ctx.el('span', 'sub', `⛔ ${b.blocked}`));
        return li;
      }));
      out.replaceChildren(figures, s.cards.length || s.blocked.length ? list : ctx.el('p', 'muted', tx(ctx, 'nothing')));
    }));
    const pick = (key) => {
      const [a, b] = periods[key];
      [from.value, to.value, name] = [ymd(a), ymd(b), tx(ctx, key)];
      for (const btn of tabs.children) btn.setAttribute('aria-pressed', String(btn.dataset.period === key));
      show();
    };
    for (const key of Object.keys(periods)) {
      const btn = ctx.button(tx(ctx, key), () => pick(key));
      btn.dataset.period = key;
      tabs.append(btn);
    }
    for (const input of [from, to]) {
      input.addEventListener('change', () => {
        name = `${from.value} → ${to.value}`;
        for (const btn of tabs.children) btn.setAttribute('aria-pressed', 'false');
        show();
      });
    }
    const bar = ctx.el('div', 'row');
    bar.append(tabs, ctx.el('span', 'spacer'), from, to);
    const foot = ctx.el('div', 'row');
    foot.append(ctx.el('span', 'spacer'), ctx.button(tx(ctx, 'copy'), () => current && ctx.copy(summaryText(ctx, current, name), tx(ctx, 'copied')), 'primary'));
    ctx.openView(tx(ctx, 'summary'), bar, out, foot);
    pick('periodToday');
  }

  Atalaya.register('hours', {
    errors: { es: [
      [/^spentH must be .+$/, 'las horas tienen que ser un número, 0 o más'], [/invalid time \((.*?)\).*$/, 'hora no válida ($1): escríbela como 08:30'], [/invalid date \((.*?)\).*$/, 'fecha no válida ($1)'],
      [/^(\S+): the end must be after the start$/, 'la salida tiene que ser después de la entrada'], [/^(\S+): the break \((.+?) min\) does not fit .+$/, 'la pausa de $2 min no cabe entre la entrada y la salida'],
      [/^vacation: (\S+) is after (\S+)$/, 'en las vacaciones, $1 es después de $2'], [/^(\S+): hours between 0 and 24$/, '$1: las horas van de 0 a 24'],
    ] },
    badges(card, ctx) {
      const spent = ctx.view.spentH?.[card.id] ?? 0;
      if (!spent && !card.estimateH) return [];
      const over = Boolean(card.estimateH) && spent > card.estimateH;
      const text = `⏱ ${hours(ctx, spent)}${card.estimateH ? `/${hours(ctx, card.estimateH)}` : ''} h`;
      /** @type {import('../atalaya').Badge[]} */
      const items = [{ text, title: tx(ctx, 'spent'), tone: over ? 'bad' : '' }];
      if (card.estimateH) items.push({ bar: spent / card.estimateH, over, label: text, title: tx(ctx, 'ofEstimate', hours(ctx, spent), hours(ctx, card.estimateH)) });
      return items;
    },
    header(ctx) {
      const day = ctx.view.today;
      if (!day) return [];
      const text = day.working ? `${tx(ctx, 'today')} · ${day.start}–${day.end} · ${hours(ctx, day.hours)} h` : `${tx(ctx, 'today')} · ${tx(ctx, day.reason === 'none' ? 'off' : day.reason)}${day.note ? ` · ${day.note}` : ''}`;
      const chip = ctx.button(`${text} · ${tx(ctx, 'week')} ${hours(ctx, ctx.view.week?.clockH)} h`, () => ctx.run(openWorkday(ctx)), `chip ${day.working ? 'tone-ok' : 'tone-accent'}`);
      chip.title = tx(ctx, 'todayHint');
      const summary = ctx.button(tx(ctx, 'summary'), () => openSummary(ctx));
      summary.title = tx(ctx, 'summaryHint');
      return [chip, summary];
    },
    // Las horas gastadas se corrigen escribiendo el total; el servidor guarda el ajuste.
    detail(card, ctx) {
      const spent = ctx.view.spentH?.[card.id] ?? 0;
      const input = Object.assign(ctx.el('input'), { type: 'number', step: '0.25', min: '0', value: spent });
      const label = field(ctx, tx(ctx, 'spent'), input, false);
      label.title = tx(ctx, 'spentHelp');
      const node = ctx.el('div', 'fields');
      node.append(label);
      return { node, read: () => (Number(input.value) !== spent ? { spentH: Number(input.value) || 0 } : {}) };
    },
    keys: { r: openSummary },
  });
})();
