const router = require('express').Router();
const { generateAssessment } = require('../services/scheduleQualityAssessment');
const { listAssessments, inspectAssessment, compareAssessments } = require('../services/qualityAssessmentHistory');

function generate(sourceType) {
  return async (req, res, next) => {
    try {
      res.status(201).json(await generateAssessment(sourceType, req.params.id, req.user, req.body));
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message, ...(error.issues ? { errors: error.issues } : {}) });
      if (error.code === 20) return res.status(503).json({ message: 'Quality assessments require a MongoDB replica set or Atlas for consistent snapshot reads.' });
      next(error);
    }
  };
}
router.post('/advising/:id', generate('AdvisingDraft'));
router.post('/templates/:id', generate('NormalTemplate'));

function read(handler) {
  return async (req, res, next) => {
    try { res.json(await handler(req)); }
    catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message });
      next(error);
    }
  };
}
for (const [path, sourceType] of [['advising', 'AdvisingDraft'], ['templates', 'NormalTemplate']]) {
  router.get(`/${path}/:id`, read(req => listAssessments(sourceType, req.params.id, req.user, req.query)));
  router.get(`/${path}/:id/assessments/:assessmentId`, read(req => inspectAssessment(sourceType, req.params.id, req.params.assessmentId, req.user, req.query)));
  router.get(`/${path}/:id/compare`, read(req => compareAssessments(sourceType, req.params.id, req.user, req.query)));
}
module.exports = router;
