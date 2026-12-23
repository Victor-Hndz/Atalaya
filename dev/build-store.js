#!/usr/bin/env node
'use strict';
// Crea el paquete de Atalaya para Microsoft Store (MSIX) con la carpeta portátil de Windows, que tiene que estar hecha antes. Deja
// dist/store/Atalaya-<versión>-<arquitectura>.msix, sin firmar: lo firma Microsoft al publicarlo. Necesita el SDK de Windows (makeappx y makepri).
//
//   node dev/build-portable.js && node dev/build-store.js [--out dist]
//
// Quién lo publica y con qué nombre está en dev/store/identity.json, con los datos de Partner Center; cómo se prueba, en dev/store/try.ps1.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ALIAS, load } = require('../app/store.js');
const { formats: { forXml } } = require('../app/desktop.js');
const { version } = require('../package.json');
const identity = require('./store/identity.json');

const text = (value) => forXml(value).replaceAll('"', '&quot;');

// La Store se queda con la cuarta parte de la versión, que va siempre a 0, y no admite que la primera sea 0.
function manifestOf({ title, name, publisher, publisherName }, number, arch) {
  if (!/^[1-9]\d*\.\d+\.\d+$/.test(number)) throw new Error(`Microsoft Store no admite la versión ${number}: tiene que ser como 2.1.0`);
  return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap3="http://schemas.microsoft.com/appx/manifest/uap/windows10/3" xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
  xmlns:desktop="http://schemas.microsoft.com/appx/manifest/desktop/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap uap3 uap10 desktop rescap">
  <Identity Name="${text(name)}" Publisher="${text(publisher)}" Version="${number}.0" ProcessorArchitecture="${arch}"/>
  <Properties>
    <DisplayName>${text(title)}</DisplayName>
    <PublisherDisplayName>${text(publisherName)}</PublisherDisplayName>
    <Logo>Assets\\50.png</Logo>
  </Properties>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0"/></Dependencies>
  <Resources><Resource Language="en"/><Resource Language="es"/></Resources>
  <Applications>
    <Application Id="Atalaya" Executable="runtime\\node.exe" uap10:RuntimeBehavior="packagedClassicApp" uap10:TrustLevel="mediumIL" uap10:Parameters="${text(`-e "${load('app/launch.js')}"`)}">
      <uap:VisualElements DisplayName="${text(title)}" Description="Local Kanban board / Tablero Kanban en tu equipo" BackgroundColor="transparent" Square150x150Logo="Assets\\150.png" Square44x44Logo="Assets\\44.png"/>
      <Extensions>
        <uap3:Extension Category="windows.appExecutionAlias" Executable="runtime\\node.exe" EntryPoint="Windows.FullTrustApplication">
          <uap3:AppExecutionAlias><desktop:ExecutionAlias Alias="${ALIAS}"/></uap3:AppExecutionAlias>
        </uap3:Extension>
      </Extensions>
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>
`;
}

// El del SDK más nuevo que haya.
function sdkTool(name) {
  const bin = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin');
  const found = (fs.existsSync(bin) ? fs.readdirSync(bin) : []).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .map((sdk) => path.join(bin, sdk, 'x64', name)).find((file) => fs.existsSync(file));
  if (!found) throw new Error(`No está ${name}: instala el SDK de Windows.`);
  return found;
}

// El índice con el que Windows elige el icono de cada tamaño y tema. Solo mira los iconos: Atalaya lee sus ficheros sin él.
/** @param {string} store @param {string} folder */
function indexIcons(store, folder) {
  const only = path.join(store, 'icons');
  const config = path.join(store, 'icons.xml');
  fs.cpSync(path.join(folder, 'Assets'), path.join(only, 'Assets'), { recursive: true });
  fs.writeFileSync(config, `<?xml version="1.0" encoding="utf-8"?>
<resources targetOsVersion="10.0.0" majorVersion="1">
  <index root="\\" startIndexAt="\\">
    <default><qualifier name="Language" value="en"/><qualifier name="Scale" value="200"/><qualifier name="Contrast" value="standard"/></default>
    <indexer-config type="folder" foldernameAsQualifier="true" filenameAsQualifier="true" qualifierDelimiter="."/>
  </index>
</resources>
`);
  execFileSync(sdkTool('makepri.exe'), ['new', '/o', '/pr', only, '/cf', config, '/mn', path.join(folder, 'AppxManifest.xml'), '/of', path.join(folder, 'resources.pri')], { encoding: 'utf8' });
}

function build(out) {
  const portable = path.join(out, 'Atalaya');
  const store = path.join(out, 'store');
  const folder = path.join(store, 'Atalaya');
  const file = path.join(store, `Atalaya-${version}-${process.arch}.msix`);
  if (!fs.existsSync(path.join(portable, 'runtime', 'node.exe'))) throw new Error(`No está ${portable}: créala antes con node dev/build-portable.js`);
  if (require(path.join(portable, 'package.json')).version !== version) throw new Error(`${portable} es de otra versión: vuelve a crearla`);
  fs.rmSync(store, { recursive: true, force: true });
  // El .cmd y sus instrucciones son de la portátil; .previous, de una portátil que se ha actualizado.
  fs.cpSync(portable, folder, { recursive: true, filter: (from) => path.dirname(from) !== portable || !/\.(cmd|txt)$|^\.previous$/.test(path.basename(from)) });
  fs.cpSync(path.join(__dirname, 'store', 'icons'), path.join(folder, 'Assets'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'AppxManifest.xml'), manifestOf(identity, version, process.arch));
  try {
    indexIcons(store, folder);
    // makeappx comprueba también el manifiesto.
    execFileSync(sdkTool('makeappx.exe'), ['pack', '/o', '/d', folder, '/p', file], { encoding: 'utf8' });
  } catch (e) {
    throw new Error(e.stdout || e.message);
  }
  return file;
}

module.exports = { manifestOf };

if (require.main === module) {
  const args = process.argv.slice(2);
  try {
    const file = build(path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(__dirname, '..', 'dist')));
    console.log(`${file} (${Math.round(fs.statSync(file).size / 1e6)} MB, ${identity.name})`);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
