'use strict';
// Pull requests y CI de un repositorio de GitHub, con la sesión de gh del usuario y solo lectura: `gh pr list`, `gh run list`,
// `gh repo view`, `gh repo list` y, para las versiones (versions.js) y las pull requests antiguas, consultas de `gh api graphql`. Lo leído vive en memoria: en el tablero solo se escribe lo que cambia en las tarjetas.
//
// Una tarjeta se enlaza con una PR por su campo pulls (#5), o sola si la PR se creó después que la tarjeta y su rama es la de la
// tarjeta (campo branch de git) o la nombra en la rama o en el título (T-12; con el prefijo ATA en los ajustes, ATA-12). Las PRs de un
// fork no se enlazan solas: en un repositorio público cualquiera podría mover tarjetas con el título.
//
// Los números se repiten de un tablero a otro. Sin prefijo, T-12 no basta si otro tablero de este equipo lee el mismo repositorio, ni en un
// tablero privado si la PR es de otra persona, que puede tener el suyo: no se enlaza, y la vista lo dice.
//
// Mueve por rol, solo hacia delante y una vez por cada cambio de estado, para no pelearse con quien la mueva después a mano:
// borrador → doing; abierta → in-review; todas fusionadas → merged, o done si no hay esa columna.
// Bloquea con la marca [#5] si falla la CI, hay conflictos o se cierra sin fusionar; un bloqueo puesto a mano nunca se toca. El motivo va
// al tablero sin nombres ni idioma, porque en uno compartido lo leen todos: page.js lo traduce y le añade qué falla.

const { execFile } = require('node:child_process');
const { NEXT, ask, readVersions, releasedIn, plannedIn } = require('./versions.js');

const EVERY_MINUTES = 2;
const PRS = 50;
// Las antiguas que se leen de una vez: lo que cabe en una consulta y en una orden de Windows.
const OLDER = 100;
const PR_FIELDS = 'number,title,state,isDraft,isCrossRepository,url,headRefName,baseRefName,mergeable,reviewDecision,statusCheckRollup,createdAt,mergedAt,updatedAt,author';
// Lo mismo, con los nombres de la API: gh pr list no sabe leer unas pull requests por su número.
const PR_QUERY = `fragment P on PullRequest{number title state isDraft isCrossRepository url headRefName baseRefName mergeable reviewDecision createdAt mergedAt updatedAt author{__typename login}
commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{__typename ...on CheckRun{name status conclusion detailsUrl} ...on StatusContext{context state targetUrl}}}}}}}}`;
const RUN_FIELDS = 'databaseId,workflowName,displayTitle,status,conclusion,url,createdAt';
const BAD = ['FAILURE', 'TIMED_OUT', 'STARTUP_FAILURE', 'ACTION_REQUIRED', 'ERROR'];
const REPO = /^(?:https?:\/\/github\.com\/|git@github\.com:)?(\w[\w.-]*\/[\w.-]+?)(?:\.git)?\/?$/;
const PROBLEMS = ['CI fails', 'merge conflicts', 'closed without merging'];
const MARK = /^\[#\d+\] /;

// Lo que contesta gh. Una consulta por algo que no existe la da por fallida, pero escribe lo demás, que vale.
function answerOf(e, out, err) {
  if (e?.code === 'ENOENT') throw new Error('gh is not installed');
  let answer;
  try {
    answer = JSON.parse(out);
  } catch {
    if (!e) throw new Error('gh did not return JSON');
  }
  if (e && !(answer?.data?.repository && answer.errors?.every((x) => x.type === 'NOT_FOUND'))) {
    throw new Error(/gh auth login|not logged/i.test(err) ? 'gh has no session' : String(err || e.message).trim().split('\n')[0]);
  }
  return answer;
}

function runGh(args) {
  return new Promise((ok, ko) => {
    execFile('gh', args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 60000, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }, (e, out, err) => {
      try { ok(answerOf(e, out, err)); } catch (failure) { ko(failure); }
    });
  });
}

// Comprobaciones de una PR: las de Actions (CheckRun) y las de otros servicios (StatusContext).
function checksOf(rollup) {
  /** @type {{ ok: number, pending: number, failed: { name: string, url: string }[] }} */
  const checks = { ok: 0, pending: 0, failed: [] };
  for (const c of rollup ?? []) {
    const result = c.conclusion || c.state || '';
    if (BAD.includes(result)) checks.failed.push({ name: c.name ?? c.context ?? '', url: c.detailsUrl ?? c.targetUrl ?? '' });
    else if ((c.status && c.status !== 'COMPLETED') || ['PENDING', 'EXPECTED'].includes(result)) checks.pending++;
    else checks.ok++;
  }
  return checks;
}

const summary = (pr) => ({
  key: `#${pr.number}`, number: pr.number, title: pr.title ?? '', state: pr.state, draft: pr.isDraft === true, fork: pr.isCrossRepository === true,
  url: pr.url, branch: pr.headRefName ?? '', base: pr.baseRefName ?? '', conflicts: pr.mergeable === 'CONFLICTING', review: pr.reviewDecision ?? '',
  checks: checksOf(pr.statusCheckRollup), author: pr.author?.login ?? '', bot: pr.author?.is_bot === true, created: pr.createdAt ?? '', merged: pr.mergedAt ?? '', updated: pr.updatedAt ?? '',
});

// Las enlazadas que ya no salen entre las últimas (recent). Una fusionada no cambia más: vale lo leído. Las demás se leen aparte, si su tarjeta
// no ha terminado o sigue bloqueada por una. waiting son las que no han cabido: las siguientes, cuando las de ahora estén fusionadas.
async function readOlder(gh, ctx, repo, recent, known) {
  const done = ctx.column('done')?.id;
  const seen = new Set(recent.map((pr) => pr.key));
  const keysOf = (cards) => new Set(cards.flatMap((c) => c.pulls).filter((key) => !seen.has(key) && /^#\d{1,9}$/.test(key)));
  const linked = keysOf(ctx.board.cards);
  const merged = known.filter((pr) => pr.state === 'MERGED' && linked.has(pr.key));
  for (const pr of merged) seen.add(pr.key);
  const numbers = [...keysOf(ctx.board.cards.filter((c) => c.column !== done || MARK.test(c.blocked)))].map((key) => Number(key.slice(1))).sort((a, b) => b - a);
  const now = numbers.slice(0, OLDER);
  const found = now.length ? await ask(gh, repo, `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${now.map((n) => `p${n}:pullRequest(number:${n}){...P}`).join(' ')}}} ${PR_QUERY}`) : {};
  const read = Object.values(found).filter(Boolean).map((pr) => summary({ ...pr, author: { login: pr.author?.login, is_bot: pr.author?.__typename === 'Bot' }, statusCheckRollup: pr.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes }));
  return { prs: [...read, ...merged].sort((a, b) => b.number - a.number), waiting: new Set(numbers.slice(OLDER).map((n) => `#${n}`)) };
}

// Los ajustes pueden venir de un tablero importado o compartido: solo un repositorio, nunca una opción de gh, y un prefijo de letras y cifras.
const repoOf = (config) => REPO.exec(String(config?.repo ?? ''))?.[1] ?? '';
const prefixOf = (config) => String(config?.prefix ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase();
const configured = (ctx) => repoOf(ctx.board.extensions.github);

// Las tarjetas que nombra una pull request en su título o en su rama.
const named = (pr, prefix) => [...`${pr.title} ${pr.branch}`.matchAll(new RegExp(`(?<![a-z0-9])${prefix}-(\\d+)(?!\\d)`, 'gi'))].map((found) => `T-${found[1]}`);

// links: las que se enlazan solas con cada tarjeta. unlinked: las que nombran una y no se enlazan, porque el número puede ser de otro tablero:
// de twin, que lee el mismo repositorio, o del de quien la ha creado. me: quién es esta persona en GitHub.
function linksOf(ctx, { prs, me }) {
  const prefix = prefixOf(ctx.board.extensions.github);
  const twin = prefix ? undefined : ctx.others().find(({ config }) => repoOf(config).toLowerCase() === configured(ctx).toLowerCase() && ['', 'T'].includes(prefixOf(config)));
  /** @type {Record<string, string[]>} */
  const links = {};
  const unlinked = [];
  for (const pr of prs.filter((p) => !p.fork)) {
    const sure = prefix || (!twin && (ctx.board.mode === 'shared' || pr.bot || (me && pr.author === me)));
    const names = new Set(named(pr, prefix || 'T'));
    for (const card of ctx.board.cards) {
      if (card.pulls.includes(pr.key) || !(pr.created > card.createdAt)) continue;
      if ((card.branch && card.branch === pr.branch && pr.branch !== pr.base) || (sure && names.has(card.id))) (links[card.id] ??= []).push(pr.key);
      else if (names.has(card.id)) unlinked.push([pr.key, card.id]);
    }
  }
  return { links, unlinked, twin: (unlinked.length && twin?.title) || '' };
}

function problemOf(prs) {
  for (const pr of prs.filter((p) => p.state === 'OPEN')) {
    if (pr.checks.failed.length) return `[${pr.key}] ${PROBLEMS[0]}`;
    if (pr.conflicts) return `[${pr.key}] ${PROBLEMS[1]}`;
  }
  return prs.length && prs.every((p) => p.state === 'CLOSED') ? `[${prs[0].key}] ${PROBLEMS[2]}` : '';
}

// En un tablero compartido, quien ha elegido «Solo para mí» ve lo que lee, pero su equipo no escribe nada por su cuenta.
const onlyMe = (ctx) => ctx.board.mode === 'shared' && ctx.board.extensions.github?.onlyMe === true;

// Lo que ha hecho en el tablero, o null si aquí no escribe: porque la persona lo ha elegido, o porque en este tablero solo puede leer.
function write(ctx, prs, links, waiting) {
  if (onlyMe(ctx)) return null;
  try {
    return apply(ctx, prs, links, waiting);
  } catch (e) {
    if (e.status === 403) return null;
    throw e;
  }
}

// Enlaza, mueve y bloquea las tarjetas según sus PRs; la que tiene alguna sin leer (waiting) espera. Devuelve lo que ha hecho.
function apply(ctx, prs, links, waiting) {
  const done = [];
  const applied = { ...ctx.data().applied };
  for (const card of ctx.board.cards) {
    const found = links[card.id] ?? [];
    if (found.length) {
      ctx.touch('card', card.id);
      card.pulls = [...card.pulls, ...found];
      done.push(`${card.id} · ${found.join(', ')}`);
    }
    const own = prs.filter((pr) => card.pulls.includes(pr.key));
    if (!own.length || card.pulls.some((key) => waiting.has(key))) continue;
    const open = own.filter((pr) => pr.state === 'OPEN');
    const merged = own.some((pr) => pr.state === 'MERGED');
    const role = open.length ? (open.every((pr) => pr.draft) ? 'doing' : 'in-review') : merged ? (ctx.column('merged') ? 'merged' : 'done') : '';
    const target = role && applied[card.id] !== role ? ctx.column(role) : null;
    if (target) {
      applied[card.id] = role;
      if (ctx.rank(target.id) > ctx.rank(card.column)) {
        ctx.move(card, target.id);
        done.push(`${card.id} → ${target.name}`);
      }
    }
    const problem = problemOf(own);
    const mine = MARK.test(card.blocked);
    // En un tablero compartido, el texto de una versión anterior se deja: cambiarlo sería pelearse con el equipo que la tiene.
    const older = mine && problem && ctx.board.mode === 'shared' && !PROBLEMS.includes(card.blocked.replace(MARK, ''));
    if (card.blocked !== problem && !older && (mine || (problem && !card.blocked))) {
      ctx.touch('card', card.id);
      card.blocked = problem;
      done.push(problem ? `${card.id} ${problem}` : `${card.id} ✓`);
    }
  }
  if (JSON.stringify(applied) !== JSON.stringify(ctx.data().applied ?? {})) {
    ctx.touch('ext:github');
    ctx.data().applied = applied;
  }
  ctx.commit({ via: 'github' });
  return done;
}

// Lo último leído de cada tablero, y la lectura en curso: dos a la vez son la misma.
const memory = new Map();
const running = new Map();

function sync(ctx) {
  const id = ctx.board.id;
  const repo = configured(ctx);
  if (!repo) return Promise.resolve([]);
  if (running.has(id)) return running.get(id);
  const gh = ctx.services.gh ?? runGh;
  const job = (async () => {
    const old = memory.get(id)?.repo === repo ? memory.get(id) : { repo, me: '', base: '', url: '', release: null, prs: [], runs: [], versions: null };
    try {
      const [list, info, me] = await Promise.all([
        gh(['pr', 'list', '--repo', repo, '--state', 'all', '--limit', String(PRS), '--json', PR_FIELDS]),
        gh(['repo', 'view', repo, '--json', 'defaultBranchRef,latestRelease,url']),
        // Se pregunta una vez, y solo si hace falta: en un tablero privado, el número no basta en las de otra persona.
        old.me || ctx.board.mode === 'shared' || prefixOf(ctx.config) ? old.me : gh(['api', 'graphql', '-f', 'query={viewer{login}}']).then((r) => r.data.viewer.login).catch(() => ''),
      ]);
      const base = info.defaultBranchRef?.name ?? '';
      const recent = list.map(summary);
      const [runs, older] = await Promise.all([
        base ? gh(['run', 'list', '--repo', repo, '--branch', base, '--limit', '20', '--json', RUN_FIELDS]) : [],
        readOlder(gh, ctx, repo, recent, old.prs),
      ]);
      // Mientras se leía, el tablero ha podido cambiar de repositorio.
      if (configured(ctx) !== repo) return [];
      const next = { repo, me, base, url: info.url ?? '', release: info.latestRelease ?? null, prs: [...recent, ...older.prs], runs: lastRuns(runs), links: {}, versions: old.versions, at: ctx.now().toISOString(), error: '' };
      memory.set(id, next);
      const { links } = linksOf(ctx, next);
      const done = write(ctx, next.prs, links, older.waiting);
      // Lo que se enlazaría solo se le enseña a quien no lo escribe en el tablero.
      if (!done) next.links = links;
      // Si fallan, lo demás sigue valiendo.
      const versions = await readVersions(gh, repo, old.versions, next.prs).then((v) => ({ ...v, error: '' }), (e) => ({ ...old.versions, error: e.message }));
      if (configured(ctx) === repo) next.versions = versions;
      return done ?? [];
    } catch (e) {
      memory.set(id, { ...old, error: e.message });
      throw e;
    } finally {
      running.delete(id);
      // Las páginas abiertas solo se enteran si hay algo nuevo.
      const seen = ({ at, ...rest } = /** @type {Record<string, any>} */ ({})) => JSON.stringify(rest);
      if (seen(memory.get(id)) !== seen(old)) ctx.notify();
    }
  })();
  running.set(id, job);
  return job;
}

// La última ejecución de cada flujo de la rama principal: es la que dice si está bien.
function lastRuns(runs) {
  const last = new Map();
  for (const r of runs) if (!last.has(r.workflowName)) last.set(r.workflowName, { name: r.workflowName, title: r.displayTitle, state: r.status === 'completed' ? (BAD.includes(String(r.conclusion).toUpperCase()) ? 'bad' : 'ok') : 'pending', url: r.url, at: r.createdAt });
  return [...last.values()];
}

const read = (ctx) => (memory.get(ctx.board.id)?.repo === configured(ctx) ? memory.get(ctx.board.id) : null);
const status = (ctx) => {
  const { versions = null, me = '', ...rest } = read(ctx) ?? { prs: [], runs: [], error: '' };
  const { unlinked, twin } = linksOf(ctx, { prs: rest.prs, me });
  return { repo: configured(ctx), prefix: prefixOf(ctx.config), syncing: running.has(ctx.board.id), ...rest, unlinked, twin, version: versions?.latest ?? '', unreleased: versions?.ahead ?? 0 };
};

// La etiqueta de la versión en que salió cada tarjeta, o '' si tiene algo sin publicar. Sin ninguna versión, nada.
function releasedOf(ctx) {
  const { versions, links } = read(ctx) ?? {};
  if (!versions?.latest) return {};
  const tags = new Map(versions.versions.map((v) => [v.number, v.tag]));
  return Object.fromEntries(Object.entries(releasedIn(ctx.board.cards, versions.of, links)).map(([id, number]) => [id, tags.get(number) ?? '']));
}

// Las versiones con sus pull requests y sus tarjetas. Los títulos solo con full: para la IA son mucho texto.
function versionsView(ctx) {
  const { versions: found, links, at = '', error = '' } = read(ctx) ?? {};
  const known = found?.all ? found : { all: [], more: false, versions: [], latest: '', ahead: 0, partial: false, unknown: 0, pulls: {}, of: {} };
  const released = releasedIn(ctx.board.cards, known.of, links);
  const pullsIn = (where) => Object.keys(known.of).filter((key) => known.of[key] === where).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)));
  const cardsIn = (where) => Object.keys(released).filter((id) => released[id] === where);
  const { planned, missed } = plannedIn(ctx.board, known, released);
  return {
    repo: configured(ctx), at, error: error || (found?.error ?? ''), latest: known.latest, unreleased: known.ahead, unknown: known.unknown,
    next: { pulls: pullsIn(NEXT), cards: cardsIn(''), partial: known.partial },
    planned,
    versions: known.versions.map(({ tag, number, commit, date, url, partial }) => ({ tag, date, commit, url, partial, pulls: pullsIn(number), cards: cardsIn(number), missed: missed[number] ?? [] })),
    ...(ctx.query.full === 'true' && { titles: known.pulls }),
  };
}

/** @type {import('../atalaya').ExtensionServer} */
module.exports = {
  // Un número, #5 o la dirección de la PR: se guarda siempre #5. De otro repositorio no vale: sería la del mismo número de este.
  validateCard(card, input, ctx) {
    card.pulls = [...new Set(card.pulls.map((value) => {
      const [, repo, number] = /^(?:#?|https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/)(\d+)(?:[/?#].*)?$/.exec(String(value).trim()) ?? [];
      if (!number) throw ctx.error(`not a pull request: ${value}`);
      const own = configured(ctx);
      if (repo && !own) throw ctx.error('to link an address, first choose the repository of this board');
      // Si le han cambiado el nombre, la dirección lleva el de ahora.
      if (repo && ![own, read(ctx)?.url.slice('https://github.com/'.length)].some((x) => x?.toLowerCase() === repo.toLowerCase())) throw ctx.error(`that pull request is from another repository (${repo}): this board reads ${own}`);
      return `#${Number(number)}`;
    }))];
  },
  view: (ctx) => ({ ...status(ctx), released: releasedOf(ctx) }),
  routes: {
    'GET status': async (ctx) => {
      if (configured(ctx) && !memory.has(ctx.board.id)) await sync(ctx).catch(() => {});
      return status(ctx);
    },
    'GET versions': async (ctx) => {
      if (configured(ctx) && !memory.has(ctx.board.id)) await sync(ctx).catch(() => {});
      return versionsView(ctx);
    },
    'POST sync': async (ctx) => {
      if (!configured(ctx)) throw ctx.error('choose the repository first');
      return { changes: await sync(ctx).catch((e) => { throw ctx.error(e.message, 502); }) };
    },
    'GET repos': async (ctx) => {
      const list = await (ctx.services.gh ?? runGh)(['repo', 'list', '--limit', '200', '--json', 'nameWithOwner']).catch((e) => { throw ctx.error(e.message, 502); });
      return { repos: list.map((r) => r.nameWithOwner) };
    },
    'PUT repo': async (ctx) => {
      const name = REPO.exec(String(ctx.body.repo ?? '').trim())?.[1];
      if (!name) throw ctx.error('repo must be owner/name');
      const info = await (ctx.services.gh ?? runGh)(['repo', 'view', name, '--json', 'nameWithOwner']).catch((e) => { throw ctx.error(e.message, 502); });
      ctx.touch('extensions');
      ctx.board.extensions.github = { ...ctx.board.extensions.github, repo: info.nameWithOwner };
      ctx.commit();
      await sync(ctx).catch(() => {});
      return status(ctx);
    },
  },
  tools: [
    { name: 'github_status', description: 'Pull requests of the GitHub repository of the board (state, checks, failed ones, conflicts) and the last CI run of each workflow on its main branch, as last read (every 2 minutes). With a prefix (ATA), name the card T-12 as ATA-12 in branches and titles. unlinked: [pull request, card] pairs that name a card whose number may be of another board. Read only.', route: 'GET status', inputSchema: { type: 'object', properties: {} } },
    { name: 'github_sync', description: 'Read GitHub now and update the linked cards: they move when their pull request opens or is merged, and are blocked while its CI fails (on a shared board, not if this person chose "Only for me"). Nothing is written to GitHub.', route: 'POST sync', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'github_versions',
      description: 'Versions of the GitHub repository of the board (git tags such as v2.2.1), newest first: the pull requests and cards that came out in each one (missed: cards tagged for it that did not), the unreleased ones (next) and the planned versions (card tags with a number not released yet) with the cards they still need. Read only.',
      route: 'GET versions',
      inputSchema: { type: 'object', properties: { full: { type: 'boolean', description: 'Also the titles and addresses of the pull requests.' } } },
    },
  ],
  tasks: [{ minutes: EVERY_MINUTES, atStart: true, run: (ctx) => sync(ctx) }],
  api: { answerOf, checksOf, summary, named, lastRuns },
};
