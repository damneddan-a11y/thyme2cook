import { verifyUser, reply } from '../lib/auth.js';
import { parseIngredient, toMetric, fahrenheitToCelsius, isoMinutes, formatMinutes, categoriesFor } from '../shared/recipe.js';
// functions/scrape-recipe.js
// Cloudflare Pages Function — scrapes JSON-LD recipe data directly from a URL

export async function onRequestPost(context) {
  const headers = { 'Content-Type': 'application/json' };
  if (!await verifyUser(context.request, context.env)) {
    return reply({ error: 'Please sign in again to use this' }, 401);
  }

  let url;
  try {
    ({ url } = await context.request.json());
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), { status: 400, headers });
  }

  if (!url) return new Response(JSON.stringify({ error: 'url is required' }), { status: 400, headers });

  if (!/^https?:\/\//i.test(url)) return reply({ error: 'Enter a web address starting with https://' }, 400);

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-GB,en;q=0.9',
      },
      redirect: 'follow',
    });

    if (!res.ok) return new Response(JSON.stringify({ error: `Could not fetch page (${res.status})` }), { status: 502, headers });

    const html = await res.text();

    // Extract all JSON-LD blocks
    const jsonLdBlocks = [];
    const regex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    while ((match = regex.exec(html)) !== null) {
      try {
        const parsed = JSON.parse(match[1].trim());
        if (Array.isArray(parsed)) jsonLdBlocks.push(...parsed);
        else if (parsed['@graph']) jsonLdBlocks.push(...parsed['@graph']);
        else jsonLdBlocks.push(parsed);
      } catch { /* skip malformed blocks */ }
    }

    // Find the Recipe block
    const raw = jsonLdBlocks.find(b => {
      const type = b['@type'];
      return type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'));
    });

    if (!raw) {
      return new Response(JSON.stringify({
        error: 'No recipe found on that page. The site may not support automatic import — try adding it manually instead.'
      }), { status: 404, headers });
    }

    const recipe = {
      title:       decode(raw.name || 'Untitled Recipe'),
      source:      extractDomain(url),
      sourceUrl:   url,
      image:       extractImage(raw.image),
      description: raw.description ? decode(raw.description) : null,
      prepTime:    formatMinutes(isoMinutes(raw.prepTime)),
      cookTime:    formatMinutes(isoMinutes(raw.cookTime) || isoMinutes(raw.totalTime)),
      servings:    parseServings(raw.recipeYield),
      categories:  categoriesFor([raw.name, raw.recipeCategory, raw.keywords, raw.recipeCuisine].join(' '),
        isoMinutes(raw.totalTime) || isoMinutes(raw.cookTime)),
      ingredients: normaliseIngredients(raw.recipeIngredient || []),
      steps:       normaliseSteps(raw.recipeInstructions || []),
      emoji:       guessEmoji(raw.name || ''),
      addedAt:     Date.now(),
      favourite:   false,
    };

    return new Response(JSON.stringify(recipe), { status: 200, headers });

  } catch (err) {
    return new Response(JSON.stringify({ error: 'Internal error' }), { status: 500, headers });
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

function extractDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return url; }
}

function extractImage(img) {
  if (!img) return null;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return extractImage(img[0]);
  return img.url || img.contentUrl || null;
}

function parseServings(raw) {
  if (!raw) return 4;
  const val = Array.isArray(raw) ? raw[0] : raw;
  const n = parseInt(String(val));
  return isNaN(n) ? 4 : n;
}

function normaliseIngredients(arr) {
  return arr.map(item => {
    const i = parseIngredient(decode(String(item).replace(/<[^>]+>/g, '')));
    return { amount: toMetric(i.amount), name: i.name };
  }).filter(i => i.name);
}

function decode(s) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°' };
  return String(s).replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => {
    if (e[0] !== '#') return named[e.toLowerCase()] ?? m;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

function normaliseSteps(arr) {
  return arr.flatMap(item => {
    if (typeof item === 'string') return [item];
    if (item['@type'] === 'HowToSection') return normaliseSteps(item.itemListElement || []);
    if (item['@type'] === 'HowToStep') return [item.text || item.name || ''];
    return [item.text || item.description || String(item)];
  }).filter(Boolean).map(s => fahrenheitToCelsius(decode(s.replace(/<[^>]+>/g, '')).trim()));
}

function guessEmoji(title) {
  const t = title.toLowerCase();
  const map = [
    [/pasta|spaghetti|linguine|penne|carbonara|lasagna|lasagne/, '🍝'],
    [/steak|ribeye|sirloin/, '🥩'],
    [/chicken|poultry/, '🍗'],
    [/fish|salmon|cod|tuna|sea bass|trout|prawn|shrimp/, '🐟'],
    [/soup|broth|chowder|bisque/, '🍲'],
    [/salad/, '🥗'],
    [/pizza/, '🍕'],
    [/burger/, '🍔'],
    [/cake|cupcake/, '🎂'],
    [/bread|loaf|sourdough|focaccia/, '🍞'],
    [/cookie|biscuit/, '🍪'],
    [/tart|pie/, '🥧'],
    [/curry|dhal|dal/, '🍛'],
    [/ramen|noodle/, '🍜'],
    [/rice|risotto/, '🍚'],
    [/egg/, '🥚'],
    [/chocolate/, '🍫'],
    [/cheese/, '🧀'],
    [/lamb/, '🫕'],
    [/pork|bacon|pancetta|sausage/, '🥓'],
    [/mushroom/, '🍄'],
    [/tomato/, '🍅'],
    [/lemon|citrus/, '🍋'],
  ];
  for (const [re, emoji] of map) if (new RegExp(`\\b(?:${re.source})(?:s|es)?\\b`).test(t)) return emoji;
  return '🍽';
}
