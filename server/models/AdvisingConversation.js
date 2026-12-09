const mongoose = require('mongoose');

// REQ 156: one private conversation per (advising student, advisor) pair.
// Access is always re-checked against StudentProfile.assignedAdvisor, so after a
// reassignment the previous pair's conversation is retained but no longer accessible.
const LastMessageSchema = new mongoose.Schema({
  message: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingMessage' },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  kind: String,
  snippet: String,
  createdAt: Date
}, { _id: false });

const AdvisingConversationSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile', required: true },
  studentUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // REQ 162: inbox ordering by most recent activity.
  lastMessageAt: { type: Date, default: null },
  lastMessage: { type: LastMessageSchema, default: null }
}, { timestamps: true });

AdvisingConversationSchema.index({ student: 1, advisor: 1 }, { unique: true });
AdvisingConversationSchema.index({ advisor: 1, lastMessageAt: -1 });
AdvisingConversationSchema.index({ studentUser: 1 });

module.exports = mongoose.model('AdvisingConversation', AdvisingConversationSchema);
