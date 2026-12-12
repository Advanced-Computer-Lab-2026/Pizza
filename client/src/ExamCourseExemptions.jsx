import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import './AcademicTermsView.css';
import './ExamPeriodsView.css';

const PAGE_SIZE = 5;

export default function ExamCourseExemptions({ periodId, onBack, onChanged, onError }) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const path = '/exam-periods/' + encodeURIComponent(periodId);
  const loading = result?.revision !== revision;
  const data = loading ? null : result?.data;
  const selection = new Set(selected);
  const saved = data?.excludedCourseIds || [];
  const dirty = Boolean(data && (saved.length !== selected.length || saved.some(id => !selection.has(id))));
  const unavailable = (data?.unavailableExclusions || []).filter(course => selection.has(course.id));
  const exemptCount = (data?.courses || []).filter(course => selection.has(course.id)).length;
  const query = search.trim().toLowerCase();
  const courses = (data?.courses || []).filter(course =>
    (!query || `${course.courseCode} ${course.title}`.toLowerCase().includes(query)) &&
    (filter === 'all' || (filter === 'exempt' ? selection.has(course.id) : !selection.has(course.id))));
  const pages = Math.max(1, Math.ceil(courses.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = courses.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    let active = true;
    api(path + '/courses').then(response => {
      if (active) {
        setResult({ revision, data: response });
        setSelected([...response.excludedCourseIds]);
      }
    }).catch(err => {
      if (active) { setResult({ revision, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [path, revision, onError]);

  async function back() {
    if (busy) return;
    if (!dirty || await askToConfirm('Leave without saving your course exemption changes?', {
      title: 'Unsaved course exemptions', confirmLabel: 'Leave without saving', cancelLabel: 'Keep editing'
    })) onBack();
  }

  async function reload() {
    if (busy || loading) return;
    if (dirty && !await askToConfirm('Reload published courses and discard your unsaved exemption changes?', {
      title: 'Reload course exemptions', confirmLabel: 'Reload courses', cancelLabel: 'Keep editing'
    })) return;
    setError(''); setNotice(''); setRevision(value => value + 1);
  }

  async function save() {
    if (busy || !data || !dirty || unavailable.length) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api(path + '/exclusions', { method: 'PUT', notify: false,
        body: { excludedCourses: selected, expectedVersion: data.period.__v } });
      setResult({ revision, data: response });
      setSelected([...response.excludedCourseIds]);
      setNotice(response.message);
      onChanged();
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally { setBusy(false); }
  }

  function toggle(id, checked) {
    setSelected(previous => checked ? [...new Set([...previous, id])] : previous.filter(value => value !== id));
  }

  return <section className="terms-page exam-periods-page exam-exemptions-page" aria-label="Examination course exemptions" aria-busy={loading || busy}>
    <header className="terms-hero">
      <div className="terms-hero-copy"><span className="terms-hero-icon" aria-hidden="true"><Icon name="book" size={24} /></span>
        <div><h2>Course exemptions</h2><p>{data ? `${data.period.term.termCode} · ${data.period.type}` : 'Examination period courses'}</p></div>
      </div>
      <div className="terms-hero-actions">
        <ActionButton type="button" className="secondary terms-refresh-btn" disabled={busy} onClick={back}>Back to periods</ActionButton>
        <ActionButton type="button" className="secondary terms-refresh-btn" disabled={busy || loading} onClick={reload}>Reload courses</ActionButton>
        <ActionButton type="button" className="primary terms-create-btn" disabled={busy || !dirty || unavailable.length > 0}
          loading={busy} onClick={save} title={unavailable.length ? 'Remove unavailable exemptions before saving.' : !dirty ? 'No exemption changes to save.' : undefined}>Save exemptions</ActionButton>
      </div>
    </header>
    {(error || (!loading && result?.error)) && <p className="alert error" role="alert">{error || result.error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {loading ? <LoadingIndicator label="Loading published courses and exemptions" /> : data && <>
      <div className="exam-exemption-summary" role="status">
        <span>{data.courses.length} published courses</span><strong>{exemptCount} exempt</strong>
        <strong>{data.courses.length - exemptCount} require examinations</strong>
        <span>{dirty ? 'Unsaved changes' : 'Saved'}</span>
      </div>
      <p className="exam-exemption-instructions">Check courses that do not require an examination for this period. All other published courses require one examination each.</p>
      {unavailable.length > 0 && <div className="alert error exam-unavailable-exemptions" role="alert">
        <p>These saved exemptions are no longer published offerings in this term. Remove them before saving.</p>
        {unavailable.map(course => <div key={course.id}><span>{course.courseCode} · {course.title}</span>
          <ActionButton type="button" className="secondary" disabled={busy} aria-label={`Remove unavailable exemption ${course.courseCode}`}
            onClick={() => toggle(course.id, false)}>Remove exemption</ActionButton></div>)}
      </div>}
      <div className="terms-toolbar exam-course-filters" role="search" aria-label="Find examination courses">
        <label>Search courses<input type="search" value={search} placeholder="Course code or title" disabled={busy}
          onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>Examination requirement<select value={filter} disabled={busy} onChange={event => { setFilter(event.target.value); setPage(1); }}>
          <option value="all">All published courses</option><option value="required">Requires examination</option><option value="exempt">Exempt</option>
        </select></label>
      </div>
      {!data.courses.length ? <div className="terms-empty"><h3>No published course offerings</h3><p>Publish course offerings for this academic term to manage examination exemptions.</p></div>
        : !visible.length ? <div className="terms-empty"><h3>No matching courses</h3><ActionButton type="button" className="secondary"
          onClick={() => { setSearch(''); setFilter('all'); setPage(1); }}>Clear filters</ActionButton></div>
          : <ul className="exam-exemption-list" aria-label="Published courses">
            {visible.map(course => <li key={course.id}>
              <label><input type="checkbox" checked={selection.has(course.id)} disabled={busy} aria-label={`Exempt ${course.courseCode}`}
                onChange={event => toggle(course.id, event.target.checked)} />
                <span className="exam-course-name"><strong>{course.courseCode}</strong><span>{course.title}</span></span></label>
              <span className={`exam-course-status${selection.has(course.id) ? ' is-exempt' : ''}`}>{selection.has(course.id) ? 'Exempt' : 'Requires exam'}</span>
            </li>)}
          </ul>}
      {courses.length > 0 && <nav className="exam-course-pagination" aria-label="Course pages">
        <ActionButton type="button" className="secondary" icon="arrow" disabled={busy || currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</ActionButton>
        <span role="status">Page {currentPage} of {pages} · {courses.length} courses</span>
        <ActionButton type="button" className="secondary" icon="chevron" disabled={busy || currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</ActionButton>
      </nav>}
    </>}
  </section>;
}
