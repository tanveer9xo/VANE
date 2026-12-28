// Progress → Food (1.22, redesigned in 1.23): #/progress/~food. A Week / Month toggle (the last 7 or 30 days), the
// averages over logged days, four stacked charts on one date axis (calories with the target and a 7-day average,
// protein with its target range, bodyweight's 7-day average, days logged) with a table twin, and the Cut check.
import { h, icon } from '../ui.js';
import * as store from '../store.js';
import { chartDays, weightAvgSeries, weeklyWeightChange, cutCheck, MIN_WEIGH_INS } from '../food.js';
import { exerciseUsage, exerciseHistory } from '../stats.js';
import { foodCharts } from '../foodchart.js';
import { exName } from '../library.js';
import { fmtW, fmtWU, toShownW, wUnit } from '../units.js';
import { todayISO, addDays } from '../dates.js';
import { int, one, po } from './food.js';

const signed = (n, f) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${f(Math.abs(n))}`;
let range = 'week'; // kept while the app is open

export function renderFoodWeek(view) {
  const today = todayISO();
  if (!store.foodOn()) {
    view.append(h('section', { class: 'card' }, h('p', {}, 'The food log is off.'), h('a', { class: 'btn primary', href: '#/settings/food' }, 'Turn it on in Settings')));
    return undefined;
  }
  const holder = h('div', { class: 'stack food-progress', id: 'food-progress' });
  view.append(holder);

  function draw() {
    const proteinOnly = po();
    const tg = store.foodTargetsNow();
    const days = range === 'week' ? 7 : 30;
    const from = addDays(today, -(days - 1));
    const rows = chartDays(store.state.foodLog, from, today);
    const body = store.bodyEntries().filter((e) => e.weight != null);
    const weights = weightAvgSeries(body, from, today);
    const logged = rows.filter((r) => r.logged);
    const avg = (k) => (logged.length ? logged.reduce((n, r) => n + r[k], 0) / logged.length : null);
    const kAvg = avg('kcal');
    const pAvg = avg('protein');

    const seg = h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': 'Range' },
      [['week', 'Week'], ['month', 'Month']].map(([id, label]) => h('button', {
        type: 'button', class: 'seg-btn', 'aria-pressed': String(range === id), dataset: { range: id },
        onclick: () => { range = id; draw(); holder.querySelector(`[data-range="${id}"]`)?.focus(); },
      }, label)));
    const summary = h('section', { class: 'card food-sum-card', id: 'food-sum', 'aria-labelledby': 'fsum-h' },
      h('h2', { id: 'fsum-h' }, range === 'week' ? 'Last 7 days' : 'Last 30 days'),
      seg,
      logged.length ? h('div', { class: 'food-tiles' },
        proteinOnly ? null : h('div', { class: 'food-tile', id: 'fsum-kcal' }, h('span', { class: 'food-tile-v num' }, int.format(Math.round(kAvg))), h('span', { class: 'food-tile-l' }, `kcal a day${tg.kcal ? `, target ${int.format(tg.kcal)}` : ''}`)),
        h('div', { class: 'food-tile', id: 'fsum-protein' }, h('span', { class: 'food-tile-v num' }, `${one.format(pAvg)} g`), h('span', { class: 'food-tile-l' }, `protein a day${tg.protein ? `, target ${tg.protein.lo}${tg.protein.hi !== tg.protein.lo ? `–${tg.protein.hi}` : ''} g` : ''}`)),
        h('div', { class: 'food-tile', id: 'fsum-logged' }, h('span', { class: 'food-tile-v num' }, `${logged.length} of ${days}`), h('span', { class: 'food-tile-l' }, 'days logged'))) : null,
      logged.length ? h('p', { class: 'fine' }, 'Averages count logged days only.') : null);

    const shownKg = (kg) => `${fmtW(kg, 1)} ${wUnit()}`;
    const change = weeklyWeightChange(body, addDays(today, -6), today);
    const charts = logged.length
      ? h('section', { class: 'card food-charts-card', id: 'food-charts', 'aria-labelledby': 'fch-h' },
        h('h2', { id: 'fch-h' }, 'Day by day'),
        foodCharts(rows.map((r, i) => ({ ...r, weight: weights[i].avg == null ? null : Math.round(toShownW(weights[i].avg) * 10) / 10, weighed: weights[i].weighed })), {
          target: tg.kcal, protein: tg.protein, proteinOnly, label: `Food, ${range === 'week' ? 'last 7 days' : 'last 30 days'}`,
          kcal: (v) => `${int.format(v)} kcal`, g: (v) => `${one.format(v)} g`, w: (v) => `${one.format(v)} ${wUnit()}`,
        }),
        h('p', { class: 'fine', id: 'fwt-change' }, change
          ? `Bodyweight this week: ${signed(change.change, shownKg)} on the 7-day average (${change.weighIns} weigh-ins).`
          : `A weekly bodyweight change shows once there are at least ${MIN_WEIGH_INS} weigh-ins this week and ${MIN_WEIGH_INS} the week before.`))
      : h('section', { class: 'card food-empty', id: 'food-charts-empty' },
        icon('bowl'),
        h('h2', {}, range === 'week' ? 'Nothing logged in the last 7 days' : 'Nothing logged in the last 30 days'),
        h('p', { class: 'muted' }, 'Log what you eat on the Food screen and your calories, protein and bodyweight trend show up here, day by day.'),
        h('a', { class: 'btn primary', href: `#/food/${today}`, id: 'food-charts-go' }, icon('plus'), 'Log today’s food'));

    // ---- cut check ----
    const usage = [...exerciseUsage(store.allSessions(), today).values()]
      .filter((u) => u.lastDate >= addDays(today, -27) && store.mechanicFor(u.name) === 'compound')
      .sort((a, b) => b.count - a.count).slice(0, 3);
    const lifts = usage.map((u) => ({ name: u.name, history: exerciseHistory(store.allSessions(), u.key, { today }) }));
    const cc = cutCheck(body, lifts, today);
    const pct = (p) => `${p > 0 ? '+' : p < 0 ? '−' : '±'}${Math.abs(p)}%`;
    const cut = h('section', { class: 'card food-cut', id: 'food-cut', 'aria-labelledby': 'fcut-h' },
      h('h2', { id: 'fcut-h' }, 'Cut check', h('span', { class: 'tag-guide' }, 'A guide')),
      cc ? [
        h('div', { class: 'food-tiles', id: 'fcut-line' },
          h('div', { class: 'food-tile' }, h('span', { class: 'food-tile-v num' }, signed(cc.weightChange, shownKg)), h('span', { class: 'food-tile-l' }, 'bodyweight, 4 weeks')),
          h('div', { class: 'food-tile' }, h('span', { class: 'food-tile-v num' }, pct(cc.strengthPct)), h('span', { class: 'food-tile-l' }, 'strength (best est. 1RM)'))),
        h('ul', { class: 'rows food-cut-lifts' }, cc.lifts.map((l) => h('li', { class: 'num' }, `${exName(l.name)}: ${fmtWU(l.before)} → ${fmtWU(l.after)} (${pct(l.pct)})`))),
        h('p', { class: 'fine' }, 'The change in your 7-day average bodyweight over 4 weeks, beside your best est. 1RM in the last 2 weeks against the 2 before. Weight and strength both move for many reasons (sleep, water, how a session went): look at the trend over weeks, not one number.'),
      ] : [
        h('p', { class: 'muted', id: 'fcut-wait' }, 'Not enough data yet. This compares your bodyweight with your strength while you eat less, so it needs a few weeks of both:'),
        h('ul', { class: 'food-cut-needs' },
          h('li', {}, `${MIN_WEIGH_INS}+ weigh-ins in the last 7 days, and in the 7 days four weeks ago`),
          h('li', {}, 'A compound lift (squat, bench, row …) logged in both halves of those 4 weeks')),
        h('a', { class: 'btn small soft', href: `#/progress/~body/${today}` }, icon('scale'), 'Log a weigh-in'),
      ]);
    holder.replaceChildren(summary, charts, cut);
  }
  draw();
  return undefined;
}
