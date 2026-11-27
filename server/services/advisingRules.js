const Course = require('../models/Course');
const AcademicHistory = require('../models/AcademicHistory');
const { Request } = require('../models/Request');
const { isBachelorProjectCourse } = require('../utils/bachelorProject');
const id = value => String(value?._id || value || '');
const major = value => {
  const key = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return { 'computer science': 'cs', csen: 'cs', 'media engineering & technology': 'met', 'media engineering and technology': 'met' }[key] || key;
};
const isEnglish = c => /english|research paper writing|\brpw\b/i.test(`${c.title} ${c.courseCode}`);
const isHumanity = c => /german|seminar|introduction to management|project management/i.test(c.title);

function calculate(student, history, catalogue, requests = [], schedule = null) {
  const projectIds = new Set(catalogue.filter(isBachelorProjectCourse).map(id));
  const records = (history?.records || []).filter(record => !projectIds.has(id(record.course)));
  const passed = new Set(records.filter(r => r.resultStatus === 'Passed').map(r => id(r.course)));
  const failed = new Set(records.filter(r => r.resultStatus === 'Failed' && !passed.has(id(r.course))).map(r => id(r.course)));
  const removed = new Set(requests.filter(r => r.requestType === 'MandatoryRemoval' && r.status === 'Approved').map(r => id(r.course)));
  const mandatory = [...new Set(records.filter(r => ['Failed', 'Unattended'].includes(r.resultStatus) && !passed.has(id(r.course)) && !removed.has(id(r.course))).map(r => id(r.course)))];
  const standard = student.currentSemester <= 4 ? 34 : student.currentSemester <= 6 ? 30 : student.currentSemester === 7 ? 28 : 24;
  const probation = Number(history?.cumulativeGPA) >= 3.7;
  const allowed = probation ? Math.ceil(standard * .75) : standard;
  const program = catalogue.filter(c => !c.major || [major(student.major), major(student.faculty)].includes(major(c.major)));
  const foundation = program.filter(c => c.recommendedSemester >= 1 && c.recommendedSemester <= 6 && !isBachelorProjectCourse(c));
  const english = catalogue.filter(isEnglish);
  const missing = foundation.filter(c => !passed.has(id(c)));
  const bachelorEligible = Boolean(history && foundation.length && english.some(c => /research paper writing|\brpw\b/i.test(`${c.title} ${c.courseCode}`))) && english.every(c => passed.has(id(c))) && missing.length <= 2 && missing.every(c => failed.has(id(c)));
  const reasons = new Set(student.advisingReasons || []);
  if (probation) reasons.add('Probation'); else reasons.delete('Probation');
  if (records.some(r => r.resultStatus === 'Unattended' && !passed.has(id(r.course)))) reasons.add('UnattendedCourses');
  const seasons = new Map();
  records.filter(r => r.resultStatus === 'Failed' && !passed.has(id(r.course))).forEach(r => { const key = id(r.term); if (!seasons.has(key)) seasons.set(key, new Set()); seasons.get(key).add(id(r.course)); });
  if ([...seasons.values()].some(s => s.size > 2)) reasons.add('MultipleFailures');
  const approved = requests.filter(r => r.requestType === 'ExtraHour' && ['Approved', 'AwaitingPayment', 'Paid', 'Deferred'].includes(r.status));
  const active = approved.filter(r => ['Paid', 'Deferred'].includes(r.status));
  let workflowStatus = schedule?.status || 'Not Started';
  if (!['Processed', 'Reopened'].includes(schedule?.status)) {
    if (requests.some(r => ['MandatoryRemoval', 'ExtraHour', 'SlotChange'].includes(r.requestType) && r.status === 'Pending')) workflowStatus = 'PendingApproval';
    else if (approved.some(r => !['Paid', 'Deferred'].includes(r.status))) workflowStatus = 'AwaitingPaymentChoice';
  }
  return { allowed, standard, probation, reasons: [...reasons], bachelorEligible, mandatory, passed: [...passed], failed: [...failed],
    selectedCourses: (schedule?.courses || []).filter(e => !projectIds.has(id(e.course)) && e.category !== 'BachelorProject').map(e => id(e.course)),
    approvedCompanionCourses: probation ? [] : active.filter(r => r.bachelorCompanions).flatMap(r => (r.items || []).map(i => id(i.course))),
    completedHours: history?.totalHoursCompleted || 0, approvedHours: probation ? 0 : active.reduce((n, r) => n + (r.additionalHours ?? r.totalHours ?? 0), 0),
    approvedCourses: probation ? [] : active.flatMap(r => (r.items || []).map(i => id(i.course))), workflowStatus,
    bachelorExplanation: bachelorEligible ? 'English including RPW complete; at most two failed semester 1–6 courses remain.' : 'Complete all English including RPW and semester 1–6 courses (up to two failed courses allowed). Missing curriculum or history cannot establish eligibility.' };
}
async function loadRules(student, term, schedule, session = null) {
  const history = await AcademicHistory.findOne({ student: student._id }).session(session).lean();
  const catalogue = await Course.find({}).session(session).lean();
  const requests = await Request.find({ student: student._id, term: term._id }).session(session).lean();
  return { ...calculate(student, history, catalogue, requests, schedule), catalogue, history, requests };
}
function checkSelectionRules({ rules, entries, previous = [], bachelorSeason, requireComplete = false, report }) {
  const selected = new Set(entries.map(e => id(e.course)));
  const catalogue = new Map(rules.catalogue.map(c => [id(c), c]));
  const courseFor = entry => catalogue.get(id(entry.course));
  const hasBachelorProject = Boolean(bachelorSeason);
  if (entries.some(entry => isBachelorProjectCourse(courseFor(entry)))) {
    report('Set the bachelor project season in the draft instead of selecting a course offering.');
  }
  if (hasBachelorProject) {
    if (!rules.bachelorEligible) report('This student is not eligible for the bachelor project.');
    const humanities = entries.filter(e => isHumanity(courseFor(e)));
    const core = entries.filter(e => !isHumanity(courseFor(e)));
    if (humanities.length > 2 || core.length > 2 || core.some(e => courseFor(e).courseType !== 'Core')) {
      report('With a bachelor project select at most two core courses and two humanities.');
    }
  }
  const missing = rules.mandatory.filter(course => !selected.has(course));
  if (requireComplete) {
    for (const course of missing) report(`${catalogue.get(course)?.courseCode || course}: mandatory course is missing.`);
  } else {
    if (missing.length && entries.some(e => !rules.mandatory.includes(id(e.course)))) {
      report('Select all mandatory courses first, or obtain an approved removal.');
    }
    if (previous.some(e => missing.includes(id(e.course)))) {
      report('A selected mandatory course requires approved removal.');
    }
  }
  if (entries.some(e => (courseFor(e).restrictedWith || []).some(c => selected.has(id(c))))) {
    report('Restricted course pairs cannot be selected together. Request an eligible mandatory-course deferral.');
  }
  const approvedRequests = rules.requests.filter(r => r.requestType === 'ExtraHour' &&
    ['Paid', 'Deferred'].includes(r.status));
  const applicableHours = rules.probation ? 0 : approvedRequests.reduce((sum, request) => {
    if (request.additionalHours !== undefined) return sum + ((request.items || []).every(item => selected.has(id(item.course))) ? request.additionalHours : 0);
    return sum + (request.items || []).filter(item => selected.has(id(item.course))).reduce((n, item) => n + item.hours, 0);
  }, 0);
  const unsettledCourses = rules.requests.filter(r => r.requestType === 'ExtraHour' && ['Approved', 'AwaitingPayment'].includes(r.status))
    .flatMap(r => (r.items || []).map(item => id(item.course)));
  if (entries.some(entry => unsettledCourses.includes(id(entry.course)) && !previous.some(old => id(old.course) === id(entry.course)))) {
    report('Complete payment or installment deferral before adding Coordinator-approved extra-hours courses.');
  }
  const hours = entries.reduce((sum, e) => sum + courseFor(e).credits, 0);
  const limit = rules.probation ? rules.allowed : Math.min(34, rules.allowed + applicableHours);
  if (hours > limit) {
    report(`Selected credit hours exceed the allowed and approved hours (${hours} selected, ${limit} permitted).`);
  }
  if (hasBachelorProject && entries.some(e => !rules.approvedCompanionCourses.includes(id(e.course)))) {
    report('Bachelor companion courses require extra-hours approval before adding them.');
  }
  return entries.map(entry => ({ ...entry, category: hasBachelorProject ? 'Extra' :
    rules.mandatory.includes(id(entry.course)) ? 'Mandatory' : 'Regular' }));
}

function applySelectionRules(input) {
  const { OfferingError } = require('./courseOfferings');
  return checkSelectionRules({ ...input, report: message => { throw new OfferingError(message, 409); } });
}

module.exports = { calculate, loadRules, applySelectionRules, checkSelectionRules, id, isHumanity };
