const assert = require('node:assert/strict');
const { test } = require('node:test');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const QualityCriteria = require('../models/QualityCriteria');
const ScheduleAssessment = require('../models/ScheduleAssessment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const { initializeQualityPolicy, readPolicy, savePolicy } = require('../services/qualityPolicy');
const { generateAssessmentInSession } = require('../services/scheduleQualityAssessment');
const { certificationForReview } = require('../services/currentCertification');

test('the default policy scores multiple terms, persists edits across initialization, and versions certifications', async t => {
  const policyId = '111111111111111111111111';
  const legacyPolicyId = '222222222222222222222222';
  const actor = { _id: '333333333333333333333333', role: 'Coordinator' };
  let shared;
  t.mock.method(QualityCriteria, 'init', async () => {});
  t.mock.method(QualityCriteria.collection, 'updateOne', async (filter, update) => {
    assert.deepEqual(filter, { term: null });
    assert.equal(update.$set, undefined);
    shared ??= new QualityCriteria({ _id: policyId, ...update.$setOnInsert }).toObject();
    return { acknowledged: true };
  });
  t.mock.method(QualityCriteria.collection, 'findOne', async filter => {
    assert.deepEqual(filter, { term: null });
    return shared;
  });
  t.mock.method(QualityCriteria.collection, 'findOneAndUpdate', async (filter, update) => {
    assert.equal(String(filter._id), policyId);
    if (filter.version !== shared.version) return null;
    const next = update.$push.versions.toObject();
    shared = { ...shared, version: shared.version + update.$inc.version, versions: [...shared.versions, next] };
    return shared;
  });

  const course = { _id: '444444444444444444444444', courseCode: 'CS101', title: 'Programming' };
  const updatedAt = new Date('2026-11-01T10:00:00.000Z');
  const templates = ['555555555555555555555555', '666666666666666666666666'].map((term, index) => ({
    _id: String(index + 7).repeat(24), term, status: 'Published', updatedAt, major: 'CS', semester: 3,
    courses: [{ course: course._id, offering: String(index + 1).repeat(23) + 'a', lectureSlotId: 'L1' }]
  }));
  const chain = result => ({ session: () => ({ lean: async () => result }) });
  t.mock.method(ScheduleTemplate, 'findById', id => chain(templates.find(template => template._id === id)));
  t.mock.method(AcademicTerm, 'findById', id => chain({ _id: id }));
  t.mock.method(Course, 'find', () => chain([course]));
  t.mock.method(CourseOffering, 'find', filter => {
    const offeringId = filter._id.$in[0];
    const source = templates.find(template => template.courses[0].offering === offeringId);
    return chain([{ _id: offeringId, term: source.term, course: course._id, isPublished: true,
      eligibleGroups: [{ major: 'CS', semester: 3 }], slots: [{ slotId: 'L1', type: 'Lecture', groupNumber: 1,
        meetings: [{ day: 'Monday', startTime: '09:00', endTime: '10:00', room: 'A1' }] }] }]);
  });
  const assess = async template => (await generateAssessmentInSession('NormalTemplate', template._id, actor,
    { expectedUpdatedAt: updatedAt.toISOString() }, null, { persist: false })).assessment;

  await initializeQualityPolicy();
  const initial = await readPolicy();
  assert.equal(initial.version, 1);
  const [{ weights, targets, threshold }] = initial.versions;
  assert.equal(threshold, 80);
  const before = await assess(templates[0]);
  const otherTerm = await assess(templates[1]);
  assert.notEqual(before.term, otherTerm.term);
  assert.equal(String(before.policy), policyId);
  assert.equal(String(otherTerm.policy), policyId);
  assert.equal(before.policyVersion, 1);
  assert.equal(otherTerm.policyVersion, 1);
  assert.equal(before.overallScore, 100);
  assert.equal(before.metrics.find(metric => metric.key === 'preferenceSatisfaction').normalizedWeight, 0);

  const assessmentId = '999999999999999999999999';
  let recorded = { ...before, _id: assessmentId };
  t.mock.method(ScheduleAssessment, 'findById', () => chain(recorded));
  const review = { status: 'Certified', sourceType: before.sourceType, sourceId: before.template, term: before.term,
    reassessments: [{ assessment: assessmentId }], decisions: [{ outcome: 'Certified', hardRulesValid: true,
      assessment: assessmentId, policy: before.policy, policyVersion: before.policyVersion,
      scheduleRevision: before.scheduleRevision, score: before.overallScore, threshold }] };
  assert.equal((await certificationForReview(review, null)).certification.status, 'Certified');
  // A term policy may have the same version number as the shared policy.
  recorded = { ...recorded, policy: legacyPolicyId };
  const legacyReview = { ...review, decisions: [{ ...review.decisions[0], policy: legacyPolicyId }] };
  assert.equal((await certificationForReview(legacyReview, null)).certification.status, 'Invalidated');
  recorded = { ...recorded, policy: before.policy };

  const body = { weights, targets, threshold, expectedVersion: 1 };
  await assert.rejects(savePolicy(body, actor._id), { status: 400 });
  const concurrent = await Promise.allSettled([savePolicy({ ...body, threshold: 85 }, actor._id),
    savePolicy({ ...body, threshold: 90 }, actor._id)]);
  const saved = concurrent.find(result => result.status === 'fulfilled').value;
  assert.equal(concurrent.find(result => result.status === 'rejected').reason.status, 409);
  assert.equal(saved.version, 2);
  assert.equal(String(saved.versions[1].publishedBy), actor._id);
  await initializeQualityPolicy();
  const reloaded = await readPolicy();
  assert.equal(reloaded.version, 2);
  assert.deepEqual(reloaded.versions, saved.versions);
  for (const template of templates) assert.equal((await assess(template)).policyVersion, 2);
  const { certification } = await certificationForReview(review, null);
  assert.equal(certification.status, 'Invalidated');
  assert.equal(certification.current, null);
  assert.equal(review.status, 'Certified');
});
