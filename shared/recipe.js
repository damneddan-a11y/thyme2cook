// Ingredient, quantity, tag and unit logic shared by the browser and the Pages Functions.
const FRACTIONS = { '½': 1/2, '⅓': 1/3, '⅔': 2/3, '¼': 1/4, '¾': 3/4, '⅛': 1/8, '⅜': 3/8, '⅝': 5/8, '⅞': 7/8 };
const F = '½⅓⅔¼¾⅛⅜⅝⅞';
// one number: "1 1/2", "1½", "1/2", "1.5", "1,000", "½"
const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\s*[${F}]|\\d+\\/\\d+|\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?|[${F}])`;
const UNIT = '(?:(?:fl\\.?\\s?oz|fluid ounces?|kilograms?|grams?|kg|g|millilitres?|milliliters?|litres?|liters?|ml|l|tablespoons?|teaspoons?|tbsps?|tbs|tsps?|cups?|ounces?|oz|pounds?|lbs?|cm|x)(?![a-z]))';
const QTY = `${NUM}(?:\\s*(?:-|–|to)\\s*${NUM})?`;
const LINE = new RegExp(`^\\s*(${QTY}(?:\\s*${UNIT}\\.?)?)(?=\\s|$|[,(])\\s*(?:of\\s+)?`, 'i');

export function parseIngredient(line) {
  const text = String(line).replace(/\s+/g, ' ').trim();
  const m = text.match(LINE);
  if (!m || m[0].length >= text.length) return { amount: '', name: text };
  return { amount: m[1].trim(), name: text.slice(m[0].length).trim() };
}

export function toNumber(s) {
  s = s.replace(/,/g, '').trim();
  let m = s.match(new RegExp(`^(\\d*)\\s*([${F}])$`));
  if (m) return Number(m[1] || 0) + FRACTIONS[m[2]];
  m = s.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if (m) return Number(m[1] || 0) + Number(m[2]) / Number(m[3]);
  return Number(s);
}

export function formatNumber(n) {
  if (n >= 20) return String(Math.round(n));
  const whole = Math.floor(n + 0.001), rest = n - whole;
  const hit = Object.entries(FRACTIONS).find(([, v]) => Math.abs(v - rest) < 0.02);
  if (hit) return (whole || '') + hit[0];
  return String(Math.round(n * 100) / 100);
}

export function scaleAmount(amount, ratio) {
  if (!amount) return '';
  if (Math.abs(ratio - 1) < 1e-9) return String(amount);
  return String(amount).replace(new RegExp(NUM, 'g'), m => {
    const n = toNumber(m);
    return Number.isFinite(n) ? formatNumber(n * ratio) : m;
  });
}

const round = n => n >= 100 ? Math.round(n / 5) * 5 : Math.round(n);
export function toMetric(amount) {
  const m = String(amount).match(new RegExp(`^(${NUM})(?:\\s*(?:-|–|to)\\s*(${NUM}))?\\s*(fl\\.?\\s?oz|fluid ounces?|ounces?|oz|pounds?|lbs?|cups?)\\.?$`, 'i'));
  if (!m) return amount;
  const u = m[3].toLowerCase();
  const [factor, unit] = /^(fl|fluid)/.test(u) ? [29.57, 'ml'] : /^(oz|ounce)/.test(u) ? [28.35, 'g'] : /^(lb|pound)/.test(u) ? [453.6, 'g'] : [240, 'ml'];
  const values = [m[1], m[2]].filter(Boolean).map(v => round(toNumber(v) * factor));
  return values.join('-') + unit;
}

export function fahrenheitToCelsius(step) {
  return String(step).replace(/(\d{3})\s*(?:°\s*F\b|degrees?\s+F(?:ahrenheit)?\b|F\b)/g,
    (_, f) => `${Math.round((f - 32) * 5 / 9 / 5) * 5}°C`);
}

// ISO 8601 durations ("P0DT1H30M") to minutes, null if unknown
export function isoMinutes(iso) {
  const m = String(iso || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/i);
  if (!m) return null;
  const mins = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return mins || null;
}
export function formatMinutes(mins) {
  if (!mins) return null;
  const h = Math.floor(mins / 60), m = mins % 60;
  return [h && `${h} hr`, m && `${m} min`].filter(Boolean).join(' ');
}

export function categoriesFor(text, totalMins) {
  const t = String(text).toLowerCase(), cats = [];
  if (totalMins && totalMins <= 30) cats.push('quick');
  if (/\b(vegan|vegetarian|veggie)\b/.test(t)) cats.push('vegetarian');
  if (/\b(cakes?|bread|baking|bakes?|pastry|biscuits?|cookies?|tarts?|loaf|scones?|muffins?|brownies?)\b/.test(t)) cats.push('baking');
  if (totalMins > 90) cats.push('weekend');
  return cats;
}

// Fixes lines saved by the old parser, which read "2 large eggs" as "2 l" + "arge eggs".
const CUT = {
  l: /^(arge|emons?|imes?|eeks?|amb|evel|oaf|oaves|ittle|ong|eftover)\b/,
  g: /^(arlic|reen|inger|ood|enerous|herkins?|rapefruit|elatine)\b/,
};
export function repairIngredient(ing) {
  const amount = String(ing.amount || ''), name = String(ing.name || '');
  const cut = amount.match(/^(.*\d|.*[½¼¾])\s+([lg])$/i);
  if (cut && CUT[cut[2].toLowerCase()].test(name)) return parseIngredient(`${cut[1]} ${cut[2]}${name}`);
  if (amount && /^[./]\d/.test(name)) return parseIngredient(amount + name);
  return null;
}

// Which words in a method step refer to which ingredient. "medium onion" is found by "onion",
// "cloves garlic" by "garlic", as long as only one ingredient could be meant.
const FORM_WORDS = /\s+(cubes?|granules|powder|cloves?|sauce|leaves|sprigs?)$/;
function aliasesFor(name) {
  const full = String(name || '').replace(/[,(].*$/, '').trim().toLowerCase();
  const out = new Set([full]);
  for (const base of [full, full.replace(FORM_WORDS, '')]) {
    const words = base.split(/\s+/);
    words.forEach((_, i) => out.add(words.slice(i).join(' ')));
  }
  [...out].forEach(a => out.add(a.endsWith('oes') ? a.slice(0, -2) : a.endsWith('s') ? a.slice(0, -1) : a + (a.endsWith('o') ? 'es' : 's')));
  const generic = /^(cubes?|granules?|powders?|cloves?|sauces?|leaf|leaves|sprigs?)$/;
  return { full, all: [...out].filter(a => a.length > 2 && !generic.test(a)) };
}

export function matchIngredients(text, ingredients) {
  const list = ingredients.map(i => aliasesFor(i.name));
  const owner = new Map();
  list.forEach(({ all }, idx) => all.forEach(a => owner.set(a, owner.has(a) && owner.get(a) !== idx ? null : idx)));
  list.forEach(({ full }, idx) => { if (full.length > 2) owner.set(full, idx); });
  const names = [...owner].filter(([, idx]) => idx !== null).map(([a]) => a).sort((a, b) => b.length - a.length);
  if (!names.length) return [{ text }];
  const re = new RegExp(`\\b(${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi');
  return text.split(re).map((part, i) => i % 2 ? { text: part, idx: owner.get(part.toLowerCase()) } : { text: part });
}
