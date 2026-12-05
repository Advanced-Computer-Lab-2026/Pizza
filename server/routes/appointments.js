const router = require('express').Router();
const { listAvailableSlots, bookAppointment } = require('../services/appointments');

router.get('/my-advisor/slots', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await listAvailableSlots(req.user._id, req.query);
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Available appointments could not be loaded. Please try again.' });
  }
});

router.post('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const appointment = await bookAppointment(req.user._id, req.body);
    res.status(201).json({
      appointment: {
        id: String(appointment._id), student: String(appointment.student), advisor: String(appointment.advisor),
        startAt: appointment.startAt.toISOString(), endAt: appointment.endAt.toISOString(),
        durationMinutes: appointment.durationMinutes, timeZoneAtBooking: appointment.timeZoneAtBooking,
        purpose: appointment.purpose, status: appointment.status, bookedAt: appointment.bookedAt.toISOString(),
        policySnapshot: appointment.policySnapshot
      },
      message: 'Appointment booked.'
    });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Appointment could not be booked. Please try again.' });
  }
});

module.exports = router;
