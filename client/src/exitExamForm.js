function text(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000) throw new Error('Enter a note of 1–2,000 characters.');
  return value.trim();
}

export function exitRequestBody(options, reason) {
  if (!options.canRequest || !options.eligibility?.course?.id) throw new Error('This student does not currently qualify for a new exit-exam request.');
  return { course: options.eligibility.course.id, reason: text(reason),
    ...(options.selectedPlan && { planId: options.selectedPlan.id, expectedPlanVersion: options.selectedPlan.version }) };
}

export function exitDecisionBody(request, status, responseNote) {
  if (request.status !== 'Pending') throw new Error('Only a Pending exit-exam request can be decided.');
  if (!['Approved', 'Rejected'].includes(status)) throw new Error('Choose approve or reject.');
  return { status, responseNote: text(responseNote), expectedVersion: request.version };
}
