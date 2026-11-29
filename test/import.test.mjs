import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRecipe, importRecipe, recipeUrl, sharedRecipeUrl } from '../site/import.mjs';
import { parseRecipe, scaleIngredient } from '../site/recipe.mjs';

const allRecipes = `<!doctype html><script type="application/ld+json">{ malformed }</script>
<script id="mntl-schema" type="application/ld+json">[
  {"@type":"BreadcrumbList"},
  {"@type":["Recipe","Article"],"name":"3-Ingredient Pancakes","recipeYield":["8","4 servings"],
    "recipeIngredient":["1 &frac12; cups flour","2 eggs"],"recipeInstructions":[
      {"@type":"HowToStep","text":"Mix ingredients &amp; whisk."},{"@type":"HowToStep","text":"<p>Cook until golden.</p>"}]}
]</script>`;
const nyt = `<script type='application/ld+json'>
{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Recipe","name":"Roast Potatoes",
  "recipeYield":"Serves 6 to 8","recipeIngredient":["1,200 g potatoes","2 tbsp olive oil"],
  "recipeInstructions":"<p>Heat the oven to 425&deg;F.</p><p>Roast for 30 minutes.</p>"}]}
</script>`;
const bbc = `<script type=application/ld+json>
{"@type":"https://schema.org/Recipe","name":"Easy pancakes","recipeYield":4,
  "recipeIngredient":["100g plain flour","2 eggs","300ml milk"],"recipeInstructions":[
    {"@type":"HowToSection","name":"Make the batter","itemListElement":[{"@type":"HowToStep","text":"Whisk until smooth."}]},
    {"@type":"HowToSection","name":"Cook","itemListElement":[{"@type":"HowToStep","text":"Fry in a hot pan."}]}
  ]}
</script>`;

test('imports an Allrecipes-style JSON-LD array and preserves a numeric recipe title', () => {
  const recipe = parseRecipe(extractRecipe(allRecipes));
  assert.equal(recipe.title, '3-Ingredient Pancakes');
  assert.equal(recipe.servings, 4);
  assert.equal(scaleIngredient(recipe.rows[0].ingredient, 2, 'grams').measure, '360 g');
  assert.equal(recipe.rows[3].text, 'Mix ingredients & whisk.');
});

test('imports an NYT-style graph and an HTML instruction string', () => {
  const recipe = parseRecipe(extractRecipe(nyt));
  assert.equal(recipe.servings, 6);
  assert.deepEqual(recipe.rows.slice(-2).map(({ text }) => text), [
    'Heat the oven to 425°F.', 'Roast for 30 minutes.',
  ]);
});

test('prefers the primary recipe identified by the page even across JSON-LD scripts', () => {
  const script = (data) => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
  const first = { '@type': 'Recipe', '@id': '#first', name: 'Other recipe', recipeIngredient: ['1 carrot'] };
  const primary = { '@type': 'Recipe', '@id': '#primary', name: 'Main recipe', recipeIngredient: ['2 eggs'] };
  const page = { '@type': 'WebPage', '@id': '#page' };
  const recipes = script({ '@graph': [first, primary] });
  const title = (html) => parseRecipe(extractRecipe(html)).title;
  assert.equal(title(recipes + script({ ...page, mainEntity: { '@id': '#primary' } })), 'Main recipe');
  assert.equal(title(recipes + script({ ...page, mainEntity: { ...primary, '@id': undefined } })), 'Main recipe');
  assert.equal(title(script({ '@graph': [first, { ...primary, mainEntityOfPage: { '@id': '#page' } }, page] })), 'Main recipe');
  assert.equal(title(recipes + script(page)), 'Other recipe');
});

test('imports BBC-style instruction sections without turning steps into ingredients', () => {
  const recipe = parseRecipe(extractRecipe(bbc));
  assert.equal(recipe.servings, 4);
  assert.deepEqual(recipe.rows.filter(({ section }) => section === 'instructions').map(({ text }) => text), [
    'Directions', 'Make the batter:', 'Whisk until smooth.', 'Cook:', 'Fry in a hot pan.',
  ]);
  assert.equal(extractRecipe('<script type="application/ld+json">{"@type":"Article"}</script>'), null);
});

test('keeps structured ingredient and instruction lines out of text metadata heuristics', () => {
  const html = `<script type="application/ld+json">{
    "@type":"Recipe","recipeYield":3,"recipeIngredient":["1 serving protein powder"],
    "recipeInstructions":[{"@type":"HowToSection","name":"Ingredients","itemListElement":[
      {"@type":"HowToStep","text":"2 eggs come first."},{"@type":"HowToStep","text":"Serves 8 as a snack."}]}]
  }</script>`;
  const parsed = parseRecipe(extractRecipe(html));
  assert.equal(parsed.servings, 3);
  const ingredients = parsed.rows.filter(({ section }) => section === 'ingredients');
  assert.equal(ingredients.length, 1);
  assert.equal(ingredients[0].ingredient.ingredient, 'serving protein powder');
  assert.equal(scaleIngredient(ingredients[0].ingredient, 2).measure, '2');
  assert.deepEqual(parsed.rows.filter(({ section }) => section === 'instructions').map(({ text }) => text), [
    'Directions', 'Ingredients:', '2 eggs come first.', 'Serves 8 as a snack.',
  ]);
});

test('strips existing ingredient markers before emitting a single list marker', () => {
  const html = `<script type="application/ld+json">{
    "@type":"Recipe","recipeIngredient":["• 1 cup flour","* •½ tsp fine salt","- 2 eggs"]
  }</script>`;
  const source = extractRecipe(html);
  assert.match(source, /\n- 1 cup flour\n- ½ tsp fine salt\n- 2 eggs$/);
  assert.deepEqual(parseRecipe(source).rows.map(({ ingredient }) => scaleIngredient(ingredient, 2).measure),
    ['2 cups', '1 tsp', '4']);
});

test('detects a public HTTP(S) recipe link without credentials or fragments', () => {
  assert.equal(recipeUrl(' https://recipes.example/pie#instructions '), 'https://recipes.example/pie');
  for (const url of ['javascript:alert(1)', 'https://me:pass@recipes.example/pie', 'http://127.0.0.1/', 'http://foo.localhost/', 'https://recipes.example/pie extra']) {
    assert.equal(recipeUrl(url), null);
  }
  const params = new URLSearchParams({ text: 'Try this pie! https://recipes.example/pie#top' });
  assert.equal(sharedRecipeUrl(params), 'https://recipes.example/pie');
  params.set('url', 'https://recipes.example/other');
  assert.equal(sharedRecipeUrl(params), 'https://recipes.example/other');
});

test('only sends links to proxies when allowed, in order, and without credentials', async () => {
  const url = 'https://recipes.example/pie';
  const calls = [];
  const fetchPage = async (target, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    calls.push(target);
    if (target === url) throw new TypeError('CORS blocked');
    if (target.startsWith('https://api.allorigins.win/')) return new Response('unavailable', { status: 502 });
    return new Response(bbc);
  };
  assert.equal(await importRecipe(url, { fetchPage }), null);
  assert.deepEqual(calls, [url]);
  calls.length = 0;
  assert.equal(await importRecipe(url, { fetchPage, allowProxy: true }), extractRecipe(bbc));
  assert.deepEqual(calls, [
    url,
    'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
    'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url),
  ]);
});

test('extracts only recipe data from a response that advertises scripts and images', async () => {
  const url = 'https://recipes.example/pie';
  const calls = [];
  const fetchPage = async (target) => {
    calls.push(target);
    return new Response(
      '<script src="https://ads.example/script.js"></script><img src="https://ads.example/pixel.png">' + bbc,
      { headers: { Link: '<https://ads.example/script.js>; rel=preload; as=script' } },
    );
  };
  assert.equal(await importRecipe(url, { fetchPage }), extractRecipe(bbc));
  assert.deepEqual(calls, [url]);
});

test('imports and forwards cancellation on browsers without AbortSignal timeout helpers', async (t) => {
  for (const name of ['any', 'timeout']) {
    const original = Object.getOwnPropertyDescriptor(AbortSignal, name);
    Object.defineProperty(AbortSignal, name, { configurable: true, value: undefined });
    t.after(() => Object.defineProperty(AbortSignal, name, original));
  }
  const url = 'https://recipes.example/pie';
  const controller = new AbortController();
  const recipe = await importRecipe(url, { signal: controller.signal, fetchPage: async () => new Response(bbc) });
  assert.equal(recipe, extractRecipe(bbc));
  const pending = importRecipe(url, {
    signal: controller.signal,
    fetchPage: (_target, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  });
  controller.abort();
  assert.equal(await pending, null);
});
