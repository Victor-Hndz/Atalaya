'use strict';
// La ficha de Microsoft Store: los límites de Partner Center y que los dos idiomas digan lo mismo.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LIMITS, LISTINGS, SHOTS, SUBMISSION, sampleBoard } = require('../dev/store/listing.js');
const { manifestOf } = require('../dev/build-store.js');
const identity = require('../dev/store/identity.json');

const store = path.join(__dirname, '..', 'dev', 'store');

test('the listing fits in Partner Center and says the same in both languages', () => {
  const { es, en } = LISTINGS;
  assert.deepEqual([es.features.length, es.terms.length, es.description.split('\n').length], [en.features.length, en.terms.length, en.description.split('\n').length]);
  for (const l of [es, en]) {
    assert.equal(l.name, identity.title);
    assert.ok(l.short.length <= LIMITS.short && l.description.length <= LIMITS.description);
    assert.ok(l.features.length <= LIMITS.features && l.features.every((x) => x.length <= LIMITS.feature));
    assert.ok(l.terms.length <= LIMITS.terms && l.terms.every((x) => x.length <= LIMITS.term));
    assert.doesNotMatch(l.description, /https?:|<\w/, 'no addresses or HTML in the description');
  }
  assert.ok(SUBMISSION.runFullTrust.length <= LIMITS.trust);
  assert.ok(SHOTS.length <= LIMITS.shots && SHOTS.every((s) => [s.es, s.en].every((x) => x && x.length <= LIMITS.caption)));
});

test('the certification notes name the buttons as the page does', () => {
  const page = ['guide.js', 'index.html'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'core', 'page', f), 'utf8')).join('');
  for (const name of ['New card', 'History', 'Guide and help', 'On your computer', 'Close Atalaya']) {
    assert.ok(SUBMISSION.notes.includes(`"${name}"`) && page.includes(`'${name}'`), name);
  }
});

test('the sample board of the pictures is sound in both languages', () => {
  for (const lang of ['es', 'en']) {
    const board = sampleBoard(lang);
    const has = (/** @type {{ id: string }[]} */ list, /** @type {string} */ id) => list.some((x) => x.id === id);
    assert.ok(board.cards.every((c) => has(board.columns, c.column) && has(board.epics, c.epic) && c.title && !c.title.includes(' | ')));
  }
});

test('every icon of the manifest is there in its sizes, with the ones for the light and dark taskbar', () => {
  const icons = fs.readdirSync(path.join(store, 'icons'));
  const named = [...manifestOf(identity, '2.1.0', 'x64').matchAll(/Assets\\(\d+)\.png/g)].map(([, size]) => size);
  assert.deepEqual([...new Set(named)].sort(), ['150', '44', '50']);
  for (const size of named) for (const scale of [100, 200, 400]) assert.ok(icons.includes(`${size}.scale-${scale}.png`));
  for (const size of [16, 24, 32, 48, 256]) for (const form of ['', '_altform-unplated', '_altform-lightunplated']) assert.ok(icons.includes(`44.targetsize-${size}${form}.png`));
});
