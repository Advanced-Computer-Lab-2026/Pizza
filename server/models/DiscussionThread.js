const mongoose = require('mongoose');
const { REFERENCE_TYPES } = require('./AdvisingMessage');

// REQ 161: a request-specific discussion inside one private advising conversation.
// Its status tracks who must respond next and whether it is resolved. It is completely
// independent of the formal decision on the linked request: resolving a thread never
// approves, rejects or changes the request.
const THREAD_STATUSES = ['AwaitingAdvisor', 'AwaitingStudent', 'Resolved'];
const THREAD_CATEGORIES = ['ExtraHours', 'SlotChange', 'MandatoryRemoval', 'Makeup', 'ExitExam',
  'GraduationPlan', 'Payment', 'DraftSchedule', 'General'];
const THREAD_ACTIONS = ['Opened', 'AwaitingAdvisor', 'AwaitingStudent', 'Resolved', 'Reopened'];
const THREAD_TITLE_MAX = 120;

const ThreadEventSchema = new mongoose.Schema({
  action: { type: String, enum: THREAD_ACTIONS, required: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  byRole: { type: String, enum: ['Student', 'Advisor'], required: true },
  at: { type: Date, required: true }
}, { _id: false });

const DiscussionThreadSchema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingConversation', required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile', required: true },
  studentUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, maxlength: THREAD_TITLE_MAX },
  // REQ 167: categories are aggregated for oversight; message bodies never are.
  category: { type: String, enum: THREAD_CATEGORIES, required: true },
  reference: {
    type: new mongoose.Schema({
      entityType: { type: String, enum: REFERENCE_TYPES, required: true },
      entityId: { type: mongoose.Schema.Types.ObjectId, required: true }
    }, { _id: false }),
    default: undefined
  },
  status: { type: String, enum: THREAD_STATUSES, required: true },
  openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  openedByRole: { type: String, enum: ['Student', 'Advisor'], required: true },
  messageCount: { type: Number, default: 0, min: 0 },
  lastMessageAt: { type: Date, default: null },
  // REQ 167: first reply from the participant who did not open the thread.
  firstResponseAt: { type: Date, default: null },
  resolvedAt: { type: Date, default: null },
  resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  resolutionCount: { type: Number, default: 0, min: 0 },
  reopenCount: { type: Number, default: 0, min: 0 },
  // Set only while the thread is open: at most one open discussion per shared record per conversation.
  activeKey: { type: String, default: undefined },
  history: { type: [ThreadEventSchema], default: [] }
}, { timestamps: true });

DiscussionThreadSchema.index({ conversation: 1, lastMessageAt: -1 });
DiscussionThreadSchema.index({ advisor: 1, status: 1 });
DiscussionThreadSchema.index({ activeKey: 1 }, {
  unique: true,
  name: 'one_open_thread_per_record',
  partialFilterExpression: { activeKey: { $type: 'string' } }
});

const DiscussionThread = mongoose.model('DiscussionThread', DiscussionThreadSchema);
module.exports = DiscussionThread;
module.exports.THREAD_STATUSES = THREAD_STATUSES;
module.exports.THREAD_CATEGORIES = THREAD_CATEGORIES;
module.exports.THREAD_TITLE_MAX = THREAD_TITLE_MAX;
