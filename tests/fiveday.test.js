// 1.21: the "5-day" split preset (types.js FIVE_DAY): Mon–Fri with their own templates, Sat and Sun rest. Applying it is
// your choice (Planner → Start from a split); nothing changes until then, and your own types and templates are never
// rewritten by it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESETS, FIVE_DAY, applyPreset, defaultTypes, addType, setTypes, BREAK } from '../js/types.js';
import { normalizeTemplates, DEFAULT_TEMPLATES } from '../js/model.js';
import { exercisesFromTemplate } from '../js/plan.js';
import { activityFor } from '../js/cardio.js';
import { withSupplement } from '../js/supplement.js';
import { normaliseName, ALIASES } from '../js/library.js';
import { slotId } from '../js/slotdata.js';

const LIB = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url)));
const ALL = withSupplement(LIB, normaliseName);
const byNorm = new Map(ALL.map((e) => [normaliseName(e.name), e]));
const byId = new Map(ALL.map((e) => [e.id, e]));
/** The library entry a template name is: an exact (normalised) name, or a built-in name's alias. */
const entryOf = (name) => byNorm.get(normaliseName(name)) ?? byId.get(ALIASES[name.toLowerCase()]) ?? null;

/** The preset's templates as stored (its type ids must be known first, as the store does). */
const stored = (r) => { setTypes(r.types); return normalizeTemplates(r.templates); };
const rows = (items) => items.map((it) => (it.kind === 'cardio'
  ? [it.name, 'cardio', it.minutes]
  : [it.name, it.sets, it.repsMin, it.repsMax, ...(it.heavy ? ['Heavy'] : []), ...(it.note ? [it.note] : []), ...(it.bodyweight ? ['BW'] : [])]));

test('the split: five types Mon–Fri, rest at the weekend, every item as asked', () => {
  assert.equal(PRESETS.five.label, '5-day split');
  assert.equal(FIVE_DAY.title, '5-day: Legs + Shoulders / Back + Biceps / Chest + Triceps / Legs + Shoulders / Chest + Back + Arms');
  const r = applyPreset(defaultTypes(), normalizeTemplates(null), 'five');
  const name = (id) => r.types.find((t) => t.id === id).name;
  assert.deepEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => (r.week[d] === BREAK ? BREAK : name(r.week[d]))),
    ['Legs + Shoulders A', 'Back + Biceps', 'Chest + Triceps', 'Legs + Shoulders B', 'Chest + Back + Arms', BREAK, BREAK]);
  const t = stored(r);
  const tpl = (day) => rows(t[r.week[day]]);
  assert.deepEqual(tpl('mon'), [
    ['Leg Press', 3, 8, 10, 'Heavy'], ['Bulgarian Split Squat', 3, 8, 12, 'Each leg'], ['Leg Extension', 3, 12, 15], ['Leg Curl', 3, 12, 15],
    ['Calf Raise', 3, 12, 15], ['Machine Shoulder (Military) Press', 3, 6, 10, 'Heavy'], ['Lateral Raise', 4, 12, 15], ['Treadmill', 'cardio', 20]]);
  assert.deepEqual(tpl('tue'), [
    ['Wide-Grip Lat Pulldown', 3, 8, 10], ['Pronated Machine Row', 3, 8, 10], ['One-Arm Dumbbell Row', 3, 10, 10], ['Reverse Machine Flyes', 3, 15, 15],
    ['Dumbbell Shrug', 3, 12, 12], ['Biceps Curl', 3, 10, 12], ['Hammer Curls', 2, 10, 12], ['Treadmill', 'cardio', 20]]);
  assert.deepEqual(tpl('wed'), [
    ['Incline DB Press', 4, 4, 8, 'Heavy'], ['Machine Bench Press', 3, 8, 12], ['Pec Deck', 3, 12, 15], ['Pushups', 3, null, null, 'Every set to failure', 'BW'],
    ['Single-Arm Cable Triceps Pushdown', 3, 10, 12], ['Single-Arm Cable Overhead Triceps Extension', 3, 10, 12], ['Treadmill', 'cardio', 20]]);
  assert.deepEqual(tpl('thu'), [
    ['Leg Press', 4, 10, 12], ['Leg Extension', 3, 12, 15], ['Leg Curl', 3, 12, 15], ['Calf Raise', 3, 15, 15],
    ['Machine Shoulder (Military) Press', 3, 6, 10], ['Lateral Raise', 4, 15, 15], ['Face Pull', 3, 15, 15], ['Treadmill', 'cardio', 20]]);
  assert.deepEqual(tpl('fri'), [
    ['V-Bar Pulldown', 3, 10, 10], ['Incline DB Press', 3, 8, 12], ['Supinated Machine Row', 3, 10, 10], ['Pec Deck', 3, 8, 12],
    ['One Arm Dumbbell Preacher Curl', 3, 8, 12], ['Hammer Curls', 2, 10, 12], ['Triceps Pushdown', 4, 8, 12], ['Treadmill', 'cardio', 20]]);
});

test('every exercise is a library entry (or a built-in name that aliases one); Treadmill is the cardio activity', () => {
  for (const def of FIVE_DAY.types) {
    for (const it of def.items) {
      if (it.kind === 'cardio') { assert.equal(activityFor(it.name)?.key, 'treadmill'); continue; }
      const e = entryOf(it.name);
      assert.ok(e, `${it.name} is in the library`);
      assert.equal(e.category === 'cardio', false);
    }
  }
  assert.equal(entryOf('Pushups').equipment, 'body only', 'push-ups are bodyweight');
  // The four the dataset doesn't have are supplement entries.
  for (const n of ['Pronated Machine Row', 'Supinated Machine Row', 'Single-Arm Cable Triceps Pushdown', 'Single-Arm Cable Overhead Triceps Extension']) {
    assert.match(entryOf(n).id, /^vane_/, `${n}: supplement`);
  }
});

test('Heavy days and light days of the same exercise are different slots', () => {
  const r = applyPreset(defaultTypes(), normalizeTemplates(null), 'five');
  const t = stored(r);
  const lp = (day) => t[r.week[day]].find((i) => i.name === 'Leg Press');
  assert.notEqual(lp('mon').slot, lp('thu').slot);
  assert.equal(lp('mon').slot, slotId(r.week.mon, 'Leg Press'));
  const inc = (day) => t[r.week[day]].find((i) => i.name === 'Incline DB Press');
  assert.notEqual(inc('wed').slot, inc('fri').slot);
  // A planned Monday: the Heavy tag and slot are on the day's Leg Press; Treadmill pre-filled with 20 min.
  const mon = exercisesFromTemplate(r.week.mon, t, [], '2026-11-23', '2026-11-20');
  assert.equal(mon[0].heavy, true);
  assert.equal(mon[0].slot, lp('mon').slot);
  assert.equal(mon[1].note, 'Each leg');
  assert.deepEqual([mon.at(-1).kind, mon.at(-1).cardio.minutes, mon.at(-1).cardio.done], ['cardio', 20, false]);
  const wed = exercisesFromTemplate(r.week.wed, t, [], '2026-11-25', '2026-11-20');
  const push = wed.find((e) => e.name === 'Pushups');
  assert.deepEqual([push.note, push.target.repsMin, push.sets.map((s) => s.weight)], ['Every set to failure', null, [0, 0, 0]]);
});

test('applying it leaves your own types and templates alone; your same-named types are not reused', () => {
  // You already have a "Back + Biceps" type with your own template.
  const { types: mine, type } = addType(defaultTypes(), { name: 'Back + Biceps' });
  setTypes(mine);
  const templates = normalizeTemplates({ ...DEFAULT_TEMPLATES, [type.id]: [{ name: 'Pull-up', sets: 5, repsMin: 5, repsMax: 5 }] });
  assert.equal(templates[type.id].length, 1);
  const r = applyPreset(mine, templates, 'five');
  assert.deepEqual(r.templates[type.id], templates[type.id], 'your template is untouched');
  assert.equal(r.types.find((t) => t.id === type.id).hidden, true, 'and the type is hidden like any other lifting type (its history stays)');
  const ours = r.types.find((t) => t.id === r.week.tue);
  assert.notEqual(ours.id, type.id);
  assert.equal(ours.name, 'Back + Biceps (5-day)', 'a name clash gets “(5-day)”');
  for (const id of ['Push', 'Pull', 'Legs', 'Upper', 'Lower', 'Full body']) assert.deepEqual(r.templates[id], templates[id], `${id} template unchanged`);
  // Again later: the same types (same ids, so history and slots line up), and edits you made to them stay.
  const edited = { ...r.templates, [r.week.mon]: r.templates[r.week.mon].slice(0, 2) };
  const again = applyPreset(r.types.map((t) => (t.id === r.week.mon ? { ...t, hidden: true } : t)), edited, 'five');
  assert.deepEqual(Object.values(again.week), Object.values(r.week));
  assert.equal(again.templates[r.week.mon].length, 2, 'your edit to its template stays');
  assert.equal(again.types.find((t) => t.id === r.week.mon).hidden, false);
  // Distinct colours for the five.
  const colours = [r.week.mon, r.week.tue, r.week.wed, r.week.thu, r.week.fri].map((id) => r.types.find((t) => t.id === id).color);
  assert.equal(new Set(colours).size, 5);
});
