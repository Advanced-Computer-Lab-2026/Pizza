const mongoose = require('mongoose');
const { Temporal } = require('@js-temporal/polyfill');
const Appointment = require('../models/Appointment');
const StudentProfile = require('../models/StudentProfile');
const ConsultationAction = require('../models/ConsultationAction');

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const idOf = value => String(value?._id || value || '');
const APPOINTMENT_FIELDS = '_id student advisor startAt endAt purpose status';
const ACTION_FIELDS = '_id appointment student advisor owner ownerRole title description dueDate status progressNote version closedAt history createdAt updatedAt';
const OPEN_STATUSES = ['Pending', 'InProgress'];

function requireRole(actor, roles) {
  if (!roles.includes(actor?.role)) fail('You are not allowed to use this consultation feature.', 403);
}

function validateId(value, label = 'consultation') {
  if (!mongoose.isObjectIdOrHexString(value)) fail(`Invalid ${label}.`);
}

function validateDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Enter a valid date in YYYY-MM-DD format.');
  try {
    const date = Temporal.PlainDate.from(value, { overflow: 'reject' });
    if (date.toString() !== value) fail('Enter a valid calendar date.');
    return date;
  } catch { fail('Enter a valid calendar date.'); }
}

function campusDate(now = new Date()) {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO('Africa/Cairo').toPlainDate().toString();
}

function validateBody(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Request body must be an object.');
  if (Object.keys(body).some(key => !allowed.includes(key))) fail('Request contains an unsupported field.');
}

function text(value, field, max, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    fail(`${field} must be ${required ? 'non-empty ' : ''}text of at most ${max} characters.`);
  }
  return value.trim();
}

async function actorScope(actor) {
  requireRole(actor, ['Student', 'Advisor']);
  if (actor.role === 'Advisor') return { advisor: actor._id };
  const student = await StudentProfile.findOne({ user: actor._id, studentType: 'Advising' }).select('_id user').lean();
  if (!student) fail('Only advising students may access consultation follow-up.', 403);
  return { student: student._id };
}

async function ownedConsultation(actor, appointmentId) {
  validateId(appointmentId);
  const scope = await actorScope(actor);
  const appointment = await Appointment.findOne({ _id: appointmentId, ...scope }).select(APPOINTMENT_FIELDS).lean();
  if (!appointment) fail('Consultation not found.', 404);
  return appointment;
}

function serializeAction(row, actor, now = new Date()) {
  const isOwner = idOf(row.owner) === idOf(actor._id);
  const isAdvisor = actor.role === 'Advisor' && idOf(row.advisor) === idOf(actor._id);
  return {
    id: idOf(row), appointmentId: idOf(row.appointment), title: row.title, description: row.description || '',
    ownerRole: row.ownerRole, dueDate: row.dueDate, status: row.status, progressNote: row.progressNote || '',
    overdue: OPEN_STATUSES.includes(row.status) && row.dueDate < campusDate(now), version: row.version,
    canUpdate: isOwner && row.status !== 'Closed', canClose: isAdvisor && row.status === 'Completed',
    closedAt: row.closedAt || null,
    history: (row.history || []).map(entry => ({
      actorRole: entry.actorRole, event: entry.event, status: entry.status, note: entry.note || '', at: entry.at
    }))
  };
}

async function listConsultations(actor, query = {}) {
  if (Object.keys(query).some(key => key !== 'page')) fail('Only page is supported.');
  if (query.page !== undefined && (typeof query.page !== 'string' || !/^[1-9]\d{0,5}$/.test(query.page))) fail('Invalid page.');
  const page = Number(query.page || 1), pageSize = 20;
  const scope = await actorScope(actor);
  const filter = { ...scope, status: 'Completed' };
  const [rows, total] = await Promise.all([
    Appointment.find(filter).select(APPOINTMENT_FIELDS)
      .populate({ path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName' } })
      .populate('advisor', 'fullName').sort({ startAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Appointment.countDocuments(filter)
  ]);
  const counts = rows.length ? await ConsultationAction.aggregate([
    { $match: { appointment: { $in: rows.map(row => row._id) } } },
    { $group: { _id: '$appointment', total: { $sum: 1 }, completed: { $sum: { $cond: [{ $in: ['$status', ['Completed', 'Closed']] }, 1, 0] } } } }
  ]) : [];
  const byId = new Map(counts.map(row => [idOf(row._id), row]));
  return { page, total, totalPages: Math.ceil(total / pageSize), consultations: rows.map(row => ({
    id: idOf(row), startAt: row.startAt, endAt: row.endAt, purpose: row.purpose, status: row.status,
    student: { name: row.student?.user?.fullName || 'Student unavailable', studentId: row.student?.studentId || '' },
    advisor: row.advisor?.fullName || 'Advisor unavailable',
    actionCount: byId.get(idOf(row))?.total || 0, completedActionCount: byId.get(idOf(row))?.completed || 0
  })) };
}

async function listActions(actor, appointmentId) {
  const appointment = await ownedConsultation(actor, appointmentId);
  const rows = await ConsultationAction.find({ appointment: appointment._id }).select(ACTION_FIELDS)
    .sort({ dueDate: 1, _id: 1 }).lean();
  return { appointmentId: idOf(appointment), canCreate: actor.role === 'Advisor' && appointment.status === 'Completed',
    actions: rows.map(row => serializeAction(row, actor)) };
}

async function createAction(actor, appointmentId, body) {
  requireRole(actor, ['Advisor']);
  validateBody(body, ['title', 'description', 'ownerRole', 'dueDate']);
  const title = text(body.title, 'Title', 200, true);
  const description = text(body.description, 'Description', 2000);
  if (!['Student', 'Advisor'].includes(body.ownerRole)) fail('Owner must be Student or Advisor.');
  validateDate(body.dueDate);
  const appointment = await ownedConsultation(actor, appointmentId);
  if (appointment.status !== 'Completed') fail('Action items can be agreed only for completed consultations.', 409);
  const student = await StudentProfile.findOne({ _id: appointment.student, studentType: 'Advising' }).select('user').lean();
  if (!student?.user) fail('Advising student not found.', 404);
  const row = await ConsultationAction.create({
    appointment: appointment._id, student: appointment.student, advisor: appointment.advisor,
    owner: body.ownerRole === 'Student' ? student.user : appointment.advisor, ownerRole: body.ownerRole,
    title, description, dueDate: body.dueDate, status: 'Pending', version: 1,
    history: [{ actor: actor._id, actorRole: actor.role, event: 'Created', status: 'Pending', at: new Date() }]
  });
  return serializeAction(row, actor);
}

async function updateAction(actor, appointmentId, actionId, body) {
  validateId(actionId, 'action item');
  validateBody(body, ['expectedVersion', 'status', 'progressNote']);
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1) fail('A valid expectedVersion is required.');
  if (!['Pending', 'InProgress', 'Completed', 'Closed'].includes(body.status)) fail('Invalid action item status.');
  const note = text(body.progressNote, 'Progress note', 2000);
  const appointment = await ownedConsultation(actor, appointmentId);
  const row = await ConsultationAction.findOne({ _id: actionId, appointment: appointment._id }).select(ACTION_FIELDS).lean();
  if (!row) fail('Action item not found.', 404);
  const isOwner = idOf(row.owner) === idOf(actor._id);
  const closing = body.status === 'Closed';
  if (closing) {
    if (actor.role !== 'Advisor' || idOf(row.advisor) !== idOf(actor._id)) fail('Only this consultation’s Advisor may close an action item.', 403);
    if (row.status !== 'Completed') fail('An action item must be completed before the Advisor can close it.', 409);
  } else if (!isOwner) fail('You may update progress only on action items assigned to you.', 403);
  if (row.status === 'Closed') fail('Closed action items cannot be changed.', 409);
  if (row.version !== body.expectedVersion) fail('This action item changed. Refresh before saving again.', 409);
  const now = new Date();
  const updated = await ConsultationAction.findOneAndUpdate({ _id: row._id, appointment: appointment._id,
    version: body.expectedVersion, status: row.status }, {
    $set: { status: body.status, ...(closing ? { closedAt: now, closedBy: actor._id } : { progressNote: note }) },
    $inc: { version: 1 },
    $push: { history: { actor: actor._id, actorRole: actor.role, event: closing ? 'Closed' : 'Updated',
      status: body.status, note, at: now } }
  }, { returnDocument: 'after', runValidators: true }).select(ACTION_FIELDS).lean();
  if (!updated) fail('This action item changed. Refresh before saving again.', 409);
  return serializeAction(updated, actor);
}

module.exports = { listConsultations, listActions, createAction, updateAction, serializeAction,
  requireRole, validateId, validateDate, campusDate, idOf };
