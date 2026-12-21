import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from '../shared/recipe.js';

test('parsing', () => {
  for (const [line, amount, name] of [
    ['2 large eggs', '2', 'large eggs'], ['3 garlic cloves', '3', 'garlic cloves'],
    ['1 lemon, zested', '1', 'lemon, zested'], ['1/2 tsp salt', '1/2 tsp', 'salt'],
    ['1 1/2 tsp salt', '1 1/2 tsp', 'salt'], ['1.5kg potatoes', '1.5kg', 'potatoes'],
    ['200g flour', '200g', 'flour'], ['1 l milk', '1 l', 'milk'], ['2 x 400g tins tomatoes', '2 x', '400g tins tomatoes'],
    ['salt to taste', '', 'salt to taste'], ['1-2 tbsp oil', '1-2 tbsp', 'oil'],
  ]) assert.deepEqual(r.parseIngredient(line), { amount, name }, line);
});
test('scaling', () => {
  assert.equal(r.scaleAmount('1/2', 2), '1');
  assert.equal(r.scaleAmount('1 ½', 2), '3');
  assert.equal(r.scaleAmount('200g', 1.5), '300g');
  assert.equal(r.scaleAmount('1 tsp', 0.5), '½ tsp');
});
test('metric, times, tags', () => {
  assert.equal(r.toMetric('1 lb'), '455g');
  assert.equal(r.toMetric('2 cups'), '480ml');
  assert.equal(r.toMetric('200g'), '200g');
  assert.equal(r.fahrenheitToCelsius('Heat to 350°F.'), 'Heat to 175°C.');
  assert.equal(r.formatMinutes(r.isoMinutes('P0DT1H30M')), '1 hr 30 min');
  assert.deepEqual(r.categoriesFor('Beef stew', null), []);
  assert.deepEqual(r.categoriesFor('A piece to start', 20), ['quick']);
});
test('repair', () => {
  assert.deepEqual(r.repairIngredient({ amount: '2 l', name: 'arge eggs' }), { amount: '2', name: 'large eggs' });
  assert.deepEqual(r.repairIngredient({ amount: '1', name: '.5kg potatoes' }), { amount: '1.5kg', name: 'potatoes' });
  assert.deepEqual(r.repairIngredient({ amount: '1', name: '/2 tsp salt' }), { amount: '1/2 tsp', name: 'salt' });
  assert.equal(r.repairIngredient({ amount: '1 l', name: 'milk' }), null);
});
test('step matching', () => {
  const ings = ['parsnips, peeled', 'white potato, cubed', 'medium onion, chopped', 'cloves garlic, crushed', 'olive oil', 'runny honey', 'chicken stock cube', 'boiling water', 'chicken gravy granules', 'black pepper'].map(name => ({ name }));
  const found = step => r.matchIngredients(step, ings).filter(p => p.idx !== undefined).map(p => p.idx);
  assert.deepEqual(found('Place the parsnips, potato, onion and garlic in the jug.'), [0, 1, 2, 3]);
  assert.deepEqual(found('Drizzle over the olive oil and honey.'), [4, 5]);
  assert.deepEqual(found('Dissolve the stock cube in the water, add gravy granules and pepper.'), [6, 7, 8, 9]);
});
