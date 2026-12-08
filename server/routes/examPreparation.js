const express = require('express');
const { listPreparationPeriods, getExamPreparation } = require('../services/examPreparation');
const { getPriorityContext, interpretPriorities, saveNonAiPriorities } = require('../services/examSchedulingPriorities');
const candidates = require('../services/examCandidateGeneration');

const router = express.Router();
function respondError(res, error) {
  if (error.status) return res.status(error.status).json({ message: error.message,
    ...(error.canUseNonAi ? { code: error.code, canUseNonAi: true, recovery: error.recovery } : {}) });
  console.error('Examination preparation failed:', error.name);
  res.status(500).json({ message: 'The examination preparation request could not be completed. Please try again.' });
}

// Coordinator-only preparation and draft generation; period/exemption configuration remains Administrator-only.
router.get('/periods', async (req, res) => {
  try { res.json(await listPreparationPeriods()); }
  catch (error) { respondError(res, error); }
});
router.get('/:id/priorities', async (req, res) => {
  try { res.json(await getPriorityContext(req.params.id)); }
  catch (error) { respondError(res, error); }
});
router.get('/:id/candidates', async (req, res) => {
  try { res.json(await candidates.getCandidates(req.params.id)); }
  catch (error) { respondError(res, error); }
});
router.post('/:id/candidates', async (req, res) => {
  try { res.status(201).json(await candidates.generate(req.params.id, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.post('/:id/candidates/recommendation', async (req, res) => {
  try { res.json(await candidates.recommend(req.params.id, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.put('/:id/candidates/selection', async (req, res) => {
  try { res.json(await candidates.selectNonAi(req.params.id, req.body, req.user)); }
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
