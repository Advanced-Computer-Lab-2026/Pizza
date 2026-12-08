const express = require('express');
const { listPreparationPeriods, getExamPreparation } = require('../services/examPreparation');
const { getPriorityContext, interpretPriorities, saveNonAiPriorities } = require('../services/examSchedulingPriorities');
const candidates = require('../services/examCandidateGeneration');
const timetables = require('../services/examTimetables');

const router = express.Router();
function respondError(res, error) {
  if (error.name === 'VersionError') return res.status(409).json({ message: 'The draft changed. Reload the timetable before continuing.' });
  if (error.status) return res.status(error.status).json({ message: error.message, errors: error.errors || [],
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
router.get('/:id/timetable', async (req, res) => {
  try { res.json(await timetables.getTimetable(req.params.id, req.user)); }
  catch (error) { respondError(res, error); }
});
router.post('/:id/timetable/draft', async (req, res) => {
  try { res.status(201).json(await timetables.saveCandidate(req.params.id, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.post('/:id/timetable/revise', async (req, res) => {
  try { res.status(201).json(await timetables.revisePublished(req.params.id, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.put('/:id/timetable/entries/:courseId', async (req, res) => {
  try { res.json(await timetables.editEntry(req.params.id, req.params.courseId, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.delete('/:id/timetable/entries/:courseId', async (req, res) => {
  try { res.json(await timetables.editEntry(req.params.id, req.params.courseId, req.body, req.user, true)); }
  catch (error) { respondError(res, error); }
});
router.post('/:id/timetable/validate', async (req, res) => {
  try { res.json(await timetables.validateDraft(req.params.id, req.body, req.user)); }
  catch (error) { respondError(res, error); }
});
router.post('/:id/timetable/publish', async (req, res) => {
  try { res.json(await timetables.publish(req.params.id, req.body, req.user)); }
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
