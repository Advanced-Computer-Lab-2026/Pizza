const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  _id: String, count: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 }
}, { versionKey: false });
module.exports = mongoose.model('AuthRateLimit', schema);
