// Warm-up: the first step of today's workout. Pure functions — no DOM, no IndexedDB. Tests in tests/warmup.test.js.
//
// The warm-up is not a set. It never goes into `exercises`, so set counts, volume, PRs, est. 1RM, the body map,
// consistency and stats can't see it. Its state is an optional field on that day's session record:
//   session.warmup = { done: boolean, startedAt: epoch ms | null }   (absent = never touched)
//   1.18 adds optional fields, each written only when it has a value (older records need no migration):
//     endedAt: epoch ms (set when ticked, or typed),  manual: true (a time was typed in),  pos: n (cards above it)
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

/** A cardio-only day: easy pace first, then the joints that cardio loads. */
const CARDIO_JOINTS = ['Hips', 'Knees', 'Ankles'];

/**
 * The warm-up checklist for today's workout, in order: light cardio, mobility for today's joints, then ramp-up sets
 * of the first lift (or, on a cardio-only day, a gradual build to working pace). Works offline from the session alone.
 *   lifts:  [{ name, groups: [primary display group], weight: kg | null (first working set), step: kg }] in workout
 *           order, cardio left out
 *   cardio: names of today's cardio entries (used only when there are no lifts)
 *   fmt:    kg → shown weight with its unit (the view passes units.js fmtWU)
 * → [{ id, title, detail }]
 */
export function buildWarmup(lifts = [], { fmt = (kg) => `${kg} kg`, cardio = [] } = {}) {
  const list = Array.isArray(lifts) ? lifts.filter((l) => l && l.name) : [];
  const cardioOnly = !list.length && Array.isArray(cardio) && cardio.length > 0;
  const joints = cardioOnly ? CARDIO_JOINTS : jointsFor(list);
  const first = list[0] ?? null;
  const ramp = first ? rampSets(first.weight, first.step) : [];
  const mobility = {
    id: 'mobility',
    title: `Mobility: ${joints.join(', ').toLowerCase()}`,
    detail: `${joints.map((j) => DRILL[j]).join(', ')}. 10 of each, controlled.`,
  };
  if (cardioOnly) {
    return [
      { id: 'cardio', title: '5 min light cardio', detail: `Start your ${cardio[0]} at an easy pace you could talk at.` },
      mobility,
      { id: 'build', title: 'Build up gradually', detail: 'Over the next 3 to 5 minutes, ease up to your working pace.' },
    ];
  }
  return [
    { id: 'cardio', title: '5 min light cardio', detail: 'Bike, rower or a brisk walk, at an easy pace.' },
    mobility,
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

const okTime = (n) => Number.isFinite(n) && n > 0;

/**
 * A stored warm-up, cleaned; null when absent or unusable (the field is optional: no migration needed).
 * Always { done, startedAt }; endedAt, manual and pos only when set, so a 1.17 record reads back unchanged.
 */
export function normalizeWarmup(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const startedAt = okTime(raw.startedAt) ? raw.startedAt : null;
  const endedAt = okTime(raw.endedAt) && (startedAt == null || raw.endedAt >= startedAt) ? raw.endedAt : null;
  const pos = Number.isInteger(raw.pos) && raw.pos > 0 && raw.pos <= 200 ? raw.pos : 0;
  return {
    done: raw.done === true,
    startedAt,
    ...(endedAt != null ? { endedAt } : {}),
    ...(raw.manual === true ? { manual: true } : {}),
    ...(pos ? { pos } : {}),
  };
}

/** The session's warm-up, or the untouched state. */
export const warmupOf = (session) => normalizeWarmup(session?.warmup) ?? { done: false, startedAt: null };

const isLift = (ex) => ex?.kind !== 'cardio';

/** Started, ticked or given a time: the warm-up was used (a moved card alone doesn't count). */
const touched = (w) => !!w && (w.done || w.startedAt != null || w.endedAt != null);

/**
 * Where the card shows (1.18.1): every day that has a workout, past, today or planned. A rest day only when it has
 * exercises or cardio anyway. (The live Start and tick run the clock on today only; see the actions below.)
 */
export function showsWarmup(session) {
  if (!session) return false;
  return session.type !== BREAK || (session.exercises ?? []).length > 0;
}

// ---------------------------------------------------------------------------
// The card's state machine (1.18.1). One Start button and the tick; no separate End or Skip.
//   idle    → never started.            Today: Start runs it; the tick asks for the times (after the fact).
//   running → started, not ended.       Today: the tick ends it (end time now). The workout clock keeps going.
//   ended   → ticked / end time given.  The tick unticks it (the times stay editable).
// On any other day (past or planned) both Start and the tick open the times editor for that day's date.
// ---------------------------------------------------------------------------

/** 'idle' | 'running' | 'ended' */
export function warmupState(session) {
  const w = warmupOf(session);
  if (w.done) return 'ended';
  return w.startedAt != null ? 'running' : 'idle';
}

/** What Start does: 'start' (today: start now) or 'edit' (open the times editor). */
export const startAction = (session, when) => (when === 'today' ? 'start' : 'edit');

/** What the tick does: 'end' (today, running: end now), 'untick' (ended), or 'edit' (open the times editor). */
export function tickAction(session, when) {
  const state = warmupState(session);
  if (state === 'ended') return 'untick';
  return when === 'today' && state === 'running' ? 'end' : 'edit';
}

const MIN = 60000;
/**
 * The times editor's starting values (epoch ms). Saved times first. Otherwise, today (ticked without Start):
 * End = now, Start = the workout start (first ticked set) or 5 minutes earlier. Any other day: Start = the workout
 * start on that day or 07:00, End = Start + 5 minutes. → { startedAt, endedAt }
 */
export function editorDefaults(session, date, when, now) {
  const w = warmupOf(session);
  // A time on that very date (the same hh:mm on `date` lands on the same minute).
  const onDay = (ms) => okTime(ms) && timeOnDate(date, hhmm(ms)) === Math.floor(ms / MIN) * MIN;
  if (when === 'today') {
    const endedAt = w.endedAt ?? now;
    const startedAt = w.startedAt ?? (onDay(session?.startedAt) && session.startedAt <= endedAt ? session.startedAt : endedAt - 5 * MIN);
    return { startedAt, endedAt };
  }
  const startedAt = w.startedAt ?? (onDay(session?.startedAt) ? session.startedAt : timeOnDate(date, '07:00'));
  return { startedAt, endedAt: w.endedAt ?? startedAt + 5 * MIN };
}

/** Keep the card's other fields (times typed in, position) when only some change. */
const patchWarmup = (session, fields) => {
  const next = { ...warmupOf(session), ...fields };
  for (const k of ['endedAt', 'manual', 'pos']) if (next[k] == null || next[k] === false || next[k] === 0) delete next[k];
  return next;
};

/**
 * Start: the warm-up and the workout timer start now, unless they're already running. Returns the fields to set
 * on the session (the timer is the session's own startedAt, so elapsed time includes the warm-up).
 */
export function startWarmup(session, now) {
  const w = warmupOf(session);
  return { warmup: patchWarmup(session, { startedAt: w.startedAt ?? now }), startedAt: session.startedAt ?? now };
}

/**
 * Tick or untick. Ticking sets the end time (and starts both clocks if Start was skipped); unticking clears the end
 * time but never stops the workout timer or touches a set.
 */
export function setWarmupDone(session, done, now) {
  const w = warmupOf(session);
  // now = null: an earlier day. Only the mark changes; its times stay as typed (never "now").
  if (now == null) return { warmup: patchWarmup(session, { done: !!done }) };
  const startedAt = w.startedAt ?? (done ? Math.min(now, w.endedAt ?? now) : null);
  return {
    warmup: patchWarmup(session, { done: !!done, startedAt, endedAt: done ? w.endedAt ?? now : null }),
    startedAt: session.startedAt ?? (done ? now : null),
  };
}

// ---------------------------------------------------------------------------
// Times: shown as hh:mm, editable (also after the fact)
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');
/** epoch ms → "09:05" (24-hour, local), or '' for none. */
export const hhmm = (ms) => (okTime(ms) ? `${pad(new Date(ms).getHours())}:${pad(new Date(ms).getMinutes())}` : '');

/** "09:05" on the session's date ('YYYY-MM-DD') → epoch ms (local), or null for '' or anything malformed. */
export function timeOnDate(date, text) {
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(text ?? '').trim());
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  if (!t || !d) return null;
  return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2])).getTime();
}

/**
 * Typed times → the problem to show, or null when they're fine. Both optional, but an end needs a start; the end
 * can't be before the start, and neither can be later than `now` (pass Infinity for a planned day).
 */
export function checkWarmupTimes(startedAt, endedAt, now = Infinity) {
  if (endedAt != null && startedAt == null) return 'Add the start time too.';
  if (startedAt != null && startedAt > now) return 'The start time hasn’t happened yet.';
  if (endedAt != null && endedAt > now) return 'The end time hasn’t happened yet.';
  if (endedAt != null && endedAt < startedAt) return 'The end time is before the start time.';
  return null;
}

/**
 * Times typed in (or cleared). An end time means the warm-up is done; clearing it makes it not done.
 * The workout clock follows the warm-up start: it moves with it when the clock came from the warm-up (or never ran),
 * and an earlier warm-up start always moves it earlier. A later one never cuts off a set ticked before it.
 */
export function setWarmupTimes(session, startedAt, endedAt) {
  const w = warmupOf(session);
  const clock = session?.startedAt ?? null;
  const follows = clock == null || clock === w.startedAt;
  const workoutStart = startedAt == null ? (follows ? null : clock) : follows || startedAt < clock ? startedAt : clock;
  return {
    warmup: patchWarmup(session, { startedAt, endedAt, done: endedAt != null, manual: true }),
    startedAt: workoutStart,
  };
}

/** Warm-up length in ms: start to end, or start to now while it runs; null before it starts. */
export function warmupDuration(session, now) {
  const w = warmupOf(session);
  if (w.startedAt == null) return null;
  if (w.endedAt != null) return w.endedAt - w.startedAt;
  return w.done ? null : Math.max(0, now - w.startedAt);
}

/**
 * When the workout's total time starts: the earlier of the warm-up start and the workout clock (Start, or the first
 * ticked set when the warm-up was never started). null = not started.
 */
export function workoutStartedAt(session) {
  const w = normalizeWarmup(session?.warmup);
  const times = [w?.startedAt, session?.startedAt].filter(okTime);
  return times.length ? Math.min(...times) : null;
}

/** Longer than this isn't a real workout total (e.g. an earlier day "finished" days later): not shown. */
export const MAX_WORKOUT_MS = 24 * 60 * MIN;

/**
 * Total workout time in ms, warm-up included, to the finish or to now. Ending the warm-up never stops it.
 * null when it never started, or when the span is impossible (negative or over a day).
 */
export function workoutElapsed(session, now) {
  const start = workoutStartedAt(session);
  if (start == null) return null;
  const ms = (session.finishedAt ?? now) - start;
  return ms >= 0 && ms <= MAX_WORKOUT_MS ? ms : null;
}

// ---------------------------------------------------------------------------
// Position: the card sits among the exercises (first by default) and moves like one (reorder, plan.js)
// ---------------------------------------------------------------------------

/** How many exercises sit above the warm-up card, within 0…exercises.length. */
export const warmupPos = (session) => Math.min(warmupOf(session).pos ?? 0, session?.exercises?.length ?? 0);

/** The fields to set for a new position. */
export const setWarmupPos = (session, pos) => ({ warmup: patchWarmup(session, { pos: Math.max(0, pos) }) });

/**
 * "Require warm-up before logging": set controls stay off until the warm-up is ticked. Today's live workout only.
 * A workout that already has ticked sets and has never touched the warm-up (imported, or logged before the setting
 * was switched on) is left alone, so the setting never locks you out mid-workout.
 */
export function warmupLocks(session, when, settings) {
  if (settings?.requireWarmup !== true || when !== 'today' || !showsWarmup(session, when)) return false;
  const w = normalizeWarmup(session.warmup);
  if (w?.done) return false;
  const ticked = session.exercises.some((e) => isLift(e) && e.sets.some((s) => s.done));
  return touched(w) || !ticked;
}
