import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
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
  return <section className="ah-section ah-section--gold transcript" aria-labelledby="transcript-heading" aria-busy={!years || loading}>
    <header className="ah-section-head">
      <h3 id="transcript-heading"><Icon name="book" size={17} />Transcript</h3>
    </header>
    {!years && <LoadingIndicator label="Loading attended academic years" />}
    {years?.error && <p className="alert error" role="alert">{years.error}</p>}
    {years && !years.error && !years.list.length && <p className="ah-empty">No attended academic years: no graded results have been recorded yet.</p>}
    {years?.list.length > 0 && <>
      <div className="transcript-controls">
        <label className="transcript-year">Academic year
          <select value={year} disabled={loading || download.busy} onChange={event => setYear(event.target.value)}>
            {years.list.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        {data && <ActionButton type="button" className="primary" icon="download" disabled={download.busy} loading={download.busy} onClick={downloadPdf}>
          Download {data.year} transcript (PDF)</ActionButton>}
      </div>
      {data && download.error && download.year === data.year &&
        <p className="alert error" role="alert">The PDF could not be downloaded: {download.error}</p>}
      {loading && <LoadingIndicator label={`Loading the ${year} transcript`} />}
      {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
      {data && <div aria-live="polite">
        {data.terms.map(term => <section key={term.term.termCode + term.term.season} className="transcript-term"
          aria-label={`${term.term.season} ${term.term.year}`}>
          <h4>{term.term.season} {term.term.year} <span className="ah-term-tag">{term.term.termCode}</span></h4>
          {term.sittings.map(sitting => <div key={sitting.attemptType} className="ah-table-scroll" tabIndex={0}
            role="region" aria-label={`${term.term.season} ${term.term.year} ${sittingNames[sitting.attemptType] || sitting.attemptType}`}>
            <table className="ah-table"><caption className="sr-only">{sittingNames[sitting.attemptType] || sitting.attemptType}</caption>
              <thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col">Credit hours</th>
                <th scope="col">Grade</th><th scope="col">Result</th></tr></thead>
              <tbody>{sitting.results.map((item, index) => <tr key={item.id || index}>
                <td><span className="ah-code-chip">{item.courseCode || 'Unavailable'}</span></td>
                <td><strong>{item.title || 'Course details unavailable'}</strong></td>
                <td><span className="ah-credit-chip">{item.creditHours ?? 'Unavailable'} cr</span></td>
                <td><span className="ah-grade-pill">{item.grade || 'N/A'}</span></td>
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
