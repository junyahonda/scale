import { parseRecipe, scaleIngredient } from './recipe.mjs';
import { recipeUrl, sharedRecipeUrl } from './import.mjs';

const sample = `Lemon pancakes
Serves 4

Ingredients
1 ½ cups all-purpose flour
2 tbsp granulated sugar
2 tsp baking powder
½ tsp fine salt
1 ¼ cups milk
2 eggs
2 tbsp melted butter
1–2 tsp lemon zest

Directions
1. Whisk the dry ingredients together.
2. Beat the milk, eggs, butter and lemon zest, then fold into the dry ingredients.
3. Cook on a hot griddle until the edges look set, then flip and cook until golden.`;

const el = (id) => document.getElementById(id);
const unitInputs = [...document.querySelectorAll('input[name="units"]')];
const input = el('recipe-input');
const form = el('recipe-form');
const importForm = el('import-form');
const linkInput = el('recipe-link');
const proxyChoice = el('allow-proxy');
const fetchButton = el('fetch-recipe');
const importStatus = el('import-status');
const originalInput = el('original');
const maxServings = 99999;
const storageKey = 'scale.recipe.v1';
const factorFormat = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 });

function load() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? {};
  } catch {
    return {};
  }
}

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // The recipe can still be used when storage is unavailable.
  }
}

function servings(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 && value <= maxServings ? value : fallback;
}

const saved = load();
const state = {
  source: typeof saved.source === 'string' ? saved.source : '',
  original: servings(saved.original, 1),
  target: servings(saved.target, 1),
  mode: unitInputs.some((radio) => radio.value === saved.mode) ? saved.mode : 'original',
  dark: typeof saved.dark === 'boolean' ? saved.dark : matchMedia('(prefers-color-scheme: dark)').matches,
  allowProxy: saved.allowProxy === true,
};
let recipe = parseRecipe(state.source);
let pendingImport = null;
let wakeRequested = false;
let pendingWake = false;
let wake = null;

function renderTheme() {
  document.documentElement.dataset.theme = state.dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = state.dark ? '#171f1a' : '#f9f6ed';
  el('theme').setAttribute('aria-pressed', String(state.dark));
}

function setEditing(editing) {
  cancelImport();
  form.hidden = !editing;
  importForm.hidden = true;
  el('edit').hidden = editing;
  el('saved-title').hidden = editing;
}

function showImportStatus(message = '') {
  importStatus.hidden = !message;
  importStatus.textContent = message;
}

function cancelImport() {
  pendingImport?.abort();
  pendingImport = null;
  linkInput.readOnly = false;
  fetchButton.disabled = false;
  showImportStatus();
}

function showLinkForm(url = '') {
  cancelImport();
  form.hidden = true;
  importForm.hidden = false;
  el('edit').hidden = true;
  el('saved-title').hidden = true;
  linkInput.value = url;
  proxyChoice.checked = state.allowProxy;
  linkInput.focus();
}

async function loadRecipeLink(url) {
  cancelImport();
  const controller = new AbortController();
  pendingImport = controller;
  linkInput.readOnly = true;
  fetchButton.disabled = true;
  showImportStatus('Looking for the recipe…');
  let source;
  let worker;
  try {
    worker = new Worker(new URL('./import-worker.mjs', import.meta.url), { type: 'module' });
    source = await new Promise((resolve, reject) => {
      controller.signal.addEventListener('abort', () => resolve(null), { once: true });
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = reject;
      worker.postMessage({ url, allowProxy: state.allowProxy });
    });
  } catch {
    source = null;
  } finally {
    worker?.terminate();
  }
  if (pendingImport !== controller) return;

  cancelImport();
  if (source) {
    useRecipe(source);
    return;
  }
  showImportStatus(state.allowProxy
    ? 'Could not import this recipe. Copy the ingredients and directions, then choose Paste text instead.'
    : 'Could not import directly. Try allowing the public proxies, or choose Paste text instead.');
}

function measureRow(row, factor) {
  const item = document.createElement('li');
  if (!row.ingredient) {
    item.textContent = row.text;
    return { item };
  }
  const { measure, ingredient, converted, fallback } = scaleIngredient(row.ingredient, factor, state.mode);
  const amount = document.createElement('span');
  amount.className = 'measure';
  amount.textContent = measure;
  const name = document.createElement('span');
  name.className = 'ingredient-name';
  name.textContent = ingredient;
  item.append(amount, name);
  return { item, converted, fallback };
}

function render() {
  const factor = state.target / state.original;
  el('target').value = String(state.target);
  el('less').disabled = state.target <= 1;
  el('more').disabled = state.target >= maxServings;
  originalInput.value = String(state.original);
  el('factor').textContent = `${factorFormat.format(factor)}× recipe`;
  el('results').hidden = !state.source;
  el('saved-title').textContent = recipe.title || 'Recipe ready to scale';
  for (const radio of unitInputs) radio.checked = radio.value === state.mode;

  const ingredients = [];
  const directions = [];
  let converted = false;
  let fallback = false;
  for (const row of recipe.rows) {
    if (row.section === 'ingredients') {
      const scaled = measureRow(row, factor);
      ingredients.push(scaled.item);
      converted ||= scaled.converted;
      fallback ||= scaled.fallback;
    } else {
      const line = document.createElement('p');
      line.textContent = row.text;
      directions.push(line);
    }
  }

  el('ingredients').replaceChildren(...ingredients);
  el('instructions').replaceChildren(...directions);
  el('instructions-panel').hidden = directions.length === 0;
  const note = el('conversion-note');
  note.textContent = ingredients.length === 0
    ? 'No ingredient lines found. Try putting one ingredient on each line.'
    : state.mode === 'grams' && converted
      ? fallback ? 'Gram estimates vary by ingredient. Cups and spoons without a known weight are shown in ml.'
        : 'Gram estimates vary by ingredient.'
      : '';
  note.hidden = !note.textContent;
}

function useRecipe(source) {
  if (!source.trim()) return;
  if (source !== state.source) {
    recipe = parseRecipe(source);
    state.source = source;
    state.original = servings(recipe.servings, 1);
    state.target = state.original;
    persist();
  }
  input.value = source;
  setEditing(false);
  render();
  el('edit').focus({ preventScroll: true });
}

function adjustTarget(delta) {
  state.target = servings(state.target + delta, state.target);
  persist();
  render();
}

function showWake(message = '') {
  el('awake').setAttribute('aria-pressed', String(wakeRequested));
  el('awake').textContent = wakeRequested ? 'Screen stays on' : 'Keep screen on';
  const status = el('wake-status');
  status.textContent = message;
  status.hidden = !message;
}

async function keepAwake() {
  if (!wakeRequested || wake || pendingWake || document.visibilityState !== 'visible') return;
  if (!('wakeLock' in navigator)) {
    wakeRequested = false;
    showWake('Screen lock is not available in this browser.');
    return;
  }
  pendingWake = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!wakeRequested) {
      await lock.release();
      return;
    }
    wake = lock;
    lock.addEventListener('release', () => {
      if (wake !== lock) return;
      wake = null;
      if (document.visibilityState === 'visible') {
        wakeRequested = false;
        showWake('The browser released the screen lock.');
      }
    }, { once: true });
    showWake();
  } catch {
    if (document.visibilityState === 'visible') {
      wakeRequested = false;
      showWake('The browser could not keep the screen on.');
    }
  } finally {
    pendingWake = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const url = recipeUrl(input.value);
  if (url) {
    showLinkForm(url);
  } else {
    useRecipe(input.value);
  }
});
input.addEventListener('paste', (event) => {
  const url = recipeUrl(event.clipboardData?.getData('text/plain') ?? '');
  if (!url) return;
  event.preventDefault();
  showLinkForm(url);
});
el('show-import').addEventListener('click', () => showLinkForm());
el('paste-instead').addEventListener('click', () => {
  setEditing(true);
  input.focus();
});
proxyChoice.addEventListener('change', () => {
  state.allowProxy = proxyChoice.checked;
  persist();
  if (pendingImport) {
    cancelImport();
    showImportStatus('Import paused. Choose Import recipe to try again with this setting.');
  }
});
importForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const url = recipeUrl(linkInput.value);
  if (!url) {
    showImportStatus('Enter a public recipe link beginning with https:// or http://.');
    linkInput.focus();
    return;
  }
  if (state.source && !confirm('Replace the recipe saved on this device with the recipe from this link?')) return;
  void loadRecipeLink(url);
});
el('sample').addEventListener('click', () => useRecipe(sample));
el('edit').addEventListener('click', () => {
  setEditing(true);
  input.focus();
});
el('theme').addEventListener('click', () => {
  state.dark = !state.dark;
  renderTheme();
  persist();
});
el('less').addEventListener('click', () => adjustTarget(-1));
el('more').addEventListener('click', () => adjustTarget(1));
originalInput.addEventListener('change', () => {
  const unchanged = state.target === state.original;
  state.original = servings(originalInput.valueAsNumber, state.original);
  if (unchanged) state.target = state.original;
  persist();
  render();
});
for (const radio of unitInputs) {
  radio.addEventListener('change', () => {
    state.mode = radio.value;
    persist();
    render();
  });
}
el('awake').addEventListener('click', async () => {
  wakeRequested = !wakeRequested;
  showWake();
  if (wakeRequested) {
    await keepAwake();
  } else if (wake) {
    const lock = wake;
    wake = null;
    await lock.release();
  }
});
document.addEventListener('visibilitychange', keepAwake);

input.value = state.source;
setEditing(!state.source);
renderTheme();
render();

const launch = new URL(location.href);
const shared = new URLSearchParams(launch.hash.slice(1));
if (shared.has('url') || shared.has('text')) {
  const url = sharedRecipeUrl(shared);
  launch.hash = '';
  history.replaceState(null, '', launch);
  if (url) {
    showLinkForm(url);
  } else {
    setEditing(true);
    showLinkForm();
    showImportStatus('No public recipe link found in the share. Enter a link or choose Paste text instead.');
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
