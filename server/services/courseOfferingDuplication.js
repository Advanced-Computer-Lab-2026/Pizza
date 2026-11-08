const { createHash, randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const { OfferingError } = require('./courseOfferings');
const { meetingsFor, overlaps } = require('../models/shared/meetings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const id = value => String(value?._id || value || '');
const references = [
  { path: 'course', select: 'courseCode title' },
  { path: 'instructors', select: 'fullName email' },
  { path: 'slots.instructor', select: 'fullName email' },
  { path: 'slots.meetings.instructor', select: 'fullName email' }
];

function selection(body, committing = false) {
  const allowed = ['sourceTerm', 'targetTerm', ...(committing ? ['previewToken'] : [])];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !allowed.includes(k))) {
    throw new OfferingError('Select a source term and a target term.');
  }
  for (const field of ['sourceTerm', 'targetTerm']) {
    if (typeof body[field] !== 'string' || !mongoose.isObjectIdOrHexString(body[field])) throw new OfferingError('Select valid source and target terms.');
  }
  if (body.sourceTerm.toLowerCase() === body.targetTerm.toLowerCase()) throw new OfferingError('Choose two different terms.');
  if (committing && (typeof body.previewToken !== 'string' || !/^[a-f0-9]{64}$/.test(body.previewToken))) {
    throw new OfferingError('Preview the duplication before creating drafts.');
  }
  return { sourceTerm: body.sourceTerm.toLowerCase(), targetTerm: body.targetTerm.toLowerCase() };
}

// Explicit allowlists exclude enrollment, publication, history, old IDs and stored capacities.
function copyInput(source, targetTerm) {
  return {
    course: id(source.course), term: targetTerm, section: source.section || '1', isPublished: false,
    instructors: (source.instructors || []).map(id),
    eligibleGroups: (source.eligibleGroups || []).map(g => ({ major: g.major, semester: g.semester })),
    slots: (source.slots || []).map(slot => ({
      slotId: randomUUID(), type: slot.type, groupNumber: slot.groupNumber,
      maxCapacity: slot.maxCapacity, assignedCount: 0,
      ...(slot.instructor ? { instructor: id(slot.instructor) } : {}),
      meetings: meetingsFor(slot).map(meeting => ({
        day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room,
        ...(meeting.instructor ? { instructor: id(meeting.instructor) } : {})
      }))
    }))
  };
}

function flagConflicts(rows, targetOfferings) {
  const byResource = new Map();
  function add(offering, rowIndex) {
    for (const slot of offering.slots || []) for (const meeting of meetingsFor(slot)) {
      const instructors = meeting.instructor ? [meeting.instructor] : slot.instructor ? [slot.instructor] : offering.instructors || [];
      const resources = [
        { type: 'Room', key: String(meeting.room || '').trim().toLowerCase(), label: meeting.room },
        ...instructors.map(person => ({ type: 'Instructor', key: id(person), label: person.fullName || person.email || 'Assigned instructor' }))
      ];
      for (const resource of resources) {
        if (!resource.key) continue;
        const key = `${meeting.day}:${resource.type}:${resource.key}`;
        if (!byResource.has(key)) byResource.set(key, []);
        byResource.get(key).push({ meeting, rowIndex, courseCode: offering.course?.courseCode || 'Existing offering',
          group: `${slot.type} ${slot.groupNumber}`, resource });
      }
    }
  }
  rows.forEach((row, index) => { if (row.action === 'Copy') add(row.structure, index); });
  targetOfferings.forEach(offering => add(offering, null));
  for (const entries of byResource.values()) {
    entries.sort((a, b) => a.meeting.startTime.localeCompare(b.meeting.startTime));
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length && entries[j].meeting.startTime < entries[i].meeting.endTime; j++) {
        const a = entries[i], b = entries[j];
        if (!overlaps(a.meeting, b.meeting)) continue;
        for (const [current, other] of [[a, b], [b, a]]) {
          if (current.rowIndex === null) continue;
          rows[current.rowIndex].conflicts.push({ type: current.resource.type, resource: current.resource.label,
            day: current.meeting.day, startTime: current.meeting.startTime, endTime: current.meeting.endTime,
            group: current.group, withCourse: other.courseCode, withGroup: other.group });
        }
      }
    }
  }
}

async function buildPlan(terms, session = null) {
  const source = await AcademicTerm.findById(terms.sourceTerm).session(session).lean();
  const target = await AcademicTerm.findById(terms.targetTerm).session(session).lean();
  if (!source || !target) throw new OfferingError('Source or target academic term no longer exists.', 404);
  if (!['Winter', 'Spring', 'Summer'].includes(source.season) || !['Winter', 'Spring', 'Summer'].includes(target.season) ||
      !(new Date(source.termStart) < new Date(target.termStart))) {
    throw new OfferingError('The source must be a previous Winter, Spring or Summer term before the target term.');
  }
  const sourceOfferings = await CourseOffering.find({ term: source._id }).populate(references).sort({ _id: 1 }).session(session).lean();
  const targetOfferings = await CourseOffering.find({ term: target._id }).populate(references).sort({ _id: 1 }).session(session).lean();
  const existing = new Map(targetOfferings.filter(o => o.course).map(o => [id(o.course), id(o)]));
  const rows = sourceOfferings.map(offering => {
    if (!offering.course) return {
      sourceOfferingId: id(offering), course: { _id: null, courseCode: 'Unavailable catalogue course', title: 'Source offering requires attention' },
      action: 'Unavailable', existingOfferingId: null, structure: offering, conflicts: [],
      issue: 'The source offering refers to a catalogue course that no longer exists. This offering will not be copied.'
    };
    return { sourceOfferingId: id(offering), course: offering.course, action: existing.has(id(offering.course)) ? 'Skip' : 'Copy',
      existingOfferingId: existing.get(id(offering.course)) || null, structure: offering, conflicts: [] };
  });
  flagConflicts(rows, targetOfferings);
  const termInfo = term => ({ _id: id(term), year: term.year, season: term.season, termCode: term.termCode });
  const calendar = term => ({ ...termInfo(term), termStart: term.termStart, termEnd: term.termEnd,
    teachingStart: term.teachingStart, teachingEnd: term.teachingEnd, advisingDeadline: term.advisingDeadline });
  const previewToken = createHash('sha256').update(JSON.stringify({ source: calendar(source), target: calendar(target), sourceOfferings, targetOfferings })).digest('hex');
  return { source: termInfo(source), target: termInfo(target), previewToken, rows,
    summary: { total: rows.length, toCopy: rows.filter(r => r.action === 'Copy').length,
      skipped: rows.filter(r => r.action === 'Skip').length, unavailable: rows.filter(r => r.action === 'Unavailable').length,
      withConflicts: rows.filter(r => r.action === 'Copy' && r.conflicts.length).length } };
}

async function previewDuplication(body) {
  return buildPlan(selection(body));
}

async function duplicateOfferings(body) {
  const terms = selection(body, true);
  return transaction(async session => {
    // Revalidate the preview under the same locks used by offering edits and seat allocation.
    // The lock's revision is excluded from the hash because acquiring it changes that field.
    await lockTerms([terms.sourceTerm, terms.targetTerm], session);
    const plan = await buildPlan(terms, session);
    if (plan.previewToken !== body.previewToken) throw new OfferingError('The source or target changed since the preview. Refresh the preview before duplicating.', 409);
    for (const row of plan.rows) {
      if (row.action !== 'Copy') continue;
      const [created] = await CourseOffering.create([copyInput(row.structure, terms.targetTerm)], { session });
      row.createdOfferingId = id(created);
    }
    return { ...plan, summary: { ...plan.summary, copied: plan.summary.toCopy },
      message: `Offerings duplicated as unpublished drafts.${plan.summary.unavailable ? ` ${plan.summary.unavailable} unavailable catalogue offering(s) were excluded.` : ''} Review conflicts and publish each offering before scheduling.` };
  });
}

module.exports = { previewDuplication, duplicateOfferings };
