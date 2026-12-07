const router = require('express').Router();
const { aggregateScheduleQuality } = require('../services/aggregateScheduleQuality');

router.get('/', async (req, res, next) => {
  try { res.json(await aggregateScheduleQuality(req.user, req.query)); }
  catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (error.code === 20) return res.status(503).json({ message: 'Aggregate quality results require a MongoDB replica set or Atlas for consistent reads.' });
    next(error);
  }
});
module.exports = router;
