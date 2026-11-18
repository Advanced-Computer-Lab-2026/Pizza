const express = require('express');
const { listPendingWork } = require('../services/pendingWorkDashboard');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await listPendingWork());
  } catch (error) {
    console.error('Pending-work dashboard failed:', error.name);
    res.status(500).json({ message: 'Pending work could not be loaded. Refresh and try again.' });
  }
});

module.exports = router;
