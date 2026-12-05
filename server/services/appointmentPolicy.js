const AppointmentPolicy = require('../models/AppointmentPolicy');

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isMinutes = value => Number.isSafeInteger(value) && value >= 0;

function validatePolicy(body) {
  if (!isObject(body)) return 'Request body must be an object.';
  if (Object.keys(body).some(key => !['expectedVersion', 'bookingNotice', 'cancellationNotice', 'reminders'].includes(key))) {
    return 'Request contains an unsupported field.';
  }
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return 'expectedVersion must be a non-negative integer.';
  }
  for (const [field, value] of [['bookingNotice', body.bookingNotice], ['cancellationNotice', body.cancellationNotice]]) {
    if (!isObject(value) || Object.keys(value).some(key => key !== 'minimumLeadTimeMinutes') ||
        !isMinutes(value.minimumLeadTimeMinutes)) {
      return `${field}.minimumLeadTimeMinutes must be a non-negative whole number of minutes.`;
    }
  }
  if (!Array.isArray(body.reminders)) return 'reminders must be an array.';
  for (const [index, reminder] of body.reminders.entries()) {
    if (!isObject(reminder) || Object.keys(reminder).some(key => key !== 'leadTimeMinutes') ||
        !isMinutes(reminder.leadTimeMinutes)) {
      return `Reminder ${index + 1} leadTimeMinutes must be a non-negative whole number of minutes.`;
    }
  }
  return null;
}

function serialize(policy) {
  if (!policy) return null;
  return {
    id: String(policy._id),
    bookingNotice: { minimumLeadTimeMinutes: policy.bookingNotice.minimumLeadTimeMinutes },
    cancellationNotice: { minimumLeadTimeMinutes: policy.cancellationNotice.minimumLeadTimeMinutes },
    reminders: (policy.reminders || []).map(({ _id, leadTimeMinutes }) => ({
      ...(_id && { id: String(_id) }), leadTimeMinutes
    })),
    version: policy.version,
    updatedBy: String(policy.updatedBy),
    updatedAt: policy.updatedAt
  };
}

async function getPolicy() {
  return serialize(await AppointmentPolicy.findOne({ scope: 'global' }).lean());
}

async function savePolicy(userId, body) {
  const error = validatePolicy(body);
  if (error) throw Object.assign(new Error(error), { status: 400 });
  const { expectedVersion, bookingNotice, cancellationNotice, reminders } = body;
  const values = {
    bookingNotice, cancellationNotice, reminders: reminders.map(({ leadTimeMinutes }) => ({ leadTimeMinutes })),
    updatedBy: userId
  };

  if (expectedVersion === 0) {
    try {
      const [created] = await AppointmentPolicy.create([{ scope: 'global', ...values, version: 1 }]);
      return serialize(created);
    } catch (createError) {
      if (createError.code === 11000) throw Object.assign(new Error('Appointment policy changed in another session. Reload before saving.'), { status: 409 });
      throw createError;
    }
  }

  const updated = await AppointmentPolicy.findOneAndUpdate(
    { scope: 'global', version: expectedVersion },
    { $set: values, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true }
  );
  if (updated) return serialize(updated);
  throw Object.assign(new Error('Appointment policy changed in another session. Reload before saving.'), { status: 409 });
}

module.exports = { getPolicy, savePolicy, validatePolicy, serialize };
