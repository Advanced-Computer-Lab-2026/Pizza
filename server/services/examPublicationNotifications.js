const Schedule = require('../models/Schedule');
const { createHash } = require('node:crypto');
const StudentProfile = require('../models/StudentProfile');
const { confirmedRegistrationFilter } = require('./examPreparation');
const notifications = require('./notificationService');
const { registrationFingerprints } = require('./examTimetableValidation');
const id = value => String(value?._id || value || '');
const fields = ['courseCode', 'title', 'date', 'startTime', 'endTime', 'duration', 'location'];
const registrationKey = (student, course) => createHash('sha256').update(`${student}:${course}`).digest('hex');
const registrationAudience = registrations => [...new Set(registrations.map(row => registrationKey(id(row.studentId), id(row.courseId))))].sort();

function examinationChanges(previous, published) {
  const before = new Map((previous?.entries || []).map(entry => [id(entry.courseId), entry]));
  const after = new Map(published.entries.map(entry => [id(entry.courseId), entry]));
  return [...new Set([...before.keys(), ...after.keys()])].sort().flatMap(courseId => {
    const oldEntry = before.get(courseId), newEntry = after.get(courseId);
    const typeChanged = previous?.examType && published.examType && previous.examType !== published.examType;
    if (oldEntry && newEntry && !typeChanged && fields.every(field => oldEntry[field] === newEntry[field])) return [];
    return [{ courseId, before: oldEntry || null, after: newEntry || null }];
  });
}

const describe = entry => `${entry.courseCode} (${entry.title}), ${entry.date}, ${entry.startTime}-${entry.endTime} Cairo time, ${entry.duration} minutes, location: ${entry.location}`;

// These notifications share the publication transaction: failed validation,
// stale writes and failed commits never leave a visible publication notice.
async function notifyPublication({ period, data, published, previous, session }) {
  const changes = examinationChanges(previous, published);
  const changed = new Map(changes.map(change => [change.courseId, change]));
  const after = new Map(published.entries.map(entry => [id(entry.courseId), entry]));
  const previousAudience = new Set(previous?.registrationAudience || []), currentFingerprints = registrationFingerprints(data);
  const schedules = await Schedule.find(confirmedRegistrationFilter(period.term)).select('student courses.course').session(session).lean();
  const relevant = new Map();
  for (const schedule of schedules) {
    const student = id(schedule.student);
    const courses = new Set((schedule.courses || []).map(entry => id(entry.course)).filter(course => changed.has(course) || after.has(course) &&
      (Array.isArray(previous?.registrationAudience) ? !previousAudience.has(registrationKey(student, course))
        : previous?.registrationFingerprints?.[course] !== currentFingerprints[course])));
    if (!courses.size) continue;
    if (!relevant.has(student)) relevant.set(student, new Set());
    for (const course of courses) relevant.get(student).add(course);
  }
  if (!relevant.size) return;
  const profiles = await StudentProfile.find({ _id: { $in: [...relevant.keys()] } }).select('_id user')
    .populate('user', '_id role accountStatus').session(session).lean();
  const sent = new Set();
  for (const profile of profiles) {
    if (profile.user?.role !== 'Student' || profile.user.accountStatus !== 'Active') continue;
    for (const courseId of relevant.get(id(profile)) || []) {
      const recipient = id(profile.user), key = `${recipient}:${courseId}`;
      if (sent.has(key)) continue; sent.add(key);
      const change = changed.get(courseId) || { before: null, after: after.get(courseId) }, course = change.after || change.before;
      const action = !previous ? 'published' : !changed.has(courseId) ? 'confirmed' : !change.after ? 'removed' : !change.before ? 'added' : 'changed';
      const detail = action === 'changed' ? `${previous.examType && published.examType && previous.examType !== published.examType ? `Examination type: ${previous.examType} to ${published.examType}. ` : ''}Previous: ${describe(change.before)}. Updated: ${describe(change.after)}.`
        : action === 'removed' ? `Removed examination: ${describe(change.before)}.` : `${describe(course)}.`;
      await notifications.createInAppNotification({ recipient, type: previous ? 'ExamTimetableChanged' : 'ExamTimetablePublished',
        title: `${period.type} examination ${action}: ${course.courseCode}`,
        message: `${data.period.term.termCode || 'Academic term'} - ${detail} Open My examinations to view your current published timetable.`,
        relatedEntityType: 'ExamPeriod', relatedEntityId: period._id,
        dedupeKey: `exam:${id(published)}:${courseId}:${recipient}` }, session);
    }
  }
}
module.exports = { examinationChanges, notifyPublication, registrationAudience };
