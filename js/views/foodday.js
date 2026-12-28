// The Food screen (1.22): #/food/YYYY-MM-DD. Totals against targets, the day's entries (expand, edit, delete with Undo,
// copy), quick add, and saved meals and ingredients with search. Any past or future date.
import { h, icon, toast, sheet, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import {
  dayTotals, entryTotals, quickEntry, mealEntry, mealFromEntry, mealTotals, searchFood, duplicateMeal, lineText, lineFromIngredient,
  normalizeEntry, normalizeMeal,
} from '../food.js';
import { totalsCard, totalsText, dayLabel, one, po } from './food.js';
import { quickAddSheet, mealSheet, ingredientSheet, amountSheet, dateSheet, perUnitText } from './foodsheets.js';
import { todayISO, addDays, isValidISODate, formatDayTitle } from '../dates.js';

export function renderFood(root, dateArg) {
  const date = isValidISODate(dateArg) ? dateArg : todayISO();
  const view = h('div', { class: 'view food-view' });
  root.append(view);
  if (!store.foodOn()) {
    view.append(h('header', { class: 'topbar' }, h('a', { class: 'icon-btn', href: `#/day/${date}`, 'aria-label': 'Back to the day' }, icon('chevL')), h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Food'))),
      h('section', { class: 'card' }, h('p', {}, 'The food log is off.'), h('a', { class: 'btn primary', href: '#/settings/food' }, 'Turn it on in Settings')));
    return undefined;
  }
  const open = new Set(); // expanded entries
  let query = '';
  let tab = 'meals';
  const go = (d) => location.replace(`#/food/${d}`);

  function draw(focusSel = null) {
    const keep = focusSel ?? (document.activeElement?.dataset?.fkey ? `[data-fkey="${CSS.escape(document.activeElement.dataset.fkey)}"]` : null);
    view.replaceChildren(
      h('header', { class: 'topbar' },
        h('a', { class: 'icon-btn', href: `#/day/${date}`, 'aria-label': 'Back to the day' }, icon('chevL')),
        h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Food'))),
      h('nav', { class: 'food-datenav', 'aria-label': 'Day' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Previous day, ${formatDayTitle(addDays(date, -1))}`, dataset: { fkey: 'prev' }, onclick: () => go(addDays(date, -1)) }, icon('chevL')),
        h('button', {
          class: 'btn subtle food-date', type: 'button', id: 'food-date', dataset: { fkey: 'date' },
          onclick: async () => { const d = await dateSheet({ title: 'Go to a day', value: date }); if (d) go(d); },
        }, h('span', {}, dayLabel(date))),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Next day, ${formatDayTitle(addDays(date, 1))}`, dataset: { fkey: 'next' }, onclick: () => go(addDays(date, 1)) }, icon('chevR'))),
      totalsCard(date),
      h('button', { class: 'btn primary block food-add', type: 'button', id: 'food-add', dataset: { fkey: 'add' }, onclick: quickAdd }, icon('plus'), 'Add'),
      entriesCard(),
      savedCard());
    if (keep) view.querySelector(keep)?.focus({ preventScroll: true });
  }

  // ---------- entries ----------
  function entriesCard() {
    const list = store.entriesOn(date);
    return h('section', { class: 'card food-entries', 'aria-labelledby': 'food-ent-h' },
      h('h2', { id: 'food-ent-h' }, date === todayISO() ? 'Today' : formatDayTitle(date)),
      list.length
        ? h('ul', { class: 'food-list', id: 'food-entries' }, list.map(entryRow))
        : h('p', { class: 'muted', id: 'food-empty' }, 'Nothing logged yet.'),
      h('div', { class: 'food-actions' },
        h('button', { class: 'btn small soft', type: 'button', id: 'food-copy-y', dataset: { fkey: 'copy-y' }, disabled: !store.entriesOn(addDays(date, -1)).length, onclick: copyYesterday }, icon('copy'), 'Copy yesterday'),
        h('button', { class: 'btn small soft', type: 'button', id: 'food-copy-to', dataset: { fkey: 'copy-to' }, disabled: !list.length, onclick: copyTo }, icon('calendar'), 'Copy this day to…')));
  }

  function entryRow(e) {
    const t = entryTotals(e);
    const expanded = open.has(e.id);
    const lines = e.ingredients ?? [];
    return h('li', { class: `food-entry${expanded ? ' open' : ''}`, dataset: { entry: e.id } },
      h('div', { class: 'food-entry-row' },
        h('button', {
          class: 'food-entry-main', type: 'button', 'aria-expanded': lines.length ? String(expanded) : null, dataset: { fkey: `${e.id}:open` },
          onclick: () => { if (!lines.length) { editEntry(e); return; } if (expanded) open.delete(e.id); else open.add(e.id); draw(); },
        },
        h('span', { class: 'food-entry-name' }, e.name || 'Food', e.servings !== 1 ? h('span', { class: 'muted num' }, ` × ${one.format(e.servings)}`) : null),
        h('span', { class: 'food-entry-sum num' }, totalsText(t), e.kcalCalc && !po() ? h('span', { class: 'calc-tag' }, 'calculated') : null),
        lines.length ? icon(expanded ? 'chevU' : 'chevD', 'food-chev') : null),
        h('button', { class: 'icon-btn subtle', type: 'button', 'aria-label': `${e.name || 'Food'} options`, dataset: { fkey: `${e.id}:more` }, onclick: () => entryMenu(e) }, icon('more'))),
      expanded && lines.length ? h('ul', { class: 'food-lines-view' }, lines.map((l) => h('li', { class: 'num' }, lineText(l, { proteinOnly: po() })))) : null);
  }

  function entryMenu(e) {
    sheet({
      title: e.name || 'Food',
      build: (close) => h('div', { class: 'menu' },
        h('button', { class: 'menu-item', type: 'button', id: 'em-edit', onclick: () => { close(); editEntry(e); } }, icon('note'), h('span', {}, 'Edit')),
        h('button', { class: 'menu-item danger', type: 'button', id: 'em-delete', onclick: () => { close(); removeEntry(e); } }, icon('trash'), h('span', {}, 'Delete'))),
    });
  }

  async function editEntry(e) {
    if (e.ingredients?.length) {
      const r = await mealSheet({ meal: { title: e.name, ingredients: e.ingredients }, mode: 'entry', servings: e.servings });
      if (!r) return;
      const next = normalizeEntry({ ...e, name: r.title, ...r.totals, kcalCalc: false, servings: r.servings, ingredients: r.lines });
      if (next) await store.updateEntry(date, next);
    } else {
      const r = await quickAddSheet({ entry: e });
      if (!r) return;
      const next = normalizeEntry({ ...e, ...r.values });
      if (next) await store.updateEntry(date, next);
    }
    draw(`[data-entry="${CSS.escape(e.id)}"] .food-entry-main`);
    toast('Entry saved');
  }

  async function removeEntry(e) {
    const gone = await store.deleteEntry(date, e.id);
    draw('#food-add');
    if (gone) toast(`Deleted ${e.name || 'entry'}`, { timeout: 6000, action: { label: 'Undo', run: async () => { await store.restoreEntry(date, gone); draw(); } } });
  }

  async function quickAdd() {
    const r = await quickAddSheet({});
    if (!r) return;
    const e = quickEntry(r.values);
    try {
      await store.addEntry(date, e);
      if (r.saveAsMeal) { await store.saveMeal(mealFromEntry(e)); }
    } catch (err) { toast(err.message); return; }
    draw('#food-add');
    toast(r.saveAsMeal ? `Added ${e.name}, and saved as a meal` : `Added ${e.name || 'food'}`, { timeout: 5000, action: { label: 'Undo', run: async () => { const g = await store.deleteEntry(date, e.id); if (g) draw(); } } });
  }

  async function copyYesterday() {
    const from = addDays(date, -1);
    let copies;
    try { copies = await store.copyDay(from, date); } catch (err) { toast(err.message); return; }
    draw();
    toast(`Copied ${copies.length} from ${formatDayTitle(from)}`, { timeout: 6000, action: { label: 'Undo', run: async () => { await undoCopy(date, copies); draw(); } } });
  }

  async function copyTo() {
    const to = await dateSheet({ title: 'Copy this day to…', value: addDays(date, 1), confirm: 'Copy' });
    if (!to) return;
    if (to === date) { toast('Pick another day.'); return; }
    let copies;
    try { copies = await store.copyDay(date, to); } catch (err) { toast(err.message); return; }
    toast(`Copied ${copies.length} to ${formatDayTitle(to)}`, { timeout: 6000, action: { label: 'Undo', run: () => undoCopy(to, copies) } });
  }
  const undoCopy = async (day, copies) => {
    const ids = new Set(copies.map((c) => c.id));
    await store.setDayEntries(day, store.entriesOn(day).filter((e) => !ids.has(e.id)));
  };

  // ---------- saved meals and ingredients ----------
  function savedCard() {
    const found = searchFood(store.state.meals, store.state.foodIngredients, query);
    const searching = query.trim() !== '';
    const search = h('input', {
      type: 'search', id: 'food-search', class: 'food-text', placeholder: 'Search meals and ingredients', 'aria-label': 'Search meals and ingredients',
      autocomplete: 'off', value: query, dataset: { fkey: 'search' },
      oninput: (ev) => { query = ev.target.value; const pos = ev.target.selectionStart; draw('#food-search'); const s = view.querySelector('#food-search'); s?.setSelectionRange(pos, pos); },
    });
    const mealsList = h('ul', { class: 'food-list', id: 'food-meals' }, found.meals.map(mealRow));
    const ingList = h('ul', { class: 'food-list', id: 'food-ings' }, found.ingredients.map(ingRow));
    const segBtn = (id, label) => h('button', { type: 'button', class: 'seg-btn', 'aria-pressed': String(tab === id), dataset: { fkey: `tab-${id}` }, onclick: () => { tab = id; draw(`[data-fkey="tab-${id}"]`); } }, label);
    return h('section', { class: 'card food-saved', 'aria-labelledby': 'food-saved-h' },
      h('h2', { id: 'food-saved-h' }, 'Saved'),
      search,
      searching ? null : h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': 'Saved' }, segBtn('meals', `Meals (${store.state.meals.length})`), segBtn('ings', `Ingredients (${store.state.foodIngredients.length})`)),
      searching || tab === 'meals' ? [
        searching ? h('h3', { class: 'food-sub' }, 'Meals') : null,
        found.meals.length ? mealsList : h('p', { class: 'muted' }, searching ? 'No meals match.' : 'No saved meals yet.'),
        searching ? null : h('button', { class: 'btn block', type: 'button', id: 'food-new-meal', dataset: { fkey: 'new-meal' }, onclick: newMeal }, icon('plus'), 'New meal'),
      ] : null,
      searching || tab === 'ings' ? [
        searching ? h('h3', { class: 'food-sub' }, 'Ingredients') : null,
        found.ingredients.length ? ingList : h('p', { class: 'muted' }, searching ? 'No ingredients match.' : 'No saved ingredients yet. Save one from a meal, or add it here.'),
        searching ? null : h('button', { class: 'btn block', type: 'button', id: 'food-new-ing', dataset: { fkey: 'new-ing' }, onclick: newIngredient }, icon('plus'), 'New ingredient'),
      ] : null);
  }

  function mealRow(m) {
    const t = mealTotals(m);
    return h('li', { class: 'food-saved-row', dataset: { meal: m.id } },
      h('button', { class: 'food-entry-main', type: 'button', dataset: { fkey: `m-${m.id}` }, 'aria-label': `Log ${m.title}, 1 serving`, onclick: () => logMeal(m, 1) },
        h('span', { class: 'food-entry-name' }, m.title),
        h('span', { class: 'food-entry-sum num' }, totalsText(t), m.ingredients.length ? h('span', { class: 'muted' }, ` · ${m.ingredients.length} ingredient${m.ingredients.length === 1 ? '' : 's'}`) : null)),
      h('button', { class: 'icon-btn subtle', type: 'button', 'aria-label': `${m.title} options`, dataset: { fkey: `m-${m.id}:more` }, onclick: () => mealMenu(m) }, icon('more')));
  }

  function mealMenu(m) {
    sheet({
      title: m.title,
      build: (close) => h('div', { class: 'menu' },
        h('div', { class: 'food-menu-servings', role: 'group', 'aria-label': 'Log servings' },
          [0.5, 1.5, 2].map((n) => h('button', { class: 'btn soft', type: 'button', dataset: { logServings: String(n) }, onclick: () => { close(); logMeal(m, n); } }, `Log ${one.format(n)}`)),
          h('button', { class: 'btn soft', type: 'button', id: 'mm-custom', onclick: async () => { close(); const n = await amountSheet({ title: `Log ${m.title}` }); if (n) logMeal(m, n); } }, 'Other…')),
        h('button', { class: 'menu-item', type: 'button', id: 'mm-tweak', onclick: () => { close(); tweakAndLog(m); } }, icon('list-details'), h('span', {}, 'Change for this time, then log')),
        h('button', { class: 'menu-item', type: 'button', id: 'mm-edit', onclick: () => { close(); editMeal(m); } }, icon('note'), h('span', {}, 'Edit')),
        h('button', { class: 'menu-item', type: 'button', id: 'mm-dup', onclick: () => { close(); copyMeal(m); } }, icon('copy'), h('span', {}, 'Copy and edit')),
        h('button', { class: 'menu-item danger', type: 'button', id: 'mm-delete', onclick: () => { close(); deleteMeal(m); } }, icon('trash'), h('span', {}, 'Delete'))),
    });
  }

  async function logMeal(m, servings, lines = undefined) {
    const e = mealEntry(m, { servings, ...(lines ? { lines } : {}) });
    try { await store.addEntry(date, e); } catch (err) { toast(err.message); return; }
    await store.markMealUsed(m.id);
    draw();
    toast(`Logged ${m.title}${servings !== 1 ? ` × ${one.format(servings)}` : ''}`, { timeout: 5000, action: { label: 'Undo', run: async () => { await store.deleteEntry(date, e.id); draw(); } } });
  }
  async function tweakAndLog(m) {
    const r = await mealSheet({ meal: m, mode: 'log' });
    if (!r) return;
    const e = normalizeEntry({ ...mealEntry(m, { servings: r.servings, lines: r.lines }), name: r.title, ...(r.lines.length ? {} : r.totals) });
    try { await store.addEntry(date, e); } catch (err) { toast(err.message); return; }
    await store.markMealUsed(m.id);
    draw();
    toast(`Logged ${r.title} (changed this time)`, { timeout: 5000, action: { label: 'Undo', run: async () => { await store.deleteEntry(date, e.id); draw(); } } });
  }
  async function newMeal() {
    const m = await mealSheet({ mode: 'new' });
    if (!m) return;
    try { await store.saveMeal(m); } catch (err) { toast(err.message); return; }
    tab = 'meals';
    draw(`[data-meal="${CSS.escape(m.id)}"] .food-entry-main`);
    toast(`Saved ${m.title}`);
  }
  async function editMeal(m) {
    const next = await mealSheet({ meal: m, mode: 'edit' });
    if (!next) return;
    await store.saveMeal(next);
    draw(`[data-meal="${CSS.escape(m.id)}"] .food-entry-main`);
    toast('Meal saved. Entries you logged before keep their own numbers.');
  }
  async function copyMeal(m) {
    const copy = duplicateMeal(m);
    const next = await mealSheet({ meal: copy, mode: 'new' });
    if (!next) return;
    try { await store.saveMeal(next); } catch (err) { toast(err.message); return; }
    draw();
    toast(`Saved ${next.title}`);
  }
  async function deleteMeal(m) {
    const ok = await confirmDialog({ title: `Delete ${m.title}?`, message: 'Only the saved meal goes. Everything you logged with it stays as it is.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    const gone = await store.deleteMeal(m.id);
    draw();
    if (gone) toast(`Deleted ${m.title}`, { timeout: 6000, action: { label: 'Undo', run: async () => { await store.restoreMeal(gone); draw(); } } });
  }

  function ingRow(i) {
    return h('li', { class: 'food-saved-row', dataset: { ing: i.id } },
      h('button', { class: 'food-entry-main', type: 'button', dataset: { fkey: `i-${i.id}` }, 'aria-label': `Log ${i.name}, 1 ${i.unit || 'serving'}`, onclick: () => logIngredient(i, 1) },
        h('span', { class: 'food-entry-name' }, i.name),
        h('span', { class: 'food-entry-sum num' }, perUnitText(i))),
      h('button', { class: 'icon-btn subtle', type: 'button', 'aria-label': `${i.name} options`, dataset: { fkey: `i-${i.id}:more` }, onclick: () => ingMenu(i) }, icon('more')));
  }
  function ingMenu(i) {
    sheet({
      title: i.name,
      build: (close) => h('div', { class: 'menu' },
        h('button', { class: 'menu-item', type: 'button', id: 'im-amount', onclick: async () => { close(); const n = await amountSheet({ title: `Log ${i.name}`, label: `How many (${i.unit || 'servings'})`, max: 1000 }); if (n) logIngredient(i, n); } }, icon('plus'), h('span', {}, 'Log an amount…')),
        h('button', { class: 'menu-item', type: 'button', id: 'im-edit', onclick: async () => { close(); const x = await ingredientSheet({ ingredient: i }); if (x) { await store.saveIngredient(x); draw(); toast('Ingredient saved. Meals and entries keep their own numbers.'); } } }, icon('note'), h('span', {}, 'Edit')),
        h('button', { class: 'menu-item', type: 'button', id: 'im-dup', onclick: async () => { close(); const x = await ingredientSheet({ ingredient: i, copy: true }); if (x) { await store.saveIngredient(x); draw(); } } }, icon('copy'), h('span', {}, 'Copy and edit')),
        h('button', {
          class: 'menu-item danger', type: 'button', id: 'im-delete',
          onclick: async () => {
            close();
            const gone = await store.deleteIngredient(i.id);
            draw();
            if (gone) toast(`Deleted ${i.name}`, { timeout: 6000, action: { label: 'Undo', run: async () => { await store.restoreIngredient(gone); draw(); } } });
          },
        }, icon('trash'), h('span', {}, 'Delete'))),
    });
  }
  async function logIngredient(i, qty) {
    const line = lineFromIngredient(i, qty);
    const e = normalizeEntry({ id: `e-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), name: i.name, kcal: line.kcal, protein: line.protein, carbs: line.carbs, fat: line.fat, servings: 1, ingredients: [line] });
    try { await store.addEntry(date, e); } catch (err) { toast(err.message); return; }
    draw();
    toast(`Logged ${one.format(qty)} ${i.unit || ''} ${i.name}`.replace(/\s+/g, ' '), { timeout: 5000, action: { label: 'Undo', run: async () => { await store.deleteEntry(date, e.id); draw(); } } });
  }
  async function newIngredient() {
    const x = await ingredientSheet({});
    if (!x) return;
    try { await store.saveIngredient(x); } catch (err) { toast(err.message); return; }
    tab = 'ings';
    draw();
    toast(`Saved ${x.name}`);
  }

  draw();
  return undefined;
}
