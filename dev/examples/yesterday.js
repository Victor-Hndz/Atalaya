'use strict';
// Lo que en el tablero de ejemplo depende del día: lo de ayer, para que el resumen tenga qué enseñar (es de otras personas: quien prueba la
// demo no lo puede deshacer), y las fechas de entrega. Vale en Node (dev/sample.js) y en el navegador (web/demo.js).
(() => {
  const { dayOf } = typeof module === 'object' ? require('../../core/rules.js') : /** @type {any} */ (globalThis).AtalayaRules;
  // A cuántos días de hoy vence cada una: una ya venció y otra vence hoy.
  /** @type {Record<string, number>} */
  const DUE = { 'T-11': -2, 'T-6': 0, 'T-2': 6, 'T-1': 40 };
  /** @param {any} board @param {Date} [now] */
  const withDates = (board, now = new Date()) => (board.id !== 'demo-web' ? board : {
    ...board, cards: board.cards.map((c) => (c.id in DUE ? { ...c, due: dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + DUE[c.id])) } : c)),
  });

  /** @type {[id: string, from: string, by: string, hour: number, tool?: string][]} */
  const MOVES = [['T-6', 'todo', 'eva', 10], ['T-4', 'doing', 'luis', 12], ['T-11', '', 'luis', 13], ['T-5', 'review', 'eva', 17, 'Claude Code']];

  /** @param {any} board @param {Date} [now] */
  const yesterdayOf = (board, now = new Date()) => (board.id !== 'demo-web' ? [] : MOVES.map(([id, from, by, hour, tool]) => {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, hour).toISOString();
    const after = { ...board.cards.find((c) => c.id === id), createdAt: at, updatedAt: at, updatedBy: by };
    return { id: `ayer-${id}`, at, by, with: tool, changes: [{ kind: 'card', id, before: from ? { ...after, column: from } : null, after }] };
  }));

  const api = { withDates, yesterdayOf };
  if (typeof module === 'object') module.exports = api;
  else globalThis.AtalayaDays = api;
})();
