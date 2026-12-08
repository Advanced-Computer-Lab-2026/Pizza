const ADVISOR_TIME_ZONE = 'Africa/Cairo';

const APPOINTMENT_STATUSES = Object.freeze({
  BOOKED: 'Booked',
  CANCELLED: 'Cancelled',
  RESCHEDULED: 'Rescheduled',
  COMPLETED: 'Completed',
  NO_SHOW: 'NoShow'
});

const APPOINTMENT_PURPOSES = Object.freeze(['Schedule Review', 'Extra Hours', 'Graduation Plan', 'Other']);
const BLOCKING_APPOINTMENT_STATUSES = Object.freeze([APPOINTMENT_STATUSES.BOOKED]);

function blocksAvailability(status) {
  return BLOCKING_APPOINTMENT_STATUSES.includes(status);
}

module.exports = { ADVISOR_TIME_ZONE, APPOINTMENT_STATUSES, APPOINTMENT_PURPOSES, BLOCKING_APPOINTMENT_STATUSES, blocksAvailability };
