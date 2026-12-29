// 1.24.1: the food screens' rules (js/foodui.js): carbs and fat targets (fat about 25 % of calories, never under
// 0.6 g/kg; carbs the rest), the calorie ring over the target, the serving stepper and its totals, category glyphs, the
// insight card (the protein pace by time of day, the food that best closes the gap, over target, dismissed for the
// day), the logged-days streak and the macro split. Plus the food colours (js/theme.js) in both themes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  macroTargets, ringState, stepServings, canStep, withServings, foodCategory, categoryIcon, CATEGORY_ICON, CATEGORIES,
  paceShare, proteinBehind, suggestForGap, foodInsight, dismissedOn, dismissKind, loggedStreak, macroSplit,
  PACE_QUIET_UNTIL, FAT_FLOOR_G_PER_KG,
} from '../js/foodui.js';
import { quickEntry, entryTotals, dayTotals, normalizeIngredient, normalizeMeal } from '../js/food.js';
import { TABLER } from '../js/icons.js';
import { THEMES, FOOD_COLORS, MACRO_COLORS } from '../js/theme.js';

const T = (h, m = 0) => h * 60 + m;

test('carbs and fat targets: fat about 25 % of calories, never under 0.6 g/kg; carbs what is left after protein and fat', () => {
  // 2,000 kcal, 140 g protein, 70 kg: fat 25 % = 55.6 g (over the 42 g floor), carbs (2000 − 560 − 500) / 4 = 235 g.
  assert.deepEqual(macroTargets({ kcal: 2000, protein: { lo: 140, hi: 180 } }, { weightKg: 70 }), { carbs: 235, fat: 56, fatFloored: false });
  // A heavy person on a low target: the floor wins (0.6 × 100 = 60 g, more than 25 % of 1,800 = 50 g).
  const low = macroTargets({ kcal: 1800, protein: { lo: 180, hi: 200 } }, { weightKg: 100 });
  assert.equal(low.fat, 60);
  assert.equal(low.fatFloored, true);
  assert.equal(low.carbs, Math.round((1800 - 180 * 4 - 60 * 9) / 4));
  assert.equal(FAT_FLOOR_G_PER_KG, 0.6);
  // Carbs never below 0, however high protein and fat are.
  assert.equal(macroTargets({ kcal: 1200, protein: { lo: 250, hi: 250 } }, { weightKg: 120 }).carbs, 0);
  // No weight known: 25 % only. No protein target: carbs take the rest after fat.
  assert.deepEqual(macroTargets({ kcal: 2000, protein: null }), { carbs: Math.round((2000 - 500) / 4), fat: 56, fatFloored: false });
  // No calorie target: no carbs or fat target ("no target" on screen).
  assert.deepEqual(macroTargets({ kcal: null, protein: { lo: 140, hi: 180 } }, { weightKg: 70 }), { carbs: null, fat: null, fatFloored: false });
  assert.deepEqual(macroTargets(null), { carbs: null, fat: null, fatFloored: false });
});

test('the ring: left, or complete and over (in words), never past full', () => {
  assert.deepEqual(ringState(1200, 2000), { frac: 0.6, over: false, remaining: 800, by: 0 });
  assert.deepEqual(ringState(2120, 2000), { frac: 1, over: true, remaining: 0, by: 120 });
  assert.deepEqual(ringState(2000, 2000), { frac: 1, over: false, remaining: 0, by: 0 });
  assert.deepEqual(ringState(0, 2000), { frac: 0, over: false, remaining: 2000, by: 0 });
  assert.equal(ringState(500, null), null, 'no target: no ring state');
});

test('the serving stepper: half steps from 0.5 to 20, snapping odd amounts; totals follow the servings', () => {
  assert.equal(stepServings(1, 1), 1.5);
  assert.equal(stepServings(1, -1), 0.5);
  assert.equal(stepServings(0.5, -1), 0.5, 'never below 0.5 (delete is in the ⋯ menu)');
  assert.equal(canStep(0.5, -1), false);
  assert.equal(canStep(0.5, 1), true);
  assert.equal(stepServings(0.75, 1), 1, 'an odd amount snaps up to the next half');
  assert.equal(stepServings(0.75, -1), 0.5, '…or down to the one before');
  assert.equal(stepServings(1.3, 1), 1.5);
  assert.equal(stepServings(20, 1), 20);
  assert.equal(canStep(20, 1), false);
  assert.equal(stepServings(undefined, 1), 1.5, 'no servings reads as 1');
  // The entry's numbers are per serving, so its totals and the day's scale with the stepper.
  const e = quickEntry({ name: 'Dal', kcal: 150, protein: 8, carbs: 20, fat: 4.5, servings: 1 }, 'e1', 1);
  const other = quickEntry({ name: 'Rice', kcal: 200, protein: 4, carbs: 45, fat: 0.5, servings: 1 }, 'e2', 2);
  const up = withServings(e, stepServings(e.servings, 1));
  assert.equal(up.servings, 1.5);
  assert.equal(up.kcal, 150, 'per serving, unchanged');
  assert.deepEqual(entryTotals(up), { kcal: 225, protein: 12, carbs: 30, fat: 6.8 });
  assert.deepEqual(dayTotals([up, other]), { kcal: 425, protein: 16, carbs: 75, fat: 7.3, entries: 2 });
  const down = withServings(up, stepServings(stepServings(up.servings, -1), -1));
  assert.deepEqual([down.servings, entryTotals(down).kcal], [0.5, 75]);
  assert.equal(withServings(e, 1).id, 'e1', 'the same entry (its id kept)');
});

test('category glyphs: from the words in a name, first match wins, the bowl by default; every glyph is in the icon set', () => {
  const cases = {
    'Chicken breast, grilled': 'protein', 'Egg (boiled)': 'protein', 'Whey protein shake': 'drink', 'Masala chai': 'drink',
    Roti: 'grain', 'Brown rice': 'grain', 'Oats, rolled': 'grain', Curd: 'dairy', 'Greek yoghurt': 'dairy', Paneer: 'dairy',
    Banana: 'fruit', 'Apple': 'fruit', 'Palak (spinach)': 'veg', 'Bhindi': 'veg', Samosa: 'snack', 'Dark chocolate': 'snack',
    'Dal tadka': 'dish', 'Chicken biryani': 'dish', 'Egg curry': 'dish', 'Pav bhaji': 'dish', 'Mystery thing': 'default', '': 'default',
    'CAFÉ LATTE': 'drink', 'Ice-cream': 'snack', 'icecream sundae': 'snack',
  };
  for (const [name, want] of Object.entries(cases)) assert.equal(foodCategory({ name }), want, name);
  assert.equal(foodCategory({ title: 'Egg breakfast' }), 'protein', 'a meal goes by its title');
  assert.equal(foodCategory({ name: 'Kadhi chawal special', pack: 'indian' }), 'dish', 'a pack dish with no telling word is a dish');
  assert.equal(foodCategory({ name: 'Mystery thing', pack: 'basic' }), 'default');
  assert.equal(foodCategory(null), 'default');
  assert.equal(categoryIcon({ name: 'Mystery thing' }), 'bowl', 'the default is the bowl');
  assert.deepEqual(Object.keys(CATEGORY_ICON).sort(), [...CATEGORIES].sort());
  for (const [k, ic] of Object.entries(CATEGORY_ICON)) assert.ok(TABLER[ic], `${k}: ${ic} is in js/icons.js`);
});

test('the protein pace: nothing expected before 07:00, all of it by 21:00; quiet before 11:00; a gap worth a snack', () => {
  assert.equal(paceShare(T(6)), 0);
  assert.equal(paceShare(T(7)), 0);
  assert.equal(paceShare(T(14)), 0.5);
  assert.equal(paceShare(T(21)), 1);
  assert.equal(paceShare(T(23)), 1);
  // 140 g target: the gap must be at least 28 g (a fifth of 140, more than 15 g).
  assert.equal(proteinBehind(0, 140, T(10, 59)), null, 'before 11:00: never behind');
  assert.equal(PACE_QUIET_UNTIL, T(11));
  assert.equal(proteinBehind(0, 140, T(11)), 40, 'at 11:00 with nothing: 140 × 4/14 = 40 g behind');
  assert.equal(proteinBehind(13, 140, T(11)), null, '27 g behind: not yet worth a card');
  assert.equal(proteinBehind(12, 140, T(11)), 28, '28 g behind: the card');
  assert.equal(proteinBehind(70, 140, T(14)), null, 'on pace at 14:00');
  assert.equal(proteinBehind(30, 140, T(18)), 80);
  assert.equal(proteinBehind(150, 140, T(21)), null, 'past the target');
  // A small target: the 15 g floor is the bigger one (a fifth of 60 is 12).
  assert.equal(proteinBehind(16, 60, T(21)), 44);
  assert.equal(proteinBehind(46, 60, T(21)), null, '14 g behind is under 15 g');
  assert.equal(proteinBehind(0, null, T(18)), null, 'no target: no pace');
});

const food = (id, name, unit, kcal, protein, uses, extra = {}) => normalizeIngredient({ id, name, unit, kcal, protein, uses, lastUsed: uses, createdAt: 1, ...extra });

test('the suggestion: your own frequent food or meal whose protein is nearest the gap (the leaner on a tie), 8 g at least', () => {
  const foods = [
    food('i-chicken', 'Chicken breast', 'g', 1.65, 0.31, 5, { lastQty: 150 }), // 150 g: 46.5 g protein, 247.5 kcal
    food('i-egg', 'Egg (boiled)', 'egg', 78, 6.3, 9), // 1 egg: 6.3 g, too little alone
    food('i-whey', 'Whey shake', 'scoop', 120, 24, 3), // 24 g, 120 kcal
    food('i-paneer', 'Paneer', 'g', 2.65, 0.18, 2), // 100 g: 18 g
    food('i-never', 'Tofu', 'g', 1.44, 0.17, 0, { lastQty: 300 }), // never logged: not "frequent"
  ];
  const meals = [normalizeMeal({ id: 'm-1', title: 'Egg breakfast', kcal: 420, protein: 26, uses: 4, lastUsed: 4, createdAt: 1, ingredients: [] })];
  const pick = (gap) => { const s = suggestForGap(gap, meals, foods); return s && [s.kind, s.item.id, Math.round(s.protein * 10) / 10]; };
  assert.deepEqual(pick(46), ['food', 'i-chicken', 46.5], 'a 46 g gap: the chicken breast at its usual 150 g');
  assert.deepEqual(pick(25), ['food', 'i-whey', 24], '25 g: whey (24 g) and the meal (26 g) are both 1 g away; whey is the leaner');
  assert.deepEqual(pick(27), ['meal', 'm-1', 26], '27 g: the meal (26 g) is nearest');
  assert.deepEqual(pick(18), ['food', 'i-paneer', 18]);
  assert.deepEqual(pick(100), ['food', 'i-chicken', 46.5], 'a big gap: the most protein there is');
  assert.equal(suggestForGap(30, [], [food('i-egg', 'Egg', 'egg', 78, 6.3, 9)]), null, 'nothing with 8 g or more: no suggestion');
  assert.equal(suggestForGap(30, [], []), null);
});

test('the insight card: over target wins; protein behind for the time of day; only today; dismissed for the day', () => {
  const targets = { kcal: 2000, protein: { lo: 140, hi: 180 } };
  const foods = [food('i-chicken', 'Chicken breast', 'g', 1.65, 0.31, 5, { lastQty: 150 })];
  const base = { date: '2026-12-24', today: '2026-12-24', targets, foods, meals: [] };
  assert.deepEqual(foodInsight({ ...base, minutes: T(19), totals: { kcal: 2320, protein: 40 } }), { kind: 'over', by: 320 }, 'over target: “320 kcal over target”, even with protein behind');
  const p = foodInsight({ ...base, minutes: T(18), totals: { kcal: 900, protein: 30 } });
  assert.equal(p.kind, 'protein');
  assert.equal(p.behind, 80);
  assert.equal(p.suggest.item.id, 'i-chicken');
  assert.equal(foodInsight({ ...base, minutes: T(10), totals: { kcal: 300, protein: 0 } }), null, 'too early');
  assert.equal(foodInsight({ ...base, minutes: T(18), totals: { kcal: 1500, protein: 120 } }), null, 'on pace: no card');
  assert.equal(foodInsight({ ...base, today: '2026-12-25', minutes: T(18), totals: { kcal: 2500, protein: 0 } }), null, 'another day: no card');
  assert.equal(foodInsight({ ...base, minutes: T(18), totals: { kcal: 2500, protein: 0 }, proteinOnly: true }).kind, 'protein', 'protein-only mode: never about calories');
  assert.equal(foodInsight({ ...base, targets: { kcal: null, protein: null }, minutes: T(18), totals: { kcal: 2500, protein: 0 } }), null, 'no targets: no card');
  assert.equal(foodInsight({ ...base, foods: [], minutes: T(18), totals: { kcal: 900, protein: 30 } }).suggest, null, 'behind, nothing to suggest: the card without “+ Log”');
  // Dismissed: that kind stays away for the day; over dismissed shows nothing (not a protein nudge while over).
  assert.equal(foodInsight({ ...base, dismissed: ['protein'], minutes: T(18), totals: { kcal: 900, protein: 30 } }), null);
  assert.equal(foodInsight({ ...base, dismissed: ['over'], minutes: T(19), totals: { kcal: 2320, protein: 40 } }), null);
  assert.equal(foodInsight({ ...base, dismissed: ['over'], minutes: T(18), totals: { kcal: 900, protein: 30 } }).kind, 'protein');
  // What's stored: one day's kinds; another day's are forgotten.
  const s1 = dismissKind(null, '2026-12-24', 'protein');
  assert.deepEqual(s1, { date: '2026-12-24', kinds: ['protein'] });
  assert.deepEqual(dismissKind(s1, '2026-12-24', 'over'), { date: '2026-12-24', kinds: ['protein', 'over'] });
  assert.deepEqual(dismissKind(s1, '2026-12-24', 'protein'), s1, 'twice is once');
  assert.deepEqual(dismissedOn(s1, '2026-12-24'), ['protein']);
  assert.deepEqual(dismissedOn(s1, '2026-12-25'), [], 'the next day: shown again');
  assert.deepEqual(dismissKind(s1, '2026-12-25', 'over'), { date: '2026-12-25', kinds: ['over'] });
  assert.deepEqual(dismissedOn({ date: '2026-12-24', kinds: ['protein', '<script>', 7] }, '2026-12-24'), ['protein'], 'only known kinds are read back');
  assert.deepEqual(dismissedOn('junk', '2026-12-24'), []);
  // Never medical wording: the card's words are on the screen (foodday.js); the rules only give numbers and kinds.
  const src = readFileSync(new URL('../js/views/foodday.js', import.meta.url), 'utf8');
  const cardText = src.slice(src.indexOf('// ---------- 4. the insight card'), src.indexOf('// ---------- 5. the meals'));
  assert.doesNotMatch(cardText, /danger|warning|unhealthy|deficien|risk|medical|disease|diet|must|should/i);
});

test('the logged-days streak: days in a row up to today; today not logged yet keeps yesterday’s run', () => {
  const e = (d) => [quickEntry({ name: 'x', kcal: 100 }, `e-${d}`, 1)];
  const log = { '2026-12-20': e(20), '2026-12-21': e(21), '2026-12-22': e(22), '2026-12-23': e(23), '2026-12-24': e(24) };
  assert.deepEqual(loggedStreak(log, '2026-12-24'), { days: 5, throughToday: true });
  const { '2026-12-24': _, ...noToday } = log;
  assert.deepEqual(loggedStreak(noToday, '2026-12-24'), { days: 4, throughToday: false });
  const gap = { ...log, '2026-12-22': [] };
  assert.deepEqual(loggedStreak(gap, '2026-12-24'), { days: 2, throughToday: true }, 'an empty day breaks it');
  assert.deepEqual(loggedStreak({}, '2026-12-24'), { days: 0, throughToday: false });
  assert.deepEqual(loggedStreak({ '2026-12-22': e(22) }, '2026-12-24'), { days: 0, throughToday: false }, 'two days ago only: no run now');
});

test('the macro split: shares of calories (4/4/9) in whole percents that add up to 100', () => {
  const s = macroSplit({ protein: 100, carbs: 200, fat: 50 }); // 400 + 800 + 450 = 1650
  assert.deepEqual(s, { protein: 24, carbs: 49, fat: 27, kcal: 1650 });
  assert.equal(s.protein + s.carbs + s.fat, 100);
  for (const t of [{ protein: 33, carbs: 33, fat: 14.7 }, { protein: 1, carbs: 1, fat: 1 }, { protein: 0, carbs: 0, fat: 10 }]) {
    const x = macroSplit(t);
    assert.equal(x.protein + x.carbs + x.fat, 100, J(t));
  }
  assert.deepEqual(macroSplit({ protein: 0, carbs: 0, fat: 10 }), { protein: 0, carbs: 0, fat: 100, kcal: 90 });
  assert.equal(macroSplit({ protein: 0, carbs: 0, fat: 0 }), null, 'no grams: no split');
  assert.equal(macroSplit({ kcal: 500 }), null, 'kcal only (no macros): no split');
});
const J = JSON.stringify;

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const lab = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [X, Y, Z] = [(r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, r * 0.2126 + g * 0.7152 + b * 0.0722, (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883];
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
};
const dE = (a, b) => { const p = lab(a); const q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

test('the food colours: over target and the section dots reach 3:1 on every surface; over stays apart from carbs and the danger red; the CSS matches', () => {
  const danger = { light: '#C2362C', dark: '#FF8A80' };
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  for (const [name, c] of Object.entries(FOOD_COLORS)) {
    const t = THEMES[name];
    for (const [k, v] of Object.entries(c)) for (const surface of ['card', 'page', 'well']) assert.ok(contrast(v, t[surface]) >= 3, `${name} ${k} on ${surface}: ${contrast(v, t[surface]).toFixed(2)}`);
    assert.ok(contrast(c.over, t.card) >= 4.5, `${name} over as text on a card: ${contrast(c.over, t.card).toFixed(2)}`);
    assert.ok(dE(c.over, MACRO_COLORS[name].carbs) >= 15, `${name} over vs carbs: ΔE ${dE(c.over, MACRO_COLORS[name].carbs).toFixed(1)}`);
    assert.ok(dE(c.over, danger[name]) >= 15, `${name} over vs danger: ΔE ${dE(c.over, danger[name]).toFixed(1)}`);
    const block = css.match(new RegExp(`/\\* food-${name} \\*/([^}]*)`))?.[1] ?? '';
    assert.ok(block.includes(`--over: ${c.over}`) && block.includes(`--sec-breakfast: ${c.breakfast}`) && block.includes(`--sec-lunch: ${c.lunch}`) && block.includes(`--sec-snacks: ${c.snacks}`), `styles.css ${name} food tokens match theme.js`);
  }
  // No literal colours in the 1.24.1 food CSS: tokens only.
  const food = css.slice(css.indexOf('/* ---------- 1.24.1: the food screens, finished'));
  assert.doesNotMatch(food.replace(/forced-colors[\s\S]*$/, ''), /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
});
