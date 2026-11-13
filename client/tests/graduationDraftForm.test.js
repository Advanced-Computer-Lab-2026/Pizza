import test from 'node:test';
import assert from 'node:assert/strict';
import { draftAssignments, draftTerms, editorOptions } from '../src/graduationDraftForm.js';

const plan = () => ({ terms: [
  { term: 'past-winter', courses: [{ course: 'old', isExitExam: false }] },
  { term: 'spring', courses: [{ course: 'exam', isExitExam: true }] }
] });
test('104/106: opening and resaving a draft preserves saved previous-term and exam placements', () => {
  const saved = plan(); assert.deepEqual(draftTerms(draftAssignments(saved)), saved.terms);
});
test('104/106: only explicit unassignment removes a saved placement; unassigned courses need no empty term', () => {
  const assignments = draftAssignments(plan()); assignments.old = ''; assignments.new = 'summer';
  assert.deepEqual(draftTerms(assignments), [
    { term: 'spring', courses: [{ course: 'exam', isExitExam: true }] },
    { term: 'summer', courses: [{ course: 'new', isExitExam: false }] }
  ]);
  assert.deepEqual(draftTerms({ a: '', b: '' }), []);
});
test('104/106: stale saved courses and terms remain visible for correction', () => {
  const details = { plan: plan(), options: { terms: [{ id: 'spring', termCode: 'S2027' }],
    courses: [{ id: 'exam', title: 'Failed course' }] },
    savedTerms: [{ id: 'past-winter', termCode: 'W2026' }], savedCourses: [{ id: 'old', courseCode: 'OLD', credits: 4 }] };
  const data = editorOptions(details);
  assert.equal(data.terms.find(term => term.id === 'past-winter').savedOnly, true);
  assert.equal(data.courses.find(course => course.id === 'old').noLongerRemaining, true);
  assert.deepEqual(data.courses.find(course => course.id === 'old').availableTerms, []);
  assert.equal(data.courses.filter(course => course.id === 'exam').length, 1);
});
test('104/106: a deleted term reference is retained rather than silently dropped', () => {
  const details = { plan: plan(), options: { terms: [], courses: [] }, savedTerms: [], savedCourses: [] };
  const data = editorOptions(details);
  assert.deepEqual(data.terms.map(term => term.id), ['past-winter', 'spring']);
  assert(data.terms.every(term => term.savedOnly));
});
