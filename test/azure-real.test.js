'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isRead } = require('../dev/azure-real.js');

test('the demo with the real az only lets reads through', () => {
  for (const line of ['version -o json', 'account show --query user.name', 'repos pr list --project A', 'repos pr show --id 1', 'repos pr policy list --id 1', 'boards query --wiql x', 'rest --url https://dev.azure.com/a']) assert.ok(isRead(line.split(' ')), line);
  for (const line of ['repos pr update --id 1', 'repos pr create', 'repos pr policy queue', 'boards work-item update', 'account clear', 'logout', 'rest --method post --url x', 'rest -m delete', 'rest --url x --body {}', 'restx']) assert.ok(!isRead(line.split(' ')), line);
});
