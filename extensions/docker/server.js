'use strict';
// El panel de los entornos en Docker: lo que hace cada orden está en app/docker.js, que también usa el lanzador.

const path = require('node:path');
const { createEnvironments, VERSION } = require('../../app/docker.js');

const of = (ctx) => createEnvironments({ lang: ctx.lang, ...ctx.services.docker });
const act = (name) => async (ctx) => { await of(ctx)[name](ctx.params.id); return {}; };

/** @type {import('../atalaya').ExtensionServer} */
module.exports = {
  routes: {
    // inside: este servidor ya es uno de los entornos, y desde dentro no se llega a Docker.
    'GET environments': async (ctx) => {
      const base = { version: VERSION, inside: Boolean(process.env.ATALAYA_CONTAINER), problem: '', environments: [] };
      if (base.inside) return base;
      try { return { ...base, environments: await of(ctx).list() }; } catch (e) { return { ...base, problem: e.message }; }
    },
    'POST environments': async (ctx) => {
      const { name, test } = ctx.body;
      if (typeof name !== 'string' || !name) throw ctx.error('name is required');
      return of(ctx).create({ name, test: test === true });
    },
    'DELETE environments/:id': act('remove'),
    'POST environments/:id/start': act('start'),
    'POST environments/:id/stop': act('stop'),
    'POST environments/:id/link': async (ctx) => ({ url: await of(ctx).link(ctx.params.id) }),
    'POST environments/:id/update': act('update'),
    'POST environments/:id/empty': act('empty'),
    'POST environments/:id/backup': async (ctx) => ({ path: await of(ctx).backup(ctx.params.id, path.join(ctx.dir, 'backups', `${ctx.params.id}-${ctx.now().toISOString().replace(/\D/g, '').slice(0, 14)}`)) }),
    'POST environments/:id/board': (ctx) => of(ctx).sendBoard(ctx.params.id, String(ctx.body.content ?? ''), ctx.lang),
    'GET environments/:id/board': async (ctx) => ({ content: await of(ctx).boardOf(ctx.params.id, String(ctx.query.board ?? '')) }),
  },
};
