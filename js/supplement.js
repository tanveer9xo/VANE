// Common gym exercises the bundled library (free-exercise-db, 876 entries) doesn't have, in its own format so they
// search, filter and count for the body map like any library entry. Ids start with "vane_" so they never clash with
// the dataset's. Added in 1.18; tests in tests/round6.test.js check none duplicates a dataset name.
// Muscles use the dataset's names (muscles.js DATASET_TO_GROUP). `mechanic` (1.19): compound or isolation (rest.js).
const E = (name, primaryMuscles, secondaryMuscles, equipment, mechanic) => ({
  id: `vane_${name.replace(/[^A-Za-z0-9]+/g, '_')}`, name, primaryMuscles, secondaryMuscles, equipment, level: 'intermediate', category: 'strength', mechanic,
});

export const SUPPLEMENT = [
  // Rows: underhand (supinated) and supported versions the dataset lacks
  E('Underhand Seated Cable Row', ['middle back'], ['lats', 'biceps'], 'cable', 'compound'),
  E('Underhand Dumbbell Row', ['middle back'], ['lats', 'biceps'], 'dumbbell', 'compound'),
  E('Chest-Supported Dumbbell Row', ['middle back'], ['lats', 'biceps', 'shoulders'], 'dumbbell', 'compound'),
  E('Chest-Supported Machine Row', ['middle back'], ['lats', 'biceps'], 'machine', 'compound'),
  E('Pendlay Row', ['middle back'], ['lats', 'lower back', 'biceps'], 'barbell', 'compound'),
  E('Seal Row', ['middle back'], ['lats', 'biceps'], 'barbell', 'compound'),
  E('Straight-Arm Cable Pulldown', ['lats'], ['triceps'], 'cable', 'isolation'),
  // 1.21: the seated machine row by grip (palms down works the upper back more; palms up the lats and biceps)
  E('Pronated Machine Row', ['middle back'], ['lats', 'shoulders', 'biceps'], 'machine', 'compound'),
  E('Supinated Machine Row', ['middle back'], ['lats', 'biceps'], 'machine', 'compound'),
  // Legs
  E('Bulgarian Split Squat', ['quadriceps'], ['glutes', 'hamstrings'], 'dumbbell', 'compound'),
  E('Pendulum Squat', ['quadriceps'], ['glutes'], 'machine', 'compound'),
  E('Belt Squat', ['quadriceps'], ['glutes', 'adductors'], 'machine', 'compound'),
  E('Hip Abduction Machine', ['abductors'], ['glutes'], 'machine', 'isolation'),
  E('Hip Adduction Machine', ['adductors'], [], 'machine', 'isolation'),
  E('Nordic Hamstring Curl', ['hamstrings'], ['calves'], 'body only', 'isolation'),
  // Shoulders, chest, arms
  E('Cable Lateral Raise', ['shoulders'], [], 'cable', 'isolation'),
  E('Machine Lateral Raise', ['shoulders'], [], 'machine', 'isolation'),
  E('Landmine Press', ['shoulders'], ['chest', 'triceps'], 'barbell', 'compound'),
  E('Assisted Dip Machine', ['triceps'], ['chest', 'shoulders'], 'machine', 'compound'),
  E('Assisted Pull-Up Machine', ['lats'], ['biceps', 'middle back'], 'machine', 'compound'),
  E('Bayesian Cable Curl', ['biceps'], ['forearms'], 'cable', 'isolation'),
  // 1.21: one-arm cable triceps work (the dataset has two-arm pushdowns and a rope overhead extension only)
  E('Single-Arm Cable Triceps Pushdown', ['triceps'], [], 'cable', 'isolation'),
  E('Single-Arm Cable Overhead Triceps Extension', ['triceps'], [], 'cable', 'isolation'),
  // Core
  E('Ab Wheel Rollout', ['abdominals'], ['lower back', 'shoulders'], 'other', 'isolation'),
  E('Cable Woodchop', ['abdominals'], ['shoulders'], 'cable', 'isolation'),
];

/** The library plus the supplement entries whose names it doesn't already have (compared by `norm`). */
export function withSupplement(library, norm = (n) => n.toLowerCase()) {
  const have = new Set((library ?? []).map((e) => norm(e.name)));
  return [...(library ?? []), ...SUPPLEMENT.filter((e) => !have.has(norm(e.name)))];
}
