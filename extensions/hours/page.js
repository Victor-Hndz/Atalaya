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
      special: 'Jornadas especiales', specialHelp: 'Se repiten cada año, por ejemplo la de verano. Pon las horas de cada día.', specialAdd: 'Añadir una jornada especial', vacations: 'Vacaciones', vacationsAdd: 'Añadir vacaciones', holidays: 'Festivos', holidaysAdd: 'Añadir un festivo',
      none: 'Ninguna.', noneHoliday: 'Ninguno.', date: 'Fecha', kind: 'Tipo (opcional)', reason: 'Motivo (opcional)', remove: 'Quitar', monthDay: 'día', month: 'mes', until: 'a',
      fill: 'Rellenar los de España', fillHelp: 'Los nacionales, autonómicos y locales de tu municipio, de hoy al final del año que viene. Se piden a {0} (CC BY 4.0), que los saca de los boletines oficiales y solo recibe el código del municipio.',
      province: 'Provincia', town: 'Municipio', choose: 'Elige…', fillGo: 'Rellenar', loading: 'Cargando los municipios…', local: 'locales', regional: 'autonómicos', national: 'nacionales',
      filled: '{0} festivos de {1}: {2}. Compáralos con tu calendario laboral y pulsa «Guardar».', noLocal: 'De {0} faltan los locales: añádelos a mano.', missing: 'Los de {0} aún no están publicados.',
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
      special: 'Special workdays', specialHelp: 'They repeat every year, such as summer hours. Set the hours of each day.', specialAdd: 'Add a special workday', vacations: 'Vacations', vacationsAdd: 'Add vacations', holidays: 'Holidays', holidaysAdd: 'Add a holiday',
      none: 'None.', noneHoliday: 'None.', date: 'Date', kind: 'Type (optional)', reason: 'Reason (optional)', remove: 'Remove', monthDay: 'day', month: 'month', until: 'to',
      fill: 'Fill in those of Spain', fillHelp: 'The national, regional and local ones of your town, from today to the end of next year. They are asked to {0} (CC BY 4.0), which takes them from the official gazettes and only receives the code of the town.',
      province: 'Province', town: 'Town', choose: 'Choose…', fillGo: 'Fill in', loading: 'Loading the towns…', local: 'local', regional: 'regional', national: 'national',
      filled: '{0} holidays of {1}: {2}. Compare them with your work calendar and press "Save".', noLocal: 'The local ones of {0} are missing: add them by hand.', missing: 'Those of {0} are not published yet.',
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
  const ymd = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString('sv'); };

  function field(ctx, label, input, wide = true) {
    const node = ctx.el('label', wide ? 'wide' : '');
    node.append(ctx.el('span', '', label), input);
    return node;
  }

  // Una lista con sus filas y el botón de añadir. make da los campos de una fila ({ nodes, read }) a partir de un elemento o de {}.
  function dateList(ctx, { title, help = '', none, add, items, make }) {
    const section = ctx.el('section', 'panel dates');
    const list = ctx.el('ul', 'rows');
    const rows = new Map();
    const insert = (item) => {
      const li = ctx.el('li');
      const { nodes, read } = make(item);
      const away = ctx.button('×', () => { rows.delete(li); li.remove(); plus.focus(); }, 'ghost away');
      away.title = `${tx(ctx, 'remove')}: ${title}`;
      away.setAttribute('aria-label', away.title);
      // La X, al final de la primera línea.
      li.append(...nodes.filter((n) => !n.classList.contains('week')), away, ...nodes.filter((n) => n.classList.contains('week')));
      rows.set(li, read);
      list.append(li);
      return li;
    };
    items.forEach(insert);
    const plus = ctx.button(`＋ ${add}`, () => insert({}).querySelector('input, select').focus());
    section.append(ctx.el('h3', '', title), ...(help ? [ctx.el('p', 'muted', help)] : []), list, ctx.el('p', 'muted', none), plus);
    const read = () => [...rows.values()].map((one) => one());
    const replace = (next) => { rows.clear(); list.replaceChildren(); next.forEach(insert); };
    return { node: section, read, replace };
  }

  function dateInput(ctx, label, value = '') {
    const input = Object.assign(ctx.el('input'), { type: 'date', value, required: true });
    input.setAttribute('aria-label', label);
    return input;
  }

  function textInput(ctx, label, value = '') {
    const input = Object.assign(ctx.el('input'), { type: 'text', value, placeholder: label });
    input.setAttribute('aria-label', label);
    return input;
  }

  // Un día del año sin año (MM-DD), con dos listas.
  function monthDay(ctx, label, value) {
    const [m, d] = value.split('-').map(Number);
    const day = ctx.el('select');
    const month = ctx.el('select');
    day.append(...Array.from({ length: 31 }, (_, i) => new Option(String(i + 1), String(i + 1))));
    month.append(...Array.from({ length: 12 }, (_, i) => new Option(new Date(2024, i, 1).toLocaleDateString(ctx.lang, { month: 'long' }), String(i + 1))));
    [day.value, month.value] = [String(d), String(m)];
    day.setAttribute('aria-label', `${label}, ${tx(ctx, 'monthDay')}`);
    month.setAttribute('aria-label', `${label}, ${tx(ctx, 'month')}`);
    // Sin días que ese mes no tiene (2024 es bisiesto: el 29 de febrero vale).
    const fit = () => {
      const last = new Date(2024, Number(month.value), 0).getDate();
      for (const option of day.options) option.disabled = Number(option.value) > last;
      if (Number(day.value) > last) day.value = String(last);
    };
    month.addEventListener('change', fit);
    fit();
    return { nodes: [day, month], read: () => [month, day].map((x) => x.value.padStart(2, '0')).join('-') };
  }

  const specialList = (ctx, items) => dateList(ctx, {
    title: tx(ctx, 'special'), help: tx(ctx, 'specialHelp'), none: tx(ctx, 'none'), add: tx(ctx, 'specialAdd'), items,
    make: ({ from = '07-01', to = '08-31', hours: byDay = { monday: 7, tuesday: 7, wednesday: 7, thursday: 7, friday: 7 } }) => {
      const [start, end] = [monthDay(ctx, tx(ctx, 'from'), from), monthDay(ctx, tx(ctx, 'to'), to)];
      const week = ctx.el('div', 'week');
      const inputs = DAYS.map((name, i) => {
        const input = Object.assign(ctx.el('input'), { type: 'number', min: 0, max: 24, step: 'any', value: byDay[name] ?? 0, required: true });
        input.setAttribute('aria-label', `${dayNames(ctx)[i]}, ${tx(ctx, 'hours')}`);
        const label = ctx.el('label');
        label.append(ctx.el('span', '', dayNames(ctx)[i].slice(0, 3)), input);
        week.append(label);
        return input;
      });
      return { nodes: [...start.nodes, ctx.el('span', 'muted', tx(ctx, 'until')), ...end.nodes, week], read: () => ({ from: start.read(), to: end.read(), hours: Object.fromEntries(DAYS.map((name, i) => [name, Number(inputs[i].value)])) }) };
    },
  });

  const vacationList = (ctx, items) => dateList(ctx, {
    title: tx(ctx, 'vacations'), none: tx(ctx, 'none'), add: tx(ctx, 'vacationsAdd'), items,
    make: ({ from, to, type, status = '' }) => {
      const start = dateInput(ctx, tx(ctx, 'from'), from);
      const end = dateInput(ctx, tx(ctx, 'to'), to);
      const kind = textInput(ctx, tx(ctx, 'kind'), type);
      const follow = () => { end.min = start.value; if (!end.value || end.value < start.value) end.value = start.value; };
      start.addEventListener('change', follow);
      end.min = start.value;
      return { nodes: [start, ctx.el('span', 'muted', tx(ctx, 'until')), end, kind, ...(status ? [ctx.el('span', 'chip', status)] : [])], read: () => ({ from: start.value, to: end.value, type: kind.value.trim(), status }) };
    },
  });

  const holidayList = (ctx, items) => dateList(ctx, {
    title: tx(ctx, 'holidays'), none: tx(ctx, 'noneHoliday'), add: tx(ctx, 'holidaysAdd'), items,
    make: ({ date, reason = '', auto = false }) => {
      const day = dateInput(ctx, tx(ctx, 'date'), date);
      const why = textInput(ctx, tx(ctx, 'reason'), reason);
      return { nodes: [day, why], read: () => ({ date: day.value, reason: why.value.trim(), ...(auto && day.value === date && why.value.trim() === reason ? { auto } : {}) }) };
    },
  });

  // Rellena los festivos con los del municipio, sin guardar. Los que puso antes y siguen igual (auto) se cambian por los nuevos;
  // los escritos a mano se quedan. El municipio se recuerda en este navegador y no en el tablero, que puede estar compartido.
  function fillHolidays(ctx, list) {
    const KEY = 'atalaya.hours.town';
    const box = ctx.el('div', 'stack fill');
    const [before, after] = tx(ctx, 'fillHelp', '|').split('|');
    const help = ctx.el('p', 'muted');
    help.append(before, Object.assign(ctx.el('a', '', 'festivos.io'), { href: 'https://festivos.io', target: '_blank', rel: 'noopener' }), after);
    const status = ctx.el('p');
    status.setAttribute('role', 'status');
    const fields = ctx.el('div', 'fields');
    const choose = async () => {
      open.disabled = true;
      status.textContent = tx(ctx, 'loading');
      const { provinces } = await ctx.api('GET', ctx.url('towns')).catch((e) => { status.textContent = ''; open.disabled = false; throw e; });
      status.textContent = '';
      const [province, town] = [ctx.el('select'), ctx.el('select')];
      const options = (items) => [new Option(tx(ctx, 'choose'), ''), ...items];
      province.append(...options(provinces.map((p, i) => new Option(p.name, String(i)))));
      const go = ctx.button(tx(ctx, 'fillGo'), () => ctx.run(fill()));
      const showTowns = () => {
        town.replaceChildren(...options((provinces[Number(province.value || -1)]?.towns ?? []).map(([code, name]) => new Option(name, code))));
        // Ceuta y Melilla: una provincia con un solo municipio.
        if (town.options.length === 2) town.selectedIndex = 1;
        town.disabled = !province.value;
        go.disabled = !town.value;
      };
      const saved = localStorage.getItem(KEY);
      const at = provinces.findIndex((p) => p.towns.some(([code]) => code === saved));
      province.value = at < 0 ? '' : String(at);
      showTowns();
      if (at >= 0) town.value = saved;
      go.disabled = !town.value;
      province.addEventListener('change', showTowns);
      town.addEventListener('change', () => { go.disabled = !town.value; });
      const fill = async () => {
        go.disabled = true;
        const name = town.selectedOptions[0].text;
        try {
          const found = await ctx.api('GET', ctx.url(`holidays?town=${town.value}`));
          localStorage.setItem(KEY, town.value);
          const kept = list.read().filter((h) => !h.auto || h.date < ymd(0));
          const added = found.holidays.filter((h) => !kept.some((k) => k.date === h.date));
          list.replace([...kept, ...added.map(({ date, reason }) => ({ date, reason, auto: true }))].sort((a, b) => a.date.localeCompare(b.date)));
          const levels = ['national', 'regional', 'local'].map((level) => [found.holidays.filter((h) => h.level === level).length, tx(ctx, level)]).filter(([n]) => n);
          status.textContent = [
            tx(ctx, 'filled', found.holidays.length, name, levels.map((l) => l.join(' ')).join(', ')),
            ...['noLocal', 'missing'].map((key) => found[key].length && tx(ctx, key, found[key].join(', '))),
          ].filter(Boolean).join(' ');
        } finally {
          go.disabled = !town.value;
        }
      };
      fields.append(field(ctx, tx(ctx, 'province'), province, false), field(ctx, tx(ctx, 'town'), town, false), go);
      open.replaceWith(fields);
      (at < 0 ? province : go).focus();
    };
    const open = ctx.button(tx(ctx, 'fill'), () => ctx.run(choose()));
    box.append(help, open, status);
    list.node.querySelector('h3').after(box);
  }

  async function openWorkday(ctx) {
    const { workday } = await ctx.api('GET', ctx.url('workday'));
    const grid = ctx.el('div', 'workday');
    grid.append(...['day', 'start', 'end', 'break', 'hours'].map((k) => ctx.el('b', '', tx(ctx, k))));
    const rows = DAYS.map((name, i) => {
      const day = workday.days[name];
      const dayName = dayNames(ctx)[i];
      const check = Object.assign(ctx.el('input'), { type: 'checkbox', className: 'switch', checked: Boolean(day.start), title: tx(ctx, 'working') });
      const label = ctx.el('label', 'check');
      label.append(check, dayName);
      const [start, end, pause] = [['time', day.start], ['time', day.end], ['number', day.start ? day.breakMin : '']].map(([type, value], j) => {
        const input = Object.assign(ctx.el('input'), { type, value, required: true });
        if (type === 'number') Object.assign(input, { min: 0, max: 600, step: 'any' });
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
    const [special, vacations, holidays] = [specialList(ctx, workday.special), vacationList(ctx, workday.vacations), holidayList(ctx, workday.holidays)];
    fillHolidays(ctx, holidays);
    const form = ctx.el('form', 'stack');
    form.addEventListener('submit', (e) => e.preventDefault());
    const save = ctx.button(tx(ctx, 'save'), () => form.reportValidity() && ctx.run(ctx.api('PUT', ctx.url('workday'), {
      days: Object.fromEntries(rows.map((r) => [r.name, r.check.checked ? { start: r.start.value, end: r.end.value, breakMin: Number(r.pause.value) || 0 } : { start: '', end: '' }])),
      special: special.read(), vacations: vacations.read(), holidays: holidays.read(),
    }).then(() => { ctx.toast(tx(ctx, 'saved')); ctx.closeView(); })), 'primary');
    const foot = ctx.el('div', 'row');
    foot.append(ctx.el('span', 'muted', workday.importedAt ? tx(ctx, 'imported', new Date(workday.importedAt).toLocaleString(ctx.lang)) : ''), ctx.el('span', 'spacer'), save);
    form.append(grid, totalBox, vacations.node, holidays.node, special.node, foot);
    ctx.openView(tx(ctx, 'workday'), ctx.el('p', 'muted', tx(ctx, 'workdayHelp')), form);
  }

  function summaryText(ctx, s, name) {
    const columns = Object.fromEntries(ctx.board.columns.map((c) => [c.id, c.name]));
    return [
      `${name} (${s.from === s.to ? s.from : `${s.from} → ${s.to}`}) · ${hours(ctx, s.hours)} h ${tx(ctx, 'clockH')}`,
      ...s.cards.map((c) => `- ${c.id} ${c.title}${c.hours ? ` · ${hours(ctx, c.hours)} h` : ''}${c.steps.length ? ` · ${c.steps.map((x) => columns[x.column] ?? x.column).join(' → ')}` : ''}`),
      s.done.length ? `${tx(ctx, 'done')}: ${s.done.join(', ')}` : '',
      s.blocked.length ? `${tx(ctx, 'blocked')}: ${s.blocked.map((b) => `${b.id} (${ctx.blockedText(b.blocked)})`).join('; ')}` : '',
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
        li.append(ctx.button(b.id, () => ctx.openCard(b.id), 'chip tone-bad'), ctx.el('span', '', b.title), ctx.el('span'), ctx.el('span', 'sub', `⛔ ${ctx.blockedText(b.blocked)}`));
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
      [/^festivos\.io does not answer \((.+)\)$/, 'festivos.io no contesta ($1): mira si tienes conexión y prueba otra vez'], [/^festivos\.io has no holidays for .+$/, 'festivos.io no tiene los festivos de ese municipio'],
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
