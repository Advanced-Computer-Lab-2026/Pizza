const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const Candidate = require('../models/ExamSchedule');
const Revision = require('../models/ExamScheduleRevision');
const StudentProfile = require('../models/StudentProfile');
const preparation = require('./examPreparation');
const generation = require('./examCandidateGeneration');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const { validateTimetable, registrationFingerprints, configurationFingerprint, publicationReview } = require('./examTimetableValidation');
const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });
const id = value => value ? String(value._id || value) : null;
const plain = value => value?.toObject ? value.toObject() : value;
const entriesOf = row => row.entries.map(entry => ({ courseId: String(entry.courseId), courseCode: entry.courseCode,
  title: entry.title, date: entry.date, startTime: entry.startTime, endTime: entry.endTime, duration: entry.duration, location: entry.location || '' }));
const versions = ['expectedPeriodVersion', 'expectedDraftId', 'expectedDraftVersion', 'expectedPublicationRevision'];

function assertBody(body, extra = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => ![...versions, ...extra].includes(key)) ||
      versions.filter(key => key !== 'expectedDraftId').some(key => !Number.isSafeInteger(body[key]) || body[key] < 0) ||
      body.expectedDraftId !== null && !mongoose.isObjectIdOrHexString(body.expectedDraftId)) throw fail(400, 'Provide the saved period, draft and publication versions.');
}
function assertVersions(period, draft, body) {
  if ((period.__v || 0) !== body.expectedPeriodVersion || id(period.examDraft) !== body.expectedDraftId ||
      (draft?.__v || 0) !== body.expectedDraftVersion || (period.examPublicationRevision || 0) !== body.expectedPublicationRevision) {
    throw fail(409, 'The period, draft or published revision changed. Reload the timetable before continuing.');
  }
}

async function withPeriod(periodId, actor, work, allowUnavailableSource = false) {
  if (actor?.role !== 'Coordinator') throw fail(403, 'Only a Coordinator may manage examination timetables.');
  if (!mongoose.isObjectIdOrHexString(periodId)) throw fail(400, 'Invalid examination period ID.');
  return transaction(async session => {
    const found = await ExamPeriod.findById(periodId).session(session);
    if (!found) throw fail(404, 'Examination period not found.');
    await lockTerms([found.term], session);
    let data;
    try { data = await preparation.loadExamRegistrationData(periodId, session); }
    catch (error) {
      if (!allowUnavailableSource || error.status !== 409) throw error;
      data = { sourceError: error.message, courses: [], registrations: [], configuration: { term: id(found.term), type: found.type,
        startDate: found.startDate, endDate: found.endDate, allowedDays: [...(found.allowedDays || [])],
        timeSlots: (found.timeSlots || []).map(slot => ({ startTime: slot.startTime, endTime: slot.endTime })), defaultDuration: found.defaultDuration } };
    }
    const draft = found.examDraft ? await Revision.findOne({ _id: found.examDraft, period: periodId, status: 'Draft' }).session(session) : null;
    const published = found.examPublished ? await Revision.findOne({ _id: found.examPublished, period: periodId, status: 'Published' }).session(session) : null;
    if (found.examDraft && !draft || found.examPublished && !published) throw fail(409, 'The saved timetable revision is unavailable. Contact an administrator.');
    return work({ period: found, data, draft, published, session });
  });
}

function summary(row, data) {
  if (!row) return null;
  return { id: id(row), revision: row.revision, version: row.__v || 0, status: row.status, label: row.label,
    publicationRevision: row.publicationRevision, basedOnPublicationRevision: row.basedOnPublicationRevision,
    entries: entriesOf(row).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.courseCode.localeCompare(b.courseCode)),
    priorities: plain(row.priorities), selection: plain(row.selection), sourceGeneration: row.sourceGeneration,
    publishedAt: row.publishedAt, validation: validateTimetable(data, entriesOf(row)) };
}

async function context(state, message) {
  const { period, data, draft, published, session } = state;
  const currentDraft = summary(draft, data), currentPublished = summary(published, data);
  const review = published ? publicationReview(data, plain(published), currentPublished.validation) : null;
  await ExamPeriod.updateOne({ _id: period._id, examPublished: period.examPublished || null },
    { $set: { examPublicationReview: review } }, { session });
  return { periodVersion: period.__v || 0, publicationRevision: period.examPublicationRevision || 0,
    draft: currentDraft, published: currentPublished, review,
    courses: data.courses.map(course => ({ id: course.id, courseCode: course.courseCode, title: course.title })),
    configuration: data.configuration, sourceError: data.sourceError || null, message };
}

async function createDraft(state, source, actor) {
  const { period, data, session } = state;
  const revision = (period.examTimetableRevision || 0) + 1;
  const entries = entriesOf(source);
  const [draft] = await Revision.create([{ period: period._id, term: period.term, revision, status: 'Draft',
    basedOnPublicationRevision: period.examPublicationRevision || 0,
    sourceCandidate: source.sourceCandidate || source._id, sourceGeneration: source.sourceGeneration || source.revision,
    label: source.label, priorities: plain(source.priorities), selection: plain(source.selection) || null,
    entries, validation: validateTimetable(data, entries), registrationFingerprints: registrationFingerprints(data),
    configurationFingerprint: configurationFingerprint(data), createdBy: actor._id, updatedBy: actor._id }], { session });
  await ExamPeriod.updateOne({ _id: period._id }, { $set: { examDraft: draft._id, examTimetableRevision: revision } }, { session });
  period.examDraft = draft._id; period.examTimetableRevision = revision; state.draft = draft;
}

async function getTimetable(periodId, actor) { return withPeriod(periodId, actor, context, true); }

async function saveCandidate(periodId, body, actor) {
  assertBody(body, ['candidateId', 'expectedGenerationRevision']);
  if (!mongoose.isObjectIdOrHexString(body.candidateId) || !Number.isSafeInteger(body.expectedGenerationRevision)) throw fail(400, 'Choose a saved candidate.');
  return withPeriod(periodId, actor, async state => {
    assertVersions(state.period, state.draft, body);
    if (state.data.generationRevision !== body.expectedGenerationRevision) throw fail(409, 'Candidates changed. Reload candidates before selecting a draft.');
    const candidate = await Candidate.findOne({ _id: body.candidateId, period: periodId, revision: body.expectedGenerationRevision, status: 'Draft' }).session(state.session);
    if (!candidate) throw fail(404, 'Candidate timetable not found in the current generation.');
    if (candidate.sourceFingerprint !== generation.fingerprint(state.data)) throw fail(409, 'This candidate uses older registrations or settings. Regenerate candidates before saving a review draft.');
    // An infeasible candidate can still be selected for manual repair.
    const selection = state.data.recommendationSettings;
    await createDraft(state, { ...plain(candidate), selection: selection && id(selection.generationId) === id(candidate.generationId) &&
      selection.candidateId === candidate.candidateId ? plain(selection) : null }, actor);
    return context(state, 'Selected candidate saved as a separate review draft.');
  });
}

async function revisePublished(periodId, body, actor) {
  assertBody(body);
  return withPeriod(periodId, actor, async state => {
    assertVersions(state.period, state.draft, body);
    if (!state.published) throw fail(409, 'There is no published timetable to revise.');
    await createDraft(state, state.published, actor);
    return context(state, 'A new draft revision was created. The current publication remains visible to students.');
  });
}

function normalizedEntry(data, courseId, entry) {
  const course = data.courses.find(course => course.id === courseId);
  if (!course) throw fail(400, 'Choose an eligible examination course.');
  const fields = ['date', 'startTime', 'duration', 'location'];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some(key => !fields.includes(key)) ||
      typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
      typeof entry.startTime !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.startTime) ||
      !Number.isSafeInteger(entry.duration) || entry.duration < 1 || entry.duration > 1439 ||
      typeof entry.location !== 'string' || entry.location.length > 120 || /[\u0000-\u001f]/.test(entry.location)) throw fail(400, 'Enter a date, start time, positive whole-minute duration and a location of up to 120 characters.');
  const [hour, minute] = entry.startTime.split(':').map(Number), end = hour * 60 + minute + entry.duration;
  if (end >= 1440) throw fail(400, 'An examination must finish on the same calendar day.');
  return { courseId, courseCode: course.courseCode, title: course.title, ...entry, location: entry.location.trim(),
    endTime: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` };
}

async function editEntry(periodId, courseId, body, actor, remove = false) {
  assertBody(body, remove ? [] : ['entry']);
  if (!mongoose.isObjectIdOrHexString(courseId)) throw fail(400, 'Invalid course ID.');
  return withPeriod(periodId, actor, async state => {
    assertVersions(state.period, state.draft, body);
    const { draft, data, session } = state;
    if (!draft) throw fail(409, 'Save a review draft before editing examinations.');
    const entries = entriesOf(draft).filter(entry => entry.courseId !== courseId);
    if (remove && entries.length === draft.entries.length) throw fail(404, 'This course has no examination in the draft.');
    if (!remove) entries.push(normalizedEntry(data, courseId, body.entry));
    draft.entries = entries; draft.validation = validateTimetable(data, entries); draft.updatedBy = actor._id;
    await draft.save({ session });
    return context(state, remove ? 'Examination removed from the draft. Validation updated.' : 'Draft examination saved. Validation updated.');
  });
}

async function validateDraft(periodId, body, actor) {
  assertBody(body);
  return withPeriod(periodId, actor, async state => {
    assertVersions(state.period, state.draft, body);
    if (!state.draft) throw fail(409, 'Save a review draft before validating.');
    state.draft.validation = validateTimetable(state.data, entriesOf(state.draft));
    state.draft.updatedBy = actor._id;
    await state.draft.save({ session: state.session });
    return context(state, 'Validation refreshed against current confirmed registrations and period settings.');
  });
}

async function publish(periodId, body, actor) {
  assertBody(body, ['expectedValidationFingerprint']);
  if (typeof body.expectedValidationFingerprint !== 'string') throw fail(400, 'Validate and review the draft before publishing.');
  return withPeriod(periodId, actor, async state => {
    assertVersions(state.period, state.draft, body);
    const { period, data, draft, session } = state;
    if (!draft || draft.basedOnPublicationRevision !== (period.examPublicationRevision || 0)) throw fail(409, 'Create a draft based on the current published revision before publishing.');
    const validation = validateTimetable(data, entriesOf(draft));
    if (validation.fingerprint !== body.expectedValidationFingerprint) throw fail(409, 'Registrations, settings or examinations changed after review. Reload and validate before publishing.');
    if (!validation.canPublish) throw fail(422, 'Publication blocked. Resolve every validation issue first.', validation.issues);
    const publicationRevision = (period.examPublicationRevision || 0) + 1;
    const snapshot = plain(draft); delete snapshot._id; delete snapshot.__v; delete snapshot.createdAt; delete snapshot.updatedAt;
    const [published] = await Revision.create([{ ...snapshot, status: 'Published', publicationRevision, validation,
      registrationFingerprints: registrationFingerprints(data), configurationFingerprint: configurationFingerprint(data),
      publishedAt: new Date(), publishedBy: actor._id, updatedBy: actor._id }], { session });
    await ExamPeriod.updateOne({ _id: period._id }, { $set: { examPublished: published._id, examDraft: null,
      examPublicationRevision: publicationRevision, examPublicationReview: null } }, { session });
    period.examPublished = published._id; period.examPublicationRevision = publicationRevision; period.examDraft = null;
    state.published = published; state.draft = null;
    return context(state, `Examination timetable revision ${publicationRevision} published.`);
  });
}

// Background checks persist review flags without changing any published entries.
let checking = false;
async function reviewPublications() {
  if (checking) return; checking = true;
  try {
    const periods = await ExamPeriod.find({ examPublished: { $ne: null } }).select('_id examPublished').lean();
    for (const period of periods) {
      try { await getTimetable(id(period), { role: 'Coordinator' }); }
      catch (error) {
        // Broken offering/registration references must also produce a visible flag.
        await ExamPeriod.updateOne({ _id: period._id, examPublished: period.examPublished }, { $set: { examPublicationReview:
          { needsReview: true, checkedAt: new Date().toISOString(), error: error.status ? error.message : 'Publication revalidation could not complete. Retry validation.', courseIds: [] } } });
      }
    }
  } finally { checking = false; }
}

// Requirement 140's student boundary: no draft, old publication or other
// student's registrations can be selected through this read-only endpoint.
async function getOwnPublication(periodId, actor) {
  if (actor?.role !== 'Student') throw fail(403, 'Student access required.');
  if (!mongoose.isObjectIdOrHexString(periodId)) throw fail(400, 'Invalid examination period ID.');
  return transaction(async session => {
    const student = await StudentProfile.findOne({ user: actor._id }).select('_id').session(session).lean();
    if (!student) throw fail(404, 'Student profile not found.');
    const period = await ExamPeriod.findById(periodId).session(session).lean();
    if (!period) throw fail(404, 'Examination period not found.');
    if (!period.examPublished) return { publication: null };
    const published = await Revision.findOne({ _id: period.examPublished, period: periodId, status: 'Published' }).session(session).lean();
    if (!published) throw fail(409, 'The current published timetable is unavailable.');
    const data = await preparation.loadExamRegistrationData(periodId, session);
    const courses = new Set(data.registrations.filter(row => row.studentId === id(student)).map(row => row.courseId));
    return { publication: { revision: published.publicationRevision, type: period.type, term: id(period.term),
      publishedAt: published.publishedAt, entries: entriesOf(published).filter(entry => courses.has(entry.courseId))
        .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)) } };
  }, { readConcern: { level: 'snapshot' } });
}
module.exports = { getTimetable, saveCandidate, revisePublished, editEntry, validateDraft, publish, reviewPublications, getOwnPublication };
