#!/usr/bin/env node
'use strict';
// Lo que cuenta cada versión: docs/releases/<versión>.<idioma>.md, con los apartados de SECTIONS. Lo usan la nota de la versión en
// GitHub, la web y la propia página, antes y después de actualizar. Sin él no se publica (.github/workflows/release.yml).
//
//   node app/releases.js     la nota de la versión de package.json, en los dos idiomas; si falta algo, dice qué y sale con 1

const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'docs', 'releases');
const SECTIONS = {
  en: ['What changes', 'What you have to do', 'If you publish extensions'],
  es: ['Qué cambia', 'Qué tienes que hacer', 'Si publicas extensiones'],
};
const END = '<!-- end -->';

const textOf = (version, lang, dir) => {
  const file = path.join(dir, `${version}.${lang}.md`);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r/g, '').trim() : '';
};
const notesOf = (version, dir = DIR) => Object.fromEntries(Object.keys(SECTIONS).map((lang) => [lang, textOf(version, lang, dir)]));

// Las que hay, de la más nueva a la más vieja.
const versions = (dir = DIR) => [...new Set(fs.readdirSync(dir).map((f) => /^(.+)\.(?:es|en)\.md$/.exec(f)?.[1]).filter((v) => v !== undefined))]
  .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));

// Cada apartado tiene que estar y decir algo, aunque sea «Nada». Los enlaces van enteros: uno relativo no lleva a nada en GitHub.
function problemsOf(version, dir = DIR) {
  const notes = notesOf(version, dir);
  return Object.entries(SECTIONS).flatMap(([lang, sections]) => {
    const parts = notes[lang].split(/^## /m).slice(1).map((part) => [part.split('\n')[0].trim(), part.split('\n').slice(1).join('\n').trim()]);
    const links = [...notes[lang].matchAll(/\]\((?!https:\/\/)([^)]*)\)/g)].map(([, link]) => `docs/releases/${version}.${lang}.md: el enlace «${link}» tiene que empezar por https://`);
    return links.concat(sections.filter((title) => !parts.some(([name, body]) => name === title && body)).map((title) => `docs/releases/${version}.${lang}.md: falta «${title}»`));
  });
}

// Las marcas dejan que la página de quien va a actualizar enseñe solo su idioma. GitHub añade detrás la lista de cambios.
const bodyOf = (version, dir = DIR) => `${Object.entries(notesOf(version, dir)).map(([lang, text]) => `<!-- ${lang} -->\n\n${text}`).join('\n\n---\n\n')}\n\n${END}\n`;
function readBody(body) {
  const text = String(body ?? '').slice(0, 40000).replace(/\r/g, '').split(END)[0];
  return Object.fromEntries(Object.keys(SECTIONS).map((lang) => [lang, (text.split(`<!-- ${lang} -->`)[1] ?? '').split('<!-- ')[0].replace(/\n---\s*$/, '').trim()]));
}

module.exports = { notesOf, versions, problemsOf, bodyOf, readBody, SECTIONS };

if (require.main === module) {
  const { version } = require('../package.json');
  const problems = problemsOf(version);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else process.stdout.write(bodyOf(version));
}
