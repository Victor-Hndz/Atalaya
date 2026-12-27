'use strict';
// Qué puede hacer cada persona en un tablero compartido con permisos: dueño, editor o lector. Los permisos son líneas del diario
// firmadas por un dueño (grant), y cada Atalaya, al rehacer el tablero, deja fuera lo que quien firma no podía hacer. Con las mismas líneas
// sale lo mismo en todos los equipos, lleguen en el orden que lleguen. Las reglas y sus porqués: docs/ia/sharing.md.

const { PRINT, linkOf } = require('./sign.js');

const ROLES = ['owner', 'editor', 'reader'];
// Lo de un editor: tarjetas, épicas y los datos de las extensiones (enlazar un pull request). El resto del tablero es de los dueños.
const can = (role, kind) => role === 'owner' || (role === 'editor' && (kind === 'card' || kind === 'epic' || kind.startsWith('ext:')));

const isGrant = (g) => typeof g === 'object' && g !== null && PRINT.test(g.print) && ROLES.includes(g.role) && typeof g.by === 'string'
  && Number.isSafeInteger(g.seen?.n) && g.seen.n >= 0 && typeof g.seen.link === 'string';

// El permiso con el que se escribió una línea. Cada cambio de permiso (cut) dice hasta qué línea de esa persona había visto el dueño: las
// de después van con el nuevo, digan la hora que digan, y de las de antes solo cuentan las que él vio.
function roleAt(cuts, entry) {
  let role = '';
  for (const cut of cuts ?? []) {
    if (entry.n > cut.n) role = cut.by === entry.by ? cut.role : '';
    else if (!cut.chain.has(entry)) role = '';
  }
  return role;
}

/**
 * Lo que vale de cada línea y quién es quién.
 * @param {any[]} entries todas, en cualquier orden
 * @param {{ owner: string, check(entry: any): string }} known owner: la huella del primer dueño, la de la invitación; check: la huella de quien firmó cada una
 * @returns {{ entries: any[], members: Map<string, { role: string, by: string }>, ignored: Map<string, number> }} ignored: por huella, cuántas llevaban algo que no podía hacer
 */
function judge(entries, { owner, check }) {
  const sorted = entries.map((entry) => ({ entry, print: check(entry) })).filter((x) => x.print.length === 16).sort((a, b) => (a.entry.hlc < b.entry.hlc ? -1 : 1));
  /** @type {Map<string, Map<string, any>>} */
  const lines = new Map();
  for (const { entry, print } of sorted) {
    if (!lines.has(print)) lines.set(print, new Map());
    lines.get(print)?.set(linkOf(entry), entry);
  }
  // El primer dueño lo es siempre, con el usuario de su primera línea.
  const first = [...(lines.get(owner)?.values() ?? [])].sort((a, b) => a.n - b.n)[0]?.by;
  const isFirst = ({ entry, print }) => print === owner && entry.by === first;
  // De la última que vio el dueño hacia atrás, por la huella que cada línea lleva de la anterior.
  const cutOf = ({ print, role, by, seen }) => {
    const own = lines.get(print);
    const chain = new Set();
    for (let line = own?.get(seen.link); line && !chain.has(line); line = own?.get(line.prev)) chain.add(line);
    return { role, by, n: seen.n, chain };
  };
  const put = (map, { grant }) => map.set(grant.print, [...(map.get(grant.print) ?? []), cutOf(grant)]);
  const grants = sorted.filter(({ entry }) => entry.grant !== undefined && isGrant(entry.grant) && entry.grant.print !== owner);
  // Solo el primer dueño nombra y quita a otros dueños. Si lo hicieran entre ellos, uno ya quitado podría fechar antes su propia línea y
  // quitar a quien lo quitó.
  const named = new Map();
  for (const x of grants) if (isFirst(x)) put(named, x.entry);
  const cuts = new Map();
  for (const x of grants) {
    const { grant } = x.entry;
    const other = grant.role !== 'owner' && cuts.get(grant.print)?.at(-1).role !== 'owner' && roleAt(named.get(x.print), x.entry) === 'owner';
    if (isFirst(x) || other) put(cuts, x.entry);
  }
  const ignored = new Map();
  const kept = sorted.flatMap(({ entry, print }) => {
    const role = print === owner ? (entry.by === first ? 'owner' : '') : roleAt(cuts.get(print), entry);
    const ops = entry.ops.filter((op) => can(role, op.kind));
    if (ops.length < entry.ops.length) ignored.set(print, (ignored.get(print) ?? 0) + 1);
    if (!role) return [];
    return role === 'reader' ? [{ ...entry, ops, next: undefined }] : ops.length < entry.ops.length ? [{ ...entry, ops }] : [entry];
  });
  const members = new Map([[owner, { role: 'owner', by: first ?? '' }], ...[...cuts].map(([print, list]) => /** @type {[string, any]} */ ([print, { role: list.at(-1).role, by: list.at(-1).by }]))]);
  return { entries: kept, members, ignored };
}

module.exports = { ROLES, can, judge };
