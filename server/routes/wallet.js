const express = require('express');
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');

const router = express.Router();
const pageSize = 25;

function parseCursor(value) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !value.length || value.length > 200 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
  const cursor = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  if (!cursor || typeof cursor.date !== 'string' || !mongoose.isObjectIdOrHexString(cursor.id) ||
      !Number.isFinite(Date.parse(cursor.date)) || new Date(cursor.date).toISOString() !== cursor.date) throw new Error();
  return { date: new Date(cursor.date), id: cursor.id };
}

router.get('/me', async (req, res) => {
  if (req.user.role !== 'Student') return res.status(403).json({ message: 'Only advising students may view a wallet.' });
  const student = await StudentProfile.findOne({ user: req.user._id }).select('_id studentType');
  if (!student) return res.status(409).json({ message: 'Your student profile has not been configured. Please contact administration.' });
  if (student.studentType !== 'Advising') return res.status(403).json({ message: 'Only advising students may view a wallet.' });
  let cursor;
  try {
    if (Object.keys(req.query).some(key => key !== 'cursor')) throw new Error();
    cursor = parseCursor(req.query.cursor);
  } catch {
    return res.status(400).json({ message: 'Invalid wallet history query. Refresh your wallet and try again.' });
  }
  const wallet = await Wallet.findOne({ student: student._id }).select('_id balance currency updatedAt').lean();
  if (!wallet) return res.json({ wallet: null, transactions: [], nextCursor: null,
    message: 'Your wallet has not been configured yet. Please contact administration.' });
  const filter = { wallet: wallet._id, student: student._id };
  if (cursor) filter.$or = [
    { createdAt: { $lt: cursor.date } },
    { createdAt: cursor.date, _id: { $lt: cursor.id } }
  ];
  const rows = await WalletTransaction.find(filter)
    .select('_id type amount balanceAfter createdAt description relatedRequest relatedPayment')
    .sort({ createdAt: -1, _id: -1 }).limit(pageSize + 1)
    .populate({ path: 'relatedRequest', match: { student: student._id }, select: 'requestType status' })
    .populate({ path: 'relatedPayment', match: { student: student._id }, select: 'paymentReference method status' })
    .lean();
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize ? Buffer.from(JSON.stringify({
    date: new Date(last.createdAt).toISOString(), id: String(last._id)
  })).toString('base64url') : null;
  res.json({ wallet: { balance: wallet.balance, currency: wallet.currency, updatedAt: wallet.updatedAt },
    transactions: page.map(row => ({ id: String(row._id), type: row.type, amount: row.amount,
      balanceAfter: row.balanceAfter, createdAt: row.createdAt, description: row.description || '',
      relatedRequest: row.relatedRequest ? { id: String(row.relatedRequest._id),
        type: row.relatedRequest.requestType, status: row.relatedRequest.status } : null,
      relatedPayment: row.relatedPayment ? { id: String(row.relatedPayment._id),
        reference: row.relatedPayment.paymentReference, method: row.relatedPayment.method, status: row.relatedPayment.status } : null
    })), nextCursor });
});

module.exports = router;
