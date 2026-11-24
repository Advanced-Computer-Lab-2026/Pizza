export const egp = amount => amount === null || amount === undefined || !Number.isFinite(Number(amount)) ? 'Not recorded' : `EGP ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function extraHoursDraft(options, hours, bachelorCompanions = false) {
  const selected = (options?.courses || []).filter(course => Object.hasOwn(hours, course.course));
  const items = selected.map(course => ({ course: course.course, hours: Number(hours[course.course]) }));
  const totalHours = Math.round(items.reduce((n, item) => n + item.hours, 0) * 100) / 100;
  const totalCost = Math.round(selected.reduce((n, course, index) => n + items[index].hours * course.pricePerHour, 0) * 100) / 100;
  const available = bachelorCompanions ? options?.bachelorAvailableHours : options?.availableHours;
  let blocker = options?.blockedReason;
  if (!options) blocker = 'Load eligibility before requesting extra hours.';
  else if (!blocker && !items.length) blocker = 'Select at least one course.';
  else if (!blocker && selected.some((course, index) => course.blockedReason || !Number.isFinite(items[index].hours) ||
    items[index].hours <= 0 || items[index].hours !== course.credits ||
    Math.abs(items[index].hours * 100 - Math.round(items[index].hours * 100)) > 1e-7)) {
    blocker = 'Request the full credit hours of each selected course.';
  } else if (!blocker && bachelorCompanions && (!options.bachelorEligible || !options.bachelorSeason)) {
    blocker = 'Save a bachelor project season for this eligible student first.';
  } else if (!blocker && bachelorCompanions && (selected.some((course, index) => items[index].hours !== course.credits || (!course.humanities && !course.core)) ||
    selected.filter(course => course.humanities).length > 2 || selected.filter(course => !course.humanities).length > 2)) {
    blocker = 'Select at most two core courses and two humanities, requesting all companion credit hours.';
  }
  const planned = new Map((options?.plannedCourses || []).map(course => [course.course, course.credits]));
  for (const course of selected) planned.set(course.course, course.credits);
  const projectedTotalHours = Math.round([...planned.values()].reduce((n, credits) => n + credits, 0) * 100) / 100;
  const additionalHours = Math.max(0, Math.round((projectedTotalHours - (options?.allowedHours || 0) - (options?.committedHours || 0)) * 100) / 100);
  if (!blocker && projectedTotalHours > options.maximumTotalHours) blocker = `The planned ${projectedTotalHours} hours exceed the ${options.maximumTotalHours}-hour maximum.`;
  if (!blocker && !bachelorCompanions && !additionalHours) blocker = 'These courses fit within the current allowance. Add them through the draft schedule.';
  return { items, totalHours, totalCost, additionalHours, projectedTotalHours, available, blocker, body: { items, bachelorCompanions } };
}
