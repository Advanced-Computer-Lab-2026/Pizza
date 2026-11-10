// Whole-schedule swap deadline (REQ 16/17) shared by REQ 35-38.
// An action is allowed up to and including the deadline instant, matching the project's other
// deadline checks (`now > deadline` blocks). A missing or invalid deadline blocks the action.
function swapDeadlineOpen(term, now = new Date()) {
  const deadline = term?.swapDeadline ? new Date(term.swapDeadline) : null;
  return Boolean(deadline) && !Number.isNaN(deadline.getTime()) && now.getTime() <= deadline.getTime();
}

const swapDeadlinePassedMessage = 'The whole-schedule swap deadline for this term has passed.';

module.exports = { swapDeadlineOpen, swapDeadlinePassedMessage };
