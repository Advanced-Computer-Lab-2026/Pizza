const router = require('express').Router();
const { openReview, getReview, recordReviewAction, submitReassessment } = require('../services/scheduleQualityReview');
const { decideReview } = require('../services/qualityReviewDecision');

const handle = (work, status) => async (req, res, next) => {
  try { res.status(status).json(await work(req)); }
  catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (error.code === 20) return res.status(503).json({ message: 'Quality reviews require a MongoDB replica set or Atlas.' });
    next(error);
  }
};
router.post('/', handle(req => openReview(req.user, req.body), 201));
router.post('/:id/actions', handle(req => recordReviewAction(req.user, req.params.id, req.body), 201));
router.post('/:id/reassessments', handle(req => submitReassessment(req.user, req.params.id, req.body), 201));
router.post('/:id/decision', handle(req => decideReview(req.user, req.params.id, req.body), 200));
router.get('/:id', handle(req => getReview(req.user, req.params.id), 200));
module.exports = router;
