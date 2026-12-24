'use strict';
// Entornos en Docker: el panel para verlos, crearlos, pararlos, vaciar el de pruebas y llevar tableros de uno a otro.
(() => {
  const TEXTS = {
    es: {
      title: 'Entornos en Docker', short: 'Entornos', lead: 'Cada entorno es otra Atalaya en este equipo, con sus propios datos. Nada de lo que hagas en uno cambia los demás ni este.',
      inside: 'Estás dentro de un entorno, y desde aquí no se llega a Docker. Manéjalos desde tu Atalaya de siempre.', none: 'Todavía no hay ninguno.', loading: 'Mirando qué hay en Docker…',
      test: 'De pruebas', own: 'Aparte', running: 'en marcha', stopped: 'parado', noAnswer: 'arrancando, o no contesta', open: 'Abrir', newTab: 'Se abre en otra pestaña', start: 'Arrancar', stop: 'Parar', update: 'Pasar a la versión {0}',
      more: 'Tableros, copia y quitar', copyTo: 'Copiar allí este tablero', fetch: 'Tablero de ese entorno', bring: 'Traer aquí una copia', backup: 'Hacer copia de seguridad', empty: 'Vaciar', remove: 'Quitar',
      emptyText: 'Se borran para siempre todos los tableros de «{0}» y se queda como recién creado. Los de aquí no se tocan.', removeTest: 'Se borran para siempre «{0}» y todos sus tableros. Los de aquí no se tocan.', removeOwn: 'Se quita «{0}», pero sus tableros se quedan guardados en Docker: si creas otro con el mismo nombre, vuelven.',
      create: 'Crear un entorno', name: 'Nombre', nameHelp: 'Con minúsculas, números y guiones: por ejemplo, pruebas.', kind: 'Para qué es', kindTest: 'Para probar: se puede vaciar', kindOwn: 'Para trabajar aparte: no se puede vaciar', createHelp: 'La primera vez Docker descarga lo que necesita y puede tardar unos minutos.',
      limits: 'Qué cambia dentro de Docker', limitsList: ['No están «gh» ni «az», así que las extensiones de GitHub y de Azure DevOps no leen nada.', 'Tu IA no se conecta con un botón: se copia un texto en su configuración.', 'No hay acceso directo. Arranca con Docker, y se abre desde aquí o con su dirección.', 'Las extensiones que hayas instalado tú no están: hay que instalarlas también allí.'],
      working: 'Trabajando en ello…', created: 'Entorno «{0}» creado', started: '«{0}» en marcha', stoppedDone: '«{0}» parado', updated: '«{0}» ya tiene la versión nueva', emptied: '«{0}» está vacío', removed: '«{0}» quitado', backedUp: 'Copia guardada en {0}', sent: '«{0}» copiado en ese entorno', brought: '«{0}» copiado aquí', left: 'Allí no hay estas extensiones: {0}',
    },
    en: {
      title: 'Docker environments', short: 'Environments', lead: 'Each environment is another Atalaya on this computer, with its own data. Nothing you do in one changes the others or this one.',
      inside: 'You are inside an environment, and Docker cannot be reached from here. Manage them from your usual Atalaya.', none: 'There is none yet.', loading: 'Looking at what is in Docker…',
      test: 'For tests', own: 'Separate', running: 'running', stopped: 'stopped', noAnswer: 'starting, or not answering', open: 'Open', newTab: 'Opens in a new tab', start: 'Start', stop: 'Stop', update: 'Move to version {0}',
      more: 'Boards, backup and removal', copyTo: 'Copy this board there', fetch: 'Board of that environment', bring: 'Bring a copy here', backup: 'Make a backup', empty: 'Empty', remove: 'Remove',
      emptyText: 'All the boards of "{0}" are deleted for good and it is left as new. The ones here are not touched.', removeTest: '"{0}" and all its boards are deleted for good. The ones here are not touched.', removeOwn: '"{0}" is removed, but its boards stay saved in Docker: if you create another one with the same name, they come back.',
      create: 'Create an environment', name: 'Name', nameHelp: 'Lower case letters, numbers and hyphens: for example, tests.', kind: 'What it is for', kindTest: 'To try things: it can be emptied', kindOwn: 'To work apart: it cannot be emptied', createHelp: 'The first time, Docker downloads what it needs and it may take a few minutes.',
      limits: 'What is different inside Docker', limitsList: ['There is no "gh" or "az", so the GitHub and Azure DevOps extensions read nothing.', 'Your AI is not connected with a button: you copy a text into its settings.', 'There is no shortcut. It starts with Docker, and you open it from here or with its address.', 'The extensions you have installed are not there: install them there too.'],
      working: 'Working on it…', created: 'Environment "{0}" created', started: '"{0}" is running', stoppedDone: '"{0}" stopped', updated: '"{0}" now has the new version', emptied: '"{0}" is empty', removed: '"{0}" removed', backedUp: 'Backup saved in {0}', sent: '"{0}" copied to that environment', brought: '"{0}" copied here', left: 'These extensions are not there: {0}',
    },
  };
  const ERRORS = {
    es: [
      [/^docker is not installed$/, 'no está instalado Docker, o Atalaya no lo encuentra: se descarga de docker.com'], [/^docker is not running$/, 'Docker no está en marcha: ábrelo y vuelve a probar'],
      [/^the name is written with .+$/, 'el nombre se escribe con minúsculas, números y guiones, hasta 20'], [/^name is required$/, 'falta el nombre'],
      [/^there is already an environment called (.+)$/, 'ya hay un entorno que se llama «$1»'], [/^there is no free port$/, 'no queda ningún puerto libre'],
      [/^environment not found: (.+)$/, 'ya no existe el entorno $1'], [/^only a test environment can be emptied$/, 'solo se puede vaciar un entorno de pruebas'], [/^(\S+) does not answer$/, '$1 no contesta: espera un momento y vuelve a probar'],
    ],
  };
  const tx = (ctx, key, ...args) => (TEXTS[ctx.lang] ?? TEXTS.en)[key].replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
  const labelOf = (env) => env.name || env.id;

  function field(ctx, label, input, help) {
    const node = ctx.el('label', 'field');
    node.append(ctx.el('span', '', label), input, ...(help ? [ctx.el('small', 'muted', help)] : []));
    return node;
  }
  // Un botón se llama igual en cada entorno: para quien no ve la pantalla, con el nombre detrás.
  function action(ctx, env, key, onClick, className) {
    const node = ctx.button(tx(ctx, key), onClick, className);
    node.setAttribute('aria-label', `${node.textContent}: ${labelOf(env)}`);
    return node;
  }

  // ui: el cuerpo de la vista y la línea que cuenta lo que pasa (aria-live). Mientras se trabaja no se puede pulsar nada más.
  async function work(ctx, ui, promise, done) {
    ui.body.inert = true;
    ui.status.textContent = tx(ctx, 'working');
    let text = '';
    await ctx.run(promise.then((result) => { text = done(result); }));
    ui.body.inert = false;
    await fill(ctx, ui);
    ui.status.textContent = text;
    ui.status.focus();
  }

  function environmentNode(ctx, ui, env, version) {
    const route = (what = '') => ctx.url(`environments/${env.id}${what}`);
    const post = (what, done) => work(ctx, ui, ctx.api('POST', route(`/${what}`), {}), done);
    const sure = async (key, text, promise, done) => { if (await ctx.ask({ title: `${tx(ctx, key)}: ${labelOf(env)}`, text: tx(ctx, text, labelOf(env)), ok: tx(ctx, key), danger: true })) await work(ctx, ui, promise(), done); };
    const ready = env.running && env.version;
    const item = ctx.el('section', 'panel');
    const head = ctx.el('div', 'row');
    head.append(ctx.el('h3', '', labelOf(env)), ctx.el('span', `chip tone-${env.test ? 'warn' : 'info'}`, tx(ctx, env.test ? 'test' : 'own')),
      ctx.el('span', `chip${ready ? ' tone-ok' : ''}`, tx(ctx, ready ? 'running' : env.running ? 'noAnswer' : 'stopped')), ctx.el('span', 'spacer'));
    if (ready) {
      const open = Object.assign(ctx.el('a', 'button', tx(ctx, 'open')), { href: env.url, target: '_blank', rel: 'noopener', title: tx(ctx, 'newTab'), ariaLabel: `${tx(ctx, 'open')}: ${labelOf(env)}` });
      // Con el pase que da la clave de ese entorno a su página: vale una vez, así que se pide al pulsar.
      open.addEventListener('click', (e) => {
        e.preventDefault();
        ctx.run(ctx.api('POST', route('/link'), {}).then(({ url }) => { window.open(url, '_blank', 'noopener'); }));
      });
      head.append(open);
    }
    head.append(env.running ? action(ctx, env, 'stop', () => post('stop', () => tx(ctx, 'stoppedDone', labelOf(env)))) : action(ctx, env, 'start', () => post('start', () => tx(ctx, 'started', labelOf(env))), 'primary'));
    item.append(head, ctx.el('div', 'subline', [env.url, env.version && `Atalaya ${env.version}`].filter(Boolean).join(' · ')));
    if (ready && env.version !== version) item.append(ctx.button(tx(ctx, 'update', version), () => post('update', () => tx(ctx, 'updated', labelOf(env)))));

    const more = ctx.el('details', 'box');
    const title = ctx.el('summary', '', tx(ctx, 'more'));
    title.setAttribute('aria-label', `${title.textContent}: ${labelOf(env)}`);
    more.append(title);
    const row = ctx.el('div', 'row');
    if (ready) {
      row.append(action(ctx, env, 'copyTo', () => work(ctx, ui,
        ctx.api('GET', `/api/boards/${ctx.board.id}/export?format=json`).then(({ content }) => ctx.api('POST', route('/board'), { content })),
        (sent) => [tx(ctx, 'sent', sent.title), sent.left.length ? `${tx(ctx, 'left', sent.left.join(', '))}` : ''].filter(Boolean).join('. '))));
    }
    row.append(action(ctx, env, 'backup', () => post('backup', ({ path }) => tx(ctx, 'backedUp', path))));
    more.append(row);
    if (env.boards.length) {
      const choose = ctx.el('select');
      choose.append(...env.boards.map((b) => Object.assign(ctx.el('option', '', b.title), { value: b.id })));
      const bring = ctx.el('div', 'row');
      bring.append(field(ctx, tx(ctx, 'fetch'), choose), action(ctx, env, 'bring', () => work(ctx, ui,
        ctx.api('GET', route(`/board?board=${encodeURIComponent(choose.value)}`)).then(({ content }) => ctx.api('POST', '/api/boards', { content, lang: ctx.lang, apply: true })),
        ({ board }) => tx(ctx, 'brought', board.title))));
      more.append(bring);
    }
    const foot = ctx.el('div', 'row');
    foot.append(ctx.el('span', 'spacer'));
    if (env.test) foot.append(action(ctx, env, 'empty', () => sure('empty', 'emptyText', () => ctx.api('POST', route('/empty'), {}), () => tx(ctx, 'emptied', labelOf(env))), 'danger'));
    foot.append(action(ctx, env, 'remove', () => sure('remove', env.test ? 'removeTest' : 'removeOwn', () => ctx.api('DELETE', route(), {}), () => tx(ctx, 'removed', labelOf(env))), 'danger'));
    more.append(foot);
    item.append(more);
    return item;
  }

  function createForm(ctx, ui, open) {
    const box = ctx.el('details', 'box');
    box.open = open;
    const name = Object.assign(ctx.el('input'), { maxLength: 20, spellcheck: false, autocapitalize: 'none' });
    const kind = ctx.el('select');
    kind.append(...[['test', 'kindTest'], ['own', 'kindOwn']].map(([value, key]) => Object.assign(ctx.el('option', '', tx(ctx, key)), { value })));
    const row = ctx.el('div', 'row');
    row.append(ctx.el('span', 'spacer'), ctx.button(tx(ctx, 'create'), () => work(ctx, ui, ctx.api('POST', ctx.url('environments'), { name: name.value.trim(), test: kind.value === 'test' }), (env) => tx(ctx, 'created', labelOf(env))), 'primary'));
    box.append(ctx.el('summary', '', tx(ctx, 'create')), field(ctx, tx(ctx, 'name'), name, tx(ctx, 'nameHelp')), field(ctx, tx(ctx, 'kind'), kind), ctx.el('p', 'muted', tx(ctx, 'createHelp')), row);
    return box;
  }

  async function fill(ctx, ui) {
    const found = await ctx.api('GET', ctx.url('environments')).catch((e) => ({ problem: e.message, environments: [] }));
    ui.status.textContent = '';
    if (found.inside) return ui.body.replaceChildren(ctx.el('p', 'note', tx(ctx, 'inside')));
    if (found.problem) return ui.body.replaceChildren(ctx.el('p', 'note tone-warn', ctx.errorText(found.problem)));
    const limits = ctx.el('details', 'box');
    const texts = ctx.el('ul');
    texts.append(...(TEXTS[ctx.lang] ?? TEXTS.en).limitsList.map((text) => ctx.el('li', '', text)));
    limits.append(ctx.el('summary', '', tx(ctx, 'limits')), texts);
    const list = found.environments.map((env) => environmentNode(ctx, ui, env, found.version));
    ui.body.replaceChildren(...(list.length ? list : [ctx.el('p', 'muted', tx(ctx, 'none'))]), createForm(ctx, ui, !list.length), limits);
  }

  function show(ctx) {
    const ui = { body: ctx.el('div', 'stack'), status: ctx.el('p', 'note') };
    ui.status.setAttribute('role', 'status');
    ui.status.tabIndex = -1;
    ui.status.textContent = tx(ctx, 'loading');
    ctx.openView(tx(ctx, 'title'), ctx.el('p', '', tx(ctx, 'lead')), ui.status, ui.body);
    fill(ctx, ui);
  }

  Atalaya.register('docker', {
    header: (ctx) => [Object.assign(ctx.button(tx(ctx, 'short'), () => show(ctx)), { title: tx(ctx, 'title') })],
    errors: ERRORS,
  });
})();
