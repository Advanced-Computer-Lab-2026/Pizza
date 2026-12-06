const { metrics, validatePolicy } = require('./qualityPolicy');
const { days, time, overlaps } = require('../models/shared/meetings');
const { OfferingError } = require('./courseOfferings');

const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const round = value => Math.round(value * 100) / 100;
const clamp = value => Math.max(0, Math.min(100, value));

function evaluatePreference(preference, events) {
  if (!preference || typeof preference !== 'object') return null;
  const { type, day, startTime, endTime, groupNumber } = preference;
  if (['PreferredDay', 'AvoidedDay', 'DesiredDayOff'].includes(type)) {
    if (!days.includes(day)) return null;
    const occupied = events.some(event => event.day === day);
    return type === 'PreferredDay' ? occupied : !occupied;
  }
  if (type === 'PreferredGroup') {
    if (!Number.isInteger(groupNumber) || groupNumber < 1 || events.some(event => !Number.isInteger(event.groupNumber))) return null;
    return events.every(event => event.groupNumber === groupNumber);
  }
  if (['PreferredTimeRange', 'AvoidedTimeRange'].includes(type)) {
    if ((day && !days.includes(day)) || !time.test(startTime) || !time.test(endTime) || startTime >= endTime) return null;
    const relevant = events.filter(event => !day || event.day === day);
    return type === 'PreferredTimeRange'
      ? relevant.length > 0 && relevant.every(event => event.startTime >= startTime && event.endTime <= endTime)
      : relevant.every(event => !overlaps(event, { day: event.day, startTime, endTime }));
  }
  // Free text, unsupported or incomplete preferences cannot be scored objectively.
  return null;
}

function scoreSchedule(events, preferences, policy) {
  validatePolicy({ weights: policy.weights, targets: policy.targets, threshold: policy.threshold, expectedVersion: policy.version });
  if (!events.length || events.some(event => !days.includes(event.day) || !time.test(event.startTime) ||
      !time.test(event.endTime) || event.startTime >= event.endTime)) {
    throw new OfferingError('A complete timetable with valid teaching meetings is required for assessment.', 409);
  }
  const ordered = [...events].sort((a, b) => days.indexOf(a.day) - days.indexOf(b.day) || a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime));
  if (ordered.some((event, index) => index > 0 && overlaps(event, ordered[index - 1]))) {
    throw new OfferingError('Resolve overlapping meetings before generating a quality assessment.', 409);
  }
  const daily = days.flatMap(day => {
    const meetings = ordered.filter(event => event.day === day);
    if (!meetings.length) return [];
    return [{ day, teachingMinutes: meetings.reduce((total, event) => total + minutes(event.endTime) - minutes(event.startTime), 0),
      spanMinutes: minutes(meetings.at(-1).endTime) - minutes(meetings[0].startTime),
      gaps: meetings.slice(1).flatMap((event, index) => {
        const gap = minutes(event.startTime) - minutes(meetings[index].endTime);
        return gap > 0 ? [{ minutes: gap, startTime: meetings[index].endTime, endTime: event.startTime }] : [];
      }) }];
  });
  const teachingMinutes = daily.reduce((sum, day) => sum + day.teachingMinutes, 0);
  const spanMinutes = daily.reduce((sum, day) => sum + day.spanMinutes, 0);
  const idleMinutes = spanMinutes - teachingMinutes;
  const mean = teachingMinutes / daily.length;
  const workloadDeviation = Math.sqrt(daily.reduce((sum, day) => sum + (day.teachingMinutes - mean) ** 2, 0) / daily.length);
  const preferenceResults = (preferences || []).map(preference => evaluatePreference(preference, ordered)).filter(value => value !== null);
  const satisfied = preferenceResults.filter(Boolean).length;
  const values = {
    preferenceSatisfaction: preferenceResults.length ? 100 * satisfied / preferenceResults.length : null,
    idleGaps: idleMinutes, dailyWorkloadBalance: workloadDeviation, campusDays: daily.length,
    compactness: 100 * teachingMinutes / spanMinutes
  };
  const issues = [];
  const rawScores = new Map();
  const scores = metrics.map(metric => {
    const weight = policy.weights[metric.key];
    const target = policy.targets[metric.key];
    const value = values[metric.key];
    const applicable = value !== null && target !== undefined;
    let score = null, explanation;
    if (value === null) explanation = 'No applicable structured preferences are available; this metric is excluded and remaining weights are renormalized.';
    else if (target === undefined) explanation = 'This zero-weight metric has no scoring target in the published policy and is excluded.';
    else {
      if (metric.key === 'idleGaps' || metric.key === 'dailyWorkloadBalance') score = clamp(100 * (1 - value / target));
      else if (metric.key === 'campusDays') score = clamp(100 * target / value);
      else score = clamp(100 * value / target);
      rawScores.set(metric.key, score);
      if (metric.key === 'preferenceSatisfaction') explanation = `${satisfied} of ${preferenceResults.length} applicable preferences satisfied; target ${target}%.`;
      else if (metric.key === 'idleGaps') explanation = `${idleMinutes} idle minutes; tolerance ${target} minutes.`;
      else if (metric.key === 'dailyWorkloadBalance') explanation = `${round(workloadDeviation)} minutes population standard deviation across ${daily.length} occupied days; tolerance ${target} minutes.`;
      else if (metric.key === 'campusDays') explanation = `${daily.length} campus days; target ${target} days.`;
      else explanation = `${teachingMinutes} teaching minutes over ${spanMinutes} first-to-last-class minutes (${round(value)}% compactness); target ${target}%.`;
      if (weight > 0 && score < 100) {
        issues.push(`${metric.label}: ${explanation}`);
        if (metric.key === 'idleGaps') {
          for (const day of daily) for (const gap of day.gaps) issues.push(`${day.day}: ${gap.minutes} idle minutes between ${gap.startTime} and ${gap.endTime}.`);
        }
      }
    }
    return { key: metric.key, label: metric.label, applicable, score: score === null ? null : round(score),
      value: value === null ? null : round(value), weight, ...(target === undefined ? {} : { target }), explanation };
  });
  const totalWeight = scores.reduce((sum, metric) => sum + (metric.applicable ? metric.weight : 0), 0);
  if (!(totalWeight > 0) || !Number.isFinite(totalWeight)) throw new OfferingError('The published policy has no applicable positive metric weight.', 409);
  // Divide each weight first to avoid overflow with large finite configured weights.
  const overallScore = round(scores.reduce((sum, metric) => sum + (metric.applicable ? rawScores.get(metric.key) * (metric.weight / totalWeight) : 0), 0));
  return { metrics: scores.map(metric => ({ ...metric, normalizedWeight: metric.applicable ? metric.weight / totalWeight : 0 })),
    overallScore, issues, facts: { daily, teachingMinutes, spanMinutes, idleMinutes, workloadDeviation,
      applicablePreferences: preferenceResults.length, satisfiedPreferences: satisfied } };
}

module.exports = { scoreSchedule, evaluatePreference };
