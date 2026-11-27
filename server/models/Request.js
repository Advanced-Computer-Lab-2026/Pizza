const mongoose = require('mongoose');

const RequestSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true
  },
  term: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AcademicTerm',
    required: true
  },
  status: {
    type: String,
    enum: [
      'Pending', 'Approved', 'Rejected', 'Withdrawn', 'Completed', 'Expired',
      'AwaitingPayment', 'Paid', 'Deferred', 'Refunded', 'Cancelled'
    ],
    default: 'Pending'
  },
  submittedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  submittedAt: { type: Date, default: Date.now },
  resolvedAt: Date,
  resolvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  responseNote: String,
  remarks: String
}, {
  timestamps: true,
  discriminatorKey: 'requestType'
});

RequestSchema.index({ student: 1, term: 1, status: 1 });
RequestSchema.index({ requestType: 1, submittedAt: -1, _id: -1 });
RequestSchema.index({ submittedBy: 1, requestType: 1, submittedAt: -1 });
// REQ 35: a normal student may have only one active (Pending) whole-schedule swap request per term.
RequestSchema.index({ student: 1, term: 1 }, {
  unique: true,
  name: 'one_active_whole_swap_per_student_term',
  partialFilterExpression: { requestType: 'WholeSwap', status: 'Pending' }
});

const Request = mongoose.model('Request', RequestSchema);

// --- Discriminators ---

const WholeSwapRequest = Request.discriminator('WholeSwap', new mongoose.Schema({
  currentSchedule: { type: mongoose.Schema.Types.ObjectId, ref: 'Schedule' },
  currentGroup: String,
  desiredGroups: [String],
  // REQ 35: the complete current schedule copied from the processed record at submission.
  // Older requests have no snapshot.
  currentCourses: {
    type: [new mongoose.Schema({
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
      offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' },
      lectureSlotId: String,
      tutorialSlotId: String,
      labSlotId: String
    }, { _id: false })],
    default: undefined
  }
}));

const SlotChangeRequest = Request.discriminator('SlotChange', new mongoose.Schema({
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
  componentType: { type: String, enum: ['Lecture', 'Tutorial', 'Lab'] },
  offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' },
  fromSlotId: String,
  toSlotId: { type: String }, // Optional at submission
  approvedSlotId: String,      // Set during approval
  preferenceNote: String
}));

const ExtraHourRequest = Request.discriminator('ExtraHour', new mongoose.Schema({
  items: [{
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
    hours: Number,
    courseCredits: Number, alreadyScheduled: Boolean,
    courseCategory: { type: String, enum: ['New', 'Repeated'] },
    pricePerHour: Number,
    subtotal: Number
  }],
  bachelorCompanions: { type: Boolean, default: false },
  totalHours: Number,
  additionalHours: Number,
  decision: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
  totalCost: Number,
  // REQ 83: server-calculated eligibility and pricing at submission/approval.
  eligibility: {
    type: new mongoose.Schema({
      standardHours: Number, allowedHours: Number, committedHours: Number,
      maximumTotalHours: Number, projectedTotalHours: Number, withinOneYear: Boolean,
      baseHours: Number,
      gpa: Number, probation: Boolean, eligibleCourses: Boolean, fullCourseHours: Boolean,
      graduationPlan: { type: mongoose.Schema.Types.ObjectId, ref: 'GraduationPlan' },
      expectedCompletion: Date, checkedAt: Date
    }, { _id: false }),
    default: undefined
  },
  settlementOption: { type: String, enum: ['Wallet', 'Gateway', 'Deferred'] },
  settlementStatus: { type: String, enum: ['Pending', 'Processing', 'Settled', 'Refunded', 'Cancelled'] },
  settlementPayment: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTransaction' },
  financialReversal: {
    type: new mongoose.Schema({
      record: { type: mongoose.Schema.Types.ObjectId, required: true },
      requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      requestedAt: { type: Date, required: true },
      reason: { type: String, required: true, maxlength: 2000 },
      resolvedAt: Date
    }, { _id: false }),
    default: undefined
  },
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}));

const MandatoryRemovalRequest = Request.discriminator('MandatoryRemoval', new mongoose.Schema({
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile' },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm' },
  slotId: String,
  reason: String,
  reasonCode: { type: String, enum: ['FirstMakeup', 'SecondMakeup', 'Completed157Hours', 'RestrictedPair'] },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}));

const ExitExamRequest = Request.discriminator('ExitExam', new mongoose.Schema({
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
  reason: String,
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}));

module.exports = { Request, WholeSwapRequest, SlotChangeRequest, ExtraHourRequest, MandatoryRemovalRequest, ExitExamRequest };
