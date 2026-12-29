// Food packs (1.24): a read-only catalog of foods, searched where it is, never copied into your data until you use
// it. Logging, editing, "Add to my foods" or hiding a pack food copies it into your Foods under the same id (store.js),
// so what you logged never changes if a pack changes in a later version. Backups hold only your own and used foods.
//
//   data/foods/indian.json  Indian dishes, numbers for one regular portion (Small, Regular, Large = 0.75, 1, 1.5)
//   data/foods/global.json  American and global dishes, the same way
//   data/foods/basic.json   Basic ingredients per 100 g, from USDA FoodData Central (public domain, CC0 1.0)
//   + the starter foods (starterfoods.js), each in its pack, shown first
//
// Built by tools/foodpacks/build.mjs. Precached by the service worker, so search works offline. Pure functions apart
// from loadCatalog() (which fetches the three files once). Tests in tests/foodpacks.test.js.
import { STARTER_FOODS } from './starterfoods.js';

export const PACKS = Object.freeze([
  { id: 'indian', name: 'Indian', short: 'Indian', file: 'data/foods/indian.json', about: 'Home and restaurant dishes: rotis, dals, curries, rice, dosas, snacks, sweets and chai, in portions.' },
  { id: 'global', name: 'American and global', short: 'Global', file: 'data/foods/global.json', about: 'Burgers, pizza, sandwiches, pasta, breakfast, sushi, noodles, salads and shakes, in portions.' },
  { id: 'basic', name: 'Basic ingredients', short: 'Basic', file: 'data/foods/basic.json', about: 'Single foods per 100 g, raw and cooked: meat, fish, eggs, dairy, grains, beans, vegetables, fruit, nuts and oils.' },
]);
export const PACK_IDS = Object.freeze(PACKS.map((p) => p.id));
export const PACK_NAME = Object.freeze(Object.fromEntries(PACKS.map((p) => [p.id, p.name])));
export const PACK_SHORT = Object.freeze(Object.fromEntries(PACKS.map((p) => [p.id, p.short])));
/** Packs whose foods come in portions (Small, Regular, Large). */
export const DISH_PACKS = new Set(['indian', 'global']);
export const PORTIONS = Object.freeze([{ qty: 0.75, label: 'Small' }, { qty: 1, label: 'Regular' }, { qty: 1.5, label: 'Large' }]);
export const USDA_CREDIT = 'Basic ingredients: USDA FoodData Central (SR Legacy, April 2018), public domain (CC0 1.0).';
export const DISH_NOTE = 'approximate, edit to match yours';

/**
 * Words that mean the same food. A food whose name (or its own extra words) holds one of these gets all of them, so
 * "chapati" finds Roti and "lady finger" finds Okra. Several words in one entry ("bell pepper") match as a phrase.
 */
export const SYNONYMS = Object.freeze([
  ['roti', 'chapati', 'chapatti', 'phulka'],
  ['curd', 'dahi', 'yoghurt', 'yogurt'],
  ['paneer', 'cottage cheese'],
  ['capsicum', 'bell pepper', 'bell peppers'],
  ['brinjal', 'eggplant', 'baingan', 'aubergine'],
  ['okra', 'bhindi', 'lady finger', 'ladyfinger', 'ladies finger'],
  ['coriander', 'cilantro', 'dhania', 'dhaniya'],
  ['maida', 'all-purpose flour', 'all purpose flour', 'plain flour', 'refined flour'],
  ['atta', 'whole wheat flour', 'wholemeal flour'],
  ['ghee', 'clarified butter'],
  ['chickpea', 'chickpeas', 'chole', 'chhole', 'chana', 'garbanzo'],
  ['kidney bean', 'kidney beans', 'rajma'],
  ['lentil', 'lentils', 'dal', 'daal', 'dhal'],
  ['rice', 'chawal'],
  ['potato', 'potatoes', 'aloo', 'alu'],
  ['spinach', 'palak'],
  ['soya chunks', 'soy chunks', 'soy nuggets', 'soya nuggets', 'textured soy protein'],
  ['soy', 'soya'],
  ['prawn', 'prawns', 'shrimp'],
  ['mutton', 'goat'],
  ['mince', 'minced', 'keema', 'kheema'],
  ['cauliflower', 'gobi', 'phool gobi'],
  ['peas', 'matar', 'mutter'],
  ['semolina', 'sooji', 'suji', 'rava'],
  ['fenugreek', 'methi'],
  ['buttermilk', 'chaas', 'chhach'],
  ['omelette', 'omelet'],
  ['fries', 'french fries'],
]);

// ---------- text matching ----------

/** Lower case, accents and apostrophes gone: "Crème" → "creme", "Shepherd's" → "shepherds". */
export const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '');
/** The words of a text, folded. */
export const wordsOf = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

const GROUPS = SYNONYMS.map((g) => g.map((m) => wordsOf(m)));
const hasPhrase = (words, phrase) => {
  for (let i = 0; i + phrase.length <= words.length; i++) if (phrase.every((w, j) => words[i + j] === w)) return true;
  return false;
};

const INDEX = new WeakMap();
/**
 * The search index of one food or meal (memoised per object): its name's words, and every word it can be found by
 * (its name, its own extra words, a meal's ingredient names, and the synonyms those hold).
 */
export function indexOf(item) {
  let ix = INDEX.get(item);
  if (ix) return ix;
  const name = wordsOf(item.name ?? item.title);
  const own = [...name, ...wordsOf(item.syn), ...(item.ingredients ?? []).flatMap((l) => wordsOf(l.name))];
  const all = new Set(own);
  for (const g of GROUPS) if (g.some((p) => hasPhrase(own, p))) for (const p of g) for (const w of p) all.add(w);
  ix = { name, nameText: name.join(' '), tokens: [...all], text: [...own].join(' ') };
  INDEX.set(item, ix);
  return ix;
}

/** A query, ready to match: its words and the whole of it. */
export const parseQuery = (q) => { const words = wordsOf(q); return { words, full: words.join(' ') }; };

/**
 * How well an item matches (lower is better), or -1 for no match:
 *   0 its name starts with the query  ·  1 every word starts a word of its name  ·  2 …or a synonym or extra word
 *   3 every word (3+ letters) is inside its name or extra words ("nut" finds peanuts)
 */
export function matchRank(item, { words, full }) {
  if (!words.length) return -1;
  const ix = indexOf(item);
  if (ix.nameText.startsWith(full)) return 0;
  if (words.every((w) => ix.name.some((t) => t.startsWith(w)))) return 1;
  if (words.every((w) => ix.tokens.some((t) => t.startsWith(w)))) return 2;
  if (words.every((w) => w.length >= 3 && ix.text.includes(w))) return 3;
  return -1;
}

// ---------- the catalog ----------

const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * The catalog from the three pack files (as parsed JSON) and the starter foods. Each food is a saved-food record
 * (food.js: numbers per one unit, per gram for g/ml), with `pack`, and for search `syn` (extra words) and `order`.
 * → { items (the starter foods first, then each pack file in order), byId, counts: { pack: n } }
 *   A file that is missing or of an unknown format is left out (its pack is then empty).
 */
export function buildCatalog(files, starters = STARTER_FOODS) {
  const items = [];
  const byId = new Map();
  const add = (f) => { if (byId.has(f.id)) return; byId.set(f.id, f); items.push(f); };
  for (const s of starters) if (PACK_IDS.includes(s.pack)) add({ ...s }); // the everyday ones first, in every view
  for (const p of PACK_IDS) {
    const file = files?.[p];
    if (!file || file.format !== 1 || !Array.isArray(file.rows)) continue;
    for (const r of file.rows) {
      if (p === 'basic') {
        const [id, name, kcal, protein, carbs, fat, serving, fdcId] = r;
        add({ id, name, unit: 'g', kcal: r3(kcal / 100), protein: r3(protein / 100), carbs: r3(carbs / 100), fat: r3(fat / 100), createdAt: 0, pack: p, serving, fdcId });
      } else {
        const [id, name, unit, kcal, protein, carbs, fat, syn] = r;
        add({ id, name, unit, kcal, protein, carbs, fat, createdAt: 0, pack: p, ...(syn ? { syn } : {}) });
      }
    }
  }
  items.forEach((f, i) => { f.order = i; Object.freeze(f); });
  const counts = Object.fromEntries(PACK_IDS.map((p) => [p, items.filter((f) => f.pack === p).length]));
  return { items, byId, counts };
}

/** The foods of the packs that are on, leaving out those you have a copy of (`skip`: their ids). */
export const packFoods = (cat, { packsOff = [], skip = new Set(), pack = null } = {}) => (cat?.items ?? []).filter((f) => !packsOff.includes(f.pack) && !skip.has(f.id) && (!pack || f.pack === pack));

/**
 * Search everything, ranked: your meals and foods first (best match, then most used, then most recent), then recent
 * entries that are not a saved meal or food, then the packs (best match, then the everyday starter foods, then shorter
 * names, then pack order).
 *   meals, foods (yours, hidden ones left out), recent (food.js recentItems), cat (buildCatalog or null)
 *   skip: ids of pack foods you have a copy of (visible or hidden): never shown from the pack
 * → [{ kind: 'meal' | 'food' | 'recent' | 'pack', item | entry, rank, group: 'mine' | 'recent' | 'pack' }]
 */
export function searchAll(query, { meals = [], foods = [], recent = [], cat = null, packsOff = [], skip = new Set() } = {}) {
  const q = parseQuery(query);
  if (!q.words.length) return [];
  const mine = [];
  for (const m of meals) { const rank = matchRank(m, q); if (rank >= 0) mine.push({ kind: 'meal', item: m, rank, group: 'mine' }); }
  for (const f of foods) { const rank = matchRank(f, q); if (rank >= 0) mine.push({ kind: 'food', item: f, rank, group: 'mine' }); }
  mine.sort((a, b) => a.rank - b.rank || (b.item.uses ?? 0) - (a.item.uses ?? 0) || (b.item.lastUsed ?? 0) - (a.item.lastUsed ?? 0) || String(a.item.name ?? a.item.title).localeCompare(String(b.item.name ?? b.item.title)));
  const mineIds = new Set(mine.map((x) => `${x.kind === 'meal' ? 'm' : 'f'}:${x.item.id}`));
  const ownIds = new Set([...meals.map((m) => `m:${m.id}`), ...foods.map((f) => `f:${f.id}`)]);
  const rec = [];
  for (const r of recent) {
    if (!r.entry || ownIds.has(r.key) || mineIds.has(r.key) || (r.entry.foodId && (skip.has(r.entry.foodId) || cat?.byId.has(r.entry.foodId)))) continue;
    const rank = matchRank(r.entry, q);
    if (rank >= 0) rec.push({ kind: 'recent', entry: r.entry, key: r.key, rank, group: 'recent' });
  }
  rec.sort((a, b) => a.rank - b.rank || b.entry.at - a.entry.at);
  const pack = [];
  for (const f of packFoods(cat, { packsOff, skip })) { const rank = matchRank(f, q); if (rank >= 0) pack.push({ kind: 'pack', item: f, rank, group: 'pack' }); }
  pack.sort((a, b) => a.rank - b.rank || (b.item.starter ? 1 : 0) - (a.item.starter ? 1 : 0) || a.item.name.length - b.item.name.length || a.item.order - b.item.order);
  return [...mine, ...rec, ...pack];
}

let loading = null;
/**
 * The catalog, fetched once (from the service worker's cache when offline). A pack file that can't be read is left
 * out, so search still works with the others. → Promise<catalog>
 */
export function loadCatalog({ fetchImpl = globalThis.fetch, base = import.meta.url } = {}) {
  if (!loading) {
    loading = Promise.all(PACKS.map(async (p) => {
      try {
        const res = await fetchImpl(new URL(`../${p.file}`, base));
        return [p.id, res.ok ? await res.json() : null];
      } catch { return [p.id, null]; }
    })).then((pairs) => buildCatalog(Object.fromEntries(pairs)));
  }
  return loading;
}
/** For tests: forget the loaded catalog. */
export const resetCatalog = () => { loading = null; };
