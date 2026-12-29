// Food log (1.23): the Day screen's Food card and the "Frequent" chips (also on the Food screen). One tap on a chip logs
// one serving (a food at the amount you logged last time); its amount button, or a long press, picks ½, 1, 1½ or 2.
import { h, icon, toast, sheet, fill } from '../ui.js';
import * as store from '../store.js';
import { dayTotals, frequentItems, mealTotals, defaultQty, qtyText, sectionAt, SECTION_LABELS, SERVINGS, proteinLeft, lineFromIngredient } from '../food.js';
import { int, one, po, ring } from './food.js';
import { openPicker } from './foodpicker.js';

/** Toast with Undo for something just logged. */
export function loggedToast(message, undo, after = () => {}) {
  toast(message, { timeout: 5000, action: { label: 'Undo', run: async () => { await undo(); after(); } } });
}

/** A frequent item's name, amount and numbers. */
function chipText(x, mult = 1) {
  if (x.kind === 'meal') {
    const t = mealTotals(x.item);
    return { name: x.item.title, amount: mult === 1 ? '1 serving' : `${one.format(mult)} servings`, kcal: Math.round((t.kcal ?? 0) * mult), protein: (t.protein ?? 0) * mult };
  }
  const q = defaultQty(x.item) * mult;
  const l = lineFromIngredient(x.item, q);
  return { name: x.item.name, amount: qtyText(q, x.item.unit), kcal: Math.round(l.kcal), protein: l.protein ?? 0 };
}
const nums = (t) => [po() ? null : `${int.format(t.kcal)} kcal`, `${one.format(t.protein)} g`].filter(Boolean).join(' · ');

/** Log a frequent item (× mult) on a date, in a section (default: the one for now). → { entry, undo } */
export async function logChip(date, x, mult = 1, section = sectionAt()) {
  return x.kind === 'meal'
    ? store.logMeal(date, x.item, mult, section)
    : store.logFood(date, x.item, Math.round(defaultQty(x.item) * mult * 100) / 100, section);
}

/** ½, 1, 1½ or 2 of a frequent item. → multiplier | null */
function chipAmountSheet(x) {
  return sheet({
    title: chipText(x).name,
    build: (close) => h('div', { class: 'food-menu-servings', role: 'group', 'aria-label': 'How much' },
      SERVINGS.map((m) => {
        const t = chipText(x, m);
        return h('button', { class: 'btn soft food-amt', type: 'button', dataset: { mult: String(m) }, onclick: () => close(m) },
          h('span', {}, t.amount), h('small', { class: 'num' }, nums(t)));
      })),
  });
}

/**
 * One chip: tap logs one serving; the amount button (or a long press) picks how much.
 * 1.24.1: `onLog(x, mult)` logs it some other way (the add sheet logs into its own section and counts it in its footer,
 * so no toast); `compact` shows the name and kcal only (the add sheet's row of equal-height chips).
 */
export function foodChip(x, { date, after = () => {}, onLog = null, compact = false }) {
  const t = chipText(x);
  const key = `${x.kind}:${x.item.id}`;
  const log = async (mult) => {
    if (onLog) { await onLog(x, mult); return; }
    let r;
    try { r = await logChip(date, x, mult); } catch (err) { toast(err.message); return; }
    after();
    loggedToast(`Logged ${t.name}${mult !== 1 ? ` × ${one.format(mult)}` : ''} to ${SECTION_LABELS[r.entry.section]}`, r.undo, after);
  };
  const pick = async () => { const m = await chipAmountSheet(x); if (m) log(m); };
  let timer = null;
  let long = false;
  const main = h('button', {
    class: 'food-chip-main', type: 'button', dataset: { chip: key, fkey: `chip-${key}` }, 'aria-label': `Log ${t.name}, ${t.amount}`,
    onclick: (e) => { if (long) { long = false; e.preventDefault(); return; } log(1); },
    onpointerdown: () => { long = false; clearTimeout(timer); timer = setTimeout(() => { long = true; pick(); }, 550); },
    onpointerup: () => clearTimeout(timer), onpointerleave: () => clearTimeout(timer), onpointercancel: () => clearTimeout(timer),
    oncontextmenu: (e) => { e.preventDefault(); },
  }, h('span', { class: 'food-chip-name' }, t.name), h('small', { class: 'food-chip-sub num' }, compact ? (po() ? `${one.format(t.protein)} g protein` : `${int.format(t.kcal)} kcal`) : `${t.amount} · ${nums(t)}`));
  return h('li', { class: 'food-chip', dataset: { kind: x.kind } }, main,
    h('button', { class: 'food-chip-amt', type: 'button', 'aria-label': `${t.name}: choose how much`, dataset: { chipAmt: key, fkey: `chipamt-${key}` }, onclick: pick }, icon('chevD')));
}

/** The chips list (most used first). */
export function chipList(items, opts) {
  return h('ul', { class: 'food-chips', id: opts.id ?? null }, items.map((x) => foodChip(x, opts)));
}

/**
 * The Day screen's Food card: calorie and protein rings with their numbers, "57 g protein to go", and a + that opens the
 * picker (section from the time of day). The body opens the Food screen. Nothing logged: "Log your first meal" and up to 3
 * frequent chips. Nothing at all when the food log is off.
 */
export function foodDayCard(date) {
  if (!store.foodOn()) return null;
  const card = h('section', { class: 'card food-card', id: 'food-day-card', 'aria-label': 'Food' });
  function draw() {
    const list = store.entriesOn(date);
    const t = dayTotals(list);
    const tg = store.foodTargetsNow();
    const proteinOnly = po();
    const left = proteinLeft(t.protein, tg);
    const kcalRing = !proteinOnly && tg.kcal ? h('span', { class: 'food-card-ring' }, ring(t.kcal / tg.kcal, { size: 52, stroke: 6, over: t.kcal > tg.kcal }), h('span', { class: 'ring-num num' }, int.format(t.kcal), h('small', {}, 'kcal'))) : null;
    const pRing = tg.protein ? h('span', { class: 'food-card-ring' }, ring(t.protein / tg.protein.lo, { size: 52, stroke: 6, over: t.protein > tg.protein.hi }), h('span', { class: 'ring-num num' }, one.format(t.protein), h('small', {}, 'g'))) : null;
    const sum = [proteinOnly ? null : `${int.format(t.kcal)}${tg.kcal ? ` of ${int.format(tg.kcal)}` : ''} kcal`, `${one.format(t.protein)}${tg.protein ? ` of ${int.format(tg.protein.lo)}` : ''} g protein`].filter(Boolean).join(' · ');
    const sub = left == null ? null : left > 0 ? `${one.format(left)} g protein to go` : 'Protein target reached';
    const freq = list.length ? [] : frequentItems(store.state.meals, store.foods(), 3);
    const section = sectionAt();
    card.classList.toggle('empty', !list.length);
    fill(card, 
      h('div', { class: 'food-card-row' },
        h('a', { class: 'food-card-main', href: `#/food/${date}`, id: 'food-day-open', dataset: { fkey: 'food-open' } },
          list.length && (kcalRing || pRing) ? h('span', { class: 'food-card-rings', 'aria-hidden': 'true' }, kcalRing, pRing) : h('span', { class: 'food-card-icon' }, icon('bowl')),
          h('span', { class: 'food-card-text' },
            h('strong', {}, 'Food'),
            h('small', { class: 'num', id: 'food-day-sum' }, list.length ? sum : 'Log your first meal'),
            list.length && sub ? h('small', { class: 'food-card-sub', id: 'food-day-left' }, sub) : null)),
        h('button', {
          class: 'food-card-add', type: 'button', id: 'food-day-add', 'aria-label': `Add food to ${SECTION_LABELS[section]}`, dataset: { fkey: 'food-add' },
          onclick: async () => { await openPicker({ date, section }); draw(); },
        }, icon('plus'))),
      freq.length ? chipList(freq, { date, after: draw, id: 'food-day-chips' }) : null);
  }
  draw();
  return card;
}
