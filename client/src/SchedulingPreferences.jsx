import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import DraftBar from './ui/DraftBar';
import { useLocalDraft } from './ui/useLocalDraft';
import { showToast } from './ui/feedback';
import Icon from './ui/Icon';
import './SchedulingPreferences.css';

const preferenceTypes = [
  { value: 'PreferredDay', label: 'Preferred Day' },
  { value: 'AvoidedDay', label: 'Avoided Day' },
  { value: 'PreferredTimeRange', label: 'Preferred Time Range' },
  { value: 'AvoidedTimeRange', label: 'Avoided Time Range' },
  { value: 'PreferredGroup', label: 'Preferred Group' },
  { value: 'DesiredDayOff', label: 'Desired Day Off' }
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

function typeLabel(type) {
  return preferenceTypes.find(item => item.value === type)?.label || type;
}

function needsDay(type) {
  return [
    'PreferredDay',
    'AvoidedDay',
    'PreferredTimeRange',
    'AvoidedTimeRange',
    'DesiredDayOff'
  ].includes(type);
}

function needsTime(type) {
  return [
    'PreferredTimeRange',
    'AvoidedTimeRange'
  ].includes(type);
}

function needsGroup(type) {
  return type === 'PreferredGroup';
}

function invalidPreference(item) {
  if (!Number.isInteger(Number(item.priority)) || Number(item.priority) < 1) return 'Choose a positive whole-number priority.';
  if (needsDay(item.type) && !item.day) return 'Choose a day for this preference.';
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
  const [message, setMessage] = useState('');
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
    setMessage('');

    if (needsDay(newPreference.type) && !newPreference.day) {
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

    if (needsDay(newPreference.type)) {
      item.day = newPreference.day;
    }

    if (needsTime(newPreference.type)) {
      item.startTime = newPreference.startTime;
      item.endTime = newPreference.endTime;
    }

    if (needsGroup(newPreference.type)) {
      item.groupNumber = Number(newPreference.groupNumber);
    }

    setPreferences(current => [...current, item]);
    setNewPreference(createEmptyPreference());
    showToast('Preference added to your draft. Save to keep it.');
  }

  function updatePreference(index, field, value) {
    setPreferences(current =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        const updated = {
          ...item,
          [field]: field === 'priority' || field === 'groupNumber'
            ? Number(value)
            : value
        };

        return updated;
      })
    );
  }

  function removePreference(index) {
    setPreferences(current =>
      current.filter((_, itemIndex) => itemIndex !== index)
    );
  }

  async function savePreferences(event) {
    event.preventDefault();

    setSaving(true);
    setLocalError('');
    setMessage('');

    try {
      const cleanPreferences = preferences.map(item => {
        const clean = {
          type: item.type,
          priority: Number(item.priority)
        };

        if (needsDay(item.type)) {
          clean.day = item.day;
        }

        if (needsTime(item.type)) {
          clean.startTime = item.startTime;
          clean.endTime = item.endTime;
        }

        if (needsGroup(item.type)) {
          clean.groupNumber = Number(item.groupNumber);
        }

        return clean;
      });

      const data = await api('/scheduling-preferences', {
        method: 'PUT',
        body: {
          preferences: cleanPreferences,
          note
        }
      });

      setTerm(data.term || term);
      const savedPreferences = data.schedulingPreferences?.preferences || cleanPreferences;
      const savedNote = data.schedulingPreferences?.note || note;
      setPreferences(savedPreferences);
      setNote(savedNote);
      setSaved({ preferences: savedPreferences, note: savedNote });
      localDraft.clear();
      setMessage(data.message || 'Scheduling preferences saved successfully.');
    } catch (err) {
      onError(err);
    } finally {
      setSaving(false);
    }
  }

  const deadline = term?.advisingDeadline
    ? new Date(term.advisingDeadline)
    : null;

  const deadlinePassed = deadline ? new Date() >= deadline : false;
  const hasUnsavedChanges = note !== saved.note || JSON.stringify(preferences) !== JSON.stringify(saved.preferences);
  const newPreferenceReason = invalidPreference(newPreference);
  const savedPreferenceReason = preferences.map(invalidPreference).find(Boolean) || '';

  if (loading) {
    return (
      <LoadingIndicator label="Loading scheduling preferences" variant="page" />
    );
  }

  return (
    <section className="scheduling-preferences">
      <div className="advisor-form preference-builder-card">
        <h2>Advising Scheduling Preferences</h2>

        {term && (
          <p className="muted">
            Current term: <strong>{term.termCode}</strong>
          </p>
        )}

        {deadline && (
          <p className="field-hint">
            Advising deadline:{' '}
            <strong>{deadline.toLocaleString()}</strong>
          </p>
        )}

        {deadlinePassed && (
          <p className="alert error">
            The advising deadline has passed. You can no longer submit or update
            your scheduling preferences.
          </p>
        )}

        {localError && (
          <p className="alert error" role="alert">
            {localError}
          </p>
        )}

        {message && (
          <p className="alert success" role="status">
            {message}
          </p>
        )}

        <div className="preference-builder">
          <h3>Add a Preference</h3>

          <div className="filters-grid">
            <div>
              <label htmlFor="preference-type">Preference Type</label>
              <select
                id="preference-type"
                value={newPreference.type}
                disabled={saving || deadlinePassed}
                onChange={e =>
                  updateNewPreference('type', e.target.value)
                }
              >
                {preferenceTypes.map(item => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            {needsDay(newPreference.type) && (
              <div>
                <label htmlFor="preference-day">Day</label>
                <select
                  id="preference-day"
                  value={newPreference.day}
                  disabled={saving || deadlinePassed}
                  onChange={e =>
                    updateNewPreference('day', e.target.value)
                  }
                >
                  {days.map(day => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {needsTime(newPreference.type) && (
              <>
                <div>
                  <label htmlFor="preference-start">Start Time</label>
                  <input
                    id="preference-start"
                    type="time"
                    value={newPreference.startTime}
                    disabled={saving || deadlinePassed}
                    onChange={e =>
                      updateNewPreference('startTime', e.target.value)
                    }
                  />
                </div>

                <div>
                  <label htmlFor="preference-end">End Time</label>
                  <input
                    id="preference-end"
                    type="time"
                    value={newPreference.endTime}
                    disabled={saving || deadlinePassed}
                    onChange={e =>
                      updateNewPreference('endTime', e.target.value)
                    }
                  />
                </div>
              </>
            )}

            {needsGroup(newPreference.type) && (
              <div>
                <label htmlFor="preference-group">Group Number</label>
                <input
                  id="preference-group"
                  type="number"
                  min="1"
                  value={newPreference.groupNumber}
                  disabled={saving || deadlinePassed}
                  onChange={e =>
                    updateNewPreference('groupNumber', e.target.value)
                  }
                />
              </div>
            )}

            <div>
              <label htmlFor="preference-priority">Priority</label>
              <input
                id="preference-priority"
                type="number"
                min="1"
                value={newPreference.priority}
                disabled={saving || deadlinePassed}
                onChange={e =>
                  updateNewPreference('priority', e.target.value)
                }
              />
            </div>
          </div>

          <ActionButton
            type="button"
            className="secondary"
            disabled={saving || deadlinePassed || Boolean(newPreferenceReason)}
            title={deadlinePassed ? 'The advising deadline has passed' : newPreferenceReason || undefined}
            aria-describedby="new-preference-reason"
            onClick={addPreference}
          >
            <Icon name="plus" /> Add Preference
          </ActionButton>
          {newPreferenceReason && <p className="field-hint" role="status" id="new-preference-reason">{newPreferenceReason}</p>}
        </div>
      </div>

      <DraftBar controller={localDraft} value={{ preferences, note }} onRestore={value => { setPreferences(value.preferences); setNote(value.note); }} disabled={saving || deadlinePassed}/>
      <form onSubmit={savePreferences} className="advisor-form preference-saved-card">
        <div className="list-heading">
          <div>
            <h2>Your Preferences</h2>
            <p className="muted">
              Preferences are ranked by priority and are requests, not guarantees.
            </p>
          </div>
        </div>

        {!preferences.length ? (
          <div className="empty">
            <h2>No preferences added</h2>
            <p>Add your preferred days, times, groups or days off above.</p>
          </div>
        ) : (
          <div>
            {preferences.map((item, index) => (
              <div className="preference-card" key={index}>
                <div className="preference-card-grid">
                  <div>
                    <label htmlFor={`preference-${index}-type`}>Type</label>
                    <select
                      id={`preference-${index}-type`}
                      value={item.type}
                      disabled={saving || deadlinePassed}
                      onChange={e =>
                        updatePreference(index, 'type', e.target.value)
                      }
                    >
                      {preferenceTypes.map(option => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {needsDay(item.type) && (
                    <div>
                      <label htmlFor={`preference-${index}-day`}>Day</label>
                      <select
                        id={`preference-${index}-day`}
                        value={item.day || 'Monday'}
                        disabled={saving || deadlinePassed}
                        onChange={e =>
                          updatePreference(index, 'day', e.target.value)
                        }
                      >
                        {days.map(day => (
                          <option key={day} value={day}>
                            {day}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {needsTime(item.type) && (
                    <>
                      <div>
                        <label htmlFor={`preference-${index}-start`}>Start</label>
                        <input
                          id={`preference-${index}-start`}
                          type="time"
                          value={item.startTime || ''}
                          disabled={saving || deadlinePassed}
                          onChange={e =>
                            updatePreference(index, 'startTime', e.target.value)
                          }
                        />
                      </div>

                      <div>
                        <label htmlFor={`preference-${index}-end`}>End</label>
                        <input
                          id={`preference-${index}-end`}
                          type="time"
                          value={item.endTime || ''}
                          disabled={saving || deadlinePassed}
                          onChange={e =>
                            updatePreference(index, 'endTime', e.target.value)
                          }
                        />
                      </div>
                    </>
                  )}

                  {needsGroup(item.type) && (
                    <div>
                      <label htmlFor={`preference-${index}-group`}>Group</label>
                      <input
                        id={`preference-${index}-group`}
                        type="number"
                        min="1"
                        value={item.groupNumber || ''}
                        disabled={saving || deadlinePassed}
                        onChange={e =>
                          updatePreference(index, 'groupNumber', e.target.value)
                        }
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor={`preference-${index}-priority`}>Priority</label>
                    <input
                      id={`preference-${index}-priority`}
                      type="number"
                      min="1"
                      value={item.priority || 1}
                      disabled={saving || deadlinePassed}
                      onChange={e =>
                        updatePreference(index, 'priority', e.target.value)
                      }
                    />
                  </div>

                  <ActionButton
                    type="button"
                    className="secondary"
                    disabled={saving || deadlinePassed}
                    title={deadlinePassed ? 'The advising deadline has passed' : undefined}
                    onClick={() => removePreference(index)}
                  >
                    Remove
                  </ActionButton>
                </div>

                <p className="field-hint preference-type-hint">
                  {typeLabel(item.type)}
                </p>
              </div>
            ))}
          </div>
        )}

        <div className="preference-note">
          <label htmlFor="preference-note">Optional Note</label>
          <textarea
            id="preference-note"
            rows="5"
            maxLength="1000"
            value={note}
            disabled={saving || deadlinePassed}
            onChange={e => setNote(e.target.value)}
            placeholder="Add any additional scheduling information you want your advisor to know."
          />
        </div>

        {hasUnsavedChanges && <span className="draft-unsaved" role="status">Unsaved changes</span>}
        <div className="preference-actions">
          <ActionButton
            type="submit"
            className="primary"
            disabled={saving || deadlinePassed || !hasUnsavedChanges || Boolean(savedPreferenceReason)}
            title={deadlinePassed ? 'The advising deadline has passed' : savedPreferenceReason || (!hasUnsavedChanges ? 'No changes to save' : undefined)}
          >
            <Icon name="save" /> {saving ? 'Saving…' : 'Save Scheduling Preferences'}
          </ActionButton>
          <ActionButton type="button" className="secondary" disabled={saving || !hasUnsavedChanges} title={!hasUnsavedChanges ? 'No changes to discard' : undefined} onClick={() => { setPreferences(saved.preferences); setNote(saved.note); setLocalError(''); setMessage(''); showToast('Changes reverted to the last saved preferences.'); }}>Cancel changes</ActionButton>
        </div>

        {savedPreferenceReason && <p className="field-hint" role="status">{savedPreferenceReason}</p>}
        <p className="field-hint rules-note">
          These preferences do not override mandatory courses, prerequisites,
          published offerings, capacity, timetable clashes, credit-hour limits,
          or approved extra-hour rules.
        </p>
      </form>
    </section>
  );
}
