// 1.24: food packs (foodpacks.js and the data/foods/*.json files): a read-only catalog searched where it is, with
// synonyms, ranked after your own meals and foods and recent entries; pack foods are copied into your Foods only when
// used (so a later catalog change never changes what you logged); packs can be turned off; backups hold only your own
// and used foods. The browser suite (tests/browser/e2e.mjs) covers the same through the real store and screens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import {
  buildCatalog, searchAll, matchRank, parseQuery, packFoods, fold, PACKS, PACK_IDS, SYNONYMS, DISH_PACKS, loadCatalog, resetCatalog,
} from '../js/foodpacks.js';
import {
  normalizeIngredient, normalizeFoodSettings, normalizeEntry, foodEntry, markFoodUsed, myFoods, visibleFoods, defaultQty, qtyPresets,
  qtyChoices, isPortionFood, lineFromIngredient, recentItems, normalizeIngredients, FOOD_LIMITS,
} from '../js/food.js';
import { STARTER_FOODS, STARTER_IDS } from '../js/starterfoods.js';
import { migrateBackup } from '../js/model.js';

const read = (p) => readFileSync(new URL(`../data/foods/${p}.json`, import.meta.url), 'utf8');
const files = Object.fromEntries(PACK_IDS.map((p) => [p, JSON.parse(read(p))]));
const cat = buildCatalog(files);
const byName = (name) => cat.items.find((f) => f.name === name);
const names = (results, group = 'pack') => results.filter((x) => x.group === group).map((x) => x.item?.name ?? x.entry?.name);

test('the catalog: three packs, the sizes asked for, the starter foods merged in, every file small', () => {
  assert.deepEqual(PACKS.map((p) => p.name), ['Indian', 'American and global', 'Basic ingredients']);
  assert.ok(cat.counts.basic >= 550 && cat.counts.basic <= 750, `${cat.counts.basic} basic ingredients (about 600)`);
  assert.ok(cat.counts.indian >= 120, `${cat.counts.indian} Indian dishes (120 or more)`);
  assert.ok(cat.counts.global >= 80, `${cat.counts.global} American and global dishes (80 or more)`);
  assert.equal(cat.items.length, cat.counts.basic + cat.counts.indian + cat.counts.global);
  for (const s of STARTER_FOODS) assert.equal(cat.byId.get(s.id)?.pack, s.pack, `${s.name} is in the ${s.pack} pack`);
  // Starter foods first in their pack, then the file's order.
  const indian = packFoods(cat, { pack: 'indian' });
  assert.ok(indian.slice(0, STARTER_FOODS.filter((s) => s.pack === 'indian').length).every((f) => STARTER_IDS.has(f.id)));
  const gz = gzipSync(read('basic')).length;
  assert.ok(gz < 150 * 1024, `basic.json is ${Math.round(gz / 1024)} KB gzipped (under 150 KB)`);
  for (const p of PACK_IDS) assert.equal(files[p].format, 1);
  assert.match(files.basic.source, /USDA FoodData Central.*CC0/);
});

test('every catalog food has all four numbers, a unit and a name that fits; no duplicate ids; each is a valid saved food', () => {
  const ids = new Set();
  for (const f of cat.items) {
    assert.ok(!ids.has(f.id), `duplicate id ${f.id}`);
    ids.add(f.id);
    assert.match(f.id, /^[A-Za-z0-9_-]{1,60}$/, `${f.id}: a valid id`);
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) assert.ok(Number.isFinite(f[k]) && f[k] >= 0, `${f.name}: ${k} is a number (${f[k]})`);
    assert.ok(f.name && f.name.length <= FOOD_LIMITS.name, `${f.name}: name fits`);
    assert.ok(f.unit && f.unit.length <= FOOD_LIMITS.unit, `${f.name}: unit "${f.unit}"`);
    const n = normalizeIngredient(f);
    assert.ok(n, `${f.name} normalises`);
    assert.equal(n.pack, f.pack, `${f.name} keeps its pack when copied`);
    assert.deepEqual(['kcal', 'protein', 'carbs', 'fat'].map((k) => n[k]), ['kcal', 'protein', 'carbs', 'fat'].map((k) => f[k]), `${f.name}: numbers copied exactly`);
    const t = lineFromIngredient(f, defaultQty(f));
    assert.ok(t.kcal <= 1200, `${f.name}: one usual amount is at most 1,200 kcal (${t.kcal})`);
  }
  // A dish's numbers add up (4 kcal per g protein and carbs, 9 per g fat, within 15%).
  for (const f of cat.items.filter((x) => DISH_PACKS.has(x.pack))) {
    const k = 4 * f.protein + 4 * f.carbs + 9 * f.fat;
    assert.ok(Math.abs(k - f.kcal) / f.kcal <= 0.15, `${f.name}: ${f.kcal} kcal vs ${Math.round(k)} from its macros`);
  }
  // No brand names in the dish packs (no all-capital words like a trade mark).
  for (const f of cat.items) assert.doesNotMatch(f.name, /\b[A-Z]{4,}\b/, `${f.name}: no brand-style capitals`);
  // Basic ingredients are per 100 g in the file, stored per gram, with a usual amount and the USDA record id.
  const raw = files.basic.rows.find((r) => r[1] === 'Chicken breast, raw');
  const f = cat.byId.get(raw[0]);
  assert.deepEqual([f.unit, f.kcal, f.protein, f.serving, f.fdcId, raw[2]], ['g', 1.2, 0.225, 120, raw[7], 120]);
});

test('search: synonyms, case and accent insensitive, prefix and word matching', () => {
  const find = (q) => names(searchAll(q, { cat }));
  const pairs = [
    ['chapati', 'Roti'], ['phulka', 'Roti'], ['dahi', 'Curd (dahi)'], ['yoghurt', 'Yogurt, plain whole milk'], ['curd', 'Greek yogurt, plain nonfat'],
    ['cottage cheese', 'Paneer'], ['capsicum', 'Bell pepper, red, raw'], ['brinjal', 'Eggplant (brinjal), raw'], ['aubergine', 'Baingan bharta'],
    ['eggplant', 'Baingan bharta'], ['baingan', 'Eggplant (brinjal), cooked'], ['lady finger', 'Okra (bhindi), raw'], ['okra', 'Bhindi masala'],
    ['bhindi', 'Okra (bhindi), cooked'], ['cilantro', 'Coriander leaves (cilantro)'], ['coriander', 'Coriander leaves (cilantro)'],
    ['maida', 'All-purpose flour (maida)'], ['all-purpose flour', 'All-purpose flour (maida)'], ['atta', 'Whole wheat flour (atta)'],
    ['whole wheat flour', 'Whole wheat flour (atta)'], ['clarified butter', 'Ghee'], ['ghee', 'Ghee (clarified butter)'], ['chickpeas', 'Chole'],
    ['chole', 'Chickpeas, cooked'], ['chana', 'Chickpeas, cooked'], ['kidney beans', 'Rajma'], ['rajma', 'Kidney beans, cooked'],
    ['lentils', 'Dal tadka'], ['dal', 'Lentils, cooked'], ['chawal', 'Rice, white long-grain, cooked'], ['rice', 'Rajma chawal'],
    ['aloo', 'Potato, boiled (without skin)'], ['potato', 'Aloo gobi'], ['palak', 'Spinach (palak), raw'], ['spinach', 'Palak paneer'],
    ['soya chunks', 'Soya chunks (dry)'], ['soy nuggets', 'Soya chunks (dry)'], ['soy nuggets', 'Soya chunks curry'],
  ];
  for (const [q, want] of pairs) assert.ok(find(q).includes(want), `“${q}” finds ${want} (found ${find(q).slice(0, 5).join(', ')}…)`);
  // Case, accents and apostrophes don't matter; any word can start the match; every word must match.
  assert.ok(find('JALAPEÑO').includes('Jalapeño, raw') && find('jalapeno').includes('Jalapeño, raw'));
  assert.ok(find('shepherds').includes("Shepherd's pie"));
  assert.equal(find('chick bre')[0].startsWith('Chicken breast'), true, `“chick bre”: ${find('chick bre')[0]}`);
  assert.equal(find('tikka pan')[0], 'Paneer tikka', 'words in any order');
  assert.equal(find('paneer zzz').length, 0, 'every word must match');
  assert.equal(find('').length, 0);
  // The name starting with the query ranks first; then a word starting with it; then synonyms; then inside a word.
  const roti = byName('Roti');
  assert.deepEqual([matchRank(roti, parseQuery('rot')), matchRank(byName('Missi roti'), parseQuery('roti')), matchRank(roti, parseQuery('chapati')), matchRank(byName('Peanuts, raw'), parseQuery('nut'))], [0, 1, 2, 3]);
  assert.equal(find('roti')[0], 'Roti');
  assert.equal(find('egg')[0].startsWith('Egg'), true);
  assert.equal(fold('Crème Brûlée'), 'creme brulee');
  // Every synonym group finds something.
  for (const g of SYNONYMS) assert.ok(g.some((w) => find(w).length), `${g.join('/')} finds a food`);
});

test('search is fast on the full catalog (well under 50 ms a query)', () => {
  const qs = ['p', 'pa', 'pan', 'paneer', 'chicken breast', 'dal', 'rice', 'lady finger', 'x', 'roti ghee', 'milk', 'a', 'soy nuggets'];
  searchAll('warm', { cat });
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) for (const q of qs) searchAll(q, { cat });
  const each = (performance.now() - t0) / (10 * qs.length);
  assert.ok(each < 10, `${each.toFixed(2)} ms a query here (the browser suite checks a slowed-down phone)`);
});

test('ranking: your meals and foods first (most used first), then recent entries, then the packs', () => {
  const myDal = normalizeIngredient({ id: 'i-dal', name: 'Mom’s dal', unit: 'katori', kcal: 160, protein: 9, uses: 1 });
  const usedDal = normalizeIngredient({ id: 'i-dal2', name: 'Dal (office canteen)', unit: 'plate', kcal: 300, protein: 12, uses: 7 });
  const meal = { id: 'm-1', title: 'Dal chawal', ingredients: [{ name: 'Dal', qty: 1, unit: 'katori', kcal: 150, protein: 8 }], uses: 2, lastUsed: 5 };
  const log = { '2026-12-28': [normalizeEntry({ id: 'e-1', name: 'Dal at a friend’s', kcal: 200, protein: 8, at: 10 })] };
  const recent = recentItems(log, '2026-12-28');
  const r = searchAll('dal', { meals: [meal], foods: [myDal, usedDal], recent, cat });
  assert.deepEqual(r.slice(0, 4).map((x) => [x.group, x.item?.name ?? x.item?.title ?? x.entry.name]),
    [['mine', 'Dal (office canteen)'], ['mine', 'Dal chawal'], ['mine', 'Mom’s dal'], ['recent', 'Dal at a friend’s']]);
  assert.ok(r.slice(4).every((x) => x.group === 'pack') && r.length > 10, 'then the packs');
  assert.deepEqual(r.filter((x) => x.group === 'pack').slice(0, 1).map((x) => x.item.name), ['Dal'], 'the pack’s best match first');
  // A recent entry of a saved food or a pack food is not listed twice.
  const fromPack = { '2026-12-28': [foodEntry(byName('Dal'), 1, { id: 'e-2', now: 20 })] };
  assert.equal(searchAll('dal', { recent: recentItems(fromPack, '2026-12-28'), cat }).filter((x) => x.group === 'recent').length, 0);
});

test('copy on use: a pack food logged is copied into your foods; a later pack change never changes it or what you logged', () => {
  const dosa = byName('Masala dosa');
  const entry = foodEntry(dosa, 1, { id: 'e-d', now: 1, section: 'breakfast' });
  const copy = markFoodUsed(dosa, 1, 2); // what store.logFood saves
  assert.deepEqual([copy.id, copy.pack, copy.uses, copy.lastQty, copy.kcal], [dosa.id, 'indian', 1, 1, 300]);
  // The pack changes in a later version (new numbers, new name):
  const changed = structuredClone(files);
  const next = buildCatalog(changed, STARTER_FOODS.map((s) => (s.id === dosa.id ? { ...s, kcal: 999, name: 'Masala dosa (new)' } : s)));
  assert.equal(next.byId.get(dosa.id).kcal, 999);
  assert.deepEqual([entry.kcal, entry.name, entry.ingredients[0].kcal], [300, 'Masala dosa', 300], 'the entry is a snapshot');
  assert.deepEqual(myFoods([copy]).map((f) => [f.name, f.kcal]), [['Masala dosa', 300]], 'your copy keeps the numbers you used');
  // Your copy hides the pack's version (no duplicate), whichever numbers the pack has now.
  const found = searchAll('masala dosa', { foods: [copy], cat: next, skip: new Set([copy.id]) });
  assert.deepEqual(found.filter((x) => x.item?.id === dosa.id).map((x) => [x.group, x.item.kcal]), [['mine', 300]]);
  // A dish logs in portions; a basic ingredient in grams from its usual amount; the last amount is remembered.
  const butterChicken = byName('Butter chicken');
  assert.deepEqual([isPortionFood(butterChicken), qtyPresets(butterChicken), qtyChoices(butterChicken).map((c) => c.label), defaultQty(butterChicken)], [true, [0.75, 1, 1.5], ['Small', 'Regular', 'Large'], 1]);
  const rice = byName('Rice, white long-grain, cooked');
  assert.deepEqual([isPortionFood(rice), defaultQty(rice), qtyPresets(rice)], [false, 160, [80, 160, 240, 320]]);
  assert.equal(defaultQty(markFoodUsed(rice, 200, 3)), 200);
  assert.equal(defaultQty(markFoodUsed(butterChicken, 1.5, 3)), 1.5);
  assert.equal(isPortionFood(byName('Roti')), false, 'starter foods keep their ½, 1, 1½, 2');
});

test('pack toggling: a pack turned off leaves search and browsing; your copies of its foods stay; the setting is optional', () => {
  const on = names(searchAll('roti', { cat }));
  assert.ok(on.includes('Roti') && on.includes('Butter naan') === false);
  const off = searchAll('roti', { cat, packsOff: ['indian'] });
  assert.ok(!names(off).some((n) => /roti/i.test(n) && cat.items.find((f) => f.name === n)?.pack === 'indian'), 'no Indian foods (starter roti included)');
  const myRoti = markFoodUsed(byName('Roti'), 2, 1);
  const withCopy = searchAll('roti', { foods: [myRoti], cat, packsOff: ['indian'], skip: new Set([myRoti.id]) });
  assert.deepEqual(names(withCopy, 'mine'), ['Roti'], 'yours stays');
  assert.equal(packFoods(cat, { packsOff: ['indian', 'global', 'basic'] }).length, 0);
  assert.equal(packFoods(cat, { packsOff: ['basic'] }).every((f) => f.pack !== 'basic'), true);
  // settings.food.packsOff: valid pack ids only, left out when none are off (old settings read back unchanged).
  assert.deepEqual(normalizeFoodSettings({ enabled: true, packsOff: ['basic', 'nope', 'indian', '__proto__'] }).packsOff, ['indian', 'basic']);
  assert.equal('packsOff' in normalizeFoodSettings({ enabled: true, packsOff: [] }), false);
  assert.equal('packsOff' in normalizeFoodSettings({ enabled: true }), false);
  assert.equal('packsOff' in normalizeFoodSettings({ packsOff: 'basic' }), false);
});

test('backups hold only your own and used foods, never the catalog; old exports read back unchanged', async () => {
  const store = await import('../js/store.js');
  const used = [markFoodUsed(byName('Butter chicken'), 1, 5), markFoodUsed(byName('Roti'), 2, 6), normalizeIngredient({ id: 'i-mine', name: 'Mine', unit: 'serving', kcal: 100 })];
  store.state.foodIngredients = used;
  const exp = store.exportPayload();
  assert.deepEqual(exp.foodIngredients.map((f) => f.id), [byName('Butter chicken').id, 's-roti', 'i-mine'], 'only the 3 you have, not the ~900 in the packs');
  assert.ok(JSON.stringify(exp).length < 20000);
  assert.equal(JSON.stringify(exp).includes('Mysore pak'), false);
  // A pack copy round-trips with its pack; a 1.23 export (no pack fields, no packsOff) reads back as it was.
  const back = migrateBackup(JSON.parse(JSON.stringify(exp)), '2026-12-29');
  assert.deepEqual(back.foodIngredients, exp.foodIngredients);
  const old = normalizeIngredients([{ id: 'i-a', name: 'Old', unit: 'serving', kcal: 100, protein: 5, createdAt: 1 }]);
  assert.deepEqual(old, [{ id: 'i-a', name: 'Old', unit: 'serving', kcal: 100, protein: 5, carbs: null, fat: null, createdAt: 1 }]);
  assert.equal(normalizeIngredient({ id: 'i-b', name: 'B', kcal: 1, pack: 'elsewhere' }).pack, undefined, 'an unknown pack is dropped');
  store.state.foodIngredients = [];
});

test('loading: one fetch per pack file, cached; a file that fails leaves that pack empty and the rest working', async () => {
  resetCatalog();
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    if (String(url).endsWith('global.json')) throw new Error('offline and not cached');
    const name = String(url).match(/(\w+)\.json$/)[1];
    return { ok: true, json: async () => files[name] };
  };
  const c = await loadCatalog({ fetchImpl, base: 'https://example.test/VANE/js/foodpacks.js' });
  assert.deepEqual(asked, ['https://example.test/VANE/data/foods/indian.json', 'https://example.test/VANE/data/foods/global.json', 'https://example.test/VANE/data/foods/basic.json'], 'relative to the app, so it works under /VANE/');
  assert.equal(c.counts.indian, cat.counts.indian);
  assert.equal(c.counts.global, STARTER_FOODS.filter((s) => s.pack === 'global').length, 'only its starter foods');
  await loadCatalog({ fetchImpl });
  assert.equal(asked.length, 3, 'fetched once');
  resetCatalog();
  // A hidden copy keeps a pack food out of search; visibleFoods leaves it out of yours.
  const hidden = normalizeIngredient({ ...byName('Gulab jamun'), hidden: true });
  assert.equal(visibleFoods(myFoods([hidden])).length, 0);
  assert.equal(names(searchAll('gulab', { cat, skip: new Set([hidden.id]) })).length, 0);
});
