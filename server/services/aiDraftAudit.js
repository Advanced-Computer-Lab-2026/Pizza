const { createHash } = require('node:crypto');
const AiDraftAudit = require('../models/AiDraftAudit');

function draftFingerprint(schedule) {
  const courses = schedule.courses.map(entry => JSON.stringify([
    String(entry.course), String(entry.offering), entry.lectureSlotId || '', entry.tutorialSlotId || '', entry.labSlotId || ''
  ])).sort();
  return createHash('sha256').update(JSON.stringify([schedule.bachelorSeason || '', courses])).digest('hex');
}

async function markAiDraftModified(schedule, session) {
  if (!schedule.aiDraftFingerprint || schedule.aiDraftFingerprint === draftFingerprint(schedule)) return;
  if (!session) throw new Error('AI draft history requires the draft transaction.');

  await AiDraftAudit.updateMany(
    { schedule: schedule._id, modifiedAt: { $exists: false } },
    { $set: { modifiedAt: new Date() } },
    { session }
  );
  schedule.aiDraftFingerprint = undefined;
}

async function recordAiDraftApplication({ schedule, student, aiSelection, edited, session }) {
  const { run, option, actor, termCode } = aiSelection;
  const appliedAt = new Date();
  const elapsedSeconds = Math.max(0, Math.round((appliedAt - run.startedAt) / 1000));
  const configuredBaseline = Number(process.env.AI_DRAFT_MANUAL_BASELINE_SECONDS);
  const baselineSeconds = Number.isSafeInteger(configuredBaseline) && configuredBaseline > 0 ? configuredBaseline : 300;
  await AiDraftAudit.create([{
    schedule: schedule._id,
    version: schedule.version,
    term: schedule.term,
    termCode,
    studentId: student.studentId,
    actorName: actor.fullName,
    actorRole: actor.role,
    optionRank: option.rank,
    model: option.model,
    rationale: option.rationale,
    appliedAt,
    ...(edited && { modifiedOnApply: true, modifiedAt: appliedAt }),
    elapsedSeconds,
    baselineSeconds,
    estimatedSecondsSaved: Math.max(0, baselineSeconds - elapsedSeconds)
  }], { session });
  schedule.aiDraftFingerprint = draftFingerprint(schedule);
}

async function readAiDraftAudit(page, pageSize) {
  const [result] = await AiDraftAudit.aggregate([{ $facet: {
    entries: [
      { $sort: { appliedAt: -1, _id: -1 } },
      { $skip: (page - 1) * pageSize }, { $limit: pageSize }
    ],
    metrics: [
      { $group: {
        _id: '$schedule',
        applications: { $sum: 1 },
        modified: { $sum: { $cond: [{ $ifNull: ['$modifiedAt', false] }, 1, 0] } },
        estimatedSecondsSaved: { $sum: '$estimatedSecondsSaved' }
      } },
      { $group: {
        _id: null,
        drafts: { $sum: 1 },
        applications: { $sum: '$applications' },
        modified: { $sum: '$modified' },
        estimatedSecondsSaved: { $sum: '$estimatedSecondsSaved' }
      } },
      { $project: { _id: 0 } }
    ]
  } }]);
  const metrics = result.metrics[0] || { drafts: 0, applications: 0, modified: 0, estimatedSecondsSaved: 0 };
  return { entries: result.entries, metrics, page, pageSize };
}

module.exports = { draftFingerprint, markAiDraftModified, recordAiDraftApplication, readAiDraftAudit };
