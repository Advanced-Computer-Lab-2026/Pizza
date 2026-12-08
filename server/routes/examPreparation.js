const express = require('express');
const { listPreparationPeriods, getExamPreparation } = require('../services/examPreparation');
const { getPriorityContext, interpretPriorities, saveNonAiPriorities } = require('../services/examSchedulingPriorities');

const router = express.Router();
function respondError(res, error) {
  if (error.status) return res.status(error.status).json({ message: error.message,
    ...(error.canUseNonAi ? { code: error.code, canUseNonAi: true } : {}) });
  console.error('Examination preparation failed:', error.name);
  res.status(500).json({ message: 'Examination courses and confirmed registrations could not be loaded. Please try again.' });
}

// REQ 131: Coordinator-only reads; period/exemption writes remain Administrator-only.
router.get('/periods', async (req, res) => {
  try { res.json(await listPreparationPeriods()); }
  catch (error) { respondError(res, error); }
});
router.get('/:id/priorities', async (req, res) => {
  try { res.json(await getPriorityContext(req.params.id)); }
  catch (error) { respondError(res, error); }
});
router.post('/:id/priorities/interpret', async (req, res) => {
  try { res.json(await interpretPriorities(req.params.id, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.put('/:id/priorities', async (req, res) => {
  try { res.json(await saveNonAiPriorities(req.params.id, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.get('/:id', async (req, res) => {
  try { res.json(await getExamPreparation(req.params.id)); }
  catch (error) { respondError(res, error); }
});

module.exports = router;
