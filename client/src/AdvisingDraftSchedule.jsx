import ActionButton from './ui/ActionButton';
import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import DraftBar from './ui/DraftBar';
import { useLocalDraft } from './ui/useLocalDraft';
import WeeklyCalendar from './WeeklyCalendar';
import { schedulePreview } from './schedulePreview';
import { scheduleConflicts } from './scheduleConflicts';
import { askToConfirm, showToast } from './ui/feedback';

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
  onBack,
  draftOwner
}) {
  const [draft, setDraft] = useState(null);
  const [offerings, setOfferings] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(Boolean(studentId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  const localDraft = useLocalDraft(`${draftOwner}:advising:${studentId}:${draft?.term?._id || draft?.term?.termCode || 'current'}`);
  const requestKey = `${studentId}:${revision}`;

  useEffect(() => {
    if (!studentId) return;

    let active = true;

    Promise.all([
      api(`/schedules/students/${encodeURIComponent(studentId)}/draft`),
      api(`/schedules/students/${encodeURIComponent(studentId)}/draft-options`)
    ])
      .then(([draftData, optionsData]) => {
        if (!active) return;

        setDraft(draftData);
        setOfferings(optionsData.offerings || []);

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
  const clashes = scheduleConflicts(entries, offerings);
  const savedEntries = (draft?.schedule?.courses || []).map(normalizeCourseEntry);
  const hasUnsavedChanges = JSON.stringify(entries) !== JSON.stringify(savedEntries);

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

    if (clashes.length) {
      showToast('Resolve the overlapping meetings before saving this draft.', 'error');
      return;
    }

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

      localDraft.clear();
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

  async function refresh() {
    if (hasUnsavedChanges && !await askToConfirm('Discard unsaved draft changes and reload the latest saved version?', { title: 'Reload draft' })) return;
    setError('');
    setNotice('');
    setLoading(true);
    setRevision(value => value + 1);
  }

  async function returnToList() {
    if (hasUnsavedChanges && !await askToConfirm('Return to the student list and discard unsaved draft changes?', { title: 'Leave draft' })) return;
    onBack?.();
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
          <ActionButton
            type="button"
            className="secondary"
            onClick={onBack}
          >
            ← Back
          </ActionButton>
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
          <ActionButton
            type="button"
            className="secondary"
            onClick={onBack}
          >
            ← Back
          </ActionButton>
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
            <ActionButton
              type="button"
              className="secondary"
              onClick={returnToList}
              disabled={saving}
            >
              ← Return to student list
            </ActionButton>
          )}

          <ActionButton
            type="button"
            className="secondary"
            onClick={refresh}
            disabled={loading || saving}
          >
            Refresh
          </ActionButton>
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

      {clashes.length > 0 && <section className="alert error" role="status" aria-label="Scheduling conflicts">
        <strong>Scheduling conflicts</strong>
        <p>Choose different meeting groups before saving.</p>
        <ul>{clashes.map(clash => <li key={clash}>{clash}</li>)}</ul>
      </section>}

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

      {canEdit && <DraftBar controller={localDraft} value={entries} onRestore={setEntries} disabled={saving}/>}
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
            <ActionButton
              type="button"
              className="secondary"
              onClick={addCourse}
              disabled={saving}
            >
              + Add course
            </ActionButton>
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
                  <ActionButton
                    type="button"
                    className="secondary"
                    onClick={() =>
                      removeCourse(index)
                    }
                    disabled={saving}
                  >
                    Remove
                  </ActionButton>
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

        {entries.some(entry => entry.offering) && <details className="schedule-preview"><summary>Preview weekly timetable</summary><p className="muted">Preview of selected groups. Save the advising draft to apply your changes.</p><WeeklyCalendar schedule={schedulePreview(entries, offerings)}/></details>}
        {canEdit && (
          <div className="draft-actions">
            {hasUnsavedChanges && <span className="draft-unsaved" role="status">Unsaved changes</span>}
            <ActionButton type="button" className="secondary" disabled={saving || !hasUnsavedChanges} title={!hasUnsavedChanges ? 'No unsaved changes to discard' : undefined} onClick={() => { setEntries(savedEntries); setError(''); showToast('Changes reverted to the last saved draft.'); }}>Cancel changes</ActionButton>
            <ActionButton
              type="submit"
              className="primary"
              disabled={saving || Boolean(clashes.length) || (!hasUnsavedChanges && Boolean(draft.schedule))}
              title={clashes.length ? 'Resolve scheduling conflicts before saving' : !hasUnsavedChanges && draft.schedule ? 'No changes to save' : undefined}
            >
              {saving
                ? 'Saving…'
                : draft.schedule
                  ? 'Save draft changes'
                  : 'Create draft'}
            </ActionButton>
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
