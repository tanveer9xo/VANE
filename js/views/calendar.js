import { h, icon, plate, countUp } from '../ui.js';
import { APP_NAME } from '../brand.js';
import * as store from '../store.js';
import { BREAK } from '../model.js';
import { typeName, typeShort, typeColor } from '../types.js';
import { dayStatus, weekProgress, progressState, currentStreak } from '../plan.js';
import { monthStats } from '../consistency.js';
import { weeklyReview } from '../review.js';
import { fmtInt, fmtNum } from '../stats.js';
import {
  todayISO, monthOf, monthKey, parseMonthKey, addMonths, monthGrid, formatMonthTitle, weekdayLabels, formatLong,
  startOfWeek, addDays, formatShort,
} from '../dates.js';
import { installState, installButton } from '../pwa.js';
import { openMusclePrompt } from './bodymap.js';
import { fmtWU, fmtLU, shownVolume, wUnit, toShownW as toShown } from '../units.js';
import { reviewFocus } from '../profile.js';
import { cardioTotals } from '../cardio.js';
import { movingAverage } from '../body.js';
import { ring } from './food.js';

// 1.25.0: a trend delta in words and an arrow ("↑ 20%"), never colour alone. dir: 1 up, -1 down, 0 level.
export function deltaChip(text, dir, { cls = '', label = null } = {}) {
  return h('span', { class: `delta-chip ${dir > 0 ? 'up' : dir < 0 ? 'down' : 'level'} ${cls}`.trim(), 'aria-label': label },
    icon(dir > 0 ? 'up' : dir < 0 ? 'down' : 'same'), h('span', {}, text));
}
/** 1.25.0: a small round icon chip for a stat tile. */
const chip = (name, cls = '') => h('span', { class: `tile-chip ${cls}`.trim(), 'aria-hidden': 'true' }, icon(name));

const STATE_WORDS = {
  done: 'completed', rest: 'rest day logged', break: 'break day', planned: 'planned', missed: 'missed', none: '',
};
const WEEK_MS = 7 * 24 * 3600 * 1000;
const parseISOMonthName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short' });

/** A real session (ignores days that were opened but left untouched). */
const sessionOn = (iso) => {
  const s = store.getSession(iso);
  return s && !store.isEmpty(s) ? s : null;
};

function describe(st) {
  if (st.state === 'none') return '';
  if (st.state === 'done') return `, completed${st.type ? `: ${typeName(st.type)}` : ''}`;
  if (st.state === 'rest' || st.state === 'break') return `, ${STATE_WORDS[st.state]}`;
  return `, ${STATE_WORDS[st.state]}: ${typeName(st.type)}${st.fromSession && st.sched && st.sched !== st.type ? ` (changed from ${typeName(st.sched)})` : ''}`;
}

/** A day with a cardio entry (part of that day's one session): a small badge on its cell. */
const hasCardio = (iso) => (sessionOn(iso)?.exercises ?? []).some((e) => e.kind === 'cardio');

/** Plate + short name for a day's status, or null. */
function marker(st, withLabel = true) {
  // Colour is never the only cue: every plate sits with the type's short label (name or initials).
  const color = st.type ? typeColor(st.type) : 'neutral';
  const short = st.type ? typeShort(st.type) : 'Done';
  const label = (text) => (withLabel ? h('span', { class: 'plate-label', title: st.type ? typeName(st.type) : null }, text) : null);
  switch (st.state) {
    case 'done': return [plate('done', color), label(short)];
    case 'planned': return [plate('planned', color, st.fromSession ? 'override' : ''), label(short)];
    case 'missed': return [plate('missed', color), label(short)];
    case 'rest': return [plate('rest', 'break'), label('Rest')];
    case 'break': return [plate('break', 'break'), label('Break')];
    default: return null;
  }
}

export function renderCalendar(root, monthArg) {
  const today = todayISO();
  const ym = parseMonthKey(monthArg) ?? monthOf(today);
  const { weekStartsOn } = store.state.settings;
  const { schedule } = store.state;
  const isCurrentMonth = monthKey(ym) === monthKey(monthOf(today));
  const go = (delta) => location.replace(`#/cal/${monthKey(addMonths(ym, delta))}`);

  const summaryLine = h('p', { class: 'cal-summary' });
  const header = h('header', { class: 'topbar cal-top' },
    h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, formatMonthTitle(ym)), summaryLine),
    h('div', { class: 'topbar-actions' },
      isCurrentMonth ? null : h('button', { class: 'btn small subtle', onclick: () => location.replace(`#/cal/${monthKey(monthOf(today))}`) }, 'Today'),
      h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => go(-1) }, icon('chevL')),
      h('button', { class: 'icon-btn', 'aria-label': 'Next month', onclick: () => go(1) }, icon('chevR'))));

  const labels = weekdayLabels(weekStartsOn);
  const weekdays = h('div', { class: 'cal-weekdays', 'aria-hidden': 'true' }, labels.map((l) => h('span', {}, l.short)));

  let doneInMonth = 0;
  const cells = monthGrid(ym, weekStartsOn).map(({ iso, day, inMonth }) => {
    const st = dayStatus(iso, sessionOn(iso), schedule, today);
    if (inMonth && st.state === 'done') doneInMonth++;
    const weighed = store.state.body.get(iso);
    const cls = ['cal-day', `s-${st.state}`, st.type ? `t-${typeColor(st.type)}` : '', inMonth ? '' : 'out', iso === today ? 'today' : '', iso > today ? 'future' : ''].join(' ');
    return h('a', {
      class: cls,
      href: `#/day/${iso}`,
      'aria-label': `${formatLong(iso)}${iso === today ? ' (today)' : ''}${describe(st)}${hasCardio(iso) ? ', with cardio' : ''}${weighed ? (weighed.weight != null ? `, weigh-in ${fmtWU(weighed.weight)}` : ', measurements logged') : ''}`,
      'aria-current': iso === today ? 'date' : null,
    },
    h('span', { class: 'cal-num num' }, day),
    marker(st), // plate + short name: colour is never the only cue
    weighed ? h('span', { class: 'cal-body', title: 'Body log entry' }) : null,
    hasCardio(iso) ? h('span', { class: 'cal-cardio', title: 'Cardio' }, icon('run')) : null);
  });

  const grid = h('div', { class: 'cal-grid' }, cells);
  // Swipe left/right to change month.
  let sx = 0;
  let sy = 0;
  grid.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  grid.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 50) go(dx < 0 ? 1 : -1);
  });

  // ---------- month summary: workouts, consistency, streak ----------
  const first = `${monthKey(ym)}-01`;
  const lastDay = addDays(monthKey(addMonths(ym, 1)) + '-01', -1);
  // Same definitions as Progress → Consistency: finished weeks only, and no percentage on thin data.
  const cons = monthStats(store.consistencyAnalysis(today), first, lastDay);
  const streak = currentStreak(sessionOn, schedule, today);
  const pct = cons.enough && cons.adherence != null ? Math.round(cons.adherence * 100) : null;
  summaryLine.textContent = cons.planned ? `${cons.done} of ${cons.planned} planned done` : isCurrentMonth ? 'Your first finished week shows here' : 'Nothing planned and finished';
  // 1.25.0: one row of tiles, each with its chip and (where there is one) a trend against the month before: workouts
  // over the same days of last month, consistency in points.
  const prevYm = addMonths(ym, -1);
  const prevFirst = `${monthKey(prevYm)}-01`;
  const prevLast = addDays(first, -1);
  const upTo = isCurrentMonth ? addDays(prevFirst, Number(today.slice(8)) - 1) : prevLast;
  let doneBefore = 0;
  for (let d = prevFirst; d <= (upTo < prevLast ? upTo : prevLast); d = addDays(d, 1)) if (dayStatus(d, sessionOn(d), schedule, today).state === 'done') doneBefore++;
  const wDelta = doneBefore ? Math.round(((doneInMonth - doneBefore) / doneBefore) * 100) : null;
  const prevCons = monthStats(store.consistencyAnalysis(today), prevFirst, prevLast);
  const prevPct = prevCons.enough && prevCons.adherence != null ? Math.round(prevCons.adherence * 100) : null;
  const cDelta = pct != null && prevPct != null ? pct - prevPct : null;
  const prevName = parseISOMonthName(prevFirst);
  const summary = h('dl', { class: 'month-stats' },
    h('div', { class: 'stat-tile' }, chip('dumbbell'), h('dt', {}, 'Workouts'), h('dd', { class: 'num' }, String(doneInMonth), h('small', {}, 'this month')),
      wDelta == null ? null : h('p', { class: 'tile-delta' }, deltaChip(`${Math.abs(wDelta)}%`, Math.sign(wDelta), { label: `${wDelta > 0 ? 'Up' : wDelta < 0 ? 'Down' : 'Level'} ${Math.abs(wDelta)}% on the same days of ${prevName}` }), h('span', { class: 'tile-delta-sub' }, ` vs ${prevName}`))),
    h('div', { class: 'stat-tile' }, h('span', { class: 'tile-chip ring-chip', 'aria-hidden': 'true' }, ring(pct == null ? 0 : pct / 100, { size: 32, stroke: 5 })),
      h('dt', {}, 'Consistency'), h('dd', { class: 'num' }, pct == null ? '–' : `${pct}%`,
        h('small', {}, !cons.planned ? 'No finished weeks yet'
          : cons.enough ? `${cons.done} of ${cons.planned} planned`
            : `Not enough data yet. ${cons.done} of ${cons.planned} planned`)),
      cDelta == null ? null : h('p', { class: 'tile-delta' }, deltaChip(`${Math.abs(cDelta)} pts`, Math.sign(cDelta), { label: `${cDelta > 0 ? 'Up' : cDelta < 0 ? 'Down' : 'Level'} ${Math.abs(cDelta)} points on ${prevName}` }))),
    h('div', { class: 'stat-tile' }, chip('flame', 'flame-chip'), h('dt', {}, 'Streak'), h('dd', { class: 'num' }, String(streak), h('small', {}, `workout${streak === 1 ? '' : 's'} in a row`))));

  // 1.25.0: one compact legend line under the grid (it replaces the "Key" heading). The dot's colour is the day's type
  // (today shows its name, every day says it in full to screen readers); its shape is the state.
  const legend = h('div', { class: 'cal-legend', id: 'cal-legend' },
    h('ul', { class: 'cal-legend-list', 'aria-label': 'Key' },
      h('li', {}, plate('done', 'neutral', 'key'), 'Done'),
      h('li', {}, plate('planned', 'neutral', 'key'), 'Planned'),
      h('li', {}, plate('missed', 'neutral', 'key'), 'Missed'),
      h('li', {}, plate('break', 'break', 'key'), 'Break')),
    h('a', { href: '#/plan', class: 'link cal-legend-link' }, 'Edit plan'));

  // Slim brand row: scrolls away with the page; the month title below stays the screen's heading.
  const who = store.state.profile.name;
  // The wordmark alone is the logo here (no icon glyph).
  const brand = h('p', { class: 'brand-row' }, h('span', { class: 'wordmark' }, APP_NAME),
    who ? h('span', { class: 'brand-hi' }, `Hi, ${who}`) : null);

  root.append(h('div', { class: 'view cal-view' },
    brand,
    header,
    profileCard() ?? musclePrompt() ?? backupNudge() ?? installBanner(), // one banner at a time: one-time cards first
    todayActions(today, schedule),
    weekStrip(today, weekStartsOn),
    h('section', { class: 'card cal-month', 'aria-label': formatMonthTitle(ym) }, weekdays, grid, legend),
    summary,
    reviewCard(today, weekStartsOn)));
}

function todayActions(today, schedule) {
  const session = sessionOn(today);
  const st = dayStatus(today, session, schedule, today);
  const prog = progressState(session);
  const type = st.type && st.type !== BREAK ? st.type : null;
  const slug = type ? typeColor(type) : null;
  const tn = type ? typeName(type) : null;
  const go = (cls, ic, text, sub) => h('a', { class: `btn block today-cta ${cls}${slug ? ` t-${slug}` : ''}`, href: `#/day/${today}` },
    icon(ic), h('span', {}, text), sub ? h('span', { class: 'cta-sub' }, sub) : null);
  let main;
  if (st.state === 'done' && prog === 'finished') main = go('done-cta', 'circle-check', `Today’s ${tn ?? 'workout'} done`, 'View');
  else if (st.state === 'done') main = go('session', 'dumbbell', `Continue today’s ${tn ?? 'workout'}`);
  else if (st.state === 'planned') main = go('session', 'dumbbell', `Start today’s ${tn}`);
  else if (st.state === 'break') main = go('soft', 'moon', 'Break day today');
  else if (st.state === 'rest') main = go('soft', 'check', 'Rest day logged');
  else main = go('accent', 'plus', 'Log today’s workout');
  const weighed = store.state.body.get(today)?.weight != null ? store.state.body.get(today) : null; // the button shows a weight
  return h('div', { class: 'today-actions' }, main,
    h('a', { class: `btn soft weigh-btn${weighed ? ' has-value' : ''}`, href: `#/progress/~body/${today}`, 'aria-label': weighed ? `Weigh-in ${fmtWU(weighed.weight)}. Edit` : 'Log weigh-in', title: 'Log weigh-in' },
      icon('scale'), weighed ? h('span', { class: 'num' }, fmtWU(weighed.weight)) : null));
}

function weekStrip(today, weekStartsOn) {
  const wk = weekProgress(sessionOn, store.state.schedule, today, weekStartsOn);
  const cardioMin = cardioTotals(store.allSessions(), startOfWeek(today, weekStartsOn), today).minutes;
  const names = weekdayLabels(weekStartsOn);
  return h('section', { class: 'card week-strip', 'aria-labelledby': 'week-h' },
    h('div', { class: 'section-head' },
      h('h2', { id: 'week-h' }, 'This week'),
      h('span', { class: 'week-count' }, h('strong', { class: 'num' }, `${wk.completed} of ${wk.planned}`), ' done',
        cardioMin ? h('span', { class: 'week-cardio', id: 'week-cardio' }, ' · ', h('strong', { class: 'num' }, fmtNum(cardioMin, 1)), ' min cardio') : null)),
    h('ol', { class: 'week-days' }, wk.days.map((d, i) => {
      const slug = d.type ? typeColor(d.type) : 'none';
      return h('li', {},
        h('a', {
          class: `wd s-${d.state} t-${slug}${d.date === today ? ' today' : ''}`,
          href: `#/day/${d.date}`,
          'aria-label': `${names[i].long}${d.date === today ? ' (today)' : ''}${describe(d) || ', nothing planned'}`,
          'aria-current': d.date === today ? 'date' : null,
        },
        h('span', { class: 'wd-name' }, names[i].short),
        d.state === 'done' || d.state === 'rest'
          ? h('span', { class: 'wd-check' }, icon('check'))
          : marker(d, false) ?? h('span', { class: 'plate p-none' }),
        h('span', { class: 'plate-label' }, d.type ? typeShort(d.type) : '–')));
    })));
}

function reviewCard(today, weekStartsOn) {
  let which = 'this';
  let allPRs = false;
  const holder = h('div', { class: 'review-body' });
  const seg = h('div', { class: 'seg review-seg', role: 'group', 'aria-label': 'Week to review' });
  const range = h('p', { class: 'review-range' });
  const signed = (n, f) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${f(Math.abs(n))}`;
  function draw() {
    const start = startOfWeek(today, weekStartsOn);
    const from = which === 'this' ? start : addDays(start, -7);
    const r = weeklyReview({
      sessions: store.allSessions(), getSession: sessionOn, schedule: store.state.schedule,
      body: store.bodyEntries(), start: from, today,
    });
    seg.replaceChildren(...[['this', 'This week'], ['last', 'Last week']].map(([id, label]) => h('button', {
      class: 'seg-btn', 'aria-pressed': String(id === which), onclick: () => { which = id; allPRs = false; draw(); },
    }, label)));
    range.textContent = `${formatShort(r.start, today)} to ${formatShort(r.end, today)}`;
    const delta = r.prevVolume ? Math.round(((r.volume - r.prevVolume) / r.prevVolume) * 100) : null;
    const bw = r.bodyChange;
    // The goal picks which figure leads (the big number) and adds a one-line insight (profile.js reviewFocus).
    const focus = reviewFocus(store.state.profile.goal, r, (kg) => fmtWU(kg, 1), (cm) => fmtLU(cm, 1));
    const vol = shownVolume(r.volume);
    // The week's 7-day-average bodyweight, day by day where there's a weigh-in in its window: a sparkline.
    const body = store.bodyEntries();
    const spark = [];
    for (let i = 0; i < 7; i++) { const d = addDays(r.start, i); if (d > today) break; const v = movingAverage(body, d); if (v != null) spark.push(v); }
    const items = {
      sessions: (lead) => h('div', { class: 'review-item', dataset: { stat: 'sessions' } }, h('dt', {}, 'Sessions'),
        // In a tile the count sits inside its ring ("3/5"); the words stay in the text for screen readers.
        h('dd', { class: 'review-figure' }, h('span', { class: 'review-ring', 'aria-hidden': 'true' }, ring(r.planned ? r.done / r.planned : 0, { size: lead ? 56 : 52, stroke: lead ? 7 : 6 }),
          lead ? null : h('span', { class: 'ring-num review-ring-num num' }, `${r.done}/${r.planned}`)),
          h('span', { class: lead ? 'num' : 'num sr-only' }, `${r.done} of ${r.planned}`)),
        h('dd', { class: 'sub' }, 'done of planned')),
      volume: (lead) => h('div', { class: 'review-item', dataset: { stat: 'volume' } }, h('dt', {}, 'Volume'),
        h('dd', { class: 'review-figure' }, lead ? countUp(h('span', { class: 'num' }, `${fmtInt(vol)} ${wUnit()}`), vol, (v) => `${fmtInt(Math.round(v))} ${wUnit()}`, `review-volume-${which}`) : h('span', { class: 'num' }, `${fmtInt(vol)} ${wUnit()}`)),
        h('dd', { class: 'sub' }, delta == null ? 'Nothing the week before'
          : [deltaChip(`${Math.abs(delta)}%`, Math.sign(delta), { label: `${delta > 0 ? 'Up' : delta < 0 ? 'Down' : 'Level'} ${Math.abs(delta)}%` }), ' vs the week before'])),
      prs: (lead) => h('div', { class: 'review-item', dataset: { stat: 'prs' } }, h('dt', {}, 'PRs'),
        h('dd', { class: 'review-figure' }, h('span', { class: 'tile-chip trophy-chip', 'aria-hidden': 'true' }, icon('trophy')), h('span', { class: 'num' }, String(r.prs))),
        h('dd', { class: 'sub' }, r.prs ? 'new records' : 'none yet')),
      waist: () => h('div', { class: 'review-item', dataset: { stat: 'waist' } }, h('dt', {}, 'Waist'),
        h('dd', { class: 'review-figure' }, h('span', { class: 'num' }, r.waistChange == null ? '–' : signed(r.waistChange, (v) => fmtLU(v, 1)))),
        h('dd', { class: 'sub' }, r.waistChange == null ? 'Measure this week and last' : 'vs your last measurement')),
      bodyweight: () => h('div', { class: 'review-item', dataset: { stat: 'bodyweight' } }, h('dt', {}, 'Bodyweight'),
        bw == null
          ? h('dd', { class: 'review-figure' }, h('a', { class: 'weigh-chip', href: `#/progress/~body/${today}`, id: 'review-weigh' }, icon('scale'), 'Weigh in'))
          : h('dd', { class: 'review-figure' }, h('span', { class: 'num' }, signed(bw, (v) => fmtWU(v, 1))), spark.length > 1 ? sparkline(spark) : null),
        h('dd', { class: 'sub' }, bw == null ? 'Weigh in to see a trend' : '7-day average')),
    };
    const [lead, ...rest] = focus.order;
    const rows = r.prItems.map((p) => h('li', { class: 'pr-row' },
      h('span', { class: 'tile-chip trophy-chip', 'aria-hidden': 'true' }, icon('trophy')),
      h('span', { class: 'pr-row-text' }, h('strong', { class: 'pr-row-name' }, p.name),
        h('span', { class: 'pr-row-val num' }, p.kind === 'e1rm' ? `${fmtWU(p.value, 1)} est. 1RM` : `${fmtWU(p.value)} for ${p.buckets.join('/')} reps`)),
      h('span', { class: 'delta-chip up pr-delta num', 'aria-label': `up ${fmtWU(p.delta, 1)}` }, `+${fmtNum(toShown(p.delta), 1)}`)));
    holder.replaceChildren(...[
      h('dl', { class: 'review' }, items[lead](true), rest.map((k) => items[k](false))),
      focus.headline ? h('p', { class: 'review-headline' }, focus.headline) : null,
      rows.length ? h('ul', { class: 'pr-rows', id: 'review-prs', 'aria-label': 'New records this week' }, allPRs ? rows : rows.slice(0, 3)) : null,
      rows.length > 3 ? h('button', { class: 'btn small ghost review-more', type: 'button', id: 'review-more', 'aria-expanded': String(allPRs), onclick: () => { allPRs = !allPRs; draw(); } },
        allPRs ? 'Show fewer' : `See all ${rows.length}`, icon(allPRs ? 'chevU' : 'chevD')) : null,
    ].filter(Boolean));
  }
  draw();
  return h('section', { class: 'card hero review-card', 'aria-labelledby': 'review-h' },
    h('div', { class: 'review-head' }, h('div', {}, h('h2', { id: 'review-h' }, 'Weekly review'), range), seg),
    holder);
}

/** A tiny trend line (decoration: the number beside it says the same). */
function sparkline(vals) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 64;
  const H = 22;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * (W - 4) + 2).toFixed(1)},${(H - 3 - ((v - lo) / span) * (H - 6)).toFixed(1)}`);
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'spark', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, String(v));
  const path = document.createElementNS(NS, 'polyline');
  path.setAttribute('points', pts.join(' '));
  const end = document.createElementNS(NS, 'circle');
  const [ex, ey] = pts.at(-1).split(',');
  for (const [k, v] of Object.entries({ cx: ex, cy: ey, r: 2.5 })) end.setAttribute(k, v);
  svg.append(path, end);
  return svg;
}

/** Data from before profiles (schema v6): a one-time, dismissible nudge instead of the first-run flow. */
function profileCard() {
  const p = store.state.profile;
  if (p.onboarding !== 'existing' || p.setupCardDismissed) return null;
  const el = h('aside', { class: 'banner', 'aria-label': 'Set up your profile' },
    h('span', { class: 'banner-ic' }, icon('user')),
    h('p', {}, h('strong', {}, 'Set up your profile. '), 'Units, goal and experience tune hints and rest times. Stays on this phone.'),
    h('a', { class: 'btn small accent', href: '#/settings/profile' }, 'Set up'),
    h('button', {
      class: 'icon-btn small', 'aria-label': 'Dismiss: don’t show again',
      onclick: async () => { el.remove(); await store.saveProfile({ setupCardDismissed: true }); },
    }, icon('x')));
  return el;
}

/** One-time question for exercises the library didn't recognise (after the v5 migration or a new name). */
function musclePrompt() {
  const list = store.exercisesNeedingMuscle();
  if (!list.length) return null;
  const el = h('aside', { class: 'banner', 'aria-label': 'Muscles to choose' },
    h('span', { class: 'banner-ic' }, icon('man')),
    h('p', {}, list.length === 1 ? `Which muscle does ${list[0].name} train?` : `Which muscles do ${list.length} of your exercises train?`),
    h('button', { class: 'btn small accent', onclick: async () => { await openMusclePrompt(); window.dispatchEvent(new HashChangeEvent('hashchange')); } }, 'Choose muscles'),
    h('button', {
      class: 'icon-btn small', 'aria-label': 'Skip: don’t ask again',
      onclick: async () => { for (const r of list) await store.setPrimaryMuscle(r.name, null); el.remove(); },
    }, icon('x')));
  return el;
}

function backupNudge() {
  const hasData = store.allSessions().some((s) => !store.isEmpty(s));
  const last = store.state.lastExportAt;
  if (!hasData || (last && Date.now() - last < WEEK_MS)) return null;
  let dismissedAt = 0;
  try { dismissedAt = Number(localStorage.getItem('backupNudgeDismissedAt')) || 0; } catch { /* storage blocked */ }
  if (Date.now() - dismissedAt < WEEK_MS) return null;
  const el = h('aside', { class: 'banner', 'aria-label': 'Backup reminder' },
    h('span', { class: 'banner-ic' }, icon('download')),
    h('p', {}, last ? 'No backup in 7 days. ' : 'No backup yet. ', 'Your workouts only live on this phone.'),
    h('a', { class: 'btn small accent', href: '#/settings/backup' }, 'Back up now'),
    h('button', {
      class: 'icon-btn small', 'aria-label': 'Dismiss for a week',
      onclick: () => { try { localStorage.setItem('backupNudgeDismissedAt', String(Date.now())); } catch { /* ignore */ } el.remove(); },
    }, icon('x')));
  return el;
}

/** One-time, dismissible "Install VANE" card (dismissal remembered). Nothing once installed or if the browser can't. */
function installBanner() {
  let dismissed = false;
  try { dismissed = localStorage.getItem('installBannerDismissed') === '1'; } catch { /* storage blocked: show it */ }
  const st = installState();
  if (dismissed || (st !== 'prompt' && st !== 'ios')) return null;
  const banner = h('aside', { class: 'banner install-card', id: 'install-card', 'aria-label': 'Install VANE' },
    h('span', { class: 'banner-ic' }, icon('phone')),
    h('p', {}, st === 'ios' ? 'Add VANE to your home screen: full screen, offline, one tap away.' : 'Install VANE: full screen, offline, one tap away.'),
    installButton('btn small accent'),
    h('button', {
      class: 'icon-btn small', 'aria-label': 'Dismiss: don’t show again',
      onclick: () => {
        try { localStorage.setItem('installBannerDismissed', '1'); } catch { /* ignore */ }
        banner.remove();
      },
    }, icon('x')));
  return banner;
}
