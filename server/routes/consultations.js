const router = require('express').Router();
const { listConsultations, listActions, createAction, updateAction, requireRole } = require('../services/consultationActions');
const { consultationOverview } = require('../services/consultationOverview');

function endpoint(roles, work, status = 200) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      requireRole(req.user, roles);
      res.status(status).json(await work(req));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.status ? error.message : 'Consultation follow-up could not be loaded or saved. Please try again.' });
    }
  };
}

router.get('/overview', endpoint(['Coordinator', 'Administrator'], req => consultationOverview(req.user, req.query)));
router.get('/', endpoint(['Advisor', 'Student'], req => listConsultations(req.user, req.query)));
router.get('/:id/actions', endpoint(['Advisor', 'Student'], req => listActions(req.user, req.params.id)));
router.post('/:id/actions', endpoint(['Advisor'], async req => ({
  action: await createAction(req.user, req.params.id, req.body), message: 'Consultation action item created.'
}), 201));
router.patch('/:id/actions/:actionId', endpoint(['Advisor', 'Student'], async req => ({
  action: await updateAction(req.user, req.params.id, req.params.actionId, req.body), message: 'Consultation action item updated.'
})));

module.exports = router;
