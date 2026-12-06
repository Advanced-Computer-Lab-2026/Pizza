
import { useEffect, useState } from 'react';
import { api } from './api';

export default function StudentConsultationHistory() {
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    api('/appointments/history', { readOnly: true })
      .then(result => {
        if (active) {
          setAppointments(result.appointments || []);
        }
      })
      .catch(err => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="workspace-section">
      <div className="section-heading">
        <div>
          <h2>Consultation history</h2>
          <p>
            Your previous advising appointments and summaries shared by your Advisor.
          </p>
        </div>
      </div>

      {error && <p role="alert" className="form-error">{error}</p>}

      {loading ? (
        <p>Loading consultation history…</p>
      ) : appointments.length === 0 ? (
        <p>You do not have any consultation history yet.</p>
      ) : (
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Advisor</th>
                <th>Purpose</th>
                <th>Outcome</th>
                <th>Published summary</th>
              </tr>
            </thead>

            <tbody>
              {appointments.map(item => (
                <tr key={item.id}>
                  <td>{new Date(item.startAt).toLocaleString()}</td>
                  <td>{item.advisor}</td>
                  <td>{item.purpose}</td>
                  <td>{item.status}</td>
                  <td>
                    {item.publishedSummary || 'No summary published.'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
