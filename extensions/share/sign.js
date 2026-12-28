'use strict';
// Quién escribe cada línea de los diarios: cada Atalaya tiene una clave Ed25519, la misma en todos sus tableros, y firma con ella lo que
// escribe. La clave del tablero la tienen todos; esta, solo su equipo. Una firma no cambia el tablero: dice de quién es cada cambio.
// Qué prueba y qué no: docs/ia/sharing.md.

const crypto = require('node:crypto');

// Sin I, L, O ni U, que se confunden al leer el código en voz alta.
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PRINT = /^[0-9A-HJKMNP-TV-Z]{16}$/;
const PUBLIC = /^[\w-]{43}$/;

// La huella de una clave, para confirmarla de palabra: 80 bits. Con menos, un programa encontraría otra clave con la misma.
function printOf(pub) {
  const hash = crypto.createHash('sha256').update(Buffer.from(pub, 'base64url')).digest();
  const bits = BigInt(`0x${hash.subarray(0, 10).toString('hex')}`);
  return Array.from({ length: 16 }, (_, i) => LETTERS[Number((bits >> BigInt(75 - 5 * i)) & 31n)]).join('');
}

// saved: lo que guardó este equipo (un JWK). Si falta o no vale, una nueva.
function identityOf(saved) {
  let jwk = saved;
  try {
    crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  } catch {
    jwk = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  }
  const secret = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  // La pública sale de la privada: un fichero con la de otro no firma como él.
  const pub = String(crypto.createPublicKey(secret).export({ format: 'jwk' }).x);
  return { jwk, pub, print: printOf(pub), sign: (data) => crypto.sign(null, data, secret).toString('base64url') };
}

// Lo que cubre la firma: el tablero y la entrada entera, tal como se lee.
const bytesOf = (board, entry) => Buffer.from(JSON.stringify(['atalaya journal', board, entry]));
// Lo que una línea dice de la anterior de la misma clave: si falta una o cambia, se nota.
const links = new WeakMap();
function linkOf(entry) {
  if (!links.has(entry)) links.set(entry, crypto.createHash('sha256').update(entry.sig).digest('base64url'));
  return links.get(entry);
}

/** @param {string} board @param {any} entry @param {ReturnType<typeof identityOf>} identity @param {any} [last] la última que firmó en ese tablero */
function signLine(board, entry, identity, last) {
  const line = { ...entry, pub: identity.pub, n: (last?.n ?? 0) + 1, prev: last ? linkOf(last) : '' };
  return { ...line, sig: identity.sign(bytesOf(board, line)) };
}

// La huella de quien firmó una entrada; 'unsigned' si no lleva firma e 'invalid' si no es buena.
function checkLine(board, entry) {
  const { sig, ...line } = entry;
  if ([sig, line.pub, line.n, line.prev].every((x) => x === undefined)) return 'unsigned';
  if (typeof sig !== 'string' || !PUBLIC.test(line.pub) || !Number.isSafeInteger(line.n) || line.n < 1 || typeof line.prev !== 'string') return 'invalid';
  try {
    const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: line.pub }, format: 'jwk' });
    const bytes = Buffer.from(sig, 'base64url');
    // La misma firma escrita con otras letras también se leería: sería otra línea con otra huella, y la cadena de su autor se rompería.
    return bytes.toString('base64url') === sig && crypto.verify(null, bytesOf(board, line), key, bytes) ? printOf(line.pub) : 'invalid';
  } catch {
    return 'invalid';
  }
}

const nodeOf = (entry) => entry.hlc.split('/').slice(2).join('/');

/**
 * Quién ha escrito en un tablero y qué se sabe de cada línea.
 * @param {any[]} entries todas, en cualquier orden
 * @param {{ check(entry: any): string, clashes: Set<string>, me: string, confirmed: Record<string, { by: string, name: string }> }} known
 * check: checkLine de cada una; clashes: las que han llegado con dos contenidos; me: la huella de este equipo; confirmed: por huella
 */
function whoWrote(entries, { check, clashes, me, confirmed }) {
  const sorted = [...entries].sort((a, b) => (a.hlc < b.hlc ? -1 : 1));
  const marks = new Map();
  const byKey = new Map();
  // Desde cuándo firma cada equipo: algo suyo sin firma después de eso no es suyo.
  const since = new Map();
  for (const entry of sorted) {
    const mark = clashes.has(entry.hlc) ? 'invalid' : check(entry);
    if (mark.length === 16) {
      if (!byKey.has(mark)) byKey.set(mark, []);
      byKey.get(mark).push(entry);
      if (!since.has(nodeOf(entry))) since.set(nodeOf(entry), entry.hlc);
    }
    marks.set(entry.hlc, mark);
  }
  const signers = [...byKey].map(([print, own]) => {
    own.sort((a, b) => a.n - b.n);
    const { by } = own[0];
    // Una clave es de una sola persona: con otro nombre de usuario, se hace pasar por él.
    for (const entry of own) if (entry.by !== by) marks.set(entry.hlc, 'invalid');
    const name = own.findLast((e) => e.by === by && typeof e.person?.name === 'string')?.person.name ?? by;
    const broken = own.some((entry, i) => entry.n !== i + 1 || entry.prev !== (i ? linkOf(own[i - 1]) : ''));
    const known = confirmed[print];
    const state = print === me ? 'me' : !known ? 'unconfirmed' : known.by && known.by !== by ? 'invalid' : 'confirmed';
    return { print, by, name, was: known?.name && known.name !== name ? known.name : '', state, broken, nodes: new Set(own.map(nodeOf)) };
  });
  // Otra clave que dice ser la misma persona en el mismo equipo que una ya confirmada.
  const sure = signers.filter((s) => s.state === 'me' || s.state === 'confirmed');
  for (const s of signers) if (s.state === 'unconfirmed' && sure.some((x) => x.by === s.by && [...x.nodes].some((node) => s.nodes.has(node)))) s.state = 'invalid';
  for (const entry of sorted) if (marks.get(entry.hlc) === 'unsigned' && since.has(nodeOf(entry)) && since.get(nodeOf(entry)) < entry.hlc) marks.set(entry.hlc, 'invalid');
  // Quien solo tiene líneas sin firma, o malas, también sale: una versión anterior, o alguien con su nombre.
  const loose = new Map();
  for (const entry of sorted) {
    const mark = marks.get(entry.hlc);
    if (mark.length === 16 || (mark === 'unsigned' && signers.some((s) => s.by === entry.by))) continue;
    loose.set(`${mark} ${entry.by}`, { print: '', by: entry.by, name: typeof entry.person?.name === 'string' ? entry.person.name : entry.by, was: '', state: mark, broken: false });
  }
  return { marks, signers: [...signers.map(({ nodes, ...s }) => s), ...loose.values()] };
}

module.exports = { PRINT, printOf, identityOf, linkOf, signLine, checkLine, whoWrote };
