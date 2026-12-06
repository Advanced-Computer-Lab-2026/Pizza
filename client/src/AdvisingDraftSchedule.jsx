import './AdvisingWorkflow.css';
import './AdvisingDraftSchedule.css';
import AdvisingApprovalForms from './AdvisingApprovalForms';
import AdvisingSummary from './AdvisingSummary';
import AdvisingSlotPicker from './AdvisingSlotPicker';
import AiDraftOptimizer from './AiDraftOptimizer';
import ScheduleQualityAssessment from './ScheduleQualityAssessment';
import { slotFields, slotAvailability } from './slotAvailability';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { useLocalDraft } from './ui/useLocalDraft';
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

  return <section className="ads-card ads-card--emerald" aria-labelledby="draft-validation-heading">
    <header className="ads-card-head">
      <div>
        <h3 id="draft-validation-heading"><Icon name="check" size={17} />{canValidate ? 'Draft validation & review' : 'Schedule processing'}</h3>
        {canValidate && <p className="ads-card-sub">Check selections against academic rules and live seat counts before marking ready or processing.</p>}
      </div>
      {canValidate && <ActionButton type="button" className="secondary" disabled={Boolean(action) || disabled} loading={action === 'check'} onClick={() => run('check')}>
        Check draft for issues
      </ActionButton>}
    </header>
    <div role="status" aria-atomic="true">
      {result?.error && <p className="alert error">{result.error}</p>}
      {result?.issues?.length > 0 && <div className="alert error">
        <strong>{result.issues.length} {result.issues.length === 1 ? 'issue' : 'issues'} found</strong>
        <ul>{result.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
      </div>}
      {!result?.error && result?.issues?.length === 0 && <p className="alert">No validation issues found in the current selections.</p>}
    </div>
    <div className="ads-validation-actions">
      {canValidate && <div className="ads-action-row">
        <ActionButton type="button" className={canProcess ? 'secondary' : 'primary'} onClick={() => run('ready')}
          disabled={Boolean(action || blockedReason) || disabled} aria-describedby="draft-ready-help">
          {action === 'ready' ? 'Marking ready…' : 'Mark ready for student review'}
        </ActionButton>
        <p id="draft-ready-help">{blockedReason || 'Checks the saved draft and gives the student read-only access to it.'}</p>
      </div>}
      {canProcess && <div className="ads-action-row">
        <ActionButton type="button" className="primary" onClick={() => run('process')}
          disabled={Boolean(action || blockedReason) || disabled} aria-describedby="draft-process-help">
          {action === 'process' ? 'Processing…' : 'Process schedule'}
        </ActionButton>
        <p id="draft-process-help">{blockedReason || 'Finalizes the saved schedule once pending requests, approvals and payments are resolved.'}</p>
      </div>}
    </div>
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

  return <section className="ads-card ads-card--rot" aria-labelledby="reopen-schedule-heading">
    <header className="ads-card-head">
      <div>
        <h3 id="reopen-schedule-heading"><Icon name="refresh" size={17} />Reopen processed schedule</h3>
        <p className="ads-card-sub">Returns this schedule to Draft and hides it from the student until marked ready again.</p>
      </div>
    </header>
    <form className="advisor-form" onSubmit={submit}>
      <label>Reopening reason
        <textarea required rows={3} maxLength={2000} value={reason} disabled={disabled}
          placeholder="Explain why this processed schedule is being reopened..."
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
  draftOwner, role
}) {
  const [rules, setRules] = useState(null);
  const [bachelorSeason, setBachelorSeason] = useState('');
  const [rulesRevision, setRulesRevision] = useState(0);
  const [draft, setDraft] = useState(null);
  const [offerings, setOfferings] = useState([]);
  const [entries, setEntries] = useState([]);
  const [aiSelection, setAiSelection] = useState(null);
  const [timetableOpen, setTimetableOpen] = useState(false);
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
        setAiSelection(null);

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
  const editedAiOption = Boolean(aiSelection && (JSON.stringify(entries) !== JSON.stringify(aiSelection.entries) ||
    bachelorSeason !== aiSelection.bachelorSeason));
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
      const path = `/schedules/students/${encodeURIComponent(studentId)}/draft`;
      if (aiSelection) {
        const { runId, rank } = aiSelection;
        const body = { runId, rank,
          ...(editedAiOption && { edits: { courses: draftBody.courses, bachelorSeason: draftBody.bachelorSeason } }) };
        const action = editedAiOption ? 'apply-edited' : 'apply';
        const result = await api(`${path}/ai/${action}`, { method: 'POST', body, notify: false });
        setNotice(result.message);
        setLoading(true);
      } else {
        await api(path, { method: 'PUT', body: draftBody });
        setNotice('Advising draft saved successfully.');
      }

      localDraft.clear();
      setRevision(value => value + 1);
    } catch (err) {
      if (aiSelection && err.status === 404) {
        setAiSelection(null);
        setError('This AI option could not be applied. Your selections are still in the editor and can be saved as a manual draft.');
      } else {
        setError(err.message);
      }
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

  async function selectAiOption({ runId, option }) {
    if (aiSelection?.runId === runId && aiSelection.rank === option.rank && !editedAiOption) return true;
    const replacingEdits = aiSelection ? editedAiOption : hasUnsavedChanges;
    if (replacingEdits && !await askToConfirm('Load this option and replace your unsaved edits?', { title: 'Preview AI draft' })) return false;

    const nextEntries = option.courses.map(normalizeCourseEntry);
    function hasOfferings(published) {
      return nextEntries.every(entry => {
        const offering = published.get(entry.offering);
        return offering && slotFields.every(([field, type]) => !entry[field] ||
          offering.slots.some(slot => slot.type === type && slot.slotId === entry[field]));
      });
    }
    if (!hasOfferings(offeringMap)) {
      const latest = (await api(`/schedules/students/${encodeURIComponent(studentId)}/draft-options`)).offerings || [];
      setOfferings(latest);
      if (!hasOfferings(new Map(latest.map(offering => [idOf(offering._id), offering])))) {
        throw new Error('A course or group in this option is no longer available. Generate new options.');
      }
    }

    const savedSeason = draft.schedule?.bachelorSeason || '';
    setEntries(nextEntries);
    setBachelorSeason(savedSeason);
    setAiSelection({ runId, rank: option.rank, entries: nextEntries, bachelorSeason: savedSeason });
    setTimetableOpen(true);
    setError('');
    setNotice('');
    return true;
  }

  function revertChanges() {
    setEntries(savedEntries);
    setBachelorSeason(draft.schedule?.bachelorSeason || '');
    setAiSelection(null);
    setError('');
    showToast('Changes reverted to the last saved draft.');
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

  const selectedHours = entries.reduce((sum, entry) => sum + (offeringMap.get(entry.offering)?.course?.credits || 0), 0);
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
        <LoadingIndicator label="Loading advising draft" />
      </section>
    );
  }

  if (!draft) {
    return (
      <section aria-label="Advising draft schedule">
        {error && (
          <p className="alert error" role="alert">
            {error}
          </p>
        )}
      </section>
    );
  }

  const extraHours = rules ? (bachelorSeason ? selectedHours : Math.max(0, selectedHours - rules.allowed)) : 0;
  const remainingHours = rules ? Math.max(0, rules.allowed + rules.approvedHours - selectedHours) : 0;

  return (
    <section
      className="advising-draft-schedule ads-page"
      aria-label="Advising draft schedule"
    >
      <header className="ads-hero">
        <div className="ads-hero-copy">
          <div className="ads-hero-pills">
            {student?.studentId && <span className="ads-pill ads-pill--gold">{student.studentId}</span>}
            {term?.termCode && <span className="ads-pill ads-pill--glass">{term.termCode}</span>}
            <span className="ads-pill ads-pill--glass">
              {student?.major || 'Major not recorded'} · Sem {student?.currentSemester ?? '—'}
            </span>
            <span className="ads-pill ads-pill--status">{workflowStatus}</span>
          </div>
          <h2>{student?.fullName || student?.user?.fullName || 'Advising Draft Schedule'}</h2>
        </div>

        <div className="ads-hero-actions">
          <ActionButton
            type="button"
            className="secondary ads-hero-btn"
            onClick={refresh}
            disabled={loading || saving}
          >
            <Icon name="refresh" size={14} />Refresh
          </ActionButton>
        </div>
      </header>

      {rules && <div className="ads-kpi-grid" role="list" aria-label="Credit hour summary">
        <div className="ads-kpi-card ads-kpi-card--schwarz">
          <span className="ads-kpi-icon"><Icon name="book" size={20} /></span>
          <div>
            <strong>{selectedHours} hrs</strong>
            <span>Selected Hours</span>
          </div>
        </div>
        <div className="ads-kpi-card ads-kpi-card--gold">
          <span className="ads-kpi-icon"><Icon name="calendar" size={20} /></span>
          <div>
            <strong>{rules.allowed} hrs</strong>
            <span>Allowed Hours</span>
          </div>
        </div>
        <div className="ads-kpi-card ads-kpi-card--rot">
          <span className="ads-kpi-icon"><Icon name="clock" size={20} /></span>
          <div>
            <strong>{extraHours} / {rules.approvedHours}</strong>
            <span>Extra / Approved</span>
          </div>
        </div>
        <div className="ads-kpi-card ads-kpi-card--emerald">
          <span className="ads-kpi-icon"><Icon name="check" size={20} /></span>
          <div>
            <strong>{remainingHours} hrs</strong>
            <span>Remaining Hours</span>
          </div>
        </div>
      </div>}

      {error && <p className="alert error" role="alert">{error}</p>}
      {notice && <p className="alert" role="status">{notice}</p>}

      {clashes.length > 0 && <section className="alert error" role="status" aria-label="Scheduling conflicts">
        <strong>Scheduling conflicts</strong>
        <p>Choose different meeting groups before saving.</p>
        <ul>{clashes.map(clash => <li key={clash}>{clash}</li>)}</ul>
      </section>}

      <AdvisingSummary key={`${revision}:${rulesRevision}`} studentId={studentId} />

      <details className="ads-details">
        <summary><Icon name="user" size={16} />Student information and saved version</summary>
        <dl className="ads-info-grid">
          <div><dt>Student ID</dt><dd>{student?.studentId || '—'}</dd></div>
          <div><dt>Major</dt><dd>{student?.major || '—'}</dd></div>
          <div><dt>Current semester</dt><dd>{student?.currentSemester ?? '—'}</dd></div>
          <div><dt>Academic standing</dt><dd>{student?.academicStanding || '—'}</dd></div>
          <div><dt>Assigned advisor</dt><dd>{student?.assignedAdvisor?.fullName || 'Not assigned'}</dd></div>
          <div><dt>Draft status</dt><dd>{workflowStatus}</dd></div>
          <div><dt>Draft version</dt><dd>{draft.schedule?.version ?? 'New draft'}</dd></div>
          <div><dt>Last updated</dt><dd>{formatDate(draft.schedule?.updatedAt)}</dd></div>
          {draft.schedule?.reopenReason && <div><dt>Latest reopening reason</dt><dd>{draft.schedule.reopenReason}</dd></div>}
        </dl>
      </details>

      {draft.schedule?.requiresReviewAfterReopen && <p className="alert info" role="status">
        This reopened draft is hidden from the student. Mark it ready for student review before processing it again.
      </p>}

      <section className="ads-card ads-card--gold advising-preferences">
        <header className="ads-card-head">
          <div>
            <h3><Icon name="filter" size={17} />Submitted scheduling preferences</h3>
            <p className="ads-card-sub">Latest submission: {formatDate(draft.preferences?.lastUpdatedAt)}</p>
          </div>
        </header>

        {!sortedPreferences.length && !draft.preferences?.note ? (
          <p className="empty">This student submitted no scheduling preferences. A schedule may still be created.</p>
        ) : (
          <div className="ads-pref-list">
            {sortedPreferences.map((preference, index) => (
              <div key={preference._id || `${preference.type}-${index}`} className="ads-pref-chip">
                <span className="ads-pref-prio">#{preference.priority ?? 1}</span>
                <span>{preferenceText(preference)}</span>
              </div>
            ))}
          </div>
        )}
        {draft.preferences?.note && <p className="ads-card-sub">{draft.preferences.note}</p>}
      </section>

      {rules && <section className="ads-card ads-card--rot">
        <header className="ads-card-head">
          <div>
            <h3><Icon name="shield" size={17} />Mandatory courses first</h3>
            <p className="ads-card-sub">Failed and unattended courses consume the allowance unless an approved removal applies.</p>
          </div>
        </header>
        {!rules.mandatoryCourses.length && <p className="muted">No mandatory courses remain.</p>}
        {rules.mandatoryCourses.length > 0 && <div className="ads-mandatory-list">
          {rules.mandatoryCourses.map(c => {
            const offering = offerings.find(o => o.course._id === c._id);
            const selected = entries.some(e => e.course === c._id);
            return <div className={`ads-mandatory-row${selected ? ' is-selected' : ''}`} key={c._id}>
              <div className="ads-course-meta">
                <span className="ads-code-chip">{c.courseCode}</span>
                <strong>{c.title}</strong>
                <span className="ads-credit-chip">{c.credits} hrs</span>
              </div>
              <ActionButton
                type="button"
                className={selected ? 'secondary' : 'primary'}
                disabled={!canEdit || saving || selected || !offering}
                title={!offering && c.offeringSeason && c.offeringSeason !== term?.season ? `${c.courseCode} is offered in ${c.offeringSeason}; the current term is ${term?.season}.` : undefined}
                onClick={() => setEntries(previous => [...previous, { ...emptyEntry(), course: c._id, offering: offering._id }])}
              >
                {selected ? 'Selected' : offering ? 'Select mandatory course' : c.offeringSeason && c.offeringSeason !== term?.season ? `Offered in ${c.offeringSeason}` : 'No eligible published offering'}
              </ActionButton>
            </div>;
          })}
        </div>}
        {!!mandatoryBlockers.length && <div className="mandatory-course-blockers" role="status">
          <strong>Select mandatory courses before adding other courses.</strong>
          <ul>{mandatoryBlockers.map(({ course, offered }) => <li key={course._id}><strong>{course.courseCode}:</strong> {offered ? 'Select this course using “Select mandatory course”.' : course.offeringSeason && course.offeringSeason !== term?.season ? `Offered in ${course.offeringSeason}, while the current term is ${term?.season}. A Coordinator must approve an eligible removal before you can add other courses.` : 'No eligible published offering is available in this term. Resolve the offering eligibility or obtain an approved removal before adding other courses.'}</li>)}</ul>
          {mandatoryBlockers.some(blocker => !blocker.offered) && <p className="muted">Advisors can submit an eligible request under “Request academic approval → Request mandatory-course removal”.</p>}
        </div>}
      </section>}

      {rules && <details className="ads-details">
        <summary><Icon name="book" size={16} />Eligible non-mandatory courses ({offerings.filter(o => !rules.mandatory.includes(o.course._id)).length})</summary>
        <p className="ads-card-sub">{missingMandatory.length ? 'Visible in the selector below, enabled once mandatory courses are selected or removed.' : 'Mandatory-first satisfied — these courses can be added to the draft.'}</p>
        {offerings.some(o => !rules.mandatory.includes(o.course._id)) ? (
          <ul className="ads-eligible-chips" role="list">
            {offerings.filter(o => !rules.mandatory.includes(o.course._id)).map(o => (
              <li key={o._id}>
                <span className="ads-code-chip">{o.course.courseCode}</span>
                <strong>{o.course.title}</strong>
                <span className="ads-credit-chip">{o.course.credits} cr</span>
                {missingMandatory.length > 0 && <span className="mandatory-wait-label">· Select mandatory first</span>}
              </li>
            ))}
          </ul>
        ) : <p className="muted">No eligible non-mandatory courses are published for this student.</p>}
      </details>}

      {canEdit && rules && role === 'Advisor' && <AdvisingApprovalForms studentId={studentId} rules={rules} offerings={offerings} onChanged={() => { setRulesRevision(r => r + 1); api(`/schedules/students/${studentId}/advising-summary`).then(setRules).catch(err => setError(err.message)); }} />}

      <AiDraftOptimizer key={`${term?._id}:${draft.schedule?.version ?? 'new'}:${revision}`}
        studentId={studentId} termId={term?._id} version={draft.schedule?.version} canEdit={canEdit} saving={saving}
        selection={aiSelection} edited={editedAiOption} schedule={schedulePreview(entries, offerings)}
        hasCourses={entries.some(entry => entry.offering)} timetableOpen={timetableOpen} onTimetableToggle={setTimetableOpen}
        onSelect={selectAiOption} onError={onError} />

      <form className="ads-card ads-card--schwarz" onSubmit={saveDraft}>
        {rules && <div className="ads-bachelor-box">
          <div>
            <h4>
              <Icon name="book" size={16} />Bachelor project
              <span className={`ads-pill ${rules.bachelorEligible ? 'ads-pill--emerald' : 'ads-pill--status'}`}>
                {rules.bachelorEligible ? 'Eligible' : 'Not eligible'}
              </span>
            </h4>
            <p className="ads-card-sub">{rules.bachelorEligible
              ? 'Up to two core courses and two humanities may accompany the project (requires extra-hours approval).'
              : 'The student does not meet bachelor-project eligibility requirements.'}</p>
          </div>
          <label>Season{' '}
            <select value={bachelorSeason} disabled={!canEdit || saving} onChange={event => setBachelorSeason(event.target.value)}>
              <option value="">Not selected</option>
              <option value="Winter" disabled={!rules.bachelorEligible}>Winter</option>
              <option value="Spring" disabled={!rules.bachelorEligible}>Spring</option>
            </select>
          </label>
        </div>}

        <header className="ads-card-head">
          <div>
            <h3 id="draft-courses-heading" tabIndex={-1}><Icon name="calendar" size={17} />Draft courses</h3>
            <p className="ads-card-sub">Choose published offerings and assign lecture, tutorial, and lab groups.</p>
          </div>
          {canEdit && (
            <ActionButton type="button" className="primary" icon="plus" onClick={addCourse} disabled={saving}>
              Add course
            </ActionButton>
          )}
        </header>

        <div className="slot-availability-actions">
          <p className="muted">Seat counts reflect live availability and are reserved on save.</p>
          <ActionButton type="button" className="secondary" disabled={saving || availabilityLoading} loading={availabilityLoading} onClick={refreshAvailability}>
            Refresh seat availability
          </ActionButton>
        </div>
        {availabilityMessage && <p className={`alert ${availabilityMessage.error ? 'error' : 'info'}`} role={availabilityMessage.error ? 'alert' : 'status'}>{availabilityMessage.text}</p>}
        {!!unavailableSelections.length && <p className="alert error" role="alert">{unavailableSelections.join(' ')} Choose another group or remove that component before saving.</p>}
        {!entries.length && <p className="empty">No courses have been added to this draft yet.</p>}

        <div className="ads-course-list">
          {entries.map((entry, index) => {
            const selectedOffering = offeringMap.get(String(entry.offering));
            const isMandatory = Boolean(rules?.mandatory.includes(entry.course));
            return (
              <div key={`${index}-${entry.offering}`} className={`ads-course-card${isMandatory ? ' is-mandatory' : ''}`}>
                <div className="ads-course-card-head">
                  <div className="ads-course-badge-group">
                    <span className="ads-course-num">Course {index + 1}</span>
                    {isMandatory && <span className="ads-mandatory-tag">Mandatory</span>}
                  </div>
                  {canEdit && (
                    <ActionButton
                      type="button"
                      className="secondary"
                      onClick={() => removeCourse(index)}
                      disabled={saving || isMandatory}
                      title={isMandatory ? 'Mandatory courses require approved removal' : undefined}
                    >
                      Remove
                    </ActionButton>
                  )}
                </div>

                <label>
                  Course / Offering
                  <select
                    value={entry.offering}
                    onChange={event => changeOffering(index, event.target.value)}
                    disabled={!canEdit || saving || isMandatory}
                    required
                  >
                    <option value="">Select a published offering</option>
                    {entry.offering && !selectedOffering && <option value={entry.offering} disabled>
                      {draft.schedule?.courses.find(saved => idOf(saved.offering) === entry.offering)?.course?.courseCode || 'Saved offering'} — unavailable
                    </option>}
                    {offerings.filter(o => o._id === entry.offering || !entries.some(e => e.offering === o._id)).map(offering => (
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
        </div>

        {canEdit && (
          <div className="ads-save-bar">
            {hasUnsavedChanges || aiSelection ? <span className="draft-unsaved" role="status">Unsaved changes</span> : <span className="muted">All changes saved</span>}
            <div className="ads-save-actions">
              <ActionButton type="button" className="secondary" disabled={saving || (!hasUnsavedChanges && !aiSelection)} onClick={revertChanges}>Cancel changes</ActionButton>
              <ActionButton
                type="submit"
                className="primary"
                disabled={saving || availabilityLoading || Boolean(clashes.length || unavailableSelections.length) || (!hasUnsavedChanges && !aiSelection && Boolean(draft.schedule))}
                title={unavailableSelections.length ? 'Resolve unavailable group selections before saving' : clashes.length ? 'Resolve scheduling conflicts before saving' : !hasUnsavedChanges && !aiSelection && draft.schedule ? 'No changes to save' : undefined}
              >
                {saving ? 'Saving…' : aiSelection ? editedAiOption ? 'Save edited draft' : `Apply option ${aiSelection.rank} to draft`
                  : draft.schedule ? 'Save draft changes' : 'Create draft'}
              </ActionButton>
            </div>
          </div>
        )}

        {!canEdit && (
          <p className="alert" role="status">
            {draft.schedule?.status === 'Processed' ? <>This schedule is <strong>Processed</strong>. The student can view and download it in Weekly Schedule.</>
              : readyForReview ? <>This schedule is <strong>Ready for Student Review</strong>. The student can view it in Weekly Schedule.</>
              : deadlinePassed ? 'The advising deadline has passed. Slot assignments are closed for this term.'
              : <>This draft is currently <strong>{workflowStatus}</strong> and cannot be edited here.</>}
          </p>
        )}
      </form>

      {draft.schedule && (role === 'Coordinator' ||
        (role === 'Advisor' && idOf(student.assignedAdvisor) === String(draftOwner))) &&
        <ScheduleQualityAssessment key={`quality-${draft.schedule._id}-${draft.schedule.version}`}
          className="ads-card ads-card--emerald" path={`/quality-assessments/advising/${encodeURIComponent(draft.schedule._id)}`}
          body={{ expectedVersion: draft.schedule.version }} onError={onError} disabled={saving || availabilityLoading}
          blockedReason={draft.schedule.status === 'Processed' ? 'This schedule is processed. Recorded assessments remain available in history.'
            : hasUnsavedChanges || aiSelection ? 'Save your draft changes before generating an assessment.' : ''} />}

      {(canValidate || canProcess) && <DraftValidation key={JSON.stringify([revision, rulesRevision, availabilityLoading, draftBody])}
        studentId={studentId} body={draftBody} disabled={saving || availabilityLoading} onError={onError}
        canValidate={canValidate} canProcess={canProcess}
        blockedReason={!draft.schedule || hasUnsavedChanges || aiSelection ? 'Save your draft changes before continuing.' : ''}
        onScheduleAction={updateSavedSchedule} />}
      {draft.schedule?.canReopen && <ReopenScheduleForm key={draft.schedule.version}
        disabled={saving} onScheduleAction={updateSavedSchedule} onError={onError} />}
    </section>
  );
}
