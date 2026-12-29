// Food log (1.23): the picker, the one way in for adding food. A full-height sheet with the section (Breakfast …),
// a search box (focused) and three tabs: Recent, Meals, Foods. Every row's + logs one serving at once; tapping the row
// opens its amount. The sheet stays open, with a running total at the bottom ("3 added, 520 kcal, 38 g protein") that
// can undo the last one; with 2 or more added it offers "Save these as a meal". A search that finds nothing offers
// "Create" with calories and protein, saved to Foods for next time.
// 1.24: search also finds the food packs (foodpacks.js), ranked after your own meals and foods and recent entries,
// with the pack's name on each row; the Foods tab browses them. Every row shows kcal, protein, carbs and fat. Lists
// show 50 rows, then "Show more". Logging a pack food copies it into your Foods (store.js), so it is yours from then.
import { h, icon, toast, sheet, confirmDialog, fill } from '../ui.js';
import * as store from '../store.js';
import {
  recentItems, mealTotals, entryTotals, dayTotals, defaultQty, qtyText, perText, lineFromIngredient, readQuickAdd,
  SECTION_LABELS, sectionAt, suggestMealTitle, FOOD_LIMITS, duplicateMeal, normalizeEntry, mealEntry,
} from '../food.js';
import { searchAll, PACKS, PACK_SHORT, PACK_NAME, DISH_PACKS, DISH_NOTE } from '../foodpacks.js';
import { int, one, po, macroText } from './food.js';
import { qtyControl, sectionField, foodSheet, mealSheet } from './foodsheets.js';
import { todayISO } from '../dates.js';

const numsText = (t) => [po() ? null : `${int.format(t.kcal ?? 0)} kcal`, t.protein != null ? `${one.format(t.protein)} g protein` : null].filter(Boolean).join(' · ');

/**
 * Open the picker for a date. → Promise of the entries added (after Done or Close).
 *   section: preselected ('breakfast' …), default from the time of day
 */
export function openPicker({ date, section = sectionAt() }) {
  const added = []; // [{ entry, undo }]
  let savedMeal = null;
  const result = sheet({
    title: 'Add food',
    cls: 'food-picker',
    build: (close) => build(close),
  });
  return result.then(() => {
    if (added.length) toast(`${added.length} added to ${SECTION_LABELS[section]}${savedMeal ? `, saved as ${savedMeal.title}` : ''}`);
    return added.map((a) => a.entry);
  });

  function build(close) {
    const meals = () => store.state.meals;
    const foods = () => store.pickableFoods();
    const visibleMine = () => store.pickableFoods();
    const recent = () => recentItems(store.state.foodLog, todayISO() > date ? todayISO() : date, { meals: store.state.meals });
    let query = '';
    let tab = recent().length ? 'recent' : meals().length ? 'meals' : 'foods';
    let detail = null; // { kind: 'food' | 'meal' | 'recent', item }
    let createOpen = false;
    const PAGE = 50;
    let limit = PAGE; // rows shown before "Show more"
    let packTab = 'all'; // the Foods tab's pack filter
    let cat = store.catalogNow();
    if (!cat) store.loadPacks().then((c) => { cat = c; if (body.isConnected && !detail) drawBody(); }, () => {});

    const sec = sectionField(section, { id: 'pick-sec', label: 'Add to' });
    sec.wrap.classList.add('pick-sec');
    sec.wrap.addEventListener('click', () => { section = sec.value(); paintBar(); paintDetailButton(); });
    const search = h('input', {
      type: 'search', id: 'pick-search', class: 'food-text', placeholder: 'Search foods and meals', 'aria-label': 'Search foods and meals', autocomplete: 'off', enterkeyhint: 'search',
      oninput: () => { query = search.value; detail = null; createOpen = false; limit = PAGE; drawBody(); },
    });
    const tabBtn = (id, label) => h('button', { type: 'button', class: 'seg-btn', dataset: { tab: id }, onclick: () => { tab = id; detail = null; limit = PAGE; drawBody(); paintTabs(); } }, label);
    const tabs = h('div', { class: 'seg seg-wide pick-tabs', role: 'group', 'aria-label': 'Show' }, tabBtn('recent', 'Recent'), tabBtn('meals', 'Meals'), tabBtn('foods', 'Foods'));
    const paintTabs = () => { tabs.hidden = !!query.trim() || !!detail; tabs.querySelectorAll('.seg-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab))); };
    const body = h('div', { class: 'pick-body', id: 'pick-body' });
    const bar = h('div', { class: 'pick-bar', id: 'pick-bar', hidden: true });

    // ---- logging ----
    async function add(fn, keepFocus) {
      let r;
      try { r = await fn(); } catch (err) { toast(err.message); return; }
      added.push(r);
      paintBar();
      keepFocus?.focus({ preventScroll: true });
    }
    const addFood = (f, qty = defaultQty(f), btn) => add(() => store.logFood(date, f, qty, section), btn);
    const addMeal = (m, servings = 1, btn) => add(() => store.logMeal(date, m, servings, section), btn);
    const addRecent = (e, servings = e.servings, btn) => add(() => store.relog(date, e, section, servings), btn);

    // ---- the running bar ----
    function paintBar() {
      bar.hidden = !added.length;
      if (!added.length) { fill(bar); return; }
      const t = dayTotals(added.map((a) => a.entry));
      const nameId = 'pick-meal-name';
      fill(bar, 
        h('div', { class: 'pick-bar-row' },
          h('p', { class: 'pick-sum num', id: 'pick-sum', 'aria-live': 'polite' }, `${added.length} added`, h('small', {}, numsText(t))),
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
    const packLabel = (f) => (f.pack && !store.isMine(f.id) ? h('span', { class: 'pick-pack' }, PACK_SHORT[f.pack]) : null);
    const row = (key, name, sub, onOpen, onAdd, addLabel, extra = null) => h('li', { class: 'pick-row', dataset: { pick: key } },
      h('button', { class: 'pick-main', type: 'button', onclick: onOpen, dataset: { pickOpen: key } },
        h('span', { class: 'pick-name' }, h('span', { class: 'pick-title' }, name), extra), h('small', { class: 'pick-sub num' }, sub)),
      h('button', { class: 'pick-add', type: 'button', 'aria-label': addLabel, dataset: { pickAdd: key }, onclick: (e) => onAdd(e.currentTarget) }, icon('plus')));
    const foodRow = (f) => {
      const q = defaultQty(f);
      return row(`f:${f.id}`, f.name, `${qtyText(q, f.unit)} · ${macroText(lineFromIngredient(f, q))}`, () => openDetail('food', f), (btn) => addFood(f, q, btn), `Add ${f.name}, ${qtyText(q, f.unit)}`, packLabel(f));
    };
    const mealRow = (m) => row(`m:${m.id}`, m.title, `1 serving · ${macroText(mealTotals(m))}`, () => openDetail('meal', m), (btn) => addMeal(m, 1, btn), `Add ${m.title}, 1 serving`);
    const recentRow = ({ key, entry, meal }) => {
      if (meal) return row(`r:${key}`, meal.title, `1 serving · ${macroText(mealTotals(meal))}`, () => openDetail('meal', meal), (btn) => addMeal(meal, 1, btn), `Add ${meal.title}, 1 serving`);
      const line = entry.ingredients?.length === 1 ? entry.ingredients[0] : null;
      const amount = line && entry.foodId ? qtyText(line.qty * entry.servings, line.unit) : `${one.format(entry.servings)} ${entry.servings === 1 ? 'serving' : 'servings'}`;
      return row(`r:${key}`, entry.name, `${amount} · ${macroText(entryTotals(entry))}`, () => openDetail('recent', entry), (btn) => addRecent(entry, entry.servings, btn), `Add ${entry.name} again, ${amount}`);
    };
    const list = (items, id) => h('ul', { class: 'pick-list', id }, items);
    const more = (left, id = 'pick-more') => (left > 0 ? h('button', { class: 'btn block soft', type: 'button', id, onclick: () => { limit += PAGE; drawBody(); } }, icon('chevD'), `Show ${int.format(Math.min(PAGE, left))} more`) : null);
    const loadingNote = () => (cat ? null : h('p', { class: 'fine', id: 'pick-loading' }, 'Loading food packs…'));
    const packsOn = () => PACKS.filter((p) => !store.packsOff().includes(p.id));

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
          tab = 'foods';
          drawBody();
          paintBar();
          search.focus({ preventScroll: true });
        },
      },
      h('h3', {}, `Create “${name}”`),
      h('p', { class: 'fine' }, 'It’s saved to your Foods, so next time it’s two taps.'),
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
      if (q) {
        const found = searchAll(q, { meals: meals(), foods: foods(), recent: recent(), cat, packsOff: store.packsOff(), skip: store.copiedIds() });
        const shown = found.slice(0, limit);
        const group = (g) => shown.filter((x) => x.group === g);
        const rowOf = (x) => (x.kind === 'meal' ? mealRow(x.item) : x.kind === 'recent' ? recentRow(x) : foodRow(x.item));
        const block = (g, title, id) => (group(g).length ? [h('h3', { class: 'food-sub' }, title), list(group(g).map(rowOf), id)] : null);
        const any = found.length > 0;
        fill(body,
          block('mine', 'Yours', 'pick-mine'),
          block('recent', 'Recent', 'pick-recent-found'),
          block('pack', 'Food packs', 'pick-pack'),
          more(found.length - shown.length),
          loadingNote(),
          !any && cat ? h('p', { class: 'muted', id: 'pick-none' }, `Nothing called “${q}” yet.`) : null,
          (!any && cat) || createOpen ? createBlock(q.slice(0, FOOD_LIMITS.name))
            : h('button', { class: 'btn block soft', type: 'button', id: 'pick-create-open', onclick: () => { createOpen = true; drawBody(); body.querySelector('#pick-new-kcal, #pick-new-protein')?.focus(); } }, icon('plus'), `Create “${q}” as a new food`));
        return;
      }
      if (tab === 'recent') {
        const r = recent();
        fill(body, r.length ? list(r.map(recentRow), 'pick-recent') : h('p', { class: 'muted', id: 'pick-recent-empty' }, 'What you log shows up here, ready to add again. Start from Foods: everyday foods are already there.'));
      } else if (tab === 'meals') {
        const m = [...meals()].sort((a, b) => b.uses - a.uses || b.lastUsed - a.lastUsed || a.title.localeCompare(b.title));
        fill(body, 
          m.length ? list(m.map(mealRow), 'pick-meals') : h('p', { class: 'muted', id: 'pick-meals-empty' }, 'No saved meals yet. Add 2 or more foods, then “Save these as a meal”, or build one here.'),
          h('button', { class: 'btn block', type: 'button', id: 'pick-new-meal', onclick: newMeal }, icon('plus'), 'New meal'));
      } else {
        const mine = [...visibleMine()].sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name));
        const on = packsOn();
        if (packTab !== 'all' && !on.some((p) => p.id === packTab)) packTab = 'all';
        const all = cat || on.length ? store.pickablePackFoods(packTab === 'all' ? {} : { pack: packTab }) : [];
        const packBtn = (id, label) => h('button', { type: 'button', class: 'seg-btn', dataset: { pack: id }, 'aria-pressed': String(packTab === id), onclick: () => { packTab = id; limit = PAGE; drawBody(); } }, label);
        fill(body,
          mine.length ? [h('h3', { class: 'food-sub' }, 'Your foods'), list(mine.slice(0, limit).map(foodRow), 'pick-mine')] : null,
          more(mine.length - limit, 'pick-more-mine'),
          h('h3', { class: 'food-sub' }, 'Food packs'),
          on.length ? [
            on.length > 1 ? h('div', { class: 'seg seg-wide pick-packs', id: 'pick-packs', role: 'group', 'aria-label': 'Pack' }, packBtn('all', 'All'), on.map((p) => packBtn(p.id, p.short))) : null,
            list(all.slice(0, limit).map(foodRow), 'pick-foods'),
            more(all.length - limit),
            loadingNote(),
            h('p', { class: 'fine' }, 'Dishes and starter foods are approximate, edit to match yours. Basic ingredients are per 100 g, from USDA FoodData Central. A food is copied into your foods when you first log it.'),
          ] : h('p', { class: 'muted', id: 'pick-packs-off' }, 'Every food pack is off. Turn them on in Settings → Food log.'),
          h('button', { class: 'btn block', type: 'button', id: 'pick-new-food', onclick: newFood }, icon('plus'), 'New food'));
      }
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
      if (kind === 'food') {
        headName = item.name;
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
            ? h('button', { class: 'btn small soft', type: 'button', id: 'pick-hide-food', onclick: async () => { await store.hideFood(item.id); detail = null; drawBody(); toast(`${item.name} hidden. Bring it back in Settings → Food log.`); } }, icon('x'), 'Hide')
            : h('button', {
              class: 'btn small danger-ghost', type: 'button', id: 'pick-delete-food',
              onclick: async () => {
                if (!(await confirmDialog({ title: `Delete ${item.name}?`, message: 'Only the saved food goes. Everything you logged with it stays.', confirmLabel: 'Delete', danger: true }))) return;
                await store.deleteIngredient(item.id); detail = null; drawBody();
              },
            }, icon('trash'), 'Delete'),
        ];
      } else if (kind === 'meal') {
        headName = item.title;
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
            class: 'btn small danger-ghost', type: 'button', id: 'pick-delete-meal',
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
        h('button', { class: 'btn small subtle pick-back', type: 'button', id: 'pick-back', onclick: () => { detail = null; drawBody(); } }, icon('chevL'), 'Back'),
        h('h3', { class: 'pick-detail-name' }, headName, kind === 'food' && item.pack && !store.isMine(item.id) ? h('span', { class: 'pick-pack' }, PACK_NAME[item.pack]) : null),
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
      tab = 'foods'; detail = { kind: 'food', item: store.findFood(f.id) }; drawBody();
    }

    drawBody();
    paintBar();
    requestAnimationFrame(() => search.focus());
    return h('div', { class: 'pick' }, sec.wrap, search, tabs, body, bar);
  }
}
