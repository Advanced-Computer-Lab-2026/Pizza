import { useEffect, useMemo, useState } from 'react';
import { api } from './api';

function idOf(value) {
  return String(value?._id || value || '');
}

function formatDate(value) {
  if (!value) return 'Not updated yet';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Not recorded';
  }

  return date.toLocaleString();
}

function componentLabel(type) {
  return type === 'Lecture'
    ? 'Lecture'
    : type === 'Tutorial'
      ? 'Tutorial'
      : 'Lab';
}

function slotsFor(offering, type) {
  return (offering?.slots || []).filter(
    slot => slot.type === type
  );
}

function courseOptionLabel(offering) {
  const course = offering?.course;

  if (!course) {
    return 'Unknown course';
  }

  return `${course.courseCode} — ${course.title}`;
}

function normalizeCourseEntry(entry) {
  return {
    course: idOf(entry.course),
    offering: idOf(entry.offering),
    lectureSlotId: entry.lectureSlotId || '',
    tutorialSlotId: entry.tutorialSlotId || '',
    labSlotId: entry.labSlotId || ''
  };
}

function emptyEntry() {
  return {
    course: '',
    offering: '',
    lectureSlotId: '',
    tutorialSlotId: '',
    labSlotId: ''
  };
}

function preferenceText(preference) {
  switch (preference.type) {
    case 'PreferredDay':
      return `Preferred day: ${preference.day || preference.value || '—'}`;

    case 'AvoidedDay':
      return `Avoided day: ${preference.day || preference.value || '—'}`;

    case 'PreferredTimeRange':
      return `Preferred time: ${preference.startTime || '—'} – ${preference.endTime || '—'}`;

    case 'AvoidedTimeRange':
      return `Avoided time: ${preference.startTime || '—'} – ${preference.endTime || '—'}`;

    case 'PreferredGroup':
      return `Preferred group: ${preference.groupNumber ?? preference.value ?? '—'}`;

    case 'DesiredDayOff':
      return `Desired day off: ${preference.day || preference.value || '—'}`;

    default:
      return preference.value || preference.type || 'Preference';
  }
}

export default function AdvisingDraftSchedule({
  studentId,
  onError,
  onBack
}) {
  const [draft, setDraft] = useState(null);
  const [offerings, setOfferings] = useState([]);
  const [courses, setCourses] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  const requestKey = `${studentId}:${revision}`;

  useEffect(() => {
    if (!studentId) {
      setLoading(false);
      return;
    }

    let active = true;

    setLoading(true);
    setError('');
    setNotice('');

    Promise.all([
      api(`/schedules/students/${encodeURIComponent(studentId)}/draft`),
      api(`/schedules/students/${encodeURIComponent(studentId)}/draft-options`)
    ])
      .then(([draftData, optionsData]) => {
        if (!active) return;

        setDraft(draftData);
        setOfferings(optionsData.offerings || []);

        const uniqueCourses = new Map();

        for (const offering of optionsData.offerings || []) {
          if (offering.course?._id) {
            uniqueCourses.set(
              idOf(offering.course._id),
              offering.course
            );
          }
        }

        setCourses(
          [...uniqueCourses.values()].sort((a, b) =>
            String(a.courseCode || '').localeCompare(
              String(b.courseCode || '')
            )
          )
        );

        setEntries(
          (draftData.schedule?.courses || []).map(
            normalizeCourseEntry
          )
        );
      })
      .catch(err => {
        if (!active) return;

        setError(err.message);

        if (err.status === 401 && onError) {
          onError(err);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [studentId, requestKey, onError]);

  const offeringMap = useMemo(
    () =>
      new Map(
        offerings.map(offering => [
          idOf(offering._id),
          offering
        ])
      ),
    [offerings]
  );

  const sortedPreferences =
    draft?.preferences?.items || [];

  function updateEntry(index, changes) {
    setEntries(previous =>
      previous.map((entry, currentIndex) =>
        currentIndex === index
          ? { ...entry, ...changes }
          : entry
      )
    );
  }

  function changeOffering(index, offeringId) {
    const offering = offeringMap.get(String(offeringId));

    if (!offering) {
      updateEntry(index, {
        offering: '',
        course: '',
        lectureSlotId: '',
        tutorialSlotId: '',
        labSlotId: ''
      });
      return;
    }

    updateEntry(index, {
      offering: idOf(offering._id),
      course: idOf(offering.course?._id),
      lectureSlotId: '',
      tutorialSlotId: '',
      labSlotId: ''
    });
  }

  function addCourse() {
    setEntries(previous => [
      ...previous,
      emptyEntry()
    ]);
    setError('');
    setNotice('');
  }

  function removeCourse(index) {
    setEntries(previous =>
      previous.filter((_, currentIndex) =>
        currentIndex !== index
      )
    );
    setError('');
    setNotice('');
  }

  async function saveDraft(event) {
    event.preventDefault();

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const body = {
        courses: entries.map(entry => ({
          course: entry.course,
          offering: entry.offering,
          ...(entry.lectureSlotId
            ? { lectureSlotId: entry.lectureSlotId }
            : {}),
          ...(entry.tutorialSlotId
            ? { tutorialSlotId: entry.tutorialSlotId }
            : {}),
          ...(entry.labSlotId
            ? { labSlotId: entry.labSlotId }
            : {})
        }))
      };

      if (draft?.schedule) {
        body.expectedVersion = draft.schedule.version;
      }

      await api(
        `/schedules/students/${encodeURIComponent(studentId)}/draft`,
        {
          method: 'PUT',
          body
        }
      );

      setNotice('Advising draft saved successfully.');

      setRevision(value => value + 1);
    } catch (err) {
      setError(err.message);

      if (err.status === 401 && onError) {
        onError(err);
      }
    } finally {
      setSaving(false);
    }
  }

  function refresh() {
    setError('');
    setNotice('');
    setRevision(value => value + 1);
  }

  const workflowStatus =
    draft?.schedule?.status || 'Not Started';

  const canEdit =
    !draft?.schedule ||
    ['Draft', 'Reopened'].includes(workflowStatus);

  const student = draft?.student;
  const term = draft?.term;

  if (loading) {
    return (
      <section aria-label="Advising draft schedule">
        {onBack && (
          <button
            type="button"
            className="secondary"
            onClick={onBack}
          >
            ← Back
          </button>
        )}

        <p role="status">
          Loading advising draft…
        </p>
      </section>
    );
  }

  if (!draft) {
    return (
      <section aria-label="Advising draft schedule">
        {onBack && (
          <button
            type="button"
            className="secondary"
            onClick={onBack}
          >
            ← Back
          </button>
        )}

        {error && (
          <p className="alert error" role="alert">
            {error}
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      className="advising-draft-schedule"
      aria-label="Advising draft schedule"
    >
      <div className="schedule-heading">
        <div>
          <h2>
            Advising Draft Schedule
          </h2>

          <p className="muted">
            {student?.studentId}
            {' · '}
            {student?.major || 'Major not recorded'}
            {' · Semester '}
            {student?.currentSemester ?? '—'}
            {term?.termCode
              ? ` · ${term.termCode}`
              : ''}
          </p>
        </div>

        <div>
          {onBack && (
            <button
              type="button"
              className="secondary"
              onClick={onBack}
              disabled={saving}
            >
              ← Back
            </button>
          )}

          <button
            type="button"
            className="secondary"
            onClick={refresh}
            disabled={loading || saving}
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}

      {notice && (
        <p className="alert" role="status">
          {notice}
        </p>
      )}

      <section className="profile-card">
        <h3>Student information</h3>

        <dl className="details">
          <div>
            <dt>Student ID</dt>
            <dd>{student?.studentId || '—'}</dd>
          </div>

          <div>
            <dt>Major</dt>
            <dd>{student?.major || '—'}</dd>
          </div>

          <div>
            <dt>Current semester</dt>
            <dd>{student?.currentSemester ?? '—'}</dd>
          </div>

          <div>
            <dt>Academic standing</dt>
            <dd>{student?.academicStanding || '—'}</dd>
          </div>

          <div>
            <dt>Assigned advisor</dt>
            <dd>
              {student?.assignedAdvisor?.fullName ||
                'Not assigned'}
            </dd>
          </div>

          <div>
            <dt>Draft status</dt>
            <dd>{workflowStatus}</dd>
          </div>

          <div>
            <dt>Draft version</dt>
            <dd>
              {draft.schedule?.version ?? 'New draft'}
            </dd>
          </div>

          <div>
            <dt>Last updated</dt>
            <dd>
              {formatDate(
                draft.schedule?.updatedAt
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="profile-card">
        <div className="schedule-heading">
          <div>
            <h3>Submitted scheduling preferences</h3>

            <p className="muted">
              Latest submission:{' '}
              {formatDate(
                draft.preferences?.lastUpdatedAt
              )}
            </p>
          </div>
        </div>

        {!sortedPreferences.length ? (
          <p className="empty">
            This student submitted no scheduling
            preferences. A schedule may still be created.
          </p>
        ) : (
          <div>
            {sortedPreferences.map(
              (preference, index) => (
                <div
                  key={
                    preference._id ||
                    `${preference.type}-${index}`
                  }
                  className="preference-row"
                >
                  <strong>
                    Priority{' '}
                    {preference.priority ?? 1}
                  </strong>

                  <span>
                    {preferenceText(preference)}
                  </span>
                </div>
              )
            )}
          </div>
        )}

        <p className="muted">
          Preferences are considered when feasible and
          do not override academic or scheduling rules.
        </p>
      </section>

      <form
        className="profile-card"
        onSubmit={saveDraft}
      >
        <div className="schedule-heading">
          <div>
            <h3>Draft courses</h3>

            <p className="muted">
              Choose published offerings and their
              timetable groups. The server validates all
              academic and scheduling rules before saving.
            </p>
          </div>

          {canEdit && (
            <button
              type="button"
              className="secondary"
              onClick={addCourse}
              disabled={saving}
            >
              + Add course
            </button>
          )}
        </div>

        {!entries.length && (
          <p className="empty">
            No courses have been added to this draft yet.
          </p>
        )}

        {entries.map((entry, index) => {
          const selectedOffering =
            offeringMap.get(
              String(entry.offering)
            );

          return (
            <div
              key={`${index}-${entry.offering}`}
              className="draft-course-row"
            >
              <div className="draft-course-header">
                <strong>
                  Course {index + 1}
                </strong>

                {canEdit && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      removeCourse(index)
                    }
                    disabled={saving}
                  >
                    Remove
                  </button>
                )}
              </div>

              <label>
                Course / Offering
                <select
                  value={entry.offering}
                  onChange={event =>
                    changeOffering(
                      index,
                      event.target.value
                    )
                  }
                  disabled={!canEdit || saving}
                  required
                >
                  <option value="">
                    Select a published offering
                  </option>

                  {offerings.map(offering => (
                    <option
                      key={idOf(offering._id)}
                      value={idOf(offering._id)}
                    >
                      {courseOptionLabel(offering)}
                    </option>
                  ))}
                </select>
              </label>

              {selectedOffering && (
                <>
                  {[
                    ['lectureSlotId', 'Lecture'],
                    ['tutorialSlotId', 'Tutorial'],
                    ['labSlotId', 'Lab']
                  ].map(([field, type]) => {
                    const slots = slotsFor(
                      selectedOffering,
                      type
                    );

                    if (!slots.length) {
                      return null;
                    }

                    return (
                      <label key={field}>
                        {componentLabel(type)} group

                        <select
                          value={
                            entry[field] || ''
                          }
                          onChange={event =>
                            updateEntry(index, {
                              [field]:
                                event.target.value
                            })
                          }
                          disabled={
                            !canEdit || saving
                          }
                          required
                        >
                          <option value="">
                            Select {type.toLowerCase()} group
                          </option>

                          {slots.map(slot => (
                            <option
                              key={slot.slotId}
                              value={slot.slotId}
                            >
                              Group{' '}
                              {slot.groupNumber ??
                                slot.slotId}
                              {Array.isArray(
                                slot.meetings
                              ) &&
                                slot.meetings.length
                                ? ` — ${slot.meetings
                                    .map(
                                      meeting =>
                                        `${meeting.day} ${meeting.startTime}-${meeting.endTime}`
                                    )
                                    .join(', ')}`
                                : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </>
              )}
            </div>
          );
        })}

        {canEdit && (
          <div className="draft-actions">
            <button
              type="submit"
              className="primary"
              disabled={saving}
            >
              {saving
                ? 'Saving…'
                : draft.schedule
                  ? 'Save draft changes'
                  : 'Create draft'}
            </button>
          </div>
        )}

        {!canEdit && (
          <p
            className="alert"
            role="status"
          >
            This draft is currently{' '}
            <strong>{workflowStatus}</strong> and
            cannot be edited here.
          </p>
        )}
      </form>
    </section>
  );
}