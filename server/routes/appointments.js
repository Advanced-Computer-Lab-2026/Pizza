const router = require('express').Router();
const { requestAppointmentCalendarSync } = require('../services/appointmentDeliveries');

const {
  listAvailableSlots,
  listRescheduleSlots,
  bookAppointment,
  listMyAppointments,
  cancelAppointment,
  rescheduleAppointment,
  listAdvisorAppointments,
  getAdvisorPreparation,
  recordConsultationOutcome,
  listStudentConsultationHistory
} = require('../services/appointments');

function requireRole(req, res, role) {
  if (req.user?.role !== role) {
    res.status(403).json({
      message: 'You are not allowed to access this appointment feature.'
    });
    return false;
  }

  return true;
}

// REQ 150: Retry only the authenticated advising student's calendar updates.
router.post('/calendar-sync', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;
  res.set('Cache-Control', 'no-store');
  try {
    if (req.body && (typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) {
      return res.status(400).json({ message: 'Calendar synchronization does not accept appointment or user IDs.' });
    }
    res.status(202).json(await requestAppointmentCalendarSync(req.user._id));
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Appointment calendar synchronization could not be queued.' });
  }
});

// REQ 147: Advisor views their own appointments.
router.get('/advisor', async (req, res) => {
  if (!requireRole(req, res, 'Advisor')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const appointments = await listAdvisorAppointments(
      req.user._id,
      req.query.filter || 'all'
    );

    res.json({ appointments });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Advisor appointments could not be loaded.'
    });
  }
});

// REQ 148: Advisor views a student's live preparation summary.
router.get('/:id/preparation', async (req, res) => {
  if (!requireRole(req, res, 'Advisor')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const result = await getAdvisorPreparation(
      req.user._id,
      req.params.id
    );

    res.json(result);
  } catch (error) {
    console.error('GET ADVISOR PREPARATION ERROR:', error);

    res.status(error.status || 500).json({
      message: error.message || 'Preparation summary could not be loaded.'
    });
  }
});

// REQ 151: Advisor records the consultation outcome and notes.
router.patch('/:id/outcome', async (req, res) => {
  if (!requireRole(req, res, 'Advisor')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const appointment = await recordConsultationOutcome(
      req.user._id,
      req.params.id,
      req.body
    );

    res.json({ appointment });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Consultation outcome could not be saved.'
    });
  }
});

// REQ 152: Student views only their own consultation history.
router.get('/history', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const appointments = await listStudentConsultationHistory(
      req.user._id
    );

    res.json({ appointments });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Consultation history could not be loaded.'
    });
  }
});

// Existing student appointment endpoints — preserved.
router.get('/mine', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;

  res.set('Cache-Control', 'no-store');

  try {
    res.json({
      appointments: await listMyAppointments(req.user._id)
    });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Your appointments could not be loaded. Please try again.'
    });
  }
});

router.post('/:id/cancel', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const appointment = await cancelAppointment(
      req.user._id,
      req.params.id,
      req.body
    );

    res.json({
      appointment: {
        id: String(appointment._id),
        status: appointment.status,
        cancelledAt: appointment.cancelledAt.toISOString()
      },
      message: 'Appointment cancelled.'
    });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Appointment could not be cancelled. Please try again.'
    });
  }
});

router.post('/:id/reschedule', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const { appointment, replacement } = await rescheduleAppointment(
      req.user._id,
      req.params.id,
      req.body
    );

    res.json({
      appointment: {
        id: String(appointment._id),
        status: appointment.status,
        rescheduledAt: appointment.rescheduledAt.toISOString(),
        rescheduledTo: String(replacement._id)
      },
      replacementAppointment: {
        id: String(replacement._id),
        startAt: replacement.startAt.toISOString(),
        endAt: replacement.endAt.toISOString(),
        durationMinutes: replacement.durationMinutes,
        timeZoneAtBooking: replacement.timeZoneAtBooking,
        purpose: replacement.purpose,
        status: replacement.status
      },
      message: 'Appointment rescheduled.'
    });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Appointment could not be rescheduled. Please try again.'
    });
  }
});

router.get('/my-advisor/slots', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const result = await listAvailableSlots(req.user._id, req.query);
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Available appointments could not be loaded. Please try again.'
    });
  }
});

router.get('/:id/reschedule-slots', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const result = await listRescheduleSlots(
      req.user._id,
      req.params.id,
      req.query
    );

    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Replacement appointments could not be loaded. Please try again.'
    });
  }
});

router.post('/', async (req, res) => {
  if (!requireRole(req, res, 'Student')) return;

  res.set('Cache-Control', 'no-store');

  try {
    const appointment = await bookAppointment(
      req.user._id,
      req.body
    );

    res.status(201).json({
      appointment: {
        id: String(appointment._id),
        student: String(appointment.student),
        advisor: String(appointment.advisor),
        startAt: appointment.startAt.toISOString(),
        endAt: appointment.endAt.toISOString(),
        durationMinutes: appointment.durationMinutes,
        timeZoneAtBooking: appointment.timeZoneAtBooking,
        purpose: appointment.purpose,
        status: appointment.status,
        bookedAt: appointment.bookedAt.toISOString(),
        policySnapshot: appointment.policySnapshot
      },
      message: 'Appointment booked.'
    });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Appointment could not be booked. Please try again.'
    });
  }
});

module.exports = router;
