'use strict';
// Los avisos en vivo del servidor (GET /api/events), con una sola conexión para todas las pestañas. El navegador solo deja seis a la vez con
// la misma dirección, y esta no se cierra nunca: con una por pestaña, a la sexta ninguna podía ya leer ni guardar. Este fichero es un script
// de la página y también el SharedWorker que escucha por todas. Dice 'open', 'lost', 'board' (ha cambiado un tablero) o 'app' (hay versión
// nueva), y eso no se cambia: al actualizar, el de la versión anterior puede seguir en marcha con las páginas ya nuevas.
(() => {
  /** @param {string} query @param {(what: string) => void} tell */
  const listen = (query, tell) => {
    const source = new EventSource(`/api/events${query}`);
    source.onopen = () => tell('open');
    source.onmessage = () => tell('board');
    source.addEventListener('app', () => tell('app'));
    source.onerror = () => {
      tell('lost');
      // El navegador vuelve a probar solo si se corta. Si contesta otra cosa, o en Firefox si no hay nadie, lo deja.
      if (source.readyState === EventSource.CLOSED) setTimeout(() => listen(query, tell), 5000);
    };
  };

  if ('SharedWorkerGlobalScope' in globalThis) {
    /** @type {Set<MessagePort>} */
    const pages = new Set();
    let state = '';
    addEventListener('connect', (e) => {
      const [page] = /** @type {MessageEvent} */ (e).ports;
      pages.add(page);
      page.addEventListener('close', () => pages.delete(page));
      // La que llega con la conexión ya abierta no la ha visto abrirse.
      if (state) page.postMessage(state);
    });
    return listen(location.search, (what) => {
      if (what === 'open' || what === 'lost') state = what;
      for (const page of pages) page.postMessage(what);
    });
  }

  // En la página: que ha cambiado un tablero llega al onmessage de lo que devuelve; lo demás, a tell. Sin SharedWorker (la demo de la web,
  // Chrome en Android) o si no arranca, escucha cada pestaña por su cuenta.
  /** @param {string} query @param {(what: string) => void} tell */
  const openEvents = (query, tell) => {
    const events = { onmessage: /** @type {(() => void) | null} */ (null) };
    /** @param {string} what */
    const hear = (what) => (what === 'board' ? events.onmessage?.() : tell(what));
    const alone = () => listen(query, hear);
    const worker = globalThis.SharedWorker && new SharedWorker(`/events.js${query}`);
    if (worker) {
      worker.port.onmessage = ({ data }) => hear(data);
      worker.onerror = alone;
    } else alone();
    return events;
  };
  Object.assign(globalThis, { openEvents });
})();
