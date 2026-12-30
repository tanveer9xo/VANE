// Weekly review, sets per muscle and records table rows. Pure functions — no DOM, no storage.
import { isCompleteSet, sessionVolume, prsForSession, prSetCount, REP_BUCKETS, bucketLabel } from './stats.js';
import { dayStatus } from './plan.js';
import { movingAverage } from './body.js';
import { addDays } from './dates.js';
import { exName } from './library.js';

const inRange = (s, from, to) => s.date >= from && s.date <= to;

/**
 * Review of the week starting `start`:
 *   { start, end, done, planned, volume, prevVolume, prs, prLines, prItems, bodyChange }
 * prItems (1.25.0): one per exercise with a new record: { name, kind: 'e1rm' | 'weight', value (kg), delta (kg), buckets? }
 * Only days up to `today` count. bodyChange = 7-day average at the week's last weigh-in day
 * minus the average the day before the week started (null without data on both sides).
 */
export function weeklyReview({ sessions, getSession, schedule, body, start, today }) {
  const end = addDays(start, 6);
  const last = end < today ? end : today;
  let done = 0;
  let planned = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    const st = dayStatus(d, getSession(d), schedule, today);
    if (st.state === 'done') { done++; planned++; } else if (['missed', 'planned'].includes(st.state)) planned++;
  }
  const week = sessions.filter((s) => inRange(s, start, last));
  const prev = sessions.filter((s) => inRange(s, addDays(start, -7), addDays(start, -1)) && s.date <= today);
  const volume = week.reduce((n, s) => n + sessionVolume(s), 0);
  const prevVolume = prev.reduce((n, s) => n + sessionVolume(s), 0);
  let prs = 0;
  const prLines = [];
  const byEx = new Map(); // 1.25.0: one PR row per exercise (its best new record this week), for the review card
  for (const s of week) {
    const map = prsForSession(sessions, s, today);
    prs += prSetCount(map);
    for (const [id, info] of map) {
      const ex = s.exercises.find((e) => e.id === id);
      const name = ex ? exName(ex.name) : '';
      info.lines.forEach((line) => prLines.push(`${name}: ${line}`));
      const h = info.heaviest?.reduce((a, b) => (b.weight > a.weight ? b : a));
      const item = info.e1rm ? { name, kind: 'e1rm', value: info.e1rm.value, delta: info.e1rm.value - info.e1rm.was, date: s.date }
        : h ? { name, kind: 'weight', value: h.weight, delta: h.weight - h.was, buckets: h.buckets, date: s.date } : null;
      const prev = byEx.get(name);
      if (item && (!prev || (item.kind === 'e1rm' && (prev.kind !== 'e1rm' || item.value >= prev.value)) || (item.kind === prev.kind && item.value >= prev.value))) byEx.set(name, item);
    }
  }
  const prItems = [...byEx.values()].sort((a, b) => b.delta / Math.max(1, b.value) - a.delta / Math.max(1, a.value) || a.name.localeCompare(b.name));
  const lastWeighIn = body.filter((e) => e.weight != null && inRange(e, start, last)).map((e) => e.date).sort().at(-1);
  const after = lastWeighIn ? movingAverage(body, lastWeighIn) : null;
  const before = movingAverage(body, addDays(start, -1));
  // Waist: the latest measurement this week against the latest before it (measurements are occasional).
  const waists = body.filter((e) => e.waist != null).sort((a, b) => (a.date < b.date ? -1 : 1));
  const waistNow = waists.filter((e) => inRange(e, start, last)).at(-1);
  const waistBefore = waists.filter((e) => e.date < start).at(-1);
  return {
    start, end, done, planned, volume, prevVolume, prs, prLines, prItems,
    bodyChange: after != null && before != null ? after - before : null,
    waistChange: waistNow && waistBefore ? Math.round((waistNow.waist - waistBefore.waist) * 10) / 10 : null,
  };
}

/**
 * Records table rows for one exercise. Consecutive rep buckets held by the very same set are merged
 * into one row, so the table never repeats a set: [{ buckets: [1, 3, 5], label: '1–5', weight, reps, date }].
 */
export function recordRows(rec) {
  const rows = [];
  for (const b of REP_BUCKETS) {
    const r = rec?.reps?.[b];
    if (!r) continue;
    const prevRow = rows.at(-1);
    if (prevRow && prevRow.weight === r.weight && prevRow.reps === r.reps && prevRow.date === r.date) {
      prevRow.buckets.push(b);
    } else {
      rows.push({ buckets: [b], weight: r.weight, reps: r.reps, date: r.date });
    }
  }
  return rows.map((r) => ({
    ...r,
    label: r.buckets.length > 1 ? `${bucketLabel(r.buckets[0])}–${bucketLabel(r.buckets.at(-1))}` : bucketLabel(r.buckets[0]),
  }));
}
