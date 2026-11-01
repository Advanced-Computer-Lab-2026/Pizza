import ActionButton from './ui/ActionButton';
import { useEffect, useState } from 'react';
import { api, apiDownload, saveFile } from './api';

const sittingNames = { Regular: 'Regular results', FirstMakeup: 'First-makeup results', SecondMakeup: 'Second-makeup results' };
const resultNames = { Passed: 'Passed', Failed: 'Failed', Unattended: 'Unattended' };

// REQ 55: select an attended academic year and view its transcript. `path` is the student's
// academic-history endpoint (their own, or a selected advising student's).
export default function Transcript({ path, onError }) {
  const [years, setYears] = useState(null);
  const [year, setYear] = useState('');
  const [result, setResult] = useState(null);
  const [download, setDownload] = useState({ year: null, busy: false, error: '' });

  useEffect(() => {
    let active = true;
    api(path + '/transcripts').then(data => {
      if (!active) return;
      setYears({ list: data.years, error: '' });
      setYear(data.years.length ? String(data.years[0]) : '');
    }).catch(err => {
      if (!active) return;
      setYears({ list: [], error: err.message });
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [path, onError]);

  useEffect(() => {
    if (!year) return;
    let active = true;
    api(`${path}/transcripts/${encodeURIComponent(year)}`).then(data => active && setResult({ year, data, error: '' })).catch(err => {
      if (!active) return;
      setResult({ year, data: null, error: err.message });
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [path, year, onError]);

  const loading = Boolean(year) && result?.year !== year;
  const data = loading ? null : result?.data;

  // REQ 56: download the transcript currently displayed (its student and academic year) as a PDF.
  async function downloadPdf() {
    const shown = data.year;
    setDownload({ year: shown, busy: true, error: '' });
    try {
      saveFile(await apiDownload(`${path}/transcripts/${shown}/pdf`,
        { type: 'application/pdf', filename: `transcript-${data.student.studentId}-${shown}.pdf` }));
      setDownload({ year: shown, busy: false, error: '' });
    } catch (err) {
      setDownload({ year: shown, busy: false, error: err.message });
      if (err.status === 401) onError(err);
    }
  }
  return <section className="academic-history-section transcript" aria-labelledby="transcript-heading" aria-busy={!years || loading}>
    <h3 id="transcript-heading">Transcript</h3>
    {!years && <p role="status">Loading attended academic years…</p>}
    {years?.error && <p className="alert error" role="alert">{years.error}</p>}
    {years && !years.error && !years.list.length && <p className="muted">No attended academic years: no graded results have been recorded yet.</p>}
    {years?.list.length > 0 && <>
      <div className="transcript-controls">
        <label className="transcript-year">Academic year
          <select value={year} disabled={loading || download.busy} onChange={event => setYear(event.target.value)}>
            {years.list.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        {data && <ActionButton type="button" className="secondary" disabled={download.busy} onClick={downloadPdf}>
          {download.busy ? 'Preparing PDF…' : `Download ${data.year} transcript (PDF)`}</ActionButton>}
      </div>
      {data && download.busy && <p className="muted" role="status">Preparing the {data.year} transcript PDF…</p>}
      {data && download.error && download.year === data.year &&
        <p className="alert error" role="alert">The PDF could not be downloaded: {download.error}</p>}
      {loading && <p role="status">Loading the {year} transcript…</p>}
      {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
      {data && <div aria-live="polite">
        <p className="muted">{data.student.fullName || 'Student'} · {data.student.studentId} · {data.student.major || 'Major not recorded'} · Academic year {data.year}</p>
        {data.terms.map(term => <section key={term.term.termCode + term.term.season} className="transcript-term"
          aria-label={`${term.term.season} ${term.term.year}`}>
          <h4>{term.term.season} {term.term.year} <span className="muted">({term.term.termCode})</span></h4>
          {term.sittings.map(sitting => <div key={sitting.attemptType} className="academic-history-scroll" tabIndex={0}
            role="region" aria-label={`${term.term.season} ${term.term.year} ${sittingNames[sitting.attemptType] || sitting.attemptType}`}>
            <table><caption>{sittingNames[sitting.attemptType] || sitting.attemptType}</caption>
              <thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col">Credit hours</th>
                <th scope="col">Grade</th><th scope="col">Result</th></tr></thead>
              <tbody>{sitting.results.map((item, index) => <tr key={item.id || index}>
                <td>{item.courseCode || 'Unavailable'}</td><td>{item.title || 'Course details unavailable'}</td>
                <td>{item.creditHours ?? 'Unavailable'}</td><td className="grade">{item.grade || 'Not recorded'}</td>
                <td className={'result-' + String(item.resultStatus).toLowerCase()}>{resultNames[item.resultStatus] || item.resultStatus}</td>
              </tr>)}</tbody>
            </table>
          </div>)}
          <p className="transcript-total">Credit hours earned in {term.term.season} {term.term.year}: <strong>{term.creditHoursEarned}</strong></p>
        </section>)}
      </div>}
    </>}
  </section>;
}
