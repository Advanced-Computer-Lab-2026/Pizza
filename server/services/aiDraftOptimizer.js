const mongoose = require('mongoose');
const AiDraftRun = require('../models/AiDraftRun');
const CourseOffering = require('../models/CourseOffering');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const SchedulingPreference = require('../models/SchedulingPreference');
const currentTerm = require('../utils/currentTerm');
const { OfferingError } = require('./courseOfferings');
const { id, loadRules } = require('./advisingRules');
const { collectValidation, saveAdvisingDraft } = require('./advisingDraftSchedule');
const { eligibleOfferings, findCandidates, timetableFingerprint } = require('./aiDraftCandidates');
const { rankPlans, interpretRefinement, defaultConstraints } = require('./ollamaDraftModel');

async function loadContext(studentId, termId, version) {
  if (!mongoose.isObjectIdOrHexString(studentId) || !mongoose.isObjectIdOrHexString(termId) ||
    (version !== undefined && (!Number.isSafeInteger(version) || version < 1))) {
    throw new OfferingError('A valid advising student, term and draft version are required.', 400);
  }
  const [student, term] = await Promise.all([StudentProfile.findById(studentId).lean(), currentTerm.getCurrentTerm()]);
  if (student?.studentType !== 'Advising') throw new OfferingError('Advising student not found.', 404);
  if (!term || id(term) !== id(termId)) throw new OfferingError('The current academic term changed. Reload the draft.', 409);
  if (term.advisingDeadline && new Date() > term.advisingDeadline) throw new OfferingError('The advising deadline has passed.', 409);
  const schedule = await Schedule.findOne({ student: student._id, term: term._id }).lean();
  if (schedule && (schedule.scheduleType !== 'Advising' || !['Draft', 'Reopened'].includes(schedule.status))) {
    throw new OfferingError('AI options require an editable advising draft.', 409);
  }
  if (schedule?.version !== version) throw new OfferingError('The draft changed. Reload it before generating options.', 409);
  const [rules, offerings] = await Promise.all([
    loadRules(student, term, schedule), CourseOffering.find({ term: term._id, isPublished: true }).sort({ _id: 1 }).lean()
  ]);
  return { student, term, schedule, rules, offerings };
}

async function loadOption(studentId, actor, body) {
  const { runId, rank } = body || {};
  if (!mongoose.isObjectIdOrHexString(studentId) || !mongoose.isObjectIdOrHexString(runId) ||
    !Number.isInteger(rank) || rank < 1 || rank > 3) throw new OfferingError('Select a valid AI draft option.', 400);
  const run = await AiDraftRun.findOne({ _id: runId, student: studentId, actor: actor._id, expiresAt: { $gt: new Date() } }).lean();
  const option = run?.options.find(item => item.rank === rank);
  if (!option) throw new OfferingError('This AI option is unavailable or expired. Generate new options.', 404);
  return { run, option };
}

async function validatePlan(context, courses) {
  return collectValidation({ ...context, courses, bachelorSeason: context.schedule?.bachelorSeason, availableOfferings: context.offerings });
}

async function generateOptions({ studentId, actor, termId, version, parent, instruction }) {
  const startedAt = parent?.run.startedAt || new Date();
  const context = await loadContext(studentId, termId, version);
  if (parent && id(context.schedule) !== id(parent.run.schedule)) throw new OfferingError('The draft changed. Generate new options.', 409);
  const preferencesDoc = await SchedulingPreference.findOne({ student: studentId, term: termId }).lean();
  const preferences = (preferencesDoc?.preferences || []).map(({ type, day, startTime, endTime, groupNumber, value, priority }) =>
    ({ type, day, startTime, endTime, groupNumber, value, priority })).sort((a, b) => (a.priority || 1) - (b.priority || 1));
  const base = parent?.option.courses || [];
  let constraints = defaultConstraints;
  if (parent) {
    const catalogue = new Map(context.rules.catalogue.map(course => [id(course), course]));
    const eligibleCourses = [...new Map(eligibleOfferings(context).map(({ course }) => [id(course), {
      id: id(course), code: course.courseCode, title: course.title, type: course.courseType
    }])).values()];
    constraints = await interpretRefinement({ instruction, current: parent.run.constraints,
      base: base.map(entry => ({ ...entry, code: catalogue.get(entry.course)?.courseCode, title: catalogue.get(entry.course)?.title })),
      eligibleCourses });
  }
  const { plans, limited } = findCandidates(context, preferences, constraints, base);
  const valid = [];
  for (const plan of plans) {
    if (!(await validatePlan(context, plan.courses)).issues.length) valid.push(plan);
  }

  const notice = valid.length < 2
    ? `${valid.length ? 'Only one feasible timetable was found.' : 'No feasible timetable was found for these constraints.'}${limited ? ' The search limit was reached.' : ''}`
    : '';
  if (!valid.length) return { options: [], notice };

  const ranked = await rankPlans(valid.slice(0, 6), context, preferences, (preferencesDoc?.note || '').slice(0, 2000));
  const latest = await loadContext(studentId, termId, version);
  for (const option of ranked) {
    const { issues } = await validatePlan(latest, option.courses);
    option.timetable = timetableFingerprint(context.offerings, option.courses);
    if (issues.length || option.timetable !== timetableFingerprint(latest.offerings, option.courses)) {
      throw new OfferingError('Scheduling rules or availability changed while Ollama was working. Generate new options.', 409);
    }
  }
  if (id(latest.schedule) !== id(context.schedule) || latest.schedule?.bachelorSeason !== context.schedule?.bachelorSeason) {
    throw new OfferingError('The draft changed while Ollama was working. Generate new options.', 409);
  }

  // A substitution is relative to one selected option. The produced course set is the base for further refinements.
  const run = await AiDraftRun.create({ student: studentId, term: termId, schedule: context.schedule?._id,
    version, bachelorSeason: context.schedule?.bachelorSeason, actor: actor._id, options: ranked,
    constraints: { ...constraints, electiveSwap: null }, startedAt, expiresAt: new Date(Date.now() + 45 * 60_000) });
  return { runId: id(run), options: ranked, notice, expiresAt: run.expiresAt, constraints: run.constraints };
}

async function generateAiDraft(studentId, actor, body) {
  if (!body || !Object.hasOwn(body, 'expectedVersion')) throw new OfferingError('A draft version is required.', 400);
  return generateOptions({ studentId, actor, termId: body.termId,
    version: body.expectedVersion === null ? undefined : body.expectedVersion });
}

async function refineAiDraft(studentId, actor, body) {
  const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
  if (!instruction || instruction.length > 1000) throw new OfferingError('Enter a refinement of 1 to 1,000 characters.', 400);
  const parent = await loadOption(studentId, actor, body);
  return generateOptions({ studentId, actor, termId: parent.run.term, version: parent.run.version, parent, instruction });
}

async function applyAiDraft(studentId, actor, body) {
  const { run, option } = await loadOption(studentId, actor, body);
  const { edits } = body;
  if (edits !== undefined && (!edits || typeof edits !== 'object' || Array.isArray(edits) ||
    Object.keys(edits).some(field => !['courses', 'bachelorSeason'].includes(field)) || !Array.isArray(edits.courses))) {
    throw new OfferingError('Enter valid draft edits before saving the AI option.', 400);
  }
  const proposed = edits ?? { courses: option.courses, bachelorSeason: run.bachelorSeason };
  return saveAdvisingDraft({ studentId, userId: actor._id,
    body: { ...proposed, expectedVersion: run.version },
    aiSelection: { run, option, actor } });
}

module.exports = { generateAiDraft, refineAiDraft, applyAiDraft };
