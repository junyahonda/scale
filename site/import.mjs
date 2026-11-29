const proxies = [
  'https://api.allorigins.win/raw?url=',
  'https://api.codetabs.com/v1/proxy?quest=',
];
const entities = {
  amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ',
  frac14: '¼', frac12: '½', frac34: '¾', ndash: '–', mdash: '—',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', deg: '°', hellip: '…',
};

function text(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/<br\s*\/?\s*>|<\/(?:p|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z][\da-z]*);/gi, (original, code) => {
      if (!code.startsWith('#')) return Object.hasOwn(entities, code) ? entities[code] : original;
      const point = code[1].toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : original;
    })
    .replace(/\r\n?/g, '\n').trim();
}

function isType(node, name) {
  return [node['@type']].flat().some((type) => typeof type === 'string' &&
    type.replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, '') === name);
}

function* graphNodes(node) {
  if (Array.isArray(node)) {
    for (const item of node) yield* graphNodes(item);
  } else if (node && typeof node === 'object') {
    yield node;
    yield* graphNodes(node['@graph']);
    yield* graphNodes(node.mainEntity);
  }
}

function identifiers(node) {
  if (typeof node === 'string') return [node];
  return [node?.['@id'], node?.url].filter((value) => typeof value === 'string');
}

function ingredientLines(value) {
  return [value].flat().flatMap((line) => text(line).split('\n').map((item) =>
    item.trim().replace(/^(?:[-–—*]\s+|[•▪◦]\s*|\[\s?\]\s+)+/, ''),
  )).filter(Boolean);
}

function servingCount(value) {
  const options = [value].flat();
  const servingYield = options.find((item) => typeof item === 'string' && /\b(?:serv(?:es|ings?)|portions?)\b/i.test(item));
  for (const item of [servingYield, ...options]) {
    const number = item && typeof item === 'object' ? servingCount(item.value ?? item.minValue)
      : typeof item === 'number' ? item
        : Number(text(item).match(/\b\d[\d,]*(?=\b)/)?.[0].replaceAll(',', ''));
    if (Number.isSafeInteger(number) && number > 0) return number;
  }
  return null;
}

function instructionLines(value) {
  if (Array.isArray(value)) return value.flatMap(instructionLines);
  if (typeof value === 'string') return text(value).split('\n').map((line) => line.trim()).filter(Boolean);
  if (!value || typeof value !== 'object') return [];
  const steps = instructionLines(value.itemListElement ?? value.steps);
  if (!isType(value, 'HowToSection')) return steps.length ? steps : instructionLines(value.text ?? value.name);
  const heading = text(value.name).replace(/:+$/, '');
  return [...(heading && steps.length ? [heading + ':'] : []), ...steps];
}

export function extractRecipe(html) {
  const nodes = [];
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/\stype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json(?=\s|$))/i.test(attributes)) continue;
    let data;
    try {
      data = JSON.parse(body.trim());
    } catch {
      continue;
    }
    nodes.push(...graphNodes(data));
  }
  const candidates = nodes.filter((node) => isType(node, 'Recipe'))
    .map((node) => ({ node, ingredients: ingredientLines(node.recipeIngredient) }))
    .filter(({ ingredients }) => ingredients.length);
  const references = new Set(nodes.filter((node) => !isType(node, 'Recipe'))
    .flatMap((node) => [node.mainEntity].flat()).filter(Boolean));
  const ids = new Set([...references].flatMap(identifiers));
  const preferred = candidates.find(({ node }) => references.has(node) || identifiers(node).some((id) => ids.has(id)))
    ?? candidates.find(({ node }) => [node.mainEntityOfPage].flat().some(Boolean))
    ?? candidates[0];
  if (!preferred) return null;
  const { node, ingredients } = preferred;
  const name = text(node.name).replace(/\s+/g, ' ');
  const servings = servingCount(node.recipeYield);
  const instructions = instructionLines(node.recipeInstructions);
  return [
    name ? '# ' + name : '',
    servings ? `Serves ${servings}` : '',
    'Ingredients',
    ...ingredients.map((line) => '- ' + line),
    ...(instructions.length ? ['\nDirections', ...instructions.map((line) => '> ' + line)] : []),
  ].filter(Boolean).join('\n');
}

export function recipeUrl(input) {
  try {
    if (/\s/.test(input.trim())) return null;
    const url = new URL(input.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
        !url.hostname.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
        /\.(?:localhost|local|internal)\.?$/i.test(url.hostname)) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export function sharedRecipeUrl(params) {
  for (const name of ['url', 'text']) {
    const content = params.get(name) ?? '';
    const found = recipeUrl(content) ?? recipeUrl(content.match(/https?:\/\/[^\s<>"]+/i)?.[0].replace(/[),;.!?]+$/, '') ?? '');
    if (found) return found;
  }
  return null;
}

export async function importRecipe(url, { allowProxy = false, signal, fetchPage = fetch } = {}) {
  const targets = [url, ...(allowProxy ? proxies.map((proxy) => proxy + encodeURIComponent(url)) : [])];
  for (const target of targets) {
    if (signal?.aborted) return null;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 5000);
    try {
      const response = await fetchPage(target, {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok) continue;
      const recipe = extractRecipe(await response.text());
      if (recipe) return recipe;
    } catch {
      if (signal?.aborted) return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  return null;
}
