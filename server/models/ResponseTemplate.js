const mongoose = require('mongoose');

const ResponseTemplateSchema = new mongoose.Schema({
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, maxlength: 80 },
  body: { type: String, required: true, trim: true, maxlength: 4000 }
}, { timestamps: true });

ResponseTemplateSchema.index({ advisor: 1, updatedAt: -1 });

module.exports = mongoose.model('ResponseTemplate', ResponseTemplateSchema);
