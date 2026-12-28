// 1.22: the food log (food.js): quick add, calculated kcal, validation, meals made of ingredients, snapshots, ranking and
// search, copy a day, targets and the calorie floor note, protein-only, weeks over logged days, bodyweight trend and the
// cut check, CSV, and backups old and new.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readQuickAdd, kcalFromMacros, normalizeLine, scaleLine, lineFromIngredient, ingredientFromLine, sumLines, mealTotals, normalizeMeal,
  normalizeIngredient, normalizeEntry, normalizeFoodLog, normalizeFoodSettings, quickEntry, mealEntry, mealFromEntry, entryTotals, dayTotals,
  copyEntries, rankMeals, searchFood, markUsed, duplicateMeal, foodTargets, proteinLeft, weekSummary, recentWeeks, weeklyWeightChange,
  weightSeries, cutCheck, foodRows, FOOD_CSV_HEADER, lineText, FOOD_LIMITS, KCAL_FLOOR,
} from '../js/food.js';
import { migrateBackup, SCHEMA_VERSION, pickSettings, DEFAULT_SETTINGS } from '../js/model.js';
import { addDays } from '../js/dates.js';

const TODAY = '2026-12-24'; // a Thursday
const egg = normalizeIngredient({ id: 'i-egg', name: 'Egg', unit: 'egg', kcal: 78, protein: 6, carbs: 0.6, fat: 5.3 });
const roti = normalizeIngredient({ id: 'i-roti', name: 'Roti', unit: 'roti', kcal: 120, protein: 3.5, carbs: 20, fat: 3 });
const rice = { name: 'Rice', qty: 150, unit: 'g', kcal: 195, protein: 4, carbs: 42, fat: 0.4 };
const breakfast = () => normalizeMeal({ id: 'm-bf', title: 'Egg breakfast', ingredients: [lineFromIngredient(egg, 3), lineFromIngredient(roti, 2)], createdAt: 1 });
const lunch = () => normalizeMeal({ id: 'm-lunch', title: 'Chicken and rice', ingredients: [{ name: 'Chicken breast', qty: 200, unit: 'g', kcal: 330, protein: 62 }, rice], createdAt: 2 });

test('quick add: kcal required, macros optional, 4/4/9 when kcal is blank (marked calculated)', () => {
  assert.deepEqual(readQuickAdd({ name: ' Banana ', kcal: '105', protein: '', servings: 1 }).values, { name: 'Banana', kcal: 105, kcalCalc: false, protein: null, carbs: null, fat: null, servings: 1 });
  const calc = readQuickAdd({ name: 'Shake', kcal: '', protein: '25', carbs: '10', fat: '2', servings: '1' }).values;
  assert.equal(calc.kcal, 4 * 25 + 4 * 10 + 9 * 2);
  assert.equal(calc.kcalCalc, true);
  assert.equal(kcalFromMacros({ protein: 30 }), 120);
  assert.match(readQuickAdd({ name: 'x', kcal: '' }).error, /Enter the calories/);
  assert.equal(readQuickAdd({ kcal: '12,5' }).values.kcal, 12.5, 'a comma works as the decimal point');
  assert.equal(readQuickAdd({ kcal: '250', servings: '1.5' }).values.servings, 1.5);
  assert.equal(readQuickAdd({ name: 'x'.repeat(80), kcal: 1 }).values.name.length, 60, 'name up to 60 characters');
});

test('validation: kcal 0–5000, macros 0–500 g, no NaN or negatives, servings above 0', () => {
  for (const kcal of ['-1', '5001', 'abc', 'NaN', 'Infinity']) assert.equal(readQuickAdd({ kcal }).field, 'kcal', `kcal ${kcal}`);
  assert.equal(readQuickAdd({ kcal: '0' }).values.kcal, 0);
  assert.equal(readQuickAdd({ kcal: '5000' }).values.kcal, 5000);
  for (const k of ['protein', 'carbs', 'fat']) {
    assert.equal(readQuickAdd({ kcal: 100, [k]: '-3' }).field, k);
    assert.equal(readQuickAdd({ kcal: 100, [k]: '501' }).field, k);
  }
  assert.equal(readQuickAdd({ kcal: 100, servings: '0' }).field, 'servings');
  assert.equal(readQuickAdd({ kcal: 100, servings: '21' }).field, 'servings');
  assert.equal(readQuickAdd({ protein: '500', carbs: '500', fat: '400' }).field, 'kcal', 'calculated over 5000 is refused');
  // Stored data is cleaned the same way: out-of-range numbers become empty, an entry with nothing to count is dropped.
  assert.equal(normalizeEntry({ id: 'e1', kcal: -5, protein: 'x' }), null);
  assert.equal(normalizeEntry({ id: 'e1', kcal: 9999, protein: 20 }).kcal, null);
  assert.equal(normalizeEntry({ id: '<bad id>', kcal: 10 }), null);
  assert.equal(normalizeEntry({ id: 'e1', kcal: 10, name: '<img src=x onerror=alert(1)>' }).name, '<img src=x onerror=alert(1)>', 'text is kept as text (shown with textContent)');
  assert.equal(normalizeEntry({ id: 'e1', kcal: 10, name: 'a\u0000b\nc' }).name, 'a b c', 'control characters removed');
});

test('protein-only mode: protein required instead of kcal; calories may stay empty', () => {
  assert.match(readQuickAdd({ kcal: '300' }, { proteinOnly: true }).error, /protein/);
  const v = readQuickAdd({ protein: '30' }, { proteinOnly: true }).values;
  assert.equal(v.protein, 30);
  assert.equal(v.kcal, 120, 'still worked out from the macros given (calculated), just not shown');
  const t = foodTargets({ proteinOnly: true, kcal: 900 }, null);
  assert.equal(t.floorNote, null, 'no calorie note in protein-only mode');
});

test('totals: entries × servings, a day’s sum, protein left', () => {
  const a = quickEntry({ name: 'Oats', kcal: 150, protein: 5, carbs: 27, fat: 3, servings: 2 }, 'e-a', 1);
  const b = quickEntry({ name: 'Whey', kcal: 120, protein: 24, servings: 1.5 }, 'e-b', 2);
  assert.deepEqual(entryTotals(a), { kcal: 300, protein: 10, carbs: 54, fat: 6 });
  assert.deepEqual(dayTotals([a, b]), { kcal: 480, protein: 46, carbs: 54, fat: 6, entries: 2 });
  assert.deepEqual(dayTotals([]), { kcal: 0, protein: 0, carbs: 0, fat: 0, entries: 0 });
  assert.equal(proteinLeft(46, { protein: { lo: 140, hi: 175 } }), 94);
  assert.equal(proteinLeft(200, { protein: { lo: 140, hi: 175 } }), 0, 'never negative');
  assert.equal(proteinLeft(46, { protein: null }), null);
});

test('meals: totals are the sum of ingredients and follow every change; no ingredients → its own numbers', () => {
  const m = breakfast();
  assert.deepEqual(mealTotals(m), { kcal: 78 * 3 + 120 * 2, protein: 25, carbs: 41.8, fat: 21.9 });
  // Change an ingredient's quantity: its numbers scale, and the meal's totals with them.
  m.ingredients[0] = scaleLine(m.ingredients[0], 2);
  assert.equal(m.ingredients[0].kcal, 156);
  assert.equal(mealTotals(m).kcal, 156 + 240);
  // Remove one.
  m.ingredients.pop();
  assert.equal(mealTotals(m).kcal, 156);
  const typed = normalizeMeal({ id: 'm-x', title: 'Protein bar', kcal: 210, protein: 20 });
  assert.deepEqual(mealTotals(typed), { kcal: 210, protein: 20, carbs: null, fat: null });
  assert.equal(normalizeMeal({ id: 'm-y', title: '' }), null, 'a title is required');
  assert.equal(normalizeMeal({ id: 'm-z', title: 'Big', ingredients: Array.from({ length: 40 }, (_, i) => ({ name: `I${i}`, qty: 1, kcal: 1 })) }).ingredients.length, 30, 'at most 30 ingredients');
  assert.equal(normalizeLine({ name: 'x', qty: 0, kcal: 5 }), null, 'a quantity above 0');
  assert.equal(normalizeLine({ name: 'x'.repeat(90), qty: 1, kcal: 5, unit: 'scoop' }).name.length, 60);
});

test('saved ingredients: per-unit numbers; adding one only asks for a quantity; saving a line divides by its quantity', () => {
  assert.deepEqual(lineFromIngredient(egg, 2), { name: 'Egg', qty: 2, unit: 'egg', kcal: 156, protein: 12, carbs: 1.2, fat: 10.6 });
  const saved = ingredientFromLine({ name: 'Rice', qty: 150, unit: 'g', kcal: 195, protein: 4 }, 'i-rice', 5);
  assert.deepEqual([saved.kcal, saved.protein, saved.unit], [1.3, 0.027, 'g'], 'per gram, to 3 decimals');
  const per100 = ingredientFromLine({ name: 'Rice', qty: 1.5, unit: '100 g', kcal: 195, protein: 4 }, 'i-r2', 5);
  assert.deepEqual([per100.kcal, per100.protein], [130, 2.667]);
  assert.equal(lineFromIngredient(saved, 150).kcal, 195, 'back to 150 g: the same numbers');
});

test('one-time tweak: logging with changed ingredients never changes the saved meal', () => {
  const m = lunch();
  const before = structuredClone(m);
  const noRice = m.ingredients.filter((l) => l.name !== 'Rice');
  const e = mealEntry(m, { lines: noRice, servings: 1, id: 'e-1', now: 10 });
  assert.equal(e.name, 'Chicken and rice');
  assert.equal(e.kcal, 330);
  assert.deepEqual(e.ingredients.map((l) => l.name), ['Chicken breast']);
  assert.deepEqual(m, before, 'the saved meal is exactly as it was');
});

test('snapshots: editing or deleting a saved meal or ingredient later never changes a logged entry', () => {
  const m = breakfast();
  const e = mealEntry(m, { id: 'e-2', now: 10 });
  const logged = structuredClone(e);
  m.title = 'Renamed';
  m.ingredients[0].kcal = 999;
  m.ingredients.length = 0;
  egg.kcal = 1; // the saved ingredient changes too
  assert.deepEqual(e, logged, 'the entry keeps its own title and ingredient lines');
  egg.kcal = 78;
  assert.equal(e.mealId, 'm-bf');
  // Logged with 2 servings: the numbers are per serving, the totals double.
  const two = mealEntry(breakfast(), { servings: 2, id: 'e-3' });
  assert.equal(entryTotals(two).kcal, 2 * (234 + 240));
});

test('save as a meal: a one-off entry becomes a saved meal; uses and duplicates', () => {
  const e = quickEntry({ name: 'Paneer wrap', kcal: 520, protein: 28, servings: 1 }, 'e-4', 3);
  const m = mealFromEntry(e, 'm-wrap', 3);
  assert.deepEqual([m.title, mealTotals(m).kcal, mealTotals(m).protein, m.uses], ['Paneer wrap', 520, 28, 1]);
  const used = markUsed(m, 99);
  assert.deepEqual([used.uses, used.lastUsed], [2, 99]);
  const copy = duplicateMeal(breakfast(), 'm-copy', 50);
  assert.deepEqual([copy.id, copy.title, copy.uses, copy.ingredients.length], ['m-copy', 'Egg breakfast (copy)', 0, 2]);
});

test('saved meals: most used first, then most recent; search finds meals and ingredients', () => {
  const list = [
    { ...breakfast(), uses: 5, lastUsed: 100 },
    { ...lunch(), uses: 5, lastUsed: 200 },
    normalizeMeal({ id: 'm-new', title: 'Greek yogurt', kcal: 150, protein: 15, createdAt: 300 }),
  ];
  assert.deepEqual(rankMeals(list).map((m) => m.id), ['m-lunch', 'm-bf', 'm-new']);
  const r = searchFood(list, [egg, roti], 'egg');
  assert.deepEqual(r.meals.map((m) => m.id), ['m-bf'], 'a meal by its ingredient');
  assert.deepEqual(r.ingredients.map((i) => i.id), ['i-egg']);
  assert.deepEqual(searchFood(list, [egg, roti], 'RICE chicken').meals.map((m) => m.id), ['m-lunch'], 'every word, any case');
  assert.equal(searchFood(list, [egg, roti], '').meals.length, 3, 'empty search: everything, ranked');
  assert.equal(searchFood(list, [egg, roti], 'zzz').meals.length, 0);
});

test('copy a day: new ids, same numbers and snapshots', () => {
  const day = [quickEntry({ name: 'Oats', kcal: 150, servings: 1 }, 'e-5', 1), mealEntry(breakfast(), { id: 'e-6', now: 2 })];
  const copy = copyEntries(day, 1000);
  assert.equal(copy.length, 2);
  assert.ok(copy.every((c, i) => c.id !== day[i].id));
  assert.deepEqual(copy.map((c) => [c.name, c.kcal, c.servings]), day.map((c) => [c.name, c.kcal, c.servings]));
  assert.deepEqual(copy[1].ingredients, day[1].ingredients);
  assert.deepEqual(dayTotals(copy), dayTotals(day));
});

test('targets: the app’s estimate unless overridden; protein as the range; the floor note', () => {
  const est = { bmr: { lo: 1600, hi: 1700 }, calories: { target: 2150 }, protein: { target: 145, lo: 130, hi: 175 } };
  const t = foodTargets({ kcal: null, protein: null }, est);
  assert.deepEqual([t.kcal, t.kcalFrom, t.protein, t.proteinFrom, t.floorNote], [2150, 'estimate', { lo: 130, hi: 175 }, 'estimate', null]);
  const o = foodTargets({ kcal: 2400, protein: 160 }, est);
  assert.deepEqual([o.kcal, o.kcalFrom, o.protein], [2400, 'override', { lo: 160, hi: 160 }]);
  const low = foodTargets({ kcal: 1500 }, est);
  assert.match(low.floorNote, /below your estimated resting energy use \(about 1,650 kcal\)/);
  assert.ok(!/lower|less|cut/i.test(low.floorNote), 'never suggests going lower');
  assert.match(foodTargets({ kcal: 1100 }, null).floorNote, /under 1,200 kcal/);
  assert.equal(foodTargets({ kcal: 1200 }, null).floorNote, null, '1,200 itself is fine');
  assert.equal(KCAL_FLOOR, 1200);
  assert.deepEqual(foodTargets({}, null), { kcal: null, kcalFrom: null, protein: null, proteinFrom: null, floorNote: null, bmr: null }, 'no estimate, no override: no targets');
});

test('weeks: averages over logged days only, “5 of 7 days logged”, from the week start', () => {
  const log = {};
  const mon = '2026-12-14';
  [0, 1, 2, 4, 5].forEach((i) => { log[addDays(mon, i)] = [quickEntry({ kcal: 2000 + i * 100, protein: 100 + i * 10, servings: 1 }, `e-w${i}`)]; });
  const w = weekSummary(log, mon, TODAY);
  assert.equal(w.logged, 5);
  assert.equal(w.counted, 7);
  assert.equal(w.kcal, Math.round((2000 + 2100 + 2200 + 2400 + 2500) / 5), 'unlogged days don’t pull the average down');
  assert.equal(w.protein, (100 + 110 + 120 + 140 + 150) / 5);
  const now = weekSummary(log, '2026-12-21', TODAY);
  assert.deepEqual([now.logged, now.counted, now.kcal], [0, 4, null], 'this week so far: Mon–Thu, nothing logged');
  const weeks = recentWeeks(log, TODAY, 1, 4);
  assert.deepEqual(weeks.map((x) => x.start), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']);
  assert.equal(recentWeeks(log, TODAY, 0, 1)[0].start, '2026-12-20', 'a Sunday start');
});

test('bodyweight: weekly change of the 7-day average, only with 3+ weigh-ins each week', () => {
  const w = (date, weight) => ({ date, weight });
  const body = [
    w('2026-12-08', 82.0), w('2026-12-10', 81.8), w('2026-12-12', 81.6),
    w('2026-12-15', 81.4), w('2026-12-17', 81.2), w('2026-12-19', 81.0),
  ];
  const c = weeklyWeightChange(body, '2026-12-14', '2026-12-20');
  assert.deepEqual(c, { change: -0.6, weighIns: 3 });
  // Only 2 weigh-ins this week: no rate.
  assert.equal(weeklyWeightChange(body.filter((e) => e.date !== '2026-12-19'), '2026-12-14', '2026-12-20'), null);
  // Only 2 the week before: no rate either.
  assert.equal(weeklyWeightChange(body.filter((e) => e.date !== '2026-12-08'), '2026-12-14', '2026-12-20'), null);
  const s = weightSeries(body, '2026-12-14', '2026-12-20');
  assert.deepEqual(s.map((p) => p.date), ['2026-12-15', '2026-12-17', '2026-12-19']);
  assert.equal(Math.round(s.at(-1).line * 100) / 100, 81.2, '7-day moving average');
});

test('cut check: bodyweight and strength over 4 weeks, only with enough data, as a guide', () => {
  const body = [];
  for (let i = 0; i <= 34; i += 2) body.push({ date: addDays(TODAY, -i), weight: 80 + i * 0.05 }); // slowly down
  const hist = (rows) => rows.map(([d, e1rm]) => ({ date: addDays(TODAY, -d), best: { e1rm } }));
  const lifts = [
    { name: 'Squat', history: hist([[25, 140], [20, 142], [10, 143], [3, 145]]) },
    { name: 'Bench', history: hist([[24, 100], [5, 101]]) },
    { name: 'Row', history: hist([[4, 90]]) }, // nothing in the first half: left out
  ];
  const c = cutCheck(body, lifts, TODAY);
  assert.ok(c.weightChange < 0);
  assert.deepEqual(c.lifts.map((l) => [l.name, l.pct]), [['Squat', 2.1], ['Bench', 1]]);
  assert.equal(c.strengthPct, 2);
  assert.equal(cutCheck(body.slice(0, 2), lifts, TODAY), null, 'too few weigh-ins: nothing shown');
  assert.equal(cutCheck(body, [lifts[2]], TODAY), null, 'no lift with sessions in both halves: nothing shown');
});

test('CSV: one row per entry, totals × servings, ingredients as text', () => {
  const log = { '2026-12-23': [mealEntry(breakfast(), { id: 'e-7', servings: 2 }), quickEntry({ name: 'Shake', protein: 25, servings: 1, kcal: 100, kcalCalc: true }, 'e-8')] };
  const rows = foodRows(log, [breakfast()]);
  assert.equal(FOOD_CSV_HEADER.length, rows[0].length);
  assert.deepEqual(rows[0].slice(0, 5), ['2026-12-23', 'Egg breakfast', 2, 948, 'no']);
  assert.equal(rows[0][8], 'Egg breakfast');
  assert.equal(rows[0][9], '3 egg Egg, 234 kcal, 18 g protein; 2 roti Roti, 240 kcal, 7 g protein');
  assert.equal(rows[1][4], 'yes');
  assert.equal(foodRows(log, [])[0][8], '(deleted)', 'a deleted saved meal: the entry stays');
  assert.equal(lineText(rice, { proteinOnly: true }), '150 g Rice, 4 g protein');
});

test('backups: food data round-trips; older files import; malformed food data is safely dropped', () => {
  const settings = { ...DEFAULT_SETTINGS, food: { enabled: true, proteinOnly: true, kcal: 2200, protein: 150 } };
  const foodLog = { '2026-12-23': [mealEntry(breakfast(), { id: 'e-9', now: 5 })] };
  const file = { schemaVersion: SCHEMA_VERSION, sessions: [], settings, foodLog, meals: [breakfast(), lunch()], foodIngredients: [egg, roti] };
  const back = migrateBackup(JSON.parse(JSON.stringify(file)), TODAY);
  assert.deepEqual(back.settings.food, settings.food);
  assert.deepEqual(back.foodLog, foodLog);
  assert.deepEqual(back.meals, [breakfast(), lunch()]);
  assert.deepEqual(back.foodIngredients, [egg, roti]);
  // A 1.21 file (no food at all) and an old v4 file.
  for (const old of [{ schemaVersion: SCHEMA_VERSION, sessions: [] }, { schemaVersion: 4, sessions: [] }]) {
    const b = migrateBackup(old, TODAY);
    assert.deepEqual([b.foodLog, b.meals, b.foodIngredients], [{}, [], []]);
    assert.equal(b.settings.food, undefined, 'no food settings: the defaults (off) apply');
  }
  assert.equal(SCHEMA_VERSION, 12, 'no schema bump');
  // Malformed: wrong types, prototype keys, bad dates, NaN, oversize lists.
  const bad = migrateBackup({
    schemaVersion: SCHEMA_VERSION, sessions: [],
    settings: { food: { enabled: 'yes', kcal: -5, protein: 'lots' } },
    foodLog: { '__proto__': [{ id: 'x', kcal: 1 }], 'not-a-date': [{ id: 'y', kcal: 1 }], '2026-02-30': [{ id: 'z', kcal: 1 }], '2026-12-01': 'nope', '2026-12-02': [{ id: 'ok', kcal: 'NaN', protein: 10 }, null, { kcal: 5 }] },
    meals: [{ id: 'm1', title: 'Ok', ingredients: 'nope' }, { id: 'm1', title: 'Dup' }, { title: 'No id' }, 'junk'],
    foodIngredients: [{ id: 'i1', name: 'Ok', kcal: 'x' }, { id: '__proto__', name: 'Bad' }],
  }, TODAY);
  assert.deepEqual(bad.settings.food, { enabled: false, proteinOnly: false, kcal: null, protein: null });
  assert.deepEqual(Object.keys(bad.foodLog), ['2026-12-02']);
  assert.deepEqual(bad.foodLog['2026-12-02'].map((e) => [e.id, e.kcal, e.protein]), [['ok', null, 10]]);
  assert.deepEqual(bad.meals.map((m) => [m.id, m.title, m.ingredients.length]), [['m1', 'Ok', 0]]);
  assert.deepEqual(bad.foodIngredients.map((i) => [i.id, i.kcal]), [['i1', 0]]);
  assert.equal(Object.getPrototypeOf(bad.foodLog), Object.prototype);
  // Too many days: refused with a clear message.
  const many = Object.fromEntries(Array.from({ length: FOOD_LIMITS.days + 1 }, (_, i) => [addDays('2000-01-01', i), [{ id: `e${i}`, kcal: 1 }]]));
  assert.throws(() => migrateBackup({ schemaVersion: SCHEMA_VERSION, sessions: [], foodLog: many }, TODAY), /days of food/);
  assert.deepEqual(pickSettings({ food: { enabled: true } }).food, { enabled: true, proteinOnly: false, kcal: null, protein: null });
  assert.deepEqual(normalizeFoodSettings(null), { enabled: false, proteinOnly: false, kcal: null, protein: null });
  assert.equal(normalizeFoodLog({ '2026-12-01': [{ id: 'a', kcal: 1, at: 1 }] })['2026-12-01'][0].servings, 1);
});

test('data safety: a migration keeps the food data, the check counts it, a snapshot carries it; routes', async () => {
  const { migrateStored, verifyMigration, makeSnapshot, snapshotToBackup } = await import('../js/migrate.js');
  const { parseRoute } = await import('../js/routes.js');
  const foodLog = { '2026-12-23': [mealEntry(breakfast(), { id: 'e-10', now: 5 }), quickEntry({ name: 'Tea', kcal: 30, servings: 1 }, 'e-11', 6)] };
  const raw = { sessions: [], exercises: [], body: [], meta: { schemaVersion: 11, foodLog, meals: [breakfast()], foodIngredients: [egg] } };
  const plan = migrateStored(raw, { today: TODAY });
  assert.deepEqual([plan.state.foodLog, plan.state.meals, plan.state.foodIngredients], [foodLog, [breakfast()], [egg]]);
  assert.doesNotThrow(() => verifyMigration(raw, plan));
  const lost = { ...plan, state: { ...plan.state, foodLog: { '2026-12-23': foodLog['2026-12-23'].slice(0, 1) }, meals: [] } };
  assert.throws(() => verifyMigration(raw, lost), /food entries: 2 before, 1 after; saved meals: 1 before, 0 after/);
  const snap = snapshotToBackup(makeSnapshot(raw, 11, 1000));
  assert.deepEqual([snap.foodLog, snap.meals, snap.foodIngredients], [foodLog, [breakfast()], [egg]]);
  assert.deepEqual(migrateBackup(snap, TODAY).foodLog, foodLog, 'a rollback file brings the food back');
  // A broken stored food log never stops the app: it is left out, nothing is written over it.
  const broken = migrateStored({ ...raw, meta: { ...raw.meta, foodLog: Object.fromEntries(Array.from({ length: FOOD_LIMITS.days + 1 }, (_, i) => [addDays('2000-01-01', i), []])) } }, { today: TODAY });
  assert.deepEqual(broken.state.foodLog, {});
  assert.equal('foodLog' in broken.writes.meta, false);
  assert.deepEqual(parseRoute('#/food'), { name: 'food', args: [] });
  assert.deepEqual(parseRoute('#/food/2026-12-24'), { name: 'food', args: ['2026-12-24'] });
  assert.equal(parseRoute('#/food/2026-13-40').invalid, true);
  assert.deepEqual(parseRoute('#/settings/food'), { name: 'settings', args: ['food'] });
  assert.deepEqual(parseRoute('#/progress/~food'), { name: 'progress', args: ['~food'] });
});
