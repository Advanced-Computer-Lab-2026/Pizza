const router = require('express').Router();
const graduationPlan = require('../services/studentGraduationPlan');

router.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (Object.keys(req.query).length) return res.status(400).json({ message: 'This personal graduation-plan view does not accept query parameters.' });
  try {
    res.json(await graduationPlan.ownAcceptedPlan(req.user));
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'Your accepted graduation plan could not be loaded. Refresh and try again.'
    });
  }
});

module.exports = router;
