const router = require('express').Router();
const { listAvailableSlots, listRescheduleSlots, bookAppointment, listMyAppointments, cancelAppointment, rescheduleAppointment } = require('../services/appointments');

router.get('/mine', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ appointments: await listMyAppointments(req.user._id) });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Your appointments could not be loaded. Please try again.' });
  }
});

router.post('/:id/cancel', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const appointment = await cancelAppointment(req.user._id, req.params.id, req.body);
    res.json({ appointment: { id: String(appointment._id), status: appointment.status, cancelledAt: appointment.cancelledAt.toISOString() }, message: 'Appointment cancelled.' });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Appointment could not be cancelled. Please try again.' });
  }
});

router.post('/:id/reschedule', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { appointment, replacement } = await rescheduleAppointment(req.user._id, req.params.id, req.body);
    res.json({
      appointment: { id: String(appointment._id), status: appointment.status, rescheduledAt: appointment.rescheduledAt.toISOString(), rescheduledTo: String(replacement._id) },
      replacementAppointment: { id: String(replacement._id), startAt: replacement.startAt.toISOString(), endAt: replacement.endAt.toISOString(), durationMinutes: replacement.durationMinutes, timeZoneAtBooking: replacement.timeZoneAtBooking, purpose: replacement.purpose, status: replacement.status },
      message: 'Appointment rescheduled.'
    });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Appointment could not be rescheduled. Please try again.' });
  }
});

router.get('/my-advisor/slots', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await listAvailableSlots(req.user._id, req.query);
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Available appointments could not be loaded. Please try again.' });
  }
});

router.get('/:id/reschedule-slots', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await listRescheduleSlots(req.user._id, req.params.id, req.query);
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Replacement appointments could not be loaded. Please try again.' });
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
