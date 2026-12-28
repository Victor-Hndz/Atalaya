#!/usr/bin/env node
'use strict';
// Firma de extensiones y paquetes. La firma dice quién publica, no que sea bueno: Atalaya recuerda la clave de la primera vez y avisa
// si la siguiente versión la publica otra persona. Es opcional y la hace quien publica, antes de subir o repartir cada versión:
//
//   node app/sign.js <carpeta de la extensión o del paquete>
//
// La clave (Ed25519) se crea la primera vez en ~/.atalaya/signing-key.pem, protegida con la cuenta del sistema (protect.js, que también saca
// una copia), y no sale de ahí; la firma queda en atalaya-signature.json.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVault } = require('./protect.js');

const SIGNATURE = 'atalaya-signature.json';

// Los ficheros de una carpeta, en orden y con «/», sin enlaces (podrían señalar fuera) ni lo oculto (.git).
function filesIn(dir, base = '') {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).filter((d) => !d.name.startsWith('.')).flatMap((d) => {
    const name = base ? `${base}/${d.name}` : d.name;
    return d.isDirectory() ? filesIn(dir, name) : d.isFile() ? [name] : [];
  }).sort();
}

// La huella de una carpeta. read cambia lo que se lee de cada fichero.
function fingerprint(dir, files = filesIn(dir), read = (data) => data) {
  const hash = crypto.createHash('sha256');
  for (const name of files) {
    // Con un salto de línea en el nombre, dos carpetas distintas darían la misma huella.
    if (name.includes('\n')) throw Object.assign(new Error('a file has a line break in its name'), { status: 400 });
    const data = read(fs.readFileSync(path.join(dir, name)));
    hash.update(`${name}\n${data.length}\n`).update(data);
  }
  return hash.digest('hex');
}

// Lo que se firma: todos los ficheros menos la propia firma. Git cambia los finales de línea según el equipo, así que no cuentan.
const signed = (dir) => Buffer.from(`atalaya-extension 1 ${fingerprint(dir, filesIn(dir).filter((name) => name !== SIGNATURE), (data) => Buffer.from(data.toString('latin1').replaceAll('\r\n', '\n'), 'latin1'))}`);
const idOf = (publicKey) => crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');

// La huella de la clave que firma una carpeta; '' si no va firmada. Una firma que no es de esos ficheros es un error.
function signerOf(dir) {
  const file = path.join(dir, SIGNATURE);
  if (!fs.existsSync(file)) return '';
  try {
    const { key, signature } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const publicKey = crypto.createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' });
    if (publicKey.asymmetricKeyType === 'ed25519' && crypto.verify(null, signed(dir), publicKey, Buffer.from(signature, 'base64'))) return idOf(publicKey);
  } catch { /* se avisa abajo */ }
  throw Object.assign(new Error('its signature does not match its files: someone changed them after signing, or it was not signed again'), { status: 409 });
}

// Una clave que no se puede abrir es un error: con otra nueva, la siguiente versión parecería de otra persona.
function sign(dir, keyFile, vault = createVault(path.dirname(keyFile), { store: null })) {
  if (!fs.existsSync(keyFile)) vault.write(keyFile, String(crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' })));
  const privateKey = crypto.createPrivateKey(vault.read(keyFile));
  const publicKey = crypto.createPublicKey(privateKey);
  const content = { key: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), signature: crypto.sign(null, signed(dir), privateKey).toString('base64') };
  fs.writeFileSync(path.join(dir, SIGNATURE), `${JSON.stringify(content, null, 2)}\n`);
  return idOf(publicKey);
}

module.exports = { filesIn, fingerprint, sign, signerOf, SIGNATURE };

if (require.main === module) {
  const dir = path.resolve(process.argv[2] ?? '');
  const keyFile = path.join(os.homedir(), '.atalaya', 'signing-key.pem');
  if (!['extension.json', 'atalaya-package.json'].some((name) => fs.existsSync(path.join(dir, name)))) {
    console.error('Uso / Usage: node app/sign.js <carpeta de la extensión o del paquete / folder of the extension or package>');
    process.exit(1);
  }
  const fresh = !fs.existsSync(keyFile);
  try {
    console.log(`${path.join(dir, SIGNATURE)}\nClave / Key: ${sign(dir, keyFile, createVault(path.dirname(keyFile))).slice(0, 16)}`);
  } catch (e) {
    console.error(`${e.message}\nSi tienes una copia de la clave, ponla en ${keyFile}. / If you have a copy of the key, put it in ${keyFile}.`);
    process.exit(1);
  }
  if (fresh) console.log(`Guarda una copia de la clave con «node app/protect.js <carpeta nueva>»: sin ella, en otro equipo o al reinstalar este, tus próximas versiones parecerán de otra persona. No la compartas.\nKeep a copy of the key with "node app/protect.js <new folder>": without it, on another computer or after reinstalling this one, your next versions will look like someone else's. Do not share it.`);
}
