'use strict';
// Qué salió en cada versión: las etiquetas de git que son un número de versión (v2.2.1 o 2.2.1; las de prueba, como v2.3.0-rc.1, no cuentan y sus
// cambios salen en la definitiva). Una pull request salió en una versión si el commit con que se fusionó está entre la etiqueta anterior y esa:
// nunca por fechas. Si se fusionó en la rama de otra y esa se aplastó al fusionar, sale en la de la otra.
//
// Los nombres de las etiquetas los pone cualquiera que escriba en el repositorio: van a GitHub como variables de la consulta, nunca dentro de ella.

const SHOWN = 20;
// De 100 commits por página: lo que pase de ahí se dice (partial), no se calla.
const PAGES = 10;
const PRS = 1000;
const PR_FIELDS = 'number,title,url,state,isDraft,isCrossRepository,mergeCommit,mergedAt,headRefName,baseRefName';
const NEXT = 'next';
const VERSION = /^v?(\d{1,9})\.(\d{1,9})(?:\.(\d{1,9}))?$/;

const TAGS = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{target{oid}}
refs(refPrefix:"refs/tags/",first:100,orderBy:{field:TAG_COMMIT_DATE,direction:DESC}){pageInfo{hasNextPage} nodes{name target{oid ...on Commit{committedDate} ...on Tag{tagger{date} target{oid ...on Commit{committedDate}}}}}}
releases(first:100,orderBy:{field:CREATED_AT,direction:DESC}){nodes{tagName url publishedAt isDraft}}}}`;

/** El número de una etiqueta, igual con v que sin ella y con el cero que falte; '' si no es una versión. @param {unknown} text */
function numberOf(text) {
  const parts = VERSION.exec(String(text).trim());
  return parts ? parts.slice(1).map((n) => Number(n ?? 0)).join('.') : '';
}

/** @param {string} a @param {string} b */
function order(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

// De la más nueva a la más antigua, por número. Una etiqueta anotada apunta a otro objeto, que es el que tiene el commit.
function versionsOf({ refs, releases }) {
  const published = new Map(releases.nodes.filter((r) => !r.isDraft).map((r) => [r.tagName, r]));
  const found = new Map();
  for (const { name, target } of refs.nodes) {
    const number = numberOf(name);
    const commit = target?.target ?? target;
    if (!number || !commit?.committedDate || (found.has(number) && !published.has(name))) continue;
    const release = published.get(name);
    found.set(number, { tag: name, number, commit: commit.oid, date: release?.publishedAt || target.tagger?.date || commit.committedDate, url: release?.url ?? '' });
  }
  return [...found.values()].sort((a, b) => order(b.number, a.number));
}

const ask = (gh, repo, query, variables = {}) => {
  const [owner, name] = repo.split('/');
  return gh(['api', 'graphql', '-f', `query=${query}`, ...Object.entries({ owner, name, ...variables }).flatMap(([k, v]) => ['-f', `${k}=${v}`])]).then((r) => r.data.repository);
};

// Los commits de cada tramo, todos en una consulta por página: from es la etiqueta anterior; sin ella, toda la historia de to.
async function readRanges(gh, repo, wanted) {
  const ranges = wanted.map((r) => ({ ...r, commits: [], ahead: 0, partial: false, after: '' }));
  let left = ranges;
  for (let page = 0; page < PAGES && left.length; page++) {
    const variables = {};
    const parts = left.map((r, i) => {
      if (r.from) variables[`f${i}`] = `refs/tags/${r.from}`;
      variables[`t${i}`] = r.to;
      if (r.after) variables[`a${i}`] = r.after;
      const nodes = `(first:100${r.after ? `,after:$a${i}` : ''}){nodes{oid} pageInfo{hasNextPage endCursor}}`;
      return r.from ? `r${i}:ref(qualifiedName:$f${i}){compare(headRef:$t${i}){aheadBy commits${nodes}}}` : `r${i}:object(oid:$t${i}){...on Commit{commits:history${nodes}}}`;
    });
    const types = Object.keys(variables).map((k) => `,$${k}:${k[0] === 't' && !left[Number(k.slice(1))].from ? 'GitObjectID' : 'String'}!`).join('');
    const found = await ask(gh, repo, `query($owner:String!,$name:String!${types}){repository(owner:$owner,name:$name){${parts.join('\n')}}}`, variables);
    left.forEach((r, i) => {
      const side = r.from ? found[`r${i}`]?.compare : found[`r${i}`];
      r.commits.push(...(side?.commits.nodes ?? []).map((c) => c.oid));
      r.ahead = side?.aheadBy ?? 0;
      r.after = side?.commits.pageInfo.hasNextPage ? side.commits.pageInfo.endCursor : '';
      r.partial = !side || Boolean(r.after);
    });
    left = left.filter((r) => r.after);
  }
  return ranges;
}

/**
 * Lo publicado y lo que falta por publicar. Si no ha cambiado nada, devuelve lo de antes; los tramos entre versiones ya leídos no se vuelven a pedir.
 * @param {(args: string[]) => Promise<any>} gh @param {string} repo @param {any} old @param {any[]} recent las últimas pull requests, para saber si algo ha cambiado
 */
async function readVersions(gh, repo, old, recent) {
  const info = await ask(gh, repo, TAGS);
  const all = versionsOf(info);
  const base = info.defaultBranchRef?.target.oid ?? '';
  const signature = JSON.stringify([all, base, recent.map((p) => [p.number, p.state, p.draft, p.title, p.branch, p.base])]);
  if (old?.signature === signature) return old;
  const more = info.refs.pageInfo.hasNextPage;
  // De la más antigua que se conoce no se sabe qué había antes, si hay más: solo sirve para comparar.
  const shown = all.slice(0, more ? Math.min(SHOWN, all.length - 1) : SHOWN);
  /** @type {any} */
  const result = { signature, ranges: new Map(), all: all.map((v) => v.number), more, versions: [], latest: all[0]?.tag ?? '', ahead: 0, partial: false, unknown: 0, pulls: {}, of: {} };
  if (!all.length) return result;

  const wanted = shown.map((v, i) => ({ from: all[i + 1]?.tag ?? '', to: v.commit, id: `${all[i + 1]?.commit ?? ''}..${v.commit}` }));
  if (base) wanted.unshift({ from: all[0].tag, to: base, id: `${all[0].commit}..${base}` });
  const missing = wanted.filter((r) => !old?.ranges.has(r.id));
  const [read, prs] = await Promise.all([
    readRanges(gh, repo, missing),
    gh(['pr', 'list', '--repo', repo, '--state', 'all', '--limit', String(PRS), '--json', PR_FIELDS]),
  ]);
  const fresh = new Map(read.map((r) => [r.id, r]));
  for (const { id } of wanted) result.ranges.set(id, fresh.get(id) ?? old.ranges.get(id));

  // De la más antigua a la más nueva: un commit que está en dos salió en la primera.
  const inside = new Map();
  const versions = wanted.slice(base ? 1 : 0).map((r, i) => ({ v: shown[i], range: result.ranges.get(r.id) }));
  for (const { v, range } of versions.toReversed()) {
    for (const c of range.commits) if (!inside.has(c)) inside.set(c, v.number);
    result.versions.unshift({ ...v, partial: range.partial });
  }
  const ahead = base && result.ranges.get(wanted[0].id);
  if (ahead) {
    result.ahead = ahead.ahead;
    result.partial = ahead.partial;
    for (const c of ahead.commits) if (!inside.has(c)) inside.set(c, NEXT);
  }

  const own = new Map(prs.filter((p) => !p.isCrossRepository && p.state !== 'CLOSED').map((p) => [p.headRefName, p]));
  const whereIs = (pr, seen = new Set()) => {
    if (pr.state === 'OPEN') return NEXT;
    const found = inside.get(pr.mergeCommit?.oid);
    if (found || seen.has(pr.number)) return found ?? '';
    // En la rama de otra pull request: sale con ella.
    const parent = own.get(pr.baseRefName);
    return parent && (parent.state === 'OPEN' || parent.mergedAt >= pr.mergedAt) ? whereIs(parent, seen.add(pr.number)) : '';
  };
  for (const pr of prs) {
    if (pr.state === 'CLOSED') continue;
    const where = whereIs(pr);
    if (!where) { result.unknown++; continue; }
    result.of[`#${pr.number}`] = where;
    result.pulls[`#${pr.number}`] = { title: pr.title ?? '', url: pr.url ?? '', state: pr.state, draft: pr.isDraft === true };
  }
  return result;
}

/**
 * En qué versión salió cada tarjeta: su número, '' si tiene algo sin publicar, y nada si no se sabe (sin pull requests, o cerradas sin fusionar).
 * @param {import('../atalaya').Card[]} cards @param {Record<string, string>} of @param {Record<string, string[]>} [links] las que se enlazarían solas
 * @returns {Record<string, string>}
 */
function releasedIn(cards, of, links = {}) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const card of cards) {
    const found = [...(card.pulls ?? []), ...(links[card.id] ?? [])].filter((key) => Object.hasOwn(of, key)).map((key) => of[key]);
    if (found.length) out[card.id] = found.includes(NEXT) ? '' : found.sort(order).at(-1) ?? '';
  }
  return out;
}

/**
 * Las tarjetas con una versión en sus etiquetas: qué falta de las que no han salido, y qué no llegó a las que sí.
 * @param {import('../atalaya').Board} board @param {any} read @param {Record<string, string>} released
 */
function plannedIn(board, read, released) {
  const columns = new Map(board.columns.map((c) => [c.id, c]));
  const isDone = (card) => columns.get(card.column)?.role === 'done';
  const byNumber = new Map();
  for (const card of board.cards) {
    for (const number of new Set(card.tags.map(numberOf).filter(Boolean))) byNumber.set(number, [...(byNumber.get(number) ?? []), card]);
  }
  const show = (card) => ({ id: card.id, title: card.title, column: columns.get(card.column)?.name ?? '', blocked: Boolean(card.blocked), paused: Boolean(card.paused), archived: card.archived });
  const planned = [];
  /** @type {Record<string, any[]>} */
  const missed = {};
  for (const [number, cards] of [...byNumber].sort(([a], [b]) => order(a, b))) {
    if (read.all.includes(number)) {
      // Una hecha sin pull request puede no llevar código: de esa no se dice nada.
      const late = cards.filter((c) => (Object.hasOwn(released, c.id) ? !released[c.id] || order(released[c.id], number) > 0 : !isDone(c)));
      if (late.length) missed[number] = late.map(show);
    } else if (!read.more || order(number, read.all.at(-1) ?? number) >= 0) {
      planned.push({ number, total: cards.length, done: cards.filter(isDone).length, missing: cards.filter((c) => !isDone(c)).map(show) });
    }
  }
  return { planned, missed };
}

module.exports = { NEXT, ask, numberOf, order, versionsOf, readVersions, releasedIn, plannedIn };
