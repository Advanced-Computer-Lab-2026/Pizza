const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const normalFinalStatuses = new Set(['ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired', 'Processed']);

export function canExportSchedule(role, data) {
  if (role !== 'Student' || !data?.schedule?.isFinal) return false;
  const { studentType } = data?.student || {};
  const { status } = data?.schedule || {};
  if (studentType === 'Normal') return normalFinalStatuses.has(status);
  if (studentType === 'Advising') return status === 'Processed';
  return false;
}

export function scheduleFilename(data) {
  const safe = value => String(value || 'schedule').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `schedule-${safe(data.student.studentId)}-${safe(data.term?.termCode)}.html`;
}

export function scheduleDocument(data) {
  if (!canExportSchedule('Student', data)) throw new Error('Only a processed student schedule can be exported.');
  const { student, term, schedule } = data;
  const registration = schedule.registeredCourses;
  const calendar = days.map(day => `<section class="day"><h2>${day}</h2>${schedule.events
    .filter(event => event.day === day)
    .slice().sort((a, b) => a.startTime.localeCompare(b.startTime))
    .map(event => `<article><p><strong>${escape(event.startTime)}–${escape(event.endTime)}</strong></p>
      <h3>${escape(event.courseCode)}</h3><p>${escape(event.courseName)}</p>
      <p>${escape(event.type)} · Group ${escape(event.groupNumber)}</p><p>Location: ${escape(event.room)}</p></article>`).join('') ||
    `<p>${schedule.issues.length ? 'No assigned meetings' : 'Day off'}</p>`}</section>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Processed schedule — ${escape(student.studentId)} — ${escape(term?.termCode)}</title>
<style>
@page { size: A4 landscape; margin: 10mm; }
* { box-sizing: border-box; }
body { font: 12px/1.4 Arial, sans-serif; color: #172b22; margin: 24px; }
h1 { font-size: 23px; margin: 0 0 8px; } h2 { font-size: 14px; } h3 { font-size: 13px; margin: 8px 0; }
p { margin: 6px 0; } .meta { margin-bottom: 18px; } .warning { border: 1px solid #9a4200; padding: 12px; }
.week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border: 1px solid #aaa; margin-top: 16px; }
.day { min-width: 0; padding: 8px; border-right: 1px solid #aaa; overflow-wrap: anywhere; }
.day:last-child { border: 0; } .day > h2 { text-align: center; margin: 0 0 12px; }
article { border: 1px solid #aaa; border-left: 3px solid #286348; padding: 8px; margin-bottom: 10px; break-inside: avoid; }
table { border-collapse: collapse; width: 100%; margin-top: 18px; } caption { text-align: left; font-weight: bold; font-size: 16px; margin-bottom: 8px; }
th, td { border: 1px solid #aaa; text-align: left; padding: 6px; overflow-wrap: anywhere; }
thead { display: table-header-group; } tr { break-inside: avoid; }
@media screen and (max-width: 800px) { .week { grid-template-columns: 1fr; } .day { border-right: 0; border-bottom: 1px solid #aaa; } }
@media print { body { margin: 0; font-size: 10px; } h1 { font-size: 20px; } .day { padding: 6px; } article { padding: 6px; } }
</style></head><body>
<header class="meta"><h1>Processed weekly schedule</h1>
<p><strong>${escape(student.fullName || student.studentId)}</strong> · ${escape(student.studentId)} · ${escape(student.studentType)} student</p>
<p>${escape(term?.year)} ${escape(term?.season)} · ${escape(term?.termCode)}${schedule.groupNumber != null ? ` · Study group ${escape(schedule.groupNumber)}` : ''}</p>
<p>Final schedule · Version ${escape(schedule.version)} · Times are campus local time.</p></header>
${schedule.issues.length ? `<div class="warning"><strong>Some schedule details need attention.</strong><ul>${schedule.issues.map(issue => `<li>${escape(issue)}</li>`).join('')}</ul></div>` : ''}
<p>${schedule.issues.length ? 'Days without assigned meetings' : 'Days off'}: ${escape(schedule.daysOff.join(', ') || 'None')}</p>
<div class="week" aria-label="Weekly calendar">${calendar}</div>
${registration ? `<table><caption>Registered courses</caption><thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col">Credit hours</th></tr></thead>
<tbody>${registration.courses.map(course => `<tr><td>${escape(course.courseCode || 'Unavailable')}</td><td>${escape(course.courseName || 'Unavailable')}</td><td>${escape(course.creditHours ?? 'Unavailable')}</td></tr>`).join('')}</tbody>
<tfoot><tr><th scope="row" colspan="2">Total registered credit hours</th><td>${escape(registration.totalCreditHours ?? 'Unavailable')}</td></tr></tfoot></table>` : ''}
</body></html>`;
}

export function downloadSchedule(data) {
  const url = URL.createObjectURL(new Blob([scheduleDocument(data)], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = scheduleFilename(data);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printSchedule(data, onFailure) {
  const html = scheduleDocument(data);
  document.getElementById('schedule-print-frame')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'schedule-print-frame';
  frame.title = 'Processed schedule print view';
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10000px;border:0;';
  frame.onload = () => {
    try {
      const printWindow = frame.contentWindow;
      printWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
      printWindow.focus();
      printWindow.print();
    } catch {
      frame.remove();
      onFailure(new Error('Unable to open the print dialog. Download the schedule and print it from your browser.'));
    }
  };
  frame.srcdoc = html;
  document.body.append(frame);
}
