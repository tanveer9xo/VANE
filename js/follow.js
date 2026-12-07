// "Follow this program" (1.20.1): the current week goes on the next day with that lift, by itself. Pure functions — no
// DOM, no IndexedDB. The store runs syncProgram (store.js syncPrograms) on every screen change, so on opening the app or
// a day, and after a change to a day's exercises; a finished workout is picked up by the next of those. Tests in tests/follow.test.js.
//
// Program state, all optional, in settings.programs[lift] (programdata.js cleans it):
//   following: true · current: 1…4 · appliedOn: the one day the week is on · done: [{ week, on, run }] ·
//   repeat: true (stay on this week once more) · run: a number, new on start, skip and go back (so an older day's mark
//   never counts for the week you're on now)
// Mark on an exercise the program filled: ex.program = { lift, week, run, top: [kg, reps], back: [kg, reps, sets],
//   before: { sets, note } } (what Undo restores), or { lift, week, run, off: true } = leave this one alone (undone, or you
//   edited it and the program moved on).
//
// A day that's only in the weekly plan isn't saved by this: it's filled in when opened (fillDraft), like its template.
import { BREAK, isTrainingType } from './model.js';
import { isLiftExercise, prescription, weekSets, withNoteLine, withoutNoteLine, isStaleSave } from './programs.js';
import { scheduledFor, templateFor } from './plan.js';
import { isCompleteSet } from './stats.js';
import { addDays, formatDayTitle } from './dates.js';

const HORIZON = 366; // days ahead to look for the lift

const liftsIn = (lift, session) => (session?.exercises ?? []).filter((e) => e.kind !== 'cardio' && isLiftExercise(lift, e.name));
const hasTicks = (ex) => ex.sets.some((s) => s.done);

/** Is a program week on this exercise (and not undone)? */
export const isApplied = (ex) => !!ex?.program && !ex.program.off;
const markedIn = (lift, session) => liftsIn(lift, session).find((e) => isApplied(e) && e.program.lift === lift.id) ?? null;

// ---------- what a week writes, and taking it back ----------
const rxOf = (w) => ({ top: [w.top.kg, w.top.reps], back: [w.back.kg, w.back.reps, w.back.sets] });
const setsOf = ({ top, back }) => weekSets({ top: { kg: top[0], reps: top[1] }, back: { kg: back[0], reps: back[1], sets: back[2] } });
const sameSets = (a, b) => a.length === b.length && a.every((s, i) => ['weight', 'reps', 'done', 'type', 'label'].every((k) => s[k] === b[i][k]));
const isEdited = (ex) => !sameSets(ex.sets, setsOf(ex.program));

const weekOf = (lift, program, unit) => prescription(lift, program.e1rm, program.drop, unit).weeks[program.current - 1];

function applyPatch(lift, program, unit, date, ex) {
  const w = weekOf(lift, program, unit);
  return {
    date, exId: ex.id, sets: weekSets(w), note: withNoteLine(ex.note, lift, w),
    program: { lift: lift.id, week: w.n, run: program.run, ...rxOf(w), before: { sets: structuredClone(ex.sets), note: ex.note ?? '' } },
  };
}

/** The note without the program's line: as it was before, or your lines if you've changed it since. */
function noteBefore(lift, ex) {
  const { before, week } = ex.program;
  return ex.note === withNoteLine(before.note, lift, lift.weeks[week - 1]) ? before.note : withoutNoteLine(ex.note, lift);
}
const restorePatch = (lift, date, ex, program) => ({ date, exId: ex.id, sets: structuredClone(ex.program.before.sets), note: noteBefore(lift, ex), program });
const offMark = ({ lift, week, run }) => ({ lift, week, run, off: true });

/** "Undo" on the card: the sets and note from before. null once a set is ticked (nothing logged is ever removed). */
export function undoPatch(lift, date, ex) {
  return !isApplied(ex) || hasTicks(ex) ? null : restorePatch(lift, date, ex, offMark(ex.program));
}

/** The program moves off a day: your own sets come back, unless you've edited the week's sets: then those stay. */
const releasePatch = (lift, date, ex) => (isEdited(ex)
  ? { date, exId: ex.id, sets: ex.sets, note: ex.note, program: offMark(ex.program) }
  : restorePatch(lift, date, ex, null));

/** Write a patch into a session, in place (the Day screen may be holding it). */
export function patchSession(session, patch) {
  const ex = session?.exercises.find((e) => e.id === patch.exId);
  if (!ex) return;
  ex.sets = patch.sets;
  ex.note = patch.note;
  if (patch.program) ex.program = patch.program; else delete ex.program;
}

/** A day built from the plan and not saved yet: fill in the week if this is its day. */
export function fillDraft({ lift, program, session, unit }) {
  const ex = liftsIn(lift, session)[0];
  if (!program?.following || program.appliedOn !== session.date || !ex || ex.program) return;
  patchSession(session, applyPatch(lift, program, unit, session.date, ex));
}

// ---------- which day ----------
/**
 * The earliest day from today on that has the lift, no ticked sets of it, isn't finished and wasn't undone. Saved days
 * as they are; other days from the weekly plan and its template. null if there's none.
 */
export function nextLiftDay({ lift, today, sessions, getSession, schedule, templates, isOff = (ex) => !!ex.program?.off }) {
  const open = (s) => {
    const list = liftsIn(lift, s);
    return s.type !== BREAK && !s.finishedAt && list.length > 0 && !list.some((e) => hasTicks(e) || isOff(e));
  };
  const planned = (date) => {
    const type = scheduledFor(date, schedule);
    return isTrainingType(type) && templateFor(type, templates).some((t) => t.kind !== 'cardio' && isLiftExercise(lift, t.name));
  };
  // The weekly plan repeats, so past the last saved day a week is enough to know there's none.
  const lastSaved = sessions.reduce((d, s) => (s.date > d ? s.date : d), today);
  for (let i = 0, date = today; i <= HORIZON && date <= addDays(lastSaved, 7); i++, date = addDays(date, 1)) {
    const s = getSession(date);
    if (s ? open(s) : planned(date)) return date;
  }
  return null;
}

// ---------- moving on ----------
/** Done = the week's top set is ticked, on a finished workout or a past day. Back-off sets are optional. */
function weekDone(lift, session, { week, run }, today) {
  const ex = markedIn(lift, session);
  return !!ex && ex.program.week === week && ex.program.run === run
    && ex.sets.some((s) => s.label === 'top' && isCompleteSet(s)) && (!!session.finishedAt || session.date < today);
}

/** Drop empty optional fields, so a program that isn't followed looks exactly like one from 1.20. */
function tidy({ following, current, appliedOn, done, repeat, run, ...rest }) {
  const on = following === true;
  return {
    ...rest,
    ...(on ? { following, current } : {}),
    ...(on && appliedOn ? { appliedOn } : {}),
    ...(done?.length ? { done } : {}),
    ...(on && repeat ? { repeat } : {}),
    ...(on || done?.length ? { run } : {}),
  };
}

/**
 * Bring a program and the days up to date. Safe to run any number of times: the second run changes nothing.
 *   1. unticked again on the day itself → that week is open again
 *   2. the week is done → the next one (or the same one, with Repeat); after the last, following stops
 *   3. the week is put on the next day with the lift, and taken off any other day from today on
 * Ticked sets, finished workouts and past days are never changed; nor are sets you've edited.
 * → { program, patches: [{ date, exId, sets, note, program }] } (apply with patchSession)
 */
export function syncProgram({ lift, program, today, unit, sessions, getSession, schedule, templates }) {
  if (!program) return { program, patches: [] };
  let p = { ...program };
  const last = p.done?.at(-1);
  if (last && last.run === p.run && last.on === today && !weekDone(lift, getSession(today), last, today)) {
    const repeated = p.following && p.current === last.week;
    p = { ...p, following: true, current: last.week, week: p.done.at(-2)?.week ?? 0, done: p.done.slice(0, -1), repeat: repeated };
  }
  if (!p.following) return { program, patches: [] };

  for (let i = 0; i < lift.weeks.length && p.following; i++) {
    const counted = new Set((p.done ?? []).map((d) => d.on));
    const on = sessions.filter((s) => s.date <= today && !counted.has(s.date) && weekDone(lift, s, { week: p.current, run: p.run }, today))
      .map((s) => s.date).sort()[0];
    if (!on) break;
    p.done = [...(p.done ?? []), { week: p.current, on, run: p.run }];
    p.week = p.current;
    if (p.repeat) p.repeat = false;
    else if (p.current >= lift.weeks.length) p.following = false; // the cycle is done
    else p.current += 1;
  }

  const patches = new Map(); // exercise → its latest patch
  const now = (ex) => (patches.has(ex) ? { ...ex, ...patches.get(ex) } : ex);
  const isCurrent = (ex) => p.following && ex.program.week === p.current && ex.program.run === p.run;
  const ahead = sessions.filter((s) => s.date >= today && !s.finishedAt && markedIn(lift, s))
    .map((s) => ({ date: s.date, ex: markedIn(lift, s), started: liftsIn(lift, s).some(hasTicks) })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const waiting = ahead.filter((d) => !d.started);
  for (const d of waiting) if (!isCurrent(d.ex)) patches.set(d.ex, releasePatch(lift, d.date, d.ex));
  // A workout under way keeps its week until it's finished or the day is over.
  const started = ahead.find((d) => d.started && isCurrent(d.ex));
  const target = !p.following ? null : started?.date
    ?? nextLiftDay({ lift, today, sessions, getSession, schedule, templates, isOff: (ex) => !!now(ex).program?.off });
  for (const d of waiting) if (d.date !== target && !patches.has(d.ex)) patches.set(d.ex, releasePatch(lift, d.date, d.ex));
  p.appliedOn = target;

  const session = target && !started ? getSession(target) : null;
  if (session) {
    const ex = markedIn(lift, session) ?? liftsIn(lift, session)[0];
    const cur = now(ex);
    if (!isApplied(cur)) patches.set(ex, applyPatch(lift, p, unit, target, cur));
    else if (!isEdited(cur)) {
      // Already applied. Only a new e1RM, drop or unit changes the loads, and only while the sets are as written.
      const rx = rxOf(weekOf(lift, p, unit));
      if (!sameSets(setsOf(rx), cur.sets)) patches.set(ex, { date: target, exId: ex.id, sets: setsOf(rx), note: cur.note, program: { ...cur.program, ...rx } });
    }
  }
  return { program: tidy(p), patches: [...patches.values()] };
}

// ---------- the controls ----------
const newRun = (program, now) => Math.max(now, (program?.run ?? 0) + 1);

/** Follow from Week 1, with the e1RM and drop the program has. */
export const startFollowing = (program, now = Date.now()) => tidy({ ...program, week: 0, following: true, current: 1, run: newRun(program, now), done: [], appliedOn: null, repeat: false });

/** Stop: planned days get your own sets back; sets you've edited or ticked stay. → { program, patches } */
export function stopFollowing({ lift, program, sessions, today }) {
  const patches = sessions.filter((s) => s.date >= today && !s.finishedAt && !liftsIn(lift, s).some(hasTicks))
    .map((s) => [s.date, markedIn(lift, s)]).filter(([, ex]) => ex && !isEdited(ex)).map(([date, ex]) => restorePatch(lift, date, ex, null));
  return { program: tidy({ ...program, following: false, done: [] }), patches };
}

function toWeek(lift, program, week, now) {
  if (week < 1 || week > lift.weeks.length) return program;
  return tidy({ ...program, current: week, run: newRun(program, now), repeat: false });
}
export const skipWeek = (lift, program, now = Date.now()) => toWeek(lift, program, program.current + 1, now);
export const backWeek = (lift, program, now = Date.now()) => toWeek(lift, program, program.current - 1, now);
/** "Repeat this week": after this week's next workout it stays on the same week, once. Again = off. */
export const toggleRepeat = (program) => tidy({ ...program, repeat: !program.repeat });

// ---------- what the screens show ----------
/** "Following - Week 2 of 4 - applies on Sat 28 Nov" or "Not following". */
export function followText(lift, program) {
  if (!program?.following) return 'Not following';
  return `Following - Week ${program.current} of ${lift.weeks.length} - ${program.appliedOn ? `applies on ${formatDayTitle(program.appliedOn)}` : `no ${lift.exercise} day planned`}`;
}

/** Why following must ask first: 'stale' (an e1RM over 8 weeks old), 'none' (nothing logged, a default), or null. */
export function e1rmCheck(saved, prefill, today) {
  if (saved?.savedOn) return isStaleSave(saved, today) ? 'stale' : null;
  return prefill.kind === 'recent' ? null : prefill.kind;
}

/** The program's sets are the plan for this card: no "Aim for +1 rep" (also after "Use this week" by hand). */
export const hidesSuggestion = (ex) => isApplied(ex) || ex.sets.some((s) => s.label);

/** Next-set targets from the program, one per set (null = no target); null when this isn't a program card. */
export function programTargets(ex) {
  if (!hidesSuggestion(ex)) return null;
  const { top, back } = isApplied(ex) ? ex.program : {};
  const t = { top, backoff: back };
  return ex.sets.map((s) => (t[s.label] ? { weight: t[s.label][0], reps: t[s.label][1], adjusted: false } : null));
}
