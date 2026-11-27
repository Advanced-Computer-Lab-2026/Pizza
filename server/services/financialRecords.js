const Payment = require('../models/PaymentTransaction');
const DeferredCharge = require('../models/DeferredCharge');
const Student = require('../models/StudentProfile');
const { ExtraHourRequest } = require('../models/Request');

async function financialRecords(user) {
  const filter = {};
  if (user.role === 'Student') {
    const student = await Student.findOne({ user: user._id, studentType: 'Advising' }).select('_id').lean();
    if (!student) throw Object.assign(new Error('Only advising students have an extra-hours financial history.'), { status: 403 });
    filter.student = student._id;
  }
  const fields = 'student request amount status createdAt';
  const read = (model, extra) => model.find(filter).select(fields + ' ' + extra)
    .populate('student', 'studentId').lean();
  const [payments, charges] = await Promise.all([
    read(Payment, 'method paymentReference gatewayReference completedAt refundedAt failureReason'),
    read(DeferredCharge, 'deferredChargeReference confirmedAt cancelledAt installmentReference installmentLabel installmentDueDate')
  ]);
  const pending = new Map();
  const records = [...payments, ...charges];
  if (user.role !== 'Student' && records.length) {
    const requests = await ExtraHourRequest.find({
      _id: { $in: records.map(record => record.request) },
      'financialReversal.requestedAt': { $exists: true }, 'financialReversal.resolvedAt': null
    }).select('financialReversal').lean();
    for (const { financialReversal } of requests) {
      pending.set(String(financialReversal.record), { requestedAt: financialReversal.requestedAt, reason: financialReversal.reason });
    }
  }
  return records.map(record => ({
    ...record, studentId: record.student?.studentId, option: record.method || 'Deferred',
    reference: record.paymentReference || record.gatewayReference || record.deferredChargeReference || '',
    date: record.refundedAt || record.cancelledAt || record.completedAt || record.confirmedAt || record.createdAt,
    ...(pending.has(String(record._id)) && { pendingReversal: pending.get(String(record._id)) })
  })).sort((a, b) => b.date - a.date);
}
module.exports = financialRecords;
