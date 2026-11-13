
const mongoose = require('mongoose');

const GoogleOAuthStateSchema = new mongoose.Schema({
  stateHash: {
    type: String,
    required: true,
    unique: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  sessionTokenHash: {
    type: String,
    required: true
  },
  authVersion: {
    type: Number,
    required: true
  },
  expiresAt: {
    type: Date,
    required: true,
    index: { expires: 0 }
  }
}, { timestamps: true });

module.exports = mongoose.model(
  'GoogleOAuthState',
  GoogleOAuthStateSchema
);
