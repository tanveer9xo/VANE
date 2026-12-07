// Program screen (1.20): "4-week Conventional Deadlift progression". Opened from the Planner's Programs card or the
// Deadlift's ⋯ menu on a day (#/plan/program/<lift>[/<date>]). The maths is in programs.js; this only draws it.
import { h, icon, toast, sheet } from '../ui.js';
import * as store from '../store.js';
import { isTrainingType } from '../model.js';
import { scheduledFor } from '../plan.js';
import { todayISO, formatDayTitle, formatShort, isValidISODate } from '../dates.js';
import { wUnit, toShownW, fromShownW, parseShownW } from '../units.js';
import {
  liftById, DROPS, DEFAULT_DROP, E1RM_MIN, E1RM_MAX, plateStep, roundToPlate, stepShown, clampE1rm, prescription, calibrate, e1rmPrefill,
  isStaleSave, applyWeek,
} from '../programs.js';
import { followText, e1rmCheck, skipWeek, backWeek, toggleRepeat } from '../follow.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text != null) el.textContent = text;
  return el;
};
const numFmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
/** A shown load or tonnage: "132.5", "1,747.5". */
const n1 = (v) => numFmt.format(Math.round(v * 10) / 10);

export function renderProgram(root, liftId, dayArg) {
  const lift = liftById(liftId);
  const today = todayISO();
  const view = h('div', { class: 'view program-view' });
  root.append(view);
  if (!lift) {
    view.append(h('header', { class: 'topbar' }, h('a', { class: 'icon-btn', href: '#/plan', 'aria-label': 'Back to Planner' }, icon('chevL')),
      h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Program not found'))));
    return () => {};
  }
  const from = isValidISODate(dayArg) ? dayArg : null;
  let day = from ?? today; // the day "Use this week" fills
  const unit = () => wUnit();
  const saved = () => store.state.settings.programs?.[lift.id] ?? null;
  const prefill = () => e1rmPrefill(store.allSessions(), lift, today);
  // Never opened: start from the prefill (not saved until you change something or use a week).
  let e1rm = saved()?.e1rm ?? prefill().e1rm;
  let drop = saved()?.drop ?? DEFAULT_DROP;
  // What the note under the field explains. Saved without a date: only the drop was changed, so the e1RM is still the prefill.
  let source = saved() && (saved().savedOn || Math.abs(prefill().e1rm - e1rm) > 1e-3) ? 'saved' : 'prefill';

  async function save(patch = {}) {
    const cur = saved() ?? { week: 0 };
    await store.setProgram(lift, { ...cur, e1rm: clampE1rm(e1rm), drop, ...patch });
  }
  /** The e1RM changed by you (typed, stepped, slid, calibrated or re-estimated): saved, dated today. */
  async function setE1rm(kg, why = 'saved') {
    e1rm = clampE1rm(kg);
    source = why;
    await save({ savedOn: today });
    draw();
  }

  // ---------- controls ----------
  const shownE1 = () => toShownW(e1rm); // the field shows it as it is (one decimal); the slider and −/+ snap to the plate step
  const fieldVal = () => String(Math.round(shownE1() * 10) / 10);
  const minShown = () => Math.ceil(toShownW(E1RM_MIN) / plateStep(unit())) * plateStep(unit());
  const maxShown = () => Math.floor(toShownW(E1RM_MAX) / plateStep(unit())) * plateStep(unit());

  function noteFor() {
    const s = saved();
    if (source === 'calibrated') return h('p', { class: 'fine pg-note', id: 'pg-note' }, 'Set from your calibration set.');
    if (source === 'reestimated' || source === 'prefill') {
      const p = prefill();
      if (p.kind === 'stale') {
        return h('p', { class: 'pg-note warn', id: 'pg-note', role: 'status' },
          `Your best was ${n1(toShownW(p.best.e1rm))} ${unit()} on ${formatShort(p.best.date, today)}. Starting at 90% because it's been a while. Do one set of 3-5 at RPE 7-8 and tap 'Calibrate' to set it from that.`);
      }
      if (p.kind === 'recent') {
        return h('p', { class: 'fine pg-note', id: 'pg-note' },
          `From your best in the last 8 weeks: ${n1(toShownW(p.best.weight))} × ${p.best.reps} on ${formatShort(p.best.date, today)} (est. ${n1(toShownW(p.best.e1rm))} ${unit()}).`);
      }
      return h('p', { class: 'fine pg-note', id: 'pg-note' }, `Nothing logged yet, so it starts at ${n1(toShownW(e1rm))} ${unit()}. Calibrate from one set to set your own.`);
    }
    if (s && isStaleSave(s, today)) {
      return h('p', { class: 'pg-note warn', id: 'pg-note', role: 'status' },
        `You set this on ${formatShort(s.savedOn, today)}, over 8 weeks ago. Do one set of 3-5 at RPE 7-8 and tap 'Calibrate' to update it.`);
    }
    return null;
  }

  function controls() {
    const st = plateStep(unit());
    const input = h('input', {
      id: 'pg-e1rm', class: 'num-input pg-e1rm', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: fieldVal(),
      'aria-describedby': 'pg-e1rm-help pg-note',
      onchange: (e) => {
        const kg = parseShownW(e.target.value);
        if (kg == null || kg < E1RM_MIN - 1e-6 || kg > E1RM_MAX + 1e-6) {
          toast(`Enter ${n1(minShown())} to ${n1(maxShown())} ${unit()}.`);
          e.target.value = fieldVal();
          return;
        }
        setE1rm(kg);
      },
    });
    const slider = h('input', {
      id: 'pg-slider', class: 'pg-slider', type: 'range', min: String(minShown()), max: String(maxShown()), step: String(st), value: String(roundToPlate(shownE1(), unit())),
      'aria-label': `Estimated 1RM, ${unit()}`, 'aria-valuetext': `${n1(shownE1())} ${unit()}`,
      oninput: (e) => { input.value = e.target.value; e.target.setAttribute('aria-valuetext', `${e.target.value} ${unit()}`); },
      onchange: (e) => setE1rm(fromShownW(Number(e.target.value))),
    });
    const step = (dir) => setE1rm(fromShownW(stepShown(shownE1(), dir, unit())));
    const dropName = 'pg-drop';
    return h('section', { class: 'card pg-controls', 'aria-labelledby': 'pg-controls-h' },
      h('h2', { id: 'pg-controls-h', class: 'sr-only' }, 'Inputs'),
      h('div', { class: 'field' },
        h('label', { for: 'pg-e1rm', class: 'label' }, 'Estimated 1RM'),
        h('div', { class: 'pg-e1rm-row' },
          h('div', { class: 'stepper' },
            h('button', { class: 'step-btn', type: 'button', 'aria-label': `Estimated 1RM minus ${st} ${unit()}`, dataset: { fkey: 'pg-minus' }, disabled: shownE1() <= minShown() + 1e-6, onclick: () => step(-1) }, icon('minus')),
            h('span', { class: 'val' }, input, h('span', { class: 'unit', 'aria-hidden': 'true' }, unit())),
            h('button', { class: 'step-btn', type: 'button', 'aria-label': `Estimated 1RM plus ${st} ${unit()}`, dataset: { fkey: 'pg-plus' }, disabled: shownE1() >= maxShown() - 1e-6, onclick: () => step(1) }, icon('plus'))),
          h('button', { class: 'btn small soft pg-calibrate', type: 'button', dataset: { fkey: 'pg-calibrate' }, onclick: openCalibrate }, 'Calibrate')),
        slider,
        h('p', { class: 'fine', id: 'pg-e1rm-help' }, `${n1(minShown())} to ${n1(maxShown())} ${unit()}.`),
        noteFor()),
      h('fieldset', { class: 'field pg-drops' },
        h('legend', { class: 'label' }, 'Back-off sets'),
        DROPS.map((d) => h('label', { class: 'pg-drop' },
          h('input', {
            type: 'radio', name: dropName, value: String(d.value), checked: d.value === drop, dataset: { fkey: `pg-drop-${d.value}` },
            onchange: async () => { drop = d.value; await save(); draw(); },
          }),
          h('span', {}, h('strong', {}, d.label), ` (${d.sub})`)))));
  }

  async function openCalibrate() {
    const res = await sheet({
      title: 'Calibrate',
      build: (close) => {
        const w = h('input', { id: 'cal-w', class: 'num-input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: unit() });
        const r = h('input', { id: 'cal-r', class: 'num-input', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '3–5' });
        const err = h('p', { class: 'pg-err', id: 'cal-err', role: 'alert', hidden: true });
        requestAnimationFrame(() => w.focus());
        return h('form', {
          class: 'stack', noValidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            const kg = parseShownW(w.value);
            const reps = /^\d+$/.test(r.value.trim()) ? Number(r.value.trim()) : null;
            const est = kg == null ? null : calibrate(kg, reps);
            if (est == null) { err.textContent = 'Enter the weight and the reps (1 to 12) of one set.'; err.hidden = false; return; }
            if (est < E1RM_MIN || est > E1RM_MAX) { err.textContent = `That gives ${n1(toShownW(est))} ${unit()}, outside ${n1(minShown())} to ${n1(maxShown())} ${unit()}.`; err.hidden = false; return; }
            close(est);
          },
        },
        h('p', { class: 'muted' }, 'Do one set of 3–5 reps at RPE 7–8 (2–3 reps left), then enter it. Estimated 1RM = weight × (1 + reps ÷ 30).'),
        h('div', { class: 'pg-cal-fields' },
          h('div', { class: 'field' }, h('label', { for: 'cal-w', class: 'label' }, `Weight (${unit()})`), w),
          h('div', { class: 'field' }, h('label', { for: 'cal-r', class: 'label' }, 'Reps'), r)),
        err,
        h('button', { class: 'btn primary block', type: 'submit', dataset: { fkey: 'cal-save' } }, 'Set estimated 1RM'));
      },
    });
    if (res == null) return false;
    await setE1rm(res, 'calibrated');
    toast(`Estimated 1RM set to ${n1(shownE1())} ${unit()}`);
    view.querySelector('#pg-e1rm')?.focus({ preventScroll: true });
    return true;
  }

  // ---------- chart: two bars per week, value on each bar, legend; the table below has the same numbers ----------
  function chart(rx) {
    const W = 340; const H = 228; const L = 40; const R = 6; const T = 18; const B = 40;
    const max = Math.max(...rx.weeks.map((w) => w.top.shown));
    // Round ticks (0, 50, 100, 150…): a 1, 2, 2.5 or 5 × 10ⁿ step giving at most 4 gaps.
    const raw = (max * 1.08) / 4;
    const pow = 10 ** Math.floor(Math.log10(raw));
    const tickStep = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((m) => m >= raw);
    const ticks = Math.ceil((max * 1.08) / tickStep);
    const top = ticks * tickStep;
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true', focusable: 'false' });
    for (let i = 0; i <= ticks; i++) {
      const v = tickStep * i;
      s.append(svg('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }));
      s.append(svg('text', { class: 'tick', x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, n1(v)));
    }
    s.append(svg('text', { class: 'tick axis-unit', x: 2, y: 10 }, unit()));
    const slot = (W - L - R) / rx.weeks.length;
    const bw = Math.min(28, slot * 0.32);
    rx.weeks.forEach((w, i) => {
      const cx = L + slot * i + slot / 2;
      [[w.top.shown, 'bar-top', cx - bw - 1], [w.back.shown, 'bar-back', cx + 1]].forEach(([v, cls, x]) => {
        s.append(svg('rect', { class: cls, x, y: y(v), width: bw, height: Math.max(0, y(0) - y(v)), rx: 3 }));
        s.append(svg('text', { class: 'bar-val', x: x + bw / 2, y: y(v) - 4, 'text-anchor': 'middle' }, n1(v)));
      });
      s.append(svg('text', { class: 'tick', x: cx, y: H - B + 16, 'text-anchor': 'middle' }, `Week ${w.n}`));
      s.append(svg('text', { class: 'tick sub', x: cx, y: H - B + 30, 'text-anchor': 'middle' }, w.phase));
    });
    s.append(svg('line', { class: 'axis', x1: L, x2: W - R, y1: y(0), y2: y(0) }));
    return h('section', { class: 'card pg-chart', 'aria-labelledby': 'pg-chart-h' },
      h('h2', { id: 'pg-chart-h' }, 'Weekly top set vs back-off load'),
      h('ul', { class: 'legend pg-legend' },
        h('li', {}, h('span', { class: 'key-bar top', 'aria-hidden': 'true' }), 'Top set (solid)'),
        h('li', {}, h('span', { class: 'key-bar back', 'aria-hidden': 'true' }), 'Back-off (outlined)')),
      h('figure', { class: 'chart pg-figure' },
        h('div', { class: 'chart-svg', role: 'img', 'aria-label': `Bar chart, ${unit()}: ${rx.weeks.map((w) => `week ${w.n} ${w.phase}, top set ${n1(w.top.shown)}, back-off ${n1(w.back.shown)}`).join('; ')}. The table below has the same numbers.` }, s)));
  }

  // ---------- table ----------
  function table(rx) {
    const s = saved();
    const following = !!s?.following;
    const usedWeek = following ? s.current : s?.week ?? 0;
    const doneWeeks = new Set(following ? (s.done ?? []).map((d) => d.week) : []);
    const tag = (n) => (n === usedWeek ? (following ? 'This week' : 'Last used') : doneWeeks.has(n) ? 'Done' : null);
    const u = unit();
    return h('section', { class: 'card pg-table-card', 'aria-labelledby': 'pg-table-h' },
      h('h2', { id: 'pg-table-h' }, 'Weekly prescription'),
      following ? h('p', { class: 'fine', id: 'pg-following-note' }, 'Each week is put on your next Deadlift day for you. Stop following to place weeks by hand.') : h('div', { class: 'field pg-day' },
        h('label', { for: 'pg-day', class: 'label' }, 'Use on'),
        h('input', {
          id: 'pg-day', type: 'date', value: day, required: true,
          onchange: (e) => { if (isValidISODate(e.target.value)) { day = e.target.value; draw(); } else e.target.value = day; },
        })),
      h('p', { class: 'fine pg-units', id: 'pg-units' }, `Loads and tonnage in ${u}.`),
      h('table', { class: 'data-table pg-table', 'aria-describedby': 'pg-units' },
        h('caption', { class: 'sr-only' }, `Weekly prescription, loads in ${u}, back-off ${Math.round(drop * 100)}% below the top set`),
        h('thead', {}, h('tr', {},
          h('th', { scope: 'col' }, 'Week'), h('th', { scope: 'col' }, 'Top set'), h('th', { scope: 'col' }, 'Back-off'),
          h('th', { scope: 'col', class: 'n' }, 'RPE'), h('th', { scope: 'col', class: 'n' }, 'Tonnage'))),
        h('tbody', {}, rx.weeks.flatMap((w) => [
          h('tr', { class: `pg-row${w.n === usedWeek ? ' used' : ''}`, dataset: { week: w.n } },
            h('th', { scope: 'row' }, h('span', { class: 'pg-wk' }, `Week ${w.n}`), h('span', { class: 'pg-sub' }, w.phase),
              tag(w.n) ? h('span', { class: 'pg-tag' }, tag(w.n)) : null),
            h('td', {}, h('strong', { class: 'num' }, n1(w.top.shown)), h('span', { class: 'pg-sub num' }, `1 × ${w.top.reps} · ${w.pct}%`)),
            h('td', {}, h('strong', { class: 'num' }, n1(w.back.shown)), h('span', { class: 'pg-sub num' }, `${w.back.sets} × ${w.back.reps}`)),
            h('td', { class: 'n num' }, w.rpe.toFixed(1)),
            h('td', { class: 'n num' }, n1(w.tonnage))),
          following ? null : h('tr', { class: 'pg-use-row' }, h('td', { colspan: '5' },
            h('button', {
              class: 'btn small soft pg-use', type: 'button', dataset: { fkey: `pg-use-${w.n}`, week: w.n },
              'aria-label': `Use week ${w.n} ${w.phase} on ${formatDayTitle(day)}`, onclick: () => useWeek(w),
            }, 'Use this week'))),
        ].filter(Boolean))),
        h('tfoot', {}, h('tr', {},
          h('th', { scope: 'row', colspan: '4' }, `4-week total (${u})`),
          h('td', { class: 'n num', id: 'pg-total' }, n1(rx.total))))),
      h('p', { class: 'fine' }, `Tonnage = weight × reps over the top set and back-off sets (${u}), working sets only. Warm-up and ramp-up sets aren’t counted.`));
  }

  async function useWeek(w) {
    const scheduled = scheduledFor(day, store.state.schedule);
    const r = applyWeek({
      lift, week: w, date: day, existing: store.getSession(day), scheduled, isTraining: isTrainingType(scheduled),
      settings: store.state.settings, templates: store.state.templates, sessions: store.allSessions(), today,
    });
    if (r.error) { toast(`${lift.exercise} on ${formatDayTitle(day)} already has ticked sets. Untick them or pick another day.`); return; }
    await store.addSession(r.session);
    await save({ week: w.n, savedOn: saved()?.savedOn ?? today });
    const target = day;
    toast(`Week ${w.n} ${w.phase} set on ${formatDayTitle(target)}${r.added ? ` (${lift.exercise} added)` : ''}`, { action: { label: 'Open', run: () => { location.hash = `#/day/${target}`; } } });
    draw();
    view.querySelector(`[data-fkey="pg-use-${w.n}"]`)?.focus({ preventScroll: true });
  }

  // ---------- follow this program (follow.js) ----------
  async function startFollow() {
    const why = e1rmCheck(saved(), prefill(), today);
    if (why && !(await confirmE1rm(why))) { draw(); return; }
    await store.followProgram(lift, { ...(saved() ?? {}), e1rm: clampE1rm(e1rm), drop, ...(saved() || why ? {} : { savedOn: today }) });
    draw();
    const p = saved();
    toast(p.appliedOn ? `Following. Week 1 goes on ${formatDayTitle(p.appliedOn)}.` : `Following. Add a ${lift.exercise} to a day and Week 1 goes on it.`);
  }

  /** An old or guessed e1RM is never used without asking: calibrate first, or start with it knowingly. → start? */
  async function confirmE1rm(why) {
    const p = prefill();
    const s = saved();
    const value = `${n1(shownE1())} ${unit()}`;
    const reason = why === 'none' ? `Nothing is logged yet, so ${value} is only a starting guess.`
      : source === 'saved' && s?.savedOn ? `You set ${value} on ${formatShort(s.savedOn, today)}, over 8 weeks ago.`
        : `Your best was on ${formatShort(p.best.date, today)}, over 8 weeks ago, so this starts at 90% of it: ${value}.`;
    const pick = await sheet({
      title: 'Check your estimated 1RM',
      build: (close) => h('div', { class: 'stack', id: 'pg-check' },
        h('p', {}, reason),
        h('p', { class: 'muted' }, 'Every week’s loads come from it. Do one set of 3–5 reps at RPE 7–8 and calibrate, or start with it as it is.'),
        h('button', { class: 'btn primary block', type: 'button', dataset: { fkey: 'pg-check-calibrate' }, onclick: () => close('calibrate') }, 'Calibrate first'),
        h('button', { class: 'btn block', type: 'button', dataset: { fkey: 'pg-check-start' }, onclick: () => close('start') }, `Start with ${value}`)),
    });
    return pick === 'calibrate' ? openCalibrate() : pick === 'start';
  }

  async function stopFollow() {
    const was = await store.unfollowProgram(lift);
    draw();
    toast('Stopped following', { timeout: 6000, action: { label: 'Undo', run: async () => { await store.setProgram(lift, was); draw(); } } });
    view.querySelector('#pg-follow')?.focus({ preventScroll: true });
  }

  function followCard() {
    const p = saved();
    const on = !!p?.following;
    const control = (key, label, fn, extra = {}) => h('button', { class: 'btn small soft', type: 'button', dataset: { fkey: key }, onclick: fn, ...extra }, label);
    const change = (next) => async () => { await store.setProgram(lift, next(saved())); draw(); };
    return h('section', { class: 'card pg-follow', 'aria-label': 'Follow this program' },
      h('div', { class: 'field-row' },
        h('label', { for: 'pg-follow' }, 'Follow this program', h('small', {}, `Puts the current week on your next ${lift.exercise} day`)),
        h('input', { id: 'pg-follow', type: 'checkbox', class: 'switch', checked: on, 'aria-describedby': 'pg-follow-status', onchange: () => (on ? stopFollow() : startFollow()) })),
      h('p', { class: `pg-status${on ? ' on' : ''}`, id: 'pg-follow-status', role: 'status' }, followText(lift, p)),
      on ? h('div', { class: 'pg-controls-row', role: 'group', 'aria-label': 'Program controls' },
        control('pg-repeat', 'Repeat this week', change(toggleRepeat), { 'aria-pressed': String(!!p.repeat) }),
        control('pg-skip', 'Skip to next week', change((x) => skipWeek(lift, x)), { disabled: p.current >= lift.weeks.length }),
        control('pg-back', 'Go back a week', change((x) => backWeek(lift, x)), { disabled: p.current <= 1 }),
        control('pg-stop', 'Stop following', stopFollow, { class: 'btn small danger-ghost' })) : null,
      on && p.repeat ? h('p', { class: 'fine', id: 'pg-repeat-note' }, `Week ${p.current} is repeated: after its next workout you stay on Week ${p.current} once more.`) : null);
  }

  // ---------- after week 4: re-estimate and start a new cycle ----------
  function cycleDone() {
    if (saved()?.following || (saved()?.week ?? 0) < lift.weeks.length) return null;
    const followed = !!saved().done?.length; // a followed cycle: the new one is followed too
    const p = prefill();
    return h('section', { class: 'card pg-cycle', 'aria-labelledby': 'pg-cycle-h' },
      h('h2', { id: 'pg-cycle-h' }, 'Cycle done'),
      h('p', {}, p.kind === 'none'
        ? 'You’ve used all 4 weeks. Calibrate from one set, then start a new cycle.'
        : `You’ve used all 4 weeks. Re-estimate from your best logged lift${p.kind === 'stale' ? ' (older than 8 weeks, so 90% of it)' : ''}: ${n1(toShownW(p.e1rm))} ${unit()}.`),
      h('button', {
        class: 'btn primary block', type: 'button', dataset: { fkey: 'pg-new-cycle' },
        onclick: async () => {
          e1rm = clampE1rm(p.e1rm);
          source = 'reestimated';
          if (followed && p.kind !== 'recent' && !(await confirmE1rm(p.kind))) { e1rm = saved().e1rm; source = 'saved'; draw(); return; }
          await save({ week: 0, savedOn: today });
          if (followed) await store.followProgram(lift, saved());
          draw();
          toast(`New cycle from ${n1(shownE1())} ${unit()}${followed ? `. ${followText(lift, saved())}` : ''}`);
          view.querySelector('#pg-e1rm')?.focus({ preventScroll: true });
        },
      }, 'Re-estimate and start a new cycle'));
  }

  function draw() {
    const fkey = document.activeElement?.dataset?.fkey;
    const activeId = document.activeElement?.id;
    const rx = prescription(lift, e1rm, drop, unit());
    view.replaceChildren(
      h('header', { class: 'topbar' },
        h('a', { class: 'icon-btn', href: from ? `#/day/${from}` : '#/plan', 'aria-label': from ? `Back to ${formatDayTitle(from)}` : 'Back to Planner' }, icon('chevL')),
        h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, `4-week ${lift.name} progression`))),
      h('p', { class: 'fine pg-subtitle' }, `Loads are rounded to your plate step (${plateStep(unit())} ${unit()}).`),
      h('div', { class: 'stack' }, cycleDone(), followCard(), controls(), chart(rx), table(rx)));
    const el = (fkey ? view.querySelector(`[data-fkey="${CSS.escape(fkey)}"]`) : null) ?? (activeId ? view.querySelector(`#${CSS.escape(activeId)}`) : null);
    if (el) el.focus({ preventScroll: true });
  }

  draw();
  return () => {};
}
