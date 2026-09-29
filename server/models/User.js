const mongoose = require('mongoose');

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
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: Date,
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

UserSchema.index({ email: 1 });
UserSchema.index({ fullName: 'text' });

UserSchema.pre('save', function(next) {
  const email = this.email.toLowerCase();
  if (this.role === 'Student') {
    if (!email.endsWith('@student.guc.edu.eg')) {
      return next(new Error('Student emails must end with @student.guc.edu.eg'));
    }
  } else {
    if (!email.endsWith('@guc.edu.eg')) {
      return next(new Error('Staff emails must end with @guc.edu.eg'));
    }
  }
  next();
});

module.exports = mongoose.model('User', UserSchema);
