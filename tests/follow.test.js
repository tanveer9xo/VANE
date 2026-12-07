// 1.20.1: "Follow this program" (follow.js): which day gets the current week, once, with Undo; your edits and ticked sets
// are never overwritten; moving on when the top set is ticked; the controls; the optional fields in backups.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startFollowing, stopFollowing, skipWeek, backWeek, toggleRepeat, syncProgram, patchSession, fillDraft, undoPatch, isApplied,
  programTargets, hidesSuggestion, followText, e1rmCheck, nextLiftDay,
} from '../js/follow.js';
import { LIFTS, applyWeek, prescription, normalizePrograms, e1rmPrefill } from '../js/programs.js';
import {
  newSession, newExercise, migrateBackup, normalizeSession, DEFAULT_SETTINGS, DEFAULT_TEMPLATES, DEFAULT_WEEK, SCHEMA_VERSION,
} from '../js/model.js';
import { scheduledFor, exercisesFromTemplate, plannedExercise } from '../js/plan.js';
import { isTrainingType } from '../js/model.js';
import { makeSnapshot, migrateStored, snapshotToBackup, verifyMigration } from '../js/migrate.js';
import { volumePRsForSession } from '../js/stats.js';
import { baseRest, restBeforeNext } from '../js/rest.js';
import { formatDayTitle } from '../js/dates.js';

const DL = LIFTS.deadlift;
const FRI = '2026-11-20'; // today. The default plan has Deadlift on Saturdays (Lower): 21 and 28 Nov, 5 and 12 Dec
const [SAT, SAT2, SAT3, SAT4, SAT5] = ['2026-11-21', '2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19'];
const SAVED = { e1rm: 160, drop: 0.15, week: 0, savedOn: FRI };
const rows = (ex) => ex.sets.map((s) => [s.weight, s.reps, s.label]);
// 160 kg at 15%, by hand from the README's table
const WEEK = {
  1: [[132.5, 3, 'top'], [112.5, 4, 'backoff'], [112.5, 4, 'backoff'], [112.5, 4, 'backoff']],
  2: [[140, 2, 'top'], [120, 3, 'backoff'], [120, 3, 'backoff'], [120, 3, 'backoff']],
  3: [[145, 1, 'top'], [122.5, 3, 'backoff'], [122.5, 3, 'backoff'], [122.5, 3, 'backoff']],
  4: [[120, 2, 'top'], [102.5, 3, 'backoff'], [102.5, 3, 'backoff']],
};

/** A phone: saved days, the plan, the program. sync() is what the app runs on open; day() is what the Day screen shows. */
function phone({ program = startFollowing(SAVED, 1000), today = FRI, week = DEFAULT_WEEK, templates = DEFAULT_TEMPLATES } = {}) {
  const w = {
    program, today, unit: 'kg', templates, schedule: [{ from: '2026-11-01', days: week }], saved: new Map(), writes: 0,
    sync(on = w.today) {
      w.today = on;
      const r = syncProgram({ lift: DL, program: w.program, today: on, unit: w.unit, sessions: [...w.saved.values()], getSession: (d) => w.saved.get(d) ?? null, schedule: w.schedule, templates: w.templates });
      for (const p of r.patches) { patchSession(w.saved.get(p.date), p); w.writes++; }
      w.program = r.program;
      return w;
    },
    day(date) {
      if (w.saved.has(date)) return w.saved.get(date);
      const type = scheduledFor(date, w.schedule);
      if (!isTrainingType(type)) return null;
      const s = { ...newSession(date, DEFAULT_SETTINGS, type), exercises: exercisesFromTemplate(type, w.templates, [...w.saved.values()], date, w.today) };
      fillDraft({ lift: DL, program: w.program, session: s, unit: w.unit });
      return s;
    },
    dl: (date) => w.day(date)?.exercises.find((e) => e.name === 'Deadlift') ?? null,
    /** Save a day (what the first change on it does). */
    keep(date) { const s = w.day(date); w.saved.set(date, s); return s.exercises.find((e) => e.name === 'Deadlift'); },
    /** A saved day with your own Deadlift sets. */
    plan(date, sets = [[100, 5], [100, 5]], type = 'Lower') {
      const s = { ...newSession(date, DEFAULT_SETTINGS, type), exercises: [{ ...newExercise('Deadlift', sets.map(([weight, reps]) => ({ weight, reps }))), note: 'Hook grip' }, newExercise('Leg Press', [{ weight: 150, reps: 10 }])] };
      w.saved.set(date, s);
      return s.exercises[0];
    },
    /** Train the Deadlift on a day: tick the top set (and the back-offs), finish. */
    train(date, { top = true, back = true, finish = true } = {}) {
      w.sync(date);
      const ex = w.keep(date);
      ex.sets.forEach((s) => { if (s.label === 'top' ? top : back) s.done = true; });
      if (finish) w.saved.get(date).finishedAt = 5000;
      return w.sync(date);
    },
  };
  return w;
}

// ---------- on / off ----------
test('off by default: without following nothing is applied', () => {
  const w = phone({ program: { ...SAVED } });
  const ex = w.plan(SAT);
  w.sync();
  assert.deepEqual(w.program, SAVED);
  assert.equal(ex.sets.length, 2);
  assert.equal(w.dl(SAT2).program, undefined);
  assert.equal(followText(DL, w.program), 'Not following');
  assert.equal(followText(DL, undefined), 'Not following');
});

test('start: Week 1 with the saved e1RM and drop, whatever week was used by hand before', () => {
  const w = phone({ program: startFollowing({ ...SAVED, week: 3 }, 1000) }).sync();
  assert.deepEqual([w.program.following, w.program.current, w.program.e1rm, w.program.drop], [true, 1, 160, 0.15]);
  assert.deepEqual(rows(w.dl(SAT)), WEEK[1]);
  assert.equal(followText(DL, w.program), `Following - Week 1 of 4 - applies on ${formatDayTitle(SAT)}`);
});

test('stop: the planned day goes back to your sets; sets you edited or ticked stay', () => {
  const stop = (w) => {
    const r = stopFollowing({ lift: DL, program: w.program, sessions: [...w.saved.values()], today: w.today });
    r.patches.forEach((p) => patchSession(w.saved.get(p.date), p));
    w.program = r.program;
  };
  const a = phone();
  const ex = a.plan(SAT);
  a.sync();
  assert.deepEqual(rows(ex), WEEK[1]);
  stop(a);
  assert.deepEqual(rows(ex), [[100, 5, undefined], [100, 5, undefined]]);
  assert.equal(ex.note, 'Hook grip');
  assert.deepEqual(a.program, SAVED, 'every follow field is gone');
  const b = phone();
  const edited = b.plan(SAT);
  b.sync();
  edited.sets[0].weight = 137.5;
  stop(b);
  assert.equal(edited.sets[0].weight, 137.5);
  const c = phone();
  const ticked = c.plan(SAT);
  c.sync();
  ticked.sets[0].done = true;
  stop(c);
  assert.deepEqual(rows(ticked), WEEK[1]);
});

test('never starts silently on an old or guessed e1RM', () => {
  const prefill = (kind) => ({ kind, e1rm: 148.5, best: null });
  assert.equal(e1rmCheck(SAVED, prefill('none'), FRI), null, 'set today: fine');
  assert.equal(e1rmCheck({ ...SAVED, savedOn: '2026-09-25' }, prefill('recent'), FRI), null, 'exactly 8 weeks: fine');
  assert.equal(e1rmCheck({ ...SAVED, savedOn: '2026-09-24' }, prefill('recent'), FRI), 'stale');
  assert.equal(e1rmCheck(null, prefill('recent'), FRI), null);
  assert.equal(e1rmCheck(null, prefill('stale'), FRI), 'stale');
  assert.equal(e1rmCheck(null, prefill('none'), FRI), 'none');
  assert.equal(e1rmCheck({ e1rm: 148.5, drop: 0.1, week: 0 }, prefill('stale'), FRI), 'stale', 'only the drop was saved: the e1RM is still the old guess');
});

// ---------- which day ----------
test('only the next Deadlift day gets the week; later days and past days are left alone', () => {
  const w = phone();
  const past = w.plan('2026-11-14');
  const next = w.plan(SAT);
  const later = w.plan(SAT2);
  w.sync();
  assert.equal(w.program.appliedOn, SAT);
  assert.deepEqual(rows(next), WEEK[1]);
  assert.deepEqual(rows(later), [[100, 5, undefined], [100, 5, undefined]]);
  assert.deepEqual(rows(past), [[100, 5, undefined], [100, 5, undefined]]);
  assert.equal(w.dl(SAT3).program, undefined, 'nor a later day that is only in the plan');
});

test('today counts; a day whose Deadlift already has a ticked set does not', () => {
  const w = phone();
  const today = w.plan(FRI);
  w.sync();
  assert.equal(w.program.appliedOn, FRI);
  assert.deepEqual(rows(today), WEEK[1]);
  const t = phone();
  const logged = t.plan(FRI);
  logged.sets[1].done = true;
  const before = structuredClone(logged);
  t.sync();
  assert.deepEqual(logged, before, 'the day with a ticked set is untouched');
  assert.equal(t.program.appliedOn, SAT);
});

test('a planned day is only filled in when it is looked at: following alone saves no day', () => {
  const w = phone().sync();
  assert.equal(w.saved.size, 0);
  assert.equal(w.writes, 0);
  const day = w.day(SAT);
  assert.deepEqual(rows(day.exercises.find((e) => e.name === 'Deadlift')), WEEK[1]);
  assert.deepEqual(day.exercises.map((e) => e.name), DEFAULT_TEMPLATES.Lower.map((t) => t.name), 'the rest of the plan as it was');
});

test('no Deadlift anywhere: following waits, and says so', () => {
  const w = phone({ week: { mon: 'Push' } }).sync();
  assert.equal(w.program.appliedOn, undefined);
  assert.equal(followText(DL, w.program), 'Following - Week 1 of 4 - no Deadlift day planned');
  const added = w.plan('2026-11-26');
  w.sync();
  assert.deepEqual(rows(added), WEEK[1], 'a Deadlift added to a day gets the week');
});

test('other deadlifts (Romanian, dumbbell) are never filled in', () => {
  const w = phone({ week: {} });
  const names = ['Romanian Deadlift', 'Dumbbell Deadlift', 'DB Deadlift'];
  const s = { ...newSession(SAT, DEFAULT_SETTINGS, 'Lower'), exercises: names.map((n) => newExercise(n, [{ weight: 40, reps: 10 }])) };
  w.saved.set(SAT, s);
  w.sync();
  assert.equal(w.program.appliedOn, undefined);
  assert.ok(s.exercises.every((e) => !e.program && e.sets.length === 1));
});

test('nextLiftDay: the plan in force, saved days win over it', () => {
  const ctx = { lift: DL, today: FRI, sessions: [], getSession: () => null, schedule: [{ from: '2026-11-01', days: DEFAULT_WEEK }], templates: DEFAULT_TEMPLATES };
  assert.equal(nextLiftDay(ctx), SAT);
  const rest = newSession(SAT, DEFAULT_SETTINGS, 'Break');
  assert.equal(nextLiftDay({ ...ctx, sessions: [rest], getSession: (d) => (d === SAT ? rest : null) }), SAT2, 'that Saturday became a rest day');
});

// ---------- once ----------
test('what is applied is exactly what "Use this week" builds, with the RPE note and your own note lines', () => {
  const w = phone();
  const ex = w.plan(SAT);
  const byHand = applyWeek({ lift: DL, week: prescription(DL, 160, 0.15, 'kg').weeks[0], date: SAT, existing: structuredClone(w.saved.get(SAT)), settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: FRI }).exercise;
  w.sync();
  assert.deepEqual(ex.sets, byHand.sets);
  assert.equal(ex.note, 'Conventional Deadlift week 1 Base · top set 1 × 3 at 83%, RPE 7.5\nHook grip');
  assert.equal(ex.note, byHand.note);
});

test('idempotent: syncing again changes nothing and writes nothing', () => {
  const w = phone();
  w.plan(SAT);
  w.sync();
  const before = structuredClone([w.program, [...w.saved]]);
  w.writes = 0;
  w.sync().sync().sync(SAT);
  assert.equal(w.writes, 0);
  assert.deepEqual([w.program, [...w.saved]], before);
});

test('your edits are never overwritten: changed, added and removed sets stay, also after a new e1RM or a skipped week', () => {
  const edits = {
    weight: (ex) => { ex.sets[0].weight = 150; },
    removed: (ex) => { ex.sets.pop(); },
    added: (ex) => { ex.sets.push({ weight: 60, reps: 8, done: false, type: 'working' }); },
  };
  for (const [name, edit] of Object.entries(edits)) {
    const w = phone();
    const ex = w.plan(SAT);
    w.sync();
    edit(ex);
    const mine = structuredClone(ex.sets);
    w.sync();
    assert.deepEqual(ex.sets, mine, name);
    w.program = { ...w.program, e1rm: 200 };
    w.sync();
    assert.deepEqual(ex.sets, mine, `${name}, new e1RM`);
    w.program = skipWeek(DL, w.program, 2000);
    w.sync();
    assert.deepEqual(ex.sets, mine, `${name}, skipped week`);
    assert.equal(w.program.appliedOn, SAT2, 'the next week goes on the day after');
    w.program = backWeek(DL, w.program, 3000);
    w.sync();
    assert.deepEqual(ex.sets, mine, `${name}, back a week`);
  }
});

test('a new e1RM or drop updates the applied day while its sets are as the program wrote them', () => {
  const w = phone();
  const ex = w.plan(SAT);
  w.sync();
  w.program = { ...w.program, drop: 0.1 };
  w.sync();
  assert.deepEqual(ex.sets.map((s) => s.weight), [132.5, 120, 120, 120]);
  patchSession(w.saved.get(SAT), undoPatch(DL, SAT, ex));
  assert.deepEqual(ex.sets.map((s) => s.weight), [100, 100], 'Undo still goes back to your own sets');
});

// ---------- undo ----------
test('Undo restores the sets and note from before, and the week moves to the next Deadlift day', () => {
  const w = phone();
  const ex = w.plan(SAT);
  const before = structuredClone(ex);
  w.sync();
  assert.equal(isApplied(ex), true);
  patchSession(w.saved.get(SAT), undoPatch(DL, SAT, ex));
  assert.deepEqual(ex.sets, before.sets);
  assert.equal(ex.note, 'Hook grip');
  assert.equal(isApplied(ex), false);
  w.sync();
  assert.deepEqual(ex.sets, before.sets, 'never put back on that day');
  assert.equal(w.program.appliedOn, SAT2);
  assert.deepEqual(rows(w.dl(SAT2)), WEEK[1]);
});

test('Undo keeps a note line you added after the week was applied', () => {
  const w = phone();
  const ex = w.plan(SAT);
  w.sync();
  ex.note += '\nBelt on';
  patchSession(w.saved.get(SAT), undoPatch(DL, SAT, ex));
  assert.equal(ex.note, 'Hook grip\nBelt on');
});

test('Undo never removes a ticked set', () => {
  const w = phone();
  const ex = w.plan(SAT);
  w.sync();
  ex.sets[1].done = true;
  assert.equal(undoPatch(DL, SAT, ex), null);
});

// ---------- moving on ----------
test('a week is done when its top set is ticked on a finished workout: back-offs are optional', () => {
  const w = phone().train(SAT, { back: false });
  assert.deepEqual([w.program.current, w.program.week, w.program.done.map((d) => [d.week, d.on])], [2, 1, [[1, SAT]]]);
  assert.equal(w.program.appliedOn, SAT2);
  assert.deepEqual(rows(w.dl(SAT2)), WEEK[2]);
  assert.deepEqual(rows(w.dl(SAT)), WEEK[1], 'the trained day keeps its sets');
});

test('mid-workout (not finished) nothing moves; the next day counts it as done', () => {
  const w = phone().train(SAT, { finish: false });
  assert.deepEqual([w.program.current, w.program.appliedOn], [1, SAT]);
  assert.equal(w.dl(SAT2).program, undefined, 'the week is not on two days');
  w.sync('2026-11-22');
  assert.deepEqual([w.program.current, w.program.appliedOn], [2, SAT2]);
});

test('finished without the top set: the same week again, on the next Deadlift day', () => {
  const w = phone().train(SAT, { top: false });
  assert.deepEqual([w.program.current, w.program.appliedOn, w.program.done], [1, SAT2, undefined]);
  assert.deepEqual(rows(w.dl(SAT2)), WEEK[1]);
  assert.deepEqual(rows(w.dl(SAT)), WEEK[1], 'the finished day is left as it is');
});

test('a missed day: the week waits for the next Deadlift, and the past day is not touched', () => {
  const w = phone();
  const missed = w.plan(SAT);
  w.sync();
  const before = structuredClone(missed);
  w.sync('2026-11-23');
  assert.deepEqual([w.program.current, w.program.appliedOn], [1, SAT2]);
  assert.deepEqual(missed, before);
  // Logged late: the top set ticked on that past day still counts.
  missed.sets[0].done = true;
  w.sync('2026-11-23');
  assert.deepEqual([w.program.current, w.program.appliedOn], [2, SAT2]);
  assert.deepEqual(rows(w.dl(SAT2)), WEEK[2]);
});

test('unticked again straight after finishing: the week is open again and the next day goes back', () => {
  const w = phone();
  const next = w.plan(SAT2);
  w.train(SAT);
  assert.deepEqual(rows(next), WEEK[2]);
  w.dl(SAT).sets[0].done = false;
  w.saved.get(SAT).finishedAt = null;
  w.sync();
  assert.deepEqual([w.program.current, w.program.week, w.program.appliedOn, w.program.done], [1, 0, SAT, undefined]);
  assert.deepEqual(rows(next), [[100, 5, undefined], [100, 5, undefined]]);
});

test('retargets when the Deadlift moves: removed, plan changed, template changed, or an earlier day added', () => {
  const w = phone().sync();
  w.schedule = [{ from: '2026-11-01', days: { ...DEFAULT_WEEK, sat: 'Push', mon: 'Lower' } }];
  w.sync();
  assert.equal(w.program.appliedOn, '2026-11-23', 'Lower moved from Saturday to Monday');
  assert.equal(w.day(SAT).type, 'Push', 'and Saturday follows the plan');
  w.templates = { ...DEFAULT_TEMPLATES, Lower: DEFAULT_TEMPLATES.Lower.slice(1), Pull: [...DEFAULT_TEMPLATES.Pull, DEFAULT_TEMPLATES.Lower[0]] };
  w.sync();
  assert.equal(w.program.appliedOn, '2026-11-24', 'Deadlift moved to the Pull template (Tuesday)');

  const r = phone();
  r.plan(SAT);
  r.sync();
  r.saved.get(SAT).exercises.shift();
  r.sync();
  assert.equal(r.program.appliedOn, SAT2, 'removed from the day');

  const e = phone();
  const later = e.plan(SAT);
  e.sync();
  const earlier = e.plan(FRI, [[90, 5]], 'Upper');
  e.sync();
  assert.deepEqual(rows(earlier), WEEK[1]);
  assert.deepEqual(rows(later), [[100, 5, undefined], [100, 5, undefined]], 'one day only: the later one goes back');
});

test('four weeks in a row, then the cycle is done: following stops', () => {
  const w = phone();
  [SAT, SAT2, SAT3].forEach((d, i) => { w.train(d); assert.equal(w.program.current, i + 2); });
  w.sync(SAT4);
  assert.deepEqual(rows(w.dl(SAT4)), WEEK[4]);
  assert.equal(w.program.week, 3, 'Cycle done is not shown before week 4 is trained');
  w.train(SAT4);
  assert.deepEqual([w.program.following, w.program.current, w.program.appliedOn, w.program.week], [undefined, undefined, undefined, 4]);
  assert.deepEqual(w.program.done.map((d) => d.week), [1, 2, 3, 4]);
  assert.equal(followText(DL, w.program), 'Not following');
  assert.equal(w.dl(SAT5).program, undefined);
  // A new cycle starts clean: last cycle's ticked sets don't count for it.
  w.program = startFollowing(w.program, 9000);
  w.sync();
  assert.deepEqual([w.program.current, w.program.appliedOn, w.program.done], [1, SAT5, undefined]);
});

// ---------- controls ----------
test('Skip and Go back change the week on the same day, between Week 1 and Week 4', () => {
  const w = phone();
  const ex = w.plan(SAT);
  w.sync();
  w.program = skipWeek(DL, w.program, 2000);
  w.sync();
  assert.deepEqual(rows(ex), WEEK[2]);
  assert.equal(w.program.appliedOn, SAT);
  w.program = backWeek(DL, w.program, 3000);
  w.sync();
  assert.deepEqual(rows(ex), WEEK[1]);
  assert.equal(backWeek(DL, w.program, 4000).current, 1);
  assert.equal(skipWeek(DL, { ...w.program, current: 4 }, 4000).current, 4);
  patchSession(w.saved.get(SAT), undoPatch(DL, SAT, ex));
  assert.deepEqual(ex.sets.map((s) => s.weight), [100, 100], 'Undo goes back to your own sets, not to another week');
});

test('Go back after a done week: it is trained again and not counted from the old day', () => {
  const w = phone().train(SAT);
  w.program = backWeek(DL, w.program, 2000);
  w.sync();
  assert.deepEqual([w.program.current, w.program.appliedOn], [1, SAT2]);
  w.train(SAT2);
  assert.equal(w.program.current, 2);
});

test('Repeat this week: after its next workout it stays on that week once', () => {
  const w = phone().sync();
  w.program = toggleRepeat(w.program);
  w.train(SAT);
  assert.deepEqual([w.program.current, w.program.appliedOn, w.program.repeat], [1, SAT2, undefined]);
  w.train(SAT2);
  assert.equal(w.program.current, 2);
  assert.equal(toggleRepeat(toggleRepeat(w.program)).repeat, undefined, 'tapped again: off');
});

// ---------- conflicts ----------
test('on a program card the +1 rep suggestion is hidden and the targets are the program’s', () => {
  const w = phone();
  const ex = w.plan(SAT);
  assert.equal(hidesSuggestion(ex), false);
  w.sync();
  assert.equal(hidesSuggestion(ex), true);
  ex.sets[0].weight = 150;
  ex.sets.push({ weight: 60, reps: 8, done: false, type: 'working' });
  assert.deepEqual(programTargets(ex).map((t) => t && [t.weight, t.reps]), [[140 - 7.5, 3], [112.5, 4], [112.5, 4], [112.5, 4], null]);
  patchSession(w.saved.get(SAT), undoPatch(DL, SAT, ex));
  assert.equal(hidesSuggestion(ex), false);
  assert.equal(programTargets(ex), null);
});

test('rest times stay: the day’s own and the saved per-exercise ones', () => {
  const w = phone();
  const ex = w.plan(SAT);
  Object.assign(ex, { restSeconds: 200, restNext: 120, restNextOnce: true });
  w.sync();
  assert.equal(baseRest(ex, 'compound', DEFAULT_SETTINGS, null), 200);
  assert.equal(restBeforeNext(ex, DEFAULT_SETTINGS, null), 120);
  assert.equal(baseRest({ ...ex, restSeconds: null }, 'compound', DEFAULT_SETTINGS, { restSeconds: 240 }), 240);
});

test('the volume flag: a followed week counts for a Volume PR like any working sets', () => {
  const w = phone();
  const old = w.plan('2026-11-14', [[120, 3], [100, 4], [100, 4], [100, 4]]); // 1,560 kg
  old.sets.forEach((s) => { s.done = true; });
  w.train(SAT); // 1,747.5 kg on the same 4 sets
  const pr = volumePRsForSession([...w.saved.values()], w.saved.get(SAT), SAT);
  assert.deepEqual([...pr.values()].map((c) => [c.volume, c.record.volume]), [[1747.5, 1560]]);
});

test('lb: the week is applied in 5 lb steps, stored as kg', () => {
  const w = phone();
  w.unit = 'lb';
  const ex = w.plan(SAT);
  w.sync();
  assert.deepEqual(ex.sets.map((s) => s.weight), [133.8097, 113.3981, 113.3981, 113.3981]); // 295 and 250 lb
});

test('"Use this week" by hand clears the mark of a followed week', () => {
  const w = phone();
  w.plan(SAT);
  w.sync();
  const r = applyWeek({ lift: DL, week: prescription(DL, 160, 0.15, 'kg').weeks[2], date: SAT, existing: w.saved.get(SAT), settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: FRI });
  assert.equal(r.exercise.program, undefined);
});

// ---------- data ----------
test('a copied or repeated Deadlift never inherits the mark', () => {
  const w = phone().train(SAT);
  const next = plannedExercise('Deadlift', null, [...w.saved.values()], SAT3, SAT2);
  assert.equal(next.program, undefined);
});

test('export and import: following carries on exactly where it was, Undo included', () => {
  const w = phone();
  const ex = w.plan(SAT2);
  w.train(SAT);
  const file = JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, settings: { programs: { deadlift: w.program } }, sessions: [...w.saved.values()] }));
  const back = migrateBackup(file, SAT);
  assert.deepEqual(back.settings.programs.deadlift, w.program);
  const n = phone({ program: back.settings.programs.deadlift });
  back.sessions.forEach((s) => n.saved.set(s.date, s));
  n.sync(SAT);
  assert.equal(n.writes, 0, 'nothing is applied twice');
  const same = n.dl(SAT2);
  assert.deepEqual(same.program, ex.program);
  patchSession(n.saved.get(SAT2), undoPatch(DL, SAT2, same));
  assert.deepEqual(same.sets.map((s) => [s.weight, s.reps]), [[100, 5], [100, 5]]);
});

test('old files import unchanged: no follow state, no marks, still schema 12', () => {
  const old = { e1rm: 160, drop: 0.1, week: 2, savedOn: FRI };
  const file = { schemaVersion: 12, settings: { programs: { deadlift: old } }, sessions: [{ date: FRI, type: 'Lower', exercises: [{ name: 'Deadlift', sets: [{ weight: 140, reps: 2, done: true, type: 'working', label: 'top' }] }] }] };
  const r = migrateBackup(file, FRI);
  assert.deepEqual(r.settings.programs.deadlift, old);
  assert.equal('program' in r.sessions[0].exercises[0], false);
  assert.equal(SCHEMA_VERSION, 12);
  // An even older one (schema 4, before programs).
  const v4 = migrateBackup({ schemaVersion: 4, settings: {}, sessions: [{ date: FRI, type: 'Lower', exercises: [{ name: 'Deadlift', sets: [{ weight: 100, reps: 5, done: true }] }] }] }, FRI);
  assert.equal(v4.settings.programs, undefined);
  assert.equal('program' in v4.sessions[0].exercises[0], false);
});

test('broken or hostile follow fields are dropped, the rest is kept', () => {
  const base = { e1rm: 160, drop: 0.15, week: 1 };
  const clean = (x) => normalizePrograms({ deadlift: { ...base, ...x } }).deadlift;
  assert.deepEqual(clean({ following: true, current: 9, run: 5 }), base, 'a week that does not exist: not following');
  assert.deepEqual(clean({ following: 'yes', current: 2, run: 5 }), base);
  assert.deepEqual(clean({ following: true, current: 2, run: 5, appliedOn: '2026-13-01', done: [{ week: 1, on: 'x', run: 5 }, 7, { week: 1, on: FRI, run: 5, x: 1 }], repeat: 1 }),
    { ...base, following: true, current: 2, run: 5, done: [{ week: 1, on: FRI, run: 5 }] });
  const mark = (program) => normalizeSession({ date: FRI, exercises: [{ name: 'Deadlift', sets: [], program }] }).exercises[0].program;
  for (const bad of [null, 'x', [], { lift: 'squat', week: 1, run: 1 }, { lift: '__proto__', week: 1, run: 1 }, { lift: 'deadlift', week: 7, run: 1 }, { lift: 'deadlift', week: 1, run: 1 }]) assert.equal(mark(bad), undefined, JSON.stringify(bad));
  assert.deepEqual(mark({ lift: 'deadlift', week: 2, run: 1, off: true, before: 'x' }), { lift: 'deadlift', week: 2, run: 1, off: true });
  const kept = mark({ lift: 'deadlift', week: 2, run: 1, top: [140, 2], back: [120, 3, 3], before: { sets: [{ weight: 100, reps: 5, done: true, evil: 1 }], note: 'a' } });
  assert.deepEqual(kept, { lift: 'deadlift', week: 2, run: 1, top: [140, 2], back: [120, 3, 3], before: { sets: [{ weight: 100, reps: 5, done: false, type: 'working' }], note: 'a' } });
});

test('pre-migration snapshots keep the follow state and the marks', () => {
  const w = phone();
  w.plan(SAT);
  w.sync();
  const raw = { sessions: [...w.saved.values()], exercises: [], body: [], meta: { settings: { ...DEFAULT_SETTINGS, programs: { deadlift: w.program } }, schemaVersion: SCHEMA_VERSION } };
  const plan = migrateStored(raw, { today: FRI });
  verifyMigration(raw, plan);
  assert.deepEqual(plan.state.settings.programs.deadlift, w.program, 'read back on every start');
  const back = migrateBackup(JSON.parse(JSON.stringify(snapshotToBackup(makeSnapshot(raw, SCHEMA_VERSION, 1)))), FRI);
  assert.deepEqual(back.settings.programs.deadlift, w.program);
  assert.deepEqual(back.sessions[0].exercises[0].program, w.saved.get(SAT).exercises[0].program);
});

test('after a followed cycle the new e1RM comes from what was lifted', () => {
  const w = phone();
  [SAT, SAT2, SAT3, SAT4].forEach((d) => w.train(d));
  const p = e1rmPrefill([...w.saved.values()], DL, SAT4);
  assert.equal(p.kind, 'recent');
  assert.equal(Math.round(p.e1rm * 100) / 100, 149.33); // 140 × 2 → 140 × (1 + 2/30)
});
