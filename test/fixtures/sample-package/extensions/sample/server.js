'use strict';
// Extensión de prueba: usa todos los ganchos del contrato.
const path = require('node:path');

module.exports = {
  validateCard(card, input, ctx) {
    if (card.ref === 'bad') throw ctx.error('ref cannot be bad');
    if (input.double !== undefined) card.points = Number(input.double) * 2;
  },
  validateEpic(epic, input, ctx) {
    if (epic.code === 'bad') throw ctx.error('code cannot be bad');
  },
  onChange(changes, ctx) {
    for (const change of changes.filter((c) => c.kind === 'card')) {
      const card = ctx.board.cards.find((c) => c.id === change.id);
      if (card?.title === 'boom') throw ctx.error('boom');
      if (card && change.before?.column !== card.column) card.log = [...card.log, card.column];
    }
  },
  onTurnOff(ctx) {
    for (const card of ctx.board.cards) {
      ctx.touch('card', card.id);
      card.log = [...card.log, 'off'];
      if (card.title === 'stuck') throw ctx.error('stuck');
    }
  },
  onCommit(entry, ctx) {
    module.exports.api.commits.push({ board: ctx.board.id, id: entry.id, via: entry.via ?? '' });
  },
  view(ctx) {
    return { prefix: ctx.config.prefix, counter: ctx.data().counter ?? 0, doing: ctx.column('doing')?.id ?? '' };
  },
  routes: {
    'GET counter': (ctx) => ({ counter: ctx.data().counter ?? 0 }),
    'POST counter': (ctx) => {
      ctx.touch('ext:sample');
      ctx.data().counter = (ctx.data().counter ?? 0) + Number(ctx.body.by ?? 1);
      ctx.commit();
      return { counter: ctx.data().counter };
    },
    'POST start/:card': (ctx) => {
      const card = ctx.board.cards.find((c) => c.id === ctx.params.card);
      if (!card) throw ctx.error(`card not found: ${ctx.params.card}`, 404);
      ctx.move(card, ctx.column('doing').id);
      ctx.commit();
      return [201, { card }];
    },
    // Cambio hecho en otro sitio: lo trae la extensión con su autor y su hora.
    'POST foreign/:card': (ctx) => {
      const card = ctx.board.cards.find((c) => c.id === ctx.params.card);
      ctx.set('card', card.id, { ...card, column: ctx.column('doing').id, title: ctx.body.title, updatedBy: 'luis', updatedAt: '2026-01-01T00:00:00.000Z' });
      return { entry: ctx.commit({ foreign: true, by: 'luis' }) };
    },
    'POST note': (ctx) => {
      const file = path.join(ctx.dir, 'note.json');
      ctx.writeJson(file, ctx.body);
      ctx.appendLine(path.join(ctx.dir, 'notes.jsonl'), `${JSON.stringify(ctx.body)}\n`);
      ctx.notify();
      return { file };
    },
  },
  tools: [
    { name: 'sample_counter', description: 'Read the counter.', route: 'GET counter', inputSchema: { type: 'object', properties: {} } },
    { name: 'sample_add', description: 'Add to the counter.', route: 'POST counter', inputSchema: { type: 'object', properties: { by: { type: 'number' } } } },
    { name: 'sample_start', description: 'Move a card to the doing column.', route: 'POST start/:card', inputSchema: { type: 'object', properties: { card: { type: 'string' } }, required: ['card'] } },
  ],
  tasks: [{
    minutes: 60,
    run: async (ctx) => {
      ctx.touch('ext:sample');
      ctx.data().ticks = (ctx.data().ticks ?? 0) + 1;
      ctx.commit();
    },
  }],
  api: { hello: () => 'hello', commits: [] },
};
