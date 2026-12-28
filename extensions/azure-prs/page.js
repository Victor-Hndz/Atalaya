'use strict';
// PRs de Azure DevOps: insignias y filtro en la tarjeta y una vista para enlazar, quitar y leer las PRs del tablero.
(() => {
  const TEXTS = {
    es: {
      prs: 'PRs', prsHint: 'Pull requests enlazadas, leídas de Azure DevOps en solo lectura', link: 'Enlazar', unlink: 'Quitar', sync: '↻ Leer ahora', number: 'Nº de PR', project: 'Proyecto (opcional)', repo: 'Repositorio (opcional)',
      lead: 'Se leen de Azure DevOps en solo lectura cada 10 minutos; las tarjetas enlazadas solo avanzan.', pushed: 'commit subido', notPushed: 'commit sin subir', syncing: 'leyendo…', confirm: '¿Quitar la PR {0}? Sale de sus tarjetas y de la épica.',
      changes: 'PRs leídas: {0}', noChanges: 'PRs leídas: sin cambios en las tarjetas', active: 'Activa', completed: 'Completada', abandoned: 'Abandonada', unread: 'Sin leer', conflicts: 'Conflictos', draft: 'Borrador',
      votes: 'Votos: {0}/{1} aprobados', rejected: '{0} rechazos', cards: 'Tarjetas ({0})', error: 'Error al leer de Azure: {0}', read: 'Leída {0}', none: 'Sin PRs enlazadas. Escribe el número de una PR de Azure y pulsa «Enlazar».', filter: 'PR: todas', open: 'Abrir en Azure ↗',
      search: 'Buscar en Azure', searchHint: 'Mis PRs activas y mis work items abiertos, en solo lectura', searchLead: 'Mis PRs activas (creador o revisor) y mis work items abiertos en {0}, leídos de Azure DevOps en solo lectura. Nada se escribe en Azure.',
      searchAgain: '↻ Buscar de nuevo', target: 'Enlazar a', pickCard: 'Elige una tarjeta…', linkTo: 'Enlazar', createCard: 'Crear tarjeta', creator: 'creador', reviewer: 'revisor',
      inCards: 'Ya en {0}', noPrs: 'Sin PRs activas.', noItems: 'Sin work items abiertos.', workItems: 'Work items', user: 'Como {0}', linkedTo: '{0} enlazado a {1}', created: 'Tarjeta {0} creada', pickFirst: 'Elige antes la tarjeta en «Enlazar a».',
      needsProjects: 'Como este tablero se comparte, no se lee nada de Azure hasta que elijas los proyectos en los ajustes de Azure DevOps, en «Extensiones»: se lee con tu sesión lo que enlace cualquiera del tablero.', waiting: 'faltan los proyectos',
      sharing: 'Azure DevOps no tiene proyectos en sus ajustes: mientras compartas el tablero no leerá nada, hasta que los elijas.',
      noAccess: 'No se ha podido leer con tu sesión de Azure: puede que no tengas acceso o que no la hayas iniciado.',
      gone: 'PR abandonada', clash: 'tiene conflictos', policy: 'falla una política', deploy: 'falló un despliegue',
      linkedPr: 'enlazada', draftPr: 'borrador',
    },
    en: {
      prs: 'PRs', prsHint: 'Linked pull requests, read from Azure DevOps read only', link: 'Link', unlink: 'Unlink', sync: '↻ Read now', number: 'PR number', project: 'Project (optional)', repo: 'Repository (optional)',
      lead: 'Read from Azure DevOps read only every 10 minutes; linked cards only move forward.', pushed: 'commit pushed', notPushed: 'commit not pushed', syncing: 'reading…', confirm: 'Unlink {0}? It leaves its cards and the epic.',
      changes: 'PRs read: {0}', noChanges: 'PRs read: no card changed', active: 'Active', completed: 'Completed', abandoned: 'Abandoned', unread: 'Not read', conflicts: 'Conflicts', draft: 'Draft',
      votes: 'Votes: {0}/{1} approved', rejected: '{0} rejected', cards: 'Cards ({0})', error: 'Error reading Azure: {0}', read: 'Read {0}', none: 'No linked PRs. Type the number of an Azure PR and press "Link".', filter: 'PR: all', open: 'Open in Azure ↗',
      search: 'Search Azure', searchHint: 'My active PRs and my open work items, read only', searchLead: 'My active PRs (creator or reviewer) and my open work items in {0}, read from Azure DevOps read only. Nothing is written to Azure.',
      searchAgain: '↻ Search again', target: 'Link to', pickCard: 'Pick a card…', linkTo: 'Link', createCard: 'Create card', creator: 'creator', reviewer: 'reviewer',
      inCards: 'Already in {0}', noPrs: 'No active PRs.', noItems: 'No open work items.', workItems: 'Work items', user: 'As {0}', linkedTo: '{0} linked to {1}', created: 'Card {0} created', pickFirst: 'Pick the card in "Link to" first.',
      needsProjects: 'As this board is shared, nothing is read from Azure until you choose the projects in the settings of Azure DevOps, in "Extensions": whatever anyone on the board links is read with your session.', waiting: 'projects missing',
      sharing: 'Azure DevOps has no projects in its settings: while you share the board it will read nothing until you choose them.',
      noAccess: 'It could not be read with your Azure session: you may have no access, or may not have signed in.',
      gone: 'PR abandoned', clash: 'has conflicts', policy: 'a policy fails', deploy: 'a deployment failed',
      linkedPr: 'linked', draftPr: 'draft',
    },
  };
  const tx = (ctx, key, ...args) => (TEXTS[ctx.lang]?.[key] ?? TEXTS.en[key]).replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
  const STATUS = { active: 'info', completed: 'ok', abandoned: 'bad' };
  // Los motivos de bloqueo que escribe server.js.
  const PROBLEMS = { 'PR abandoned': 'gone', 'merge conflicts': 'clash', 'a policy fails': 'policy', 'a deployment failed': 'deploy' };
  const POLICY = { approved: 'ok', rejected: 'bad', running: 'info', queued: 'warn' };

  function prPanel(ctx, pr) {
    const node = ctx.el('article', 'panel');
    const head = ctx.el('div', 'row');
    head.append(ctx.el('b', '', pr.key), ctx.el('span', `chip tone-${STATUS[pr.status] ?? ''}`, tx(ctx, pr.status || 'unread')));
    if (pr.merge === 'conflicts') head.append(ctx.el('span', 'chip tone-bad', tx(ctx, 'conflicts')));
    if (pr.draft) head.append(ctx.el('span', 'chip', tx(ctx, 'draft')));
    head.append(ctx.el('span', 'spacer'));
    if (/^https:/.test(pr.url)) head.append(Object.assign(ctx.el('a', '', tx(ctx, 'open')), { href: pr.url, target: '_blank', rel: 'noopener noreferrer' }));
    node.append(head, ctx.el('h3', '', pr.title || '—'));
    if (pr.repo || pr.source) node.append(ctx.el('div', 'subline', [pr.project, pr.repo].filter(Boolean).join(' / ') + (pr.source ? ` · ${pr.source} → ${pr.target}` : '')));
    if (pr.policies?.length || pr.votes?.total) {
      const line = ctx.el('div', 'subline');
      for (const p of pr.policies ?? []) line.append(ctx.el('span', `chip tone-${POLICY[p.status] ?? ''}`, `${p.name}: ${p.status}`));
      if (pr.votes?.total) line.append(`${tx(ctx, 'votes', pr.votes.approved, pr.votes.total)}${pr.votes.rejected ? ` · ${tx(ctx, 'rejected', pr.votes.rejected)}` : ''}`);
      node.append(line);
    }
    const envs = [...new Set((pr.deployments ?? []).map((d) => d.env))];
    for (const piece of pr.pieces ?? []) {
      const row = ctx.el('div', 'row');
      row.append(ctx.el('b', '', piece));
      for (const env of envs) {
        const d = pr.deployments.filter((x) => x.piece === piece && x.env === env).at(-1);
        row.append(ctx.el('span', `chip ${d ? (d.result === 'succeeded' ? 'tone-ok' : 'tone-bad') : ''}`, d ? `${d.tag} ${d.result === 'succeeded' ? '✓' : '✗'}` : `${env}: —`));
      }
      node.append(row);
    }
    const own = ctx.board.cards.filter((c) => c.prs?.includes(pr.key));
    const cards = ctx.el('div', 'row');
    cards.append(ctx.el('small', 'muted', tx(ctx, 'cards', own.length)), ...own.map((c) => ctx.button(`${c.id} · ${ctx.board.columns.find((x) => x.id === c.column)?.name ?? c.column}`, () => ctx.openCard(c.id), 'chip')));
    node.append(cards);
    if (pr.error && !pr.title) node.append(ctx.el('p', 'note tone-warn', tx(ctx, 'noAccess')));
    if (pr.error) node.append(ctx.el('div', 'subline', tx(ctx, 'error', ctx.errorText(pr.error))));
    const foot = ctx.el('div', 'subline');
    const read = pr.syncedAt;
    foot.append(ctx.el('span', '', read ? tx(ctx, 'read', new Date(read).toLocaleString(ctx.lang)) : tx(ctx, 'unread')), ctx.el('span', 'spacer'), ctx.button(tx(ctx, 'unlink'), async () => {
      if (await ctx.ask({ title: tx(ctx, 'unlink'), text: tx(ctx, 'confirm', pr.key), ok: tx(ctx, 'unlink'), danger: true })) ctx.run(ctx.api('DELETE', ctx.url(`prs/${encodeURIComponent(pr.key)}`)));
    }, 'ghost danger'));
    node.append(foot);
    return node;
  }

  // La vista abierta (sus nodos) se repinta en cada refresco de la página con el contexto nuevo, sin tocar el formulario.
  // Mientras el servidor lee de Azure, la página se refresca cada 3 s para enterarse de cuándo termina.
  /** @type {any} */
  let open = null;
  /** @type {any} */
  let poll = null;

  function fill(ctx) {
    const syncing = Boolean(ctx.view.syncing);
    const prs = ctx.view.prs ?? [];
    open.status.replaceChildren(...(syncing ? [ctx.el('span', 'spin', '↻'), ` ${tx(ctx, 'syncing')}`] : []));
    open.sync.disabled = open.link.disabled = syncing || Boolean(ctx.view.needsProjects);
    open.note.hidden = !ctx.view.needsProjects;
    open.list.replaceChildren(...(prs.length ? prs.map((pr) => prPanel(ctx, pr)) : [ctx.el('p', 'muted', tx(ctx, 'none'))]));
  }

  function openPrs(ctx) {
    const inputs = ['number', 'project', 'repo'].map((name) => {
      const input = Object.assign(ctx.el('input'), { placeholder: tx(ctx, name), name });
      input.setAttribute('aria-label', tx(ctx, name));
      return input;
    });
    Object.assign(inputs[0], { inputMode: 'numeric', size: 10 });
    const form = ctx.el('form', 'row');
    const sync = ctx.button(tx(ctx, 'sync'), () => {
      sync.disabled = true;
      ctx.run(ctx.api('POST', ctx.url('sync')).then(({ changes }) => {
        ctx.toast(changes?.length ? tx(ctx, 'changes', changes.join(' · ')) : tx(ctx, 'noChanges'));
        ctx.refresh();
      }));
      setTimeout(ctx.refresh, 300);
    });
    const status = ctx.el('span', 'muted');
    const link = Object.assign(ctx.el('button', 'primary', tx(ctx, 'link')), { type: 'submit' });
    form.append(...inputs, link, sync, status);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const [number, project, repo] = inputs.map((i) => i.value.trim());
      if (!number) return;
      ctx.run(ctx.api('POST', ctx.url('prs'), { number: Number(number), project, repo }).then(() => {
        for (const input of inputs) input.value = '';
      }));
    });
    open = { list: ctx.el('div', 'panels'), note: ctx.el('p', 'note tone-warn', tx(ctx, 'needsProjects')), status, sync, link };
    fill(ctx);
    ctx.openView(tx(ctx, 'prs'), ctx.el('p', 'muted', tx(ctx, 'lead')), open.note, form, open.list);
  }

  // Buscar en Azure: el resultado se guarda aquí y se repinta tras enlazar o crear, sin volver a leer de Azure; ctx se
  // renueva en cada refresco de la página.
  /** @type {any} */
  let found = null;

  function itemCards(ctx, item) {
    return item.cards.length ? [ctx.el('span', 'chip tone-ok', tx(ctx, 'inCards', item.cards.join(', ')))] : [];
  }

  function linkItem(body, item, label) {
    const { ctx, target } = found;
    if (!target.value) return ctx.toast(tx(ctx, 'pickFirst'));
    ctx.run(ctx.api('POST', ctx.url('link'), { card: target.value, ...body }).then(({ card }) => {
      item.cards = [...new Set([...item.cards, card.id])];
      if (body.pr) item.linked = true;
      ctx.toast(tx(ctx, 'linkedTo', label, card.id));
      paintSearch();
    }));
  }

  function createFrom(item) {
    const { ctx } = found;
    const workItem = { id: item.id, project: item.project, title: item.title, type: item.type, state: item.state };
    ctx.run(ctx.api('POST', ctx.url('work-items/card'), { workItem }).then(({ card }) => {
      item.cards = [...item.cards, card.id];
      ctx.toast(tx(ctx, 'created', card.id));
      paintSearch();
    }));
  }

  // Fila de la lista: clave, título con sus marcas, acciones y una segunda línea.
  function resultRow(ctx, item, marks, actions, sub) {
    const row = ctx.el('li');
    const title = ctx.el('span', 'row');
    title.append(ctx.el('span', '', item.title || '—'), ...marks, ...itemCards(ctx, item));
    const buttons = ctx.el('span', 'row');
    buttons.append(...actions);
    if (/^https:/.test(item.url)) buttons.append(Object.assign(ctx.el('a', '', tx(ctx, 'open')), { href: item.url, target: '_blank', rel: 'noopener noreferrer' }));
    row.append(ctx.el('b', '', item.key), title, buttons, ctx.el('span', 'sub', sub));
    return row;
  }

  function prRow(ctx, pr) {
    const marks = [];
    if (pr.draft) marks.push(ctx.el('span', 'chip', tx(ctx, 'draftPr')));
    if (pr.linked && !pr.cards.length) marks.push(ctx.el('span', 'chip tone-info', tx(ctx, 'linkedPr')));
    const link = ctx.button(tx(ctx, 'linkTo'), () => linkItem({ pr: { number: pr.number, project: pr.project, repo: pr.repo } }, pr, pr.key), 'ghost');
    return resultRow(ctx, pr, marks, [link], [pr.repo, ...pr.roles.map((r) => tx(ctx, r))].filter(Boolean).join(' · '));
  }

  function workItemRow(ctx, item) {
    const workItem = { id: item.id, project: item.project, title: item.title, type: item.type, state: item.state };
    const create = ctx.button(tx(ctx, 'createCard'), () => createFrom(item), 'ghost');
    create.disabled = item.cards.length > 0;
    const link = ctx.button(tx(ctx, 'linkTo'), () => linkItem({ workItem }, item, item.key), 'ghost');
    return resultRow(ctx, item, [], [link, create], [item.type, item.state].filter(Boolean).join(' · '));
  }

  function projectPanel(ctx, result) {
    const node = ctx.el('article', 'panel');
    node.append(ctx.el('h3', '', result.project));
    if (result.error) node.append(ctx.el('div', 'subline', tx(ctx, 'error', result.error)));
    const prs = ctx.el('ul', 'list');
    prs.append(...(result.prs.length ? result.prs.map((pr) => prRow(ctx, pr)) : [ctx.el('li', 'muted', tx(ctx, 'noPrs'))]));
    const items = ctx.el('ul', 'list');
    items.append(...(result.workItems.length ? result.workItems.map((item) => workItemRow(ctx, item)) : [ctx.el('li', 'muted', tx(ctx, 'noItems'))]));
    node.append(ctx.el('small', 'muted', tx(ctx, 'prs')), prs, ctx.el('small', 'muted', tx(ctx, 'workItems')), items);
    return node;
  }

  function paintSearch() {
    const { ctx, target, list, status, again, result, reading } = found;
    const chosen = target.value;
    target.replaceChildren(new Option(tx(ctx, 'pickCard'), ''), ...ctx.board.cards.filter((c) => !c.archived).map((c) => new Option(`${c.id} · ${c.title}`, c.id)));
    target.value = ctx.board.cards.some((c) => c.id === chosen) ? chosen : '';
    status.replaceChildren(...(reading ? [ctx.el('span', 'spin', '↻'), ` ${tx(ctx, 'syncing')}`] : result ? [tx(ctx, 'user', result.user)] : []));
    again.disabled = reading;
    list.replaceChildren(...(result?.projects ?? []).map((r) => projectPanel(ctx, r)));
  }

  function runSearch() {
    found.reading = true;
    paintSearch();
    found.ctx.run(found.ctx.api('GET', found.ctx.url('search'))
      .then((result) => { found.result = result; })
      .finally(() => { found.reading = false; paintSearch(); }));
  }

  function openSearch(ctx) {
    const target = ctx.el('select');
    target.setAttribute('aria-label', tx(ctx, 'target'));
    const label = ctx.el('label', 'row');
    label.append(ctx.el('span', '', tx(ctx, 'target')), target);
    // Las tarjetas de nombre largo no ensanchan la vista en una pantalla estrecha.
    label.style.minWidth = '0';
    const again = ctx.button(tx(ctx, 'searchAgain'), runSearch);
    const status = ctx.el('span', 'muted');
    const bar = ctx.el('div', 'row');
    bar.append(label, ctx.el('span', 'spacer'), status, again);
    found = { ctx, target, list: ctx.el('div', 'stack'), status, again, result: null, reading: false };
    ctx.openView(tx(ctx, 'search'), ctx.el('p', 'muted', tx(ctx, 'searchLead', ctx.config.projects.join(', '))), bar, found.list);
    runSearch();
  }

  Atalaya.register('azure-prs', {
    errors: { es: [
      [/^give pr or workItem$/, 'elige una pull request o un work item'], [/^set the organization and the projects of azure-prs .+$/, 'faltan la organización y los proyectos en los ajustes de la extensión Azure DevOps'],
      [/^az has no session: (.+)$/, '«az» no tiene la sesión iniciada: usa «az login» ($1)'], [/^az did not return JSON$/, '«az» ha contestado algo que no se entiende: prueba a actualizarlo'],
      [/^az did not answer in (.+) seconds$/, '«az» no ha contestado en $1 segundos'],
      [/^the pattern takes too long: (.+)$/, 'un patrón de los ajustes de Azure DevOps tarda demasiado y se ha parado: cámbialo ($1)'],
      [/^az dropped characters while writing: .+$/, '«az» ha perdido caracteres al escribir: la respuesta tiene letras que su consola no admite'],
      [/^(\S+) is already linked from (.+)$/, '$1 ya está enlazada desde $2'], [/^(\S+) is already linked to (.+)$/, '$1 ya está enlazado con $2'], [/^(\S+) is not linked: link it first$/, '$1 no está enlazada: enlázala antes'],
      [/^this board is shared: choose the projects of azure-prs .+$/, 'este tablero se comparte: elige antes los proyectos en los ajustes de la extensión Azure DevOps'],
      [/^its project is not one of those in the settings of the board$/, 'su proyecto no está entre los de los ajustes de la extensión en este tablero compartido: añádelo ahí si quieres que se lea'],
      [/^PR not linked: (.+)$/, 'la pull request $1 no está enlazada'], [/^work item not linked: (.+)$/, 'el work item $1 no está enlazado'], [/^not allowed in the user, projects or doneStates: (.+)$/, 'hay caracteres que no se admiten en la configuración: $1'],
    ] },
    detail(card, ctx) {
      const items = (card.workItems ?? []).map((key) => ctx.view.workItems?.find((w) => w.key === key) ?? { key });
      if (!items.length) return null;
      const node = ctx.el('div', 'stack');
      const list = ctx.el('ul', 'list');
      for (const item of items) {
        const row = ctx.el('li', 'row');
        row.append(ctx.el('b', '', item.key), ctx.el('span', '', [item.type, item.title, item.state].filter(Boolean).join(' · ') || (item.error ? tx(ctx, 'noAccess') : '')), ctx.el('span', 'spacer'));
        if (/^https:/.test(item.url)) row.append(Object.assign(ctx.el('a', '', tx(ctx, 'open')), { href: item.url, target: '_blank', rel: 'noopener noreferrer' }));
        list.append(row);
      }
      node.append(ctx.el('small', 'muted', tx(ctx, 'workItems')), list);
      return { node };
    },
    badges(card, ctx) {
      const items = (card.prs ?? []).map((key) => {
        const pr = ctx.view.prs?.find((p) => p.key === key);
        return { text: key, title: pr ? `${pr.title || key} · ${tx(ctx, pr.status || 'unread')}${pr.error ? ` · ${ctx.errorText(pr.error)}` : ''}` : key, tone: pr?.error ? 'bad' : STATUS[pr?.status] ?? '' };
      });
      for (const key of card.workItems ?? []) {
        const item = ctx.view.workItems?.find((w) => w.key === key);
        items.push({ text: key, title: [item?.type, item?.title, item?.state].filter(Boolean).join(' · ') || key, tone: 'accent' });
      }
      const pushed = ctx.view.pushed?.[card.id];
      if (pushed) items.push({ text: pushed === 'yes' ? '⇡' : '●', title: tx(ctx, pushed === 'yes' ? 'pushed' : 'notPushed'), tone: pushed === 'yes' ? 'ok' : 'accent' });
      return items;
    },
    blocked(text, ctx) {
      const [, key, code] = /^\[(PR-\d+)\] (.+)$/.exec(text) ?? [];
      if (!key || !Object.hasOwn(PROBLEMS, code)) return '';
      const pr = ctx.view.prs?.find((p) => p.key === key);
      const names = !pr ? [] : code === 'a policy fails' ? pr.policies.filter((p) => p.blocking && p.status === 'rejected').map((p) => p.name) : code === 'a deployment failed' ? pr.failed : [];
      return `[${key}] ${tx(ctx, PROBLEMS[code])}${names.length ? `: ${names.join(', ')}` : ''}`;
    },
    sharing: (ctx) => (ctx.config.projects?.length ? '' : tx(ctx, 'sharing')),
    filters: (ctx) => [{ id: 'pr', label: tx(ctx, 'filter'), options: (ctx.view.prs ?? []).map((p) => [p.key, `${p.key} ${p.title ?? ''}`.trim()]), match: (card, value) => (card.prs ?? []).includes(value) }],
    header(ctx) {
      if (open?.list.isConnected) fill(ctx);
      if (ctx.view.syncing && !poll) poll = setTimeout(() => { poll = null; ctx.refresh(); }, 3000);
      const count = ctx.view.prs?.length ?? 0;
      const node = ctx.button('', () => openPrs(ctx));
      node.title = tx(ctx, 'prsHint');
      node.append(ctx.el('span', ctx.view.syncing ? 'spin' : '', '↻'), ` ${tx(ctx, 'prs')}${count ? ` · ${count}` : ''}${ctx.view.needsProjects ? ` · ${tx(ctx, 'waiting')}` : ''}`);
      if (found?.list.isConnected) {
        found.ctx = ctx;
        paintSearch();
      }
      if (!ctx.config.projects?.length) return [node];
      const searchButton = ctx.button(`⌕ ${tx(ctx, 'search')}`, () => openSearch(ctx));
      searchButton.title = tx(ctx, 'searchHint');
      return [node, searchButton];
    },
  });
})();
