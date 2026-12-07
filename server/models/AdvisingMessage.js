const mongoose = require('mongoose');

// REQ 156-158: persisted private advising messages.
// Feature 4 teammates extend `kind` (and add their own fields) instead of creating a second message store.
// REQ 159/160 (Zeyad): RecordCard and ScheduleCard share a live academic record by reference.
const MESSAGE_KINDS = ['Text', 'Attachment', 'RecordCard', 'ScheduleCard', 'AutoReply'];
// REQ 159/160: the record types a card may point to. Only the type and ID are stored, never a copy.
const REFERENCE_TYPES = ['ExtraHourRequest', 'SlotChangeRequest', 'MandatoryRemovalRequest', 'ExitExamRequest',
  'GraduationPlan', 'PaymentTransaction', 'DeferredCharge', 'Schedule'];
const MESSAGE_BODY_MAX = 4000;

// REQ 158: protected attachment metadata. fileId/storedName/sha256 never leave the server.
const AttachmentSchema = new mongoose.Schema({
  fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
  storedName: { type: String, required: true },
  originalName: { type: String, required: true },
  extension: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true, min: 1 },
  sha256: { type: String, required: true }
});

const ReferenceSchema = new mongoose.Schema({
  entityType: { type: String, enum: REFERENCE_TYPES, required: true },
  entityId: { type: mongoose.Schema.Types.ObjectId, required: true }
}, { _id: false });

const AdvisingMessageSchema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingConversation', required: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // Kept for metadata-only analytics (e.g. REQ 167 response times) without reading message bodies.
  senderRole: { type: String, enum: ['Student', 'Advisor'], required: true },
  kind: { type: String, enum: MESSAGE_KINDS, default: 'Text', required: true },
  body: { type: String, default: '', maxlength: MESSAGE_BODY_MAX },
  // Client-generated id: a retried or re-sent message is stored only once.
  clientMessageId: { type: String },
  attachments: { type: [AttachmentSchema], default: [] },
  // REQ 157: null until the other participant actually reads the message.
  readAt: { type: Date, default: null },
  // REQ 166: automated messages are explicitly marked so listeners cannot create reply loops.
  automated: { type: Boolean, default: false },
  // REQ 159/160: the shared record (RecordCard / ScheduleCard messages only).
  reference: { type: ReferenceSchema, default: undefined },
  // REQ 161: the discussion thread this message belongs to; null for the general advising chat.
  thread: { type: mongoose.Schema.Types.ObjectId, ref: 'DiscussionThread', default: null }
}, { timestamps: true });

AdvisingMessageSchema.index({ conversation: 1, _id: -1 });
AdvisingMessageSchema.index({ conversation: 1, sender: 1, readAt: 1 });
// REQ 166 startup recovery finds the first student message for an active advisor period.
AdvisingMessageSchema.index({ conversation: 1, senderRole: 1, createdAt: 1 });
AdvisingMessageSchema.index({ conversation: 1, sender: 1, clientMessageId: 1 }, {
  unique: true,
  name: 'one_message_per_client_id',
  partialFilterExpression: { clientMessageId: { $type: 'string' } }
});
AdvisingMessageSchema.index({ 'attachments._id': 1 }, { sparse: true });
AdvisingMessageSchema.index({ thread: 1, _id: 1 }, { partialFilterExpression: { thread: { $type: 'objectId' } } });

const AdvisingMessage = mongoose.model('AdvisingMessage', AdvisingMessageSchema);
module.exports = AdvisingMessage;
module.exports.MESSAGE_KINDS = MESSAGE_KINDS;
module.exports.MESSAGE_BODY_MAX = MESSAGE_BODY_MAX;
module.exports.REFERENCE_TYPES = REFERENCE_TYPES;
