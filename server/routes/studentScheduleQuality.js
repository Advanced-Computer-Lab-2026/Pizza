const router = require('express').Router();
const { ownScheduleQuality } = require('../services/studentScheduleQuality');

router.get('/', async (req, res, next) => {
  try { res.json(await ownScheduleQuality(req.user, req.query)); }
  catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (error.code === 20) return res.status(503).json({ message: 'Schedule quality requires a MongoDB replica set or Atlas for consistent schedule and assessment reads.' });
    next(error);
  }
});
module.exports = router;
