'use strict';
Atalaya.register('sample', {
  badges: (card) => (card.ref ? [card.ref] : []),
});
