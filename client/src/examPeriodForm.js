const CALENDAR_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const EXAM_DAYS = CALENDAR_DAYS.filter(day => day !== 'Friday');
const EXAM_DURATIONS = { Midterm: 120, Final: 180 };
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function examSlotEnd(startTime, type) {
  if (typeof startTime !== 'string' || !timePattern.test(startTime) || !Object.hasOwn(EXAM_DURATIONS, type)) return '';
  const end = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3)) + EXAM_DURATIONS[type];
  // Slots must finish on the configured day, never wrap into the next day.
  if (end >= 1440) return '';
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

export function examPeriodForType(form, type) {
  return { ...form, type, defaultDuration: String(EXAM_DURATIONS[type]),
    timeSlots: form.timeSlots.map(({ startTime }) => ({ startTime, endTime: examSlotEnd(startTime, type) })) };
}

export function newExamPeriod(term = '') {
  return examPeriodForType({ term, startDate: '', endDate: '', allowedDays: EXAM_DAYS.slice(0, 5),
    timeSlots: [{ startTime: '09:00' }, { startTime: '12:00' }] }, 'Midterm');
}

export function editExamPeriod(period) {
  return examPeriodForType({ term: period.term?._id || period.term,
    startDate: period.startDate, endDate: period.endDate,
    allowedDays: period.allowedDays.filter(day => EXAM_DAYS.includes(day)), timeSlots: period.timeSlots }, period.type);
}

export function examPeriodBody(form, version) {
  const calculated = examPeriodForType(form, form.type);
  return { ...calculated, defaultDuration: Number(calculated.defaultDuration),
    ...(version !== undefined ? { expectedVersion: version } : {}) };
}

export function examPeriodProblems(form) {
  const errors = [];
  if (!form.term) errors.push('Select an academic term.');
  if (!form.startDate || !form.endDate) errors.push('Set the examination start and end dates.');
  else if (form.startDate > form.endDate) errors.push('End date must be on or after start date.');
  else if (form.allowedDays.length) {
    const start = new Date(form.startDate + 'T00:00:00Z');
    const end = new Date(form.endDate + 'T00:00:00Z');
    const length = Math.min(7, Math.round((end - start) / 86400000) + 1);
    if (Number.isFinite(length) && !Array.from({ length }, (_, index) => CALENDAR_DAYS[(start.getUTCDay() + index) % 7])
      .some(day => form.allowedDays.includes(day))) errors.push('An allowed weekday must occur within the examination dates.');
  }
  if (!form.allowedDays.length) errors.push('Choose at least one allowed weekday.');
  if (form.allowedDays.includes('Friday')) errors.push('Friday is a university day off and cannot be an allowed examination day.');
  const duration = Number(form.defaultDuration);
  if (!Number.isInteger(duration) || duration <= 0 || duration >= 1440) errors.push('Enter a whole duration from 1 to 1439 minutes.');
  if (!form.timeSlots.length) errors.push('Add at least one daily time slot.');
  const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const slots = [...form.timeSlots].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const lateSlot = form.timeSlots.findIndex(slot => timePattern.test(slot.startTime) && !examSlotEnd(slot.startTime, form.type));
  if (lateSlot !== -1) {
    errors.push(`Slot ${lateSlot + 1} would end after 23:59. Choose an earlier start time.`);
  } else if (slots.some(slot => !slot.startTime || !slot.endTime || slot.startTime >= slot.endTime)) {
    errors.push('Each slot needs a start time and a later end time on the same day.');
  } else {
    if (slots.some(slot => minutes(slot.endTime) - minutes(slot.startTime) < duration)) errors.push('The default duration must fit within every daily slot.');
    if (slots.some((slot, index) => index > 0 && slot.startTime < slots[index - 1].endTime)) errors.push('Daily time slots must not overlap.');
  }
  return errors;
}

export function examDate(value) {
  return new Date(value + 'T00:00:00Z').toLocaleDateString('en-GB', {
    timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric'
  });
}
