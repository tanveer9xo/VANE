// Programs (1.20): the lift table and the stored settings shape. No imports from the app's model, so model.js can
// clean `settings.programs` in backups without an import cycle. The maths and the day filling are in programs.js.
import { isValidISODate } from './dates.js';

const r4 = (n) => Math.round(n * 10000) / 10000;

/** A lift's program: which exercise names it reads and fills, and its week table. */
export const LIFTS = {
  deadlift: {
    id: 'deadlift',
    name: 'Conventional Deadlift',
    exercise: 'Deadlift', // the name added to a day that has none (the app's built-in Deadlift)
    names: ['deadlift', 'barbell deadlift', 'conventional deadlift'], // exerciseKey()s that count as this lift
    weeks: [
      { n: 1, phase: 'Base', pct: 83, topReps: 3, rpe: 7.5, backSets: 3, backReps: 4 },
      { n: 2, phase: 'Build', pct: 87, topReps: 2, rpe: 8.0, backSets: 3, backReps: 3 },
      { n: 3, phase: 'Peak', pct: 91, topReps: 1, rpe: 8.5, backSets: 3, backReps: 3 },
      { n: 4, phase: 'Deload', pct: 75, topReps: 2, rpe: 6.0, backSets: 2, backReps: 3 },
    ],
  },
};
export const liftById = (id) => (Object.hasOwn(LIFTS, id) ? LIFTS[id] : null);
export const DROPS = [
  { value: 0.15, label: '15% drop', sub: 'Fatigue-managed' },
  { value: 0.10, label: '10% drop', sub: 'Heavy focus' },
];
export const DEFAULT_DROP = 0.15;
export const E1RM_MIN = 40; // kg
export const E1RM_MAX = 400; // kg
export const DEFAULT_E1RM = 100; // kg, when nothing is logged
export const STALE_DAYS = 56; // 8 weeks
export const STALE_FACTOR = 0.9;

/** settings.programs, cleaned: unknown lifts and bad values dropped. Absent or unusable → {}. */
export function normalizePrograms(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, p] of Object.entries(raw)) {
    if (!liftById(id) || !p || typeof p !== 'object') continue;
    const e1rm = Number(p.e1rm);
    if (!Number.isFinite(e1rm) || e1rm < E1RM_MIN || e1rm > E1RM_MAX) continue;
    out[id] = {
      e1rm: r4(e1rm),
      drop: DROPS.some((d) => d.value === p.drop) ? p.drop : DEFAULT_DROP,
      week: Number.isInteger(p.week) && p.week >= 0 && p.week <= liftById(id).weeks.length ? p.week : 0,
      ...(isValidISODate(p.savedOn) ? { savedOn: p.savedOn } : {}),
    };
  }
  return out;
}

