const glyphs = {
  '¼': '1/4', '½': '1/2', '¾': '3/4', '⅐': '1/7', '⅑': '1/9', '⅒': '1/10',
  '⅓': '1/3', '⅔': '2/3', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5',
  '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
};

const groupedInteger = String.raw`[1-9]\d{0,2}(?:,\d{3})+`;
const groupedNumber = new RegExp(String.raw`^${groupedInteger}(?:\.\d+)?$`);
const number = String.raw`(?:\d+[\s-]+\d+\s*[/⁄]\s*\d+|\d*\s*[${Object.keys(glyphs).join('')}]|\d+\s*[/⁄]\s*\d+|${groupedInteger}(?:\.\d+)?|\d+(?:[.,]\d+)?|[.,]\d+)`;
const units = {
  cup: ['cups?', 'c\\.?'],
  tbsp: ['tablespoons?', 'tbsps?\\.?', 'tbs?\\.?'],
  tsp: ['teaspoons?', 'tsps?\\.?'],
  'fl oz': ['fluid ounces?', 'fl\\.?\\s*oz\\.?'],
  oz: ['ounces?', 'oz\\.?'],
  lb: ['pounds?', 'lbs?\\.?'],
  kg: ['kilograms?', 'kg'],
  g: ['grammes?', 'grams?', 'g'],
  mg: ['milligrams?', 'mg'],
  ml: ['millilit(?:er|re)s?', 'ml'],
  cl: ['centilit(?:er|re)s?', 'cl'],
  l: ['lit(?:er|re)s?', 'l'],
  pint: ['pints?', 'pts?\\.?'],
  quart: ['quarts?', 'qts?\\.?'],
  gallon: ['gallons?', 'gal\\.?'],
};
const unitPatterns = Object.entries(units).map(([unit, aliases]) => [
  unit, new RegExp(`^(?:${aliases.join('|')})(?=$|[\\s,;.(+/–—-])`, 'i'),
]);
const rangeSeparator = String.raw`\s*(?:[-–—]|\bto\b)\s*`;
const rangeStart = new RegExp(`^${rangeSeparator}`, 'i');
const amountPattern = new RegExp(
  String.raw`^(?<first>${number})(?:${rangeSeparator}(?<last>${number}))?(?=$|[^\d/⁄.,]|[.,](?!\d))`, 'i',
);
const servingPattern = /^(?:(?:serves?|servings?|yield|makes?)\b\s*:?\s*(?:about\s+)?\d|\d+(?:\s*[-–]\s*\d+)?\s+(?:servings?|portions?)\b)/i;
const bulletPattern = /^(?:[-–—*•▪◦]\s+|\[\s?\]\s+)/;
const qualifierPattern = /^(?:(?:about|approx\.?|approximately|scant|heaping|heaped|level)\s+)/i;
const parentheticalPattern = /(\s*)\(([^()]*)\)/g;
const quantityClause = /\b(?:plus|more|or|to\s+taste|for\s+(?:the\s+)?(?:dusting|serving|topping|garnish(?:ing)?|greasing|frying|pan))\b/i;
const densityNoteSeparator = /[,;(]|\b(?:plus|more|for|or|divided|to\s+taste)\b/i;
const instructionsHeading = /^(?:directions?|instructions?|method|preparation|steps?|notes?|nutrition(?: facts| information)?|equipment)\s*:?$/i;
const ingredientsHeading = /^ingredients?\s*:?$/i;

function readNumber(text) {
  const normalized = text.trim().replace(/[¼-¾⅐-⅞]/g, (glyph) => ` ${glyphs[glyph] ?? glyph}`);
  const fraction = normalized.match(/^(?:(\d+)[\s-]+)?\s*(\d+)\s*[/⁄]\s*(\d+)$/);
  if (fraction) return Number(fraction[1] || 0) + Number(fraction[2]) / Number(fraction[3]);
  return Number(groupedNumber.test(normalized) ? normalized.replaceAll(',', '') : normalized.replace(',', '.'));
}

function readUnit(text) {
  const remainder = text.trimStart();
  const unitMatch = unitPatterns.map(([unit, pattern]) => [unit, remainder.match(pattern)])
    .find(([, found]) => found);
  const unit = unitMatch?.[0] ?? null;
  const unitText = unitMatch?.[1][0] ?? '';
  return { unit, unitText, remainder: remainder.slice(unitText.length).trimStart() };
}

function parseAmount(text) {
  const match = text.match(amountPattern);
  if (!match) return null;
  const first = readNumber(match.groups.first);
  const last = match.groups.last == null ? null : readNumber(match.groups.last);
  if (!Number.isFinite(first) || (last !== null && !Number.isFinite(last))) return null;

  const start = readUnit(text.slice(match[0].length));
  const separator = last === null && start.unit && start.remainder.match(rangeStart);
  if (separator) {
    const endText = start.remainder.slice(separator[0].length);
    const end = endText.match(amountPattern);
    if (end && end.groups.last == null) {
      const bound = readNumber(end.groups.first);
      const endUnit = readUnit(endText.slice(end[0].length));
      if (Number.isFinite(bound) && endUnit.unit) {
        const source = text.slice(0, text.length - endUnit.remainder.length).trimEnd();
        return { ...start, first, last: bound, endUnit, source, remainder: endUnit.remainder };
      }
    }
  }
  const source = text.slice(0, text.length - start.remainder.length).trimEnd();
  return { ...start, first, last, source };
}

export function parseIngredient(line) {
  const trimmed = line.trim().replace(bulletPattern, '');
  const qualifier = trimmed.match(qualifierPattern)?.[0] ?? '';
  let amount = parseMeasure(trimmed.slice(qualifier.length));
  if (!amount || !amount.remainder || /^[.,;:)\d/⁄]/.test(amount.remainder)) return null;
  const amounts = [amount];

  while (amount.unit) {
    const join = amount.remainder.match(/^(?:\+|plus\b|and\b)\s*/i);
    if (!join) break;
    const next = parseMeasure(amount.remainder.slice(join[0].length));
    if (!next?.unit || !next.remainder) break;
    next.join = join[0].trim();
    amounts.push(next);
    amount = next;
  }

  const sourceIngredient = amount.sourceRemainder ?? amount.remainder;
  const sourceMeasure = trimmed.slice(0, trimmed.length - sourceIngredient.length).trimEnd();
  return { qualifier, amounts, ingredient: amount.remainder, sourceMeasure, sourceIngredient };
}

function parseMeasure(text) {
  const amount = parseAmount(text);
  if (!amount?.unit) return amount;
  const leading = amount.remainder.match(/^\/\s*(.+)$/);
  if (leading) {
    const alternative = parseAmount(leading[1]);
    if (alternative?.unit && alternative.remainder) return { ...amount, alternative, remainder: alternative.remainder };
  }
  const trailing = amount.remainder.match(/^(.+?)\s*\/\s*(.+)$/);
  if (trailing && !hasQuantityClause(trailing[1])) {
    const alternative = parseAmount(trailing[2]);
    if (alternative?.unit && !alternative.remainder) {
      return { ...amount, alternative, remainder: trailing[1].trimEnd(), sourceRemainder: amount.remainder };
    }
  }
  return amount;
}

function hasQuantityClause(text) {
  return quantityClause.test(text.replace(parentheticalPattern, ' '));
}

function headingText(line) {
  return line.replace(/^#{1,6}\s+/, '').replace(/^\*\*(.*?)\*\*$/, '$1');
}

export function parseRecipe(text) {
  let servings = null;
  let title = '';
  let inInstructions = false;
  let hasContent = false;
  const rows = [];

  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const [index, line] of lines.entries()) {
    if (inInstructions && line.startsWith('> ')) {
      rows.push({ text: line.slice(2), ingredient: null, section: 'instructions' });
      continue;
    }
    const heading = headingText(line);
    if (servingPattern.test(heading)) {
      servings ??= Number(heading.match(/\d+/)?.[0]) || null;
      continue;
    }
    if (ingredientsHeading.test(heading)) {
      inInstructions = false;
      hasContent = true;
      continue;
    }
    if (instructionsHeading.test(heading)) inInstructions = true;
    const ingredient = inInstructions ? null : parseIngredient(line);

    if (!ingredient && !hasContent && !inInstructions && !title) {
      const next = headingText(lines[index + 1] ?? '');
      const inferredTitle = (servingPattern.test(next) || ingredientsHeading.test(next)) &&
        !line.endsWith(':') && !bulletPattern.test(line) && !/\d|\b(?:to taste|as needed)\b/i.test(line);
      if (/^#\s+/.test(line) || inferredTitle) {
        title = heading;
        continue;
      }
    }
    hasContent = true;
    rows.push({ text: line, ingredient, section: inInstructions ? 'instructions' : 'ingredients' });
  }
  return { title, servings, rows };
}

const mlPerUnit = { cup: 236.588, tbsp: 14.7868, tsp: 4.92892 };
const gramsPerCup = [
  [/^(?:(?:all[- ]purpose|plain) )?flour$/, 120],
  [/^(?:(?:light|dark) )?brown sugar$/, 213],
  [/^(?:powdered|icing|confectioners'?) sugar$/, 113],
  [/^(?:(?:granulated|white|caster) )?sugar$/, 200],
  [/^(?:peanut|almond|nut) butter$/, 256],
  [/^(?:(?:melted|softened|salted|unsalted) )*butter$/, 227],
  [/^(?:(?:raw|uncooked|dry|white|long[- ]grain) )*rice$/, 185],
  [/^(?:(?:whole|skim|low[- ]fat|[12]%|full[- ]fat) )?milk$/, 245],
  [/^(?:(?:hot|cold|warm|boiling|tap|filtered) )?water$/, 237],
  [/^(?:(?:vegetable|canola|olive|extra[- ]virgin olive|neutral|sunflower|avocado) )?oil$/, 216],
  [/^(?:fine )?(?:(?:table|sea) )?salt$/, 288],
  [/^(?:(?:raw|runny) )?honey$/, 340],
];
const fractions = [
  [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'],
  [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'],
];
const fractionSteps = [...fractions.map(([value]) => value), 1];
const metricUnits = new Set(['g', 'ml', 'kg', 'mg', 'cl', 'l']);
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false });
const tinyDecimal = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2, useGrouping: false });
const spelledUnits = /^(cups?|tablespoons?|teaspoons?|(?:fluid )?ounces?|pounds?|(?:kilo|milli)?gram(?:me)?s?|(?:milli|centi)?lit(?:er|re)s?|pints?|quarts?|gallons?)$/i;

function formatUnit(label, singular) {
  if (!spelledUnits.test(label)) return label;
  const stem = label.replace(/s$/i, '');
  return singular ? stem : `${stem}${label === label.toUpperCase() ? 'S' : 's'}`;
}

function roundToFraction(value) {
  const whole = Math.floor(value);
  const rest = value - whole;
  if (whole && rest < 0.1) return whole;
  const step = fractionSteps.reduce((nearest, candidate) =>
    Math.abs(candidate - rest) < Math.abs(nearest - rest) ? candidate : nearest);
  return whole + step;
}

function roundMeasure(value, unit, scaled, converted) {
  if (value && unit && !metricUnits.has(unit)) return roundToFraction(value);
  if (!value || (!scaled && !converted)) return value;
  if (unit === 'g' || unit === 'ml') {
    if (value < 10) return Math.round(value * 10) / 10 || value;
    const step = scaled && unit === 'g' && value > 100 ? 5 : 1;
    return Math.round(value / step) * step;
  }
  if (unit === null) {
    if (value >= 0.5) return Math.round(value * 2) / 2;
    if (value >= 1 / 8) return roundToFraction(value);
  }
  return value;
}

function formatNumber(value) {
  const whole = Math.floor(value);
  const integer = Math.round(value);
  if (value === integer || (integer && Math.abs(value - integer) < 1e-9)) return String(integer);
  const fraction = fractions.find(([part]) => Math.abs(value - whole - part) < 1e-9);
  if (fraction) return `${whole || ''}${whole ? ' ' : ''}${fraction[1]}`;
  return (value < 0.1 ? tinyDecimal : decimal).format(value);
}

function densityFor(ingredient) {
  let rest = ingredient.trim().toLowerCase().replace(/^of\s+/, '');
  const qualifiers = [];
  let leading;
  while ((leading = rest.match(/^\(([^()]*)\)\s*/))) {
    const qualifier = leading[1].trim();
    const isEquivalent = /\p{N}/u.test(qualifier) || qualifier.split(/\s+/).some((word) => readUnit(word).unit);
    if (!isEquivalent) qualifiers.push(qualifier);
    rest = rest.slice(leading[0].length).replace(/^of\s+/, '');
  }
  const base = rest.replace(parentheticalPattern, ' ').split(densityNoteSeparator, 1)[0];
  const name = [...qualifiers, base].join(' ').trim().replace(/\s+/g, ' ');
  return gramsPerCup.find(([pattern]) => pattern.test(name))?.[1];
}

function readEquivalent(content) {
  const text = content.trim();
  const qualifier = text.match(qualifierPattern)?.[0] ?? '';
  const amount = parseAmount(text.slice(qualifier.length));
  return amount?.unit && !amount.remainder ? { ...amount, qualifier } : null;
}

export function scaleIngredient(parsed, factor, mode = 'original') {
  const unscaled = () => ({
    measure: parsed.sourceMeasure, ingredient: parsed.sourceIngredient, converted: false, fallback: false,
  });
  if (factor === 1 && mode === 'original') return unscaled();
  const target = mode === 'grams' ? 'g' : mode === 'ml' ? 'ml' : null;
  const inTargetUnit = (amount) => target && amount?.unit === target && (!amount.endUnit || amount.endUnit.unit === target);
  const converts = (amount) => target && (Object.hasOwn(mlPerUnit, amount.unit) || Object.hasOwn(mlPerUnit, amount.endUnit?.unit));
  const primary = parsed.amounts[0];
  const equivalents = new Map();
  if (parsed.amounts.some((amount) => amount.unit)) {
    for (const { 2: content, index } of parsed.ingredient.matchAll(parentheticalPattern)) {
      if (hasQuantityClause(parsed.ingredient.slice(0, index))) break;
      const equivalent = readEquivalent(content);
      if (equivalent) equivalents.set(index, equivalent);
    }
  }
  const parenthetical = target && parsed.amounts.length === 1 && primary.unit && !inTargetUnit(primary.alternative)
    ? Array.from(equivalents.values()).find(inTargetUnit)
    : null;
  const hideEquivalents = parenthetical || parsed.amounts.some((amount) => converts(amount) || inTargetUnit(amount.alternative));
  if (factor === 1 && target && !hideEquivalents) return unscaled();
  const density = mode === 'grams' ? densityFor(parsed.ingredient) : null;
  let converted = false;
  let fallback = false;
  const convertBound = (value, unit, unitText, original) => {
    const metric = !original && mode !== 'original' && Object.hasOwn(mlPerUnit, unit);
    const toGrams = metric && density != null;
    converted ||= metric;
    fallback ||= metric && mode === 'grams' && !toGrams;
    const multiplier = metric ? mlPerUnit[unit] * (toGrams ? density / mlPerUnit.cup : 1) : 1;
    return { value: value * multiplier, unit: metric ? (toGrams ? 'g' : 'ml') : unit, unitText, metric };
  };
  const formatBound = ({ value, unit, unitText, metric }, roundMetric = metric) => {
    const originalBound = roundMeasure(value, unit, false, roundMetric);
    let rounded = roundMeasure(value * factor, unit, factor !== 1, roundMetric);
    if (factor < 1) rounded = Math.min(rounded, originalBound);
    if (factor > 1) rounded = Math.max(rounded, originalBound);
    const label = metric ? unit : formatUnit(unitText, rounded <= 1);
    return { number: formatNumber(rounded), label, unit, rounded };
  };
  const withUnit = ({ number, label }) => label ? `${number} ${label}` : number;
  const formatAmount = ({ first, last, unit, unitText, endUnit, source }, original = false) => {
    const firstBound = convertBound(first, unit, unitText, original);
    if (last === null) return factor === 1 && !firstBound.metric ? source : withUnit(formatBound(firstBound));
    const lastBound = convertBound(last, endUnit?.unit ?? unit, endUnit?.unitText ?? unitText, original);
    const roundMetric = firstBound.metric || lastBound.metric;
    if (factor === 1 && !roundMetric) return source;
    let start = formatBound(firstBound, roundMetric);
    let end = formatBound(lastBound, roundMetric);
    if (start.unit !== end.unit) return `${withUnit(start)}–${withUnit(end)}`;
    if (start.number === end.number) return withUnit(start);
    if (start.rounded > end.rounded) [start, end] = [end, start];
    return `${start.number}–${withUnit(end)}`;
  };
  const measure = parsed.amounts.map((amount) => {
    const prefix = amount.join ? ` ${amount.join} ` : '';
    const supplied = inTargetUnit(amount.alternative) ? amount.alternative : amount === primary ? parenthetical : null;
    if (supplied) return prefix + (parsed.qualifier ? '' : supplied.qualifier ?? '') + formatAmount(supplied, true);
    const alternative = amount.alternative && !converts(amount) ? ' / ' + formatAmount(amount.alternative, true) : '';
    return prefix + formatAmount(amount) + alternative;
  }).join('');
  const ingredient = equivalents.size
    ? parsed.ingredient.replace(parentheticalPattern, (original, space, _content, index) => {
      const equivalent = equivalents.get(index);
      if (!equivalent) return original;
      return hideEquivalents ? '' : `${space}(${equivalent.qualifier}${formatAmount(equivalent, true)})`;
    }).trim()
    : parsed.ingredient;
  return { measure: `${parsed.qualifier}${measure}`, ingredient, converted, fallback };
}
