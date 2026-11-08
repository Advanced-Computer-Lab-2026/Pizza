export const slotFields = [['lectureSlotId', 'Lecture'], ['tutorialSlotId', 'Tutorial'], ['labSlotId', 'Lab']];
export const meetingsForSlot = slot => slot?.meetings?.length ? slot.meetings : slot ? [slot] : [];
const id = value => String(value?._id || value || '');
const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

export function slotAvailability(slot, savedSlotId = '') {
  const known = Number.isInteger(slot.maxCapacity) && Number.isInteger(slot.assignedCount);
  const remaining = known ? Math.max(0, slot.maxCapacity - slot.assignedCount) : null;
  const reserved = typeof slot.isAssignedToStudent === 'boolean' ? slot.isAssignedToStudent : slot.slotId === savedSlotId;
  return { remaining, reserved, full: known && remaining === 0, known };
}

export function slotClashes(slot, entries, offerings, entryIndex, field) {
  const selected = [];
  entries.forEach((entry, index) => {
    const offering = offerings.find(o => id(o) === id(entry.offering));
    for (const [slotField] of slotFields) {
      if ((index === entryIndex && slotField === field) || !entry[slotField]) continue;
      const other = offering?.slots?.find(s => s.slotId === entry[slotField]);
      selected.push(...meetingsForSlot(other));
    }
  });
  const candidate = meetingsForSlot(slot);
  return candidate.some((meeting, index) => selected.some(other => overlaps(meeting, other)) || candidate.slice(index + 1).some(other => overlaps(meeting, other)));
}
