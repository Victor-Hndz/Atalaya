#!/usr/bin/env node
'use strict';
// La clave de la API: sin ella, Atalaya solo dice que está. La tiene quien puede leer la carpeta de datos, que es su dueño: otra cuenta
// del equipo o un contenedor de Docker llegan al puerto, pero no a la clave.
//
//   node app/key.js [--url http://127.0.0.1:6431]     escribe una dirección que abre la página; vale una vez y dos minutos
//
// Los programas (el lanzador, el MCP) la leen del fichero. Antes de mandarla comprueban que quien contesta también la tiene (proof): si no,
// un programa que ocupara el puerto se quedaría con ella. La página la recibe con un pase (ticket) y la guarda en el navegador.
// ponytail: quien ocupe el puerto antes que Atalaya y consiga que su dueño abra esa dirección en el navegador puede leer la del navegador.
// Haría falta una distinta en cada arranque, y habría que volver a abrir la página desde el acceso directo cada vez.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HEADER = 'x-atalaya-key';
const KEY = /^[\w-]{43}$/;
const TICKET_MS = 2 * 60000;
// Un equipo muy cargado puede quedarse parado varios segundos.
const ANSWER_MS = 15000;

const keyFile = (dataDir) => path.join(dataDir, 'key');
function readKey(dataDir) {
  try {
    const key = fs.readFileSync(keyFile(dataDir), 'utf8').trim();
    return KEY.test(key) ? key : '';
  } catch { return ''; }
}

// La crea la primera vez. En macOS y Linux, además, nadie más entra en la carpeta de datos; en Windows ya es así en la del usuario.
function ensureKey(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') try { fs.chmodSync(dataDir, 0o700); } catch { /* una carpeta de otro, montada: se queda como está */ }
  const known = readKey(dataDir);
  if (known) return known;
  const key = crypto.randomBytes(32).toString('base64url');
  // Si había un fichero que no vale, el nuevo tiene sus propios permisos.
  fs.rmSync(keyFile(dataDir), { force: true });
  fs.writeFileSync(keyFile(dataDir), `${key}\n`, { mode: 0o600, flag: 'wx', flush: true });
  return key;
}

const digest = (text) => crypto.createHash('sha256').update(String(text)).digest();
const sameKey = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
// Demuestra que se tiene la clave sin decirla. El texto fijo evita que sirva para otra cosa. La pregunta acaba con el puerto al que se hace
// (nonceFor), y solo se contesta por los propios: si no, quien ocupara uno se la pasaría a la Atalaya de verdad, que estará en otro.
const nonceFor = (port) => `${crypto.randomBytes(14).toString('hex')}${Number(port).toString(16).padStart(4, '0')}`;
/** @param {string} key @param {string | null} nonce @param {number[]} ports */
const proofOf = (key, nonce, ports) => (nonce && /^[0-9a-f]{32}$/.test(nonce) && ports.includes(parseInt(nonce.slice(-4), 16)) ? crypto.createHmac('sha256', key).update(`atalaya ${nonce}`).digest('hex') : '');

// Los pases que da el servidor para abrir la página.
function createTickets(now = Date.now) {
  const open = new Map();
  return {
    give() {
      for (const [old, until] of open) if (until < now()) open.delete(old);
      const ticket = crypto.randomBytes(24).toString('base64url');
      open.set(ticket, now() + TICKET_MS);
      return ticket;
    },
    take(ticket) {
      const until = open.get(ticket) ?? 0;
      open.delete(ticket);
      return until >= now();
    },
  };
}

// La clave de la Atalaya que contesta en url, comprobada; '' si no pide ninguna (una anterior a la 2.2.1). readFrom: de dónde se lee.
/** @param {string} url @param {{ request?: any, readFrom?: (info: any) => string | Promise<string> }} [options] */
async function keyOf(url, { request = fetch, readFrom = (info) => readKey(info.dataDir) } = {}) {
  const base = url.replace(/\/+$/, '');
  const port = Number(new URL(base).port || 80);
  const nonce = nonceFor(port);
  const info = await (await request(`${base}/api/app?nonce=${nonce}`, { signal: AbortSignal.timeout(ANSWER_MS) })).json();
  if (!info.locked) return '';
  const key = await readFrom(info);
  if (!key) throw new Error(`the key of Atalaya cannot be read (${keyFile(String(info.dataDir))}): it is open with another account of this computer, or inside a container`);
  if (!sameKey(proofOf(key, nonce, [port]), info.proof ?? '')) throw new Error(`what answers at ${base} is not the Atalaya of this data folder: its key was not sent`);
  return key;
}

// La dirección que abre la página con su clave. show: la que ve el navegador, si es otra (un contenedor publica otro puerto).
/** @param {string} url @param {{ request?: any, readFrom?: (info: any) => string | Promise<string>, show?: string }} [options] */
async function linkTo(url, { request = fetch, readFrom, show = url } = {}) {
  const base = url.replace(/\/+$/, '');
  const key = await keyOf(url, { request, readFrom });
  if (!key) return `${show.replace(/\/+$/, '')}/`;
  const { ticket } = await (await request(`${base}/api/app/ticket`, { method: 'POST', headers: { 'content-type': 'application/json', [HEADER]: key }, body: '{}', signal: AbortSignal.timeout(ANSWER_MS) })).json();
  return `${show.replace(/\/+$/, '')}/#ticket=${ticket}`;
}

module.exports = { HEADER, KEY, keyFile, readKey, ensureKey, sameKey, proofOf, nonceFor, createTickets, keyOf, linkTo };

if (require.main === module) {
  const args = process.argv.slice(2);
  const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://127.0.0.1:6431';
  const port = process.env.ATALAYA_CONTAINER && process.env.ATALAYA_PORT;
  linkTo(url, { show: port ? `http://127.0.0.1:${port}` : url }).then((link) => console.log(link), (e) => {
    console.error(e.cause?.code === 'ECONNREFUSED' ? `Atalaya no está en marcha en ${url}. / Atalaya is not running at ${url}.` : e.message);
    process.exitCode = 1;
  });
}
