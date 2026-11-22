import ActionButton from './ui/ActionButton';
import { useId, useState } from 'react';

export default function RegisteredCourses({ registration, standalone = false, emptyMessage }) {
  const [selectedId, setSelectedId] = useState(null);
  const detailsId = useId();
  const selected = registration?.courses.find(course => course.id === selectedId);
  return <section className="registered-courses" aria-labelledby={standalone ? undefined : 'registered-courses-heading'} aria-label={standalone ? 'Registered courses' : undefined}>
    {!standalone && <h2 id="registered-courses-heading">Registered courses</h2>}
    {!registration ? <p className="muted">{emptyMessage || 'Registered courses and credit hours will appear once the schedule is processed.'}</p>
      : <>
        {registration.courses.length === 0 ? <p>No registered courses for the current term.</p>
          : <div className="registered-courses-scroll">
            <table>
              <caption>Registered courses for the current academic term. Select a course to view its assigned groups and meetings.</caption>
              <thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col">Credit hours</th></tr></thead>
              <tbody>{registration.courses.map(course => <tr key={course.id}>
                <td><ActionButton type="button" className="registered-course-select" aria-expanded={selected?.id === course.id}
                  aria-controls={detailsId} onClick={() => setSelectedId(selectedId === course.id ? null : course.id)}
                  aria-label={`View assigned details for ${course.courseCode || 'unavailable course'}`}>
                  {course.courseCode || 'Unavailable'}
                </ActionButton></td><td>{course.courseName || 'Course details unavailable'}</td>
                <td>{course.creditHours ?? 'Unavailable'}</td>
              </tr>)}</tbody>
              <tfoot><tr><th scope="row" colSpan={2}>Total registered credit hours</th><td>{registration.totalCreditHours ?? 'Unavailable'}</td></tr></tfoot>
            </table>
          </div>}
        {registration.courses.length === 0 && <p><strong>Total registered credit hours: 0</strong></p>}
        {registration.totalCreditHours === null && <p className="alert error" role="status">Some course credit hours are unavailable. The total cannot be calculated until the course records are corrected.</p>}
        <div id={detailsId} aria-live="polite">
          {selected && <section className="registered-course-details" aria-labelledby={`${detailsId}-heading`}>
            <h3 id={`${detailsId}-heading`}>{selected.courseCode || 'Unavailable course'} · {selected.courseName || 'Course details unavailable'}</h3>
            <p className="muted">Assigned groups and meetings · Campus local time</p>
            <div className="registered-course-components">
              {(selected.components || []).map(component => <section key={component.type} className="registered-course-component" aria-label={component.type}>
                <h4>{component.type}</h4>
                {component.status !== 'Assigned' ? <p>{component.status === 'NotOffered' ? `No ${component.type.toLowerCase()} is offered for this course.`
                  : component.status === 'NotAssigned' ? `No ${component.type.toLowerCase()} group is assigned.`
                    : 'Assigned details are unavailable. Please contact your coordinator.'}</p>
                  : <><p><strong>Group {component.groupNumber ?? 'unavailable'}</strong></p>
                    <ul>{component.meetings.map((meeting, index) => <li key={index}>
                      <strong>{meeting.day || 'Day unavailable'}</strong><br />
                      {meeting.startTime || 'Time unavailable'}–{meeting.endTime || 'Time unavailable'}<br />
                      Location: {meeting.room || 'Unavailable'}
                    </li>)}</ul>
                  </>}
              </section>)}
              {!selected.components?.length && <p>Assigned meeting details are unavailable.</p>}
            </div>
          </section>}
        </div>
      </>}
  </section>;
}
