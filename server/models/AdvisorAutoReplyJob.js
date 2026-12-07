const mongoose = require('mongoose');

const AdvisorAutoReplyJobSchema = new mongoose.Schema({
  config: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisorOutOfOffice', required: true },
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  periodStartAt: { type: Date, required: true },
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingConversation', required: true },
  sourceMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingMessage', required: true },
  status: { type: String, enum: ['Pending', 'Processing', 'Completed', 'Expired', 'Failed'], default: 'Pending', required: true },
  attempts: { type: Number, default: 0, min: 0 },
  nextAttemptAt: { type: Date, required: true },
  claimToken: String,
  claimUntil: Date,
  autoReplyMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingMessage', default: null },
  lastError: String
}, { timestamps: true });

AdvisorAutoReplyJobSchema.index({ config: 1, periodStartAt: 1, conversation: 1 }, {
  unique: true, name: 'one_auto_reply_job_per_conversation_period'
});
AdvisorAutoReplyJobSchema.index({ status: 1, nextAttemptAt: 1, claimUntil: 1 });

module.exports = mongoose.model('AdvisorAutoReplyJob', AdvisorAutoReplyJobSchema);
