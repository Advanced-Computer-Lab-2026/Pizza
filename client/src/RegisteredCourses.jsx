import { useEffect, useId, useRef, useState } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import './RegisteredCourses.css';

const componentTone = type => {
  const key = String(type || '').toLowerCase();
  if (key.includes('lecture')) return 'lecture';
  if (key.includes('tutorial')) return 'tutorial';
  if (key.includes('lab')) return 'lab';
  return 'other';
};

export default function RegisteredCourses({ registration, standalone = false, emptyMessage }) {
  const [selectedId, setSelectedId] = useState(null);
  const detailsId = useId();
  const detailsDialog = useRef(null);
  const courses = registration?.courses || [];
  const selected = courses.find(course => course.id === selectedId) || null;

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);

  const totalMeetings = courses.reduce((sum, course) => (
    sum + (course.components || []).reduce((compSum, comp) => (
      compSum + (comp.status === 'Assigned' ? (comp.meetings?.length || 0) : 0)
    ), 0)
  ), 0);

  return <section className={`rc-page${standalone ? ' rc-page--standalone' : ''}`}
    aria-labelledby={standalone ? undefined : 'registered-courses-heading'}
    aria-label={standalone ? 'Registered courses' : undefined}>
    {!standalone && <header className="rc-embedded-head">
      <h2 id="registered-courses-heading"><Icon name="book" size={18} />Registered courses</h2>
    </header>}

    {!registration ? (
      <div className="empty rc-empty" role="status">
        <span className="rc-empty-icon"><Icon name="book" size={24} /></span>
        <p>{emptyMessage || 'Registered courses and credit hours will appear once the schedule is processed.'}</p>
      </div>
    ) : <>
      <div className="rc-kpi-grid" role="list" aria-label="Registration summary">
        <div className="rc-kpi-card rc-kpi-card--schwarz">
          <span className="rc-kpi-icon"><Icon name="book" size={20} /></span>
          <div>
            <strong>{courses.length}</strong>
            <span>Registered Courses</span>
          </div>
        </div>

        <div className="rc-kpi-card rc-kpi-card--gold">
          <span className="rc-kpi-icon"><Icon name="check" size={20} /></span>
          <div>
            <strong>{registration.totalCreditHours ?? '—'}</strong>
            <span>Total Credit Hours</span>
          </div>
        </div>

        <div className="rc-kpi-card rc-kpi-card--rot">
          <span className="rc-kpi-icon"><Icon name="calendar" size={20} /></span>
          <div>
            <strong>{totalMeetings}</strong>
            <span>Weekly Sessions</span>
          </div>
        </div>
      </div>

      {registration.totalCreditHours === null && (
        <p className="alert error" role="status">
          Some course credit hours are unavailable. The total cannot be calculated until the course records are corrected.
        </p>
      )}

      {courses.length === 0 ? (
        <div className="empty rc-empty" role="status">
          <span className="rc-empty-icon"><Icon name="book" size={24} /></span>
          <strong>No registered courses for the current term</strong>
          <p>Total registered credit hours: 0</p>
        </div>
      ) : (
        <div className="rc-course-grid" role="list" aria-label="Registered courses for the current academic term">
          {courses.map((course, index) => {
            const assignedComponents = (course.components || []).filter(c => c.status === 'Assigned');
            const accent = ['schwarz', 'rot', 'gold', 'emerald'][index % 4];
            return <article key={course.id} className={`rc-course-card rc-course-card--${accent}`} style={{ '--card-i': index }}>
              <div className="rc-card-top">
                <span className="rc-code-pill">{course.courseCode || 'Unavailable'}</span>
                <span className="rc-credit-pill">
                  {course.creditHours ?? '—'} {course.creditHours === 1 ? 'credit' : 'credits'}
                </span>
              </div>

              <h3 className="rc-course-title">{course.courseName || 'Course details unavailable'}</h3>

              <div className="rc-comp-strip">
                {assignedComponents.length ? assignedComponents.map(comp => (
                  <span key={comp.type} className="rc-comp-chip" data-tone={componentTone(comp.type)}>
                    {comp.type} · G{comp.groupNumber ?? '?'}
                  </span>
                )) : <span className="rc-comp-empty">No assigned groups yet</span>}
              </div>

              <div className="rc-card-footer">
                <ActionButton
                  type="button"
                  className="secondary rc-details-btn"
                  aria-expanded={selected?.id === course.id}
                  aria-controls={detailsId}
                  onClick={() => setSelectedId(course.id)}
                  aria-label={`View assigned details for ${course.courseCode || 'unavailable course'}`}
                >
                  View groups &amp; times <Icon name="forward" size={14} />
                </ActionButton>
              </div>
            </article>;
          })}
        </div>
      )}

      <dialog
        ref={detailsDialog}
        id={detailsId}
        className="rc-detail-dialog"
        aria-labelledby={`${detailsId}-heading`}
        onCancel={() => setSelectedId(null)}
        onClick={event => { if (event.target === detailsDialog.current) setSelectedId(null); }}
      >
        {selected && <>
          <header className="rc-dialog-header">
            <div className="rc-dialog-title-wrap">
              <div className="rc-dialog-pills">
                <span className="rc-dialog-code-pill">{selected.courseCode || 'Unavailable'}</span>
                <span className="rc-dialog-credit-pill">
                  {selected.creditHours ?? '—'} {selected.creditHours === 1 ? 'credit hour' : 'credit hours'}
                </span>
                <span className="rc-dialog-meta-pill">Campus local time</span>
              </div>
              <h3 id={`${detailsId}-heading`}>{selected.courseName || 'Course details unavailable'}</h3>
            </div>
            <ActionButton
              type="button"
              className="secondary rc-dialog-close"
              onClick={() => setSelectedId(null)}
              aria-label="Close course details"
            >
              <Icon name="close" size={16} />
            </ActionButton>
          </header>

          <div className="rc-dialog-body">
            {!selected.components?.length ? (
              <p className="empty">Assigned meeting details are unavailable.</p>
            ) : (
              <div className="rc-dialog-components">
                {selected.components.map((component, compIndex) => {
                  const tone = componentTone(component.type);
                  return <section key={component.type} className={`rc-comp-card rc-comp-card--${tone}`} style={{ '--comp-i': compIndex }} aria-label={component.type}>
                    <header className="rc-comp-card-head">
                      <h4>{component.type}</h4>
                      {component.status === 'Assigned' && (
                        <span className="rc-group-pill">Group {component.groupNumber ?? '—'}</span>
                      )}
                    </header>

                    {component.status !== 'Assigned' ? (
                      <p className="rc-comp-status-msg">
                        {component.status === 'NotOffered'
                          ? `No ${component.type.toLowerCase()} is offered for this course.`
                          : component.status === 'NotAssigned'
                            ? `No ${component.type.toLowerCase()} group is assigned.`
                            : 'Assigned details are unavailable. Please contact your coordinator.'}
                      </p>
                    ) : (
                      <ul className="rc-meeting-list" role="list">
                        {(component.meetings || []).map((meeting, mIndex) => (
                          <li key={mIndex} className="rc-meeting-item">
                            <span className="rc-meeting-day">
                              <Icon name="calendar" size={13} />{meeting.day || 'Day unavailable'}
                            </span>
                            <span className="rc-meeting-time">
                              <Icon name="clock" size={13} />{meeting.startTime || '—'} – {meeting.endTime || '—'}
                            </span>
                            <span className="rc-meeting-room">
                              <Icon name="location" size={13} />{meeting.room || 'Room unavailable'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>;
                })}
              </div>
            )}
          </div>
        </>}
      </dialog>
    </>}
  </section>;
}
