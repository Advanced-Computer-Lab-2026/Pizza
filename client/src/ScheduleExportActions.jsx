import { useState } from 'react';
import { canExportSchedule, downloadSchedule, printSchedule } from './scheduleExport';
import ActionButton from './ui/ActionButton';
import { showToast } from './ui/feedback';

export default function ScheduleExportActions({ role, data }) {
  const [error, setError] = useState('');
  if (!canExportSchedule(role, data)) return null;

  function download() {
    setError('');
    try {
      downloadSchedule(data);
      showToast('Your schedule download is ready.');
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    }
  }

  function print() {
    setError('');
    try {
      printSchedule(data, err => setError(err.message));
    } catch (err) {
      setError(err.message);
    }
  }

  return <div className="schedule-export-actions">
    <ActionButton type="button" className="secondary" onClick={download}>Download schedule (HTML)</ActionButton>
    <ActionButton type="button" className="primary" onClick={print}>Print / Save as PDF</ActionButton>
    <p className="muted">The download opens in your browser. To save a PDF, select Save as PDF in the print dialog.</p>
    {error && <p className="alert error" role="alert">{error}</p>}
  </div>;
}
