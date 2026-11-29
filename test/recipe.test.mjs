import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIngredient, parseRecipe, scaleIngredient } from '../site/recipe.mjs';

function scale(line, factor, mode) {
  return scaleIngredient(parseIngredient(line), factor, mode);
}

test('scales comma-grouped amounts without dropping decimal-comma support', () => {
  assert.equal(scale('1,200 g potatoes', 2).measure, '2400 g');
  assert.equal(parseIngredient('1,200.5 g potatoes').amounts[0].first, 1200.5);
  assert.equal(scale('1,200.5 g potatoes', 2).measure, '2400 g');
  assert.equal(scale('1,000,000 ml water', 0.5).measure, '500000 ml');
  assert.equal(scale('0,500 kg potatoes', 2).measure, '1 kg');
});

test('treats typographic fraction slashes as fractions rather than text', () => {
  assert.deepEqual(scale('1⁄2 cup milk', 2), {
    measure: '1 cup', ingredient: 'milk', converted: false, fallback: false,
  });
  assert.equal(scale('1 1⁄2 cups milk', 2).measure, '3 cups');
  assert.equal(parseIngredient('1⁄0 cup milk'), null);
});

test('uses known ingredient names rather than matching words in unknown compounds', () => {
  for (const ingredient of ['rice flour', 'milk chocolate chips', 'cooked rice', 'powdered milk']) {
    const scaled = scale('1 cup ' + ingredient, 1, 'grams');
    assert.equal(scaled.measure, '237 ml', ingredient);
    assert.equal(scaled.fallback, true, ingredient);
  }
  assert.equal(scale('1 cup dark brown sugar, packed', 1, 'grams').measure, '213 g');
  assert.equal(scale('1 cup peanut butter', 1, 'grams').measure, '256 g');
  assert.equal(scale('1 cup whole milk', 1, 'grams').measure, '245 g');
});

test('scales both bounds when a range spells out each unit', () => {
  assert.deepEqual(scale('1 cup to 1½ cups milk', 2), {
    measure: '2–3 cups', ingredient: 'milk', converted: false, fallback: false,
  });
  assert.equal(scale('1 cup-1½ cups milk', 2, 'grams').measure, '490–735 g');
  assert.equal(scale('1 tsp – 2 tbsp oil', 2).measure, '2 tsp–4 tbsp');
  assert.equal(scale('1 tsp – 2 tbsp oil', 2, 'ml').measure, '9.9–59 ml');
});

test('allows an of-prefix and parenthetical notes in known density names', () => {
  assert.deepEqual(scale('1 cup of flour', 1, 'grams'), {
    measure: '120 g', ingredient: 'of flour', converted: true, fallback: false,
  });
  assert.deepEqual(scale('1 cup (2 sticks) unsalted butter', 1, 'grams'), {
    measure: '227 g', ingredient: '(2 sticks) unsalted butter', converted: true, fallback: false,
  });
  assert.equal(scale('1 cup of (sifted) rice flour', 1, 'grams').measure, '237 ml');
});

test('keeps leading descriptions but ignores trailing gram-conversion notes', () => {
  for (const ingredient of ['(cooked) white rice', '(coarse kosher) salt', '(cooked, drained) rice']) {
    const scaled = scale('1 cup ' + ingredient, 1, 'grams');
    assert.equal(scaled.measure, '237 ml', ingredient);
    assert.equal(scaled.fallback, true, ingredient);
  }
  for (const ingredient of [
    'flour (sifted) plus more for dusting', 'flour for dusting', 'flour or cornstarch',
    'flour divided', 'flour, sifted',
  ]) {
    assert.deepEqual(scale('1 cup ' + ingredient, 1, 'grams'), {
      measure: '120 g', ingredient, converted: true, fallback: false,
    });
  }
  assert.equal(scale('1 cup unsalted butter (2 sticks)', 1, 'grams').measure, '227 g');
  assert.equal(scale('1 tsp fine salt to taste', 1, 'grams').measure, '6 g');
});

test('drops leading equivalents before matching grams, including those followed by of', () => {
  for (const [source, ingredient] of [
    ['(240 ml) of milk', 'of milk'], ['(about 240 ml) milk', 'milk'],
    ['(ml) milk', '(ml) milk'], ['(½ pint) of (whole) milk', 'of (whole) milk'],
  ]) {
    assert.deepEqual(scale('1 cup ' + source, 1, 'grams'), {
      measure: '245 g', ingredient, converted: true, fallback: false,
    });
  }
});

test('scales parenthesized and slash equivalents without keeping redundant metric measures', () => {
  for (const [source, measure, ingredient] of [
    ['1 cup flour (120 g)', '2 cups', 'flour (240 g)'],
    ['1 cup (240 ml) milk', '2 cups', '(480 ml) milk'],
    ['1 cup / 120 g flour', '2 cups / 240 g', 'flour'],
    ['1 cup/120 g flour', '2 cups / 240 g', 'flour'],
    ['1 cup flour / 120 g', '2 cups / 240 g', 'flour'],
  ]) {
    assert.deepEqual(scale(source, 2), { measure, ingredient, converted: false, fallback: false });
  }
  assert.equal(scale('1 cup (about 240 ml) milk', 2).ingredient, '(about 480 ml) milk');
  assert.equal(scale('1 cup flour (120 g)', 2, 'grams').ingredient, 'flour');
  assert.equal(scale('1 cup (240 ml) milk', 2, 'ml').ingredient, 'milk');
  assert.equal(scale('1 cup / 120 g flour', 2, 'grams').measure, '240 g');
  assert.equal(scale('2 (15 oz) cans tomatoes', 2).ingredient, '(15 oz) cans tomatoes');
});

test('prefers a supplied target-unit equivalent and keeps non-target equivalents when no conversion applies', () => {
  assert.deepEqual(scale('1 oz flour (28 g)', 2, 'grams'), {
    measure: '56 g', ingredient: 'flour', converted: false, fallback: false,
  });
  assert.deepEqual(scale('1 oz flour (28 g)', 2, 'ml'), {
    measure: '2 oz', ingredient: 'flour (56 g)', converted: false, fallback: false,
  });
  assert.equal(scale('1 pint / 473 ml milk', 2, 'ml').measure, '946 ml');
  assert.equal(scale('1 pint / 473 ml milk', 2, 'grams').measure, '2 pints / 946 ml');
  assert.equal(scale('1 cup flour (140 g)', 2, 'grams').measure, '280 g');
  assert.equal(scale('1 cup (about 240 ml) milk', 2, 'ml').measure, 'about 480 ml');
});

test('leaves quantities in a trailing qualifier clause as note text', () => {
  for (const ingredient of [
    'flour plus more for dusting (10 g)', 'flour, plus some for the pan (10 g)',
    'flour or more (10 g)', 'flour to taste (10 g)', 'flour for dusting / 10 g',
  ]) {
    assert.deepEqual(scale('1 cup ' + ingredient, 2, 'grams'), {
      measure: '240 g', ingredient, converted: true, fallback: false,
    });
    assert.equal(scale('1 cup ' + ingredient, 2).ingredient, ingredient);
  }
  assert.deepEqual(scale('1 cup (140 g) flour plus more for dusting (10 g)', 2, 'grams'), {
    measure: '280 g', ingredient: 'flour plus more for dusting (10 g)', converted: false, fallback: false,
  });
});

test('scales equivalents after comma-separated preparation notes', () => {
  const walnuts = '1 cup walnuts, chopped (120 g)';
  assert.deepEqual(scale(walnuts, 2), {
    measure: '2 cups', ingredient: 'walnuts, chopped (240 g)', converted: false, fallback: false,
  });
  assert.deepEqual(scale(walnuts, 2, 'grams'), {
    measure: '240 g', ingredient: 'walnuts, chopped', converted: false, fallback: false,
  });
  assert.equal(scale('1 cup butter, softened / 250 g', 2, 'grams').measure, '500 g');
});

test('keeps a first unmeasured ingredient and recognizes titles before recipe metadata', () => {
  const recipe = parseRecipe('Serves 4\nGarlic\n1 cup flour\nPepper');
  assert.equal(recipe.title, '');
  assert.equal(recipe.servings, 4);
  assert.deepEqual(recipe.rows.map(({ text }) => text), ['Garlic', '1 cup flour', 'Pepper']);
  assert.equal(parseRecipe('Fresh garlic\n1 cup flour').rows[0].text, 'Fresh garlic');
  assert.equal(parseRecipe('Lemon pancakes\nServes 4\nIngredients\n1 cup flour').title, 'Lemon pancakes');
  assert.equal(parseRecipe('# Chili\n2 cups beans').title, 'Chili');
  const chili = parseRecipe('Chili\nServes 4\nIngredients\n2 cups beans');
  assert.equal(chili.title, 'Chili');
  assert.deepEqual(chili.rows.map(({ text }) => text), ['2 cups beans']);
  assert.equal(parseRecipe('Chili\n## Ingredients\n2 cups beans').title, 'Chili');
});

test('scales mixed fractions, fraction glyphs, and bare counts', () => {
  assert.equal(scale('• 1 1/2 cups flour', 2).measure, '3 cups');
  assert.equal(scale('1½ cups flour', 0.5).measure, '¾ cup');
  assert.equal(scale('½ lemon', 3).measure, '1 ½');
  assert.equal(scale('scant 1/3 tsp salt', 2).measure, 'scant ⅔ tsp');
  assert.equal(scale('2 eggs', 1.5).measure, '3');
});

test('rounds scaled counts and metric amounts to practical cooking increments', () => {
  assert.equal(scale('2 large eggs', 13 / 12).measure, '2');
  assert.equal(scale('2 large eggs', 1.25).measure, '2 ½');
  assert.equal(scale('⅓ lemon', 1).measure, '⅓');
  assert.equal(scale('100 g flour', 13 / 12, 'grams').measure, '110 g');
  assert.equal(scale('½ cup flour (100 g)', 13 / 12, 'grams').measure, '110 g');
  assert.equal(scale('1 cup flour', 0.9, 'grams').measure, '110 g');
  assert.equal(scale('80 g oats', 13 / 12).measure, '87 g');
  assert.equal(scale('100 ml milk', 13 / 12).measure, '108 ml');
  assert.equal(scale('1 cup flour', 0.75).measure, '¾ cup');
});

test('displays the 12-serving recipe in measurable cup and spoon fractions', () => {
  for (const [servings, cup, fraction, grams] of [
    [13, '1 cup', '1', '130 g'], [14, '1 ⅛ cups', '1 ⅛', '140 g'],
  ]) {
    const factor = servings / 12;
    assert.equal(scale('1 cup flour (120 g)', factor).measure, cup);
    assert.equal(scale('1 cup flour (120 g)', factor).ingredient, 'flour (' + grams + ')');
    assert.equal(scale('1 tsp salt', factor).measure, fraction + ' tsp');
    assert.equal(scale('1 tbsp olive oil', factor).measure, fraction + ' tbsp');
  }
  assert.equal(scale('1–1½ tsp vanilla', 13 / 12).measure, '1–1 ⅝ tsp');
  assert.equal(scale('¼ tsp salt', 0.25).measure, '⅛ tsp');
  assert.equal(scale('0 tsp salt', 2).measure, '0 tsp');
});

test('keeps source notation exactly when quantities are neither scaled nor converted', () => {
  for (const [line, measure, ingredient] of [
    ['1/16 tsp salt', '1/16 tsp', 'salt'],
    ['0.105 kg flour', '0.105 kg', 'flour'],
    ['1 cup flour (120.0050 g)', '1 cup', 'flour (120.0050 g)'],
    ['about 1/16 to ⅛ tsp salt', 'about 1/16 to ⅛ tsp', 'salt'],
    ['1 cup flour / 120.0050 g', '1 cup', 'flour / 120.0050 g'],
    ['1 cup/120.0050 g flour', '1 cup/120.0050 g', 'flour'],
    ['1/8 cup plus 1/16 tsp spice', '1/8 cup plus 1/16 tsp', 'spice'],
  ]) {
    assert.deepEqual(scale(line, 1), { measure, ingredient, converted: false, fallback: false });
  }
  assert.equal(scale('0.105 kg flour', 1, 'grams').measure, '0.105 kg');
  assert.equal(scale('1 cup flour (120.0050 g)', 1, 'grams').measure, '120.0050 g');
  assert.equal(scale('1/16 tsp salt', 1, 'ml').measure, '0.3 ml');
});

test('formats scaled weights, volumes and bare counts without long decimals', () => {
  for (const unit of ['oz', 'fl oz', 'lb', 'pint', 'quart', 'gallon']) {
    assert.match(scale('1 ' + unit + ' stock', 14 / 12).measure, /^1 ⅛ /);
  }
  for (const unit of ['g', 'mg', 'kg', 'ml', 'cl', 'l']) {
    assert.doesNotMatch(scale('1 ' + unit + ' stock', 13 / 12).measure, /\.\d{3}/);
  }
  assert.equal(scale('¼ onion', 13 / 12).measure, '¼');
});

test('preserves small fractions and rounds without reversing the scale direction', () => {
  assert.equal(scale('¼ onion', 0.5).measure, '⅛');
  assert.equal(scale('1 onion', 1 / 3).measure, '⅓');
  assert.equal(scale('¾ onion', 0.9).measure, '½');
  assert.equal(scale('0.8 onion', 0.99).measure, '0.8');
  assert.equal(scale('0.4 g salt', 0.5).measure, '0.2 g');
  assert.equal(scale('0.6 ml extract', 0.5).measure, '0.3 ml');
  assert.equal(scale('0.03 g salt', 0.5).measure, '0.015 g');
  assert.equal(scale('0 g salt', 2).measure, '0 g');
  assert.equal(scale('0 eggs', 2).measure, '0');
});

test('scales both range endpoints, decimals, compact metric units and combined measures', () => {
  assert.equal(scale('1–1½ tsp vanilla', 2).measure, '2–3 tsp');
  assert.equal(scale('2 to 4 cloves garlic', 0.5).measure, '1–2');
  assert.equal(scale('0,5kg potatoes', 2).measure, '1 kg');
  assert.equal(scale('120ml milk', 0.5).measure, '60 ml');
  assert.equal(scale('1 cup + 2 tbsp flour', 2).measure, '2 cups + 4 tbsp');
  assert.equal(scale('1 fl oz vinegar', 2).measure, '2 fl oz');
});

test('formats comparable range endpoints with the same rounding and collapses equal results', () => {
  assert.equal(scale('7.2 ml–1½ tsp vanilla', 1, 'ml').measure, '7.2–7.4 ml');
  assert.equal(scale('1½ tsp–7.2 ml vanilla', 1, 'ml').measure, '7.2–7.4 ml');
  assert.equal(scale('7.21 ml–1.47 tsp vanilla', 1, 'ml').measure, '7.2 ml');
  assert.equal(scale('2–2.1 onions', 1.25).measure, '2 ½');
});

test('converts volume and known densities, flags unknown densities, leaves existing mass alone', () => {
  assert.deepEqual(scale('1 cup flour', 1.5, 'grams'), {
    measure: '180 g', ingredient: 'flour', converted: true, fallback: false,
  });
  assert.equal(scale('2 tablespoons butter', 2, 'grams').measure, '57 g');
  assert.equal(scale('1 tsp honey', 1, 'ml').measure, '4.9 ml');
  assert.equal(scale('1 cup chopped walnuts', 2, 'ml').measure, '473 ml');
  assert.deepEqual(scale('1–2 cups chopped walnuts', 2, 'grams'), {
    measure: '473–946 ml', ingredient: 'chopped walnuts', converted: true, fallback: true,
  });
  assert.equal(scale('1 tsp kosher salt', 1, 'grams').fallback, true);
  assert.equal(scale('250 g chocolate', 2, 'ml').measure, '500 g');
});

test('detects servings and preserves unmeasured ingredients and instructions', () => {
  const recipe = parseRecipe('Lemon Cake\nYield: 4 servings\n## Ingredients\n1 cup flour\nSalt to taste\nDirections:\n1. Bake for 30 minutes at 350°F.');
  assert.equal(recipe.title, 'Lemon Cake');
  assert.equal(recipe.servings, 4);
  assert.equal(recipe.rows[0].ingredient.ingredient, 'flour');
  assert.deepEqual(recipe.rows.slice(1).map(({ text, section, ingredient }) => [text, section, ingredient]), [
    ['Salt to taste', 'ingredients', null],
    ['Directions:', 'instructions', null],
    ['1. Bake for 30 minutes at 350°F.', 'instructions', null],
  ]);
  for (const line of ['Serves 4', 'Serves: 4', 'Servings: 4', 'Makes 4', '4 servings']) {
    assert.equal(parseRecipe(`${line}\n1 cup rice`).servings, 4);
  }
  assert.equal(parseRecipe('1 cup rice').servings, null);
  assert.equal(parseIngredient('1/0 cup rice'), null);
  assert.equal(parseIngredient('1. Bake until golden'), null);
});
