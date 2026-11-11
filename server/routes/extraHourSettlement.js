const router = require('express').Router();
const settlement = require('../services/extraHourSettlement');
const { renderSettlementDocument } = require('../services/settlementDocument');
const handle = fn => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.user.role !== 'Student') return res.status(403).json({ message: 'Only advising students may settle or download their own payment confirmations.' });
  try { await fn(req, res); }
  catch (error) {
    const domainError = /Insufficient EGP wallet balance|not available for settlement|already has a payment|reference belongs|already finalized|not the active attempt|payment mismatch|Amount must|missing|still processing/i.test(error.message);
    res.status(error.status || (domainError ? 409 : 500)).json({ message: error.status || domainError ? error.message : 'The payment operation could not be completed. Refresh its status before trying again.' });
  }
};
router.get('/extra-hours-requests/:id/settlement', handle(async (req, res) => {
  if (Object.keys(req.query).length) return res.status(400).json({ message: 'Invalid settlement query.' });
  res.json(await settlement.settlementView({ user: req.user, requestId: req.params.id, refresh: true }));
}));
router.post('/extra-hours-requests/:id/settlement', handle(async (req, res) => {
  res.json(await settlement.settle({ user: req.user, requestId: req.params.id, body: req.body }));
}));
router.post('/extra-hours-requests/:id/checkout/cancel', handle(async (req, res) => {
  if (req.body && Object.keys(req.body).length) return res.status(400).json({ message: 'Cancellation does not accept payment details.' });
  res.json(await settlement.cancelGateway({ user: req.user, requestId: req.params.id }));
}));
router.get('/extra-hours-requests/:id/settlement/document', handle(async (req, res) => {
  if (Object.keys(req.query).length) return res.status(400).json({ message: 'Invalid document query.' });
  const view = await settlement.settlementView({ user: req.user, requestId: req.params.id, refresh: true });
  if (!view.receipt) return res.status(409).json({ message: 'A receipt or deferral confirmation is available only after settlement is confirmed.' });
  const name = `${view.receipt.kind === 'PaidReceipt' ? 'payment-receipt' : 'deferral-confirmation'}-${req.params.id}.html`;
  res.set('Content-Disposition', `attachment; filename="${name}"`).type('html').send(renderSettlementDocument(view.receipt));
}));
module.exports = router;
