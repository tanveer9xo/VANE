// 1.21: where an exercise's "last time" comes from. Pure functions — no DOM, no storage. Tests in tests/slots.test.js.
//
// The same exercise can be on a heavy day and a lighter one (Leg Press 3 × 8–10 on Monday, 4 × 10–12 on Thursday). Its
// "Last …" line, the overload hint, the next-set targets (and so the rest bar's "Next …") and the weights a planned day
// is pre-filled with all come from one choice, in this order:
//   1. slot     the latest session of the same planned exercise: same template slot (slotdata.js) and same name
//   2. range    else the latest session of the exercise whose working-set reps landed in today's rep range, or within
//               SIMILAR_REPS of it (the middle value of its working sets is compared, so one short last set is fine)
//   3. estimate else, from the exercise's latest est. 1RM: e1RM / (1 + (R + 2) / 30), R = the top of today's range
//               (about 2 reps in reserve), rounded to the weight step. A suggestion only: no sets, nothing "logged"
//   any        (no rep range to compare, e.g. push-ups to failure, or a day whose numbers come from a program) the
//               latest session of the exercise, as before 1.21
// PRs, Volume PRs, the body map and history stay per exercise, across every slot (stats.js is unchanged).
import { exerciseKey } from './model.js';
import { isCompleteSet, isLoggedSet, epley, volumeCompare, exerciseVolume } from './stats.js';

/** Reps either side of today's range that still count as similar (fallback 2). */
export const SIMILAR_REPS = 2;

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/** Working-set reps (a list) landed in the range, or within SIMILAR_REPS of it. */
export function inRange(reps, range) {
  if (!reps.length || range?.repsMin == null) return false;
  const m = median(reps);
  return m >= range.repsMin - SIMILAR_REPS && m <= (range.repsMax ?? range.repsMin) + SIMILAR_REPS;
}

/** The weight for R reps with about 2 in reserve, rounded to `step` (kg). null without an e1RM (e.g. bodyweight). */
export function estimateWeight(e1rm, repsTop, step = 2.5) {
  if (!(e1rm > 0) || !(repsTop > 0)) return null;
  const raw = e1rm / (1 + (repsTop + 2) / 30);
  const s = step > 0 ? step : 2.5;
  const w = Math.round(Math.round(raw / s) * s * 10000) / 10000;
  return w > 0 ? w : null;
}

/**
 * Where today's numbers come from for exercise `ex` ({ name, slot?, target }) on `date`.
 *   sessions: every saved session; only days before `date` (and not after `today`) count.
 *   step: the weight step in kg (for an estimate). ignoreSlots: take the latest session of any kind (program days).
 *   compare (1.21.1, the volume line): only a session that's really comparable: the same slot, or (with a rep range)
 *   similar reps; otherwise null, never an estimate or the latest of any kind.
 * → { kind: 'slot' | 'range' | 'any', date, type, sets (logged, warm-ups included), working (ticked working sets) }
 *   | { kind: 'estimate', weight, reps, e1rm, from (the date the e1RM is from) } | null (never done)
 */
export function pickSource({ sessions, ex, date, today, step = 2.5, ignoreSlots = false, compare = false }) {
  const key = exerciseKey(ex?.name);
  const range = ex?.target?.repsMin != null ? ex.target : null;
  const past = [];
  for (const s of sessions ?? []) {
    if (s.date >= date || s.date > today) continue;
    const entries = (s.exercises ?? []).filter((e) => e.kind !== 'cardio' && exerciseKey(e.name) === key);
    if (!entries.length) continue;
    const working = entries.flatMap((e) => e.sets).filter(isCompleteSet);
    if (working.length) past.push({ s, entries, working });
  }
  if (!past.length) return null;
  past.sort((a, b) => (a.s.date < b.s.date ? 1 : a.s.date > b.s.date ? -1 : 0)); // newest first
  const out = (kind, p, entries = p.entries) => {
    const sets = entries.flatMap((e) => e.sets).filter(isLoggedSet);
    return { kind, date: p.s.date, type: p.s.type, sets, working: sets.filter(isCompleteSet) };
  };

  if (!compare && (ignoreSlots || !range)) return out('any', past[0]);
  if (ex.slot) {
    for (const p of past) {
      const mine = p.entries.filter((e) => e.slot === ex.slot);
      if (mine.some((e) => e.sets.some(isCompleteSet))) return out('slot', p, mine);
    }
  }
  const similar = range && past.find((p) => inRange(p.working.map((x) => x.reps), range));
  if (similar) return out('range', similar);
  if (compare) return null;
  const latest = past[0];
  const e1rm = Math.max(...latest.working.map((x) => epley(x.weight, x.reps)));
  const reps = range.repsMax ?? range.repsMin;
  const weight = estimateWeight(e1rm, reps, step);
  return weight == null ? out('any', latest) : { kind: 'estimate', weight, reps, e1rm: Math.round(e1rm * 100) / 100, from: latest.s.date };
}

/**
 * 1.21.1: "Volume +80 kg vs last time" for exercise `ex` ({ name, slot?, target }) in `session`: compared with the session
 * pickSource picks in compare mode (the same slot, then similar reps), never a heavy day with a light one. Nothing
 * comparable: last and delta are null, so no number is shown. The Volume PR (record, isPR) still looks at every session
 * of the exercise (stats.js volumeCompare), as before.
 * → volumeCompare's { volume, sets, record, isPR } with last: { volume, sets, date } | null, delta, source: 'slot' | 'range' | null
 */
export function volumeVsComparable(sessions, session, ex, today) {
  const key = exerciseKey(ex?.name);
  const c = volumeCompare(sessions, session, key, today);
  const src = pickSource({ sessions, ex, date: session.date, today, compare: true });
  const last = src ? { volume: exerciseVolume(key, src.working), sets: src.working.length, date: src.date } : null;
  return { ...c, last, delta: last && c.sets ? c.volume - last.volume : null, source: src?.kind ?? null };
}
