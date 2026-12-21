#!/usr/bin/env node
'use strict';
// Mide cómo se comporta una carpeta de OneDrive como carpeta compartida de Atalaya: escribe latidos con hora en una subcarpeta
// de prueba, como escribe Atalaya (líneas añadidas a un diario y un JSON sustituido con rename), y apunta cuánto tarda cada
// escritura, cuántas veces y cuánto tiempo el fichero está bloqueado (EPERM, EBUSY, EACCES) y, en Windows, cuándo marca
// OneDrive cada latido como sincronizado. Con dos equipos mide además el retraso de ida y vuelta. Al terminar borra lo suyo.
//
//   node dev/onedrive-latency.js [--folder <carpeta de OneDrive>] [--run <nombre>] [--seconds 120] [--every 5] [--keep]
//
// Un equipo: sin --run (nombre al azar). Dos equipos: el mismo --run en los dos, a la vez (p. ej. --run prueba1 --seconds 300).
// Cada uno escribe beats-<equipo>.jsonl, lee el del otro y le devuelve un eco de cada latido; con el eco se mide la ida y
// vuelta con un solo reloj (la ida es la mitad, sin depender de que los relojes de los equipos coincidan). La subcarpeta es
// <carpeta>/atalaya-latency-<nombre>: cada equipo borra sus ficheros y el último, la subcarpeta.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--folder', process.env.OneDriveCommercial || process.env.OneDrive || '');
const run = option('--run', crypto.randomUUID().slice(0, 8));
const seconds = Number(option('--seconds', 120));
const every = Number(option('--every', 5));
const host = os.hostname().toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
const dir = path.join(base, `atalaya-latency-${run}`);
const own = path.join(dir, `beats-${host}.jsonl`);
const status = path.join(dir, `status-${host}.json`);
const LOCKED = ['EPERM', 'EBUSY', 'EACCES'];
const stats = { writes: [], blocked: [], lockedTimes: 0, noticed: [], synced: [], unnoticed: 0, states: {}, roundTrip: [], seen: 0 };
const pending = new Map();
const offsets = new Map();
const echoed = new Set();
let seq = 0;

// Repite op mientras el fichero esté bloqueado; devuelve los ms que ha estado bloqueado (0 si no lo estaba).
function withRetry(op) {
  const started = Date.now();
  for (let tries = 0; ; tries++) {
    try {
      op();
      return tries ? Date.now() - started : 0;
    } catch (e) {
      if (!LOCKED.includes(e.code) || Date.now() - started > 30000) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

function timed(op) {
  const started = process.hrtime.bigint();
  const blocked = withRetry(op);
  stats.writes.push(Number(process.hrtime.bigint() - started) / 1e6);
  if (!blocked) return;
  stats.lockedTimes++;
  stats.blocked.push(blocked);
}

function appendLine(value) {
  timed(() => fs.appendFileSync(own, `${JSON.stringify(value)}\n`));
}

function writeStatus(value) {
  fs.writeFileSync(`${status}.tmp`, JSON.stringify(value));
  timed(() => fs.renameSync(`${status}.tmp`, status));
}

// En Windows, un PowerShell aparte mira cada 200 ms el estado de sincronización que enseña el Explorador para un fichero
// (System.StorageProviderState: 2 sincronizado, 4 pendiente de subir…) y lo escribe con su hora.
function watchSync(file) {
  const quote = (s) => s.replace(/'/g, "''");
  const script = `$sh=New-Object -ComObject Shell.Application; while($true){ $f=$sh.NameSpace('${quote(path.dirname(file))}').ParseName('${quote(path.basename(file))}'); [Console]::Out.WriteLine("$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())|$($f.ExtendedProperty('System.StorageProviderState'))"); Start-Sleep -Milliseconds 200 }`;
  const watcher = spawn('powershell', ['-NoProfile', '-Command', script]);
  let rest = '';
  watcher.stdout.on('data', (chunk) => {
    const lines = `${rest}${chunk}`.split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) onState(...line.split('|'));
  });
  return watcher;
}

// Cada latido pasa por pendiente y vuelve a sincronizado: de escrito a pendiente es lo que tarda OneDrive en verlo y de escrito
// a sincronizado, lo que tarda en subirlo. Si en 1 s no se ha visto pendiente, se cuenta aparte (subido antes de verlo).
function onState(time, state) {
  const t = Number(time);
  stats.states[state] = (stats.states[state] ?? 0) + 1;
  for (const [n, p] of pending) {
    if (t < p.at) continue;
    if (state !== '2' && p.noticed === undefined) p.noticed = t - p.at;
    if (state === '2' && p.noticed !== undefined) {
      stats.noticed.push(p.noticed);
      stats.synced.push(t - p.at);
      pending.delete(n);
    } else if (state === '2' && t - p.at > 1000) {
      stats.unnoticed++;
      pending.delete(n);
    }
  }
}

function beat() {
  const value = { type: 'beat', host, seq: ++seq, writtenAt: new Date().toISOString() };
  const at = Date.now();
  appendLine(value);
  writeStatus(value);
  pending.set(seq, { at });
}

// Lee lo nuevo de los diarios de los demás: devuelve el eco de sus latidos y mide la ida y vuelta de los ecos de los nuestros.
function readOthers() {
  for (const name of fs.readdirSync(dir).filter((f) => /^beats-.+\.jsonl$/.test(f) && f !== path.basename(own))) {
    const file = path.join(dir, name);
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const done = text.lastIndexOf('\n') + 1;
    for (const line of text.slice(offsets.get(file) ?? 0, done).split('\n').filter(Boolean)) {
      const value = JSON.parse(line);
      if (value.type === 'beat' && !echoed.has(`${value.host}/${value.seq}`)) {
        echoed.add(`${value.host}/${value.seq}`);
        stats.seen++;
        appendLine({ type: 'echo', host, of: value.host, seq: value.seq, writtenAt: value.writtenAt, seenAt: new Date().toISOString() });
      } else if (value.type === 'echo' && value.of === host) stats.roundTrip.push(Date.now() - Date.parse(value.writtenAt));
    }
    offsets.set(file, done);
  }
}

function summary(list) {
  if (!list.length) return '—';
  const sorted = [...list].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return `n=${sorted.length} min=${Math.round(sorted[0])} mediana=${Math.round(at(0.5))} p90=${Math.round(at(0.9))} max=${Math.round(sorted.at(-1))} ms`;
}

function finish() {
  console.log(`\nCarpeta: ${dir}`);
  console.log(`Escrituras (añadir línea y sustituir JSON): ${summary(stats.writes)}`);
  console.log(`Bloqueos: ${stats.lockedTimes} escrituras esperaron; tiempo bloqueado ${summary(stats.blocked)}`);
  if (process.platform === 'win32') {
    console.log(`Muestras de estado (System.StorageProviderState): ${JSON.stringify(stats.states)}`);
    console.log(`De escrito a visto por OneDrive (pendiente): ${summary(stats.noticed)}`);
    console.log(`De escrito a sincronizado: ${summary(stats.synced)}`);
    console.log(`Latidos sin pendiente visible (subidos en menos de una muestra): ${stats.unnoticed}; sin confirmar al acabar: ${pending.size}`);
  }
  console.log(`Latidos de otros equipos recibidos: ${stats.seen}`);
  console.log(`Ida y vuelta con otro equipo: ${summary(stats.roundTrip)}${stats.roundTrip.length ? ` (ida ≈ la mitad: ${summary(stats.roundTrip.map((x) => x / 2))})` : ''}`);
  if (args.includes('--keep')) return;
  for (const f of [own, status, `${status}.tmp`]) fs.rmSync(f, { force: true });
  if (!fs.readdirSync(dir).length) fs.rmSync(dir, { recursive: true, force: true });
}

if (!base || !fs.existsSync(base)) {
  console.error('No encuentro la carpeta de OneDrive: indícala con --folder <ruta>.');
  process.exit(1);
}
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(own, '');
console.log(`Midiendo ${seconds} s, un latido cada ${every} s, en ${dir} (equipo ${host}). Ctrl+C para parar antes.`);
// El estado del Explorador no cambia al añadir líneas a un fichero ya subido; sí con el JSON sustituido (un fichero nuevo).
writeStatus({ type: 'start', host });
const watcher = process.platform === 'win32' ? watchSync(status) : null;
const timers = [setInterval(beat, every * 1000), setInterval(readOthers, 500)];
// El primer latido, cuando OneDrive ya ha subido el diario vacío recién creado.
setTimeout(beat, Math.min(3000, every * 1000));
function stop() {
  for (const t of timers) clearInterval(t);
  watcher?.kill();
  finish();
  process.exit(0);
}
setTimeout(stop, seconds * 1000);
process.on('SIGINT', stop);
