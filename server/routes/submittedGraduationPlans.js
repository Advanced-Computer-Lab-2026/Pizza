const router = require('express').Router();
const plans = require('../services/submittedGraduationPlans');

const handle = work => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await work(req, res);
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'The submitted graduation-plan operation could not be completed. Refresh and try again.'
    });
  }
};

router.get('/', handle(async (req, res) => res.json(await plans.list({ user: req.user, query: req.query }))));
router.get('/:planId', handle(async (req, res) => res.json(await plans.detail({ user: req.user, planId: req.params.planId }))));
router.post('/:planId/decision', handle(async (req, res) => res.json(await plans.decide({ user: req.user, planId: req.params.planId, body: req.body }))));

module.exports = router;
