'use strict';
// Carril de Safari para quien no tiene un Mac: lanza .github/workflows/safari.yml para el commit en el que se está, lo espera y trae lo que
// dice. Si GitHub no encuentra un Mac libre, lo vuelve a pedir; si sigue sin haberlo, sale como no probado, nunca como fallo.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const PARTS = ['mac', 'iPhone', 'iPad'];
// GitHub cancela a los 15 minutos lo que no encuentra máquina: con cuatro veces, una hora como mucho.
const TRIES = 4;
const ALL_MS = 110 * 60000;
/** @typedef {{ name: string, status: string, conclusion: string | null, runner_name: string | null, html_url: string }} Job */

/** @param {string} program */
const cli = (program) => (/** @type {string[]} */ ...args) => execFileSync(program, args, { cwd: __dirname, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
// Terminó mal sin que ningún equipo llegara a cogerlo.
/** @param {Job} job */
const withoutMac = (job) => job.status === 'completed' && job.conclusion !== 'success' && !job.runner_name;

/** @param {{ out: string, gh?: (...args: string[]) => string, git?: (...args: string[]) => string, pause?: number }} options */
async function run({ out, gh = cli('gh'), git = cli('git'), pause = 30000 }) {
  const wait = () => new Promise((ok) => setTimeout(ok, pause));
  const notTried = (/** @type {string} */ detail) => [{ name: 'los Mac de GitHub', checks: [{ name: 'se lanzan las pruebas', ok: null, detail }] }];
  try { gh('auth', 'status'); } catch { return notTried('hace falta gh (GitHub CLI) con la sesión iniciada'); }
  if (git('status', '--porcelain')) return notTried('hay cambios sin commit, y en GitHub se prueba lo que está subido');
  const sha = git('rev-parse', 'HEAD');
  const ref = process.env.GITHUB_REF_NAME || git('branch', '--show-current');
  const pushed = () => { try { return gh('api', `repos/{owner}/{repo}/commits/${encodeURIComponent(ref)}`, '--jq', '.sha'); } catch { return ''; } };
  if (!ref || pushed() !== sha) return notTried('este commit no está subido a GitHub');

  const until = Date.now() + ALL_MS;
  const find = () => JSON.parse(gh('run', 'list', '--workflow', 'safari.yml', '--commit', sha, '--limit', '1', '--json', 'databaseId,status,conclusion'))[0];
  let found = find();
  if (!found) {
    try { gh('workflow', 'run', 'safari.yml', '--ref', ref); } catch (e) { return notTried(`GitHub no lo lanza: ${/** @type {any} */ (e).stderr || /** @type {Error} */ (e).message}`); }
    for (let i = 0; !(found = find()); i++) { if (i > 10) return notTried('GitHub no ha empezado las pruebas'); await wait(); }
  } else if (found.status === 'completed' && found.conclusion !== 'success') gh('run', 'rerun', String(found.databaseId), '--failed');

  const id = String(found.databaseId);
  const api = `repos/{owner}/{repo}/actions/runs/${id}`;
  /** @type {Job[]} */
  let jobs = [];
  for (let left = TRIES - 1; ; left--) {
    // Recién relanzado, por un momento sigue diciendo que ha terminado.
    do await wait(); while (gh('api', api, '--jq', '.status') !== 'completed' && Date.now() < until);
    jobs = JSON.parse(gh('api', `${api}/jobs?per_page=100`)).jobs;
    if (!left || Date.now() >= until || !jobs.some(withoutMac)) break;
    gh('run', 'rerun', id, '--failed');
  }

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-safari-'));
  try {
    try { gh('run', 'download', id, '--dir', folder, '--pattern', 'safari-*'); } catch { /* ninguna parte ha llegado a terminar: lo dicen sus trabajos */ }
    return PARTS.map((part) => {
      const from = path.join(folder, `safari-${part}`);
      const file = path.join(from, `safari-${part}.json`);
      if (fs.existsSync(file)) {
        // Sin capturas, si ni siquiera se abrió Safari.
        if (fs.existsSync(path.join(from, 'capturas'))) fs.cpSync(path.join(from, 'capturas'), path.join(out, 'capturas'), { recursive: true });
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      }
      const job = jobs.find((j) => j.name.includes(part));
      if (job && withoutMac(job)) return { name: part, checks: [{ name: 'hay un Mac libre en GitHub', ok: null, detail: `pedido ${TRIES} veces, sin suerte: vuelve a lanzarlo más tarde` }] };
      if (job && job.status !== 'completed') return { name: part, checks: [{ name: 'termina a tiempo', ok: null, detail: `sigue en marcha: ${job.html_url}` }] };
      return { name: part, checks: [{ name: 'termina', ok: false, detail: job?.html_url ?? `no está en la ejecución ${id}` }] };
    });
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

module.exports = { run, TRIES };
