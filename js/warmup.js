// Warm-up: the first step of today's workout. Pure functions — no DOM, no IndexedDB. Tests in tests/warmup.test.js.
//
// The warm-up is not a set. It never goes into `exercises`, so set counts, volume, PRs, est. 1RM, the body map,
// consistency and stats can't see it. Its state is an optional field on that day's session record:
//   session.warmup = { done: boolean, startedAt: epoch ms | null }   (absent = never touched)
// It belongs to that day's workout, so a new day starts without one.
import { BREAK } from './types.js';

/** Display muscle groups (muscles.js GROUPS) → the joints a dynamic warm-up should move. */
const JOINTS_BY_GROUP = {
  Chest: ['Shoulders', 'Elbows'],
  Back: ['Shoulders', 'Upper back'],
  'Lower back': ['Lower back', 'Hips'],
  Shoulders: ['Shoulders'],
  Biceps: ['Elbows'],
  Triceps: ['Elbows', 'Shoulders'],
  Forearms: ['Wrists'],
  Abs: ['Lower back'],
  Quads: ['Knees', 'Hips'],
  Hamstrings: ['Hips', 'Knees'],
  Glutes: ['Hips'],
  Calves: ['Ankles'],
  'Adductors/Abductors': ['Hips'],
  Neck: ['Upper back'],
};
/** Head to toe, so the list reads in a natural order. */
const JOINT_ORDER = ['Shoulders', 'Upper back', 'Elbows', 'Wrists', 'Lower back', 'Hips', 'Knees', 'Ankles'];
const DRILL = {
  Shoulders: 'Arm circles',
  'Upper back': 'Thoracic rotations',
  Elbows: 'Elbow circles',
  Wrists: 'Wrist circles',
  'Lower back': 'Cat-cow',
  Hips: 'Leg swings',
  Knees: 'Bodyweight squats',
  Ankles: 'Ankle rocks',
};
/** Nothing known about today's muscles: a general set. */
const GENERAL_JOINTS = ['Shoulders', 'Hips', 'Knees'];

/** Shown on locked set controls (Settings → Workout → Require warm-up before logging). */
export const WARMUP_HINT = 'Finish warm-up first';

/** Ramp-up sets as [share of the working weight, reps]. */
const RAMP = [[0.4, 8], [0.6, 5]];

const round4 = (n) => Math.round(n * 10000) / 10000;
/** Round to the exercise's plate step (kg; a pound step is stored as its kg value, so lb users get whole steps). */
export const roundToStep = (kg, step) => (step > 0 ? round4(Math.round(kg / step) * step) : round4(kg));

/** Joints for today's lifts, head to toe. `lifts`: [{ groups: [display group] }]. */
export function jointsFor(lifts) {
  const set = new Set(lifts.flatMap((l) => (l.groups ?? []).flatMap((g) => JOINTS_BY_GROUP[g] ?? [])));
  const joints = JOINT_ORDER.filter((j) => set.has(j));
  return joints.length ? joints : GENERAL_JOINTS;
}

/**
 * Ramp-up sets for a working weight (kg), rounded to the plate step: 40% × 8, then 60% × 5. A set that rounds to
 * nothing, reaches the working weight or repeats the previous weight is left out. [] = no usable weight
 * (bodyweight, nothing entered yet), so the card says "light sets" without numbers.
 */
export function rampSets(weight, step) {
  if (!(weight > 0)) return [];
  const out = [];
  for (const [share, reps] of RAMP) {
    const w = roundToStep(weight * share, step);
    if (w <= 0 || w >= weight || out.some((s) => s.weight === w)) continue;
    out.push({ weight: w, reps });
  }
  return out;
}

/**
 * The warm-up checklist for today's lifts, in order: light cardio, mobility for today's joints, ramp-up sets of the
 * first lift. Works offline from the session alone.
 *   lifts: [{ name, groups: [primary display group], weight: kg | null (first working set), step: kg }] in workout
 *          order, cardio left out
 *   fmt:   kg → shown weight with its unit (the view passes units.js fmtWU)
 * → [{ id, title, detail }]
 */
export function buildWarmup(lifts = [], { fmt = (kg) => `${kg} kg` } = {}) {
  const list = Array.isArray(lifts) ? lifts.filter((l) => l && l.name) : [];
  const joints = jointsFor(list);
  const first = list[0] ?? null;
  const ramp = first ? rampSets(first.weight, first.step) : [];
  return [
    { id: 'cardio', title: '5 min light cardio', detail: 'Bike, rower or a brisk walk, at an easy pace.' },
    {
      id: 'mobility',
      title: `Mobility: ${joints.join(', ').toLowerCase()}`,
      detail: `${joints.map((j) => DRILL[j]).join(', ')}. 10 of each, controlled.`,
    },
    {
      id: 'ramp',
      title: first ? `Ramp-up sets: ${first.name}` : 'Ramp-up sets',
      detail: ramp.length
        ? `${ramp.map((s) => `${fmt(s.weight)} × ${s.reps}`).join(', then ')}. Lighter than your working sets.`
        : `1–2 light sets of ${first ? first.name : 'your first lift'} before your working sets.`,
    },
  ];
}

// ---------------------------------------------------------------------------
// State on the session record
// ---------------------------------------------------------------------------

/** A stored warm-up, cleaned; null when absent or unusable (the field is optional: no migration needed). */
export function normalizeWarmup(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return {
    done: raw.done === true,
    startedAt: Number.isFinite(raw.startedAt) && raw.startedAt > 0 ? raw.startedAt : null,
  };
}

/** The session's warm-up, or the untouched state. */
export const warmupOf = (session) => normalizeWarmup(session?.warmup) ?? { done: false, startedAt: null };

const isLift = (ex) => ex?.kind !== 'cardio';

/** Shown on today's live workout only, when it has at least one lift (never past, future or rest days). */
export function showsWarmup(session, when) {
  return when === 'today' && !!session && session.type !== BREAK && (session.exercises ?? []).some(isLift);
}

/**
 * Start: the warm-up and the workout timer start now, unless they're already running. Returns the fields to set
 * on the session (the timer is the session's own startedAt, so elapsed time includes the warm-up).
 */
export function startWarmup(session, now) {
  const w = warmupOf(session);
  return { warmup: { done: w.done, startedAt: w.startedAt ?? now }, startedAt: session.startedAt ?? now };
}

/** Tick or untick. Ticking without Start also starts both clocks; unticking never stops them or touches sets. */
export function setWarmupDone(session, done, now) {
  const w = warmupOf(session);
  return {
    warmup: { done: !!done, startedAt: w.startedAt ?? (done ? now : null) },
    startedAt: session.startedAt ?? (done ? now : null),
  };
}

/**
 * "Require warm-up before logging": set controls stay off until the warm-up is ticked. Today's live workout only.
 * A workout that already has ticked sets and has never touched the warm-up (imported, or logged before the setting
 * was switched on) is left alone, so the setting never locks you out mid-workout.
 */
export function warmupLocks(session, when, settings) {
  if (settings?.requireWarmup !== true || !showsWarmup(session, when)) return false;
  if (warmupOf(session).done) return false;
  const touched = normalizeWarmup(session.warmup) != null;
  const ticked = session.exercises.some((e) => isLift(e) && e.sets.some((s) => s.done));
  return touched || !ticked;
}
