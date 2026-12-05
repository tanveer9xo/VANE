// Rest times (1.19): by exercise type (compound or isolation), heavy sets, and a separate rest between exercises.
// Pure functions — no DOM, no storage. Tests in tests/rest.test.js.
//
//   between sets:      the exercise's own rest if set; otherwise Compound 2:30 / Isolation 1:15,
//                      plus 30 s when the set just done, or the next one, is heavy (5 reps or fewer)
//   between exercises: after an exercise's last set, before the next one: 1:30
// All four defaults are settings (Settings → Rest timer).
//
// 1.19.2: rest you set is remembered for the exercise (its catalog record: `restSeconds` between sets, `restNext`
// before the next exercise; library.js), so it applies in every later workout and on every day. Which rest wins:
//   1. this workout only ("Remember for next time" off): ex.restOnce / ex.restNextOnce on that day's exercise
//   2. saved for the exercise
//   3. a rest the day already had (a template's rest, or one set on that day before 1.19.2)
//   4. the defaults (and only these get the heavy-set extra)

export const MECHANICS = ['compound', 'isolation'];
export const MECHANIC_LABEL = { compound: 'Compound', isolation: 'Isolation' };

/** Rest defaults in seconds (settings fields; absent = these). */
export const REST_DEFAULTS = { restCompound: 150, restIsolation: 75, restHeavyBonus: 30, restBetweenExercises: 90 };
export const HEAVY_REPS = 5;

const inRange = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
/** A rest you can set or save: 0:10 to 15:00, whole seconds. */
export const REST_MIN = 10;
export const REST_MAX = 900;
export const isRest = (v) => inRange(v, REST_MIN, REST_MAX);
/** The rest settings, each valid or its default. */
export function restSettings(settings = {}) {
  return {
    restCompound: inRange(settings.restCompound, 10, 900) ? settings.restCompound : REST_DEFAULTS.restCompound,
    restIsolation: inRange(settings.restIsolation, 10, 900) ? settings.restIsolation : REST_DEFAULTS.restIsolation,
    restHeavyBonus: inRange(settings.restHeavyBonus, 0, 300) ? settings.restHeavyBonus : REST_DEFAULTS.restHeavyBonus,
    restBetweenExercises: inRange(settings.restBetweenExercises, 10, 900) ? settings.restBetweenExercises : REST_DEFAULTS.restBetweenExercises,
  };
}

// ---------------------------------------------------------------------------
// Compound or isolation
// ---------------------------------------------------------------------------
// The bundled library (free-exercise-db, trimmed) has no compound/isolation field, so it's worked out:
//   1. a field on the entry ("mechanic", e.g. the supplement list's own entries), or your choice for the exercise
//   2. the movement in the name: one joint ("curl", "raise", "extension", …) or several ("press", "row", "squat", …)
//   3. powerlifting, olympic and strongman lifts are compound
//   4. the muscles: 3 or more primary and secondary muscles = several joints = compound; fewer = isolation

const ISOLATION_WORDS = /\b(curls?|raises?|fl(y|ye|yes|ies)|extensions?|kickbacks?|pushdowns?|crunch(es)?|shrugs?|crossovers?|calf|calves|pullovers?|skull ?crushers?|wrist|pec deck|butterfly|abduct\w*|adduct\w*)\b/i;
const COMPOUND_WORDS = /\b(press(es)?|squats?|deadlifts?|rows?|pull-? ?ups?|pullups?|chin-? ?ups?|chinups?|dips?|lunges?|clean|snatch|jerk|thrusts?|push-? ?ups?|pushups?|step-? ?ups?|good mornings?|swings?|carry|farmer'?s walk|rack pulls?|pulldowns?)\b/i;
const STRENGTH_SPORTS = ['powerlifting', 'olympic weightlifting', 'strongman'];

/** From a name and its muscles alone (steps 2 to 4). */
export function guessMechanic({ name = '', category = null, muscles = 0 } = {}) {
  if (ISOLATION_WORDS.test(name)) return 'isolation';
  if (COMPOUND_WORDS.test(name)) return 'compound';
  if (STRENGTH_SPORTS.includes(category)) return 'compound';
  return muscles >= 3 ? 'compound' : 'isolation';
}

export const isMechanic = (m) => MECHANICS.includes(m);

/**
 * Compound or isolation for an exercise you log.
 *   record: its catalog record ({ name, mechanic?, primary, secondary }) or null
 *   entry:  its library entry ({ name, mechanic?, primaryMuscles, secondaryMuscles, category }) or null
 *   name:   the name you log (used when there's nothing else)
 */
export function mechanicOf({ record = null, entry = null, name = '' } = {}) {
  if (isMechanic(record?.mechanic)) return record.mechanic;
  if (isMechanic(entry?.mechanic)) return entry.mechanic;
  if (entry) {
    const muscles = new Set([...(entry.primaryMuscles ?? []), ...(entry.secondaryMuscles ?? [])]).size;
    return guessMechanic({ name: `${name} ${entry.name}`, category: entry.category, muscles });
  }
  const groups = new Set([...(record?.primary ?? []), ...(record?.secondary ?? [])]).size;
  return guessMechanic({ name: record?.name ?? name, muscles: groups >= 2 ? 3 : groups });
}

// ---------------------------------------------------------------------------
// How long to rest
// ---------------------------------------------------------------------------

/** A heavy set: a working set with 5 reps or fewer (logged, or planned for the next set). */
export const isHeavy = (set) => !!set && set.type !== 'warmup' && set.reps > 0 && set.reps <= HEAVY_REPS;

/**
 * The exercise's own rest between sets, or null for the defaults. `saved`: its remembered rest ({ restSeconds,
 * restNext } from the catalog record) or null. → { seconds, source: 'once' | 'saved' | 'day' } | null
 */
export function ownRest(ex, saved = null) {
  if (ex?.restOnce === true) return isRest(ex.restSeconds) ? { seconds: ex.restSeconds, source: 'once' } : null; // once: a time, or the defaults
  if (isRest(saved?.restSeconds)) return { seconds: saved.restSeconds, source: 'saved' };
  if (ex?.restSeconds != null) return { seconds: ex.restSeconds, source: 'day' };
  return null;
}

/** The exercise's rest between sets before any heavy-set extra: its own (once, saved, the day's) or the type's default. */
export function baseRest(ex, mechanic, settings, saved = null) {
  const own = ownRest(ex, saved);
  if (own) return own.seconds;
  const s = restSettings(settings);
  return mechanic === 'compound' ? s.restCompound : s.restIsolation;
}

/** Rest after `done`, before `next` (same exercise). The exercise's own rest wins outright (no heavy extra). */
export function restBetweenSets(ex, mechanic, settings, done, next, saved = null) {
  const own = ownRest(ex, saved);
  if (own) return own.seconds;
  const extra = isHeavy(done) || isHeavy(next) ? restSettings(settings).restHeavyBonus : 0;
  return baseRest(ex, mechanic, settings) + extra;
}

/** The rest after this exercise's last set, before the next exercise: once, saved, else the Settings default. */
export function restBeforeNext(ex, settings, saved = null) {
  if (ex?.restNextOnce === true) return isRest(ex.restNext) ? ex.restNext : restSettings(settings).restBetweenExercises;
  if (isRest(saved?.restNext)) return saved.restNext;
  return restSettings(settings).restBetweenExercises;
}

/**
 * The fields to set when you choose a rest in the exercise's menu. `kind`: 'sets' | 'next'; `seconds`: a rest, or
 * null for the default; `remember`: save it for the exercise (true) or for this workout only (false).
 * → { day: fields for that day's exercise, saved: fields for the catalog record, or null to leave it alone }
 * Remembering clears the day's own value, so the day follows what's saved (a reset later applies to it too).
 */
export function chooseRest(kind, seconds, remember) {
  const v = isRest(seconds) ? seconds : null;
  if (kind === 'next') {
    return remember ? { day: { restNext: null, restNextOnce: false }, saved: { restNext: v } } : { day: { restNext: v, restNextOnce: true }, saved: null };
  }
  return remember ? { day: { restSeconds: null, restOnce: false }, saved: { restSeconds: v } } : { day: { restSeconds: v, restOnce: true }, saved: null };
}

/** "2:00 between sets, 1:30 before next exercise" for what's saved, or '' when nothing is. */
export function savedRestText(saved, fmt) {
  const parts = [
    isRest(saved?.restSeconds) ? `${fmt(saved.restSeconds)} between sets` : null,
    isRest(saved?.restNext) ? `${fmt(saved.restNext)} before next exercise` : null,
  ].filter(Boolean);
  return parts.join(', ');
}

/**
 * What to do after ticking set `i` of exercise `ex` in a workout:
 *   { kind: 'set', seconds, setIndex, setNo, setCount }    another set of this exercise is open
 *   { kind: 'exercise', seconds, next }                    this one is done; `next` is the next open exercise
 *   { kind: 'none' }                                       nothing is left: no rest
 * `isDone(ex)` says whether an exercise is finished (cardio by its Done mark).
 */
export function restAfter({ exercises, ex, i, mechanic, settings, isDone, saved = null }) {
  const sets = ex.sets ?? [];
  const after = sets.findIndex((s, j) => j > i && !s.done);
  const j = after >= 0 ? after : sets.findIndex((s) => !s.done);
  if (j >= 0) {
    return {
      kind: 'set', seconds: restBetweenSets(ex, mechanic, settings, sets[i], sets[j], saved),
      setIndex: j, setNo: j + 1, setCount: sets.length,
    };
  }
  const k = exercises.indexOf(ex);
  const next = [...exercises.slice(k + 1), ...exercises.slice(0, Math.max(0, k))].find((e) => e !== ex && !isDone(e));
  if (!next) return { kind: 'none' };
  return { kind: 'exercise', seconds: restBeforeNext(ex, settings, saved), next };
}

/** A typed rest, "2:30" or "150" (seconds), → seconds, or null. Range checks are the caller's (restSettings). */
export function parseRestInput(text) {
  const s = String(text ?? '').trim();
  let m = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d{1,3})$/.exec(s);
  return m ? Number(m[1]) : null;
}
