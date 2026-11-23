import './AdvisingWorkflow.css';
import AdvisingApprovalForms from './AdvisingApprovalForms';
import AdvisingSummary from './AdvisingSummary';
import AdvisingSlotPicker from './AdvisingSlotPicker';
import { slotFields, slotAvailability } from './slotAvailability';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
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

function DraftValidation({ studentId, body, disabled, canValidate, canProcess, blockedReason, onScheduleAction, onError }) {
  const [action, setAction] = useState(null);
  const [result, setResult] = useState(null);

  async function run(nextAction) {
    if (nextAction === 'process' && !await askToConfirm(
      'Finalize this saved schedule? The student will be able to download it, and new slot-change submissions will close.',
      { title: 'Process advising schedule' }
    )) return;
    setAction(nextAction);
    setResult(null);
    try {
      if (nextAction === 'check') setResult(await api(`/schedules/students/${encodeURIComponent(studentId)}/draft/validate`, { method: 'POST', body, readOnly: true }));
      else await onScheduleAction(nextAction);
    } catch (error) {
      setResult({ error: error.message, issues: error.errors });
      if (error.status === 401) onError?.(error);
    } finally {
      setAction(null);
    }
  }

  return <section className="profile-card" aria-labelledby="draft-validation-heading">
    <div className="schedule-heading">
      <div>
        <h3 id="draft-validation-heading">{canValidate ? 'Draft validation' : 'Schedule processing'}</h3>
        {canValidate && <p className="muted">Check the current selections for issues before processing. The check includes unsaved changes and uses current academic rules and seat counts.</p>}
      </div>
      {canValidate && <ActionButton type="button" className="secondary" disabled={Boolean(action) || disabled} loading={action === 'check'} onClick={() => run('check')}>
        Check draft for issues
      </ActionButton>}
    </div>
    <div role="status" aria-atomic="true">
      {result?.error && <p className="alert error">{result.error}</p>}
      {result?.issues?.length > 0 && <div className="alert error">
        <strong>{result.issues.length} {result.issues.length === 1 ? 'issue' : 'issues'} found</strong>
        <ul>{result.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
      </div>}
      {!result?.error && result?.issues?.length === 0 && <p className="alert">No validation issues found in the current selections.</p>}
    </div>
    {canValidate && <div className="draft-actions">
      <ActionButton type="button" className={canProcess ? 'secondary' : 'primary'} onClick={() => run('ready')}
        disabled={Boolean(action || blockedReason) || disabled} aria-describedby="draft-ready-help">
        {action === 'ready' ? 'Marking ready…' : 'Mark ready for student review'}
      </ActionButton>
      <p className="muted" id="draft-ready-help">{blockedReason || 'Checks the saved draft and gives the student read-only access to it in Weekly Schedule.'}</p>
    </div>}
    {canProcess && <div className="draft-actions">
      <ActionButton type="button" className="primary" onClick={() => run('process')}
        disabled={Boolean(action || blockedReason) || disabled} aria-describedby="draft-process-help">
        {action === 'process' ? 'Processing…' : 'Process schedule'}
      </ActionButton>
      <p className="muted" id="draft-process-help">{blockedReason || 'Checks the saved schedule and finalizes it once pending requests, approvals and payments are resolved.'}</p>
    </div>}
  </section>;
}

function ReopenScheduleForm({ disabled, onScheduleAction, onError }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (disabled || !reason.trim()) return;
    setError('');
    try {
      await onScheduleAction('reopen', { reason: reason.trim() });
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError?.(err);
    }
  }

  return <section className="profile-card" aria-labelledby="reopen-schedule-heading">
    <h3 id="reopen-schedule-heading">Reopen processed schedule</h3>
    <p className="muted">Reopening returns this schedule to Draft and hides it from the student until you mark it ready for student review again.</p>
    <form className="advisor-form" onSubmit={submit}>
      <label>Reopening reason
        <textarea required rows={3} maxLength={2000} value={reason} disabled={disabled}
          onChange={event => setReason(event.target.value)} />
      </label>
      {error && <p className="alert error" role="alert">{error}</p>}
      <div className="draft-actions">
        <ActionButton type="submit" className="primary" disabled={disabled || !reason.trim()}>
          {disabled ? 'Reopening…' : 'Reopen schedule'}
        </ActionButton>
      </div>
    </form>
  </section>;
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
  draftOwner, role
}) {
  const [rules, setRules] = useState(null);
  const [bachelorSeason, setBachelorSeason] = useState('');
  const [rulesRevision, setRulesRevision] = useState(0);
  const [draft, setDraft] = useState(null);
  const [offerings, setOfferings] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(Boolean(studentId));
  const [saving, setSaving] = useState(false);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityMessage, setAvailabilityMessage] = useState(null);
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
      api(`/schedules/students/${encodeURIComponent(studentId)}/draft-options`),
      api(`/schedules/students/${encodeURIComponent(studentId)}/advising-summary`)
    ])
      .then(([draftData, optionsData, summary]) => {
        if (!active) return;

        setDraft(draftData);
        setRules(summary);
        setBachelorSeason(draftData.schedule?.bachelorSeason || '');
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
  const hasUnsavedChanges = JSON.stringify(entries) !== JSON.stringify(savedEntries) || bachelorSeason !== (draft?.schedule?.bachelorSeason || '');
  const draftBody = {
    bachelorSeason: bachelorSeason || null,
    expectedVersion: draft?.schedule?.version,
    courses: entries.map(entry => ({
      course: entry.course,
      offering: entry.offering,
      ...Object.fromEntries(slotFields.filter(([field]) => entry[field]).map(([field]) => [field, entry[field]]))
    }))
  };
  const unavailableSelections = entries.flatMap(entry => slotFields.flatMap(([field, type]) => {
    const offering = offeringMap.get(entry.offering);
    const slot = offering?.slots.find(slot => slot.slotId === entry[field]);
    if (!slot) return [];
    const saved = savedEntries.find(saved => saved.offering === entry.offering);
    const state = slotAvailability(slot, saved?.[field]);
    return (!state.known || state.full) && !state.reserved ? [`${offering.course.courseCode}: ${type.toLowerCase()} group ${slot.groupNumber} is unavailable.`] : [];
  }));

  async function refreshAvailability() {
    setAvailabilityLoading(true); setAvailabilityMessage(null);
    try {
      const data = await api(`/schedules/students/${encodeURIComponent(studentId)}/draft-options`);
      setOfferings(data.offerings || []);
      setAvailabilityMessage({ text: 'Latest seat availability loaded. Your unsaved choices were kept.' });
    } catch (err) {
      setAvailabilityMessage({ text: err.message, error: true });
      if (err.status === 401) onError?.(err);
    } finally { setAvailabilityLoading(false); }
  }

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
    if (/bachelor.*project/i.test(offeringMap.get(entries[index].offering)?.course?.title || '')) setBachelorSeason('');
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
    if (unavailableSelections.length) { setError(unavailableSelections.join(' ')); return; }

    setSaving(true);
    setError('');
    setNotice('');

    try {
      await api(
        `/schedules/students/${encodeURIComponent(studentId)}/draft`,
        {
          method: 'PUT',
          body: draftBody
        }
      );

      localDraft.clear();
      setNotice('Advising draft saved successfully.');

      setRevision(value => value + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 409) await refreshAvailability();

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

  async function updateSavedSchedule(action, fields) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { message } = await api(`/schedules/students/${encodeURIComponent(studentId)}/draft/${action}`, {
        method: 'POST', body: { scheduleId: draft.schedule._id, expectedVersion: draft.schedule.version, ...fields }
      });
      setNotice(message);
      setLoading(true);
      setRevision(value => value + 1);
    } finally {
      setSaving(false);
    }
  }

  async function returnToList() {
    if (hasUnsavedChanges && !await askToConfirm('Return to the student list and discard unsaved draft changes?', { title: 'Leave draft' })) return;
    onBack?.();
  }

  const selectedHours = entries.reduce((sum, entry) => sum + (offeringMap.get(entry.offering)?.course?.credits || 0), 0);
  const hasProject = entries.some(e => /bachelor.*project/i.test(offeringMap.get(e.offering)?.course?.title || ''));
  const missingMandatory = rules?.mandatory.filter(id => !entries.some(e => e.course === id)) || [];
  const mandatoryBlockers = missingMandatory.map(id => {
    const course = rules.mandatoryCourses.find(course => course._id === id) || { _id: id, courseCode: id };
    const offered = offerings.some(offering => offering.course._id === id);
    return { course, offered };
  });
  const readyForReview = draft?.schedule?.status === 'ReadyForReview';
  const workflowStatus = readyForReview ? 'Ready for Student Review'
    : rules?.workflowStatus || draft?.schedule?.status || 'Not Started';

  const deadlinePassed = Boolean(draft?.term?.advisingDeadline && new Date() > new Date(draft.term.advisingDeadline));
  const canValidate = ['Advisor', 'Coordinator'].includes(role) &&
    (!draft?.schedule || ['Draft', 'Reopened'].includes(draft?.schedule?.status));
  const canProcess = Boolean(draft?.schedule?.canProcess);
  const canEdit = canValidate && !deadlinePassed;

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

        <LoadingIndicator label="Loading advising draft" />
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

      <AdvisingSummary key={`${revision}:${rulesRevision}`} studentId={studentId}/>
      <details className="profile-card advising-student-information">
        <summary>Student information and saved version</summary>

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
          {draft.schedule?.reopenReason && <div>
            <dt>Latest reopening reason</dt>
            <dd>{draft.schedule.reopenReason}</dd>
          </div>}
        </dl>
      </details>

      {draft.schedule?.requiresReviewAfterReopen && <p className="alert info" role="status">
        This reopened draft is hidden from the student. Mark it ready for student review before processing it again.
      </p>}

      <section className="profile-card advising-preferences">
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

      {rules && <section className="profile-card"><h3>Mandatory courses first</h3>
        <p className="muted">Failed and unattended courses consume the allowance. An approved removal is required to omit them. Missing timetable groups may be completed later.</p>
        {!rules.mandatoryCourses.length && <p>No mandatory courses remain.</p>}
        {rules.mandatoryCourses.map(c => { const offering = offerings.find(o => o.course._id === c._id); const selected = entries.some(e => e.course === c._id); return <div className="preference-row" key={c._id}><span>{c.courseCode} · {c.title} · {c.credits} hours</span><ActionButton type="button" className="secondary" disabled={!canEdit || saving || selected || !offering} title={!offering && c.offeringSeason && c.offeringSeason !== term?.season ? `${c.courseCode} is offered in ${c.offeringSeason}; the current term is ${term?.season}.` : undefined} onClick={() => setEntries(previous => [...previous, { ...emptyEntry(), course: c._id, offering: offering._id }])}>{selected ? 'Selected' : offering ? 'Select mandatory course' : c.offeringSeason && c.offeringSeason !== term?.season ? `Offered in ${c.offeringSeason}` : 'No eligible published offering'}</ActionButton></div>; })}
        {!!mandatoryBlockers.length && <div className="mandatory-course-blockers" role="status">
          <strong>Select mandatory courses before adding other courses.</strong>
          <p>Select every mandatory course below, or obtain an approved mandatory-course removal. Publication alone does not override the mandatory-first rule.</p>
          <ul>{mandatoryBlockers.map(({ course, offered }) => <li key={course._id}><strong>{course.courseCode}:</strong> {offered ? 'Select this course using “Select mandatory course”.' : course.offeringSeason && course.offeringSeason !== term?.season ? `Offered in ${course.offeringSeason}, while the current term is ${term?.season}. A Coordinator must approve an eligible removal before you can add other courses.` : 'No eligible published offering is available in this term. Resolve the offering eligibility or obtain an approved removal before adding other courses.'}</li>)}</ul>
          {mandatoryBlockers.some(blocker => !blocker.offered) && <p className="muted">Advisors can submit an eligible request under “Request academic approval → Request mandatory-course removal”. Coordinators review it in Advising requests. Pending requests do not remove the requirement.</p>}
        </div>}
      </section>}
      {rules && <details className="profile-card advising-student-information">
        <summary>Eligible non-mandatory courses</summary>
        <p className="muted">Published courses the student is academically eligible to take. {missingMandatory.length ? 'They remain visible in the Course / Offering selector, but are disabled until mandatory courses are selected or their removal is approved.' : 'The mandatory-first step is satisfied, so these courses can be selected in the draft.'}</p>
        <ul>{offerings.filter(o => !rules.mandatory.includes(o.course._id) &&
          (!/bachelor.*project/i.test(o.course.title) || rules.bachelorEligible)).map(o =>
          <li key={o._id}>{o.course.courseCode} · {o.course.title} · {o.course.credits} credit hours{missingMandatory.length > 0 && <span className="mandatory-wait-label"> · Select mandatory courses first</span>}</li>)}</ul>
        {!offerings.some(o => !rules.mandatory.includes(o.course._id) && (!/bachelor.*project/i.test(o.course.title) || rules.bachelorEligible)) &&
          <p>No eligible non-mandatory courses are published for this student.</p>}
      </details>}
      {canEdit && rules && role === 'Advisor' && <AdvisingApprovalForms studentId={studentId} rules={rules} offerings={offerings} onChanged={() => { setRulesRevision(r => r + 1); api(`/schedules/students/${studentId}/advising-summary`).then(setRules).catch(err => setError(err.message)); }}/>}
      {canEdit && <DraftBar controller={localDraft} value={{ entries, bachelorSeason }} onRestore={value => { setEntries(Array.isArray(value) ? value : value.entries); setBachelorSeason(value.bachelorSeason || ''); }} disabled={saving}/>}
      <form
        className="profile-card"
        onSubmit={saveDraft}
      >
        <div className="schedule-heading">
          <div>
            <h3>Draft courses</h3>
            {rules && <p role="status">Selected: <strong>{selectedHours}</strong> · Allowed: <strong>{rules.allowed}</strong> · Extra: <strong>{hasProject ? entries.reduce((n, e) => n + (/bachelor.*project/i.test(offeringMap.get(e.offering)?.course?.title || '') ? 0 : offeringMap.get(e.offering)?.course?.credits || 0), 0) : Math.max(0, selectedHours - rules.allowed)}</strong> · Approved extra: <strong>{rules.approvedHours}</strong> · Remaining: <strong>{Math.max(0, rules.allowed + rules.approvedHours - selectedHours)}</strong> hours</p>}
            {hasProject && <label>Bachelor project season<select required disabled={!canEdit || saving} value={bachelorSeason} onChange={e => setBachelorSeason(e.target.value)}><option value="">Select season</option><option>Winter</option><option>Spring</option></select><span className="muted">At most two core courses and two humanities; all companion courses require extra-hours approval.</span></label>}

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

        <div className="slot-availability-actions"><p className="muted">Seat counts are live availability, not a reservation until you save. Full and overlapping groups cannot be newly selected.</p><ActionButton type="button" className="secondary" disabled={saving || availabilityLoading} loading={availabilityLoading} onClick={refreshAvailability}>Refresh seat availability</ActionButton></div>
        {availabilityMessage && <p className={`alert ${availabilityMessage.error ? 'error' : 'info'}`} role={availabilityMessage.error ? 'alert' : 'status'}>{availabilityMessage.text}</p>}
        {!!unavailableSelections.length && <p className="alert error" role="alert">{unavailableSelections.join(' ')} Choose another group or remove that component before saving.</p>}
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
                    disabled={saving || rules?.mandatory.includes(entry.course)}
                    title={rules?.mandatory.includes(entry.course) ? 'Mandatory courses require approved removal' : undefined}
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
                  disabled={!canEdit || saving || rules?.mandatory.includes(entry.course)}
                  required
                >
                  <option value="">
                    Select a published offering
                  </option>
                  {entry.offering && !selectedOffering && <option value={entry.offering} disabled>
                    {draft.schedule?.courses.find(saved => idOf(saved.offering) === entry.offering)?.course?.courseCode || 'Saved offering'} — unavailable
                  </option>}

                  {offerings.filter(o => o._id === entry.offering || (!entries.some(e => e.offering === o._id) && (!/bachelor.*project/i.test(o.course.title) || rules?.bachelorEligible))).map(offering => (
                    <option
                      key={idOf(offering._id)}
                      value={idOf(offering._id)}
                      disabled={offering._id !== entry.offering && missingMandatory.length > 0 && !rules.mandatory.includes(offering.course._id)}
                    >
                      {courseOptionLabel(offering)}{offering._id !== entry.offering && missingMandatory.length > 0 && !rules.mandatory.includes(offering.course._id) ? ' — select mandatory courses first' : ''}
                    </option>
                  ))}
                </select>
              </label>

              {selectedOffering && slotFields.map(([field, type]) => <AdvisingSlotPicker key={field}
                offering={selectedOffering} type={type} field={field} value={entry[field]}
                savedSlotId={savedEntries.find(saved => saved.offering === entry.offering)?.[field] || ''}
                entries={entries} offerings={offerings} entryIndex={index} disabled={!canEdit || saving || availabilityLoading}
                onChange={value => updateEntry(index, { [field]: value })} />)}
            </div>
          );
        })}

        {entries.some(entry => entry.offering) && <details className="schedule-preview"><summary>Preview weekly timetable</summary><p className="muted">Preview of selected groups. Save the advising draft to apply your changes.</p><WeeklyCalendar schedule={schedulePreview(entries, offerings)}/></details>}
        {canEdit && (
          <div className="draft-actions">
            {hasUnsavedChanges && <span className="draft-unsaved" role="status">Unsaved changes</span>}
            <ActionButton type="button" className="secondary" disabled={saving || !hasUnsavedChanges} title={!hasUnsavedChanges ? 'No unsaved changes to discard' : undefined} onClick={() => { setEntries(savedEntries); setBachelorSeason(draft.schedule?.bachelorSeason || ''); setError(''); showToast('Changes reverted to the last saved draft.'); }}>Cancel changes</ActionButton>
            <ActionButton
              type="submit"
              className="primary"
              disabled={saving || availabilityLoading || Boolean(clashes.length || unavailableSelections.length) || (!hasUnsavedChanges && Boolean(draft.schedule))}
              title={unavailableSelections.length ? 'Resolve unavailable group selections before saving' : clashes.length ? 'Resolve scheduling conflicts before saving' : !hasUnsavedChanges && draft.schedule ? 'No changes to save' : undefined}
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
            {draft.schedule?.status === 'Processed' ? <>This schedule is <strong>Processed</strong>. The student can view and download it in Weekly Schedule.</>
              : readyForReview ? <>This schedule is <strong>Ready for Student Review</strong>. The student can view it in Weekly Schedule.</>
              : deadlinePassed ? 'The advising deadline has passed. Slot assignments are closed for this term.'
              : <>This draft is currently <strong>{workflowStatus}</strong> and cannot be edited here.</>}
          </p>
        )}
      </form>
      {(canValidate || canProcess) && <DraftValidation key={JSON.stringify([revision, rulesRevision, availabilityLoading, draftBody])}
        studentId={studentId} body={draftBody} disabled={saving || availabilityLoading} onError={onError}
        canValidate={canValidate} canProcess={canProcess}
        blockedReason={!draft.schedule || hasUnsavedChanges ? 'Save your draft changes before continuing.' : ''}
        onScheduleAction={updateSavedSchedule} />}
      {draft.schedule?.canReopen && <ReopenScheduleForm key={draft.schedule.version}
        disabled={saving} onScheduleAction={updateSavedSchedule} onError={onError} />}
    </section>
  );
}
