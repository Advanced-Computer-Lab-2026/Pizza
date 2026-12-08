const { consultationOverview } = require('../services/consultationOverview');

module.exports = async function getConsultationOverview(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    res.json(await consultationOverview(req.user, req.query));
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'Consultation overview could not be loaded. Please try again.'
    });
  }
};
