const express = require('express');
const { getAvailability, saveAvailability } = require('../services/advisorAvailability');

const router = express.Router();

router.get('/me', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const availability = await getAvailability(req.user._id);
    res.json({ availability });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Availability could not be loaded. Please try again.' });
  }
});

router.put('/me', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const availability = await saveAvailability(req.user._id, req.body);
    res.json({ availability, message: 'Availability saved.' });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Availability could not be saved. Please try again.' });
  }
});

module.exports = router;
