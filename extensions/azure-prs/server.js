'use strict';
// PRs de Azure DevOps con la sesión de az del usuario y solo lectura: `az repos pr show`, `az repos pr policy list` y `az rest`
// con GET. Una PR se identifica por proyecto, repo y número: la clave es PR-<número>, porque Azure numera las PRs por
// organización, y el mismo número desde otro proyecto o repo se rechaza. Los work items, igual: WI-<id>.
//
// Buscar: mis PRs activas (creador o revisor) y mis work items abiertos en los proyectos configurados, con `az repos pr
// list` y `az boards query`; el usuario es el de la configuración o el de la sesión de az.
//
// Pieza: carpeta <repo>.<Pieza> cambiada en la PR, sin tests (pieceExclude), con tags de despliegue propios en el repo.
// Desplegada en un entorno: build terminado de un tag que encaja con tagPattern (grupos env, piece, version), posterior al
// cierre de la PR y cuyo commit contiene el de merge.
//
// Las tarjetas enlazadas solo avanzan, por rol: PR activa → in-review; completada → merged; todas sus piezas en producción → done. Una vez
// por cada cambio de estado, para no pelearse con quien las mueva después a mano.
// Bloqueo automático con la marca [PR-n] (abandonada, conflictos, política bloqueante rechazada o despliegue fallido sin otro
// correcto después); un bloqueo puesto a mano nunca se toca.
//
// En el tablero (board.ext['azure-prs']) solo va qué hay enlazado (número, proyecto y repo) y el último paso que se aplicó a cada tarjeta.
// Lo que se lee (títulos, estados, ramas, commits, despliegues) se queda en este equipo, en <datos>/ext/azure-prs/<tablero>.json: en un
// tablero compartido, cada uno ve lo que su propia sesión puede leer. El motivo de un bloqueo va al tablero sin nombres; la página pone el
// detalle a quien lo tenga.

const { exec, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { matchAll } = require('../../app/patterns.js');

const ADO = '499b84ac-1321-427f-aa17-267ca6975798';
const DEFAULT_TAG = '^refs/tags/(?<env>[a-z]+)-(?<piece>.+)-(?<version>[^-]+)$';
const EVERY_MINUTES = 10;
// Cada llamada pide solo los campos que usa: con la salida entera, az en Windows no puede escribir en cp1252 y descarta
// todo lo que no es ASCII, tildes incluidas.
const PR_FIELDS = '{pullRequestId:pullRequestId,title:title,status:status,mergeStatus:mergeStatus,isDraft:isDraft,'
  + 'sourceRefName:sourceRefName,targetRefName:targetRefName,creationDate:creationDate,closedDate:closedDate,'
  + 'lastMergeCommit:{commitId:lastMergeCommit.commitId},reviewers:reviewers[].{vote:vote},'
  + 'repository:{id:repository.id,name:repository.name,url:repository.url,webUrl:repository.webUrl,project:{name:repository.project.name}}}';
const POLICY_FIELDS = '[].{status:status,configuration:{isBlocking:configuration.isBlocking,type:{displayName:configuration.type.displayName}}}';
const BUILD_FIELDS = '{value:value[].{id:id,sourceBranch:sourceBranch,status:status,result:result,sourceVersion:sourceVersion,finishTime:finishTime}}';
const PR_LIST_FIELDS = '[].{number:pullRequestId,title:title,draft:isDraft,repo:repository.name,project:repository.project.name}';
// La consulta WIQL elige los campos, así que la salida solo trae esos y no hace falta nombrarlos en --query.
const WI_FIELDS = '[].{id:id,fields:fields}';
const DONE_STATES = ['Closed', 'Done', 'Removed'];

// az en Windows escribe en Windows-1252 aunque se le pida UTF-8.
function decode(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// Sin resultados, algunas órdenes (az boards query) no escriben nada: es null, no un error.
function parseAzOutput(bytes) {
  const text = decode(bytes).trim();
  return text ? JSON.parse(text) : null;
}

// La organización, los proyectos y las direcciones pueden venir de un tablero importado o compartido, y az manda la credencial del
// usuario a la dirección que se le dé: solo a Azure DevOps. No vale lo que se saldría de sus comillas en Windows, ni lo que az leería de
// un fichero (@ruta) o como otra opción (--organization=…). De «%» solo vale el de una dirección (%2F).
const AZURE = /^https:\/\/(dev\.azure\.com|[a-z0-9][a-z0-9-]*\.visualstudio\.com)(\/|$)/i;
function checkArgs(args) {
  const bad = args.find((a, i) => /["\r\n\0]|^@|^-[^ ]*=|%(?![0-9a-f]{2})/i.test(a) || (['--url', '--organization'].includes(args[i - 1]) && !AZURE.test(a)));
  if (bad !== undefined) throw new Error(`not allowed in an az command: ${bad}`);
  return args.map(String);
}

// En Windows az es un .cmd y solo arranca con shell: cada argumento va entre comillas. Una barra al final se dobla: si no, se come la comilla y
// lo siguiente se lee como otras opciones, por ejemplo otra --organization a la que mandar la sesión. Y un «%» va por su variable: escrito tal
// cual, entre dos cabe el nombre de una de este equipo, y az recibiría lo que guarda.
const PERCENT = { ATALAYA_PERCENT: '%' };
const lineOf = (args) => `az ${args.map((a) => `"${a.replace(/\\+$/, '$&$&').replaceAll('%', '%ATALAYA_PERCENT%')}"`).join(' ')}`;

// Dentro del guion de az corre otro programa, que seguiría esperando si solo se cierra el guion.
function stop(child) {
  if (process.platform === 'win32') execFile(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
  else execFile('pkill', ['-P', String(child.pid)], () => child.kill());
}

// Si no contesta en ese tiempo (la red, una sesión que se queda esperando), se deja: la lectura siguiente no puede empezar hasta que acabe esta.
function runAz(input, limit = 60000) {
  const args = checkArgs(input);
  const options = { maxBuffer: 64 * 1024 * 1024, windowsHide: true, encoding: 'buffer' };
  return new Promise((ok, ko) => {
    const done = (e, out, err) => {
      clearTimeout(timer);
      if (e) return ko(new Error(decode(err ?? Buffer.from(e.message)).trim().split('\n').pop()));
      if (decode(err).includes('Unable to encode')) return ko(new Error('az dropped characters while writing: the query returns something that does not fit in cp1252'));
      try { ok(parseAzOutput(out)); } catch { ko(new Error('az did not return JSON')); }
    };
    const child = process.platform === 'win32' ? exec(lineOf(args), { ...options, env: { ...process.env, ...PERCENT } }, done) : execFile('az', args, options, done);
    const timer = setTimeout(() => {
      ko(new Error(`az did not answer in ${limit / 1000} seconds`));
      stop(child);
    }, limit);
  });
}

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x) => (typeof x === 'string' ? x : '');

// Lo que puede haber en el tablero de lo enlazado, venga de donde venga: de otro equipo, de una copia o de una versión anterior, que lo
// guardaba todo. Es una lista de lo que sí, no de lo que no.
/** @param {any} data @returns {{ prs?: { key: string, number: number, project: string, repo: string }[], workItems?: { key: string, id: number, project: string }[], applied?: string[] }} */
function keep(data) {
  const valid = (list, id) => list.filter((x) => isObject(x) && Number.isInteger(x[id]) && x[id] > 0);
  return {
    ...(Array.isArray(data?.prs) && { prs: valid(data.prs, 'number').map(({ number, project, repo }) => ({ key: `PR-${number}`, number, project: text(project), repo: text(repo) })) }),
    ...(Array.isArray(data?.workItems) && { workItems: valid(data.workItems, 'id').map(({ id, project }) => ({ key: `WI-${id}`, id, project: text(project) })) }),
    ...(Array.isArray(data?.applied) && { applied: data.applied.filter((x) => /^PR-\d+ T-\d+ (in-review|merged|done)$/.test(text(x))) }),
  };
}

// Lo leído con la sesión de esta persona: { prs: {PR-n: …}, workItems: {WI-n: …}, commits: {hash: subido} }.
const reads = new WeakMap();
const readsFile = (ctx) => path.join(ctx.dir, `${ctx.board.id}.json`);
function readsOf(ctx) {
  if (!reads.has(ctx.board)) {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(readsFile(ctx), 'utf8')); } catch { /* aún no hay, o está roto: se vuelve a leer de Azure */ }
    reads.set(ctx.board, Object.fromEntries(['prs', 'workItems', 'commits'].map((part) => [part, isObject(saved?.[part]) ? saved[part] : {}])));
  }
  return reads.get(ctx.board);
}
const saveReads = (ctx) => ctx.writeJson(readsFile(ctx), readsOf(ctx));

const EMPTY_PR = { title: '', status: '', pieces: [], deployments: [], checkedBuilds: [], policies: [], commits: [], error: '' };
// Lo enlazado en el tablero con lo que se sabe de ello en este equipo.
const prOf = (ctx, pr) => ({ url: pr.project && pr.repo ? webUrl(ctx.config, pr.project, `_git/${encodeURIComponent(pr.repo)}/pullrequest/${pr.number}`) : '', ...EMPTY_PR, ...readsOf(ctx).prs[pr.key], ...pr });
const itemOf = (ctx, item) => ({ title: '', type: '', state: '', error: '', ...readsOf(ctx).workItems[item.key], ...item, url: webUrl(ctx.config, item.project, `_workitems/edit/${item.id}`) });
const prsOf = (ctx) => (ctx.data().prs ?? []).map((pr) => prOf(ctx, pr));

function piecesOf(paths, repo, exclude = '\\.Tests?$') {
  const folders = [...new Set(paths.map((p) => String(p).split('/').filter(Boolean)[0] ?? ''))].filter((folder) => folder.startsWith(`${repo}.`));
  const skip = matchAll(exclude, folders, 'i');
  return folders.filter((_, i) => !skip[i]).map((folder) => folder.slice(repo.length + 1)).sort();
}

function summarize(show, policies) {
  const votes = (show.reviewers ?? []).map((r) => r.vote);
  return {
    title: show.title ?? '',
    repo: show.repository?.name ?? '',
    project: show.repository?.project?.name ?? '',
    source: String(show.sourceRefName ?? '').replace('refs/heads/', ''),
    target: String(show.targetRefName ?? '').replace('refs/heads/', ''),
    status: show.status ?? '',
    merge: show.mergeStatus ?? '',
    draft: show.isDraft === true,
    created: show.creationDate ?? '',
    closed: show.closedDate ?? '',
    mergeCommit: show.lastMergeCommit?.commitId ?? '',
    url: show.repository?.webUrl ? `${show.repository.webUrl}/pullrequest/${show.pullRequestId}` : '',
    // Votos de Azure: 10 aprobado, 5 con sugerencias, 0 sin voto, -5 esperando al autor, -10 rechazado.
    votes: { approved: votes.filter((v) => v >= 5).length, rejected: votes.filter((v) => v <= -10).length, waiting: votes.filter((v) => v === -5).length, total: votes.length },
    policies: (policies ?? []).map((p) => ({ name: p.configuration?.type?.displayName ?? '', status: p.status ?? '', blocking: p.configuration?.isBlocking === true })),
  };
}

function deployedIn(pr, env) {
  return pr.pieces.length > 0 && pr.pieces.every((piece) => pr.deployments.some((d) => d.piece === piece && d.env === env && d.result === 'succeeded'));
}

// En un tablero compartido una pull request la ha podido enlazar otro, y se lee con la sesión de esta persona: solo se lee de los proyectos
// que ella ha aceptado en los ajustes, y sin ninguno no se lee nada. null: el tablero no se comparte y vale cualquiera.
const allowedIn = (ctx) => (ctx.board.mode === 'shared' ? (ctx.config.projects ?? []).map((p) => String(p).trim()).filter(Boolean) : null);
const NO_PROJECTS = 'this board is shared: choose the projects of azure-prs in its settings first';
const OTHER_PROJECT = 'its project is not one of those in the settings of the board';
/** @returns {string} por qué no se puede leer ese proyecto; '' si se puede */
function refused(only, project) {
  if (!only) return '';
  if (!only.length) return NO_PROJECTS;
  return only.some((p) => p.toLowerCase() === project.toLowerCase()) ? '' : OTHER_PROJECT;
}

async function syncPr(pr, az = runAz, config = {}) {
  const id = String(pr.number);
  const org = config.organization ? ['--organization', config.organization] : [];
  const show = await az(['repos', 'pr', 'show', '--id', id, '--detect', 'false', ...org, '--query', PR_FIELDS, '-o', 'json']);
  const problem = refused(config.only, String(show.repository.project?.name ?? ''));
  if (problem) throw new Error(problem);
  const policies = await az(['repos', 'pr', 'policy', 'list', '--id', id, '--detect', 'false', ...org, '--query', POLICY_FIELDS, '-o', 'json']);
  const info = summarize(show, policies);
  const api = `${String(show.repository.url).split('/_apis/')[0]}/_apis`;
  const repo = show.repository.id;
  const rest = (route, fields) => az(['rest', '--resource', ADO, '--url', `${api}/${route}${route.includes('?') ? '&' : '?'}api-version=7.1`, '--query', fields]);
  const contains = config.tagContains ?? '-{piece}-';

  // Solo cuenta para el despliegue una pieza con tags propios en el repo; una librería sale con la pieza que la usa y queda
  // en noDeploy.
  let pieces = pr.pieces ?? [];
  let noDeploy = pr.noDeploy;
  if (!pieces.length || !noDeploy || info.status === 'active') {
    const iterations = await rest(`git/repositories/${repo}/pullRequests/${id}/iterations`, '{value:value[].{id:id}}');
    const last = iterations.value.length;
    const changes = await rest(`git/repositories/${repo}/pullRequests/${id}/iterations/${last}/changes?$top=2000&$compareTo=0`, '{changeEntries:changeEntries[].{item:{path:item.path}}}');
    const all = piecesOf(changes.changeEntries.map((c) => c.item?.path), info.repo, config.pieceExclude);
    const tagged = [];
    for (const piece of all) {
      const { n } = await rest(`git/repositories/${repo}/refs?filter=tags/&filterContains=${encodeURIComponent(contains.replace('{piece}', piece))}&$top=1`, '{n:length(value)}');
      if (n) tagged.push(piece);
    }
    pieces = tagged;
    noDeploy = all.filter((p) => !tagged.includes(p));
  }

  // Commits de la PR, para meter en ella las tarjetas de su épica cuando se suben. Cerrada, ya no cambian.
  const commits = !pr.commits || info.status === 'active'
    ? (await rest(`git/repositories/${repo}/pullRequests/${id}/commits?$top=1000`, '{c:value[].commitId}')).c ?? []
    : pr.commits;

  const deployments = [...(pr.deployments ?? [])];
  const checked = new Set(pr.checkedBuilds ?? []);
  if (info.status === 'completed' && info.mergeCommit && pieces.length) {
    const builds = await rest(`build/builds?repositoryId=${repo}&repositoryType=TfsGit&minTime=${info.closed}&queryOrder=startTimeAscending&$top=500`, BUILD_FIELDS);
    const tags = matchAll(config.tagPattern ?? DEFAULT_TAG, builds.value.map((b) => b.sourceBranch ?? ''));
    for (const [i, b] of builds.value.entries()) {
      const tag = tags[i];
      if (!tag || b.status !== 'completed' || !pieces.includes(tag.piece) || checked.has(b.id)) continue;
      const diff = await rest(`git/repositories/${repo}/diffs/commits?baseVersion=${info.mergeCommit}&baseVersionType=commit&targetVersion=${b.sourceVersion}&targetVersionType=commit&$top=1`, '{commonCommit:commonCommit}');
      checked.add(b.id);
      if (diff.commonCommit !== info.mergeCommit) continue;
      deployments.push({ tag: b.sourceBranch.replace('refs/tags/', ''), piece: tag.piece, env: tag.env, result: b.result, at: b.finishTime, build: b.id });
    }
  }
  return { ...pr, ...info, pieces, noDeploy, commits, deployments, checkedBuilds: [...checked], error: '' };
}

// Los despliegues fallidos sin otro correcto después.
const failedOf = (pr) => (pr.deployments ?? []).filter((d) => d.result === 'failed'
  && !pr.deployments.some((o) => o.piece === d.piece && o.env === d.env && o.result === 'succeeded' && o.at > d.at));

// El motivo de un bloqueo, sin nombres ni idioma: lo leen todos los del tablero. page.js lo traduce y le añade el detalle.
const PROBLEMS = ['PR abandoned', 'merge conflicts', 'a policy fails', 'a deployment failed'];
function problemOf(pr) {
  if (pr.status === 'abandoned') return PROBLEMS[0];
  if (pr.merge === 'conflicts') return PROBLEMS[1];
  if ((pr.policies ?? []).some((p) => p.blocking && p.status === 'rejected')) return PROBLEMS[2];
  return failedOf(pr).length ? PROBLEMS[3] : '';
}

const hashesOf = (card) => String(card.commit ?? '').split(/[\s,;]+/).filter((h) => h.length >= 7).map((h) => h.toLowerCase());

// Mete en la PR las tarjetas de su épica con todos sus commits dentro, mueve hacia delante las enlazadas y pone o quita
// los bloqueos que vienen de ella. Devuelve lo que ha hecho.
//
// En applied queda el paso que ya se ha aplicado: «PR-7 T-1 in-review». Es una lista para que, en un tablero compartido, lo que apuntan a la vez
// dos equipos se junte.
function applyPr(ctx, pr, production) {
  const marker = `[${pr.key}]`;
  const problem = problemOf(pr);
  const role = pr.status === 'active' ? 'in-review' : pr.status === 'completed' ? (deployedIn(pr, production) ? 'done' : 'merged') : '';
  const target = role ? ctx.column(role) : null;
  const applied = ctx.data().applied ?? [];
  const steps = [];
  const done = [];
  const epics = new Set(ctx.board.epics.filter((e) => e.pr === pr.key).map((e) => e.id));
  const inPr = (hash) => (pr.commits ?? []).some((c) => c.startsWith(hash));
  for (const card of ctx.board.cards) {
    const hashes = hashesOf(card);
    if (!epics.has(card.epic) || card.prs.includes(pr.key) || !hashes.length || !hashes.every(inPr)) continue;
    ctx.touch('card', card.id);
    card.prs = [...card.prs, pr.key];
    done.push(`${card.id}: joins the PR (commit ${hashes.join(', ')})`);
  }
  for (const card of ctx.board.cards.filter((c) => c.prs.includes(pr.key))) {
    const own = `${pr.key} ${card.id} `;
    const step = target ? own + role : applied.find((x) => x.startsWith(own));
    if (step) steps.push(step);
    if (target && !applied.includes(step) && ctx.rank(target.id) > ctx.rank(card.column)) {
      done.push(`${card.id}: ${card.column} → ${target.id}`);
      ctx.move(card, target.id);
    }
    if (problem && (!card.blocked || card.blocked.startsWith(marker))) {
      // En un tablero compartido, el texto de una versión anterior se deja: cambiarlo sería pelearse con el equipo que la tiene.
      const older = ctx.board.mode === 'shared' && card.blocked && !PROBLEMS.includes(card.blocked.slice(marker.length + 1));
      if (older || card.blocked === `${marker} ${problem}`) continue;
      ctx.touch('card', card.id);
      card.blocked = `${marker} ${problem}`;
      done.push(`${card.id}: blocked (${problem})`);
    } else if (!problem && card.blocked.startsWith(marker)) {
      ctx.touch('card', card.id);
      card.blocked = '';
      done.push(`${card.id}: unblocked`);
    }
  }
  const now = [...applied.filter((x) => !x.startsWith(`${pr.key} `) || steps.includes(x)), ...steps.filter((x) => !applied.includes(x))];
  if (JSON.stringify(now) !== JSON.stringify(applied)) {
    ctx.touch('ext:azure-prs');
    ctx.data().applied = now;
  }
  return done;
}

// API del repositorio de Azure de una tarjeta: el de sus PRs, el de la PR de su épica o el de una PR cuyo repo acaba en
// el proyecto de la tarjeta. Sin ninguno, sus commits quedan sin comprobar.
function repoApiOf(board, card, data) {
  const epic = board.epics.find((e) => e.id === card.epic);
  const keys = [...card.prs, epic?.pr].filter(Boolean);
  const prs = data.prs ?? [];
  const pr = prs.find((p) => keys.includes(p.key) && p.url) ?? (card.project ? prs.find((p) => p.url && p.repo.endsWith(`.${card.project}`)) : undefined);
  return pr ? pr.url.replace(/\/_git\/([^/]+)\/pullrequest\/\d+$/, '/_apis/git/repositories/$1') : '';
}

// El proyecto de una dirección …/<proyecto>/_git/<repositorio>; '' si no es de esa forma (con «..» acabaría en otro). Azure lo quita si se
// llama igual que el repositorio.
function projectIn(url) {
  const [, host, before, repo] = /^https:\/\/([^/]+)(\/.*)?\/_(?:git|apis\/git\/repositories)\/([^/?]+)/.exec(url) ?? [];
  const parts = (before ?? '').split('/').filter((x) => x && x !== 'DefaultCollection');
  const at = host === 'dev.azure.com' ? 1 : 0;
  if (!repo || parts.length > at + 1 || parts.length < at || /[?#\\]/.test(before ?? '')) return '';
  try { return decodeURIComponent(parts[at] ?? repo); } catch { return ''; }
}

const inSomePr = (data, hash) => (data.prs ?? []).some((p) => (p.commits ?? []).some((c) => c.startsWith(hash)));

// 'yes' si todos los commits de la tarjeta están en Azure (en una PR o en su rama), 'no' si alguno no está y '' si no tiene
// commit o no se ha podido comprobar.
function pushed(card, data) {
  const hashes = hashesOf(card);
  if (!hashes.length) return '';
  const states = hashes.map((h) => (inSomePr(data, h) ? true : data.commits?.[h]));
  return states.every((s) => s === true) ? 'yes' : states.some((s) => s === false) ? 'no' : '';
}

// Mira en Azure (solo GET) si los commits de las tarjetas que aún no han llegado a la columna in-review están en su rama
// remota. Azure solo busca hashes enteros y la tarjeta guarda el corto: se leen los 500 últimos commits de la rama, una vez
// por rama, y se compara por prefijo. Una rama que no existe en remoto es que no se ha subido nada. Lo subido no se repite.
async function checkCommits(ctx, az) {
  const data = { prs: prsOf(ctx), commits: readsOf(ctx).commits };
  const review = ctx.column('in-review');
  const limit = review ? ctx.rank(review.id) : Infinity;
  const branches = new Map();
  const found = {};
  for (const card of ctx.board.cards.filter((c) => c.branch && ctx.rank(c.column) < limit)) {
    const api = repoApiOf(ctx.board, card, data);
    const pending = hashesOf(card).filter((h) => data.commits?.[h] !== true && !inSomePr(data, h));
    if (!api || !pending.length || refused(allowedIn(ctx), projectIn(api))) continue;
    const key = `${api} ${card.branch}`;
    if (!branches.has(key)) {
      const url = `${api}/commits?searchCriteria.itemVersion.version=${encodeURIComponent(card.branch)}&searchCriteria.$top=500&api-version=7.1`;
      branches.set(key, await az(['rest', '--resource', ADO, '--url', url, '--query', '{c:value[].commitId}'])
        .then((r) => r.c ?? [], (e) => (/TF401175/.test(e.message) ? [] : null)));
    }
    const remote = branches.get(key);
    if (remote) for (const h of pending) found[h] = remote.some((c) => c.startsWith(h));
  }
  if (Object.entries(found).every(([h, there]) => data.commits[h] === there)) return;
  Object.assign(data.commits, found);
  saveReads(ctx);
  ctx.notify();
}

// Los work items enlazados, por proyecto y de una vez: título, tipo y estado, con la sesión de esta persona.
async function readItems(ctx, az) {
  const known = readsOf(ctx).workItems;
  const old = JSON.stringify(known);
  const items = ctx.data().workItems ?? [];
  for (const project of new Set(items.map((w) => w.project))) {
    // ponytail: los 500 últimos de cada proyecto, que es lo que cabe en una línea de órdenes de Windows.
    const own = items.filter((w) => w.project === project).slice(-500);
    let found = [];
    let error = refused(allowedIn(ctx), project) || (plain(project) ? '' : `not allowed in a project: ${project}`);
    if (!error) {
      const wiql = `SELECT [System.Id],[System.Title],[System.WorkItemType],[System.State] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Id] IN (${own.map((w) => w.id).join(',')})`;
      try {
        found = (await az(['boards', 'query', '--project', project, '--wiql', wiql, '--detect', 'false', ...orgArgs(ctx.config), '--query', WI_FIELDS, '-o', 'json'])) ?? [];
      } catch (e) {
        error = e.message;
      }
    }
    for (const { key, id } of own) {
      const fresh = found.find((w) => w.id === id);
      known[key] = fresh ? { ...fieldsOf(fresh), error: '' } : { ...known[key], error: error || 'not found' };
    }
  }
  if (JSON.stringify(known) === old) return;
  saveReads(ctx);
  ctx.notify();
}

// En un tablero compartido, quien ha elegido «Solo para mí» ve lo que lee, pero su equipo no escribe nada por su cuenta.
const onlyMe = (ctx) => ctx.board.mode === 'shared' && ctx.board.extensions['azure-prs']?.onlyMe === true;

// Una lectura por tablero a la vez; la que llega mientras otra está en curso va detrás (y así ve las PRs enlazadas después), acabe como acabe.
// Sin all, una PR deja de leerse cuando se abandona o cuando todas sus piezas están en producción.
const running = new Map();

function sync(ctx, all) {
  const id = ctx.board.id;
  if (running.has(id)) return running.get(id).catch(() => {}).then(() => sync(ctx, all));
  // Ni se pregunta ni se apunta un error en cada pull request: lo verían los demás, que pueden tenerlos puestos.
  if (refused(allowedIn(ctx), '') === NO_PROJECTS) return Promise.resolve([]);
  const az = ctx.services.az ?? runAz;
  const production = ctx.config.production ?? 'prod';
  const job = (async () => {
    const done = [];
    const keys = prsOf(ctx)
      .filter((pr) => all || !pr.status || pr.status === 'active' || (pr.status === 'completed' && !deployedIn(pr, production)))
      .map((pr) => pr.key);
    for (const key of keys) {
      const link = () => ctx.data().prs?.find((p) => p.key === key);
      if (!link()) continue;
      const previous = prOf(ctx, link());
      let fresh;
      try {
        fresh = await syncPr(previous, az, { ...ctx.config, only: allowedIn(ctx) });
      } catch (e) {
        fresh = { ...previous, error: e.message };
      }
      const current = link();
      if (!current) continue;
      const { key: _key, number: _number, project, repo, syncedAt: _at, ...read } = fresh;
      const { syncedAt: _before, ...known } = readsOf(ctx).prs[key] ?? {};
      readsOf(ctx).prs[key] = { ...read, syncedAt: ctx.now().toISOString() };
      saveReads(ctx);
      if (JSON.stringify(read) !== JSON.stringify(known)) ctx.notify();
      // Lo que no se ha podido leer no mueve ni bloquea nada: otro equipo del tablero puede saber más que este.
      if (fresh.error || onlyMe(ctx)) continue;
      if (current.project !== project || current.repo !== repo) {
        ctx.touch('ext:azure-prs');
        Object.assign(current, { project, repo });
      }
      const moved = applyPr(ctx, fresh, production);
      try {
        ctx.commit({ via: 'azure-prs' });
      } catch (e) {
        // En este tablero esta persona solo puede leer: se queda en lo leído.
        if (e.status === 403) continue;
        throw e;
      }
      done.push(...moved.map((m) => `${key} · ${m}`));
    }
    await readItems(ctx, az);
    await checkCommits(ctx, az);
    return done;
  })().finally(() => running.delete(id));
  running.set(id, job);
  return job;
}

const linked = (ctx, key) => (ctx.data().prs ?? []).some((p) => p.key === key);
const orgArgs = (config) => (config.organization ? ['--organization', config.organization] : []);
const webUrl = (config, project, rest) => (AZURE.test(config.organization) ? `${String(config.organization).replace(/\/+$/, '')}/${encodeURIComponent(project)}/${rest}` : '');
// Van entre comillas dobles en la línea de az, y en el WIQL entre simples: allí, un apóstrofo se escribe dos veces.
const plain = (value) => typeof value === 'string' && value.trim() !== '' && !/["%]|^\s*[-@]/.test(value);
const quoted = (/** @type {string} */ value) => `'${value.replaceAll("'", "''")}'`;

// El mismo número (o id) desde otro proyecto o repo es otra cosa: se rechaza en vez de mezclarlas.
function checkSame(ctx, old, input, fields) {
  const other = fields.find((f) => input[f] && old[f] && input[f] !== old[f]);
  if (other) throw ctx.error(`${old.key} is already linked from ${fields.map((f) => old[f]).filter(Boolean).join('/')}`, 409);
}

// Sin proyecto, que es opcional al enlazar una pull request, se mira al leerla.
function checkProject(ctx, project) {
  const only = allowedIn(ctx);
  const problem = refused(only, project || only?.[0] || '');
  if (problem) throw ctx.error(problem);
}

// Enlaza una PR al tablero si no lo estaba (sin cerrar la escritura).
function addPr(ctx, input = {}) {
  const number = Number(input.number);
  if (!Number.isInteger(number) || number <= 0) throw ctx.error('number must be a positive integer');
  const key = `PR-${number}`;
  const project = String(input.project ?? '').trim();
  const repo = String(input.repo ?? '').trim();
  const old = ctx.data().prs?.find((p) => p.key === key);
  if (old) {
    checkSame(ctx, old, { project, repo }, ['project', 'repo']);
    return { pr: old, created: false };
  }
  checkProject(ctx, project);
  const pr = { key, number, project, repo };
  ctx.touch('ext:azure-prs');
  ctx.data().prs = [...(ctx.data().prs ?? []), pr];
  return { pr, created: true };
}

const fieldsOf = ({ fields = {} }) => ({ title: fields['System.Title'] ?? '', type: fields['System.WorkItemType'] ?? '', state: fields['System.State'] ?? '' });

// Enlaza un work item al tablero si no lo estaba (sin cerrar la escritura). Lo que trae la búsqueda se guarda en este equipo.
function addWorkItem(ctx, input = {}) {
  const id = Number(input.id);
  if (!Number.isInteger(id) || id <= 0) throw ctx.error('workItem.id must be a positive integer');
  const project = String(input.project ?? '').trim();
  if (!project) throw ctx.error('workItem.project is required');
  checkProject(ctx, project);
  const key = `WI-${id}`;
  const items = ctx.data().workItems ?? [];
  const old = items.find((w) => w.key === key);
  if (old) checkSame(ctx, old, { project }, ['project']);
  const known = readsOf(ctx).workItems;
  known[key] = { ...known[key], ...Object.fromEntries(['title', 'type', 'state'].filter((f) => input[f] !== undefined).map((f) => [f, String(input[f])])) };
  saveReads(ctx);
  if (!old) {
    ctx.touch('ext:azure-prs');
    ctx.data().workItems = [...items, { key, id, project }];
  }
  return itemOf(ctx, { key, id, project });
}

const cardsWith = (ctx, field, key) => ctx.board.cards.filter((c) => (c[field] ?? []).includes(key)).map((c) => c.id);

// Tipo del catálogo para un tipo de work item: el de typeMap o el mismo nombre, sin distinguir mayúsculas.
function typeOf(ctx, type) {
  const wanted = String(ctx.config.typeMap?.[type] ?? type ?? '').toLowerCase();
  return ctx.board.catalogs.types.find((t) => t.toLowerCase() === wanted) ?? '';
}

async function searchProject(project, user, az, config) {
  const list = (who) => az(['repos', 'pr', 'list', '--project', project, '--status', 'active', `--${who}`, user, '--detect', 'false', ...orgArgs(config), '--query', PR_LIST_FIELDS, '-o', 'json']);
  const prs = new Map();
  for (const role of ['creator', 'reviewer']) {
    for (const found of (await list(role)) ?? []) {
      const pr = prs.get(found.number) ?? {
        key: `PR-${found.number}`, number: found.number, project: found.project ?? project, repo: found.repo ?? '', title: found.title ?? '',
        draft: found.draft === true, url: webUrl(config, found.project ?? project, `_git/${encodeURIComponent(found.repo ?? '')}/pullrequest/${found.number}`), roles: [],
      };
      pr.roles.push(role);
      prs.set(found.number, pr);
    }
  }
  const states = (config.doneStates ?? DONE_STATES).map(quoted).join(',');
  const wiql = 'SELECT [System.Id],[System.Title],[System.WorkItemType],[System.State] FROM WorkItems WHERE [System.TeamProject] = @project'
    + ` AND [System.AssignedTo] = ${quoted(user)} AND [System.State] NOT IN (${states}) ORDER BY [System.ChangedDate] DESC`;
  const items = await az(['boards', 'query', '--project', project, '--wiql', wiql, '--detect', 'false', ...orgArgs(config), '--query', WI_FIELDS, '-o', 'json']);
  const workItems = (items ?? []).map((item) => ({ key: `WI-${item.id}`, id: item.id, project, ...fieldsOf(item), url: webUrl(config, project, `_workitems/edit/${item.id}`) }));
  return { project, prs: [...prs.values()], workItems, error: '' };
}

// Busca en Azure (solo lectura) y dice qué está ya enlazado y a qué tarjetas. No escribe nada.
async function search(ctx) {
  const { config } = ctx;
  const projects = config.projects ?? [];
  if (!config.organization || !projects.length) throw ctx.error('set the organization and the projects of azure-prs to search');
  const az = ctx.services.az ?? runAz;
  let user = config.user;
  if (!user) {
    try {
      user = await az(['account', 'show', '--query', 'user.name', '-o', 'json']);
    } catch (e) {
      throw ctx.error(`az has no session: ${e.message}`, 502);
    }
  }
  const unsafe = [user, ...projects, ...(config.doneStates ?? [])].find((v) => !plain(v));
  if (unsafe !== undefined) throw ctx.error(`not allowed in the user, projects or doneStates: ${unsafe}`);
  const found = await Promise.all(projects.map((project) => searchProject(project, user, az, config)
    .catch((e) => ({ project, prs: [], workItems: [], error: e.message }))));
  for (const result of found) {
    for (const pr of result.prs) Object.assign(pr, { linked: linked(ctx, pr.key), cards: cardsWith(ctx, 'prs', pr.key) });
    for (const item of result.workItems) item.cards = cardsWith(ctx, 'workItems', item.key);
  }
  return { user, projects: found };
}

function linkToCard(ctx) {
  const card = ctx.board.cards.find((c) => c.id === ctx.body.card);
  if (!card) throw ctx.error(`card not found: ${ctx.body.card}`, 404);
  const { pr, workItem } = ctx.body;
  if (!pr === !workItem) throw ctx.error('give pr or workItem');
  const field = pr ? 'prs' : 'workItems';
  const added = pr ? addPr(ctx, pr) : null;
  const { key } = added?.pr ?? addWorkItem(ctx, workItem);
  if (!card[field].includes(key)) {
    ctx.touch('card', card.id);
    card[field] = [...card[field], key];
  }
  ctx.commit();
  if (added?.created) sync(ctx, false).catch(() => {});
  return { card, key };
}

function cardFromWorkItem(ctx) {
  const id = Number(ctx.body.workItem?.id);
  const taken = cardsWith(ctx, 'workItems', `WI-${id}`);
  if (taken.length) throw ctx.error(`WI-${id} is already linked to ${taken.join(', ')}`, 409);
  const item = addWorkItem(ctx, ctx.body.workItem);
  const fields = Object.fromEntries(['column', 'epic', 'group'].filter((f) => ctx.body[f] !== undefined).map((f) => [f, ctx.body[f]]));
  const type = typeOf(ctx, item.type);
  const card = ctx.createCard({ title: item.title || item.key, ...(type && { type }), workItems: [item.key], ...fields });
  ctx.commit();
  return [201, { card }];
}

/** @type {import('../atalaya').ExtensionServer} */
module.exports = {
  keep,
  validateCard(card, input, ctx) {
    // Lo que ya llevaba no se vuelve a mirar: en una épica compartida llegan las claves, no los datos, que cada uno lee con su sesión.
    const fresh = (field) => (card[field] ?? []).filter((key) => !ctx.before?.[field]?.includes(key));
    const missing = fresh('prs').find((key) => !linked(ctx, key));
    if (missing) throw ctx.error(`PR not linked: ${missing}`);
    const items = ctx.data().workItems ?? [];
    const loose = fresh('workItems').find((key) => !items.some((w) => w.key === key));
    if (loose) throw ctx.error(`work item not linked: ${loose}`);
  },
  // La PR de una épica es aquella a la que se suben sus cambios: tiene que estar enlazada.
  validateEpic(epic, input, ctx) {
    if (epic.pr && epic.pr !== ctx.before?.pr && !linked(ctx, epic.pr)) throw ctx.error(`${epic.pr} is not linked: link it first`, 409);
  },
  view(ctx) {
    const prs = prsOf(ctx);
    return {
      syncing: running.has(ctx.board.id),
      needsProjects: allowedIn(ctx)?.length === 0,
      prs: prs.map((pr) => ({ ...pr, failed: failedOf(pr).map((d) => d.tag) })),
      workItems: (ctx.data().workItems ?? []).map((item) => itemOf(ctx, item)),
      pushed: Object.fromEntries(ctx.board.cards.map((c) => [c.id, pushed(c, { prs, commits: readsOf(ctx).commits })])),
    };
  },
  routes: {
    'GET prs': (ctx) => ({ prs: prsOf(ctx) }),
    'POST prs': (ctx) => {
      const { pr, created } = addPr(ctx, ctx.body);
      if (!created) return { pr: prOf(ctx, pr) };
      ctx.commit();
      sync(ctx, false).catch(() => {});
      return [201, { pr: prOf(ctx, pr) }];
    },
    'DELETE prs/:key': (ctx) => {
      const { key } = ctx.params;
      if (!linked(ctx, key)) throw ctx.error(`PR not linked: ${key}`, 404);
      ctx.touch('ext:azure-prs');
      ctx.data().prs = ctx.data().prs.filter((p) => p.key !== key);
      ctx.data().applied = ctx.data().applied?.filter((x) => !x.startsWith(`${key} `));
      for (const epic of ctx.board.epics.filter((e) => e.pr === key)) {
        ctx.touch('epic', epic.id);
        epic.pr = '';
      }
      for (const card of ctx.board.cards.filter((c) => c.prs.includes(key) || c.blocked.startsWith(`[${key}]`))) {
        ctx.touch('card', card.id);
        card.prs = card.prs.filter((k) => k !== key);
        if (card.blocked.startsWith(`[${key}]`)) card.blocked = '';
      }
      ctx.commit();
      delete readsOf(ctx).prs[key];
      saveReads(ctx);
      return { deleted: key };
    },
    'POST sync': async (ctx) => {
      checkProject(ctx, '');
      return { changes: await sync(ctx, true) };
    },
    'GET search': search,
    'POST link': linkToCard,
    'POST work-items/card': cardFromWorkItem,
  },
  tools: [
    { name: 'azure_prs_list', description: 'Linked pull requests of the board with their status, policies, votes, pieces, deployments and commits, as this computer read them with the user\'s session (error: why it could not).', route: 'GET prs', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'azure_prs_link',
      description: 'Link a pull request of Azure DevOps by number (read only; it is read right away). Then add its key (PR-n) to the cards (prs) or to the epic (pr).',
      route: 'POST prs',
      inputSchema: { type: 'object', properties: { number: { type: 'integer', minimum: 1 }, project: { type: 'string', description: 'Azure DevOps project (optional; filled when read).' }, repo: { type: 'string', description: 'Repository (optional; filled when read).' } }, required: ['number'] },
    },
    { name: 'azure_prs_unlink', description: 'Unlink a pull request: it leaves the cards and the epic, and its blocks are removed. Only when the user asks.', route: 'DELETE prs/:key', inputSchema: { type: 'object', properties: { key: { type: 'string', description: 'PR-n' } }, required: ['key'] } },
    { name: 'azure_prs_sync', description: 'Read all linked pull requests from Azure DevOps now and apply their moves and blocks (on a shared board, not if this person chose "Only for me"). Returns what changed.', route: 'POST sync', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'azure_search',
      description: 'Search Azure DevOps, read only, in the projects of its settings: my active pull requests (as creator or reviewer) and my open work items (assigned to me), per project. Each one says whether it is already linked and to which cards (cards). Show the result to the user; link or create cards from it only when the user asks.',
      route: 'GET search',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'azure_link',
      description: 'Link a pull request or a work item found with azure_search to an existing card (adds PR-n to prs or WI-n to workItems). Only when the user asks. Give pr or workItem, as azure_search returned it.',
      route: 'POST link',
      inputSchema: {
        type: 'object',
        properties: {
          card: { type: 'string', description: 'Card id (T-n).' },
          pr: { type: 'object', properties: { number: { type: 'integer', minimum: 1 }, project: { type: 'string' }, repo: { type: 'string' } }, required: ['number'] },
          workItem: { type: 'object', properties: { id: { type: 'integer', minimum: 1 }, project: { type: 'string' }, title: { type: 'string' }, type: { type: 'string' }, state: { type: 'string' } }, required: ['id', 'project'] },
        },
        required: ['card'],
      },
    },
    {
      name: 'azure_work_item_card',
      description: 'Create a card from a work item found with azure_search: its title, its type when it fits the board catalog, and the work item linked. Refused (409) if a card already has it: tell the user instead. Only when the user asks.',
      route: 'POST work-items/card',
      inputSchema: {
        type: 'object',
        properties: {
          workItem: { type: 'object', properties: { id: { type: 'integer', minimum: 1 }, project: { type: 'string' }, title: { type: 'string' }, type: { type: 'string' }, state: { type: 'string' } }, required: ['id', 'project'] },
          column: { type: 'string', description: 'Column id; the first column by default.' },
          epic: { type: 'string', description: 'Epic id (E-n), or none for a loose card.' },
        },
        required: ['workItem'],
      },
    },
  ],
  tasks: [{ minutes: EVERY_MINUTES, atStart: true, run: (ctx) => sync(ctx, false) }],
  api: { ADO, decode, parseAzOutput, checkArgs, runAz, lineOf, PERCENT, piecesOf, summarize, deployedIn, syncPr, problemOf, pushed, projectIn },
};
