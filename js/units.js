// Display units. Everything is stored in kg and cm (backups, CSV and history never change); the units only change
// how numbers are shown and typed. A pound value is stored at 4 dp so it reads back exactly.
//   weights:      kg or lb (the profile's unit)
//   measurements: cm or in (1.19: its own setting; unset = follows the weights, lb → in). Cardio distance follows it
//                 (cm → km, in → miles).
import { parseWeight } from './model.js';

export const KG_PER_LB = 0.45359237;
export const CM_PER_IN = 2.54;
const round = (n, dp) => Math.round(n * 10 ** dp) / 10 ** dp;
const fmt = (n, dp) => (n == null || !Number.isFinite(n) ? '' : String(Number(n.toFixed(dp))));

let current = 'kg';
let lengthChoice = null; // 'cm' | 'in' | null (= follow the weights)
/** 'kg' | 'lb' — set from the profile at start-up and whenever it changes. */
export const setUnits = (u) => { current = u === 'lb' ? 'lb' : 'kg'; };
/** 'cm' | 'in' for body measurements, or null to follow the weight unit. */
export const setLengthUnits = (u) => { lengthChoice = u === 'cm' || u === 'in' ? u : null; };
export const units = () => current;
/** Weight unit label ('kg' | 'lb') and length unit label ('cm' | 'in'). */
export const wUnit = () => current;
export const lUnit = () => lengthChoice ?? (current === 'lb' ? 'in' : 'cm');
const imperialLength = () => lUnit() === 'in';

/** kg → the number shown, and back. */
export const toShownW = (kg, u = current) => (kg == null ? null : u === 'lb' ? kg / KG_PER_LB : kg);
export const fromShownW = (v, u = current) => (v == null ? null : u === 'lb' ? round(v * KG_PER_LB, 4) : round(v, 4));
// `u` may be a length unit ('cm' | 'in') or, as before 1.19, a weight unit ('kg' | 'lb' = cm | in).
const inches = (u) => (u == null ? imperialLength() : u === 'in' || u === 'lb');
export const toShownL = (cm, u) => (cm == null ? null : inches(u) ? cm / CM_PER_IN : cm);
export const fromShownL = (v, u) => (v == null ? null : inches(u) ? round(v * CM_PER_IN, 2) : round(v, 2));

/** "135" (no unit), "135 lb" (with unit). dp = max decimals shown. */
export const fmtW = (kg, dp = 2) => fmt(toShownW(kg), dp);
export const fmtWU = (kg, dp = 2) => `${fmtW(kg, dp)} ${current}`;
export const fmtL = (cm, dp = 1) => fmt(toShownL(cm), dp);
export const fmtLU = (cm, dp = 1) => `${fmtL(cm, dp)} ${lUnit()}`;
/** Volume (kg × reps) in the shown unit, rounded to a whole number. */
export const shownVolume = (kgReps) => Math.round(toShownW(kgReps));

/** Typed weight in the shown unit → kg (4 dp), or null. "0" stays 0 (bodyweight). */
export const parseShownW = (input, u = current) => { const n = parseWeight(input); return n == null ? null : fromShownW(n, u); };
export const parseShownL = (input, u) => { const n = parseWeight(input); return n == null ? null : fromShownL(n, u); };

/** −/+ step choices per unit, as kg values (what's stored) with their labels. */
export const STEP_CHOICES = {
  kg: [1, 2.5, 5].map((n) => ({ kg: n, label: `${n} kg` })),
  lb: [2.5, 5, 10].map((n) => ({ kg: round(n * KG_PER_LB, 4), label: `${n} lb` })),
};
export const ALL_STEP_KG = [...STEP_CHOICES.kg, ...STEP_CHOICES.lb].map((c) => c.kg);

/**
 * The −/+ step to use in a unit (stored as kg). In lb, a step that isn't a whole or half pound (a kg step such as
 * 2.5 kg = 5.51 lb, set before switching) becomes the nearest natural pound step: 2.5, 5 or 10 lb. In kg, a pound
 * step becomes its kg counterpart (5 lb → 2.5 kg); any other kg step is kept.
 */
export function naturalStep(stepKg, u = current) {
  if (!(stepKg > 0)) return u === 'lb' ? STEP_CHOICES.lb[1].kg : 2.5;
  if (u === 'lb') {
    const lb = stepKg / KG_PER_LB;
    if (Math.abs(lb * 2 - Math.round(lb * 2)) < 0.01) return round(Math.round(lb * 2) / 2 * KG_PER_LB, 4);
    return STEP_CHOICES.lb.reduce((a, b) => (Math.abs(b.kg - stepKg) < Math.abs(a.kg - stepKg) ? b : a)).kg;
  }
  const lbStep = STEP_CHOICES.lb.findIndex((c) => Math.abs(c.kg - stepKg) < 1e-3);
  return lbStep >= 0 ? STEP_CHOICES.kg[lbStep].kg : stepKg;
}

/**
 * −/+ on a weight (kg in, kg out), `dir` = 1 or −1, by the natural step for the unit. In lb that's exactly 2.5, 5 or
 * 10 lb, counted in pounds (135 lb + 5 lb = exactly 140 lb; a 2.5 kg step left from before a switch steps 5 lb, not
 * 5.51). In kg it adds the step. Never below 0.
 */
export function bumpWeight(kg, dir, stepKg, u = current) {
  const step = naturalStep(stepKg, u);
  if (u === 'lb') {
    const s = Math.round((step / KG_PER_LB) * 2) / 2; // 2.5, 5, 10 …
    const next = Math.round((toShownW(kg ?? 0, 'lb') + dir * s) * 100) / 100;
    return Math.max(0, fromShownW(Math.max(0, next), 'lb'));
  }
  return Math.max(0, round((kg ?? 0) + dir * step, 4));
}

/** The matching step in the other unit (2.5 kg ↔ 5 lb, 1 kg ↔ 2.5 lb, 5 kg ↔ 10 lb); unknown → middle. */
export function stepForUnits(stepKg, u) {
  const from = STEP_CHOICES[u === 'lb' ? 'kg' : 'lb'];
  const to = STEP_CHOICES[u === 'lb' ? 'lb' : 'kg'];
  const own = to.findIndex((c) => Math.abs(c.kg - stepKg) < 1e-3);
  if (own >= 0) return to[own].kg;
  const i = from.findIndex((c) => Math.abs(c.kg - stepKg) < 1e-3);
  return to[i >= 0 ? i : 1].kg;
}

// Cardio distance and speed: km and km/h, or miles and mph with lb. Stored in km and km/h.
export const KM_PER_MI = 1.609344;
export const dUnit = () => (imperialLength() ? 'mi' : 'km');
export const spUnit = () => (imperialLength() ? 'mph' : 'km/h');
export const toShownD = (km) => (km == null ? null : imperialLength() ? km / KM_PER_MI : km);
export const fromShownD = (v) => (v == null ? null : imperialLength() ? round(v * KM_PER_MI, 3) : round(v, 3));
export const fmtD = (km, dp = 2) => fmt(toShownD(km), dp);
export const fmtSp = (kmh, dp = 1) => fmt(toShownD(kmh), dp);
