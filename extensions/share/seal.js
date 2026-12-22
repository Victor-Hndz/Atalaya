'use strict';
// Cifrado de lo que va a la carpeta compartida: AES-256-GCM con una clave por tablero, que solo viaja en la invitación. Quien vea la
// carpeta sin la clave (el servicio que sincroniza, un administrador, alguien con acceso de más) no puede leer nada ni escribir algo
// que los demás acepten. Qué protege y qué no: docs/ia/sharing.md.

const crypto = require('node:crypto');

const FORMAT = 2;
const CODE = /atalaya:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):([\w-]{43})(?![\w-])/;

const newKey = () => crypto.randomBytes(32).toString('base64url');
const codeOf = (id, key) => `atalaya:${id}:${key}`;
// El código, venga solo o dentro de la invitación entera.
function readCode(text) {
  const [, id, key] = CODE.exec(String(text ?? '')) ?? [];
  return id ? { id, key } : null;
}

// what (journal, presence, share) y el id del tablero van atados a cada pieza: no vale en otro sitio.
function boxOf(id, key) {
  const secret = Buffer.from(key, 'base64url');
  const bind = (what) => Buffer.from(`${id}/${what}`);
  return {
    seal(what, value) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', secret, iv).setAAD(bind(what));
      const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return { v: FORMAT, box: Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64') };
    },
    open(what, sealed) {
      const raw = Buffer.from(sealed.box, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', secret, raw.subarray(0, 12), { authTagLength: 16 }).setAAD(bind(what)).setAuthTag(raw.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
    },
    // El nombre de este equipo en los diarios: siempre el mismo, sin decir de quién es ni cómo se llama.
    node: (user, host) => crypto.createHmac('sha256', secret).update(`${user}\n${host}`).digest('hex').slice(0, 16),
  };
}

// Los tableros compartidos con versiones anteriores siguen sin cifrar.
const PLAIN = {
  seal: (what, value) => value,
  open: (what, value) => value,
  node: (user, host) => `${user}-${host}`.toLowerCase().replace(/[^a-z0-9._-]+/g, '-'),
};

module.exports = { FORMAT, PLAIN, newKey, codeOf, readCode, boxOf };
