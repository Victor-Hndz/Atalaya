'use strict';
// El informe de las pruebas previas: lo que no se ha probado nunca puede pasar por bueno.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stateOf, report, LANES } = require('../dev/prerelease.js');

const result = (...oks) => ({ mark: 'abc', seconds: 1, groups: [{ name: 'g', checks: oks.map((ok) => ({ name: 'algo', ok, detail: ok ? '' : '<b>roto</b>' })) }] });
const all = (value) => Object.fromEntries(Object.keys(LANES).map((id) => [id, value]));

test('a lane is good only when everything in it was tried and passed', () => {
  assert.deepEqual([null, result(), result(true), result(true, null), result(null, false, true)].map(stateOf), ['none', 'none', 'ok', 'part', 'bad']);
});

test('the report says what failed and what is missing before anything good', () => {
  assert.match(report(all(result(true)), 'abc', []), /Sin fallos en todos los carriles/);
  assert.match(report({ ...all(result(true)), webkit: result(true, null) }, 'abc', []), /algo no se ha podido probar/);
  assert.match(report({ ...all(result(true)), webkit: null }, 'abc', []), /faltan 1 carriles.*--only webkit/s);
  const bad = report({ ...all(null), linux: result(false) }, 'abc', []);
  assert.match(bad, /Hay fallos en 1 de/);
  assert.ok(bad.includes('&lt;b&gt;roto') && !bad.includes('<b>roto'), 'what a check says is text');
});
