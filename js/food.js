// Food log (1.22): calories and protein, with saved meals made of ingredients. Pure functions — no DOM, no storage.
// Everything is optional and stays on this phone. Tests in tests/food.test.js.
//
//   settings.food = { enabled, proteinOnly, kcal (override) | null, protein (override, g) | null }
//   foodLog      = { 'YYYY-MM-DD': [entry] }
//   entry        = { id, name, kcal | null, kcalCalc, protein | null, carbs | null, fat | null, servings, at,
//                    mealId?, ingredients?: [line] }       numbers are for ONE serving; totals × servings
//   meals        = [{ id, title, ingredients: [line] (0–30), kcal, protein, carbs, fat (typed in, used only with no
//                    ingredients), uses, lastUsed, createdAt }]
//   line         = { name, qty, unit, kcal, protein, carbs, fat }   numbers for that quantity
//   ingredients  = [{ id, name, unit, kcal, protein, carbs, fat, createdAt }]   numbers for ONE unit ("1 egg = 78 kcal")
//   1.24: a saved food copied from a food pack keeps the pack food's id and gets `pack` (foodpacks.js);
//         settings.food.packsOff = the packs turned off (left out when none are).
//
// A logged entry is a snapshot: its title and ingredient lines are copied, so editing or deleting a saved meal or
// ingredient later never changes it. kcal left blank with macros given is worked out as 4/4/9 and marked "calculated".
import { addDays, startOfWeek, isValidISODate } from './dates.js';
import { movingAverage } from './body.js';
import { STARTER_FOODS, STARTER_IDS, STARTER_PACK } from './starterfoods.js';
import { PACK_IDS, DISH_PACKS, PORTIONS } from './foodpacks.js';

// 1.23: the day's meal sections. An entry's own section wins; one without (1.22 data) goes by the time it was logged.
export const SECTIONS = ['breakfast', 'lunch', 'snacks', 'dinner'];
export const SECTION_LABELS = { breakfast: 'Breakfast', lunch: 'Lunch', snacks: 'Snacks', dinner: 'Dinner' };
export const FOOD_LIMITS = { name: 60, kcal: 5000, macro: 500, ingredients: 30, servings: 20, qty: 1000, entriesPerDay: 100, days: 5000, meals: 500, savedIngredients: 1000, unit: 20 };
export const SERVINGS = [0.5, 1, 1.5, 2];
export const DEFAULT_FOOD = { enabled: false, proteinOnly: false, kcal: null, protein: null };
export const KCAL_FLOOR = 1200;
const MACROS = ['protein', 'carbs', 'fat'];
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const isDate = (s) => typeof s === 'string' && isValidISODate(s);
const text = (v, max = FOOD_LIMITS.name) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const idOk = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(v);
let seq = 0;
export const newId = (prefix = 'f') => `${prefix}-${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A number typed or stored: "12,5" ok; blank → null; NaN, negative or above max → undefined (invalid).
 */
export function readNum(v, max, min = 0, dp = 1) {
  if (v == null || v === '') return null;
  if (typeof v === 'string' && !v.trim()) return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10 ** dp) / 10 ** dp : undefined;
}
const num = (v, max, min = 0, dp = 1) => { const n = readNum(v, max, min, dp); return n === undefined ? null : n; };
const r3 = (n) => Math.round(n * 1000) / 1000;

/** kcal from macros (4 per g protein and carbs, 9 per g fat). */
export const kcalFromMacros = ({ protein, carbs, fat }) => Math.round(4 * (protein ?? 0) + 4 * (carbs ?? 0) + 9 * (fat ?? 0));

/**
 * The quick-add form → { values } or { error }. kcal required unless macros are given (then calculated);
 * in protein-only mode protein is required instead and kcal may stay empty.
 *   input: { name, kcal, protein, carbs, fat, servings } (strings or numbers)
 */
export function readQuickAdd(input, { proteinOnly = false } = {}) {
  const name = text(input.name);
  const kcal = readNum(input.kcal, FOOD_LIMITS.kcal);
  const m = Object.fromEntries(MACROS.map((k) => [k, readNum(input[k], FOOD_LIMITS.macro)]));
  const servings = readNum(input.servings ?? 1, FOOD_LIMITS.servings, 0.1);
  if (kcal === undefined) return { error: `Calories must be 0 to ${FOOD_LIMITS.kcal.toLocaleString('en')} kcal.`, field: 'kcal' };
  for (const k of MACROS) if (m[k] === undefined) return { error: `${k[0].toUpperCase()}${k.slice(1)} must be 0 to ${FOOD_LIMITS.macro} g.`, field: k };
  if (servings == null || servings === undefined || servings <= 0) return { error: 'Servings must be more than 0 (up to 20).', field: 'servings' };
  const anyMacro = MACROS.some((k) => m[k] != null);
  if (proteinOnly && m.protein == null) return { error: 'Enter the protein.', field: 'protein' };
  if (!proteinOnly && kcal == null && !anyMacro) return { error: 'Enter the calories (or the protein, carbs and fat).', field: 'kcal' };
  const calc = kcal == null && anyMacro;
  const k = calc ? kcalFromMacros(m) : kcal;
  if (k != null && k > FOOD_LIMITS.kcal) return { error: `That works out to over ${FOOD_LIMITS.kcal.toLocaleString('en')} kcal.`, field: 'kcal' };
  return { values: { name, kcal: k, kcalCalc: calc, ...m, servings } };
}

// ---------- ingredients and meals ----------

/** One ingredient line (numbers for its quantity), cleaned; null if unusable. */
export function normalizeLine(raw) {
  const name = text(raw?.name);
  const qty = num(raw?.qty, FOOD_LIMITS.qty, 0.01);
  const kcal = num(raw?.kcal, FOOD_LIMITS.kcal);
  if (!name || qty == null || qty <= 0) return null;
  return { name, qty, unit: text(raw?.unit, FOOD_LIMITS.unit), kcal: kcal ?? 0, protein: num(raw?.protein, FOOD_LIMITS.macro), carbs: num(raw?.carbs, FOOD_LIMITS.macro), fat: num(raw?.fat, FOOD_LIMITS.macro) };
}

/** A line at a new quantity: its numbers scale with it. */
export function scaleLine(line, qty) {
  const q = num(qty, FOOD_LIMITS.qty, 0.01);
  if (!q || !line.qty) return line;
  const f = q / line.qty;
  const sc = (v, max) => (v == null ? null : Math.min(max, r1(v * f)));
  return { ...line, qty: q, kcal: Math.min(FOOD_LIMITS.kcal, r1(line.kcal * f)), protein: sc(line.protein, FOOD_LIMITS.macro), carbs: sc(line.carbs, FOOD_LIMITS.macro), fat: sc(line.fat, FOOD_LIMITS.macro) };
}

/** A saved ingredient (numbers for one unit) at a quantity → a line. */
export const lineFromIngredient = (ing, qty = 1) => scaleLine({ name: ing.name, qty: 1, unit: ing.unit, kcal: ing.kcal, protein: ing.protein, carbs: ing.carbs, fat: ing.fat }, qty);

/** A line saved to the Ingredients list: its numbers per one unit. */
export function ingredientFromLine(line, id = newId('i'), now = Date.now()) {
  const per = (v) => (v == null ? null : r3(v / line.qty));
  return normalizeIngredient({ id, name: line.name, unit: line.unit, kcal: per(line.kcal), protein: per(line.protein), carbs: per(line.carbs), fat: per(line.fat), createdAt: now });
}

/** Sum of lines: { kcal, protein, carbs, fat } (a macro is null when no line has it). */
export function sumLines(lines) {
  const out = { kcal: 0, protein: null, carbs: null, fat: null };
  for (const l of lines ?? []) {
    out.kcal += l.kcal ?? 0;
    for (const k of MACROS) if (l[k] != null) out[k] = r1((out[k] ?? 0) + l[k]);
  }
  out.kcal = Math.round(out.kcal);
  return out;
}

/** A meal's totals for one serving: the sum of its ingredients, or its own numbers when it has none. */
export function mealTotals(meal) {
  if (meal.ingredients?.length) return sumLines(meal.ingredients);
  return { kcal: meal.kcal ?? 0, protein: meal.protein ?? null, carbs: meal.carbs ?? null, fat: meal.fat ?? null };
}

export function normalizeMeal(raw) {
  const title = text(raw?.title);
  if (!title || !idOk(raw?.id) || RESERVED.has(raw.id)) return null;
  const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : []).slice(0, FOOD_LIMITS.ingredients).map(normalizeLine).filter(Boolean);
  const t = Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : 0;
  return {
    id: raw.id, title, ingredients,
    kcal: num(raw.kcal, FOOD_LIMITS.kcal) ?? 0, protein: num(raw.protein, FOOD_LIMITS.macro), carbs: num(raw.carbs, FOOD_LIMITS.macro), fat: num(raw.fat, FOOD_LIMITS.macro),
    uses: Number.isInteger(raw.uses) && raw.uses >= 0 ? Math.min(raw.uses, 1e6) : 0,
    lastUsed: Number.isFinite(raw.lastUsed) && raw.lastUsed > 0 ? raw.lastUsed : 0,
    createdAt: t,
  };
}

const packOf = (raw) => (PACK_IDS.includes(raw?.pack) ? raw.pack : STARTER_PACK[raw?.id] ?? null);
export function normalizeIngredient(raw) {
  const name = text(raw?.name);
  if (!name || !idOk(raw?.id) || RESERVED.has(raw.id)) return null;
  const lastQty = num(raw.lastQty, FOOD_LIMITS.qty, 0.01, 2);
  const serving = num(raw.serving, FOOD_LIMITS.qty, 0.01, 2);
  return {
    // Per one unit, to 3 decimals (a gram of rice is 1.3 kcal, 0.027 g protein)
    id: raw.id, name, unit: text(raw.unit, FOOD_LIMITS.unit), kcal: num(raw.kcal, FOOD_LIMITS.kcal, 0, 3) ?? 0,
    protein: num(raw.protein, FOOD_LIMITS.macro, 0, 3), carbs: num(raw.carbs, FOOD_LIMITS.macro, 0, 3), fat: num(raw.fat, FOOD_LIMITS.macro, 0, 3),
    createdAt: Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : 0,
    // 1.23, all optional (left out when unset, so 1.22 records read back unchanged):
    ...(STARTER_IDS.has(raw.id) ? { starter: true } : {}), // one of the starter foods (your copy of it)
    ...(packOf(raw) ? { pack: packOf(raw) } : {}), // 1.24: your copy of a food from this pack (same id)
    ...(raw.hidden === true ? { hidden: true } : {}), // hidden from Foods and search
    ...(raw.auto === true ? { auto: true } : {}), // saved by logging it (quick add or "Create"), not in the editor
    ...(serving && serving > 0 ? { serving } : {}), // the usual amount of a weight food (g or ml)
    ...(lastQty && lastQty > 0 ? { lastQty } : {}), // the amount you logged last time
    ...(Number.isInteger(raw.uses) && raw.uses > 0 ? { uses: Math.min(raw.uses, 1e6) } : {}),
    ...(Number.isFinite(raw.lastUsed) && raw.lastUsed > 0 ? { lastUsed: raw.lastUsed } : {}),
  };
}

const uniqueById = (list, max) => {
  const seen = new Set();
  return list.filter((x) => x && !seen.has(x.id) && seen.add(x.id)).slice(0, max);
};
export const normalizeMeals = (raw) => uniqueById((Array.isArray(raw) ? raw : []).slice(0, FOOD_LIMITS.meals * 2).map(normalizeMeal), FOOD_LIMITS.meals);
export const normalizeIngredients = (raw) => uniqueById((Array.isArray(raw) ? raw : []).slice(0, FOOD_LIMITS.savedIngredients * 2).map(normalizeIngredient), FOOD_LIMITS.savedIngredients);

// ---------- entries ----------

export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object' || !idOk(raw.id)) return null;
  const servings = num(raw.servings, FOOD_LIMITS.servings, 0.1);
  const kcal = num(raw.kcal, FOOD_LIMITS.kcal);
  const m = Object.fromEntries(MACROS.map((k) => [k, num(raw[k], FOOD_LIMITS.macro)]));
  if (kcal == null && m.protein == null && m.carbs == null && m.fat == null) return null; // nothing to count
  const ingredients = Array.isArray(raw.ingredients) ? raw.ingredients.slice(0, FOOD_LIMITS.ingredients).map(normalizeLine).filter(Boolean) : [];
  return {
    id: raw.id, name: text(raw.name), kcal, kcalCalc: raw.kcalCalc === true && kcal != null, ...m,
    servings: servings && servings > 0 ? servings : 1,
    at: Number.isFinite(raw.at) && raw.at > 0 ? raw.at : 0,
    ...(idOk(raw.mealId) ? { mealId: raw.mealId } : {}),
    ...(ingredients.length ? { ingredients } : {}),
    ...(SECTIONS.includes(raw.section) ? { section: raw.section } : {}), // 1.23: Breakfast, Lunch, Snacks or Dinner
    ...(idOk(raw.foodId) && !RESERVED.has(raw.foodId) ? { foodId: raw.foodId } : {}), // 1.23: logged from this saved food
  };
}

/** { date: [entry] } with valid dates and entries only (at most 100 a day). Throws past the day limit. */
export function normalizeFoodLog(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const days = Object.keys(raw);
  if (days.length > FOOD_LIMITS.days) throw new Error(`This backup has ${days.length.toLocaleString('en')} days of food; VANE imports at most ${FOOD_LIMITS.days.toLocaleString('en')}. Nothing was imported.`);
  for (const date of days) {
    if (!isDate(date) || RESERVED.has(date) || !Array.isArray(raw[date])) continue;
    const list = uniqueById(raw[date].slice(0, FOOD_LIMITS.entriesPerDay * 2).map(normalizeEntry), FOOD_LIMITS.entriesPerDay);
    if (list.length) out[date] = list;
  }
  return out;
}

export function normalizeFoodSettings(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const kcal = readNum(r.kcal, 10000, 1);
  const protein = readNum(r.protein, 1000, 1);
  const packsOff = Array.isArray(r.packsOff) ? PACK_IDS.filter((p) => r.packsOff.includes(p)) : [];
  return {
    enabled: r.enabled === true, proteinOnly: r.proteinOnly === true,
    kcal: kcal == null || kcal === undefined ? null : Math.round(kcal),
    protein: protein == null || protein === undefined ? null : Math.round(protein),
    ...(packsOff.length ? { packsOff } : {}), // 1.24: food packs turned off (all on when left out)
  };
}

/** A new entry from the quick-add values. */
export const quickEntry = (values, id = newId('e'), now = Date.now()) => normalizeEntry({ id, at: now, ...values });

/**
 * An entry logged from a saved meal: its title and (possibly tweaked, for this time only) ingredient lines are copied.
 * `lines` defaults to the meal's own; the meal itself is never changed here.
 */
export function mealEntry(meal, { servings = 1, lines = meal.ingredients, id = newId('e'), now = Date.now() } = {}) {
  const ing = (lines ?? []).map(normalizeLine).filter(Boolean);
  const t = ing.length ? sumLines(ing) : mealTotals({ ...meal, ingredients: [] });
  return normalizeEntry({ id, at: now, name: meal.title, ...t, kcalCalc: false, servings, mealId: meal.id, ingredients: structuredClone(ing) });
}

/** A saved meal from a one-off entry ("Save as a meal"): its own numbers, no ingredients. */
export const mealFromEntry = (e, id = newId('m'), now = Date.now()) => normalizeMeal({ id, title: e.name, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat, ingredients: e.ingredients ?? [], createdAt: now, uses: 1, lastUsed: now });

/** One entry's totals (× servings). */
export function entryTotals(e) {
  const x = (v) => (v == null ? null : r1(v * e.servings));
  return { kcal: e.kcal == null ? null : Math.round(e.kcal * e.servings), protein: x(e.protein), carbs: x(e.carbs), fat: x(e.fat) };
}

/** A day's totals: { kcal, protein, carbs, fat, entries }. */
export function dayTotals(entries) {
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0, entries: (entries ?? []).length };
  for (const e of entries ?? []) {
    const t = entryTotals(e);
    out.kcal += t.kcal ?? 0;
    for (const k of MACROS) out[k] = r1(out[k] + (t[k] ?? 0));
  }
  out.kcal = Math.round(out.kcal);
  return out;
}

/** Copies of entries for another day (new ids and times; same numbers and snapshots). */
export const copyEntries = (entries, now = Date.now()) => (entries ?? []).map((e, i) => normalizeEntry({ ...structuredClone(e), id: newId('e'), at: now + i }));

/** "Ingredients as text" for the CSV and the expanded row: "2 egg 156 kcal 12 g protein; …". */
export const lineText = (l, { proteinOnly = false } = {}) => [`${r2(l.qty)}${l.unit ? ` ${l.unit}` : ''} ${l.name}`, proteinOnly ? null : `${Math.round(l.kcal)} kcal`, l.protein != null ? `${l.protein} g protein` : null].filter(Boolean).join(', ');

// ---------- saved meals: order and search ----------

/** Most used first, then most recently used, then newest, then by title. */
export const rankMeals = (meals) => [...meals].sort((a, b) => b.uses - a.uses || b.lastUsed - a.lastUsed || b.createdAt - a.createdAt || a.title.localeCompare(b.title));

const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
/**
 * Search meals (by title or any ingredient name) and saved ingredients (by name). Every word must match.
 * → { meals (ranked), ingredients (by name) }
 */
export function searchFood(meals, ingredients, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hit = (...fields) => words.every((w) => fields.some((f) => fold(f).includes(w)));
  return {
    meals: rankMeals(meals.filter((m) => !words.length || hit(m.title, ...m.ingredients.map((l) => l.name)))),
    ingredients: [...ingredients].filter((i) => !words.length || hit(i.name, i.unit)).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** A meal after it's logged: one more use, used now. */
export const markUsed = (meal, now = Date.now()) => ({ ...meal, uses: meal.uses + 1, lastUsed: now });

/** "Copy and edit": the same meal under a new id, "(copy)" on the title, not used yet. */
export const duplicateMeal = (meal, id = newId('m'), now = Date.now()) => normalizeMeal({ ...structuredClone(meal), id, title: `${meal.title} (copy)`.slice(0, FOOD_LIMITS.name), uses: 0, lastUsed: 0, createdAt: now });

// ---------- targets ----------

/**
 * The day's targets: the override in Settings → Food log if set, else the app's estimate (nutrition.js targets), else
 * none. Protein is the estimate's range (low–high g): the bar fills to the low end, the high end is marked; an override
 * is a single number. A calorie target under a sensible floor (the estimated BMR, or 1,200 kcal) gets a gentle note.
 *   estimate: targets() result or null
 * → { kcal, kcalFrom: 'override' | 'estimate' | null, protein: { lo, hi } | null, proteinFrom, floorNote, bmr }
 */
export function foodTargets(food, estimate) {
  const kcal = food?.kcal ?? estimate?.calories?.target ?? null;
  const kcalFrom = food?.kcal != null ? 'override' : estimate ? 'estimate' : null;
  const protein = food?.protein != null ? { lo: food.protein, hi: food.protein } : estimate ? { lo: estimate.protein.lo, hi: estimate.protein.hi } : null;
  const bmr = estimate ? Math.round((estimate.bmr.lo + estimate.bmr.hi) / 2) : null;
  let floorNote = null;
  if (kcal != null && !food?.proteinOnly) {
    if (bmr != null && kcal < bmr) floorNote = `This target is below your estimated resting energy use (about ${bmr.toLocaleString('en')} kcal). Eating that little every day is hard to keep up; a target at or above it is easier to sustain.`;
    else if (kcal < KCAL_FLOOR) floorNote = `This target is under ${KCAL_FLOOR.toLocaleString('en')} kcal. That is very little for most adults; a higher target is easier to sustain.`;
  }
  return { kcal, kcalFrom, protein, proteinFrom: food?.protein != null ? 'override' : estimate ? 'estimate' : null, floorNote, bmr };
}

/** Protein still to go to the low end of the target (never negative). null without a target. */
export const proteinLeft = (eaten, t) => (t?.protein ? Math.max(0, r1(t.protein.lo - (eaten ?? 0))) : null);

// ---------- weeks ----------

/**
 * A week's averages over LOGGED days only (days with at least one entry), up to `today` (days after it don't count).
 * → { start, end, days: [{ date, logged, kcal, protein }], logged, counted (days in the week so far), kcal, protein }
 *   kcal / protein: the average over logged days, or null with none logged.
 */
export function weekSummary(foodLog, start, today) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const list = date <= today ? foodLog[date] ?? [] : [];
    const t = dayTotals(list);
    return { date, logged: list.length > 0, kcal: list.length ? t.kcal : null, protein: list.length ? t.protein : null, future: date > today };
  });
  const logged = days.filter((d) => d.logged);
  const avg = (k) => (logged.length ? r1(logged.reduce((n, d) => n + d[k], 0) / logged.length) : null);
  return { start, end: addDays(start, 6), days, logged: logged.length, counted: days.filter((d) => !d.future).length, kcal: avg('kcal') == null ? null : Math.round(avg('kcal')), protein: avg('protein') };
}

/** The last `n` weeks (this one last), each from the user's week start. */
export function recentWeeks(foodLog, today, weekStartsOn = 1, n = 4) {
  const first = addDays(startOfWeek(today, weekStartsOn), -7 * (n - 1));
  return Array.from({ length: n }, (_, i) => weekSummary(foodLog, addDays(first, 7 * i), today));
}

// ---------- bodyweight ----------

export const MIN_WEIGH_INS = 3;
const weighInsIn = (entries, from, to) => entries.filter((e) => e.weight != null && e.date >= from && e.date <= to).length;

/**
 * Weekly change of the 7-day average bodyweight for the week starting `start`: the average at the week's end (or
 * `today` if sooner) minus the average a week before. Only with at least 3 weigh-ins in each of those 7-day windows:
 * otherwise null (no rate without enough data). → { change (kg), weighIns } | null
 */
export function weeklyWeightChange(entries, start, today) {
  const end = addDays(start, 6) < today ? addDays(start, 6) : today;
  const prev = addDays(end, -7);
  const n = weighInsIn(entries, addDays(end, -6), end);
  if (n < MIN_WEIGH_INS || weighInsIn(entries, addDays(prev, -6), prev) < MIN_WEIGH_INS) return null;
  const a = movingAverage(entries, end);
  const b = movingAverage(entries, prev);
  return a == null || b == null ? null : { change: r2(a - b), weighIns: n };
}

/** The 7-day moving average for each day in [from, to] that has any weigh-in in its window: [{ date, value, line }]. */
export function weightSeries(entries, from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const e = entries.find((x) => x.date === d && x.weight != null);
    const avg = movingAverage(entries, d);
    if (e) out.push({ date: d, value: e.weight, line: avg });
  }
  return out;
}

/**
 * "Cut check" (a guide): the change in the 7-day-average bodyweight over the last 4 weeks, beside the change in best
 * est. 1RM for the 3 most-logged compound lifts over the same 4 weeks (best in the latest 2 weeks vs the 2 before).
 *   body: Body log entries; lifts: [{ name, history: exerciseHistory(…) }] (the caller picks the 3 lifts)
 * → { weightChange (kg), strengthPct, lifts: [{ name, before, after, pct }] } | null without enough data
 *   (3+ weigh-ins in the 7 days at each end, and at least one lift with a session in each half).
 */
export function cutCheck(body, lifts, today) {
  const then = addDays(today, -28);
  if (weighInsIn(body, addDays(today, -6), today) < MIN_WEIGH_INS || weighInsIn(body, addDays(then, -6), then) < MIN_WEIGH_INS) return null;
  const weightChange = r1(movingAverage(body, today) - movingAverage(body, then));
  const mid = addDays(today, -13);
  const rows = [];
  for (const l of lifts) {
    const best = (from, to) => Math.max(0, ...l.history.filter((x) => x.date >= from && x.date <= to).map((x) => x.best.e1rm));
    const before = best(addDays(today, -27), addDays(mid, -1));
    const after = best(mid, today);
    if (before > 0 && after > 0) rows.push({ name: l.name, before: r1(before), after: r1(after), pct: r1(((after - before) / before) * 100) });
  }
  if (!rows.length) return null;
  return { weightChange, strengthPct: Math.round(rows.reduce((n, r) => n + r.pct, 0) / rows.length), lifts: rows };
}

// ---------- CSV ----------

export const FOOD_CSV_HEADER = ['date', 'name', 'servings', 'kcal', 'kcal calculated', 'protein g', 'carbs g', 'fat g', 'saved meal', 'ingredients'];
/** Rows (one per entry, totals × servings, ingredients as text), oldest day first, in the order logged. */
export function foodRows(foodLog, meals = []) {
  const titles = new Map(meals.map((m) => [m.id, m.title]));
  const rows = [];
  for (const date of Object.keys(foodLog).sort()) {
    for (const e of foodLog[date]) {
      const t = entryTotals(e);
      rows.push([date, e.name, e.servings, t.kcal ?? '', e.kcalCalc ? 'yes' : 'no', t.protein ?? '', t.carbs ?? '', t.fat ?? '',
        e.mealId ? titles.get(e.mealId) ?? '(deleted)' : '', (e.ingredients ?? []).map((l) => lineText(l)).join('; ')]);
    }
  }
  return rows;
}


// ---------- 1.23: sections, starter foods, quantities, auto-save, Recent and Frequent, the week strip, charts ----------

/** The section for a time (ms or Date), local clock: 4–11 Breakfast, 11–16 Lunch, 16–19 Snacks, 19–4 Dinner. */
export function sectionAt(time = Date.now()) {
  const hr = new Date(time).getHours();
  return hr >= 4 && hr < 11 ? 'breakfast' : hr >= 11 && hr < 16 ? 'lunch' : hr >= 16 && hr < 19 ? 'snacks' : 'dinner';
}
/** An entry's section: its own, else from the time it was logged (Snacks when that's unknown). */
export const sectionOf = (e) => (SECTIONS.includes(e?.section) ? e.section : e?.at > 0 ? sectionAt(e.at) : 'snacks');
/** The day's entries by section, in order: [{ section, entries, totals }] (every section, empty ones too). */
export const groupBySection = (entries) => SECTIONS.map((section) => {
  const list = (entries ?? []).filter((e) => sectionOf(e) === section);
  return { section, entries: list, totals: dayTotals(list) };
});

/**
 * Your foods: the ones you saved, made or used (1.24: a pack food is copied in when you log, edit, add or hide it;
 * the packs themselves are searched where they are, foodpacks.js). Hidden ones are included, flagged; visibleFoods()
 * leaves them out. A starter food you used in 1.23 has no carbs or fat: while its numbers are still the shipped ones,
 * it shows the carbs and fat 1.24 gives it (your saved copy is not changed).
 */
export function myFoods(stored) {
  const ship = new Map(STARTER_FOODS.map((f) => [f.id, f]));
  return (stored ?? []).map((f) => {
    const s = ship.get(f.id);
    if (!s || f.carbs != null || f.fat != null || f.kcal !== s.kcal || f.protein !== s.protein || f.unit !== s.unit) return f;
    return { ...f, carbs: s.carbs, fat: s.fat };
  });
}
export const visibleFoods = (list) => list.filter((f) => !f.hidden);

/**
 * "Reset pack foods": your copies of pack foods go back to the pack's numbers and show again; how often you used one
 * (and the amount you last logged) is kept. A copy made only by hiding it, never used, goes. Your own foods stay.
 *   pack: id → the pack food (the catalog's byId; the starter foods are always known)
 */
export function resetPackFoods(stored, pack = new Map()) {
  const ship = (id) => pack.get(id) ?? STARTER_FOODS.find((f) => f.id === id) ?? null;
  return (stored ?? []).flatMap((f) => {
    const s = ship(f.id);
    if (!s) return [f];
    if (f.hidden && !f.uses && !f.lastQty) return [];
    return [normalizeIngredient({ ...s, uses: f.uses, lastUsed: f.lastUsed, lastQty: f.lastQty, createdAt: f.createdAt })];
  });
}
/** Your copies of pack foods that differ from the pack (name, unit or numbers), and the ones hidden. */
export function packFoodChanges(stored, pack = new Map()) {
  let edited = 0; let hidden = 0;
  for (const f of stored ?? []) {
    const s = pack.get(f.id) ?? STARTER_FOODS.find((x) => x.id === f.id);
    if (!s) continue;
    if (f.hidden) { hidden++; continue; }
    if (['name', 'unit', 'kcal', 'protein', 'serving'].some((k) => (f[k] ?? null) !== (s[k] ?? null)) || ['carbs', 'fat'].some((k) => f[k] != null && f[k] !== s[k])) edited++;
  }
  return { edited, hidden };
}

/** Weight foods (unit g or ml) take an amount in grams; anything else counts units in half steps. */
export const isWeightUnit = (unit) => /^(g|ml)$/i.test(String(unit ?? '').trim());
/** One usual amount: the food's serving (g/ml), else 100 g for a weight food, else 1 unit. */
export const baseQty = (f) => f.serving ?? (isWeightUnit(f.unit) ? 100 : 1);
/** What a new log starts at: the amount you logged last time, else one usual amount. */
export const defaultQty = (f) => f.lastQty ?? baseQty(f);
export const qtyStep = (f) => (isWeightUnit(f.unit) ? 10 : 0.5);
/** 1.24: a dish from a food pack comes in portions: Small, Regular and Large (0.75, 1 and 1.5). */
export const isPortionFood = (f) => DISH_PACKS.has(f?.pack) && !f.starter && !isWeightUnit(f.unit);
/** ½, 1, 1½ and 2 usual amounts (a dish: Small, Regular, Large). */
export const qtyPresets = (f) => (isPortionFood(f) ? PORTIONS.map((p) => p.qty) : [0.5, 1, 1.5, 2].map((m) => r2(m * baseQty(f))));
/** The presets with their labels: "Small" … for a dish, "½" … for units, "100 g" … for weight foods. → [{ qty, label }] */
export function qtyChoices(f) {
  if (isPortionFood(f)) return PORTIONS.map((p) => ({ ...p }));
  const half = { 0.5: '½', 1: '1', 1.5: '1½', 2: '2' };
  return [0.5, 1, 1.5, 2].map((m) => { const qty = r2(m * baseQty(f)); return { qty, label: isWeightUnit(f.unit) ? fmt1(qty) : half[m] }; });
}
const fmt1 = (n) => Number(n ?? 0).toLocaleString('en', { maximumFractionDigits: 1 });
const fmt0 = (n) => Number(n ?? 0).toLocaleString('en', { maximumFractionDigits: 0 });
/** "150 g", "2 roti", "1.5 servings". */
export function qtyText(qty, unit) {
  const u = String(unit ?? '').trim();
  if (isWeightUnit(u)) return `${fmt1(qty)} ${u.toLowerCase()}`;
  if (!u || u === 'serving') return `${fmt1(qty)} ${qty === 1 ? 'serving' : 'servings'}`;
  return `${fmt1(qty)} ${u}`;
}
/** "100 g = 265 kcal, 18 g protein", "1 egg = 78 kcal, 6 g protein" (1.24: then carbs and fat, when known). */
export function perText(f, { proteinOnly = false, macros = false } = {}) {
  const k = isWeightUnit(f.unit) ? 100 : 1;
  const parts = [proteinOnly ? null : `${fmt0(f.kcal * k)} kcal`, f.protein != null ? `${fmt1(f.protein * k)} g protein` : null,
    macros && f.carbs != null ? `${fmt1(f.carbs * k)} g carbs` : null, macros && f.fat != null ? `${fmt1(f.fat * k)} g fat` : null].filter(Boolean);
  return `${isWeightUnit(f.unit) ? `100 ${String(f.unit).trim().toLowerCase()}` : `1 ${f.unit || 'serving'}`} = ${parts.join(', ') || 'no numbers'}`;
}

/** An entry for an amount of a saved food: one line (its numbers for that amount), linked by foodId. */
export function foodEntry(food, qty = defaultQty(food), { section, id = newId('e'), now = Date.now() } = {}) {
  const line = lineFromIngredient(food, qty);
  return normalizeEntry({ id, at: now, name: food.name, kcal: line.kcal, protein: line.protein, carbs: line.carbs, fat: line.fat, servings: 1, ingredients: [line], foodId: food.id, section });
}
/** A food after it's logged: one more use, used now, this amount remembered. */
export const markFoodUsed = (food, qty, now = Date.now()) => normalizeIngredient({ ...food, uses: (food.uses ?? 0) + 1, lastUsed: now, lastQty: qty });

const sameName = (a, b) => fold(text(a)) === fold(text(b));
/**
 * Auto-save a named quick add (or "Create") as a food, numbers per serving. → { food, created, updated } | null (no name)
 * A name you already have (any case) makes no second food: one that was auto-saved takes the newest numbers; a starter
 * food or one you made yourself stays as it is.
 */
export function autoFood(values, foods, { id = newId('i'), now = Date.now() } = {}) {
  const name = text(values?.name);
  if (!name) return null;
  const nums = { kcal: values.kcal ?? 0, protein: values.protein ?? null, carbs: values.carbs ?? null, fat: values.fat ?? null };
  const have = visibleFoods(foods ?? []).find((f) => sameName(f.name, name));
  if (have) return have.auto ? { food: normalizeIngredient({ ...have, ...nums }), created: false, updated: true } : { food: have, created: false, updated: false };
  return { food: normalizeIngredient({ id, name, unit: 'serving', ...nums, auto: true, createdAt: now }), created: true, updated: false };
}

/** One logged entry as a meal line: a food's own line, or the entry's totals as "n servings". */
function entryAsLine(e) {
  if (e.ingredients?.length === 1 && e.servings === 1 && e.foodId) return structuredClone(e.ingredients[0]);
  const t = entryTotals(e);
  return normalizeLine({ name: e.name || 'Food', qty: e.servings, unit: 'serving', kcal: t.kcal ?? 0, protein: t.protein, carbs: t.carbs, fat: t.fat });
}
/** "Save these as a meal": the entries added in one go → a saved meal (one line each), already used once. */
export function mealFromAdded(entries, title, { id = newId('m'), now = Date.now() } = {}) {
  if (!entries?.length) return null;
  return normalizeMeal({ id, title, ingredients: entries.map(entryAsLine).filter(Boolean), createdAt: now, uses: 1, lastUsed: now });
}
/** "Breakfast", or "Breakfast (2)" when you already have one by that name. */
export function suggestMealTitle(section, meals) {
  const base = SECTION_LABELS[section] ?? 'Meal';
  const taken = (t) => (meals ?? []).some((m) => sameName(m.title, t));
  if (!taken(base)) return base;
  let n = 2;
  while (taken(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

/**
 * Recent: named entries from the last `days` days, and saved meals used in that time (e.g. just saved with "Save these
 * as a meal"), newest first, once per saved meal, food or name. → [{ key, entry | meal, date, at }]
 */
export function recentItems(foodLog, today, { days = 30, limit = 20, meals = [] } = {}) {
  const from = addDays(today, -(days - 1));
  const items = new Map();
  for (const date of Object.keys(foodLog ?? {}).filter((d) => d >= from && d <= today)) {
    for (const e of foodLog[date]) {
      const key = e.mealId ? `m:${e.mealId}` : e.foodId ? `f:${e.foodId}` : e.name ? `n:${fold(e.name)}` : null;
      if (!key) continue;
      const had = items.get(key);
      if (!had || e.at > had.at) items.set(key, { key, entry: e, date, at: e.at });
    }
  }
  const localDate = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  for (const m of meals ?? []) {
    if (!(m.lastUsed > 0)) continue;
    const date = localDate(m.lastUsed);
    if (date < from || date > today) continue;
    const key = `m:${m.id}`;
    const had = items.get(key);
    if (!had || m.lastUsed > had.at) items.set(key, { key, meal: m, date, at: m.lastUsed });
  }
  return [...items.values()].sort((a, b) => b.at - a.at).slice(0, limit);
}
/** Log a past entry again: the same numbers and snapshot, new id and time, this section. */
export const relogEntry = (e, { section, id = newId('e'), now = Date.now() } = {}) => normalizeEntry({ ...structuredClone(e), id, at: now, section });

/** Frequent: meals and (visible) foods used at least once, most uses first, then most recent. → [{ kind, item }] */
export function frequentItems(meals, foods, n = 8) {
  return [...(meals ?? []).map((item) => ({ kind: 'meal', item })), ...visibleFoods(foods ?? []).map((item) => ({ kind: 'food', item }))]
    .filter((x) => (x.item.uses ?? 0) > 0)
    .sort((a, b) => b.item.uses - a.item.uses || (b.item.lastUsed ?? 0) - (a.item.lastUsed ?? 0))
    .slice(0, n);
}

/**
 * The Food screen's week strip: the week holding `date`, from your week start. Each day's kcal against a scale that
 * reaches past the target; days not logged are empty. Averages over logged days (weekSummary).
 * → { start, days: [{ date, kcal, protein, logged, future, isToday, selected, frac }], max, targetFrac, kcal, protein, logged, counted }
 */
export function weekStrip(foodLog, date, { weekStartsOn = 1, today, target = null } = {}) {
  const w = weekSummary(foodLog, startOfWeek(date, weekStartsOn), today);
  const max = Math.round(Math.max(target ?? 0, ...w.days.map((d) => d.kcal ?? 0)) * 1.1) || 1;
  return {
    ...w, max, targetFrac: target ? target / max : null, thisWeek: today >= w.start && today <= w.end,
    // 1.24.1: `over` = past the calorie target (amber with an outline on screen, so not colour only).
    days: w.days.map((d) => ({ ...d, isToday: d.date === today, selected: d.date === date, frac: d.logged ? d.kcal / max : null, over: !!(target && d.logged && d.kcal > target) })),
  };
}
/** "Avg 1,248 kcal, 71 g protein, 2 days logged" (1.24.1: one short line). */
export function weekCaption(s, { proteinOnly = false, int = fmt0, one = fmt1 } = {}) {
  if (!s.counted) return 'This week hasn’t started yet';
  if (!s.logged) return s.thisWeek ? 'Nothing logged yet this week' : 'Nothing logged that week';
  const parts = [proteinOnly || s.kcal == null ? null : `${int(s.kcal)} kcal`, s.protein != null ? `${one(s.protein)} g protein` : null].filter(Boolean);
  return `Avg ${parts.join(', ')}, ${s.logged} ${s.logged === 1 ? 'day' : 'days'} logged`;
}

/** Calories left against the target, or over it: { value, over } (neutral words on screen); null with no target. */
export function kcalLeft(eaten, target) {
  if (!target) return null;
  const d = Math.round(target - (eaten ?? 0));
  return { value: Math.abs(d), over: d < 0 };
}

/**
 * Chart rows for every day in [from, to]: { date, logged, kcal, protein, avg7 } — not logged = null numbers (a gap);
 * avg7 = average kcal over the logged days among that day and the 6 before (null when none).
 */
export function chartDays(foodLog, from, to) {
  const totals = (d) => { const l = foodLog?.[d] ?? []; return l.length ? dayTotals(l) : null; };
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const t = totals(d);
    const win = Array.from({ length: 7 }, (_, i) => totals(addDays(d, -i))).filter(Boolean);
    out.push({ date: d, logged: !!t, kcal: t ? t.kcal : null, protein: t ? t.protein : null, avg7: win.length ? Math.round(win.reduce((n, x) => n + x.kcal, 0) / win.length) : null });
  }
  return out;
}
/** Bodyweight 7-day average for every day in [from, to] (null with no weigh-in in its 7 days): [{ date, avg, weighed }]. */
export function weightAvgSeries(body, from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const avg = movingAverage(body, d);
    out.push({ date: d, avg: avg == null ? null : r2(avg), weighed: body.some((e) => e.date === d && e.weight != null) });
  }
  return out;
}
