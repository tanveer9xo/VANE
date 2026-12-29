// 1.23: the food log redesign (food.js): meal sections from the time of day, starter foods laid over your own, quantities
// (units in half steps, grams for weight foods, the last amount remembered), auto-saved foods, "Save these as a meal",
// Recent and Frequent, the week strip, kcal left / over, and chart data (days not logged included). Old data keeps working.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SECTIONS, sectionAt, sectionOf, groupBySection, isWeightUnit, baseQty, defaultQty, qtyPresets, qtyStep, qtyText, perText,
  myFoods, visibleFoods, resetPackFoods, packFoodChanges, foodEntry, markFoodUsed, autoFood, mealFromAdded, suggestMealTitle, recentItems, relogEntry,
  frequentItems, weekStrip, weekCaption, chartDays, weightAvgSeries, kcalLeft, normalizeIngredient, normalizeEntry, normalizeFoodLog,
  normalizeIngredients, quickEntry, mealEntry, normalizeMeal, entryTotals, dayTotals, mealTotals, searchFood, FOOD_LIMITS,
} from '../js/food.js';
import { STARTER_FOODS, STARTER_IDS, STARTER_TABLE } from '../js/starterfoods.js';
import { migrateBackup, SCHEMA_VERSION } from '../js/model.js';
import { addDays } from '../js/dates.js';

const TODAY = '2026-12-24'; // a Thursday
const at = (hh, mm = 0) => new Date(2026, 11, 24, hh, mm).getTime(); // local time
const egg = normalizeIngredient({ id: 'i-egg', name: 'Egg', unit: 'egg', kcal: 78, protein: 6 });
const paneer = STARTER_FOODS.find((f) => f.id === 's-paneer');

test('sections: the default comes from the time of day (4–11 breakfast, 11–16 lunch, 16–19 snacks, 19–4 dinner)', () => {
  assert.deepEqual(SECTIONS, ['breakfast', 'lunch', 'snacks', 'dinner']);
  const cases = [[4, 'breakfast'], [7, 'breakfast'], [10, 'breakfast'], [11, 'lunch'], [15, 'lunch'], [16, 'snacks'], [18, 'snacks'],
    [19, 'dinner'], [23, 'dinner'], [0, 'dinner'], [3, 'dinner']];
  for (const [hh, s] of cases) assert.equal(sectionAt(at(hh, hh === 3 ? 59 : 0)), s, `${hh}:00 → ${s}`);
  assert.equal(sectionAt(at(10, 59)), 'breakfast');
  // An entry keeps its own section; old entries (no section) get one from their time.
  assert.equal(sectionOf({ section: 'dinner', at: at(8) }), 'dinner');
  assert.equal(sectionOf({ at: at(13) }), 'lunch');
  assert.equal(sectionOf({ section: 'brunch', at: at(17) }), 'snacks', 'an unknown section falls back to the time');
  const e = normalizeEntry({ id: 'e1', kcal: 100, at: at(8), section: 'lunch' });
  assert.equal(e.section, 'lunch');
  assert.equal('section' in normalizeEntry({ id: 'e2', kcal: 100, at: at(8), section: 'x' }), false, 'an invalid section is dropped');
  const groups = groupBySection([
    normalizeEntry({ id: 'a', kcal: 300, protein: 20, at: at(8) }),
    normalizeEntry({ id: 'b', kcal: 200, protein: 10, at: at(13), section: 'dinner' }),
    normalizeEntry({ id: 'c', kcal: 100, protein: 5, at: at(20), servings: 2 }),
  ]);
  assert.deepEqual(groups.map((g) => [g.section, g.entries.map((x) => x.id), g.totals.kcal, g.totals.protein]),
    [['breakfast', ['a'], 300, 20], ['lunch', [], 0, 0], ['snacks', [], 0, 0], ['dinner', ['b', 'c'], 400, 20]]);
});

test('starter foods: about 50 everyday foods, sensible numbers, each with a unit; weight foods per gram with a usual amount', () => {
  assert.ok(STARTER_FOODS.length >= 40 && STARTER_FOODS.length <= 60, `${STARTER_FOODS.length} starter foods`);
  assert.equal(STARTER_IDS.size, STARTER_FOODS.length, 'unique ids');
  for (const name of ['Egg (boiled)', 'Egg white', 'Roti', 'Paratha (plain)', 'Cooked rice', 'Dal', 'Rajma', 'Chole', 'Paneer', 'Tofu (firm)',
    'Soya chunks (dry)', 'Chicken breast (cooked)', 'Fish (cooked)', 'Curd (dahi)', 'Milk (toned)', 'Banana', 'Apple', 'Oats (dry)', 'Idli',
    'Plain dosa', 'Poha', 'Upma', 'Peanuts (roasted)', 'Almonds', 'Peanut butter', 'Moong sprouts', 'Green salad', 'Bread (white)',
    'Boiled potato', 'Sweet potato (boiled)', 'Buttermilk (chaas)', 'Protein bar']) {
    assert.ok(STARTER_FOODS.some((f) => f.name === name), `has ${name}`);
  }
  for (const f of STARTER_FOODS) {
    assert.deepEqual(normalizeIngredient(f), f, `${f.name} is a valid saved food as it is`);
    assert.ok(f.unit, `${f.name} has a unit`);
    const t = foodEntry(f, defaultQty(f), { id: 'e', now: 1 });
    assert.ok(t.kcal >= 4 * (t.protein ?? 0) - 1, `${f.name}: kcal covers its protein (${t.kcal} kcal, ${t.protein} g)`);
    assert.ok(t.kcal <= 800, `${f.name}: one usual serving is under 800 kcal`);
  }
  assert.deepEqual([paneer.unit, paneer.serving, paneer.kcal, paneer.protein], ['g', 100, 2.65, 0.18]);
  assert.equal(STARTER_TABLE.find((r) => r.id === 's-paneer').kcal, 265, 'the table is per 100 g');
  assert.deepEqual([STARTER_FOODS.find((f) => f.id === 's-soya').serving, STARTER_FOODS.find((f) => f.id === 's-milk').serving, STARTER_FOODS.find((f) => f.id === 's-oats').serving], [30, 250, 40]);
});

test('1.24: your foods are the ones you saved or used (starter foods live in the packs); edit, hide, reset', () => {
  assert.deepEqual(myFoods([]), [], 'nothing saved: no foods of your own (the starter foods are in the packs, foodpacks.js)');
  const mine = normalizeIngredient({ ...STARTER_FOODS[0], kcal: 80, name: 'Egg (large)' });
  const hidden = normalizeIngredient({ ...STARTER_FOODS[1], hidden: true });
  const stored = [mine, hidden, egg];
  const list = myFoods(stored);
  assert.equal(list.length, 3);
  assert.deepEqual([mine.starter, mine.pack], [true, 'basic'], 'a copy of a starter food knows it is one, and its pack');
  assert.equal(list.find((f) => f.id === 's-egg').kcal, 80, 'your edit is your copy');
  assert.equal(visibleFoods(list).some((f) => f.id === 's-egg-white'), false, 'hidden ones are left out');
  assert.equal(visibleFoods(list).some((f) => f.id === 'i-egg'), true);
  assert.deepEqual(packFoodChanges(stored), { edited: 1, hidden: 1 });
  // Reset: pack foods go back to how they shipped (shown again); your own foods stay; how often you used one stays;
  // a copy made only by hiding it goes.
  const used = normalizeIngredient({ ...STARTER_FOODS[3], kcal: 1, uses: 4, lastUsed: 9, lastQty: 3 });
  const after = resetPackFoods([...stored, used]);
  assert.deepEqual(after.map((f) => f.id), ['s-egg', 'i-egg', 's-roti']);
  assert.deepEqual([after[2].kcal, after[2].uses, after[2].lastQty, after[2].hidden], [STARTER_FOODS[3].kcal, 4, 3, undefined]);
  assert.equal(after.find((f) => f.id === 's-egg').kcal, 78);
  assert.deepEqual(packFoodChanges(after), { edited: 0, hidden: 0 });
});

test('1.24: a starter food used in 1.23 (no carbs or fat) shows the carbs and fat it ships with now, while unchanged', () => {
  const roti = STARTER_FOODS.find((f) => f.id === 's-roti');
  const old = normalizeIngredient({ ...roti, carbs: null, fat: null, uses: 3, lastQty: 2 }); // as 1.23 saved it
  assert.deepEqual([old.carbs, old.fat], [null, null], 'the saved copy is not changed');
  assert.deepEqual(myFoods([old]).map((f) => [f.carbs, f.fat]), [[18, 3]]);
  const edited = normalizeIngredient({ ...old, kcal: 130 });
  assert.deepEqual(myFoods([edited]).map((f) => [f.carbs, f.fat]), [[null, null]], 'edited: your numbers stay as you typed them');
});

test('quantities: unit foods step by halves, weight foods take grams; the last amount is remembered', () => {
  assert.equal(isWeightUnit('g'), true);
  assert.equal(isWeightUnit(' ML '), true);
  assert.equal(isWeightUnit('100 g'), false, 'a unit called "100 g" is a unit (1.22 data)');
  assert.equal(isWeightUnit('egg'), false);
  assert.deepEqual([baseQty(egg), defaultQty(egg), qtyStep(egg)], [1, 1, 0.5]);
  assert.deepEqual(qtyPresets(egg), [0.5, 1, 1.5, 2]);
  assert.deepEqual([baseQty(paneer), defaultQty(paneer), qtyStep(paneer)], [100, 100, 10]);
  assert.deepEqual(qtyPresets(paneer), [50, 100, 150, 200]);
  assert.deepEqual(qtyPresets(STARTER_FOODS.find((f) => f.id === 's-milk')), [125, 250, 375, 500]);
  const e = foodEntry(paneer, 150, { section: 'lunch', id: 'e-p', now: 5 });
  assert.deepEqual([e.name, e.kcal, e.protein, e.servings, e.foodId, e.section], ['Paneer', 397.5, 27, 1, 's-paneer', 'lunch']);
  assert.deepEqual(e.ingredients, [{ name: 'Paneer', qty: 150, unit: 'g', kcal: 397.5, protein: 27, carbs: 1.8, fat: 31.2 }]);
  const used = markFoodUsed(paneer, 150, 77);
  assert.deepEqual([used.uses, used.lastUsed, used.lastQty, used.starter], [1, 77, 150, true]);
  assert.equal(defaultQty(used), 150, 'next time it starts at 150 g');
  assert.equal(qtyText(150, 'g'), '150 g');
  assert.equal(qtyText(2, 'roti'), '2 roti');
  assert.equal(qtyText(1.5, ''), '1.5 servings');
  assert.equal(perText(paneer), '100 g = 265 kcal, 18 g protein');
  assert.equal(perText(egg), '1 egg = 78 kcal, 6 g protein');
  assert.equal(perText(egg, { proteinOnly: true }), '1 egg = 6 g protein');
  // Invalid remembered numbers are dropped, never stored.
  const bad = normalizeIngredient({ id: 'i-x', name: 'X', unit: 'g', kcal: 1, lastQty: -3, serving: 'lots', uses: 2.5, hidden: 'yes', starter: 1, auto: 'true' });
  assert.deepEqual(['lastQty', 'serving', 'uses', 'hidden', 'starter', 'auto'].filter((k) => k in bad), []);
});

test('auto-save: a named quick add becomes a saved food (found in Foods next time); no name, no food; no duplicates', () => {
  const r = autoFood({ name: 'Paneer tikka', kcal: 320, protein: 22, carbs: null, fat: null }, STARTER_FOODS, { id: 'i-pt', now: 9 });
  assert.equal(r.created, true);
  assert.deepEqual([r.food.id, r.food.name, r.food.unit, r.food.kcal, r.food.protein, r.food.auto], ['i-pt', 'Paneer tikka', 'serving', 320, 22, true]);
  assert.deepEqual(searchFood([], visibleFoods(myFoods([r.food])), 'tikka').ingredients.map((f) => f.id), ['i-pt'], 'found in Foods');
  assert.equal(autoFood({ name: '', kcal: 100 }, [], {}), null, 'no name: nothing saved');
  // The same name again: no second food. An auto-saved one takes the newest numbers; one you made or a starter is left as it is.
  const again = autoFood({ name: ' paneer TIKKA ', kcal: 300, protein: 20 }, [r.food], { id: 'i-2' });
  assert.deepEqual([again.created, again.updated, again.food.id, again.food.kcal], [false, true, 'i-pt', 300]);
  const starter = autoFood({ name: 'roti', kcal: 150, protein: 4 }, STARTER_FOODS, { id: 'i-3' });
  assert.deepEqual([starter.created, starter.updated, starter.food.id, starter.food.kcal], [false, false, 's-roti', 110]);
  // Logged from it: the food's id is on the entry, so Recent and Frequent can find it.
  const e = foodEntry(r.food, 1, { id: 'e-1', now: 1, section: 'dinner' });
  assert.deepEqual([e.kcal, e.protein, e.foodId], [320, 22, 'i-pt']);
});

test('“Save these as a meal”: the items added in one go become a meal, named from the section; logging it again gives the same totals', () => {
  const added = [
    foodEntry(STARTER_FOODS.find((f) => f.id === 's-egg'), 2, { id: 'e-a', now: 1, section: 'breakfast' }),
    foodEntry(STARTER_FOODS.find((f) => f.id === 's-roti'), 2, { id: 'e-b', now: 2, section: 'breakfast' }),
    quickEntry({ name: 'Chai', kcal: 70, protein: 2, servings: 1.5 }, 'e-c', 3),
  ];
  const m = mealFromAdded(added, 'Breakfast', { id: 'm-1', now: 10 });
  assert.deepEqual([m.id, m.title, m.uses, m.lastUsed], ['m-1', 'Breakfast', 1, 10]);
  assert.deepEqual(m.ingredients.map((l) => [l.name, l.qty, l.unit, l.kcal]), [['Egg (boiled)', 2, 'egg', 156], ['Roti', 2, 'roti', 220], ['Chai', 1.5, 'serving', 105]]);
  assert.deepEqual(mealTotals(m), { kcal: 481, protein: 21, carbs: 37.2, fat: 16.6 });
  assert.equal(entryTotals(mealEntry(m, { id: 'e-x' })).kcal, dayTotals(added).kcal, 'one tap next time logs the same');
  assert.equal(suggestMealTitle('breakfast', []), 'Breakfast');
  assert.equal(suggestMealTitle('breakfast', [m]), 'Breakfast (2)');
  assert.equal(suggestMealTitle('dinner', [m]), 'Dinner');
  assert.equal(mealFromAdded([], 'X'), null, 'nothing added: no meal');
});

test('Recent and Frequent: what you logged before, newest first, once each; most used foods and meals', () => {
  const meal = normalizeMeal({ id: 'm-bf', title: 'Egg breakfast', kcal: 400, protein: 25, uses: 6, lastUsed: 50 });
  const log = {
    [addDays(TODAY, -40)]: [quickEntry({ name: 'Old', kcal: 1 }, 'e-old', 1)],
    [addDays(TODAY, -2)]: [mealEntry(meal, { id: 'e-1', now: 10 }), foodEntry(egg, 2, { id: 'e-2', now: 11 }), quickEntry({ name: 'Tea', kcal: 30 }, 'e-3', 12)],
    [TODAY]: [foodEntry(egg, 3, { id: 'e-4', now: 20 }), quickEntry({ name: '', kcal: 50 }, 'e-5', 21), quickEntry({ name: 'tea', kcal: 35 }, 'e-6', 22)],
  };
  const recent = recentItems(log, TODAY);
  assert.deepEqual(recent.map((r) => r.entry.id), ['e-6', 'e-4', 'e-1'], 'newest first, one per food or meal or name, unnamed and 30+ days old left out');
  // A meal used lately (saved from "Save these as a meal", or logged) is in Recent too, by when it was used.
  const saved = normalizeMeal({ id: 'm-new', title: 'Breakfast', kcal: 450, protein: 27, uses: 1, lastUsed: new Date(2026, 11, 24, 8).getTime() });
  const withMeal = recentItems(log, TODAY, { meals: [saved, { ...meal, lastUsed: 5 }, normalizeMeal({ id: 'm-old', title: 'Old', kcal: 1, uses: 1, lastUsed: new Date(2026, 10, 1).getTime() })] });
  assert.deepEqual(withMeal.map((r) => r.key), ['m:m-new', 'n:tea', 'f:i-egg', 'm:m-bf'], 'a saved meal by when it was used; one already logged appears once; older than 30 days left out');
  assert.equal(withMeal[0].meal.id, 'm-new');
  const again = relogEntry(recent[1].entry, { section: 'snacks', id: 'e-new', now: 99 });
  assert.deepEqual([again.id, again.at, again.section, again.name, again.kcal, again.foodId], ['e-new', 99, 'snacks', 'Egg', 234, 'i-egg']);
  const foods = [{ ...egg, uses: 6, lastUsed: 80 }, { ...egg, id: 'i-b', name: 'B', uses: 0 }, { ...egg, id: 'i-c', name: 'C', uses: 2, lastUsed: 90 }];
  const freq = frequentItems([meal], foods, 8);
  assert.deepEqual(freq.map((x) => `${x.kind}:${x.item.id}`), ['food:i-egg', 'meal:m-bf', 'food:i-c'], 'used at least once; most uses, then most recent');
  assert.equal(frequentItems([meal], foods, 1).length, 1);
  assert.equal(frequentItems([meal], [{ ...egg, uses: 9, hidden: true }]).length, 1, 'hidden foods are not offered');
});

test('the week strip: 7 days from the week start, kcal and protein per logged day, not logged as empty, the caption over logged days', () => {
  const log = {
    '2026-12-21': [quickEntry({ name: 'a', kcal: 2000, protein: 150 }, 'a', 1)], // Mon
    '2026-12-22': [quickEntry({ name: 'b', kcal: 1800, protein: 130 }, 'b', 1), quickEntry({ name: 'c', kcal: 200, protein: 10 }, 'c', 2)],
    '2026-12-24': [quickEntry({ name: 'd', kcal: 1900, protein: 140 }, 'd', 1)], // Thu, today
    '2026-12-26': [quickEntry({ name: 'future', kcal: 9999 }, 'f', 1)], // after today: not counted
  };
  const s = weekStrip(log, '2026-12-22', { weekStartsOn: 1, today: TODAY, target: 2150 });
  assert.deepEqual(s.days.map((d) => d.date), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  assert.deepEqual(s.days.map((d) => d.kcal), [2000, 2000, null, 1900, null, null, null]);
  assert.deepEqual(s.days.map((d) => d.logged), [true, true, false, true, false, false, false]);
  assert.deepEqual(s.days.map((d) => d.isToday), [false, false, false, true, false, false, false]);
  assert.deepEqual(s.days.map((d) => d.selected), [false, true, false, false, false, false, false]);
  assert.equal(s.days[4].future, true);
  assert.equal(s.max, Math.round(2150 * 1.1), 'the scale reaches past the target');
  assert.equal(s.days[0].frac, 2000 / s.max);
  assert.equal(s.targetFrac, 2150 / s.max);
  assert.deepEqual([s.kcal, s.protein, s.logged, s.counted], [1967, 143.3, 3, 4]);
  // 1.24.1: one short line ("Avg 1,248 kcal, 71 g protein, 2 days logged").
  assert.equal(weekCaption(s), 'Avg 1,967 kcal, 143.3 g protein, 3 days logged');
  assert.equal(weekCaption(s, { proteinOnly: true }), 'Avg 143.3 g protein, 3 days logged');
  assert.equal(weekCaption(weekStrip({ '2026-12-21': log['2026-12-21'] }, '2026-12-22', { weekStartsOn: 1, today: TODAY })), 'Avg 2,000 kcal, 150 g protein, 1 day logged');
  // 1.24.1: a day past the target is flagged (amber and striped on screen); none without a target.
  assert.deepEqual(weekStrip({ ...log, '2026-12-23': [quickEntry({ name: 'big', kcal: 2600, protein: 90 }, 'g', 1)] }, '2026-12-22', { weekStartsOn: 1, today: TODAY, target: 2150 }).days.map((d) => d.over), [false, false, true, false, false, false, false]);
  assert.ok(weekStrip(log, '2026-12-22', { weekStartsOn: 1, today: TODAY }).days.every((d) => d.over === false));
  const past = weekStrip(log, '2026-12-14', { weekStartsOn: 1, today: TODAY, target: null });
  assert.equal(weekCaption(past), 'Nothing logged that week');
  // 1.23.1: this week with nothing logged (on its first day too) reads plainly, without "0 of 1 days".
  assert.equal(weekCaption(weekStrip({}, '2026-12-21', { weekStartsOn: 1, today: '2026-12-21' })), 'Nothing logged yet this week');
  assert.equal(weekCaption(weekStrip({}, TODAY, { weekStartsOn: 1, today: TODAY })), 'Nothing logged yet this week');
  assert.equal(past.targetFrac, null);
  const sun = weekStrip(log, '2026-12-22', { weekStartsOn: 0, today: TODAY });
  assert.equal(sun.days[0].date, '2026-12-20', 'follows your week start');
});

test('kcal left or over, in neutral words', () => {
  assert.deepEqual(kcalLeft(310, 2150), { value: 1840, over: false });
  assert.deepEqual(kcalLeft(2470, 2150), { value: 320, over: true });
  assert.deepEqual(kcalLeft(2150, 2150), { value: 0, over: false });
  assert.equal(kcalLeft(100, null), null);
});

test('chart data: every day in the range, days not logged as gaps, a 7-day average over logged days, bodyweight 7-day average', () => {
  const log = {
    '2026-12-18': [quickEntry({ name: 'a', kcal: 2000, protein: 100 }, 'a', 1)],
    '2026-12-20': [quickEntry({ name: 'b', kcal: 1600, protein: 140 }, 'b', 1)],
    '2026-12-24': [quickEntry({ name: 'c', kcal: 2300, protein: 160 }, 'c', 1)],
  };
  const days = chartDays(log, '2026-12-18', TODAY);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map((d) => d.logged), [true, false, true, false, false, false, true]);
  assert.deepEqual(days.map((d) => d.kcal), [2000, null, 1600, null, null, null, 2300]);
  assert.deepEqual(days.map((d) => d.avg7), [2000, 2000, 1800, 1800, 1800, 1800, 1967], 'average of logged days in the 7 days up to each day');
  assert.equal(days[6].protein, 160);
  // Before the range counts toward the average too.
  assert.equal(chartDays({ ...log, '2026-12-17': [quickEntry({ name: 'z', kcal: 1000 }, 'z', 1)] }, '2026-12-18', '2026-12-18')[0].avg7, 1500);
  assert.equal(chartDays({}, '2026-12-18', TODAY).every((d) => !d.logged && d.avg7 == null), true, 'nothing logged: all gaps');
  const body = [{ date: '2026-12-10', weight: 80 }, { date: '2026-12-19', weight: 79 }, { date: '2026-12-21', weight: 78 }];
  const w = weightAvgSeries(body, '2026-12-18', TODAY);
  assert.deepEqual(w.map((p) => p.avg), [null, 79, 79, 78.5, 78.5, 78.5, 78.5]);
  assert.deepEqual(w.map((p) => p.weighed), [false, true, false, true, false, false, false]);
});

test('old data keeps working: 1.22 entries and foods read the same, new fields are optional and checked on import', () => {
  const old = { id: 'e-old', name: 'Toast', kcal: 120, protein: 4, servings: 1, at: at(9) };
  assert.deepEqual(normalizeEntry(old), { ...old, carbs: null, fat: null, kcalCalc: false }, 'no section added to stored data');
  assert.equal(sectionOf(normalizeEntry(old)), 'breakfast');
  const oldIng = { id: 'i-1', name: 'Rice', unit: '100 g', kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, createdAt: 5 };
  assert.deepEqual(normalizeIngredient(oldIng), oldIng, 'a 1.22 ingredient is unchanged');
  const file = {
    schemaVersion: SCHEMA_VERSION, sessions: [],
    foodLog: { [TODAY]: [{ ...old, section: 'dinner', foodId: 's-egg' }, { id: 'e-bad', kcal: 5, section: '<script>', foodId: '__proto__' }] },
    foodIngredients: [{ ...STARTER_FOODS[0], hidden: true, uses: 3, lastUsed: 9, lastQty: 2 }, { id: 'i-a', name: 'Mine', unit: 'serving', kcal: 100, auto: true }],
  };
  const b = migrateBackup(JSON.parse(JSON.stringify(file)), TODAY);
  assert.deepEqual(b.foodLog[TODAY].map((e) => [e.section, e.foodId]), [['dinner', 's-egg'], [undefined, undefined]]);
  assert.deepEqual([b.foodIngredients[0].hidden, b.foodIngredients[0].starter, b.foodIngredients[0].lastQty, b.foodIngredients[1].auto], [true, true, 2, true]);
  assert.deepEqual(migrateBackup(JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [], foodLog: b.foodLog, foodIngredients: b.foodIngredients })), TODAY).foodIngredients, b.foodIngredients, 'round-trips');
  assert.equal(SCHEMA_VERSION, 12, 'no schema bump');
  assert.ok(normalizeIngredients(Array.from({ length: FOOD_LIMITS.savedIngredients + 5 }, (_, i) => ({ id: `i${i}`, name: `F${i}`, kcal: 1 }))).length <= FOOD_LIMITS.savedIngredients);
  assert.deepEqual(Object.keys(normalizeFoodLog({ [TODAY]: [{ id: 'q', kcal: 1, section: 'lunch' }] })[TODAY][0]).includes('section'), true);
});
