'use strict';
// Qué toca una extensión o un paquete, mirando su código sin ejecutarlo: si ejecuta programas, sale a internet o lee y escribe ficheros, qué
// declara de eso en su extension.json («programs» y «touches») y qué hace sin declararlo. Es una pista para quien instala y para quien revisa,
// no una garantía: quien quiera esconder algo puede, y una extensión tiene los permisos de la persona.

const fs = require('node:fs');
const path = require('node:path');
const { isBuiltin } = require('node:module');
const { filesIn } = require('./sign.js');

const ATALAYA = path.join(__dirname, '..');
const NETWORK = ['http', 'https', 'http2', 'net', 'tls', 'dgram', 'dns', 'dns/promises'];
const FILES = ['fs', 'fs/promises', 'sqlite'];
// Con estos se puede cargar o ejecutar código que aquí no se ve.
const OPAQUE = ['vm', 'module', 'worker_threads', 'inspector', 'inspector/promises', 'repl'];

const LOADS = /\brequire\s*\(\s*(['"`])([\w@./:-]+)\1\s*\)|\bimport\s*\(\s*(['"`])([\w@./:-]+)\3\s*\)|\bfrom\s*(['"])([\w@./:-]+)\5|^[ \t]*import\s*(['"])([\w@./:-]+)\7/gm;
const HIDES = [
  /\b(?:require|import)\s*\(\s*(?!(['"`])[\w@./:-]+\1\s*\))/, /[=(,?:]\s*require\s*[;,)]/, /\b(?:eval|Function)\s*\(/,
  /\b(?:getBuiltinModule|createRequire|dlopen|mainModule)\b/, /\bprocess\s*\.\s*binding\b/, /\b(?:globalThis|global|process|module|require)\s*\[/,
];
const FETCH = /(?<![.\w'"`])fetch\b(?!\s*['"`:])|\b(?:globalThis|global|window|self)\s*\.\s*fetch\b|\bnew\s+(?:WebSocket|EventSource|XMLHttpRequest)\b|\bsendBeacon\b/;
const RUNS = /(?:\b(?:execFile|spawn|fork)(?:Sync)?|(?<![.\w])exec(?:Sync)?)\s*\(\s*['"`]([\w./\\:-]+)/g;
const SITES = /\bhttps?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;

const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
// Lo que dice el manifiesto de otra persona se enseña: solo textos, cortos y pocos.
const texts = (value) => (Array.isArray(value) ? value : []).filter((x) => typeof x === 'string' && x.trim()).slice(0, 20).map((x) => x.trim().slice(0, 80));
const programOf = (command) => String(command.split(/[\\/]/).at(-1)).toLowerCase().replace(/\.exe$/, '');

/**
 * server y page: si lleva código en Atalaya o en la página. De programs, sites y folders, si no son null: what, lo que declara, y undeclared, lo
 * que hace sin declararlo ('' cuando no se sabe qué). hidden: los ficheros con código que no se puede seguir.
 * @param {string} dir
 */
function touchesOf(dir) {
  const files = filesIn(dir);
  const manifests = files.filter((name) => /^(?:extensions\/[^/]+\/)?extension\.json$/.test(name)).map((name) => read(path.join(dir, name))).filter(Boolean);
  const declared = {
    programs: [...new Set(manifests.flatMap((m) => [...texts(m.programs), ...texts(m.touches?.programs)]))],
    sites: [...new Set(manifests.flatMap((m) => texts(m.touches?.sites)))],
    folders: manifests.map((m) => m.touches?.folders).filter((x) => typeof x?.en === 'string' && x.en.trim()).map(({ es, en }) => ({ es: String(es ?? en).slice(0, 200), en: en.slice(0, 200) })),
  };
  const used = { programs: new Set(), sites: new Set(), folders: new Set() };
  const hidden = [];
  // Los tests no se cargan nunca; si algo carga uno, cuenta como código que no se ve.
  const code = files.filter((name) => /\.[cm]?js$/.test(name) && !/\.test\.[cm]?js$|(?:^|\/)test\//.test(name));
  const known = new Set([...code, ...files.filter((name) => name.endsWith('.json'))]);
  for (const name of code) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    let opaque = HIDES.some((sign) => sign.test(text));
    let network = FETCH.test(text);
    for (const m of text.matchAll(LOADS)) {
      const id = m[2] ?? m[4] ?? m[6] ?? m[8];
      const base = id.replace(/^node:/, '');
      if (base === 'child_process' || base === 'cluster') {
        const names = [...text.matchAll(RUNS)].map((x) => programOf(x[1]));
        for (const x of names.length ? names : ['']) used.programs.add(x);
      } else if (NETWORK.includes(base)) network = true;
      else if (FILES.includes(base)) used.folders.add('');
      else if (OPAQUE.includes(base)) opaque = true;
      else if (id.startsWith('.')) {
        const at = path.posix.join(path.posix.dirname(name), id);
        const own = [at, `${at}.js`, `${at}.json`, `${at}/index.js`].some((x) => known.has(x));
        // Las de Atalaya usan código de la propia aplicación.
        const ours = [dir, path.resolve(dir, at)].every((x) => !path.relative(ATALAYA, x).startsWith('..') && !path.isAbsolute(path.relative(ATALAYA, x)));
        if (!own && !(ours && at.startsWith('../'))) opaque = true;
      } else if (!isBuiltin(id)) opaque = true;
    }
    if (network) {
      const sites = [...text.matchAll(SITES)].map((x) => x[1].toLowerCase()).filter((x) => x !== '127.0.0.1');
      for (const x of sites.length ? sites : ['']) used.sites.add(x);
    }
    if (opaque) hidden.push(name);
  }
  // Un nombre sin decir ('') solo se avisa si tampoco se declara ninguno.
  const part = (kind, isDeclared) => {
    const what = declared[kind];
    const undeclared = [...used[kind]].filter((x) => (x ? !isDeclared(x) : !what.length)).sort();
    return what.length || used[kind].size ? { what, undeclared } : null;
  };
  const programs = declared.programs.map(programOf);
  return {
    server: code.some((name) => /(?:^|\/)server\.js$/.test(name)), page: code.some((name) => /(?:^|\/)page\.js$/.test(name)),
    programs: part('programs', (x) => programs.includes(x)),
    sites: part('sites', (x) => declared.sites.some((site) => x === site.toLowerCase() || x.endsWith(`.${site.toLowerCase()}`))),
    folders: part('folders', () => false),
    hidden,
  };
}

module.exports = { touchesOf };
