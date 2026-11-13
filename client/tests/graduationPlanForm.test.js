import test from 'node:test';
import assert from 'node:assert/strict';
import { planTerms, creditTotals } from '../src/graduationPlanForm.js';

const data = () => ({ terms: [{ id: 'winter' }, { id: 'spring' }, { id: 'summer' }],
  courses: [{ id: 'a', credits: 26 }, { id: 'b', credits: 4 }], allowedHours: 24, probation: false,
  extraApprovals: [{ term: 'winter', courses: ['a'], hours: 2 }] });
test('103 form: term assignments contain only course IDs and explicit exam flags', () => {
  assert.deepEqual(planTerms(data().terms, { a: 'winter', b: 'summer:exit', unassigned: '' }), [
    { term: 'winter', courses: [{ course: 'a', isExitExam: false }] },
    { term: 'spring', courses: [] }, { term: 'summer', courses: [{ course: 'b', isExitExam: true }] }
  ]);
});
test('103 form: taught hours and separate approvals apply only to their selected course set and term', () => {
  assert.deepEqual(creditTotals(data(), { a: 'winter', b: 'summer:exit' }), [
    { term: 'winter', hours: 26, limit: 26 }, { term: 'spring', hours: 0, limit: 24 }, { term: 'summer', hours: 0, limit: 24 }
  ]);
  assert.equal(creditTotals(data(), { a: 'spring' })[1].limit, 24);
  assert.equal(creditTotals(data(), { b: 'winter' })[0].limit, 24);
});
test('103 form: probation cannot receive an increase and approved limits cannot exceed 34', () => {
  const probation = { ...data(), probation: true, allowedHours: 18 };
  assert.equal(creditTotals(probation, { a: 'winter' })[0].limit, 18);
  const excessive = data(); excessive.extraApprovals[0].hours = 50;
  assert.equal(creditTotals(excessive, { a: 'winter' })[0].limit, 34);
});
