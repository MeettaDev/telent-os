import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explainMatch, fitLevel } from './fit';

const route = {
  minGradeHs: null,
  minGradeUni: null,
  minTopik: null,
  boostGoals: null,
  boostFields: null,
};
const answers = {
  edu: 'hs_grad',
  goal: 'job',
  field: ['it'],
  grade: 'hs_450_499',
  topik: '0',
};

test('explainMatch: no preferences on the route gives null matches', () => {
  assert.deepEqual(explainMatch(route, answers), {
    goalMatch: null,
    fieldMatch: null,
    gradeMinimumChecked: false,
    minTopik: null,
  });
});

test('explainMatch: goal and field preferences match or miss', () => {
  const prefs = { ...route, boostGoals: ['job'], boostFields: ['it', 'auto'] };
  assert.equal(explainMatch(prefs, answers).goalMatch, true);
  assert.equal(explainMatch(prefs, answers).fieldMatch, true);
  const other = { ...answers, goal: 'degree', field: ['biz'] };
  assert.equal(explainMatch(prefs, other).goalMatch, false);
  assert.equal(explainMatch(prefs, other).fieldMatch, false);
});

test('explainMatch: the "any" field leaves the field preference unscored', () => {
  const prefs = { ...route, boostFields: ['it'] };
  assert.equal(explainMatch(prefs, { ...answers, field: ['any'] }).fieldMatch, null);
});

test('explainMatch: grade minimum is checked only when both values are comparable', () => {
  const hs = { ...route, minGradeHs: 'hs_400_449' };
  assert.equal(explainMatch(hs, answers).gradeMinimumChecked, true);
  assert.equal(explainMatch(hs, { ...answers, grade: 'unk' }).gradeMinimumChecked, false);
  assert.equal(explainMatch(hs, { ...answers, grade: 'uni_3_0_3_4' }).gradeMinimumChecked, false);
  assert.equal(explainMatch({ ...route, minGradeHs: 'unk' }, answers).gradeMinimumChecked, false);
  const uni = { ...route, minGradeUni: 'uni_3_0_3_4' };
  assert.equal(explainMatch(uni, { ...answers, grade: 'uni_3_5_3_9' }).gradeMinimumChecked, true);
});

test('explainMatch: minTopik is null unless positive', () => {
  assert.equal(explainMatch({ ...route, minTopik: 0 }, answers).minTopik, null);
  assert.equal(explainMatch({ ...route, minTopik: 3 }, answers).minTopik, 3);
});

const fit = (goalMatch: boolean | null, fieldMatch: boolean | null) => ({
  goalMatch,
  fieldMatch,
  gradeMinimumChecked: false,
  minTopik: null,
});

test('fitLevel: both preferences match is strong, one is good, none is possible', () => {
  assert.equal(fitLevel(fit(true, true)), 'strong');
  assert.equal(fitLevel(fit(true, false)), 'good');
  assert.equal(fitLevel(fit(null, true)), 'good');
  assert.equal(fitLevel(fit(false, false)), 'possible');
  assert.equal(fitLevel(fit(false, null)), 'possible');
});

test('fitLevel: no preferences (or no fit) is null', () => {
  assert.equal(fitLevel(fit(null, null)), null);
  assert.equal(fitLevel(undefined), null);
});
