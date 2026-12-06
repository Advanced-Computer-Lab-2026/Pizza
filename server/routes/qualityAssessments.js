const router = require('express').Router();
const { generateAssessment } = require('../services/scheduleQualityAssessment');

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
module.exports = router;
