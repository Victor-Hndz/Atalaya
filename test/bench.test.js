'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { worse } = require('../dev/bench.js');
const saved = require('../web/benchmarks.json');

test('the bench complains only about what is much slower, on the same kind of computer', () => {
  const change = (/** @type {(b: typeof saved) => void} */ edit) => { const b = structuredClone(saved); edit(b); return b; };
  assert.deepEqual(worse(saved, saved), []);
  assert.deepEqual(worse(saved, change((b) => { b.sizes[0].save *= 3; b.start *= 1.2; })), [], 'a few ms, or a little, is noise');
  assert.match(worse(saved, change((b) => { b.sizes[1].open *= 2; }))?.join() ?? '', /^abrir, 500 tarjetas/);
  assert.equal(worse(saved, change((b) => { b.cpu = 'Otro'; })), null, 'another computer does not count');
  assert.equal(worse(saved, change((b) => { b.node = '99.0.0'; })), null);
  assert.equal(worse(null, saved), null);
});
