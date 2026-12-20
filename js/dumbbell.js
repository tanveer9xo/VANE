// 1.21.1: dumbbell exercises. Pure functions — no DOM, no storage. Tests in tests/dumbbell.test.js.
//
// A dumbbell exercise's weight is logged per dumbbell (the Day screen says "kg each"). Logged weights, PRs, est. 1RM,
// overload hints and next-set targets always use that per-dumbbell weight.
// "Count both dumbbells in volume" (the exercise's ⋯ menu) is an optional field on its catalog record:
//   bothDumbbells: true | false   (absent = the default below)
// When it's on, only the volume totals shown for the exercise (the volume line, the workout's and the week's volume,
// the review, Progress charts and the best-volume record) count weight × 2. The Volume PR rule compares totals made the
// same way, so it gives the same answer.
//
// Default: on for clearly paired exercises (two dumbbells, one in each hand), off for everything else, including
// one-dumbbell work (goblet squat, one-arm row, pullover). A name counts as paired when it has one of PAIRED's words
// and none of SINGLE's; the library entry's name is checked too, so "Incline DB Press" counts as Incline Dumbbell Press.

/** Bench (also "Dumbbell Bench …" without the word press), incline and shoulder presses, curls, hammer curls, lateral raises, flyes, lunges, split squats, DB RDL, shrugs. */
export const PAIRED = /\b(press|dumbbell bench|curls?|hammer|lateral raises?|laterals?|fl(y|ye|yes|ies)|lunges?|split squats?|deadlifts?|rdl|romanian|shrugs?)\b/i;
/** One dumbbell, or one arm or leg at a time. */
export const SINGLE = /\b(one[- ]arm|single|one[- ]leg|concentration|goblet|pullovers?|kickbacks?|wrist|triceps? press)\b/i;

/** Two dumbbells by default (from the name alone). */
export const pairedByDefault = (name) => PAIRED.test(String(name ?? '')) && !SINGLE.test(String(name ?? ''));

/** A dumbbell exercise: its catalog record says so (from the library, or your own exercise's equipment). */
export const isDumbbellRecord = (record) => record?.equipment === 'dumbbell';

/**
 * Does this exercise's volume count both dumbbells? Only a dumbbell exercise can. Your choice (bothDumbbells) wins;
 * otherwise the default from its name and, if given, its library entry's name (one-dumbbell words in either: off).
 */
export function countsBoth(record, entryName = null) {
  if (!isDumbbellRecord(record)) return false;
  if (typeof record.bothDumbbells === 'boolean') return record.bothDumbbells;
  const names = [record.name, entryName].filter(Boolean);
  return names.some((n) => PAIRED.test(n)) && !names.some((n) => SINGLE.test(n));
}

/** What the exercise's volume totals are multiplied by: 2 when both dumbbells count, else 1. */
export const volumeFactor = (record, entryName = null) => (countsBoth(record, entryName) ? 2 : 1);
