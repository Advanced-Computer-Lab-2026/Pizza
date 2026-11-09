const { resolveCalendar } = require('./scheduleView');

const idOf = value => String(value?._id || value || '');

function courseCodes(schedule) {
  const codes = (schedule.courses || []).map(entry => entry.course?.courseCode);
  if (!codes.length || codes.some(code => typeof code !== 'string' || !code.trim())) return null;
  const normalized = codes.map(code => code.trim().toUpperCase());
  if (normalized.some(code => !code) || new Set(normalized).size !== normalized.length) return null;
  return new Set(normalized);
}

function eligibleDestinations(schedule, templates) {
  const subjects = courseCodes(schedule);
  if (!subjects) return [];
  return templates.flatMap(template => {
    if (template.status !== 'Published' || idOf(template.term) !== idOf(schedule.term) ||
        idOf(template) === idOf(schedule.scheduleTemplate) || template.groupNumber === schedule.groupNumber ||
        !Number.isSafeInteger(template.groupNumber) || template.groupNumber < 1) return [];
    const codes = courseCodes(template);
    if (!codes || codes.size !== subjects.size || [...codes].some(code => !subjects.has(code))) return [];
    const calendar = resolveCalendar(template);
    if (calendar.issues.length) return [];
    return [{ id: idOf(template), groupNumber: template.groupNumber, major: template.major,
      semester: template.semester, courseCodes: [...codes].sort(), ...calendar }];
  }).sort((a, b) => a.groupNumber - b.groupNumber || a.id.localeCompare(b.id));
}

module.exports = { eligibleDestinations };
