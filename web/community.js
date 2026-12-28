#!/usr/bin/env node
'use strict';
// El catálogo de extensiones y paquetes de otras personas (community.json, lo enseña la web). Cada uno entra con una pull request que
// revisa una persona, y apunta a un commit concreto: lo que se ha revisado es lo que se instala.
//
//   node web/community.js add <dirección en GitHub>   lo apunta, o pone al día el que ya estaba, con su último commit
//   node web/community.js                             descarga cada uno en su commit y comprueba que cumple (lo hace la CI)
//
// No ejecuta nada de lo que descarga.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInstaller } = require('../app/install.js');
const { filesIn } = require('../app/sign.js');
const { bundled, LANGS, USES } = require('./build.js');

const LIST = path.join(__dirname, 'community.json');
const KEPT = ['name', 'version', 'author', 'license', 'atalaya', 'uses', 'roles', 'requires', 'programs', 'about'];
// La guía entera va en la ficha, y cada Atalaya que instala algo se descarga el catálogo. La más larga de las de casa tiene unos 1700 caracteres.
const HOW_CHARS = 5000;

// Cómo se usa una extensión: how.<idioma>.md, junto a su extension.json.
const howOf = (folder) => Object.fromEntries(Object.keys(LANGS).map((lang) => [lang, path.join(folder, `how.${lang}.md`)]).filter(([, file]) => fs.existsSync(file)).map(([lang, file]) => [lang, fs.readFileSync(file, 'utf8')]));

// Lo que se puede comprobar sin una persona: que se explique en los dos idiomas, que diga de quién es y que se pueda leer entero.
function problemsOf({ manifest, ready, origin, touches }) {
  const problems = [];
  const text = (value) => typeof value === 'string' && value.trim();
  for (const lang of ['es', 'en']) for (const part of ['title', 'text']) if (!text(manifest.about?.[lang]?.[part])) problems.push(`about.${lang}.${part} is missing`);
  for (const key of ['version', 'author', 'license']) if (!text(manifest[key])) problems.push(`${key} is missing`);
  if (!/^((>=|<=|>|<|=)?\d+(\.\d+){0,2}( |$))+$/.test(manifest.atalaya ?? '')) problems.push('atalaya must say which versions it works with, such as >=2.1.0');
  if (!Array.isArray(manifest.uses ?? []) || (manifest.uses ?? []).some((use) => !USES.includes(use))) problems.push(`uses can only have: ${USES.join(', ')}`);
  if (manifest.deprecated) problems.push('it is deprecated');
  if (bundled().includes(manifest.name)) problems.push('Atalaya already has an extension with that name');
  if (origin.private) problems.push('its repository is not public');
  // Lo que hace y no declara, o no se puede seguir, tampoco lo puede contar su ficha.
  for (const [kind, text] of [['programs', 'runs programs'], ['sites', 'connects to the internet'], ['folders', 'reads or writes files']]) if (touches[kind]?.undeclared.length) problems.push(`it ${text} and extension.json does not say so: ${touches[kind].undeclared.filter(Boolean).join(', ') || 'say which in "touches"'}`);
  for (const name of touches.hidden) problems.push(`${name}: code that cannot be followed without running it`);
  for (const name of filesIn(ready)) {
    const file = path.join(ready, name);
    if (/(^|\/)extension\.json$/.test(name)) {
      const how = howOf(path.dirname(file));
      for (const lang of Object.keys(LANGS)) {
        const guide = name.replace('extension.json', `how.${lang}.md`);
        if (!text(how[lang])) problems.push(`${guide} is missing: how it is used`);
        else if (how[lang].length > HOW_CHARS) problems.push(`${guide} has ${how[lang].length} characters: at most ${HOW_CHARS}`);
      }
    }
    if (/(^|\/)node_modules\//.test(name)) { problems.push('it has node_modules: an extension has no dependencies'); break; }
    if (/\.(node|exe|dll|so|dylib|wasm|sh|bat|cmd|ps1)$/i.test(name)) problems.push(`${name}: a program that cannot be reviewed`);
    if (!/\.[cm]?js$/.test(name)) continue;
    if (fs.readFileSync(file, 'utf8').split('\n').some((line) => line.length > 1000)) problems.push(`${name}: lines too long to be reviewed (is it minified?)`);
    const { status, stderr } = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (status) problems.push(`${name}: ${stderr.trim().split('\n').at(-3) ?? 'it does not compile'}`);
  }
  return problems;
}

async function look(installer, source, commit) {
  const found = await installer.download(source, commit);
  const { manifest, origin, kind, touches } = found;
  const folder = /\/tree\/[^/]+(\/.+)$/.exec(origin.source)?.[1] ?? '';
  const entry = { kind, source: `https://github.com/${origin.repo}/tree/${origin.commit}${folder}`, ...(origin.key && { key: origin.key }), ...Object.fromEntries(KEPT.filter((k) => manifest[k] !== undefined).map((k) => [k, manifest[k]])), ...(kind === 'extension' && { how: howOf(found.ready) }), touches };
  return { entry, problems: problemsOf(found) };
}

// request se cambia en los tests.
/** @param {string[]} args @param {{ request?: typeof fetch, list?: string }} [options] */
async function community(args, { request, list = LIST } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaya-community-'));
  const installer = createInstaller({ dataDir, ...(request && { request }), gh: () => Promise.reject(new Error('only public ones')) });
  const entries = JSON.parse(fs.readFileSync(list, 'utf8'));
  const failed = [];
  try {
    if (args[0] === 'add') {
      const { entry, problems } = await look(installer, args[1]);
      failed.push(...problems.map((p) => `${entry.name}: ${p}`));
      const before = entries.find((e) => e.name === entry.name);
      if (before?.key && before.key !== entry.key) failed.push(`${entry.name}: the version in the catalog was signed with another key`);
      if (!failed.length) fs.writeFileSync(list, `${JSON.stringify([...entries.filter((e) => e !== before), entry].sort((a, b) => a.name.localeCompare(b.name)), null, 2)}\n`);
      return failed;
    }
    for (const kept of entries) {
      const commit = /\/tree\/([0-9a-f]{40})(\/|$)/.exec(kept.source)?.[1];
      if (!commit) { failed.push(`${kept.name}: its address must have the commit that was reviewed`); continue; }
      const { entry, problems } = await look(installer, kept.source, commit).catch((e) => ({ entry: kept, problems: [e.message] }));
      if (JSON.stringify(entry) !== JSON.stringify(kept)) problems.push('community.json does not say the same as its files: run node web/community.js add');
      failed.push(...problems.map((p) => `${kept.name}: ${p}`));
    }
    if (new Set(entries.map((e) => e.name)).size < entries.length) failed.push('there are two with the same name');
    return failed;
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

module.exports = { community };

if (require.main === module) {
  community(process.argv.slice(2)).then((failed) => {
    console.log(failed.length ? failed.join('\n') : 'Todo bien.');
    process.exitCode = failed.length ? 1 : 0;
  }, (e) => { console.error(e.message); process.exitCode = 1; });
}
