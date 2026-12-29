// Food log: the add sheet, the one way in for adding food (1.23; laid out again in 1.24.1). A bottom sheet with a drag
// handle (swipe down, Escape or Close to close) and the meal it adds to beside its title ("Add food to Lunch ▾").
// Top to bottom: a search box with an icon (focused), filter chips (All, My foods, Meals, Recent), "Quick add calories"
// (kcal, protein, carbs, fat in a 2 × 2 grid, name optional), a scrolling row of up to 8 Frequent chips, then the rows.
// Every row has its category tile, name, "1 serving, 250 kcal", macro chips, a small tag ("Mine" or the pack's name)
// and a + that logs it at once; tapping the row opens its amount (a stepper and presets). The sheet stays open, with a
// sticky footer ("3 added, 520 kcal", Undo, Done) that offers "Save these as a meal" with 2 or more added.
// 1.24: search also finds the food packs (foodpacks.js), after your own meals and foods and recent entries; All browses
// them. Lists show 50 rows, then "Show more". Logging a pack food copies it into your Foods (store.js).
import { h, icon, toast, sheet, confirmDialog, fill } from '../ui.js';
import * as store from '../store.js';
import {
  recentItems, mealTotals, entryTotals, dayTotals, defaultQty, qtyText, perText, lineFromIngredient, readQuickAdd,
  SECTIONS, SECTION_LABELS, sectionAt, suggestMealTitle, FOOD_LIMITS, duplicateMeal, normalizeEntry, mealEntry, frequentItems,
} from '../food.js';
import { searchAll, parseQuery, matchRank, PACKS, PACK_SHORT, PACK_NAME, DISH_PACKS, DISH_NOTE } from '../foodpacks.js';
import { int, one, po, macroText, foodTile, macroChips } from './food.js';
import { qtyControl, foodSheet, mealSheet } from './foodsheets.js';
import { foodChip } from './foodcard.js';
import { todayISO } from '../dates.js';

/** "3 added, 520 kcal" (protein only: "3 added, 27 g protein"). */
const addedText = (n, t) => `${n} added, ${po() ? `${one.format(t.protein ?? 0)} g protein` : `${int.format(t.kcal ?? 0)} kcal`}`;
/** "150 g, 195 kcal" / "1 serving, 520 kcal" (protein only: "…, 25 g protein"). */
const subText = (amount, t) => `${amount}, ${po() ? `${one.format(t.protein ?? 0)} g protein` : `${int.format(Math.round(t.kcal ?? 0))} kcal`}`;
const FILTERS = [['all', 'All'], ['mine', 'My foods'], ['meals', 'Meals'], ['recent', 'Recent']];

/**
 * Open the add sheet for a date. → Promise of the entries added (after Done or Close).
 *   section: preselected ('breakfast' …), default from the time of day
 */
export function openPicker({ date, section = sectionAt() }) {
  const added = []; // [{ entry, undo }]
  let savedMeal = null;
  const secSelect = h('select', { id: 'pick-sec', class: 'pick-sec', 'aria-label': 'Add to' },
    SECTIONS.map((x) => h('option', { value: x, selected: x === section }, SECTION_LABELS[x])));
  secSelect.value = section;
  const head = h('span', { class: 'pick-to' }, h('span', { 'aria-hidden': 'true' }, 'to'), secSelect);
  const result = sheet({
    title: 'Add food',
    cls: 'food-picker',
    handle: true,
    head,
    build: (close) => build(close),
  });
  return result.then(() => {
    if (added.length) toast(`${added.length} added to ${SECTION_LABELS[section]}${savedMeal ? `, saved as ${savedMeal.title}` : ''}`);
    return added.map((a) => a.entry);
  });

  function build(close) {
    const meals = () => store.state.meals;
    const foods = () => store.pickableFoods();
    const recent = () => recentItems(store.state.foodLog, todayISO() > date ? todayISO() : date, { meals: store.state.meals });
    let query = '';
    let tab = 'all';
    let detail = null; // { kind: 'food' | 'meal' | 'recent', item }
    let createOpen = false;
    let quickOpen = false;
    let quickEl = null;
    const PAGE = 50;
    let limit = PAGE; // rows shown before "Show more"
    let packTab = 'all'; // the food packs' filter, under All
    let cat = store.catalogNow();
    if (!cat) store.loadPacks().then((c) => { cat = c; if (body.isConnected && !detail) drawBody(); }, () => {});

    secSelect.addEventListener('change', () => { section = secSelect.value; paintBar(); paintDetailButton(); });
    const search = h('input', {
      type: 'search', id: 'pick-search', class: 'food-text pick-search', placeholder: 'Search foods and meals', 'aria-label': 'Search foods and meals', autocomplete: 'off', enterkeyhint: 'search',
      oninput: () => { query = search.value; detail = null; createOpen = false; limit = PAGE; drawBody(); },
    });
    const searchBox = h('div', { class: 'pick-search-box' }, icon('search', 'pick-search-ic'), search);
    const tabs = h('div', { class: 'pick-tabs', role: 'group', 'aria-label': 'Show' }, FILTERS.map(([id, label]) => h('button', {
      type: 'button', class: 'pick-filter', dataset: { tab: id }, onclick: () => { tab = id; detail = null; limit = PAGE; drawBody(); },
    }, label)));
    const paintTabs = () => { tabs.hidden = !!detail; tabs.querySelectorAll('.pick-filter').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab))); };
    const body = h('div', { class: 'pick-body', id: 'pick-body' });
    const bar = h('div', { class: 'pick-bar', id: 'pick-bar', hidden: true });

    // ---- logging ----
    async function add(fn, keepFocus) {
      let r;
      try { r = await fn(); } catch (err) { toast(err.message); return null; }
      added.push(r);
      paintBar();
      keepFocus?.focus({ preventScroll: true });
      return r;
    }
    const addFood = (f, qty = defaultQty(f), btn) => add(() => store.logFood(date, f, qty, section), btn);
    const addMeal = (m, servings = 1, btn) => add(() => store.logMeal(date, m, servings, section), btn);
    const addRecent = (e, servings = e.servings, btn) => add(() => store.relog(date, e, section, servings), btn);

    // ---- the sticky footer ----
    function paintBar() {
      bar.hidden = !added.length;
      if (!added.length) { fill(bar); return; }
      const t = dayTotals(added.map((a) => a.entry));
      const nameId = 'pick-meal-name';
      fill(bar,
        h('div', { class: 'pick-bar-row' },
          h('p', { class: 'pick-sum num', id: 'pick-sum', 'aria-live': 'polite' }, addedText(added.length, t)),
          h('button', {
            class: 'btn small soft', type: 'button', id: 'pick-undo', 'aria-label': `Undo ${added.at(-1).entry.name || 'the last one'}`,
            onclick: async () => { const last = added.pop(); await last.undo(); paintBar(); search.focus({ preventScroll: true }); },
          }, icon('undo'), 'Undo'),
          h('button', { class: 'btn small primary', type: 'button', id: 'pick-done', onclick: () => close(true) }, 'Done')),
        added.length >= 2 && !savedMeal ? h('details', { class: 'pick-save', id: 'pick-save' },
          h('summary', {}, icon('star'), `Save these ${added.length} as a meal`),
          h('form', {
            class: 'pick-save-form', novalidate: true,
            onsubmit: async (e) => {
              e.preventDefault();
              const title = e.target.querySelector('input').value.replace(/\s+/g, ' ').trim();
              if (!title) { e.target.querySelector('input').focus(); return; }
              try { savedMeal = await store.saveAddedAsMeal(added.map((a) => a.entry), title); } catch (err) { toast(err.message); return; }
              paintBar();
            },
          },
          h('label', { for: nameId, class: 'sr-only' }, 'Meal name'),
          h('input', { id: nameId, class: 'food-text', type: 'text', maxlength: String(FOOD_LIMITS.name), autocomplete: 'off', value: suggestMealTitle(section, meals()) }),
          h('button', { class: 'btn small primary', type: 'submit', id: 'pick-save-meal' }, 'Save meal'))) : null,
        savedMeal ? h('p', { class: 'fine pick-saved', id: 'pick-saved' }, icon('check'), ` Saved as “${savedMeal.title}” in your meals: one tap next time.`) : null);
    }

    // ---- rows ----
    /** The small source tag: "Mine" (your own, or already copied into your foods) or the pack's name. */
    const tagOf = (f) => (f?.pack && !store.isMine(f.id)
      ? h('span', { class: 'pick-tag pick-pack' }, PACK_SHORT[f.pack])
      : h('span', { class: 'pick-tag mine' }, 'Mine'));
    const row = ({ key, item, name, amount, totals, onOpen, onAdd, addLabel, tag }) => h('li', { class: 'pick-row', dataset: { pick: key } },
      h('button', { class: 'pick-main', type: 'button', onclick: onOpen, dataset: { pickOpen: key } },
        foodTile(item),
        h('span', { class: 'pick-text' },
          h('span', { class: 'pick-name' }, h('span', { class: 'pick-title' }, name), tag),
          h('small', { class: 'pick-sub num' }, subText(amount, totals)),
          macroChips(totals))),
      h('button', { class: 'pick-add', type: 'button', 'aria-label': addLabel, dataset: { pickAdd: key }, onclick: (e) => onAdd(e.currentTarget) }, icon('plus')));
    const foodRow = (f) => {
      const q = defaultQty(f);
      const amount = qtyText(q, f.unit);
      return row({ key: `f:${f.id}`, item: f, name: f.name, amount, totals: lineFromIngredient(f, q), onOpen: () => openDetail('food', f), onAdd: (btn) => addFood(f, q, btn), addLabel: `Add ${f.name}, ${amount}`, tag: tagOf(f) });
    };
    const mealRow = (m, key = `m:${m.id}`) => row({ key, item: m, name: m.title, amount: '1 serving', totals: mealTotals(m), onOpen: () => openDetail('meal', m), onAdd: (btn) => addMeal(m, 1, btn), addLabel: `Add ${m.title}, 1 serving`, tag: tagOf(null) });
    const recentRow = ({ key, entry, meal }) => {
      if (meal) return mealRow(meal, `r:${key}`);
      const line = entry.ingredients?.length === 1 ? entry.ingredients[0] : null;
      const amount = line && entry.foodId ? qtyText(line.qty * entry.servings, line.unit) : `${one.format(entry.servings)} ${entry.servings === 1 ? 'serving' : 'servings'}`;
      const linked = entry.foodId ? store.findFood(entry.foodId) : null;
      return row({ key: `r:${key}`, item: entry, name: entry.name, amount, totals: entryTotals(entry), onOpen: () => openDetail('recent', entry), onAdd: (btn) => addRecent(entry, entry.servings, btn), addLabel: `Add ${entry.name} again, ${amount}`, tag: tagOf(linked) });
    };
    const list = (items, id) => h('ul', { class: 'pick-list', id }, items);
    const sub = (title, id = null) => h('h3', { class: 'food-sub', id }, title);
    const more = (left, id = 'pick-more') => (left > 0 ? h('button', { class: 'btn block soft', type: 'button', id, onclick: () => { limit += PAGE; drawBody(); } }, icon('chevD'), `Show ${int.format(Math.min(PAGE, left))} more`) : null);
    const loadingNote = () => (cat ? null : h('p', { class: 'fine', id: 'pick-loading' }, 'Loading food packs…'));
    const packsOn = () => PACKS.filter((p) => !store.packsOff().includes(p.id));

    // ---- quick add calories: the fast path, first in every list ----
    function quickBlock() {
      const proteinOnly = po();
      const num = (id, label, unit) => {
        const input = h('input', { id, class: 'food-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', placeholder: unit });
        return { input, wrap: h('div', { class: 'food-field' }, h('label', { for: id }, label, h('span', { class: 'muted' }, ` ${unit}`)), input) };
      };
      const f = { kcal: num('fq-kcal', 'Calories', 'kcal'), protein: num('fq-protein', 'Protein', 'g'), carbs: num('fq-carbs', 'Carbs', 'g'), fat: num('fq-fat', 'Fat', 'g') };
      const name = h('input', { id: 'fq-name', class: 'food-text', type: 'text', maxlength: String(FOOD_LIMITS.name), autocomplete: 'off', enterkeyhint: 'done', placeholder: 'e.g. Office lunch' });
      const err = h('p', { class: 'food-err', id: 'fq-err', role: 'alert', hidden: true });
      const det = h('details', {
        class: 'pick-quick', id: 'pick-quick', open: quickOpen || null,
        ontoggle: () => { quickOpen = det.open; if (det.open) (proteinOnly ? f.protein : f.kcal).input.focus({ preventScroll: true }); },
      },
      h('summary', { id: 'pick-quick-open' }, h('span', { class: 'food-tile-ic', 'aria-hidden': 'true' }, icon('flame')), h('span', {}, proteinOnly ? 'Quick add protein' : 'Quick add calories'), icon('chevD', 'pick-quick-chev')),
      h('form', {
        class: 'pick-quick-form', id: 'food-quick', novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          const r = readQuickAdd({ name: name.value, kcal: proteinOnly ? '' : f.kcal.input.value, protein: f.protein.input.value, carbs: proteinOnly ? '' : f.carbs.input.value, fat: proteinOnly ? '' : f.fat.input.value }, { proteinOnly });
          Object.values(f).forEach((x) => x.input.setAttribute('aria-invalid', 'false'));
          if (r.error) {
            err.hidden = false; err.textContent = r.error;
            const bad = f[r.field];
            if (bad) { bad.input.setAttribute('aria-invalid', 'true'); bad.input.focus(); }
            return;
          }
          err.hidden = true;
          const res = await add(() => store.quickLog(date, r.values, section));
          if (!res) return;
          Object.values(f).forEach((x) => { x.input.value = ''; });
          name.value = '';
          (proteinOnly ? f.protein : f.kcal).input.focus({ preventScroll: true }); // the keyboard stays up for the next one
        },
      },
      h('div', { class: 'food-grid' }, proteinOnly ? f.protein.wrap : [f.kcal.wrap, f.protein.wrap, f.carbs.wrap, f.fat.wrap]),
      h('div', { class: 'food-field wide' }, h('label', { for: 'fq-name' }, 'Name', h('span', { class: 'muted' }, ' (optional, saved to your foods)')), name),
      err,
      h('button', { class: 'btn primary block', type: 'submit', id: 'fq-add' }, icon('plus'), 'Add')));
      return det;
    }

    // ---- Frequent: up to 8 equal chips in one scrolling row ----
    function frequentRow() {
      const items = frequentItems(meals(), store.foods(), 8);
      if (!items.length) return null;
      const onLog = (x, mult) => add(() => (x.kind === 'meal'
        ? store.logMeal(date, x.item, mult, section)
        : store.logFood(date, x.item, Math.round(defaultQty(x.item) * mult * 100) / 100, section)));
      return [sub('Frequent', 'pick-freq-h'),
        h('ul', { class: 'food-chips pick-chips', id: 'pick-chips', 'aria-labelledby': 'pick-freq-h' }, items.map((x) => foodChip(x, { date, onLog, compact: true })))];
    }

    function createBlock(name) {
      const proteinOnly = po();
      const kcalIn = h('input', { id: 'pick-new-kcal', class: 'food-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'next', placeholder: 'kcal' });
      const proteinIn = h('input', { id: 'pick-new-protein', class: 'food-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', placeholder: 'g' });
      const err = h('p', { class: 'food-err', id: 'pick-new-err', role: 'alert', hidden: true });
      return h('form', {
        class: 'pick-create', id: 'pick-create', novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          const r = readQuickAdd({ name, kcal: proteinOnly ? '' : kcalIn.value, protein: proteinIn.value }, { proteinOnly });
          if (r.error) { err.hidden = false; err.textContent = r.error; (r.field === 'protein' ? proteinIn : kcalIn).focus(); return; }
          let res;
          try { res = await store.quickLog(date, r.values, section); } catch (x) { err.hidden = false; err.textContent = x.message; return; }
          added.push(res);
          query = ''; search.value = ''; createOpen = false;
          tab = 'mine';
          drawBody();
          paintBar();
          search.focus({ preventScroll: true });
        },
      },
      h('h3', {}, `Create “${name}”`),
      h('p', { class: 'fine' }, 'It’s saved to your foods, so next time it’s two taps.'),
      h('div', { class: 'food-grid' },
        proteinOnly ? null : h('div', { class: 'food-field' }, h('label', { for: 'pick-new-kcal' }, 'Calories', h('span', { class: 'muted' }, ' kcal')), kcalIn),
        h('div', { class: 'food-field' }, h('label', { for: 'pick-new-protein' }, 'Protein', h('span', { class: 'muted' }, ' g')), proteinIn)),
      err,
      h('button', { class: 'btn primary block', type: 'submit', id: 'pick-new-add' }, icon('plus'), 'Save and add'));
    }

    // ---- the list (or a search, or one item's detail) ----
    function drawBody() {
      paintTabs();
      if (detail) { fill(body, detailView()); return; }
      const q = query.trim();
      if (q) { fill(body, searchResults(q)); return; }
      // Built once and moved back in on every redraw, so what's typed in it survives (the packs loading, Undo …).
      quickEl ??= quickBlock();
      const quick = quickEl;
      if (tab === 'recent') {
        const r = recent();
        fill(body, quick, r.length ? list(r.map(recentRow), 'pick-recent') : h('p', { class: 'muted', id: 'pick-recent-empty' }, 'What you log shows up here, ready to add again.'));
      } else if (tab === 'meals') {
        const m = [...meals()].sort((a, b) => b.uses - a.uses || b.lastUsed - a.lastUsed || a.title.localeCompare(b.title));
        fill(body, quick,
          m.length ? list(m.map((x) => mealRow(x)), 'pick-meals') : h('p', { class: 'muted', id: 'pick-meals-empty' }, 'No saved meals yet. Add 2 or more foods, then “Save these as a meal”, or build one here.'),
          h('button', { class: 'btn block soft', type: 'button', id: 'pick-new-meal', onclick: newMeal }, icon('plus'), 'New meal'));
      } else if (tab === 'mine') {
        const mine = [...foods()].sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name));
        fill(body, quick,
          mine.length ? list(mine.slice(0, limit).map(foodRow), 'pick-mine') : h('p', { class: 'muted', id: 'pick-mine-empty' }, 'Foods you log, edit or add from a food pack are kept here. Everyday foods are under All.'),
          more(mine.length - limit, 'pick-more-mine'),
          h('button', { class: 'btn block soft', type: 'button', id: 'pick-new-food', onclick: newFood }, icon('plus'), 'New food'));
      } else {
        // All: quick add, Frequent, the last few you logged, then the food packs to browse.
        const r = recent().slice(0, 5);
        const on = packsOn();
        if (packTab !== 'all' && !on.some((p) => p.id === packTab)) packTab = 'all';
        const all = cat || on.length ? store.pickablePackFoods(packTab === 'all' ? {} : { pack: packTab }) : [];
        const packBtn = (id, label) => h('button', { type: 'button', class: 'seg-btn', dataset: { pack: id }, 'aria-pressed': String(packTab === id), onclick: () => { packTab = id; limit = PAGE; drawBody(); } }, label);
        fill(body, quick, frequentRow(),
          r.length ? [sub('Recent'), list(r.map(recentRow), 'pick-recent')] : null,
          sub('Food packs'),
          on.length ? [
            on.length > 1 ? h('div', { class: 'seg seg-wide pick-packs', id: 'pick-packs', role: 'group', 'aria-label': 'Pack' }, packBtn('all', 'All'), on.map((p) => packBtn(p.id, p.short))) : null,
            list(all.slice(0, limit).map(foodRow), 'pick-foods'),
            more(all.length - limit),
            loadingNote(),
            h('p', { class: 'fine' }, 'Dishes and starter foods are approximate, edit to match yours. Basic ingredients are per 100 g, from USDA FoodData Central. A food is copied into your foods when you first log it.'),
          ] : h('p', { class: 'muted', id: 'pick-packs-off' }, 'Every food pack is off. Turn them on in Settings → Food log.'),
          h('button', { class: 'btn block soft', type: 'button', id: 'pick-new-food', onclick: newFood }, icon('plus'), 'New food'));
      }
    }

    /** A search, narrowed by the filter chip: All (yours, recent, packs), My foods, Meals or Recent. */
    function searchResults(q) {
      let rows;
      if (tab === 'recent') {
        const pq = parseQuery(q);
        rows = recent().filter((r) => matchRank(r.meal ?? r.entry, pq) >= 0).map((r) => ({ ...r, kind: 'recent', group: 'recent' }));
      } else {
        const found = searchAll(q, { meals: meals(), foods: foods(), recent: recent(), cat, packsOff: store.packsOff(), skip: store.copiedIds() });
        rows = tab === 'mine' ? found.filter((x) => x.group === 'mine' && x.kind === 'food') : tab === 'meals' ? found.filter((x) => x.kind === 'meal') : found;
      }
      const shown = rows.slice(0, limit);
      const group = (g) => shown.filter((x) => x.group === g);
      const rowOf = (x) => (x.kind === 'meal' ? mealRow(x.item) : x.kind === 'recent' ? recentRow(x) : foodRow(x.item));
      const block = (g, title, id) => (group(g).length ? [sub(title), list(group(g).map(rowOf), id)] : null);
      const any = rows.length > 0;
      const filterName = FILTERS.find(([id]) => id === tab)[1];
      return [
        block('mine', 'Yours', 'pick-mine'),
        block('recent', 'Recent', 'pick-recent-found'),
        block('pack', 'Food packs', 'pick-pack'),
        more(rows.length - shown.length),
        loadingNote(),
        !any && (cat || tab !== 'all') ? h('p', { class: 'muted', id: 'pick-none' }, tab === 'all' ? `Nothing called “${q}” yet.` : `Nothing called “${q}” in ${filterName}. Try All.`) : null,
        (!any && cat && tab === 'all') || createOpen ? createBlock(q.slice(0, FOOD_LIMITS.name))
          : h('button', { class: 'btn block soft', type: 'button', id: 'pick-create-open', onclick: () => { createOpen = true; drawBody(); body.querySelector('#pick-new-kcal, #pick-new-protein')?.focus(); } }, icon('plus'), `Create “${q}” as a new food`),
      ];
    }

    function openDetail(kind, item) { detail = { kind, item }; drawBody(); body.querySelector('.food-qty-num')?.focus({ preventScroll: true }); body.scrollIntoView?.({ block: 'start' }); }
    let detailAdd = null;
    const paintDetailButton = () => { if (detailAdd) detailAdd.lastChild.textContent = `Add to ${SECTION_LABELS[section]}`; };

    function detailView() {
      const { kind, item } = detail;
      const total = h('p', { class: 'food-meal-total num', id: 'pick-total', 'aria-live': 'polite' });
      let ctl;
      let manage = [];
      let headName;
      let info;
      let tag = null;
      if (kind === 'food') {
        headName = item.name;
        tag = item.pack && !store.isMine(item.id) ? h('span', { class: 'pick-tag pick-pack' }, PACK_NAME[item.pack]) : h('span', { class: 'pick-tag mine' }, 'Mine');
        const approx = item.starter || DISH_PACKS.has(item.pack);
        info = [perText(item, { proteinOnly: po(), macros: true }), approx ? ` · ${DISH_NOTE}` : '', item.pack === 'basic' && !item.starter ? ' · USDA FoodData Central' : ''].join('');
        const paint = (n) => { total.textContent = macroText(lineFromIngredient(item, n)); };
        ctl = qtyControl(item, defaultQty(item), paint);
        paint(defaultQty(item));
        const mine = store.isMine(item.id);
        const refresh = (id) => { detail = { kind, item: store.findFood(id) }; drawBody(); };
        manage = [
          h('button', { class: 'btn small soft', type: 'button', id: 'pick-edit-food', onclick: async () => { const x = await foodSheet({ food: item }); if (!x) return; await store.saveIngredient(x); refresh(x.id); } }, icon('note'), 'Edit food'),
          item.pack && !mine ? h('button', {
            class: 'btn small soft', type: 'button', id: 'pick-star-food',
            onclick: async () => { const u = await store.addToMyFoods(item); refresh(item.id); toast(`${item.name} added to your foods`, { action: { label: 'Undo', run: async () => { await u(); drawBody(); } } }); },
          }, icon('star'), 'Add to my foods') : null,
          item.pack && mine ? h('button', {
            class: 'btn small soft', type: 'button', id: 'pick-unstar-food',
            onclick: async () => { await store.removeFromMyFoods(item.id); refresh(item.id); toast(`${item.name} removed from your foods. It stays in the ${PACK_NAME[item.pack]} pack.`); },
          }, icon('minus'), 'Remove from my foods') : null,
          item.pack
            ? h('button', { class: 'btn small ghost', type: 'button', id: 'pick-hide-food', onclick: async () => { await store.hideFood(item.id); detail = null; drawBody(); toast(`${item.name} hidden. Bring it back in Settings → Food log.`); } }, icon('x'), 'Hide')
            : h('button', {
              class: 'btn small ghost danger-text', type: 'button', id: 'pick-delete-food',
              onclick: async () => {
                if (!(await confirmDialog({ title: `Delete ${item.name}?`, message: 'Only the saved food goes. Everything you logged with it stays.', confirmLabel: 'Delete', danger: true }))) return;
                await store.deleteIngredient(item.id); detail = null; drawBody();
              },
            }, icon('trash'), 'Delete'),
        ];
      } else if (kind === 'meal') {
        headName = item.title;
        tag = h('span', { class: 'pick-tag mine' }, 'Mine');
        info = `${macroText(mealTotals(item))} a serving${item.ingredients.length ? ` · ${item.ingredients.map((l) => l.name).join(', ')}` : ''}`;
        const paint = (n) => { const t = mealTotals(item); const x = (v) => (v == null ? null : v * n); total.textContent = macroText({ kcal: (t.kcal ?? 0) * n, protein: x(t.protein), carbs: x(t.carbs), fat: x(t.fat) }); };
        ctl = qtyControl({ unit: 'serving' }, 1, paint);
        paint(1);
        manage = [
          h('button', {
            class: 'btn small soft', type: 'button', id: 'pick-tweak',
            onclick: async () => {
              const r = await mealSheet({ meal: item, mode: 'log' });
              if (!r) return;
              const e = normalizeEntry({ ...mealEntry(item, { servings: r.servings, lines: r.lines }), name: r.title, ...(r.lines.length ? {} : r.totals), section });
              await add(async () => { await store.addEntry(date, e); await store.markMealUsed(item.id); return { entry: e, undo: () => store.deleteEntry(date, e.id) }; });
              detail = null; drawBody();
            },
          }, icon('list-details'), 'Change for this time'),
          h('button', { class: 'btn small soft', type: 'button', id: 'pick-edit-meal', onclick: async () => { const x = await mealSheet({ meal: item, mode: 'edit' }); if (!x) return; await store.saveMeal(x); detail = { kind, item: x }; drawBody(); } }, icon('note'), 'Edit meal'),
          h('button', { class: 'btn small soft', type: 'button', id: 'pick-copy-meal', onclick: async () => { const x = await mealSheet({ meal: duplicateMeal(item), mode: 'new' }); if (!x) return; await store.saveMeal(x); detail = { kind, item: x }; drawBody(); } }, icon('copy'), 'Copy and edit'),
          h('button', {
            class: 'btn small ghost danger-text', type: 'button', id: 'pick-delete-meal',
            onclick: async () => {
              if (!(await confirmDialog({ title: `Delete ${item.title}?`, message: 'Only the saved meal goes. Everything you logged with it stays as it is.', confirmLabel: 'Delete', danger: true }))) return;
              await store.deleteMeal(item.id); detail = null; tab = 'meals'; drawBody();
            },
          }, icon('trash'), 'Delete'),
        ];
      } else {
        headName = item.name;
        info = `Last time: ${macroText(entryTotals(item))}`;
        const paint = (n) => { total.textContent = macroText(entryTotals({ ...item, servings: n })); };
        ctl = qtyControl({ unit: 'serving' }, item.servings, paint);
        paint(item.servings);
      }
      detailAdd = h('button', {
        class: 'btn primary block', type: 'button', id: 'pick-detail-add',
        onclick: async () => {
          const n = ctl.value();
          if (!n) { ctl.input.focus(); return; }
          if (kind === 'food') await addFood(item, n);
          else if (kind === 'meal') await addMeal(item, n);
          else await addRecent(item, n);
          detail = null;
          drawBody();
          search.focus({ preventScroll: true });
        },
      }, icon('plus'), h('span', {}, `Add to ${SECTION_LABELS[section]}`));
      return h('div', { class: 'pick-detail', id: 'pick-detail' },
        h('button', { class: 'btn small ghost pick-back', type: 'button', id: 'pick-back', onclick: () => { detail = null; drawBody(); } }, icon('chevL'), 'Back'),
        h('div', { class: 'pick-detail-head' }, foodTile(item), h('h3', { class: 'pick-detail-name' }, headName, tag)),
        h('p', { class: 'fine num' }, info),
        ctl.wrap, total, detailAdd,
        manage.length ? h('div', { class: 'pick-manage' }, manage) : null);
    }

    async function newMeal() {
      const m = await mealSheet({ mode: 'new' });
      if (!m) return;
      try { await store.saveMeal(m); } catch (err) { toast(err.message); return; }
      tab = 'meals'; drawBody();
    }
    async function newFood() {
      const f = await foodSheet({});
      if (!f) return;
      try { await store.saveIngredient(f); } catch (err) { toast(err.message); return; }
      tab = 'mine'; detail = { kind: 'food', item: store.findFood(f.id) }; drawBody();
    }

    drawBody();
    paintBar();
    requestAnimationFrame(() => search.focus());
    return h('div', { class: 'pick' }, searchBox, tabs, body, bar);
  }
}
