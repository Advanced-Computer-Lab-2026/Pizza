import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import { useLocalDraft } from './ui/useLocalDraft';
import { showToast } from './ui/feedback';
import Icon from './ui/Icon';
import './SchedulingPreferences.css';

const preferenceTypes = [
  { value: 'PreferredDay', label: 'Preferred Day', tone: 'positive' },
  { value: 'AvoidedDay', label: 'Avoided Day', tone: 'avoid' },
  { value: 'PreferredTimeRange', label: 'Preferred Time Range', tone: 'positive' },
  { value: 'AvoidedTimeRange', label: 'Avoided Time Range', tone: 'avoid' },
  { value: 'PreferredGroup', label: 'Preferred Group', tone: 'group' },
  { value: 'DesiredDayOff', label: 'Desired Day Off', tone: 'dayoff' }
];

const days = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday'
];

function createEmptyPreference() {
  return {
    type: 'PreferredDay',
    day: 'Monday',
    startTime: '',
    endTime: '',
    groupNumber: '',
    priority: 1
  };
}

function typeInfo(type) {
  return preferenceTypes.find(item => item.value === type) || { label: type, tone: 'positive' };
}

function requiresDay(type) {
  return [
    'PreferredDay',
    'AvoidedDay',
    'DesiredDayOff'
  ].includes(type);
}

function needsTime(type) {
  return [
    'PreferredTimeRange',
    'AvoidedTimeRange'
  ].includes(type);
}

function showsDay(type) {
  return requiresDay(type) || needsTime(type);
}

function needsGroup(type) {
  return type === 'PreferredGroup';
}

function invalidPreference(item) {
  if (!Number.isInteger(Number(item.priority)) || Number(item.priority) < 1) return 'Choose a positive whole-number priority.';
  if (requiresDay(item.type) && !item.day) return 'Choose a day for this preference.';
  if (needsTime(item.type) && (!item.startTime || !item.endTime || item.startTime >= item.endTime)) return 'Set a time range with an end later than its start.';
  if (needsGroup(item.type) && (!Number.isInteger(Number(item.groupNumber)) || Number(item.groupNumber) < 1)) return 'Choose a positive whole-number group.';
  return '';
}

export default function SchedulingPreferences({ onError, draftOwner }) {
  const [term, setTerm] = useState(null);
  const localDraft = useLocalDraft(`${draftOwner}:preferences:${term?._id || term?.termCode || 'current'}`);
  const [preferences, setPreferences] = useState([]);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState({ preferences: [], note: '' });
  const [newPreference, setNewPreference] = useState(createEmptyPreference());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    let active = true;
    api('/scheduling-preferences').then(data => {
      if (!active) return;
      const loadedPreferences = data.schedulingPreferences?.preferences || [];
      const loadedNote = data.schedulingPreferences?.note || '';
      setTerm(data.term || null);
      setPreferences(loadedPreferences);
      setNote(loadedNote);
      setSaved({ preferences: loadedPreferences, note: loadedNote });
    }).catch(err => { if (active) onError(err); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [onError]);

  function updateNewPreference(field, value) {
    setNewPreference(current => ({
      ...current,
      [field]: value
    }));
  }

  function addPreference() {
    setLocalError('');

    if (requiresDay(newPreference.type) && !newPreference.day) {
      setLocalError('Please select a day.');
      return;
    }

    if (needsTime(newPreference.type)) {
      if (!newPreference.startTime || !newPreference.endTime) {
        setLocalError('Please enter both start and end times.');
        return;
      }
      if (newPreference.startTime >= newPreference.endTime) {
        setLocalError('End time must be later than start time.');
        return;
      }
    }

    if (needsGroup(newPreference.type)) {
      const group = Number(newPreference.groupNumber);
      if (!Number.isInteger(group) || group <= 0) {
        setLocalError('Group number must be a positive integer.');
        return;
      }
    }

    if (!Number.isInteger(Number(newPreference.priority)) || Number(newPreference.priority) <= 0) {
      setLocalError('Priority must be a positive integer.');
      return;
    }

    const item = {
      type: newPreference.type,
      priority: Number(newPreference.priority)
    };
    if (showsDay(newPreference.type) && newPreference.day) item.day = newPreference.day;
    if (needsTime(newPreference.type)) {
      item.startTime = newPreference.startTime;
      item.endTime = newPreference.endTime;
    }
    if (needsGroup(newPreference.type)) item.groupNumber = Number(newPreference.groupNumber);

    setPreferences(current => [...current, item]);
    setNewPreference(createEmptyPreference());
    showToast('Preference added. Save to keep it.', { tone: 'success' });
  }

  function updatePreference(index, field, value) {
    setPreferences(current =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        return {
          ...item,
          [field]: field === 'priority' || field === 'groupNumber' ? Number(value) : value
        };
      })
    );
  }

  function removePreference(index) {
    setPreferences(current => current.filter((_, itemIndex) => itemIndex !== index));
  }

  async function savePreferences(event) {
    event.preventDefault();
    setSaving(true);
    setLocalError('');

    try {
      const cleanPreferences = preferences.map(item => {
        const clean = {
          type: item.type,
          priority: Number(item.priority)
        };
        if (showsDay(item.type) && item.day) clean.day = item.day;
        if (needsTime(item.type)) {
          clean.startTime = item.startTime;
          clean.endTime = item.endTime;
        }
        if (needsGroup(item.type)) clean.groupNumber = Number(item.groupNumber);
        return clean;
      });

      const data = await api('/scheduling-preferences', {
        method: 'PUT',
        body: { preferences: cleanPreferences, note }
      });

      setTerm(data.term || term);
      const savedPreferences = data.schedulingPreferences?.preferences || cleanPreferences;
      const savedNote = data.schedulingPreferences?.note || note;
      setPreferences(savedPreferences);
      setNote(savedNote);
      setSaved({ preferences: savedPreferences, note: savedNote });
      localDraft.clear();
      showToast(data.message || 'Scheduling preferences saved successfully.', { tone: 'success' });
    } catch (err) {
      onError(err);
    } finally {
      setSaving(false);
    }
  }

  const deadline = term?.advisingDeadline ? new Date(term.advisingDeadline) : null;
  const deadlinePassed = deadline ? new Date() >= deadline : false;
  const hasUnsavedChanges = note !== saved.note || JSON.stringify(preferences) !== JSON.stringify(saved.preferences);
  const newPreferenceReason = invalidPreference(newPreference);
  const savedPreferenceReason = preferences.map(invalidPreference).find(Boolean) || '';

  if (loading) {
    return <LoadingIndicator label="Loading scheduling preferences" />;
  }

  return (
    <section className="pref-modern" aria-label="Scheduling preferences">
      {(term || deadline) && <div className="pref-meta-strip">
        {term && <span className="pref-meta-pill pref-meta-pill--gold">
          <Icon name="calendar" size={13} />{term.termCode}
        </span>}
        {deadline && <span className={`pref-meta-pill ${deadlinePassed ? 'pref-meta-pill--danger' : 'pref-meta-pill--dark'}`}>
          <Icon name="clock" size={13} />{deadlinePassed ? 'Deadline passed: ' : 'Deadline: '}{deadline.toLocaleString()}
        </span>}
        <span className="pref-meta-pill pref-meta-pill--count">
          {preferences.length} {preferences.length === 1 ? 'preference' : 'preferences'}
        </span>
      </div>}

      {deadlinePassed && <p className="alert error">
        The advising deadline has passed. You can no longer submit or update your scheduling preferences.
      </p>}
      {localError && <p className="alert error" role="alert">{localError}</p>}

      <div className="pref-builder-panel">
        <div className="pref-section-head">
          <h3><Icon name="plus" size={16} />Add a preference</h3>
        </div>

        <div className="pref-builder-grid">
          <label htmlFor="preference-type">Preference type
            <select id="preference-type" value={newPreference.type} disabled={saving || deadlinePassed}
              onChange={e => updateNewPreference('type', e.target.value)}>
              {preferenceTypes.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>

          {showsDay(newPreference.type) && <label htmlFor="preference-day">Day
            <select id="preference-day" value={newPreference.day} disabled={saving || deadlinePassed}
              onChange={e => updateNewPreference('day', e.target.value)}>
              <option value="">{needsTime(newPreference.type) ? 'Any day' : 'Choose a day'}</option>
              {days.map(day => <option key={day} value={day}>{day}</option>)}
            </select>
          </label>}

          {needsTime(newPreference.type) && <>
            <label htmlFor="preference-start">Start time
              <input id="preference-start" type="time" value={newPreference.startTime} disabled={saving || deadlinePassed}
                onChange={e => updateNewPreference('startTime', e.target.value)} />
            </label>
            <label htmlFor="preference-end">End time
              <input id="preference-end" type="time" value={newPreference.endTime} disabled={saving || deadlinePassed}
                onChange={e => updateNewPreference('endTime', e.target.value)} />
            </label>
          </>}

          {needsGroup(newPreference.type) && <label htmlFor="preference-group">Group number
            <input id="preference-group" type="number" min="1" value={newPreference.groupNumber} disabled={saving || deadlinePassed}
              onChange={e => updateNewPreference('groupNumber', e.target.value)} />
          </label>}

          <label htmlFor="preference-priority">Priority
            <input id="preference-priority" type="number" min="1" value={newPreference.priority} disabled={saving || deadlinePassed}
              onChange={e => updateNewPreference('priority', e.target.value)} />
          </label>

          <div className="pref-add-wrap">
            <ActionButton type="button" className="primary" disabled={saving || deadlinePassed || Boolean(newPreferenceReason)}
              title={deadlinePassed ? 'The advising deadline has passed' : newPreferenceReason || undefined}
              aria-describedby="new-preference-reason" onClick={addPreference}>
              <Icon name="plus" size={15} />Add
            </ActionButton>
          </div>
        </div>
        {newPreferenceReason && <p className="pref-hint" role="status" id="new-preference-reason">{newPreferenceReason}</p>}
      </div>

      <form onSubmit={savePreferences} className="pref-saved-panel">
        <div className="pref-section-head">
          <h3><Icon name="filter" size={16} />Your preferences</h3>
          {hasUnsavedChanges && <span className="pref-unsaved-pill" role="status">Unsaved changes</span>}
        </div>

        {!preferences.length ? (
          <p className="empty">No preferences added yet. Add preferred days, times, groups or days off above.</p>
        ) : (
          <div className="pref-list">
            {preferences.map((item, index) => {
              const info = typeInfo(item.type);
              return <div className="pref-item-card" data-tone={info.tone} key={index} style={{ '--pref-i': index }}>
                <div className="pref-item-top">
                  <span className="pref-priority-badge">#{item.priority || 1}</span>
                  <span className="pref-tone-pill" data-tone={info.tone}>{info.label}</span>
                  <ActionButton type="button" className="secondary danger pref-remove-btn" disabled={saving || deadlinePassed}
                    title={deadlinePassed ? 'The advising deadline has passed' : 'Remove preference'}
                    onClick={() => removePreference(index)}>
                    <Icon name="trash" size={14} />Remove
                  </ActionButton>
                </div>

                <div className="pref-item-grid">
                  <label htmlFor={`preference-${index}-type`}>Type
                    <select id={`preference-${index}-type`} value={item.type} disabled={saving || deadlinePassed}
                      onChange={e => updatePreference(index, 'type', e.target.value)}>
                      {preferenceTypes.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>

                  {showsDay(item.type) && <label htmlFor={`preference-${index}-day`}>Day
                    <select id={`preference-${index}-day`} value={item.day || ''} disabled={saving || deadlinePassed}
                      onChange={e => updatePreference(index, 'day', e.target.value)}>
                      <option value="">{needsTime(item.type) ? 'Any day' : 'Choose a day'}</option>
                      {days.map(day => <option key={day} value={day}>{day}</option>)}
                    </select>
                  </label>}

                  {needsTime(item.type) && <>
                    <label htmlFor={`preference-${index}-start`}>Start
                      <input id={`preference-${index}-start`} type="time" value={item.startTime || ''} disabled={saving || deadlinePassed}
                        onChange={e => updatePreference(index, 'startTime', e.target.value)} />
                    </label>
                    <label htmlFor={`preference-${index}-end`}>End
                      <input id={`preference-${index}-end`} type="time" value={item.endTime || ''} disabled={saving || deadlinePassed}
                        onChange={e => updatePreference(index, 'endTime', e.target.value)} />
                    </label>
                  </>}

                  {needsGroup(item.type) && <label htmlFor={`preference-${index}-group`}>Group
                    <input id={`preference-${index}-group`} type="number" min="1" value={item.groupNumber || ''} disabled={saving || deadlinePassed}
                      onChange={e => updatePreference(index, 'groupNumber', e.target.value)} />
                  </label>}

                  <label htmlFor={`preference-${index}-priority`}>Priority
                    <input id={`preference-${index}-priority`} type="number" min="1" value={item.priority || 1} disabled={saving || deadlinePassed}
                      onChange={e => updatePreference(index, 'priority', e.target.value)} />
                  </label>
                </div>
              </div>;
            })}
          </div>
        )}

        <div className="pref-note-box">
          <label htmlFor="preference-note">Optional note
            <textarea id="preference-note" rows="4" maxLength="1000" value={note} disabled={saving || deadlinePassed}
              onChange={e => setNote(e.target.value)}
              placeholder="Add any additional scheduling information you want your advisor to know." />
          </label>
        </div>

        <div className="pref-actions-bar">
          <ActionButton type="submit" className="primary"
            disabled={saving || deadlinePassed || !hasUnsavedChanges || Boolean(savedPreferenceReason)}
            title={deadlinePassed ? 'The advising deadline has passed' : savedPreferenceReason || (!hasUnsavedChanges ? 'No changes to save' : undefined)}>
            <Icon name="save" size={15} />{saving ? 'Saving…' : 'Save preferences'}
          </ActionButton>
          <ActionButton type="button" className="secondary" disabled={saving || !hasUnsavedChanges}
            title={!hasUnsavedChanges ? 'No changes to discard' : undefined}
            onClick={() => {
              setPreferences(saved.preferences);
              setNote(saved.note);
              setLocalError('');
              showToast('Changes reverted to the last saved preferences.');
            }}>
            Cancel changes
          </ActionButton>
        </div>
        {savedPreferenceReason && <p className="pref-hint" role="status">{savedPreferenceReason}</p>}
      </form>
    </section>
  );
}
