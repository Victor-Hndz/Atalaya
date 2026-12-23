'use strict';
// La entrada de Atalaya en un config.toml como el de Codex, sin un lector de TOML entero: se busca su tabla, [mcp_servers.atalaya] y las que
// cuelgan de ella, y no se toca ninguna otra línea. Si está escrita de otra forma, write avisa y no cambia nada.

const OWN = /^\s*\[\s*["']?mcp_servers["']?\s*\.\s*["']?atalaya["']?\s*(\.[^\]]*)?\]\s*(#[^\n]*)?$/;
const TABLE = /^\s*\[/;
const SERVERS = /^\s*\[\s*["']?mcp_servers["']?\s*\]/;
// Lo mismo dicho sin su propia tabla: mcp_servers = {…}, mcp_servers.atalaya = {…}, o atalaya = {…} dentro de [mcp_servers].
const INLINE = /^\s*["']?mcp_servers["']?\s*(=|\.\s*["']?atalaya["']?\s*[.=])/;
const NESTED = /^\s*["']?atalaya["']?\s*[.=]/;
const STRING = '"(?:[^"\\\\]|\\\\.)*"|\'[^\']*\'';

/** @param {string} text */
function split(text) {
  const own = [];
  const rest = [];
  // Líneas en blanco y comentarios del final de la tabla: son de lo que venga después.
  let pending = [];
  let inside = false;
  let servers = false;
  let quoted = false;
  let plain = true;
  for (const line of text.split('\n')) {
    if (!quoted && TABLE.test(line)) {
      inside = OWN.test(line);
      servers = SERVERS.test(line);
    } else if (!quoted && !inside && (INLINE.test(line) || (servers && NESTED.test(line)))) plain = false;
    if (((line.match(/"""|'''/g) ?? []).length) % 2) quoted = !quoted;
    if (inside && !quoted && /^\s*(#[^\n]*)?$/.test(line)) pending.push(line);
    else {
      (inside ? own : rest).push(...pending, line);
      pending = [];
    }
    if (!inside && pending.length) rest.push(...pending.splice(0));
  }
  // Un texto de varias líneas sin cerrar: no se sabe qué es tabla y qué no.
  return { own: own.join('\n'), rest: [...rest, ...pending].join('\n'), plain: plain && !quoted };
}

/** @param {string} value */
function unquote(value) {
  if (value.startsWith("'")) return value.slice(1, -1);
  try { return JSON.parse(value); } catch { return value.slice(1, -1); }
}

/** Lo que hace falta para saber a dónde apunta. @param {string} text @returns {{ args: string[], env: { ATALAYA_URL?: string } } | undefined} */
function read(text) {
  const { own, plain } = split(text);
  if (!plain) throw new Error('not a table of its own');
  if (!own) return undefined;
  const list = own.match(new RegExp(`^\\s*args\\s*=\\s*\\[((?:\\s|,|#.*|${STRING})*)\\]`, 'm'))?.[1] ?? '';
  const url = own.match(new RegExp(`^(?!\\s*#).*\\bATALAYA_URL["']?\\s*=\\s*(${STRING})`, 'm'))?.[1];
  return { args: (list.replace(/^\s*#.*$/gm, '').match(new RegExp(STRING, 'g')) ?? []).map(unquote), env: url ? { ATALAYA_URL: unquote(url) } : {} };
}

/** El texto con esa entrada, o sin ninguna. @param {string} text @param {{ command: string, args: string[], env?: Record<string, string> }} [entry] */
function write(text, entry) {
  const { rest, plain } = split(text);
  if (!plain) throw new Error('not a table of its own');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const kept = rest.trimEnd();
  // Una cadena de JSON lo es también de TOML.
  const own = entry && [
    '[mcp_servers.atalaya]',
    `command = ${JSON.stringify(entry.command)}`,
    `args = [${entry.args.map((x) => JSON.stringify(x)).join(', ')}]`,
    ...(entry.env ? [`env = { ${Object.entries(entry.env).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')} }`] : []),
  ].join(eol);
  return [kept, own].filter(Boolean).join(eol + eol) + (kept || own ? eol : '');
}

module.exports = { read, write };
