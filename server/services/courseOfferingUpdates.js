const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const User = require('../models/User');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const StudentProfile = require('../models/StudentProfile');
const { OfferingError, offeringInput } = require('./courseOfferings');
const { meetingsFor, overlaps } = require('../models/shared/meetings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const { matchesAdvisingGroup } = require('./advisingOfferingEligibility');

const selectionTypes = { lectureSlotId: 'Lecture', tutorialSlotId: 'Tutorial', labSlotId: 'Lab' };
const slotFields = ['slotId', 'type', 'groupNumber', 'maxCapacity', 'instructor', 'meetings', 'day', 'startTime', 'endTime', 'room'];
const offeringFields = ['expectedVersion', 'course', 'term', 'section', 'instructors', 'eligibleGroups', 'slots'];
const idOf = value => String(value?._id || value);
const normalizedMajor = value => ({ 'computer science': 'cs', csen: 'cs' }[String(value).trim().toLowerCase()] || String(value).trim().toLowerCase());

function checkFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new OfferingError('Enter update details.');
  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new OfferingError('The update contains unsupported or system-controlled fields.');
  }
}

function currentInput(offering) {
  return {
    course: idOf(offering.course), term: idOf(offering.term),
    instructors: offering.instructors.map(idOf),
    eligibleGroups: offering.eligibleGroups.map(group => ({ major: group.major, semester: group.semester })),
    slots: offering.slots.map(slot => ({
      slotId: slot.slotId, type: slot.type, groupNumber: slot.groupNumber, maxCapacity: slot.maxCapacity,
      ...(slot.instructor ? { instructor: idOf(slot.instructor) } : {}),
      meetings: meetingsFor(slot).map(meeting => ({
        day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room,
        ...(meeting.instructor ? { instructor: idOf(meeting.instructor) } : {})
      }))
    }))
  };
}

function resources(offering) {
  return offering.slots.flatMap(slot => meetingsFor(slot).map(meeting => ({
    ...meeting.toObject?.() || meeting,
    slotId: slot.slotId,
    instructors: meeting.instructor ? [idOf(meeting.instructor)] : slot.instructor ? [idOf(slot.instructor)] : offering.instructors.map(idOf)
  })));
}

function timetableKey(offering) {
  return JSON.stringify({ term: idOf(offering.term), meetings: resources(offering).map(meeting => ({
    slotId: meeting.slotId, day: meeting.day, start: meeting.startTime, end: meeting.endTime,
    room: meeting.room.trim().toLowerCase(), instructors: meeting.instructors.sort()
  })).sort((a, b) => a.slotId.localeCompare(b.slotId) || a.day.localeCompare(b.day) || a.start.localeCompare(b.start)) });
}

function checkResources(candidate, otherOfferings) {
  const candidateMeetings = resources(candidate);
  const others = otherOfferings.flatMap(offering => resources(offering));
  const conflict = (a, b) => {
    if (!overlaps(a, b)) return;
    if (a.room.trim().toLowerCase() === b.room.trim().toLowerCase()) {
      throw new OfferingError(`Room conflict: ${a.room} on ${a.day} at ${a.startTime}.`, 409);
    }
    if (a.instructors.some(id => b.instructors.includes(id))) {
      throw new OfferingError(`Instructor conflict on ${a.day} at ${a.startTime}.`, 409);
    }
  };
  for (let i = 0; i < candidateMeetings.length; i++) {
    for (let j = i + 1; j < candidateMeetings.length; j++) conflict(candidateMeetings[i], candidateMeetings[j]);
    for (const other of others) conflict(candidateMeetings[i], other);
  }
}

function checkSelectedTimetable(record, offeringMap, candidateId) {
  const selected = [];
  for (const entry of record.courses) {
    for (const [field, type] of Object.entries(selectionTypes)) {
      if (!entry[field]) continue;
      const offering = offeringMap.get(idOf(entry.offering));
      if (!offering || idOf(offering.term) !== idOf(record.term) || idOf(offering.course) !== idOf(entry.course)) {
        throw new OfferingError('An affected schedule references an invalid offering. Correct its assignments before editing.', 409);
      }
      const slot = offering.slots.find(item => item.slotId === entry[field] && item.type === type);
      if (!slot) throw new OfferingError('An affected schedule references an invalid slot. Correct its assignments before editing.', 409);
      for (const meeting of meetingsFor(slot)) {
        if (selected.some(previous => overlaps(previous.meeting, meeting) &&
            (previous.offering === candidateId || idOf(offering._id) === candidateId))) {
          throw new OfferingError('The update would create a timetable conflict in a student schedule or standard schedule template.', 409);
        }
        selected.push({ meeting, offering: idOf(offering._id) });
      }
    }
  }
}

function eligible(candidate, major, semester) {
  return candidate.eligibleGroups.some(group => normalizedMajor(group.major) === normalizedMajor(major) && group.semester === semester);
}

async function updateOffering({ offeringId, body, slotId }) {
  checkFields(body, slotId ? ['expectedVersion', ...slotFields.filter(field => field !== 'slotId')] : offeringFields);
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) throw new OfferingError('Reload the offering before editing it; an expected version is required.');
  if (Object.keys(body).length === 1) throw new OfferingError('Provide at least one field to update.');
  const updated = await transaction(async session => {
    const offering = await CourseOffering.findById(offeringId).session(session);
    if (!offering) throw new OfferingError('Course offering not found.', 404);
    if (body.expectedVersion !== (offering.__v || 0)) throw new OfferingError('This offering changed. Reload it before saving your edits.', 409);
    await lockTerms([offering.term, ...(body.term ? [body.term] : [])], session);
    const original = offering.toObject();
    const input = currentInput(offering);
    if (slotId) {
      const index = input.slots.findIndex(slot => slot.slotId === slotId);
      if (index === -1) throw new OfferingError('Slot not found.', 404);
      const changes = { ...body };
      delete changes.expectedVersion;
      // Supplying legacy time fields updates a single-meeting group without losing other meetings.
      const meetingFields = ['day', 'startTime', 'endTime', 'room'];
      if (meetingFields.some(field => changes[field] !== undefined)) {
        if (changes.meetings !== undefined || input.slots[index].meetings.length !== 1) throw new OfferingError('Use the meetings array when updating a group with multiple weekly meetings.');
        changes.meetings = [{ ...input.slots[index].meetings[0], ...Object.fromEntries(meetingFields.filter(field => changes[field] !== undefined).map(field => [field, changes[field]])) }];
        for (const field of meetingFields) delete changes[field];
      }
      if (changes.instructor === null || changes.instructor === '') delete input.slots[index].instructor;
      input.slots[index] = { ...input.slots[index], ...changes };
    } else {
      for (const field of ['course', 'term', 'instructors', 'eligibleGroups', 'slots']) if (body[field] !== undefined) input[field] = body[field];
    }
    if (!Array.isArray(input.slots) || input.slots.length !== offering.slots.length) throw new OfferingError('Update existing groups here. Group deletion belongs to the delete action.');
    const slotIds = input.slots.map(slot => slot?.slotId);
    if (new Set(slotIds).size !== slotIds.length || slotIds.some(id => !offering.slots.some(slot => slot.slotId === id))) {
      throw new OfferingError('Updates must preserve every existing slot ID.');
    }
    for (const slot of input.slots) {
      checkFields(slot, slotFields);
      const previous = offering.slots.find(item => item.slotId === slot.slotId);
      if (['Lecture', 'Tutorial', 'Lab'].includes(slot.type) && slot.type !== previous.type && previous.assignedCount > 0) {
        throw new OfferingError('An assigned group cannot change component type. Move its assignments first.', 409);
      }
    }
    // Reuse creation validation, but restore existing IDs and server-owned counts.
    const normalized = offeringInput(input);
    normalized.slots.forEach((slot, index) => {
      const previous = offering.slots.find(item => item.slotId === input.slots[index].slotId);
      slot.slotId = previous.slotId;
      slot._id = previous._id;
      slot.assignedCount = previous.assignedCount;
      if (slot.maxCapacity < previous.assignedCount) {
        throw new OfferingError(`${slot.type} group ${slot.groupNumber} has ${previous.assignedCount} assigned students; capacity cannot be lower.`, 409);
      }
      if (slot.type !== previous.type && previous.assignedCount > 0) throw new OfferingError('An assigned group cannot change component type. Move its assignments first.', 409);
    });
    // Operations on one MongoDB transaction session must run sequentially.
    const course = await Course.exists({ _id: normalized.course }).session(session);
    const term = await AcademicTerm.exists({ _id: normalized.term }).session(session);
    const newInstructorIds = normalized.instructors.filter(id => !original.instructors.some(previous => idOf(previous) === id));
    const instructors = newInstructorIds.length ? await User.find({ _id: { $in: newInstructorIds }, role: { $ne: 'Student' }, accountStatus: 'Active' }).select('_id email').session(session) : [];
    const schedules = await Schedule.find({ 'courses.offering': offering._id }).session(session);
    const templates = await ScheduleTemplate.find({ 'courses.offering': offering._id }).session(session);
    if (!course || !term) throw new OfferingError('Catalogue course or academic term not found.', 404);
    if (instructors.length !== newInstructorIds.length || instructors.some(user => !user.email.endsWith('@guc.edu.eg'))) throw new OfferingError('New instructors must be existing active GUC staff accounts.');
    const relinking = normalized.course !== idOf(offering.course) || normalized.term !== idOf(offering.term);
    if (relinking && (offering.slots.some(slot => slot.assignedCount > 0) || schedules.length || templates.length)) {
      throw new OfferingError('Course or term cannot change while this offering has assignments or is used in a schedule/template.', 409);
    }
    if (await CourseOffering.exists({ _id: { $ne: offering._id }, course: normalized.course, term: normalized.term }).session(session)) {
      throw new OfferingError('This course already has an offering in the selected term.', 409);
    }
    offering.course = normalized.course; offering.term = normalized.term;
    offering.instructors = normalized.instructors; offering.eligibleGroups = normalized.eligibleGroups;
    offering.slots = normalized.slots;
    if (body.section !== undefined) {
      if (typeof body.section !== 'string' || !body.section.trim()) throw new OfferingError('Section is required.');
      offering.section = body.section.trim();
    }
    await offering.validate();
    if (timetableKey(original) !== timetableKey(offering)) {
      const others = await CourseOffering.find({ term: offering.term, _id: { $ne: offering._id } }).session(session);
      checkResources(offering, others);
      const referencedIds = [...new Set([...schedules, ...templates].flatMap(record => record.courses.filter(entry => entry.offering).map(entry => idOf(entry.offering))))];
      const referenced = referencedIds.length ? await CourseOffering.find({ _id: { $in: referencedIds } }).session(session) : [];
      const offeringMap = new Map(referenced.map(item => [idOf(item._id), item]));
      offeringMap.set(idOf(offering._id), offering);
      for (const record of [...schedules, ...templates]) checkSelectedTimetable(record, offeringMap, idOf(offering._id));
    }
    // Component changes must also preserve selected slot types, even with identical times.
    for (const record of [...schedules, ...templates]) for (const entry of record.courses) {
      if (idOf(entry.offering) !== idOf(offering._id)) continue;
      for (const [field, type] of Object.entries(selectionTypes)) if (entry[field] && !offering.slots.some(slot => slot.slotId === entry[field] && slot.type === type)) {
        throw new OfferingError('An assigned slot cannot change component type. Move its assignments first.', 409);
      }
    }
    const eligibilityChanged = JSON.stringify(input.eligibleGroups) !== JSON.stringify(original.eligibleGroups.map(group => ({ major: group.major, semester: group.semester })));
    if (eligibilityChanged) {
      for (const template of templates) if (!eligible(offering, template.major, template.semester)) throw new OfferingError('The eligible groups must still include every standard schedule template using this offering.', 409);
      if (schedules.length) {
        const students = await StudentProfile.find({ _id: { $in: schedules.map(schedule => schedule.student) } }).session(session);
        const advisingCourse = students.some(student => student.studentType === 'Advising')
          ? await Course.findById(offering.course).select('recommendedSemester').session(session) : null;
        if (students.length !== new Set(schedules.map(schedule => idOf(schedule.student))).size || students.some(student => student.studentType === 'Advising'
          ? !advisingCourse || !matchesAdvisingGroup(offering, advisingCourse, student) : !eligible(offering, student.major, student.currentSemester))) {
          throw new OfferingError('The eligible groups must still include every student assigned to this offering.', 409);
        }
      }
    }
    await offering.save({ session });
    return offering;
  });
  // The transaction helper ends the session; later population must not reuse it.
  updated.$session(null);
  return updated;
}

module.exports = { updateOffering };
