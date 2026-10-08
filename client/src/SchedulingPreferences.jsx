import { useEffect, useState } from 'react';
import { api } from './api';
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

export default function SchedulingPreferences({ onError }) {
  const [term, setTerm] = useState(null);
  const [preferences, setPreferences] = useState([]);
  const [note, setNote] = useState('');
  const [newPreference, setNewPreference] = useState(createEmptyPreference());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    loadPreferences();
  }, []);

  async function loadPreferences() {
    setLoading(true);
    setLocalError('');
    setMessage('');

    try {
      const data = await api('/scheduling-preferences');

      setTerm(data.term || null);
      setPreferences(data.schedulingPreferences?.preferences || []);
      setNote(data.schedulingPreferences?.note || '');
    } catch (err) {
      onError(err);
    } finally {
      setLoading(false);
    }
  }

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
      setPreferences(data.schedulingPreferences?.preferences || cleanPreferences);
      setNote(data.schedulingPreferences?.note || note);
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

  if (loading) {
    return (
      <section className="empty">
        <h2>Loading scheduling preferences…</h2>
      </section>
    );
  }

  return (
    <section className="scheduling-preferences">
      <div className="advisor-form">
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

        <div style={{ marginTop: '1.5rem' }}>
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

          <button
            type="button"
            className="secondary"
            disabled={saving || deadlinePassed}
            onClick={addPreference}
          >
            Add Preference
          </button>
        </div>
      </div>

      <form onSubmit={savePreferences} className="advisor-form">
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
              <div
                key={index}
                style={{
                  border: '1px solid #e5e7eb',
                  borderRadius: '12px',
                  padding: '1rem',
                  marginBottom: '0.75rem'
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: '1rem',
                    alignItems: 'end'
                  }}
                >
                  <div>
                    <label>Type</label>
                    <select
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
                      <label>Day</label>
                      <select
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
                        <label>Start</label>
                        <input
                          type="time"
                          value={item.startTime || ''}
                          disabled={saving || deadlinePassed}
                          onChange={e =>
                            updatePreference(index, 'startTime', e.target.value)
                          }
                        />
                      </div>

                      <div>
                        <label>End</label>
                        <input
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
                      <label>Group</label>
                      <input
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
                    <label>Priority</label>
                    <input
                      type="number"
                      min="1"
                      value={item.priority || 1}
                      disabled={saving || deadlinePassed}
                      onChange={e =>
                        updatePreference(index, 'priority', e.target.value)
                      }
                    />
                  </div>

                  <button
                    type="button"
                    className="secondary"
                    disabled={saving || deadlinePassed}
                    onClick={() => removePreference(index)}
                  >
                    Remove
                  </button>
                </div>

                <p className="field-hint" style={{ marginTop: '0.75rem' }}>
                  {typeLabel(item.type)}
                </p>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: '1.5rem' }}>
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

        <button
          type="submit"
          className="primary"
          disabled={saving || deadlinePassed}
          style={{ marginTop: '1rem' }}
        >
          {saving ? 'Saving…' : 'Save Scheduling Preferences'}
        </button>

        <p className="field-hint" style={{ marginTop: '1rem' }}>
          These preferences do not override mandatory courses, prerequisites,
          published offerings, capacity, timetable clashes, credit-hour limits,
          or approved extra-hour rules.
        </p>
      </form>
    </section>
  );
}