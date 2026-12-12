// Presentation only: all values are supplied by the backend interval calculator.
export function metricValue(candidate, field) {
  if (field === 'publication') return publicationLabel(candidate);
  const metrics = candidate.metrics;
  if (candidate.metricsAvailable === false || !metrics) return 'Unavailable';
  if (field === 'scheduledCourses') return Number.isInteger(metrics.scheduledCourses) && Number.isInteger(metrics.requiredCourses)
    ? `${metrics.scheduledCourses}/${metrics.requiredCourses}` : 'Unavailable';
  const value = metrics[field];
  if (field === 'averagePreparationGapDays' && value === null) return 'N/A';
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unavailable';
  return field === 'averagePreparationGapDays' ? `${value} days` : value;
}

export function publicationLabel(candidate) {
  return candidate.publication?.status === 'NotPublishable' ? 'Not publishable' : 'Final validation required';
}

export function clearCandidate(candidate) {
  return candidate.metricsAvailable !== false && candidate.validation.complete &&
    candidate.validation.zeroStudentClashes && candidate.validation.validSlots;
}
