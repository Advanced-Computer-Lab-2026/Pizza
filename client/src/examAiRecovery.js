export function recoveryInfo(error, stage) {
  if (error.recovery) return error.recovery.stage === stage ? error.recovery : null;
  // Compatibility with older servers; do not invent an attempt count.
  return [502, 503, 504].includes(error.status) ? { stage, attempts: null, maxAttempts: 2 } : null;
}
export function recoveryMessage(recovery) {
  const priorities = recovery.stage === 'priorities';
  const action = priorities ? 'AI preference interpretation' : 'AI recommendation';
  const result = priorities ? 'No new AI priorities were saved.' : 'No new AI recommendation was saved.';
  return recovery.attempts === 0 ? `${action} could not start. ${result}`
    : `${action} failed${recovery.attempts === null ? '' : ` after ${recovery.attempts} attempts`}. ${result}`;
}
