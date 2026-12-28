'use strict';
// La demo de la web (<idioma>/demo/): la misma página de Atalaya sin ningún servidor detrás. Las reglas son las de siempre
// (core/rules.js y core/boards.js); lo que la página pide a /api se contesta aquí, con los tableros de ejemplo (dev/examples) en la
// memoria de la pestaña: no sale nada de ella, y al recargar se empieza de nuevo. web/build.js la monta y pone los datos de la versión.
(() => {
  const { lang, version, homepage, repository, bugs } = /** @type {Record<string, string>} */ (/** @type {HTMLElement} */ (document.currentScript).dataset);
  const { AtalayaBoards, AtalayaExamples, AtalayaDays } = /** @type {any} */ (globalThis);
  const examples = AtalayaExamples.map((board) => AtalayaDays.withDates(board));
  // Las preferencias de una visita anterior nombran tableros que ya no son los de ahora.
  localStorage.removeItem('atalaya.prefs');

  /** @type {Map<string, any[]>} */
  const histories = new Map(examples.map((board) => [board.id, AtalayaDays.yesterdayOf(board)]));
  /** @type {Set<Events>} */
  const pages = new Set();
  const core = AtalayaBoards.createBoards({
    list: examples,
    user: { id: 'demo', name: lang === 'es' ? 'Demo Usuaria' : 'Demo User', color: '#2f6fde' },
    prefs: { welcomed: true, lang },
    // Los tableros ya están en memoria: solo hay que llevar su historial.
    store: {
      save: ({ id }, entry) => { if (entry) histories.set(id, [...(histories.get(id) ?? []), structuredClone(entry)]); },
      saveUser() {}, savePrefs() {},
      history: (id) => histories.get(id) ?? [],
      remove: (id) => { histories.delete(id); },
    },
    notify: (board) => { for (const page of pages) setTimeout(() => page.onmessage?.({ data: JSON.stringify({ board }) })); },
  });

  // Lo que en Atalaya sale del equipo. Sin extensiones: las suyas leen programas y carpetas que aquí no hay.
  const FIXED = {
    app: { name: 'atalaya', version, homepage, repository, bugs, canStop: false, environment: { name: 'demo', demo: true }, update: '' },
    extensions: { extensions: [], broken: [] },
    packages: { packages: [], broken: [] },
  };

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(String(input), location.href);
    if (!url.pathname.startsWith('/api/')) return realFetch(input, options);
    const parts = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
    const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    try {
      const fixed = FIXED[parts.join('/')];
      if (fixed) return answer(200, fixed);
      const [status, body] = core.handle(options.method ?? 'GET', parts, url.searchParams, JSON.parse(String(options.body ?? '{}')));
      return answer(status, body);
    } catch (e) {
      if (!e.status) console.error(e);
      return answer(e.status ?? 500, { error: e.message, ...e.extra });
    }
  };

  // Los avisos de cambios, que en Atalaya llegan por /api/events. Cada pestaña tiene sus propios tableros: no los comparten.
  globalThis.SharedWorker = /** @type {any} */ (undefined);
  class Events {
    constructor() {
      /** @type {((event: { data: string }) => void) | null} */
      this.onmessage = null;
      /** @type {(() => void) | null} */
      this.onopen = null;
      pages.add(this);
      setTimeout(() => this.onopen?.());
    }

    addEventListener() {}
  }
  globalThis.EventSource = /** @type {any} */ (Events);
})();
