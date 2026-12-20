// 1.21: targets follow the day's rep range, not just the exercise. Each template item has a slot (slotdata.js); a day's
// "Last …", the overload hint, next-set targets and the pre-filled weights come from that slot's last time, then from a
// session of the exercise at similar reps, then from an estimate (slots.js). PRs stay per exercise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickSource, estimateWeight, inRange, SIMILAR_REPS } from '../js/slots.js';
import { slotId, withSlots, itemExtras, normalizeSlot } from '../js/slotdata.js';
import { normalizeTemplates, normalizeSession, migrateBackup, newSession, SCHEMA_VERSION } from '../js/model.js';
import { plannedExercise, exercisesFromTemplate, copySessionTo } from '../js/plan.js';
import { suggest, setTargets, estimateTargets } from '../js/progression.js';
import { prsForSession, volumePRsForSession, exerciseHistory } from '../js/stats.js';
import { snapshotSplit, normalizeSplits } from '../js/splits.js';
import { defaultTypes } from '../js/types.js';

const TODAY = '2026-11-20';
const HEAVY = slotId('Mon', 'Leg Press'); // stand-ins for two types' slots
const LIGHT = slotId('Thu', 'Leg Press');
const set = (weight, reps, type = 'working') => ({ weight, reps, done: true, type });
const lp = (sets, extra = {}) => ({ id: `x-${Math.random()}`, name: 'Leg Press', target: null, weightStep: null, restSeconds: null, hintDismissed: false, note: '', sets, ...extra });
const day = (date, exercises, type = 'Legs') => ({ ...newSession(date, undefined, type), exercises });
const heavyEx = { name: 'Leg Press', slot: HEAVY, target: { sets: 3, repsMin: 8, repsMax: 10 } };
const lightEx = { name: 'Leg Press', slot: LIGHT, target: { sets: 4, repsMin: 10, repsMax: 12 } };

// Mon 9 Nov heavy (200 × 9), Thu 12 Nov light (160 × 12), Mon 16 Nov heavy (200 × 10, 10, 10), Thu 19 Nov light (165 × 11)
const history = () => [
  day('2026-11-09', [lp([set(100, 10, 'warmup'), set(200, 9), set(200, 9), set(200, 8)], { slot: HEAVY })]),
  day('2026-11-12', [lp([set(160, 12), set(160, 12), set(160, 11), set(160, 11)], { slot: LIGHT })]),
  day('2026-11-16', [lp([set(100, 10, 'warmup'), set(200, 10), set(200, 10), set(200, 10)], { slot: HEAVY })]),
  day('2026-11-19', [lp([set(165, 11), set(165, 11), set(165, 11), set(165, 10)], { slot: LIGHT })]),
];

test('slot ids: stable from type and name, kept once set, unique within a template, cleaned', () => {
  assert.equal(slotId('Mon', 'Leg Press'), slotId('Mon', '  leg   press '), 'case and spaces do not matter');
  assert.notEqual(slotId('Mon', 'Leg Press'), slotId('Thu', 'Leg Press'), 'another type, another slot');
  assert.match(slotId('t-5day-legs-shoulders-a', 'Leg Press'), /^sl-[0-9a-z]+$/);
  const t = normalizeTemplates({ Push: [{ name: 'Bench', sets: 3 }, { name: 'Dips', sets: 3, slot: 'sl-mine' }] });
  assert.equal(t.Push[0].slot, slotId('Push', 'Bench'));
  assert.equal(t.Push[1].slot, 'sl-mine', 'a stored slot is kept (also through a rename)');
  assert.deepEqual(normalizeTemplates(JSON.parse(JSON.stringify(t))).Push, t.Push, 'the same after a reload');
  const dup = withSlots('Push', [{ name: 'A', slot: 'sl-x' }, { name: 'B', slot: 'sl-x' }]);
  assert.notEqual(dup[0].slot, dup[1].slot, 'two items never share a slot');
  assert.equal(normalizeSlot('<script>'), null);
  assert.equal(normalizeSlot('x'.repeat(41)), null);
  assert.deepEqual(itemExtras({ heavy: 'yes', note: '   ', bodyweight: 1 }), {}, 'only true and real values count');
  assert.deepEqual(itemExtras({ heavy: true, note: ' Every set to failure ', bodyweight: true }), { heavy: true, note: 'Every set to failure', bodyweight: true });
});

test('a heavy and a light day of the same exercise each follow their own last time', () => {
  const s = history();
  const heavy = pickSource({ sessions: s, ex: heavyEx, date: '2026-11-23', today: '2026-11-23' });
  assert.equal(heavy.kind, 'slot');
  assert.equal(heavy.date, '2026-11-16', 'Monday’s last heavy day, not Thursday’s light one');
  assert.deepEqual(heavy.working.map((x) => [x.weight, x.reps]), [[200, 10], [200, 10], [200, 10]]);
  assert.equal(heavy.sets.length, 4, 'with its warm-up (for "Last …" and the pre-fill)');
  const light = pickSource({ sessions: s, ex: lightEx, date: '2026-11-26', today: '2026-11-26' });
  assert.equal(light.kind, 'slot');
  assert.equal(light.date, '2026-11-19');
  // The hint: heavy hit the top of 8–10 on every set → add weight; light missed the top → +1 rep at 165.
  assert.equal(suggest(heavy.working, heavyEx.target, 2.5).text, 'Try +2.5 kg: 202.5 × 8');
  assert.equal(suggest(light.working, lightEx.target, 2.5).text, 'Aim for +1 rep at 165 kg');
  // Next-set targets the same way.
  const sets = [set(null, null), set(null, null), set(null, null)].map((x) => ({ ...x, done: false }));
  assert.deepEqual(setTargets(heavy.working, heavyEx.target, 2.5, sets).map((t) => [t.weight, t.reps]), [[202.5, 8], [202.5, 8], [202.5, 8]]);
});

test('progress on one slot never moves the other', () => {
  const s = history();
  // A big light day on Thu 19 Nov… (240 × 12 on every set: the light slot would add weight)
  s[3].exercises[0].sets = [set(240, 12), set(240, 12), set(240, 12), set(240, 12)];
  const heavy = pickSource({ sessions: s, ex: heavyEx, date: '2026-11-23', today: '2026-11-23' });
  assert.equal(heavy.date, '2026-11-16', '…and Monday still follows Monday');
  assert.equal(suggest(heavy.working, heavyEx.target, 2.5).weight, 202.5);
  const light = pickSource({ sessions: s, ex: lightEx, date: '2026-11-26', today: '2026-11-26' });
  assert.equal(suggest(light.working, lightEx.target, 2.5).weight, 242.5);
});

test('fallback 2: no slot history → the latest session of the exercise at similar reps (within 2 of the range)', () => {
  assert.equal(SIMILAR_REPS, 2);
  assert.ok(inRange([8, 8, 9], { repsMin: 8, repsMax: 10 }));
  assert.ok(inRange([12, 12, 11], { repsMin: 8, repsMax: 10 }), '12 is 2 over the top: close enough');
  assert.ok(!inRange([13, 13, 14], { repsMin: 8, repsMax: 10 }));
  assert.ok(inRange([8, 8, 3], { repsMin: 8, repsMax: 10 }), 'one short last set does not rule a session out (the middle value counts)');
  // Old days without slots: a light 15-rep day last, a 9-rep day before it.
  const s = [
    day('2026-11-02', [lp([set(190, 9), set(190, 9), set(190, 8)])]),
    day('2026-11-05', [lp([set(150, 15), set(150, 15), set(150, 15)])]),
  ];
  const heavy = pickSource({ sessions: s, ex: heavyEx, date: '2026-11-09', today: '2026-11-09' });
  assert.equal(heavy.kind, 'range');
  assert.equal(heavy.date, '2026-11-02', 'the 15-rep day is skipped for an 8–10 slot');
  const light = pickSource({ sessions: s, ex: { ...lightEx, target: { sets: 3, repsMin: 15, repsMax: 15 } }, date: '2026-11-09', today: '2026-11-09' });
  assert.equal(light.date, '2026-11-05');
  // A slot with history of another exercise name (renamed in the template) is not that exercise's history.
  const renamed = pickSource({ sessions: [day('2026-11-02', [{ ...lp([set(80, 9)]), name: 'Hack Squat', slot: HEAVY }])], ex: heavyEx, date: '2026-11-09', today: '2026-11-09' });
  assert.equal(renamed, null);
});

test('fallback 3: nothing at similar reps → an estimate from e1RM, rounded to the step; never presented as logged', () => {
  // 150 × 15 → e1RM 150 × 1.5 = 225. 8–10 range: 225 / (1 + 12/30) = 160.71 → 160 on a 2.5 step, 160 on 5, 161 on 1.
  assert.equal(estimateWeight(225, 10, 2.5), 160);
  assert.equal(estimateWeight(225, 10, 1), 161);
  assert.equal(estimateWeight(0, 10, 2.5), null, 'bodyweight: no estimate');
  const s = [day('2026-11-05', [lp([set(150, 15), set(150, 15), set(150, 14)])])];
  const src = pickSource({ sessions: s, ex: heavyEx, date: '2026-11-09', today: '2026-11-09', step: 2.5 });
  assert.equal(src.kind, 'estimate');
  assert.equal(src.weight, 160);
  assert.equal(src.reps, 10, 'the top of today’s range (about 2 reps in reserve)');
  assert.equal(src.e1rm, 225);
  assert.equal(src.sets, undefined, 'no sets: nothing logged is invented');
  const sets = [{ weight: null, reps: null, done: false, type: 'working' }, { weight: null, reps: null, done: false, type: 'working' }];
  assert.deepEqual(estimateTargets(src, sets).map((t) => [t.weight, t.reps]), [[160, 10], [160, 10]]);
  // Fell short on set 1 (160 × 7): set 2 keeps that weight and aims for at least those reps, as with other targets.
  sets[0] = { weight: 160, reps: 7, done: true, type: 'working' };
  assert.deepEqual(estimateTargets(src, sets)[1], { weight: 160, reps: 7, adjusted: true });
  // No history at all, or no rep range to aim at: nothing to estimate.
  assert.equal(pickSource({ sessions: [], ex: heavyEx, date: '2026-11-09', today: '2026-11-09' }), null);
  const noRange = pickSource({ sessions: s, ex: { name: 'Leg Press', slot: HEAVY, target: { sets: 3, repsMin: null, repsMax: null } }, date: '2026-11-09', today: '2026-11-09' });
  assert.equal(noRange.kind, 'any', 'no rep range (e.g. push-ups to failure): the latest session, as before');
});

test('only days before this one count; planned (future) days and unticked sets never do', () => {
  const s = history();
  s.push(day('2026-11-30', [lp([set(300, 10)], { slot: HEAVY })])); // planned, not today yet
  s.push(day('2026-11-17', [lp([{ weight: 500, reps: 10, done: false, type: 'working' }], { slot: HEAVY })]));
  const src = pickSource({ sessions: s, ex: heavyEx, date: '2026-11-23', today: TODAY });
  assert.equal(src.date, '2026-11-16');
  const before = pickSource({ sessions: s, ex: heavyEx, date: '2026-11-16', today: '2026-11-16' });
  assert.equal(before.date, '2026-11-09', 'the day itself is not its own last time');
});

test('a planned day is pre-filled from its slot; an estimate leaves the weights empty; bodyweight starts at 0', () => {
  const s = history();
  const item = { name: 'Leg Press', sets: 3, repsMin: 8, repsMax: 10, weightStep: null, restSeconds: null, slot: HEAVY, heavy: true };
  const ex = plannedExercise('Leg Press', item, s, '2026-11-23', '2026-11-23');
  assert.equal(ex.slot, HEAVY);
  assert.equal(ex.heavy, true, 'the Heavy tag goes on the day');
  assert.deepEqual(ex.sets.map((x) => [x.weight, x.reps, x.type]), [[100, 10, 'warmup'], [200, 10, 'working'], [200, 10, 'working'], [200, 10, 'working']]);
  const light = plannedExercise('Leg Press', { ...item, slot: LIGHT, sets: 4, repsMin: 10, repsMax: 12, heavy: undefined }, s, '2026-11-26', '2026-11-26');
  assert.deepEqual(light.sets.map((x) => x.weight), [165, 165, 165, 165], 'Thursday gets Thursday’s weights');
  assert.equal('heavy' in light, false);
  const est = plannedExercise('Leg Press', item, [day('2026-11-05', [lp([set(150, 15)])])], '2026-11-09', '2026-11-09');
  assert.ok(est.sets.every((x) => x.weight == null), 'an estimate is a suggestion, not something you did');
  const push = plannedExercise('Pushups', { name: 'Pushups', sets: 3, repsMin: null, repsMax: null, weightStep: null, restSeconds: null, slot: 'sl-p', note: 'Every set to failure', bodyweight: true }, [], TODAY, TODAY);
  assert.deepEqual(push.sets.map((x) => [x.weight, x.reps]), [[0, null], [0, null], [0, null]]);
  assert.equal(push.note, 'Every set to failure');
  assert.deepEqual(push.target, { sets: 3, repsMin: null, repsMax: null });
  // Your own note from a past day wins over the item's.
  const mine = plannedExercise('Pushups', { name: 'Pushups', sets: 3, note: 'Every set to failure', slot: 'sl-p' }, [day('2026-11-02', [{ ...lp([set(0, 20)]), name: 'Pushups', note: 'Hands on the bench' }])], TODAY, TODAY);
  assert.equal(mine.note, 'Hands on the bench');
});

test('a day built from a template carries each item’s slot; a copy keeps them', () => {
  const templates = normalizeTemplates({ Legs: [{ name: 'Leg Press', sets: 3, repsMin: 8, repsMax: 10 }, { name: 'Treadmill', kind: 'cardio', minutes: 20 }] });
  const exs = exercisesFromTemplate('Legs', templates, [], TODAY, TODAY);
  assert.equal(exs[0].slot, slotId('Legs', 'Leg Press'));
  assert.equal('slot' in exs[1], false, 'cardio has no slot');
  const src = { ...newSession(TODAY, undefined, 'Legs'), exercises: exs };
  const copy = copySessionTo(src, '2026-11-27', [], undefined, TODAY);
  assert.equal(copy.exercises[0].slot, exs[0].slot);
});

test('PRs and Volume PRs stay per exercise, across every slot', () => {
  const s = history();
  // A light day with a heavier top set than any heavy day: still a weight PR for Leg Press.
  const t = day('2026-11-26', [lp([set(210, 10), set(165, 12), set(165, 12), set(165, 12)], { slot: LIGHT })]);
  s.push(t);
  const prs = prsForSession(s, t, '2026-11-26');
  assert.ok(prs.size === 1 && [...prs.values()][0].lines.some((l) => /210/.test(l)), 'a PR from either slot');
  assert.equal(exerciseHistory(s, 'leg press', { today: '2026-11-26' }).length, 5, 'one history for the exercise');
  assert.ok(volumePRsForSession(s, t, '2026-11-26') instanceof Map);
});

test('old and new files: slot and Heavy round-trip; files from before 1.21 import with no migration', () => {
  const s = normalizeSession({ date: TODAY, type: 'Legs', exercises: [{ name: 'Leg Press', slot: HEAVY, heavy: true, sets: [set(200, 10)] }] });
  assert.equal(s.exercises[0].slot, HEAVY);
  assert.equal(s.exercises[0].heavy, true);
  const junk = normalizeSession({ date: TODAY, exercises: [{ name: 'Leg Press', slot: { x: 1 }, heavy: 'yes', sets: [] }] });
  assert.equal('slot' in junk.exercises[0], false);
  assert.equal('heavy' in junk.exercises[0], false);
  // A v12 export from 1.21 round-trips exactly.
  const templates = normalizeTemplates({ Legs: [{ name: 'Leg Press', sets: 3, repsMin: 8, repsMax: 10, heavy: true }, { name: 'Pushups', sets: 3, note: 'Every set to failure', bodyweight: true }] });
  const file = JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [s], templates }));
  const back = migrateBackup(file, TODAY);
  assert.deepEqual(back.templates.Legs, templates.Legs);
  assert.deepEqual(back.sessions[0].exercises[0], s.exercises[0]);
  // A 1.20 file (same schema, no slots): imports, every item gets its stable slot, old days stay slot-less.
  const old = migrateBackup({ schemaVersion: SCHEMA_VERSION, sessions: [{ date: TODAY, type: 'Legs', exercises: [{ name: 'Leg Press', sets: [set(200, 10)] }] }], templates: { Legs: [{ name: 'Leg Press', sets: 3, repsMin: 8, repsMax: 10 }] } }, TODAY);
  assert.equal(old.templates.Legs[0].slot, slotId('Legs', 'Leg Press'));
  assert.equal('slot' in old.sessions[0].exercises[0], false);
  // An old v4 file too.
  const v4 = migrateBackup({ schemaVersion: 4, sessions: [{ date: TODAY, type: 'Legs', exercises: [{ name: 'Leg Press', sets: [{ weight: 200, reps: 10 }] }] }] }, TODAY);
  assert.equal(v4.sessions[0].exercises[0].sets[0].weight, 200);
  assert.equal(SCHEMA_VERSION, 12, 'no schema bump');
  // Saved splits keep the 1.21 item fields.
  const split = snapshotSplit({ name: 'Mine', week: { mon: 'Legs' }, types: defaultTypes(), templates });
  const [stored] = normalizeSplits([JSON.parse(JSON.stringify(split))]);
  assert.deepEqual(stored.templates.Legs, templates.Legs);
});

test('a Deadlift program week is not affected: its sets stay as the program sets them, its “Last …” is any session', async () => {
  const { LIFTS } = await import('../js/programs.js');
  const { fillDraft, startFollowing, isApplied, programTargets } = await import('../js/follow.js');
  const { DEFAULT_TEMPLATES, DEFAULT_WEEK } = await import('../js/model.js');
  const templates = normalizeTemplates(DEFAULT_TEMPLATES);
  const slot = templates.Lower.find((i) => i.name === 'Deadlift').slot;
  // Last Saturday’s Deadlift on the Lower slot; something else since (a light Deadlift added by hand on a Push day).
  const sessions = [
    day('2026-11-14', [{ ...lp([set(100, 4), set(100, 4), set(100, 4)]), name: 'Deadlift', slot }], 'Lower'),
    day('2026-11-17', [{ ...lp([set(60, 10), set(60, 10)]), name: 'Deadlift' }], 'Push'),
  ];
  const session = { ...newSession('2026-11-21', undefined, 'Lower'), exercises: exercisesFromTemplate('Lower', templates, sessions, '2026-11-21', TODAY) };
  const program = { ...startFollowing({ e1rm: 160, drop: 0.15, week: 0, savedOn: TODAY }, 1000), appliedOn: '2026-11-21' }; // syncProgram puts it on the next Deadlift day
  fillDraft({ lift: LIFTS.deadlift, program, session, unit: 'kg' });
  const dl = session.exercises.find((e) => e.name === 'Deadlift');
  assert.ok(isApplied(dl));
  assert.deepEqual(dl.sets.map((x) => [x.weight, x.reps]), [[132.5, 3], [112.5, 4], [112.5, 4], [112.5, 4]], 'Week 1, exactly as the program sets it');
  assert.deepEqual(programTargets(dl).map((t) => [t.weight, t.reps]), [[132.5, 3], [112.5, 4], [112.5, 4], [112.5, 4]], 'its targets are the program’s');
  // The Day screen asks for the latest session of any kind for a program day (ignoreSlots), as before 1.21.
  const src = pickSource({ sessions, ex: dl, date: '2026-11-21', today: TODAY, ignoreSlots: isApplied(dl) });
  assert.deepEqual([src.kind, src.date], ['any', '2026-11-17']);
  assert.ok(DEFAULT_WEEK.sat === 'Lower');
});
