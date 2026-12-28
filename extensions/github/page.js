'use strict';
// GitHub: insignia y detalle de las pull requests de cada tarjeta, estado de la CI en la cabecera, y una vista con todo y con lo que salió en cada versión.
(() => {
  const TEXTS = {
    es: {
      title: 'GitHub', hint: 'Pull requests y CI, leídas de GitHub en solo lectura', sync: 'Leer ahora', reading: 'leyendo…', read: 'Leído {0}', open: 'Abrir en GitHub', newTab: 'Se abre en otra pestaña',
      OPEN: 'abierta', MERGED: 'fusionada', CLOSED: 'cerrada', draft: 'borrador', conflicts: 'conflictos', fork: 'de un fork',
      ciOk: 'CI correcta', ciBad: 'CI con fallos', ciPending: 'CI en marcha', ciNone: 'sin CI', runOk: 'correcta', runBad: 'con fallos', runPending: 'en marcha', failed: 'Fallan: {0}', approved: 'aprobada', changes: 'piden cambios',
      main: 'CI de {0}', prs: 'Pull requests', noPrs: 'Este repositorio no tiene pull requests.', release: 'Última versión: {0}', older: 'Cerradas ({0})', branches: '{0} → {1}', cards: 'Tarjetas:',
      done: 'GitHub: {0}', nothing: 'GitHub leído: sin cambios en las tarjetas',
      repo: 'Repositorio', repoHelp: 'dueño/nombre, o su dirección en GitHub', choose: 'Usar este repositorio', change: 'Cambiar de repositorio', chosen: 'Repositorio {0} conectado',
      guideLead: 'Conecta este tablero con un repositorio. Atalaya solo lee: nunca escribe nada en GitHub.',
      first: 'Preparar', firstSteps: ['Instala «gh», la herramienta de GitHub, desde cli.github.com.', 'Inicia sesión una vez con: gh auth login', 'Elige aquí el repositorio.'],
      how: 'Cómo se enlazan y se mueven las tarjetas',
      versions: 'Versiones', see: 'Qué se ve', latest: 'Última versión: {0}', ahead: 'Commits sin publicar en {0}: {1}', upToDate: 'En {0} no hay nada sin publicar',
      noVersions: 'Este repositorio todavía no tiene etiquetas de git con un número de versión, como v1.2.0.', versionsBad: 'No se han podido leer las versiones: {0}',
      planned: 'Previstas', plannedHint: 'Salen de las etiquetas de las tarjetas que son un número de versión, como 1.2.0.', progress: '{0}: {1} de {2} hechas', allDone: 'Están todas hechas.', next: 'Sin publicar ({0})', nothingNext: 'No hay nada pendiente de publicar.',
      version: '{0} · {1} · pull requests: {2}', releasePage: 'Abrir la release', commit: 'Commit {0}', noPulls: 'No se conoce ninguna pull request de esta versión.', partial: 'Tiene demasiados commits para leerlos todos: pueden faltar pull requests.',
      missed: 'No salieron: {0}', missedHint: 'Tienen la etiqueta de esta versión, pero no salieron en ella:', unknown: 'Pull requests fusionadas sin versión conocida, por ser antiguas o de otra rama: {0}', blockedCard: 'bloqueada', pausedCard: 'en pausa', archivedCard: 'archivada',
      cameOut: 'Salió en {0}', unreleased: 'Sin publicar', byVersion: 'Versión: todas',
      failing: 'falla la CI', clash: 'tiene conflictos', shut: 'cerrada sin fusionar',
      unlinked: 'No se han enlazado solas ({0})', twin: 'Nombran una tarjeta por su número, pero el tablero «{0}» lee el mismo repositorio y puede ser una de las suyas.',
      stranger: 'Nombran una tarjeta por su número, pero son de otra persona, que puede tener su propio tablero.',
      linkThem: 'Si es la tuya, escribe en la tarjeta el número de la pull request, como {0}. Para que se enlacen solas, pon un prefijo en los ajustes: con ATA, la T-12 se nombra ATA-12.', settings: 'Ajustes',
    },
    en: {
      title: 'GitHub', hint: 'Pull requests and CI, read from GitHub read only', sync: 'Read now', reading: 'reading…', read: 'Read {0}', open: 'Open in GitHub', newTab: 'Opens in a new tab',
      OPEN: 'open', MERGED: 'merged', CLOSED: 'closed', draft: 'draft', conflicts: 'conflicts', fork: 'from a fork',
      ciOk: 'CI passes', ciBad: 'CI fails', ciPending: 'CI running', ciNone: 'no CI', runOk: 'passes', runBad: 'fails', runPending: 'running', failed: 'Failing: {0}', approved: 'approved', changes: 'changes requested',
      main: 'CI of {0}', prs: 'Pull requests', noPrs: 'This repository has no pull requests.', release: 'Latest release: {0}', older: 'Closed ({0})', branches: '{0} → {1}', cards: 'Cards:',
      done: 'GitHub: {0}', nothing: 'GitHub read: no card changed',
      repo: 'Repository', repoHelp: 'owner/name, or its address on GitHub', choose: 'Use this repository', change: 'Change repository', chosen: 'Repository {0} connected',
      guideLead: 'Connect this board with a repository. Atalaya only reads: it never writes anything to GitHub.',
      first: 'Get ready', firstSteps: ['Install "gh", the GitHub tool, from cli.github.com.', 'Sign in once with: gh auth login', 'Choose the repository here.'],
      how: 'How cards are linked and moved',
      versions: 'Versions', see: 'What to see', latest: 'Latest version: {0}', ahead: 'Unreleased commits on {0}: {1}', upToDate: 'Nothing unreleased on {0}',
      noVersions: 'This repository has no git tags with a version number yet, such as v1.2.0.', versionsBad: 'The versions could not be read: {0}',
      planned: 'Planned', plannedHint: 'They come from the card tags that are a version number, such as 1.2.0.', progress: '{0}: {1} of {2} done', allDone: 'All of them are done.', next: 'Unreleased ({0})', nothingNext: 'There is nothing waiting to be released.',
      version: '{0} · {1} · pull requests: {2}', releasePage: 'Open the release', commit: 'Commit {0}', noPulls: 'No pull request of this version is known.', partial: 'It has too many commits to read them all: pull requests may be missing.',
      missed: 'Left out: {0}', missedHint: 'They have the tag of this version, but did not come out in it:', unknown: 'Merged pull requests with no known version, old ones or from another branch: {0}', blockedCard: 'blocked', pausedCard: 'paused', archivedCard: 'archived',
      cameOut: 'Came out in {0}', unreleased: 'Unreleased', byVersion: 'Version: all',
      failing: 'CI fails', clash: 'has conflicts', shut: 'closed without merging',
      unlinked: 'Not linked on their own ({0})', twin: 'They name a card by its number, but the board "{0}" reads the same repository and it may be one of its cards.',
      stranger: 'They name a card by its number, but they are from another person, who may have a board of their own.',
      linkThem: 'If it is yours, write the number of the pull request on the card, such as {0}. For them to be linked on their own, set a prefix in the settings: with ATA, T-12 is named ATA-12.', settings: 'Settings',
    },
  };
  const ERRORS = {
    es: [
      [/^gh is not installed$/, 'falta «gh», la herramienta de GitHub: se descarga de cli.github.com'], [/^gh has no session$/, '«gh» no tiene la sesión iniciada: usa «gh auth login»'],
      [/^gh did not return JSON$/, '«gh» ha contestado algo que no se entiende: prueba a actualizarlo'], [/^repo must be owner\/name$/, 'el repositorio se escribe como dueño/nombre'],
      [/^choose the repository first$/, 'elige antes el repositorio'], [/^not a pull request: (.+)$/, '«$1» no es una pull request: escribe #5'],
      [/^that pull request is from another repository \((.+)\): this board reads (.+)$/, 'esa pull request es de otro repositorio ($1); este tablero lee $2'],
      [/^to link an address, first choose the repository of this board$/, 'para enlazar una dirección, elige antes el repositorio de este tablero en la extensión GitHub'],
      [/^GraphQL: Could not resolve to a Repository with the name '(.+?)'.*$/, 'no existe el repositorio $1, o tu usuario no puede verlo'],
    ],
  };
  const tx = (ctx, key, ...args) => (TEXTS[ctx.lang] ?? TEXTS.en)[key].replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
  // Los motivos de bloqueo que escribe server.js.
  const PROBLEMS = { 'CI fails': 'failing', 'merge conflicts': 'clash', 'closed without merging': 'shut' };
  // Cómo va una pull request: tono y palabra. El color nunca va solo.
  const ci = (pr) => (pr.checks.failed.length ? ['bad', 'ciBad'] : pr.checks.pending ? ['warn', 'ciPending'] : pr.checks.ok ? ['ok', 'ciOk'] : ['', 'ciNone']);
  const state = (pr) => (pr.state === 'MERGED' ? ['accent', 'MERGED'] : pr.state === 'CLOSED' ? ['bad', 'CLOSED'] : pr.draft ? ['', 'draft'] : ['info', 'OPEN']);
  // Las de la tarjeta y, con «Solo para mí», las que se le enlazarían solas.
  const pullsOf = (/** @type {any} */ card, /** @type {any} */ ctx) => [...new Set([...(card.pulls ?? []), ...(ctx.view.links?.[card.id] ?? [])])];
  /** @param {import('../atalaya').PageContext} ctx @param {string[]} mark */
  const chip = (ctx, [tone, key]) => ctx.el('span', `chip${tone ? ` tone-${tone}` : ''}`, tx(ctx, key));

  function link(ctx, url, text = tx(ctx, 'open')) {
    // La dirección puede venir de otro miembro de un tablero compartido.
    if (!/^https:/.test(url)) return ctx.el('span', '', text);
    return Object.assign(ctx.el('a', '', text), { href: url, target: '_blank', rel: 'noopener noreferrer', title: tx(ctx, 'newTab') });
  }

  // own: la tarjeta en cuyo detalle se enseña, que no hace falta repetir.
  function prNode(ctx, pr, own = '') {
    const item = ctx.el('li');
    const marks = [chip(ctx, state(pr))];
    if (pr.state === 'OPEN') marks.push(chip(ctx, ci(pr)));
    if (pr.state === 'OPEN' && pr.conflicts) marks.push(chip(ctx, ['bad', 'conflicts']));
    if (pr.review === 'APPROVED' && pr.state === 'OPEN') marks.push(chip(ctx, ['ok', 'approved']));
    if (pr.review === 'CHANGES_REQUESTED' && pr.state === 'OPEN') marks.push(chip(ctx, ['warn', 'changes']));
    if (pr.fork) marks.push(chip(ctx, ['', 'fork']));
    const title = ctx.el('span', 'row');
    title.append(link(ctx, pr.url, pr.title), ...marks);
    const cards = ctx.el('span', 'row');
    cards.append(...ctx.board.cards.filter((c) => c.id !== own && pullsOf(c, ctx).includes(pr.key)).map((c) => ctx.button(c.id, () => ctx.openCard(c.id), 'chip')));
    const sub = ctx.el('span', 'sub', tx(ctx, 'branches', pr.branch, pr.base));
    item.append(ctx.el('b', '', pr.key), title, cards, sub);
    if (pr.state === 'OPEN' && pr.checks.failed.length) {
      const failed = ctx.el('span', 'sub');
      failed.append(tx(ctx, 'failed', ''), ...pr.checks.failed.flatMap((c, i) => [i ? ', ' : '', c.url ? link(ctx, c.url, c.name) : c.name]));
      item.append(failed);
    }
    return item;
  }

  // Con una pull request abierta ya se ve que no ha salido.
  function releaseBadge(card, ctx) {
    const tag = ctx.view.released?.[card.id];
    if (tag) return [{ text: tx(ctx, 'cameOut', tag), tone: 'ok' }];
    return tag === undefined || pullsOf(card, ctx).some((key) => ctx.view.prs?.find((p) => p.key === key)?.state === 'OPEN') ? [] : [{ text: tx(ctx, 'unreleased') }];
  }

  function repoForm(ctx) {
    const input = Object.assign(ctx.el('input'), { value: ctx.view.repo ?? '', spellcheck: false, autocapitalize: 'off' });
    const options = Object.assign(ctx.el('datalist'), { id: 'github-repos' });
    input.setAttribute('list', options.id);
    // La lista ayuda, pero sin ella también se puede escribir.
    ctx.api('GET', ctx.url('repos')).then(({ repos }) => options.append(...repos.map((r) => new Option(r, r))), () => {});
    const label = ctx.el('label', 'field');
    label.append(ctx.el('span', '', tx(ctx, 'repo')), input, options, ctx.el('small', 'muted', tx(ctx, 'repoHelp')));
    const form = ctx.el('form', 'stack');
    const row = ctx.el('div', 'row');
    row.append(Object.assign(ctx.el('button', 'primary', tx(ctx, 'choose')), { type: 'submit' }));
    form.append(label, row);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      ctx.run(ctx.api('PUT', ctx.url('repo'), { repo: input.value }).then(({ repo }) => { ctx.toast(tx(ctx, 'chosen', repo)); return ctx.refresh(); }));
    });
    return form;
  }

  // La vista abierta se repinta en cada refresco de la página.
  /** @type {any} */
  let open = null;

  // Las versiones se piden al abrirlas: con sus títulos son demasiado para ir en cada refresco de la página.
  function versionNodes(ctx, found) {
    const { titles } = found;
    const cardButton = (id) => ctx.button(id, () => ctx.openCard(id), 'chip');
    const pullList = (keys, showState = false) => {
      const ul = ctx.el('ul', 'list');
      ul.append(...keys.map((key) => {
        const item = ctx.el('li');
        item.append(ctx.el('b', '', key), link(ctx, titles[key].url, titles[key].title), ...(showState ? [chip(ctx, state(titles[key]))] : []));
        return item;
      }));
      return ul;
    };
    const cardList = (cards) => {
      const ul = ctx.el('ul', 'list');
      ul.append(...cards.map((c) => {
        const item = ctx.el('li');
        const marks = ctx.el('span', 'row');
        marks.append(ctx.el('span', 'chip', c.column), ...(c.blocked ? [chip(ctx, ['bad', 'blockedCard'])] : []), ...(c.paused ? [chip(ctx, ['warn', 'pausedCard'])] : []), ...(c.archived ? [chip(ctx, ['', 'archivedCard'])] : []));
        item.append(cardButton(c.id), ctx.el('span', '', c.title), marks);
        return item;
      }));
      return ul;
    };
    const cardRow = (ids) => { const row = ctx.el('div', 'row'); if (ids.length) row.append(ctx.el('small', 'muted', tx(ctx, 'cards')), ...ids.map(cardButton)); return row; };
    // Lo de dentro se pinta al abrirla: un repositorio grande tiene cientos en cada una.
    const fold = (id, marks, build) => {
      const box = ctx.el('details', 'box');
      const summary = ctx.el('summary');
      summary.append(...marks);
      box.append(summary);
      const paint = () => {
        if (!box.open || box.children.length > 1) return;
        const inside = ctx.el('div', 'stack');
        inside.append(...build());
        box.append(inside);
      };
      box.open = open.unfolded.has(id);
      paint();
      box.addEventListener('toggle', () => { open.unfolded[box.open ? 'add' : 'delete'](id); paint(); });
      return box;
    };
    const note = (text) => ctx.el('div', 'muted', text);
    const nodes = [];
    if (found.error) nodes.push(ctx.el('p', 'chip tone-bad', tx(ctx, 'versionsBad', ctx.errorText(found.error))));
    if (found.latest) {
      const now = ctx.el('div', 'row');
      now.append(ctx.el('b', '', tx(ctx, 'latest', found.latest)), ctx.el('span', 'muted', found.unreleased ? tx(ctx, 'ahead', ctx.view.base, found.unreleased) : tx(ctx, 'upToDate', ctx.view.base)));
      nodes.push(now);
    } else if (found.at && !found.error) nodes.push(note(tx(ctx, 'noVersions')));
    if (found.planned.length) {
      nodes.push(ctx.el('h3', '', tx(ctx, 'planned')), note(tx(ctx, 'plannedHint')), ...found.planned.map((p) => fold(`planned ${p.number}`, [tx(ctx, 'progress', p.number, p.done, p.total)], () => [p.missing.length ? cardList(p.missing) : note(tx(ctx, 'allDone'))])));
    }
    if (!found.latest) return nodes;
    const { next } = found;
    nodes.push(ctx.el('h3', '', tx(ctx, 'versions')), fold('next', [tx(ctx, 'next', next.pulls.length)], () => [cardRow(next.cards), ...(next.partial ? [note(tx(ctx, 'partial'))] : []), next.pulls.length ? pullList(next.pulls, true) : note(tx(ctx, 'nothingNext'))]));
    nodes.push(...found.versions.map((v) => fold(v.tag, [tx(ctx, 'version', v.tag, new Date(v.date).toLocaleDateString(ctx.lang), v.pulls.length), ...(v.missed.length ? [' ', ctx.el('span', 'chip tone-warn', tx(ctx, 'missed', v.missed.length))] : [])], () => {
      const links = ctx.el('div', 'row');
      if (v.url) links.append(link(ctx, v.url, tx(ctx, 'releasePage')));
      links.append(link(ctx, `${ctx.view.url}/commit/${v.commit}`, tx(ctx, 'commit', v.commit.slice(0, 7))));
      for (const x of links.children) x.className = 'docs';
      return [links, cardRow(v.cards), ...(v.missed.length ? [ctx.el('div', '', tx(ctx, 'missedHint')), cardList(v.missed)] : []), ...(v.partial ? [note(tx(ctx, 'partial'))] : []), v.pulls.length ? pullList(v.pulls) : note(tx(ctx, 'noPulls'))];
    })));
    if (found.unknown) nodes.push(note(tx(ctx, 'unknown', found.unknown)));
    return nodes;
  }

  function fillVersions(ctx) {
    const mine = open;
    if (!mine.painted) mine.body.replaceChildren(ctx.el('p', 'muted', tx(ctx, 'reading')));
    ctx.api('GET', ctx.url('versions?full=true')).then((found) => {
      const painted = JSON.stringify([ctx.lang, found]);
      // Igual que estaba: no se repinta, para no quitar el foco a quien lo recorre con el teclado.
      if (open !== mine || mine.tab !== 'versions' || mine.painted === painted) return;
      mine.painted = painted;
      mine.body.replaceChildren(...versionNodes(ctx, found));
    }, (e) => { if (open === mine && mine.tab === 'versions') mine.body.replaceChildren(ctx.el('p', 'chip tone-bad', ctx.errorText(e.message))); });
  }

  function fill(ctx) {
    const v = ctx.view;
    open.ctx = ctx;
    open.status.replaceChildren(...(v.syncing ? [ctx.el('span', 'spin', '↻'), ` ${tx(ctx, 'reading')}`] : v.at ? [tx(ctx, 'read', new Date(v.at).toLocaleTimeString(ctx.lang))] : []));
    open.sync.disabled = Boolean(v.syncing);
    for (const button of open.tabs.children) button.setAttribute('aria-pressed', String(button.dataset.tab === open.tab));
    if (open.tab === 'versions') return fillVersions(ctx);
    const nodes = [];
    if (v.error) nodes.push(ctx.el('p', 'chip tone-bad', ctx.errorText(v.error)));
    if (v.runs?.length) {
      const list = ctx.el('div', 'row');
      list.append(ctx.el('b', '', tx(ctx, 'main', v.base)), ...v.runs.map((r) => {
        const node = link(ctx, r.url, `${r.name}: ${tx(ctx, { ok: 'runOk', bad: 'runBad', pending: 'runPending' }[r.state])}`);
        node.className = `chip tone-${{ ok: 'ok', bad: 'bad', pending: 'warn' }[r.state]}`;
        return node;
      }));
      if (v.release) list.append(ctx.el('span', 'spacer'), link(ctx, v.release.url, tx(ctx, 'release', v.release.tagName)));
      nodes.push(list);
    }
    if (v.unlinked?.length) nodes.push(unlinkedBox(ctx, v));
    const list = (prs) => { const ul = ctx.el('ul', 'list'); ul.append(...prs.map((pr) => prNode(ctx, pr))); return ul; };
    const active = v.prs.filter((pr) => pr.state === 'OPEN');
    const rest = v.prs.filter((pr) => pr.state !== 'OPEN');
    nodes.push(ctx.el('h3', '', tx(ctx, 'prs')));
    if (active.length) nodes.push(list(active));
    if (rest.length) {
      const box = ctx.el('details', 'box');
      box.open = open.older ?? !active.length;
      box.addEventListener('toggle', () => { open.older = box.open; });
      box.append(ctx.el('summary', '', tx(ctx, 'older', rest.length)), list(rest));
      nodes.push(box);
    }
    if (!v.prs.length && v.at) nodes.push(ctx.el('p', 'muted', tx(ctx, 'noPrs')));
    open.body.replaceChildren(...nodes);
  }

  // Las que nombran una tarjeta y no se enlazan solas: sin decirlo parecería que ha dejado de funcionar.
  function unlinkedBox(ctx, v) {
    const box = ctx.el('details', 'box');
    box.open = open.unlinked ?? false;
    box.addEventListener('toggle', () => { open.unlinked = box.open; });
    const list = ctx.el('ul', 'list');
    list.append(...v.unlinked.map(([key, id]) => {
      const pr = v.prs.find((p) => p.key === key);
      const item = ctx.el('li');
      item.append(ctx.el('b', '', key), link(ctx, pr.url, pr.title), ctx.button(id, () => ctx.openCard(id), 'chip'));
      return item;
    }));
    const inside = ctx.el('div', 'stack');
    const row = ctx.el('div', 'row');
    row.append(ctx.button(tx(ctx, 'settings'), () => ctx.openGuide()));
    inside.append(ctx.el('div', '', v.twin ? tx(ctx, 'twin', v.twin) : tx(ctx, 'stranger')), list, ctx.el('div', 'muted', tx(ctx, 'linkThem', v.unlinked[0][0])), row);
    box.append(ctx.el('summary', '', tx(ctx, 'unlinked', v.unlinked.length)), inside);
    return box;
  }

  function openStatus(ctx) {
    const sync = ctx.button(tx(ctx, 'sync'), () => ctx.run(ctx.api('POST', ctx.url('sync')).then(({ changes }) => {
      ctx.toast(changes.length ? tx(ctx, 'done', changes.join(' · ')) : tx(ctx, 'nothing'));
      return ctx.refresh();
    })));
    const status = ctx.el('span', 'muted');
    const tabs = ctx.el('div', 'segmented');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', tx(ctx, 'see'));
    tabs.append(...['prs', 'versions'].map((tab) => {
      const button = ctx.button(tx(ctx, tab), () => { Object.assign(open, { tab, painted: '' }); fill(open.ctx); });
      button.dataset.tab = tab;
      return button;
    }));
    const tabRow = ctx.el('div', 'row');
    tabRow.append(tabs);
    const bar = ctx.el('div', 'row');
    bar.append(ctx.view.url ? link(ctx, ctx.view.url, ctx.view.repo) : ctx.el('b', '', ctx.view.repo), ctx.el('span', 'spacer'), status, sync);
    const change = ctx.el('details', 'box');
    change.append(ctx.el('summary', '', tx(ctx, 'change')), repoForm(ctx));
    open = { ctx, status, sync, tabs, tab: 'prs', painted: '', unfolded: new Set(), body: ctx.el('div', 'stack') };
    fill(ctx);
    ctx.openView(tx(ctx, 'title'), bar, tabRow, open.body, change);
  }

  function guide(ctx) {
    const list = (tag, className, items) => { const node = ctx.el(tag, className); node.append(...items.map((text) => ctx.el('li', '', text))); return node; };
    const section = (title, ...nodes) => { const node = ctx.el('section', 'panel'); node.append(ctx.el('h3', '', title), ...nodes); return node; };
    const texts = TEXTS[ctx.lang] ?? TEXTS.en;
    return { title: texts.title, nodes: [ctx.el('p', '', texts.guideLead), section(texts.first, list('ol', 'steps', texts.firstSteps), repoForm(ctx)), ctx.docsLink('extensions#github', texts.how)] };
  }

  Atalaya.register('github', {
    errors: ERRORS,
    guide,
    badges: (card, ctx) => [...pullsOf(card, ctx).map((key) => {
      const pr = ctx.view.prs?.find((p) => p.key === key);
      if (!pr) return { text: key };
      /** @type {any[]} */
      const [tone, word] = pr.state === 'OPEN' && !pr.draft ? ci(pr) : state(pr);
      return { text: `${key} ${tx(ctx, word)}`, title: pr.title, tone };
    }), ...releaseBadge(card, ctx)],
    filters(ctx) {
      const tags = [...new Set(Object.values(ctx.view.released ?? {}))].filter(Boolean).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
      if (!ctx.view.version) return [];
      return [{ id: 'version', label: tx(ctx, 'byVersion'), options: [['-', tx(ctx, 'unreleased')], ...tags.map((tag) => [tag, tag])], match: (card, value) => (ctx.view.released?.[card.id] ?? null) === (value === '-' ? '' : value) }];
    },
    blocked(text, ctx) {
      const [, key, code] = /^\[(#\d+)\] (.+)$/.exec(text) ?? [];
      if (!key || !Object.hasOwn(PROBLEMS, code)) return '';
      const pr = ctx.view.prs?.find((p) => p.key === key);
      const names = !pr ? [] : code === 'CI fails' ? pr.checks.failed.map((c) => c.name) : code === 'merge conflicts' ? [pr.base] : [];
      return `[${key}] ${tx(ctx, PROBLEMS[code])}${names.length ? `: ${names.join(', ')}` : ''}`;
    },
    detail(card, ctx) {
      const prs = pullsOf(card, ctx).map((key) => ctx.view.prs?.find((p) => p.key === key)).filter(Boolean);
      if (!prs.length) return null;
      const node = ctx.el('ul', 'list');
      node.append(...prs.map((pr) => prNode(ctx, pr, card.id)));
      return { node };
    },
    header(ctx) {
      if (open?.body.isConnected) fill(ctx);
      const v = ctx.view;
      const bad = Boolean(v.error) || v.runs?.some((r) => r.state === 'bad');
      const pending = v.runs?.some((r) => r.state === 'pending');
      const count = v.prs?.filter((pr) => pr.state === 'OPEN').length ?? 0;
      const word = !v.repo ? '' : bad ? ' ✗' : pending ? ' …' : v.runs?.length ? ' ✓' : '';
      const node = ctx.button(`${tx(ctx, 'title')}${word}${count ? ` · ${count}` : ''}`, () => (v.repo ? openStatus(ctx) : ctx.openGuide()));
      node.title = v.error ? ctx.errorText(v.error) : tx(ctx, 'hint');
      return [node];
    },
  });
})();
