'use strict';
// El informe de las pruebas previas: lo que no se ha probado nunca puede pasar por bueno.

const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stateOf, report, LANES } = require('../dev/prerelease.js');
const { verdict, changesOf, only, strayed } = require('../dev/prerelease/ai.js');

const result = (...oks) => ({ mark: 'abc', seconds: 1, groups: [{ name: 'g', checks: oks.map((ok) => ({ name: 'algo', ok, detail: ok ? '' : '<b>roto</b>' })) }] });
const all = (value) => Object.fromEntries(Object.keys(LANES).map((id) => [id, value]));

test('a lane is good only when everything in it was tried and passed', () => {
  assert.deepEqual([null, result(), result(null), result(true), result(true, null), result(null, false, true)].map(stateOf), ['none', 'none', 'none', 'ok', 'part', 'bad']);
});

test('the report says what failed and what is missing before anything good', () => {
  assert.match(report(all(result(true)), 'abc', []), /Sin fallos en todos los carriles/);
  assert.match(report({ ...all(result(true)), webkit: result(true, null) }, 'abc', []), /algo no se ha podido probar/);
  assert.match(report({ ...all(result(true)), webkit: null }, 'abc', []), /faltan 1 carriles.*--only webkit/s);
  const bad = report({ ...all(null), linux: result(false) }, 'abc', []);
  assert.match(bad, /Hay fallos en 1 de/);
  assert.ok(bad.includes('&lt;b&gt;roto') && !bad.includes('<b>roto'), 'what a check says is text');
});

test('an AI passes a task with two good tries, and what could not be tried decides nothing', () => {
  assert.deepEqual([[true, true], [true, false, true], [false, true, false], [true, false], [true, null, null], [null, null]].map(verdict), [true, true, false, null, null, null]);
});

test('what an AI changed without being asked shows, also in another board', () => {
  const board = (...cards) => ({ title: 'a', columns: [], catalogs: {}, epics: [], cards });
  const before = { a: board({ id: 'T-1', title: 'uno', order: 1, version: 1 }, { id: 'T-2', title: 'dos' }), b: board({ id: 'T-1', title: 'otra' }) };
  const after = { a: board({ id: 'T-1', title: 'uno', order: 5, version: 2, priority: 'high' }, { id: 'T-3', title: 'tres' }), b: board({ id: 'T-1', title: 'cambiada' }) };
  const change = changesOf(before, after);
  assert.deepEqual(change, { 'a T-1': ['priority'], 'a T-2': ['borrada'], 'b T-1': ['title'], 'a T-3': ['nueva'] });
  assert.equal(only({ 'a T-1': ['priority'] }, { 'a T-1': ['priority'] }), false);
  assert.match(String(only(change, { 'a T-1': ['priority'] })), /a T-2 \(borrada\), b T-1 \(title\), a T-3 \(nueva\)/);
});

test('what spends the plan of the user only runs when it is named', () => {
  assert.deepEqual(Object.keys(LANES).filter((id) => LANES[id].asked), ['claude', 'copilot', 'antigravity', 'codex']);
});

test('an AI that cannot be stopped from reading other folders is caught when it does', () => {
  const tool = (name, parameters) => ({ step_update: { tool_info: { name, parameters } } });
  const notes = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'mcp', 'atalaya');
  assert.deepEqual([{ event: 'init' }, tool('call_mcp_tool', {}), tool('read_file', { Path: path.join(notes, 'get_card.json') })].map(strayed), [undefined, undefined, undefined]);
  for (const bad of [tool('run_command', { CommandLine: 'whoami' }), tool('read_file', { Path: path.join(os.homedir(), '.atalaya', 'config.json') }), tool('read_file', { Path: path.join(notes, '..', '..', 'x') })]) assert.match(String(strayed(bad)), /fuera de Atalaya/);
});
