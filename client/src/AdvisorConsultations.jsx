
import { useEffect, useState } from 'react';
import { api } from './api';

const dateLabel = value => new Date(value).toLocaleString();

export default function AdvisorConsultations() {
  const [filter, setFilter] = useState('upcoming');
  const [appointments, setAppointments] = useState([]);
  const [selected, setSelected] = useState(null);
  const [preparation, setPreparation] = useState(null);
  const [outcome, setOutcome] = useState('Completed');
  const [privateNotes, setPrivateNotes] = useState('');
  const [publishedSummary, setPublishedSummary] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function loadAppointments(nextFilter = filter) {
    setLoading(true);
    setError('');

    try {
      const result = await api(
        `/appointments/advisor?filter=${nextFilter}`,
        { readOnly: true }
      );

      setAppointments(result.appointments || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function openAppointment(appointment) {
    setSelected(appointment);
    setPreparation(null);
    setError('');
    setPrivateNotes('');
    setPublishedSummary('');
    setOutcome('Completed');

    try {
      const result = await api(
        `/appointments/${appointment.id}/preparation`,
        { readOnly: true }
      );

      setPreparation(result);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAppointments('upcoming');
  }, []);

  async function saveOutcome(event) {
    event.preventDefault();

    if (!selected) return;

    setSaving(true);
    setError('');

    try {
      await api(`/appointments/${selected.id}/outcome`, {
        method: 'PATCH',
        body: {
          outcome,
          privateNotes,
          publishedSummary
        }
      });

      setSelected(null);
      setPreparation(null);

      await loadAppointments(filter);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="workspace-section">
      <div className="section-heading">
        <div>
          <h2>Advisor appointments</h2>
          <p>
            Review consultations, prepare for meetings, and record outcomes.
          </p>
        </div>
      </div>

      {/* Appointment filters */}
      <div style={{ display: 'flex', gap: 8, margin: '16px 0' }}>
        {['upcoming', 'past', 'all'].map(value => (
          <button
            key={value}
            type="button"
            className={filter === value ? 'primary' : 'secondary'}
            onClick={() => {
              setFilter(value);
              loadAppointments(value);
            }}
          >
            {value[0].toUpperCase() + value.slice(1)}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {/* Appointments list */}
      {loading ? (
        <p>Loading appointments…</p>
      ) : appointments.length === 0 ? (
        <p>No appointments found.</p>
      ) : (
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Date</th>
                <th>Purpose</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>

            <tbody>
              {appointments.map(item => (
                <tr key={item.id}>
                  <td>
                    {item.student?.name}
                    <br />
                    <small>{item.student?.studentId}</small>
                  </td>

                  <td>{dateLabel(item.startAt)}</td>
                  <td>{item.purpose}</td>
                  <td>{item.status}</td>

                  <td>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => openAppointment(item)}
                    >
                      View preparation
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Consultation preparation modal */}
      {selected && (
        <div className="modal-backdrop" role="presentation">
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="consultation-title"
            style={{
              maxWidth: 760,
              width: '95%',
              maxHeight: '90vh',
              overflow: 'auto'
            }}
          >
            <div className="section-heading">
              <h2 id="consultation-title">
                Consultation preparation
              </h2>

              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setSelected(null);
                  setPreparation(null);
                  setError('');
                }}
              >
                Close
              </button>
            </div>

            {!preparation ? (
              <p>Loading student information…</p>
            ) : (
              <>
                {/* Student information */}
                <h3>
                  {preparation.student.name}
                  {' · '}
                  {preparation.student.studentId}
                </h3>

                <p>
                  {preparation.student.major || 'Major not available'}
                  {' · '}
                  Semester {preparation.student.currentSemester ?? '—'}
                </p>

                {/* Preparation information */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))',
                    gap: 12
                  }}
                >
                  <article>
                    <strong>Advising status</strong>
                    <p>
                      {preparation.preparation.advisingStatus}
                    </p>
                  </article>

                  <article>
                    <strong>Blocking step</strong>
                    <p>
                      {preparation.preparation.blockingStep || 'None recorded'}
                    </p>
                  </article>

                  <article>
                    <strong>Cumulative GPA</strong>
                    <p>
                      {preparation.preparation.gpa ?? 'Not available'}
                    </p>
                  </article>

                  <article>
                    <strong>Total hours completed</strong>
                    <p>
                      {preparation.preparation.totalHoursCompleted ?? 'Not available'}
                    </p>
                  </article>

                  <article>
                    <strong>Pending requests</strong>
                    <p>
                      {preparation.preparation.pendingRequests?.length ?? 0}
                    </p>
                  </article>

                  <article>
                    <strong>Meeting purpose</strong>
                    <p>
                      {preparation.preparation.meetingPurpose}
                    </p>
                  </article>
                </div>

                {/* Pending requests */}
                <h4>Pending requests</h4>

                {preparation.preparation.pendingRequests?.length > 0 ? (
                  <ul>
                    {preparation.preparation.pendingRequests.map(
                      (request, i) => (
                        <li key={`${request.type}-${i}`}>
                          {request.type}
                          {' · '}
                          {request.submittedAt
                            ? dateLabel(request.submittedAt)
                            : 'Date unavailable'}
                        </li>
                      )
                    )}
                  </ul>
                ) : (
                  <p>No pending requests.</p>
                )}

                {/* Record consultation outcome */}
                {selected.status === 'Booked' && (
                  <form
                    onSubmit={saveOutcome}
                    className="form-stack"
                  >
                    <h4>Record consultation outcome</h4>

                    <label>
                      Outcome

                      <select
                        value={outcome}
                        onChange={event => setOutcome(event.target.value)}
                      >
                        <option value="Completed">Completed</option>
                        <option value="NoShow">NoShow</option>
                      </select>
                    </label>

                    <label>
                      Private Advisor notes

                      <textarea
                        value={privateNotes}
                        onChange={event => setPrivateNotes(event.target.value)}
                        maxLength={10000}
                        rows={4}
                        placeholder="Only Advisors can access these notes."
                      />
                    </label>

                    <label>
                      Published summary for student

                      <textarea
                        value={publishedSummary}
                        onChange={event => setPublishedSummary(event.target.value)}
                        maxLength={5000}
                        rows={4}
                        placeholder="Leave blank if there is no student-visible summary."
                      />
                    </label>

                    <button type="submit" disabled={saving}>
                      {saving
                        ? 'Saving…'
                        : 'Save consultation outcome'}
                    </button>
                  </form>
                )}

                {/* Already recorded outcome */}
                {selected.status !== 'Booked' && (
                  <p>
                    This appointment already has a recorded outcome:
                    {' '}
                    {selected.status}.
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
