#!/usr/bin/env node
'use strict';
// GitHub no siempre tiene un Mac libre: a los 15 minutos cancela el trabajo sin haberlo empezado, y una versión se queda a medias o sin su
// última comprobación. Esto lo vuelve a pedir hasta que haya uno. Lo que ha fallado de verdad no se repite: se mira. Lo lanza
// .github/workflows/retry-release.yml cuando una publicación no acaba bien.
//
//   node dev/retry-release.js <número de la ejecución>

const { execFileSync } = require('node:child_process');

// Cada vez son hasta 15 minutos de espera: tres horas.
const TRIES = 12;
/** @typedef {{ name: string, conclusion: string | null, runner_name: string | null, steps: unknown[] }} Job */

const cli = (/** @type {string[]} */ ...args) => execFileSync('gh', args, { cwd: __dirname, encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
/** @param {Job} job */
const neverStarted = (job) => job.conclusion === 'cancelled' && !job.runner_name && !job.steps.length;

/** @param {string} run @param {{ gh?: (...args: string[]) => string, pause?: number, tries?: number }} [options] @returns {Promise<{ ok: boolean, said: string }>} */
async function retry(run, { gh = cli, pause = 30000, tries = TRIES } = {}) {
  const url = `repos/{owner}/{repo}/actions/runs/${run}`;
  for (let left = tries; ; left--) {
    /** @type {Job[]} */
    const bad = JSON.parse(gh('api', `${url}/jobs?per_page=100`)).jobs.filter((/** @type {Job} */ job) => !['success', 'skipped'].includes(String(job.conclusion)));
    const names = (/** @type {Job[]} */ jobs) => jobs.map((job) => job.name).join(', ');
    const failed = bad.filter((job) => !neverStarted(job));
    if (!bad.length) return { ok: true, said: 'todo ha acabado bien' };
    if (failed.length) return { ok: false, said: `esto ha fallado, y no se repite solo: ${names(failed)}` };
    if (!left) return { ok: false, said: `pedido ${tries} veces y sigue sin haber un equipo libre para: ${names(bad)}` };
    gh('run', 'rerun', run, '--failed');
    // Recién relanzado, por un momento sigue diciendo que ha terminado.
    do await new Promise((ok) => setTimeout(ok, pause)); while (gh('api', url, '--jq', '.status') !== 'completed');
  }
}

module.exports = { retry };

if (require.main === module) {
  if (!/^\d+$/.test(process.argv[2] ?? '')) throw new Error('falta el número de la ejecución: node dev/retry-release.js 123');
  retry(process.argv[2]).then(({ ok, said }) => { console.log(said); process.exitCode = ok ? 0 : 1; });
}
