'use strict';
// Lo que la web hace en la pestaña: el tema, el botón de subir y en qué apartado de la guía estás. Va en la cabecera y detrás del estilo,
// para que la página salga ya con su tema. Sin JavaScript todo se lee igual, con el tema del sistema.
(() => {
  const KEY = 'atalaya.web.theme';
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // El navegador puede tener cerrado su almacén: entonces la elección dura lo que la página.
  let chosen = '';
  try { chosen = localStorage.getItem(KEY) ?? ''; } catch { /* sin almacén */ }
  const isDark = () => (chosen ? chosen === 'dark' : system.matches);

  // Los colores oscuros están una sola vez, en style.css y en los <source>, tras prefers-color-scheme: aquí se encienden o se apagan.
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).flatMap((r) => (r instanceof CSSMediaRule && r.media.mediaText.includes('prefers-color-scheme') ? [r] : []));
  function paint() {
    const media = isDark() ? 'all' : 'not all';
    for (const rule of rules) rule.media.mediaText = media;
    for (const source of document.querySelectorAll('source')) source.media = media;
    root.style.colorScheme = root.dataset.theme = isDark() ? 'dark' : 'light';
    const button = document.getElementById('theme');
    if (!button) return;
    button.title = button.dataset[isDark() ? 'light' : 'dark'] ?? '';
    button.setAttribute('aria-label', button.title);
  }
  function toggle() {
    const next = isDark() ? 'light' : 'dark';
    // Volver al del sistema es volver a seguirlo.
    chosen = next === (system.matches ? 'dark' : 'light') ? '' : next;
    try { if (chosen) localStorage.setItem(KEY, chosen); else localStorage.removeItem(KEY); } catch { /* sin almacén */ }
    // Pulsado dos veces seguidas, el primer fundido se corta: no es un fallo.
    if (document.startViewTransition && !calm.matches) document.startViewTransition(paint).ready.catch(() => {}); else paint();
  }

  // El apartado que se lee es el último cuyo título ha llegado arriba. Al final de la página los últimos ya no pueden llegar: cuenta el
  // que se ha pulsado, si se ve, o el último.
  function follow() {
    root.classList.toggle('at-top', scrollY < 400);
    /** @type {HTMLElement | null} */
    const toc = document.querySelector('.toc');
    if (!toc) return;
    const links = [...toc.querySelectorAll('a')];
    const top = (link) => document.getElementById(link.hash.slice(1))?.getBoundingClientRect().top ?? Infinity;
    const atEnd = scrollY + innerHeight >= root.scrollHeight - 2;
    const asked = links.find((link) => link.hash === location.hash && top(link) >= 0 && top(link) < innerHeight);
    const now = (atEnd && (asked || links[links.length - 1])) || links.findLast((link) => top(link) < 100) || links[0];
    if (now.hasAttribute('aria-current')) return;
    for (const link of links) link.removeAttribute('aria-current');
    now.setAttribute('aria-current', 'location');
    // Si el índice no cabe entero, se mueve él, no la página.
    toc.scrollTop = now.offsetTop - toc.clientHeight / 2;
  }

  root.classList.add('at-top');
  paint();
  system.addEventListener('change', paint);
  // Al girar el móvil el menú puede pasar a estar siempre a la vista: no se queda abierto encima.
  matchMedia('(max-width: 820px)').addEventListener('change', () => document.getElementById('menu')?.hidePopover?.());
  addEventListener('DOMContentLoaded', () => {
    paint();
    document.getElementById('theme')?.addEventListener('click', toggle);
    follow();
  });
  for (const event of ['scroll', 'resize', 'hashchange']) addEventListener(event, follow, { passive: true });
})();
