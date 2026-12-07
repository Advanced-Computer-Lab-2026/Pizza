const express = require('express');
const { communicationMetrics } = require('../services/communicationOversight');

// Feature 4 — REQ 167: aggregate communication metrics for Coordinators and Administrators.
// There is deliberately no route here that returns messages, attachments or conversation details.
const router = express.Router();

router.get('/metrics', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const keys = Object.keys(req.query);
  if (keys.some(key => key !== 'range') || (req.query.range !== undefined && typeof req.query.range !== 'string')) {
    return res.status(400).json({ message: 'Invalid metrics query.' });
  }
  try {
    res.json(await communicationMetrics({ range: req.query.range }));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error('Communication metrics failed:', error.message);
    res.status(500).json({ message: 'Communication metrics could not be loaded. Try again.' });
  }
});

module.exports = router;
