const mongoose = require('mongoose');
const { hashPassword, isHash } = require('../utils/passwords');

const UserSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'Please use a valid email address']
  },
  password: { type: String, required: true, select: false },
  role: {
    type: String,
    enum: ['Student', 'Advisor', 'Coordinator', 'Administrator'],
    required: true
  },
  accountStatus: {
    type: String,
    enum: ['Active', 'Inactive'],
    default: 'Active'
  },
  inAdvisingSystem: {
    type: Boolean,
    default: function() {
      return this.role === 'Advisor';
    }
  },
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: Date,
  passwordResetAttempts: { type: Number, default: 0, select: false },
  passwordResetSentAt: { type: Date, select: false },
  authVersion: { type: Number, default: 0, select: false },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

UserSchema.index({ fullName: 'text' });

UserSchema.pre('validate', function() {
  const email = (this.email || '').toLowerCase();
  if (this.role === 'Student') {
    if (!email.endsWith('@student.guc.edu.eg')) {
      this.invalidate('email', 'Student emails must end with @student.guc.edu.eg');
    }
  } else {
    if (!email.endsWith('@guc.edu.eg')) {
      this.invalidate('email', 'Staff emails must end with @guc.edu.eg');
    }
  }
});

UserSchema.pre('save', async function() {
  if (this.isModified('password') && !isHash(this.password)) this.password = await hashPassword(this.password);
  if (!this.isNew && this.isModified('password')) this.authVersion = (this.authVersion || 0) + 1;
});

module.exports = mongoose.model('User', UserSchema);
