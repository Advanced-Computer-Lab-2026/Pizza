const CALENDAR_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS = CALENDAR_DAYS.filter(day => day !== 'Friday');
const TYPES = ['Midterm', 'Final'];
const DEFAULT_DURATIONS = { Midterm: 120, Final: 180 };
const FIELDS = ['term', 'type', 'startDate', 'endDate', 'allowedDays', 'timeSlots', 'defaultDuration'];
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01') return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Civil dates and local daily times have no UTC offset. Never let Date parsing
// silently normalize an impossible date or shift an allowed weekday.
function validateExamPeriod(input) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  if (typeof input.term !== 'string' || !/^[a-f\d]{24}$/i.test(input.term)) add('term', 'Select a valid academic term.');
  if (!TYPES.includes(input.type)) add('type', 'Examination type must be Midterm or Final.');
  const datesValid = validDate(input.startDate) && validDate(input.endDate);
  if (!validDate(input.startDate)) add('startDate', 'Enter a valid start date in YYYY-MM-DD format.');
  if (!validDate(input.endDate)) add('endDate', 'Enter a valid end date in YYYY-MM-DD format.');
  if (datesValid && input.startDate > input.endDate) add('endDate', 'End date must be on or after start date.');

  const daysValid = Array.isArray(input.allowedDays) && input.allowedDays.length > 0 &&
    input.allowedDays.every(day => DAYS.includes(day)) && new Set(input.allowedDays).size === input.allowedDays.length;
  if (Array.isArray(input.allowedDays) && input.allowedDays.includes('Friday')) {
    add('allowedDays', 'Friday is a university day off and cannot be an allowed examination day.');
  } else if (!daysValid) add('allowedDays', 'Choose at least one allowed weekday, without duplicates.');
  if (daysValid && datesValid && input.startDate <= input.endDate) {
    const start = new Date(input.startDate + 'T00:00:00Z');
    const end = new Date(input.endDate + 'T00:00:00Z');
    const length = Math.min(7, Math.round((end - start) / 86400000) + 1);
    const hasDay = Array.from({ length }, (_, index) => CALENDAR_DAYS[(start.getUTCDay() + index) % 7])
      .some(day => input.allowedDays.includes(day));
    if (!hasDay) add('allowedDays', 'At least one allowed weekday must occur within the examination dates.');
  }

  const durationValid = Number.isInteger(input.defaultDuration) && input.defaultDuration > 0 && input.defaultDuration < 1440;
  if (!durationValid) add('defaultDuration', 'Default duration must be a whole number of minutes between 1 and 1439.');
  else if (TYPES.includes(input.type) && input.defaultDuration !== DEFAULT_DURATIONS[input.type]) {
    add('defaultDuration', `Duration is fixed at ${DEFAULT_DURATIONS[input.type]} minutes for ${input.type.toLowerCase()} examinations.`);
  }
  if (!Array.isArray(input.timeSlots) || !input.timeSlots.length) {
    add('timeSlots', 'Add at least one daily time slot.');
  } else {
    const validSlots = [];
    input.timeSlots.forEach((slot, index) => {
      const field = `timeSlots.${index}`;
      if (!slot || typeof slot.startTime !== 'string' || typeof slot.endTime !== 'string' ||
          !timePattern.test(slot.startTime) || !timePattern.test(slot.endTime)) {
        add(field, `Slot ${index + 1}: use 24-hour HH:mm start and end times.`);
      } else if (slot.startTime >= slot.endTime) {
        add(field, `Slot ${index + 1}: end time must be later on the same day.`);
      } else {
        validSlots.push(slot);
        if (durationValid && minutes(slot.endTime) - minutes(slot.startTime) < input.defaultDuration) {
          add(field, `Slot ${index + 1}: the default examination duration must fit within this slot.`);
        } else if (durationValid && minutes(slot.endTime) - minutes(slot.startTime) !== input.defaultDuration) {
          add(field, `Slot ${index + 1}: end time must be exactly ${input.defaultDuration} minutes after its start time.`);
        }
      }
    });
    validSlots.sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (validSlots.some((slot, index) => index > 0 && slot.startTime < validSlots[index - 1].endTime)) {
      add('timeSlots', 'Daily time slots must not overlap. Adjacent slots are allowed.');
    }
  }
  return errors;
}

function configurationFields(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('Provide an examination period configuration.'), { status: 400 });
  }
  const allowed = partial ? [...FIELDS, 'expectedVersion'] : FIELDS;
  if (Object.keys(body).some(field => !allowed.includes(field))) {
    throw Object.assign(new Error('The request contains unsupported examination period fields.'), { status: 400 });
  }
  const fields = Object.fromEntries(FIELDS.filter(field => Object.hasOwn(body, field)).map(field => [field, body[field]]));
  if (!Object.keys(fields).length) throw Object.assign(new Error('Provide fields to configure.'), { status: 400 });
  if (TYPES.includes(fields.type) && !Object.hasOwn(fields, 'defaultDuration')) {
    fields.defaultDuration = DEFAULT_DURATIONS[fields.type];
  }
  return fields;
}

module.exports = { DAYS, TYPES, DEFAULT_DURATIONS, FIELDS, validateExamPeriod, configurationFields };
