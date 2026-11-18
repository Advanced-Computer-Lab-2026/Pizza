import test from 'node:test';
import assert from 'node:assert/strict';
import { submittedPlanDetailPath, submittedPlanStatuses, submittedPlansPath } from '../src/submittedGraduationPlansQuery.js';

const coordinatorPath = criteria => new URL(submittedPlansPath({ role: 'Coordinator', ...criteria }), 'http://localhost');

test('REQ 111 sends each supported filter parameter independently', () => {
  assert.equal(coordinatorPath({ filters: { status: 'Accepted' } }).searchParams.get('status'), 'Accepted');
  assert.equal(coordinatorPath({ filters: { advisor: '64abc123456789abcdef01234' } }).searchParams.get('advisor'), '64abc123456789abcdef01234');
  assert.equal(coordinatorPath({ filters: { from: '2026-03-02' } }).searchParams.get('from'), '2026-03-02');
  assert.equal(coordinatorPath({ filters: { through: '2026-03-31' } }).searchParams.get('through'), '2026-03-31');
  assert.deepEqual(submittedPlanStatuses, ['Submitted', 'Accepted']);
});

test('REQ 111 combines status, Advisor, and inclusive date range in the list query', () => {
  const path = coordinatorPath({ filters: {
    status: 'Submitted', advisor: '64abc123456789abcdef01234', from: '2026-03-01', through: '2026-03-31'
  } });
  assert.equal(path.searchParams.get('status'), 'Submitted');
  assert.equal(path.searchParams.get('advisor'), '64abc123456789abcdef01234');
  assert.equal(path.searchParams.get('from'), '2026-03-01');
  assert.equal(path.searchParams.get('through'), '2026-03-31');
});

test('REQ 112 sends Student ID, Advisor name, and Advisor GUC email through the backend search parameter', () => {
  for (const search of ['64-12345', 'Hana Advisor', 'hana.advisor@guc.edu.eg']) {
    assert.equal(coordinatorPath({ search }).searchParams.get('search'), search);
  }
  assert.equal(coordinatorPath({ search: '  64-12345  ' }).searchParams.get('search'), '64-12345');
});

test('REQ 111/112 search and filters combine, while a new criteria set starts at page one', () => {
  const path = coordinatorPath({ search: 'student@guc.edu.eg', filters: { status: 'Accepted', from: '2026-02-01' } });
  assert.equal(path.searchParams.get('page'), '1');
  assert.equal(path.searchParams.get('search'), 'student@guc.edu.eg');
  assert.equal(path.searchParams.get('status'), 'Accepted');
  assert.equal(path.searchParams.get('from'), '2026-02-01');
  assert.equal(coordinatorPath({ page: 3, search: 'student@guc.edu.eg' }).searchParams.get('page'), '3');
});

test('cleared filters and search produce the unfiltered first page', () => {
  assert.equal(submittedPlansPath({ role: 'Coordinator', page: 1, filters: {}, search: '' }),
    '/submitted-graduation-plans?page=1');
});

test('Advisors cannot send Coordinator-only filters or search parameters', () => {
  const path = new URL(submittedPlansPath({ role: 'Advisor', page: 2,
    filters: { status: 'Accepted', advisor: '64abc123456789abcdef01234', from: '2026-03-01', through: '2026-03-31' },
    search: 'Hana Advisor' }), 'http://localhost');
  assert.deepEqual([...path.searchParams.entries()], [['page', '2']]);
});

test('REQ 110 details continue to use the encoded plan-specific endpoint', () => {
  assert.equal(submittedPlanDetailPath('plan/id'), '/submitted-graduation-plans/plan%2Fid');
});
