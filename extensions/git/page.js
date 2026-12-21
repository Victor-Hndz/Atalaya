'use strict';
// Proyecto y rama en los filtros y en la copia corta (insignias quiet: no van en la cara de la tarjeta); el detalle los edita con
// los campos genéricos de la página.
(() => {
  const TEXTS = {
    es: { project: 'Proyecto', branch: 'Rama', anyProject: 'Proyecto: todos', anyBranch: 'Rama: todas' },
    en: { project: 'Project', branch: 'Branch', anyProject: 'Project: all', anyBranch: 'Branch: all' },
  };
  const tx = (ctx, key) => TEXTS[ctx.lang]?.[key] ?? TEXTS.en[key];
  const values = (ctx, field) => [...new Set(ctx.board.cards.map((c) => c[field]).filter(Boolean))].sort().map((v) => [v, v]);

  Atalaya.register('git', {
    badges: (card, ctx) => [
      card.project && { text: card.project, title: tx(ctx, 'project'), quiet: true },
      card.branch && { text: `⎇ ${card.branch}`, title: tx(ctx, 'branch'), quiet: true },
    ].filter(Boolean),
    filters: (ctx) => [
      { id: 'project', label: tx(ctx, 'anyProject'), options: values(ctx, 'project'), match: (card, v) => card.project === v },
      { id: 'branch', label: tx(ctx, 'anyBranch'), options: values(ctx, 'branch'), match: (card, v) => card.branch === v },
    ],
  });
})();
