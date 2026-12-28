'use strict';
// Volver a pedir lo que GitHub dejó sin empezar al publicar: dev/retry-release.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { retry } = require('../dev/retry-release.js');

const done = { name: 'publish', conclusion: 'success', runner_name: 'GitHub Actions 1', steps: [{}] };
const noMac = { name: 'verify (macos-latest)', conclusion: 'cancelled', runner_name: '', steps: [] };
const skipped = { name: 'verify-origin', conclusion: 'skipped', runner_name: '', steps: [] };

// Un gh que contesta, cada vez que se relanza, con los trabajos siguientes.
function fakeGh(...attempts) {
  let at = 0;
  let asked = 0;
  const gh = (...args) => {
    if (args[1] === 'rerun') { assert.deepEqual(args, ['run', 'rerun', '7', '--failed']); at += 1; asked = 0; return ''; }
    if (args[1].includes('/jobs?')) return JSON.stringify({ jobs: attempts[Math.min(at, attempts.length - 1)] });
    asked += 1;
    return asked < 3 ? 'in_progress' : 'completed';
  };
  return { gh, reruns: () => at };
}

test('what GitHub cancelled without a free Mac is asked for again until there is one; what failed is not repeated', async () => {
  const run = async (attempts, tries = 5) => {
    const fake = fakeGh(...attempts);
    const { ok, said } = await retry('7', { gh: fake.gh, pause: 0, tries });
    return [ok, fake.reruns(), said];
  };
  assert.deepEqual((await run([[done, noMac, skipped], [done, noMac], [done, { ...done, name: noMac.name }]])).slice(0, 2), [true, 2]);
  assert.deepEqual((await run([[done]])).slice(0, 2), [true, 0]);
  const failed = { ...done, name: 'build (macos-latest)', conclusion: 'failure' };
  for (const [bad, times] of [[[[done, noMac, failed]], 0], [[[noMac], [failed]], 1], [[[{ ...failed, conclusion: 'cancelled' }]], 0]]) {
    const [ok, reruns, said] = await run(bad);
    assert.deepEqual([ok, reruns], [false, times]);
    assert.match(said, /no se repite solo: build \(macos-latest\)$/);
  }
  const [ok, reruns, said] = await run([[noMac]], 3);
  assert.deepEqual([ok, reruns], [false, 3]);
  assert.match(said, /3 veces.*verify \(macos-latest\)/);
});
