'use strict';
// Lo de ayer en el tablero de ejemplo, para que el resumen tenga qué enseñar. Es de otras personas: quien prueba la demo no lo puede
// deshacer. Vale en Node (dev/sample.js) y en el navegador (web/demo.js).
(() => {
  /** @type {[id: string, from: string, by: string, hour: number][]} */
  const MOVES = [['T-6', 'todo', 'eva', 10], ['T-4', 'doing', 'luis', 12], ['T-11', '', 'luis', 13], ['T-5', 'review', 'eva', 17]];

  /** @param {any} board @param {Date} [now] */
  const yesterdayOf = (board, now = new Date()) => (board.id !== 'demo-web' ? [] : MOVES.map(([id, from, by, hour]) => {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, hour).toISOString();
    const after = { ...board.cards.find((c) => c.id === id), createdAt: at, updatedAt: at, updatedBy: by };
    return { id: `ayer-${id}`, at, by, changes: [{ kind: 'card', id, before: from ? { ...after, column: from } : null, after }] };
  }));

  if (typeof module === 'object') module.exports = { yesterdayOf };
  else globalThis.AtalayaYesterday = yesterdayOf;
})();
