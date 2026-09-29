const mongoose = require('mongoose');

const WalletSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true,
    unique: true
  },
  balance: { type: Number, default: 0, min: 0 },
  currency: { type: String, default: 'EGP' }
}, { timestamps: true });

module.exports = mongoose.model('Wallet', WalletSchema);
