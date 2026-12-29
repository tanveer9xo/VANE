// Food screen rules (1.24.1). Pure functions, no DOM and no storage, so the unit tests can drive every case
// (tests/foodui.test.js). Covers: carbs and fat targets, the calorie ring, the serving stepper, each food's category glyph,
// the one insight card, the logged-days streak and the macro split.
import { addDays } from './dates.js';
import { frequentItems, defaultQty, lineFromIngredient, mealTotals, normalizeEntry, FOOD_LIMITS } from './food.js';
import { wordsOf, DISH_PACKS } from './foodpacks.js';

// ---------- carbs and fat targets ----------

export const FAT_SHARE = 0.25; // of the day's calories
export const FAT_FLOOR_G_PER_KG = 0.6;

/**
 * Carbs and fat targets from the calorie target. There are no carbs or fat settings, so both are derived: fat is about
 * 25 % of calories (never below 0.6 g per kg bodyweight, when the weight is known), and carbs are what's left after
 * protein (its low end) and fat, never below 0.
 *   tg: foodTargets() result ({ kcal, protein: { lo, hi } | null }); weightKg: bodyweight or null
 * → { carbs: g | null, fat: g | null, fatFloored }   both null without a calorie target
 */
export function macroTargets(tg, { weightKg = null } = {}) {
  const kcal = tg?.kcal;
  if (!kcal) return { carbs: null, fat: null, fatFloored: false };
  const share = (kcal * FAT_SHARE) / 9;
  const floor = weightKg > 0 ? FAT_FLOOR_G_PER_KG * weightKg : 0;
  const fat = Math.max(share, floor);
  const carbs = Math.max(0, (kcal - (tg.protein?.lo ?? 0) * 4 - fat * 9) / 4);
  return { carbs: Math.round(carbs), fat: Math.round(fat), fatFloored: floor > share };
}

// ---------- the calorie ring ----------

/**
 * The ring's state: how full it is (0–1), and what's left or how far over. Past the target the ring is complete (and
 * amber on screen, with "120 over" in words so it never relies on colour). → null without a target
 */
export function ringState(eaten, target) {
  if (!target) return null;
  const e = Math.max(0, eaten ?? 0);
  const d = Math.round(target - e);
  return { frac: Math.min(1, e / target), over: d < 0, remaining: Math.max(0, d), by: Math.max(0, -d) };
}

// ---------- the serving stepper ----------

export const SERVING_STEP = 0.5;
export const MIN_SERVINGS = 0.5;

/** The next number of servings one tap of − (dir −1) or + (dir 1) gives: half steps, from 0.5 to 20. */
export function stepServings(servings, dir) {
  const s = Number(servings) > 0 ? Number(servings) : 1;
  const k = s / SERVING_STEP;
  const next = dir > 0 ? (Math.floor(k + 1e-9) + 1) * SERVING_STEP : (Math.ceil(k - 1e-9) - 1) * SERVING_STEP;
  return Math.round(Math.max(MIN_SERVINGS, Math.min(FOOD_LIMITS.servings, next)) * 100) / 100;
}
/** Whether that tap does anything (− stops at 0.5: to remove an entry, delete it). */
export const canStep = (servings, dir) => stepServings(servings, dir) !== Math.round(servings * 100) / 100;

/** The entry with a new number of servings (its numbers are per serving, so its totals scale). → entry */
export const withServings = (e, servings) => normalizeEntry({ ...e, servings });

// ---------- category glyphs ----------

// Each category's words (matched as whole words, any case or accent). The first category that matches wins, in this
// order, so "masala chai" is a drink and "egg curry" a dish.
const CATEGORY_WORDS = [
  ['drink', 'tea chai coffee latte cappuccino espresso juice shake smoothie lassi chaas buttermilk soda cola water drink lemonade beer wine coconut-water kombucha'],
  ['dish', 'curry dal daal biryani pulao khichdi sambar rasam rajma chole chana masala korma kadai kadhai makhani tikka bhurji pizza burger sandwich wrap roll soup stew thali bowl pasta noodles lasagna taco burrito fried-rice stir-fry bhaji chaat misal kebab kabab tandoori momo momos manchurian shawarma falafel frankie'],
  ['protein', 'chicken egg eggs fish tuna salmon prawn prawns shrimp mutton lamb goat beef pork turkey keema mince tofu tempeh soya soy whey protein seitan'],
  ['dairy', 'milk curd dahi yogurt yoghurt cheese paneer cream butter ghee kefir skyr'],
  ['grain', 'rice roti chapati phulka paratha naan bread toast oats oatmeal poha upma idli dosa uttapam cereal muesli granola quinoa wheat flour atta bagel tortilla couscous millet bajra jowar ragi daliya'],
  ['fruit', 'apple banana mango orange grape grapes berries strawberry blueberry papaya pear melon watermelon guava kiwi pineapple pomegranate dates fig plum peach cherry fruit'],
  ['veg', 'salad spinach palak broccoli carrot cucumber tomato onion cabbage gobi cauliflower bhindi okra beans peas matar vegetable vegetables veg sabzi sabji lettuce capsicum pepper mushroom potato aloo sweet-potato beetroot'],
  ['snack', 'biscuit biscuits cookie cookies chips crisps namkeen bhujia samosa pakora pakoda chocolate bar nuts almonds peanuts cashews popcorn cake sweet ladoo laddu mithai halwa barfi jalebi icecream ice-cream dessert brownie muffin donut'],
].map(([key, words]) => [key, new Set(words.split(' ').flatMap((w) => [w, w.replace(/-/g, '')]))]);

export const CATEGORIES = ['protein', 'grain', 'dairy', 'fruit', 'veg', 'drink', 'snack', 'dish', 'default'];
/** Each category's glyph (js/icons.js, the Tabler set); anything else is the bowl. */
export const CATEGORY_ICON = { protein: 'meat', grain: 'bread', dairy: 'milk', fruit: 'apple', veg: 'carrot', drink: 'cup', snack: 'cookie', dish: 'soup', default: 'bowl' };
export const CATEGORY_LABEL = { protein: 'Protein', grain: 'Grain', dairy: 'Dairy', fruit: 'Fruit', veg: 'Vegetables', drink: 'Drink', snack: 'Snack', dish: 'Dish', default: 'Food' };

/**
 * A food's, meal's or entry's category, from the words in its name (or title). A pack dish with no telling word is a
 * dish; anything else unknown is 'default' (the bowl).
 */
export function foodCategory(item) {
  const name = item?.name ?? item?.title ?? '';
  const words = wordsOf(name);
  const pairs = words.slice(1).map((w, i) => `${words[i]}${w}`);
  // Two-word names first ("ice cream" is a snack, not the dairy in "cream"), then single words.
  for (const list of [pairs, words]) for (const [key, set] of CATEGORY_WORDS) if (list.some((w) => set.has(w))) return key;
  if (DISH_PACKS.has(item?.pack) && !item?.starter) return 'dish';
  return 'default';
}
export const categoryIcon = (item) => CATEGORY_ICON[foodCategory(item)];

// ---------- the insight card ----------

// The day's protein pace: none is expected before 07:00, all of it by 21:00, evenly between. No card before 11:00
// (a light breakfast isn't "behind"), and only when the gap is worth a snack: 15 g, or a fifth of the low end if more.
export const PACE_FROM = 7 * 60;
export const PACE_TO = 21 * 60;
export const PACE_QUIET_UNTIL = 11 * 60;
export const PACE_MIN_GAP = 15;

/** The share of the day's protein expected by `minutes` after midnight (0–1). */
export const paceShare = (minutes) => Math.max(0, Math.min(1, (minutes - PACE_FROM) / (PACE_TO - PACE_FROM)));

/** How far protein is behind pace, in g (rounded), or null when it isn't (or it's too early to say). */
export function proteinBehind(eaten, lo, minutes) {
  if (!lo || minutes < PACE_QUIET_UNTIL) return null;
  const expected = lo * paceShare(minutes);
  const gap = expected - (eaten ?? 0);
  return gap >= Math.max(PACE_MIN_GAP, lo * 0.2) ? Math.round(gap) : null;
}

/** One frequent item's protein (one serving of a meal, a food at its usual amount). */
function itemProtein(x) {
  if (x.kind === 'meal') { const t = mealTotals(x.item); return { protein: t.protein ?? 0, kcal: t.kcal ?? 0, qty: 1 }; }
  const qty = defaultQty(x.item);
  const l = lineFromIngredient(x.item, qty);
  return { protein: l.protein ?? 0, kcal: l.kcal ?? 0, qty };
}

/**
 * The frequent item (your own meals and foods, logged before) that best closes a protein gap: the one whose protein is
 * nearest the gap, then the leaner one (more protein per kcal). At least 8 g, or it isn't worth suggesting.
 * → { kind, item, qty, protein, kcal } | null
 */
export function suggestForGap(gap, meals, foods) {
  let best = null;
  for (const x of frequentItems(meals, foods, 50)) {
    const p = itemProtein(x);
    if (p.protein < 8) continue;
    const score = Math.abs(gap - p.protein);
    const density = p.protein / Math.max(1, p.kcal);
    if (!best || score < best.score - 1e-9 || (Math.abs(score - best.score) < 1e-9 && density > best.density)) best = { ...x, ...p, score, density };
  }
  if (!best) return null;
  const { score, density, ...out } = best;
  return out;
}

/**
 * The Food screen's one insight card (local rules only), or null. Only for today.
 *   over: calories past the target ("320 kcal over target", neutral words); it wins over the protein card.
 *   protein: protein behind the pace for this time of day, with the frequent food that best closes it, when there is one.
 * dismissed: the kinds already dismissed today (they stay dismissed for the day).
 * → { kind: 'over', by } | { kind: 'protein', behind, suggest | null } | null
 */
export function foodInsight({ date, today, minutes, totals, targets, proteinOnly = false, meals = [], foods = [], dismissed = [] }) {
  if (date !== today) return null;
  const off = new Set(dismissed);
  if (!proteinOnly && targets?.kcal && (totals?.kcal ?? 0) > targets.kcal) {
    return off.has('over') ? null : { kind: 'over', by: Math.round(totals.kcal - targets.kcal) };
  }
  if (off.has('protein') || !targets?.protein) return null;
  const behind = proteinBehind(totals?.protein ?? 0, targets.protein.lo, minutes);
  if (behind == null) return null;
  return { kind: 'protein', behind, suggest: suggestForGap(behind, meals, foods) };
}

/** A day's dismissals from what's stored ({ date, kinds }): the kinds for that day, else none (yesterday's lapse). */
export const dismissedOn = (stored, date) => (stored && stored.date === date && Array.isArray(stored.kinds) ? stored.kinds.filter((k) => k === 'over' || k === 'protein') : []);
/** What to store after dismissing `kind` on `date`. */
export const dismissKind = (stored, date, kind) => ({ date, kinds: [...new Set([...dismissedOn(stored, date), kind])] });

// ---------- Progress → Food ----------

/**
 * Days logged in a row, up to today. Today not logged yet doesn't break it: the run then ends yesterday.
 * → { days, throughToday }
 */
export function loggedStreak(foodLog, today) {
  const logged = (d) => (foodLog?.[d] ?? []).length > 0;
  const throughToday = logged(today);
  let d = throughToday ? today : addDays(today, -1);
  let days = 0;
  while (logged(d) && days < 5000) { days++; d = addDays(d, -1); }
  return { days, throughToday };
}

/**
 * The share of calories from protein, carbs and fat (4/4/9), whole percents that add up to 100. Only from the grams
 * logged (an entry with kcal and no macros adds nothing here). → { protein, carbs, fat, kcal } | null with no macros
 */
export function macroSplit(t) {
  const parts = { protein: 4 * (t?.protein ?? 0), carbs: 4 * (t?.carbs ?? 0), fat: 9 * (t?.fat ?? 0) };
  const total = parts.protein + parts.carbs + parts.fat;
  if (!(total > 0)) return null;
  const raw = Object.entries(parts).map(([k, v]) => [k, (v / total) * 100]);
  const out = Object.fromEntries(raw.map(([k, v]) => [k, Math.floor(v)]));
  let left = 100 - Object.values(out).reduce((a, b) => a + b, 0);
  for (const [k] of [...raw].sort((a, b) => (b[1] % 1) - (a[1] % 1))) { if (left <= 0) break; out[k]++; left--; }
  return { ...out, kcal: Math.round(total) };
}
