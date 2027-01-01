// Turns US and imperial measures into metric and British English.
// Runs when recipes are shown, so what is saved in the database stays as it was imported.
import { parseIngredient } from './recipe.js';

  var UNI = { '½': .5, '⅓': 1/3, '⅔': 2/3, '¼': .25, '¾': .75, '⅛': .125, '⅜': .375, '⅝': .625, '⅞': .875 };
  var U = '[½⅓⅔¼¾⅛⅜⅝⅞]';
  var NUM = '(?:\\d+(?:\\s+|-)\\d+\\/\\d+|\\d+\\s*' + U + '|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|\\.\\d+|' + U + ')';
  var RANGE = '(' + NUM + ')(?:\\s*(?:-|–|to|or)\\s*(' + NUM + '))?';
  function num(s) {
    if (s == null) return null;
    s = s.trim();
    var m;
    if ((m = s.match(/^(\d+)(?:\s+|-)(\d+)\/(\d+)$/))) return +m[1] + m[2] / m[3];
    if ((m = s.match(/^(\d+)\/(\d+)$/))) return m[1] / m[2];
    if ((m = s.match(new RegExp('^(\\d*)\\s*(' + U + ')$')))) return (+m[1] || 0) + UNI[m[2]];
    return parseFloat(s);
  }
  function re(src, flags) { return new RegExp(src, flags || 'gi'); }
  function mark(s) { return '\u0001' + s + '\u0002'; }

  function round(v) {
    if (v < 20) return Math.max(1, Math.round(v));
    if (v < 250) return Math.round(v / 5) * 5;
    return Math.round(v / 10) * 10;
  }
  // weights in g and volumes in ml, switching to kg or litres from 1000
  function amount(lo, hi, unit) {
    var big = Math.max(lo, hi || 0) >= 1000;
    var f = function (v) { return big ? +(v / 1000).toFixed(2) : round(v); };
    return f(lo) + (hi ? ' to ' + f(hi) : '') + ' ' + (big ? (unit === 'g' ? 'kg' : 'litres') : unit);
  }

  // [pattern, grams per US cup (0 means measure as liquid)]
  var CUPS = [
    ['mashed bananas?|bananas?, mashed', 225], ['peanut butter|almond butter', 260], ['buttermilk', 0], ['cream cheese', 225], ['sour cream|yog(h)?urt|creme fraiche', 0],
    ['brown sugar', 220], ['powdered sugar|confectioners\'? sugar|icing sugar', 120], ['sugar', 200],
    ['almond flour|ground almonds', 96], ['bread flour', 130], ['whole[ -]?wheat flour|wholemeal flour', 130], ['corn ?starch|corn ?flour', 120], ['flour', 125],
    ['cocoa', 85], ['chocolate chips|chocolate chunks', 170], ['butterscotch', 170],
    ['oats', 90], ['panko', 60], ['bread ?crumbs', 110], ['rice', 185], ['parmesan', 100], ['cheese|cheddar|mozzarella', 115],
    ['honey|maple syrup|corn syrup|molasses|golden syrup', 0],
    ['walnuts|pecans|almonds|hazelnuts|nuts', 120], ['raisins|sultanas|currants', 150], ['blueberries|raspberries', 140], ['peas', 145],
    ['\\bbutter\\b|margarine|shortening|lard', 227],
    ['milk|water|cream|stock|broth|juice|oil|wine|beer|coffee|vinegar|sauce|puree|half.and.half', 0]
  ];
  function lookup(rest) {
    var seg = rest.replace(re('^\\s*(?:plus|and|\\+)\\s+' + NUM + '\\s*(?:tbsps?|tablespoons?|tsps?|teaspoons?)', 'i'), '').replace(/^\s*(?:of\s+)?/, '').split(/[,;.(]|\d|\band\b|\bor\b|\bplus\b/)[0];
    for (var i = 0; i < CUPS.length; i++) if (re(CUPS[i][0], 'i').test(seg)) return { g: CUPS[i][1] };
    return null;
  }
  var LIQUID = /^\s*(?:of\s+)?(?:\w+\s+){0,2}(milk|water|stock|broth|juice|oil|wine|beer|cream(?! cheese)|buttermilk|coffee)\b/i;

  var WORDS = [
    ['all[ -]purpose flour', 'plain flour'], ['self[ -]rising', 'self raising'], ['whole[ -]wheat', 'wholemeal'],
    ['baking soda', 'bicarbonate of soda'], ['(?:powdered|confectioners[\'’]?) sugar', 'icing sugar'], ['superfine sugar', 'caster sugar'],
    ['corn ?starch', 'cornflour'], ['heavy (?:whipping )?cream', 'double cream'], ['half[ -]and[ -]half', 'half milk and half single cream'],
    ['ground (beef|pork|lamb|turkey|chicken)', '$1 mince'], ['cilantro', 'coriander'], ['zucchinis?', 'courgette'], ['eggplants?', 'aubergine'],
    ['arugula', 'rocket'], ['(?:scallions|green onions)', 'spring onions'], ['(?:scallion|green onion)', 'spring onion'],
    ['bell pepper(s?)', 'pepper$1'], ['rutabaga', 'swede'], ['snow peas', 'mangetout'], ['navy beans', 'haricot beans'],
    ['shrimp', 'prawns'], ['golden raisins', 'sultanas'], ['molasses', 'black treacle'], ['corn syrup', 'glucose syrup'],
    ['semi[ -]?sweet chocolate', 'plain chocolate'], ['parchment(?: paper)?', 'baking paper'], ['plastic wrap', 'cling film'],
    ['(?:cookie|baking) sheet(s?)', 'baking tray$1'], ['sheet pan(s?)', 'baking tray$1'], ['(baking|cake|loaf|muffin|springform|bundt) pan(s?)', '$1 tin$2'],
    ['skillet(s?)', 'frying pan$1'], ['dutch oven', 'casserole dish'], ['broiler', 'grill'], ['broil', 'grill'], ['stove ?top', 'hob'],
    ['candy thermometer', 'sugar thermometer']
  ];

  // "200g/7oz" and "1 cup (240 ml)" already carry a metric figure, so keep only that
  var METRIC = '(\\d+(?:\\.\\d+)?\\s*(?:(?:kg|g|ml|litres?|l|cm|mm)(?![a-z])|°\\s*C\\b|C\\b))';
  var SIZE = '(?:' + NUM + '\\s*(?:-|–|to)\\s*)?(?:' + NUM + '\\s*(?:lbs?|pounds?)\\.?\\s*)?' + NUM + '\\s*-?\\s*';
  var IMP = '(?:fl\\.?\\s*oz|oz|ounces?|lbs?|pounds?|cups?|pints?|inch(?:es)?|in(?![a-z]))';
  function dedupe(text) {
    return text
      .replace(re(METRIC + '\\s*(?:\\/\\s*' + SIZE + '(?:' + IMP + '|°\\s*F|F(?![a-z]))\\.?|\\(\\s*(?:about\\s+)?' + SIZE + '(?:' + IMP + '|°\\s*F|F)\\.?\\s*\\))'), function (_, m) { return mark(m); })
      .replace(re(SIZE + IMP + '\\.?\\s*(?:\\/\\s*' + METRIC + '|\\(\\s*(?:about\\s+)?' + METRIC + '\\s*\\))'), function (_, a, b) { return mark(a || b); });
  }

  function units(text, opts) {
    text = dedupe(text);
    // oven and other temperatures
    var frying = /\b(fry|frying|fryer)\b|heat (the )?oil|oil (to|reaches)/i.test(text);
    text = text.replace(re(RANGE + '\\s*(°\\s*F\\b|º\\s*F\\b|℉|degrees?\\s*F(?:ahrenheit)?\\b|F\\b|degrees(?!\\s*C))(?:\\s*[(\\/]\\s*\\d+\\s*(?:°|degrees)?\\s*C\\)?)?'), function (all, a, b, u) {
      var x = num(a), y = num(b), top = y || x;
      if (/^degrees$/i.test(u) && top < 275) return all;
      if (/^f$/i.test(u) && top < 90) return all;
      var oven = x >= 250;
      var c = function (f) { var v = (f - 32) * 5 / 9; return oven ? Math.round(v / 10) * 10 : Math.ceil(v); };
      var out = c(x) + (y ? ' to ' + c(y) : '') + '°C';
      if (oven && !frying) out += ' (' + (c(x) - 20) + (y ? ' to ' + (c(y) - 20) : '') + '°C fan)';
      return mark(out);
    });
    // tin sizes and thicknesses
    var cm = function (i) { var v = i * 2.54; return v < 5 ? Math.round(v * 2) / 2 : Math.round(v); };
    text = text.replace(re('(' + NUM + ')\\s*(?:-?\\s*inch(?:es)?)?\\s*(?:x|×|-?by-?)\\s*(' + NUM + ')\\s*-?\\s*inch(?:es)?\\b'), function (_, a, b) {
      return mark(cm(num(a)) + ' x ' + cm(num(b)) + ' cm');
    });
    text = text.replace(re(RANGE + '\\s*-?\\s*inch(?:es)?\\b'), function (_, a, b) {
      var x = num(a), y = num(b);
      if ((y || x) * 2.54 < 1) return mark(Math.round(x * 25.4) + (y ? ' to ' + Math.round(y * 25.4) : '') + ' mm');
      return mark(cm(x) + (y ? ' to ' + cm(y) : '') + ' cm');
    });
    text = text.replace(/( cm\u0002 (?:square |round )?)pan\b/gi, function (_, a) { return a + mark('tin'); });
    // "2 sticks (1 cup) butter" goes first so the cup inside is not converted as well
    text = text.replace(re(RANGE + '\\s*sticks?\\s*\\([^)]*cups?\\s*\\)(?=[^,.\\d]{0,30}(?:butter|margarine|shortening))'), function (_, a, b) {
      return mark(amount(num(a) * 113, b && num(b) * 113, 'g'));
    });
    // cups
    text = text.replace(re('(?:\\b(half a|a|an|one)|' + RANGE + ')(\\s+(?:heaping|heaped|scant))?[\\s-]*cups?\\b(?![\\s-]*(?:muffin|cupcake))(\\s*\\(\\s*(\\d+)\\s*(g|grams|ml)\\s*\\))?(\\s*\\(\\s*' + NUM + '\\s*sticks?\\s*\\))?'), function (all, word, a, b, heap, given, gv, gu) {
      var args = Array.prototype.slice.call(arguments), whole = args[args.length - 1], at = args[args.length - 2];
      if (given) return mark(gv + ' ' + (gu === 'ml' ? 'ml' : 'g'));
      var x = word ? (/half/i.test(word) ? .5 : 1) : num(a), y = num(b);
      var rest = whole.slice(at + all.length), hit = lookup(rest);
      var per = hit && hit.g ? hit.g : 240;
      return mark(amount(x * per, y && y * per, hit && hit.g ? 'g' : 'ml'));
    });
    // butter sticks
    text = text.replace(re(RANGE + '\\s*sticks?(?:\\s*\\([^)]*cups?\\s*\\))?(?=[^,.\\d]{0,30}(?:butter|margarine|shortening))'), function (_, a, b) {
      return mark(amount(num(a) * 113, b && num(b) * 113, 'g'));
    });
    // pounds and ounces
    text = text.replace(re('(' + NUM + ')\\s*(?:lbs?\\.?|pounds?)\\s*(?:and\\s+)?(' + NUM + ')\\s*(?:oz\\b\\.?|ounces?\\b)'), function (_, p, o) {
      return mark(amount(num(p) * 453.6 + num(o) * 28.35, null, 'g'));
    });
    var unit = function (pattern, per, u) {
      text = text.replace(re(RANGE + '[\\s-]*(?:' + pattern + ')'), function (_, a, b) {
        return mark(amount(num(a) * per, b && num(b) * per, u));
      });
    };
    unit('(?:lbs?\\b\\.?|pounds?\\b)', 453.6, 'g');
    unit('(?:fl\\.?\\s*oz\\b\\.?|fluid ounces?\\b)', 29.57, 'ml');
    text = text.replace(re(RANGE + '[\\s-]*(?:oz\\b\\.?|ounces?\\b)'), function (all, a, b) {
      var args = arguments, rest = args[args.length - 1].slice(args[args.length - 2] + all.length);
      var wet = LIQUID.test(rest), per = wet ? 29.57 : 28.35;
      return mark(amount(num(a) * per, b && num(b) * per, wet ? 'ml' : 'g'));
    });
    unit('pints?\\b', opts.us ? 473 : 568, 'ml');  // a British pint is bigger
    unit('quarts?\\b', 946, 'ml');
    unit('gallons?\\b', 3785, 'ml');
    return text;
  }

  function words(text) {
    text = text.replace(/(\)\s*|\u0002\s+)can(s?)\b/gi, function (_, a, s) { return a + mark('tin' + s); });
    text = text.replace(/(\d\s+)can(s?)\b(?=\s*\()/gi, function (_, n, s) { return n + mark('tin' + s); });
    text = text.replace(/\bcan(s?)\b(?= of\b)/gi, function (_, s) { return mark('tin' + s); });
    WORDS.forEach(function (w) {
      text = text.replace(re('\\b' + w[0] + '\\b'), function (all, g1, g2) {
        var groups = [g1, g2];
        var out = w[1].replace(/\$(\d)/g, function (_, n) { return groups[n - 1] || ''; });
        if (all[0] !== all[0].toLowerCase()) out = out[0].toUpperCase() + out.slice(1);
        return mark(out);
      });
    });
    return text;
  }

  // signs that a recipe is American, which decides the size of a pint
  var US = /\bcups?\b|\bsticks? (?:of )?butter\b|\d\s*°?\s*F\b|all[ -]purpose/i;
  var clean = function (s) { return s.replace(/[\u0001\u0002]/g, ''); };

export function convertRecipe(recipe) {
  const ings = recipe.ingredients || [], steps = (recipe.steps || []).map(String);
  const lines = ings.map(i => [i.amount, i.name].filter(Boolean).join(' '));
  // checked after duplicates go, so a British "180C/350F" doesn't count
  const opts = { us: US.test([...lines, ...steps].map(dedupe).join('\n')) };
  const a = lines.map(l => units(l, opts)), b = steps.map(l => units(l, opts));
  // nothing measured the American way: leave the recipe exactly as it is
  if (![...a, ...b].some(l => l.includes('\u0001'))) return recipe;
  return {
    ...recipe,
    ingredients: ings.map((ing, i) => {
      const out = clean(words(a[i]));
      return out === lines[i] ? ing : parseIngredient(out);
    }),
    steps: b.map(l => clean(words(l))),
  };
}
