// Progressive-overload hints. Pure and deliberately simple — tune the rules here.
//
// Input: the *working* sets from the last logged session of an exercise (warm-ups are already
// excluded by the caller), the exercise's rep range and weight step.
//
// Rules, checked in this order:
//   1. INCREASE — every working set reached the top of the rep range
//                 → "Try +2.5 kg": heaviest weight + step, at the bottom of the range.
//   2. REPEAT   — 2 or more working sets fell short of the bottom of the range
//                 → "Repeat 35 kg" (or drop one step if MOST sets missed — see DROP_IF_MISSED_SHARE).
//   3. ADD REP  — anything else → "Aim for +1 rep" at the same weight (capped at the top of the range).
//
// A hint is only a suggestion: the UI shows it with an "Apply" button and never changes numbers on its own.

/** Rule 2 needs at least this many sets below the range. */
export const MISSED_SETS_FOR_REPEAT = 2;

/** If at least this share of working sets missed the range, suggest a small drop instead of a repeat. */
export const DROP_IF_MISSED_SHARE = 0.75;

const kgFmt = (n) => String(Number(n.toFixed(2)));

/**
 * @param {{weight:number, reps:number}[]} lastWorking  last session's done working sets
 * @param {{repsMin:number|null, repsMax:number|null}|null} range
 * @param {number} step  weight step in kg
 * @param {{ fmt?: (kg:number)=>string, unit?: string, goalNote?: (kind:string)=>string|null }} [opts]
 *   fmt/unit show weights in the profile's units (stored values stay kg); goalNote adds the goal's sentence.
 * @returns {null | { kind: 'increase'|'repeat'|'drop'|'rep', text: string, reason: string, weight: number, reps: number[] }}
 *   `weight` and `reps` (one per planned working set, by position) are what "Apply" fills in.
 */
export function suggest(lastWorking, range, step, opts = {}) {
  const hint = rule(lastWorking, range, step, opts.fmt ?? kgFmt, opts.unit ?? 'kg');
  const note = hint && opts.goalNote?.(hint.kind);
  return hint && note ? { ...hint, reason: `${hint.reason} ${note}` } : hint;
}

function rule(lastWorking, range, step, fmt, unit) {
  const sets = (lastWorking ?? []).filter((s) => s.weight > 0 && s.reps > 0);
  if (!sets.length || !range || range.repsMin == null) return null;
  const { repsMin, repsMax } = range;
  const top = Math.max(...sets.map((s) => s.weight));
  const lastTime = `Last time: ${sets.map((s) => s.reps).join(', ')} reps.`;

  // 1. Every working set hit the top of the range → add weight, reset reps to the bottom.
  if (sets.every((s) => s.reps >= repsMax)) {
    const weight = top + step;
    return {
      kind: 'increase',
      text: `Try +${fmt(step)} ${unit}: ${fmt(weight)} × ${repsMin}`,
      reason: lastTime,
      weight,
      reps: sets.map(() => repsMin),
    };
  }

  // 2. Missed the bottom of the range on 2+ sets → hold (or drop if most sets missed).
  const missed = sets.filter((s) => s.reps < repsMin).length;
  if (missed >= MISSED_SETS_FOR_REPEAT) {
    if (missed / sets.length >= DROP_IF_MISSED_SHARE && top - step > 0) {
      const weight = top - step;
      return {
        kind: 'drop', text: `Drop to ${fmt(weight)} ${unit} × ${repsMin}`, reason: lastTime,
        weight, reps: sets.map(() => repsMin),
      };
    }
    return {
      kind: 'repeat', text: `Repeat ${fmt(top)} ${unit} and aim for ${repsMin}+ reps`, reason: lastTime,
      weight: top, reps: sets.map(() => repsMin),
    };
  }

  // 3. Otherwise → one more rep per set at the same weight.
  const reps = sets.map((s) => Math.min(repsMax, s.reps + 1));
  return { kind: 'rep', text: `Aim for +1 rep at ${fmt(top)} ${unit}`, reason: lastTime, weight: top, reps };
}

// ---------------------------------------------------------------------------
// Next-set targets (1.18): "Target 20 × 8" on each working set while logging. Suggestions only: never written into
// a set. Each set is compared with the same working set last time (by position; extra sets use the last one),
// following the rules above:
//   INCREASE (every set hit the top of the range) → that set's weight + step, at the bottom of the range
//   DROP (most sets missed the range)            → that set's weight − step, at the bottom of the range
//   otherwise                                     → same weight, one rep more than last time (up to the top)
// After a set is ticked, the next one follows what you just did: met or beaten → its own target; fell short →
// keep that weight and aim for at least the reps you got.
// ---------------------------------------------------------------------------

const r4 = (n) => Math.round(n * 10000) / 10000;
const EPS = 1e-9;
const isWorking = (s) => s?.type !== 'warmup';

/** The plan for working set k (0-based) from last time's working sets. null = nothing to go on. */
function baseTarget(lastWorking, k, kind, range, step) {
  const src = lastWorking[k] ?? lastWorking.at(-1);
  if (!src || !(src.reps > 0) || src.weight == null) return null;
  const cap = range?.repsMax ?? Infinity;
  const oneMore = Math.max(1, Math.min(src.reps + 1, Math.max(cap, src.reps)));
  if (src.weight > 0 && kind === 'increase') return { weight: r4(src.weight + step), reps: range.repsMin };
  if (src.weight > 0 && kind === 'drop' && src.weight - step > 0) return { weight: r4(src.weight - step), reps: range.repsMin };
  return { weight: src.weight, reps: oneMore };
}

/** Met or beaten: at least the weight and at least the reps. */
export const targetHit = (set, target) => !!target && set.weight != null && set.reps != null
  && set.weight >= target.weight - EPS && set.reps >= target.reps;

/**
 * Targets for every set of an exercise, aligned with `sets` (warm-up sets get null).
 *   lastWorking: last time's ticked working sets in order ([{ weight, reps }]); range: { repsMin, repsMax } | null
 *   sets: today's sets ([{ weight, reps, done, type }]); step: kg
 * → [{ weight, reps, adjusted } | null]; adjusted = changed because an earlier set today fell short.
 */
export function setTargets(lastWorking, range, step, sets) {
  const last = (lastWorking ?? []).filter((s) => s && s.reps > 0 && s.weight != null);
  if (!last.length) return (sets ?? []).map(() => null);
  const kind = suggest(last, range, step)?.kind ?? null;
  return followTargets(sets, (k) => baseTarget(last, k, kind, range, step));
}

/**
 * 1.21: targets from an estimate (slots.js pickSource kind 'estimate': nothing logged at these reps yet): every working
 * set aims for the estimated weight × reps, with the same "fell short" rule as above.
 */
export function estimateTargets(est, sets) {
  if (!(est?.weight > 0) || !(est.reps > 0)) return (sets ?? []).map(() => null);
  return followTargets(sets, () => ({ weight: est.weight, reps: est.reps }));
}

/** Walk today's sets: working set k gets base(k), adjusted when an earlier set today fell short of its target. */
function followTargets(sets, base) {
  const out = [];
  let prev = null; // { set, target } of the previous working set
  let k = 0;
  for (const set of sets ?? []) {
    if (!isWorking(set)) { out.push(null); continue; }
    let t = base(k);
    if (t && prev?.target) {
      if (prev.set.done && !targetHit(prev.set, prev.target) && prev.set.reps > 0 && prev.set.weight != null && prev.set.weight <= t.weight + EPS) {
        t = { weight: prev.set.weight, reps: prev.set.reps, adjusted: true }; // fell short: same weight, at least those reps
      } else if (!prev.set.done && prev.target.adjusted) {
        t = { ...prev.target }; // still catching up from an earlier short set
      }
    }
    out.push(t ? { adjusted: false, ...t } : null);
    prev = { set, target: out.at(-1) };
    k++;
  }
  return out;
}
