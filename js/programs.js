// Programs (1.20): a 4-week top-set + back-off progression per lift. Pure functions — no DOM, no IndexedDB.
// Tests in tests/programs.test.js. Only Conventional Deadlift ships; squat and bench are one LIFTS entry each.
//
// Stored (optional, in settings → backups): settings.programs = { [liftId]: { e1rm: kg, drop: 0.15 | 0.1, week: 0…4,
// savedOn: 'YYYY-MM-DD' } }. week = the last week used on a day (0 = none yet). Absent = never opened: nothing to migrate.
// "Follow this program" (1.20.1) adds its own optional fields: follow.js.
// Sets it writes are ordinary working sets with an optional label ('top' | 'backoff'; model.js), so PRs, Volume PR,
// the body map and next-set targets count them. Ramp-up sets stay in the warm-up card.
import { exerciseKey, cleanNote, newSession } from './model.js';
import { epley, isCompleteSet } from './stats.js';
import { addDays } from './dates.js';
import { liftById, DEFAULT_E1RM, E1RM_MIN, E1RM_MAX, STALE_DAYS, STALE_FACTOR } from './programdata.js';

export { LIFTS, liftById, DROPS, DEFAULT_DROP, E1RM_MIN, E1RM_MAX, DEFAULT_E1RM, STALE_DAYS, STALE_FACTOR, normalizePrograms } from './programdata.js';

import { KG_PER_LB } from './units.js';
import { exercisesFromTemplate, plannedExercise, templateItemFor } from './plan.js';

/** Does an exercise name belong to this lift? */
export const isLiftExercise = (lift, name) => lift.names.includes(exerciseKey(name));

/** The plate step the loads round to, in the shown unit: 2.5 kg, or 5 lb. */
export const plateStep = (unit) => (unit === 'lb' ? 5 : 2.5);
const toUnit = (kg, unit) => (unit === 'lb' ? kg / KG_PER_LB : kg);
const toKg = (v, unit) => (unit === 'lb' ? Math.round(v * KG_PER_LB * 10000) / 10000 : v);
const r4 = (n) => Math.round(n * 10000) / 10000;
/** Round a shown value to the nearest plate step (the tiny epsilon keeps 132.79999… from drifting). */
export const roundToPlate = (v, unit) => { const st = plateStep(unit); return r4(Math.round(v / st + 1e-9) * st); };
export const clampE1rm = (kg) => Math.min(E1RM_MAX, Math.max(E1RM_MIN, kg));
/** One plate step up or down from a shown value: the next step on the grid (352.7 lb → 355 / 350; 160 → 162.5 / 157.5). */
export function stepShown(v, dir, unit) {
  const st = plateStep(unit);
  const k = v / st;
  return r4((dir > 0 ? Math.floor(k + 1e-3) + 1 : Math.ceil(k - 1e-3) - 1) * st); // 1e-3: kg is stored to 4 decimals
}

/**
 * The 4 weeks for an e1RM (kg) and drop, in the shown unit. Top = e1RM × percent, rounded to the plate step;
 * back-off = top × (1 − drop), rounded the same way (every week, the deload too). Tonnage = top × reps + back-off ×
 * sets × reps, working sets only, from the rounded shown loads. Each load also comes back in kg (what's stored).
 * → { weeks: [{ ...week, top: { shown, kg, reps }, back: { shown, kg, sets, reps }, tonnage }], total }
 */
export function prescription(lift, e1rmKg, drop, unit = 'kg') {
  const e1 = toUnit(e1rmKg, unit);
  const weeks = lift.weeks.map((w) => {
    const top = roundToPlate((e1 * w.pct) / 100, unit);
    const back = roundToPlate(top * (1 - drop), unit);
    return {
      ...w,
      top: { shown: top, kg: toKg(top, unit), reps: w.topReps },
      back: { shown: back, kg: toKg(back, unit), sets: w.backSets, reps: w.backReps },
      tonnage: r4(top * w.topReps + back * w.backSets * w.backReps),
    };
  });
  return { weeks, total: r4(weeks.reduce((n, w) => n + w.tonnage, 0)) };
}

/** Calibrate: e1RM = weight × (1 + reps / 30), from one set at RPE 7–8. null for a weight or reps it can't use. */
export function calibrate(weightKg, reps) {
  if (!(weightKg > 0) || !Number.isInteger(reps) || reps < 1 || reps > 12) return null;
  return r4(weightKg * (1 + reps / 30));
}

/** The best Epley e1RM in these logged working sets of the lift, on or before `today`: { e1rm, weight, reps, date } or null. */
function bestOf(sessions, lift, today, from = null) {
  let best = null;
  for (const s of sessions) {
    if (s.date > today || (from && s.date < from)) continue;
    for (const ex of s.exercises) {
      if (ex.kind === 'cardio' || !isLiftExercise(lift, ex.name)) continue;
      for (const set of ex.sets) {
        if (!isCompleteSet(set)) continue;
        const e = epley(set.weight, set.reps);
        if (e > 0 && (!best || e > best.e1rm + 1e-9 || (Math.abs(e - best.e1rm) < 1e-9 && s.date > best.date))) {
          best = { e1rm: e, weight: set.weight, reps: set.reps, date: s.date };
        }
      }
    }
  }
  return best;
}

/**
 * Where the e1RM field starts. Never a stale value without saying so:
 *   recent: the best Epley e1RM from logged working sets in the last 8 weeks (on or after today − 56 days)
 *   stale:  nothing in the last 8 weeks, an older best → 90% of it, with a note to calibrate
 *   none:   nothing logged → 100 kg
 * → { kind, e1rm (kg, clamped to 40–400), best }
 */
export function e1rmPrefill(sessions, lift, today) {
  const from = addDays(today, -STALE_DAYS);
  const recent = bestOf(sessions, lift, today, from);
  if (recent) return { kind: 'recent', e1rm: clampE1rm(r4(recent.e1rm)), best: recent };
  const older = bestOf(sessions, lift, today);
  if (older) return { kind: 'stale', e1rm: clampE1rm(r4(older.e1rm * STALE_FACTOR)), best: older };
  return { kind: 'none', e1rm: DEFAULT_E1RM, best: null };
}

/** A saved e1RM older than 8 weeks is shown with a note too (it's kept, never replaced silently). */
export const isStaleSave = (saved, today) => !!saved?.savedOn && saved.savedOn < addDays(today, -STALE_DAYS);

/** The planner's line on the exercise note: "Week 1 Base · top set 1 × 3 at 83%, RPE 7.5". */
export const noteLine = (lift, w) => `${lift.name} week ${w.n} ${w.phase} · top set 1 × ${w.topReps} at ${w.pct}%, RPE ${w.rpe.toFixed(1)}`;
const isNoteLine = (lift, line) => line.startsWith(`${lift.name} week `);

/** The note with the planner's line first; your own lines stay (an older planner line is replaced). */
export function withNoteLine(note, lift, w) {
  const mine = String(note ?? '').split('\n').filter((l) => l.trim() && !isNoteLine(lift, l));
  return cleanNote([noteLine(lift, w), ...mine].join('\n'));
}

/** The note without the planner's line. */
export const withoutNoteLine = (note, lift) => String(note ?? '').split('\n').filter((l) => !isNoteLine(lift, l)).join('\n');

/** The sets for a week: 1 top set, then the back-off sets. Planned (not done), working, labelled. */
export const weekSets = (w) => [
  { weight: w.top.kg, reps: w.top.reps, done: false, type: 'working', label: 'top' },
  ...Array.from({ length: w.back.sets }, () => ({ weight: w.back.kg, reps: w.back.reps, done: false, type: 'working', label: 'backoff' })),
];

/**
 * "Use this week" on a day, with the existing mechanisms: the day's session (or, for a day with nothing saved, a
 * new one from its weekly plan and template, exactly as the Day screen builds it), its Deadlift (added from the
 * template item if the day has none) gets the week's sets and the RPE line on its note.
 * Refuses (returns { error }) when that Deadlift already has ticked sets, so nothing logged is overwritten.
 * → { session, exercise, added } | { error }
 */
export function applyWeek({ lift, week, date, existing, scheduled, isTraining, settings, templates, sessions, today }) {
  const session = existing ? structuredClone(existing)
    : isTraining ? { ...newSession(date, settings, scheduled), exercises: exercisesFromTemplate(scheduled, templates, sessions, date, today) }
      : newSession(date, settings, null);
  let ex = session.exercises.find((e) => e.kind !== 'cardio' && isLiftExercise(lift, e.name));
  if (ex?.sets.some((s) => s.done)) return { error: 'logged' };
  const added = !ex;
  if (!ex) {
    ex = plannedExercise(lift.exercise, templateItemFor(session.type, lift.exercise, templates), sessions, date, today);
    session.exercises.push(ex);
  }
  ex.sets = weekSets(week);
  ex.note = withNoteLine(ex.note, lift, week);
  delete ex.program; // placed by hand: no longer the followed week (follow.js)
  return { session, exercise: ex, added };
}
