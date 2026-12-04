// 1.19: weights and body measurements in their own units, natural pound steps; the new settings stay optional.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  setUnits, setLengthUnits, units, wUnit, lUnit, dUnit, fmtW, fmtLU, toShownL, parseShownL, fromShownW, KG_PER_LB, naturalStep, bumpWeight,
  STEP_CHOICES, fmtD,
} from '../js/units.js';
import { pickSettings, DEFAULT_SETTINGS, migrateBackup, SCHEMA_VERSION, newSession } from '../js/model.js';
import { normalizeCatalogRecord } from '../js/library.js';
import { parseRestInput } from '../js/rest.js';

const lb = (n) => Math.round(n * KG_PER_LB * 10000) / 10000; // a pound value as stored (kg)
const inLb = (kg) => Math.round((kg / KG_PER_LB) * 1000) / 1000;
const reset = () => { setUnits('kg'); setLengthUnits(null); };

test('lb steppers jump by natural pound steps: exactly 5 or 2.5 lb, counted in pounds', () => {
  assert.equal(inLb(bumpWeight(lb(225), 1, lb(5), 'lb')), 230);
  assert.equal(inLb(bumpWeight(lb(225), -1, lb(5), 'lb')), 220);
  assert.equal(inLb(bumpWeight(lb(71.65), 1, lb(5), 'lb')), 76.65, 'exactly 5 lb from any weight');
  assert.equal(inLb(bumpWeight(100, 1, lb(5), 'lb')), 225.46, '100 kg = 220.46 lb, + 5 lb');
  assert.equal(inLb(bumpWeight(lb(135), 1, lb(2.5), 'lb')), 137.5, '2.5 lb steps');
  assert.equal(inLb(bumpWeight(lb(135), -1, lb(2.5), 'lb')), 132.5);
  assert.equal(bumpWeight(lb(2.5), -1, lb(5), 'lb'), 0, 'never below 0');
  assert.equal(bumpWeight(null, 1, lb(5), 'lb'), lb(5), 'from empty');
  // Ten taps from 135 lb: exactly 185 lb, no drift.
  let w = lb(135);
  for (let i = 0; i < 10; i++) w = bumpWeight(w, 1, lb(5), 'lb');
  assert.equal(inLb(w), 185);
  assert.equal(fromShownW(185, 'lb'), w, 'stored as 185 lb exactly');
});

test('lb: a kg step (e.g. 2.5 kg = 5.51 lb, set before switching) becomes the nearest natural pound step', () => {
  assert.equal(naturalStep(2.5, 'lb'), lb(5));
  assert.equal(naturalStep(1, 'lb'), lb(2.5));
  assert.equal(naturalStep(5, 'lb'), lb(10));
  assert.equal(naturalStep(lb(5), 'lb'), lb(5), 'a pound step stays');
  assert.equal(inLb(bumpWeight(lb(135), 1, 2.5, 'lb')), 140, 'not 140.51: a 2.5 kg step steps as 5 lb');
  for (const c of STEP_CHOICES.lb) assert.equal(naturalStep(c.kg, 'lb'), c.kg);
});

test('kg is unchanged: it adds the step; a pound step becomes its kg counterpart', () => {
  assert.equal(bumpWeight(101.3, 1, 2.5, 'kg'), 103.8);
  assert.equal(bumpWeight(100, -1, 2.5, 'kg'), 97.5);
  assert.equal(naturalStep(lb(5), 'kg'), 2.5);
  assert.equal(naturalStep(lb(2.5), 'kg'), 1);
  assert.equal(naturalStep(1.25, 'kg'), 1.25, 'a custom kg step is kept');
});

test('weights and body measurements have their own units; switching changes display only', () => {
  try {
    reset();
    assert.deepEqual([wUnit(), lUnit(), dUnit()], ['kg', 'cm', 'km']);
    setUnits('lb');
    assert.deepEqual([wUnit(), lUnit(), dUnit()], ['lb', 'in', 'mi'], 'unset: measurements follow the weights (as before)');
    setLengthUnits('cm');
    assert.deepEqual([units(), lUnit(), dUnit()], ['lb', 'cm', 'km'], 'lb for lifting, cm for the body');
    assert.equal(fmtLU(81.3), '81.3 cm');
    assert.equal(parseShownL('81.3'), 81.3);
    setUnits('kg');
    setLengthUnits('in');
    assert.deepEqual([wUnit(), lUnit(), dUnit()], ['kg', 'in', 'mi']);
    assert.equal(fmtLU(81.28), '32 in');
    assert.equal(parseShownL('32'), 81.28, 'typed inches are stored as cm');
    assert.equal(fmtW(100), '100', 'weights stay in kg');
    assert.equal(fmtD(16.09344), '10', 'distance follows the measurements');
    // The old call style (a weight unit) still works.
    assert.equal(Math.round(toShownL(2.54, 'lb') * 100) / 100, 1);
    assert.equal(toShownL(2.54, 'kg'), 2.54);
  } finally { reset(); }
});

test('new settings are optional and checked: rest lengths and the measurement unit', () => {
  assert.deepEqual([DEFAULT_SETTINGS.restCompound, DEFAULT_SETTINGS.restIsolation, DEFAULT_SETTINGS.restHeavyBonus, DEFAULT_SETTINGS.restBetweenExercises, DEFAULT_SETTINGS.lengthUnit],
    [150, 75, 30, 90, null]);
  assert.deepEqual(pickSettings({ restCompound: 180, restIsolation: 60, restHeavyBonus: 0, restBetweenExercises: 120, lengthUnit: 'in' }),
    { restCompound: 180, restIsolation: 60, restHeavyBonus: 0, restBetweenExercises: 120, lengthUnit: 'in' });
  assert.deepEqual(pickSettings({ restCompound: 5, restIsolation: 'x', restHeavyBonus: 400, restBetweenExercises: 1.5, lengthUnit: 'ft' }), {}, 'bad values are dropped');
  assert.deepEqual(pickSettings({}), {}, 'an older backup without them: nothing added');
  const back = migrateBackup({ schemaVersion: SCHEMA_VERSION, settings: { restCompound: 200, lengthUnit: 'cm' }, sessions: [newSession('2026-11-20')] }, '2026-11-20');
  assert.deepEqual([back.settings.restCompound, back.settings.lengthUnit], [200, 'cm'], 'export → import keeps them');
  assert.equal(SCHEMA_VERSION, 12, 'no data-format change');
});

test('compound/isolation is an optional field on the exercise record', () => {
  assert.equal(normalizeCatalogRecord({ name: 'Zottman Row', primary: ['Back'], mechanic: 'compound' }).mechanic, 'compound');
  assert.equal('mechanic' in normalizeCatalogRecord({ name: 'Zottman Row', primary: ['Back'] }), false, 'absent until you choose');
  assert.equal('mechanic' in normalizeCatalogRecord({ name: 'Zottman Row', primary: ['Back'], mechanic: 'big' }), false);
});

test('typed rest: "2:30" or seconds', () => {
  assert.equal(parseRestInput('2:30'), 150);
  assert.equal(parseRestInput('1:15'), 75);
  assert.equal(parseRestInput('90'), 90);
  assert.equal(parseRestInput('0'), 0);
  for (const bad of ['', '2:3', '2:60', 'abc', '1:30:00', '-5']) assert.equal(parseRestInput(bad), null, bad);
});
