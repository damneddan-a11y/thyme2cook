import test from 'node:test';
import assert from 'node:assert/strict';
import { convertRecipe } from '../shared/convert.js';

const recipe = (ingredients, steps = []) => convertRecipe({ ingredients: ingredients.map(([amount, name]) => ({ amount, name })), steps });
const line = i => [i.amount, i.name].filter(Boolean).join(' ');

test('US ingredients', () => {
  // each case sits beside a cup line, which marks the recipe as American
  for (const [amount, name, want] of [
    ['2 cups', 'all-purpose flour', '250 g plain flour'],
    ['1/2 cup', '(1 stick) butter', '115 g butter'],
    ['2', 'sticks (1 cup) butter', '225 g butter'],
    ['1 1/2 cups', 'milk', '360 ml milk'],
    ['3/4 cup', 'packed brown sugar', '165 g packed brown sugar'],
    ['1 cup', '(240 ml) whole milk', '240 ml whole milk'],
    ['1 cup', 'plus 2 tbsp flour', '125 g plus 2 tbsp flour'],
    ['2 to 3 cups', 'flour', '250 to 380 g flour'],
    ['1½ cups', 'heavy cream', '360 ml double cream'],
    ['1', '(14.5-ounce) can tomatoes', '1 (410 g) tin tomatoes'],
    ['8 oz', 'cream cheese', '225 g cream cheese'],
    ['3 lbs', 'potatoes', '1.36 kg potatoes'],
    ['1 lb', '4 oz beef', '570 g beef'],
    ['1 pint', 'stock', '470 ml stock'],
  ]) assert.equal(line(recipe([[amount, name], ['1 cup', 'water']]).ingredients[0]), want);
});

test('method', () => {
  const [a, b, c] = recipe([], [
    'Preheat oven to 350°F. Line a 9x5-inch loaf pan with parchment paper.',
    'Bake at 425 degrees F (218 C).',
    'Heat oil to 350°F.',
  ]).steps;
  assert.equal(a, 'Preheat oven to 180°C (160°C fan). Line a 23 x 13 cm loaf tin with baking paper.');
  assert.equal(b, 'Bake at 220°C (200°C fan).');
  assert.equal(c, 'Heat oil to 180°C.');
});

test('a muffin tin keeps its size', () => {
  assert.equal(recipe([['1 cup', 'milk']], ['Grease a 12-cup muffin pan.']).steps[0], 'Grease a 12-cup muffin tin.');
});

test('British recipes', () => {
  const metric = { ingredients: [{ amount: '200g', name: 'plain flour' }, { amount: '2', name: 'zucchini' }], steps: ['Bake at 180°C.'] };
  assert.equal(convertRecipe(metric), metric);
  const dual = recipe([['', '200g/7oz plain flour'], ['1 pint', 'milk']], ['Use a 20cm (8in) tin at 180C/350F/Gas 4.']);
  assert.deepEqual(dual.ingredients.map(line), ['200g plain flour', '570 ml milk']);
  assert.equal(dual.steps[0], 'Use a 20cm tin at 180C/Gas 4.');
});

test('converting twice changes nothing', () => {
  const once = recipe([['2 cups', 'all-purpose flour']], ['Bake at 350°F.']);
  assert.deepEqual(convertRecipe(once), once);
});
