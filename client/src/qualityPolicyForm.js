export function policyForm(metrics, snapshot) {
  return {
    weights: Object.fromEntries(metrics.map(metric => [metric.key, String(snapshot?.weights[metric.key] ?? 0)])),
    targets: Object.fromEntries(metrics.map(metric => [metric.key, String(snapshot?.targets[metric.key] ?? '')])),
    threshold: String(snapshot?.threshold ?? '')
  };
}

export function policyBody(metrics, form, expectedVersion) {
  const numeric = value => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));
  if (!metrics.length) throw new Error('Quality metrics are unavailable. Reload the term policy.');
  if (!numeric(form.threshold) || Number(form.threshold) < 0 || Number(form.threshold) > 100) {
    throw new Error('The certification threshold must be between 0 and 100.');
  }
  const weights = {}, targets = {};
  for (const metric of metrics) {
    const weight = form.weights[metric.key], target = form.targets[metric.key];
    if (!numeric(weight) || Number(weight) < 0) throw new Error(`${metric.label} requires a finite, non-negative weight.`);
    weights[metric.key] = Number(weight);
    if (target === '' && weights[metric.key] === 0) continue;
    if (!numeric(target) || Number(target) < metric.min || (metric.max !== undefined && Number(target) > metric.max) ||
        (metric.integer && !Number.isInteger(Number(target)))) {
      throw new Error(`Enter a valid scoring target for ${metric.label.toLowerCase()}.`);
    }
    targets[metric.key] = Number(target);
  }
  if (!metrics.some(metric => !metric.requiresPreferences && weights[metric.key] > 0)) {
    throw new Error('At least one timetable metric must have a positive weight, including when preferences are unavailable.');
  }
  if (!Number.isFinite(Object.values(weights).reduce((sum, weight) => sum + weight, 0))) {
    throw new Error('The total metric weight must be finite.');
  }
  return { weights, targets, threshold: Number(form.threshold), expectedVersion };
}
