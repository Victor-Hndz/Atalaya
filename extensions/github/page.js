'use strict';
// GitHub: insignia y detalle de las pull requests de cada tarjeta, estado de la CI en la cabecera y una vista con todo.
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
      failing: 'falla la CI', clash: 'tiene conflictos', shut: 'cerrada sin fusionar',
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
      failing: 'CI fails', clash: 'has conflicts', shut: 'closed without merging',
    },
  };
  const ERRORS = {
    es: [
      [/^gh is not installed$/, 'falta «gh», la herramienta de GitHub: se descarga de cli.github.com'], [/^gh has no session$/, '«gh» no tiene la sesión iniciada: usa «gh auth login»'],
      [/^gh did not return JSON$/, '«gh» ha contestado algo que no se entiende: prueba a actualizarlo'], [/^repo must be owner\/name$/, 'el repositorio se escribe como dueño/nombre'],
      [/^choose the repository first$/, 'elige antes el repositorio'], [/^not a pull request: (.+)$/, '«$1» no es una pull request: escribe #5'],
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

  function fill(ctx) {
    const v = ctx.view;
    open.status.replaceChildren(...(v.syncing ? [ctx.el('span', 'spin', '↻'), ` ${tx(ctx, 'reading')}`] : v.at ? [tx(ctx, 'read', new Date(v.at).toLocaleTimeString(ctx.lang))] : []));
    open.sync.disabled = Boolean(v.syncing);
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

  function openStatus(ctx) {
    const sync = ctx.button(tx(ctx, 'sync'), () => ctx.run(ctx.api('POST', ctx.url('sync')).then(({ changes }) => {
      ctx.toast(changes.length ? tx(ctx, 'done', changes.join(' · ')) : tx(ctx, 'nothing'));
      return ctx.refresh();
    })));
    const status = ctx.el('span', 'muted');
    const bar = ctx.el('div', 'row');
    bar.append(ctx.view.url ? link(ctx, ctx.view.url, ctx.view.repo) : ctx.el('b', '', ctx.view.repo), ctx.el('span', 'spacer'), status, sync);
    const change = ctx.el('details', 'box');
    change.append(ctx.el('summary', '', tx(ctx, 'change')), repoForm(ctx));
    open = { status, sync, body: ctx.el('div', 'stack') };
    fill(ctx);
    ctx.openView(tx(ctx, 'title'), bar, open.body, change);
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
    badges: (card, ctx) => pullsOf(card, ctx).map((key) => {
      const pr = ctx.view.prs?.find((p) => p.key === key);
      if (!pr) return { text: key };
      /** @type {any[]} */
      const [tone, word] = pr.state === 'OPEN' && !pr.draft ? ci(pr) : state(pr);
      return { text: `${key} ${tx(ctx, word)}`, title: pr.title, tone };
    }),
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
