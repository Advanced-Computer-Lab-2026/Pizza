import { useEffect, useRef, useState } from 'react';
import ActionButton from './ui/ActionButton';
import DraftBar from './ui/DraftBar';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './AcademicTermsView.css';

const emptyTermForm = {
  year: '',
  season: 'Winter',
  termCode: '',
  termStart: '',
  termEnd: '',
  teachingStart: '',
  teachingEnd: '',
  advisingDeadline: '',
  swapDeadline: ''
};

const SEASONS = ['All', 'Winter', 'Spring', 'Summer'];

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function getTermState(term, todayStart) {
  const start = new Date(term.termStart);
  const end = new Date(term.termEnd);
  if (todayStart >= start && todayStart <= end) return { key: 'active', label: 'Active now' };
  if (todayStart < start) return { key: 'upcoming', label: 'Upcoming' };
  return { key: 'completed', label: 'Completed' };
}

function isDeadlineOpen(value, todayStart) {
  if (!value) return false;
  return new Date(value) >= todayStart;
}

export default function AcademicTermsView({
  academicTerms,
  visibleAcademicTerms,
  termSearch,
  setTermSearch,
  termListLoading,
  busy,
  termEditorOpen,
  setTermEditorOpen,
  selectedAcademicTerm,
  setSelectedAcademicTerm,
  academicTermForm,
  setAcademicTermForm,
  termDraft,
  termInvalidReason,
  onCreateTerm,
  onUpdateTerm,
  onRefresh,
  onClearFeedback
}) {
  const [seasonFilter, setSeasonFilter] = useState('All');
  const [viewMode, setViewMode] = useState('cards');
  const editorDialog = useRef(null);

  useEffect(() => {
    const dialog = editorDialog.current;
    if (!dialog) return;
    if (termEditorOpen && !dialog.open) dialog.showModal();
    if (!termEditorOpen && dialog.open) dialog.close();
  }, [termEditorOpen]);

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const displayedTerms = visibleAcademicTerms.filter(
    term => seasonFilter === 'All' || term.season === seasonFilter
  );

  const activeTerms = academicTerms.filter(term => getTermState(term, todayStart).key === 'active');
  const openDeadlinesCount = academicTerms.filter(
    term => isDeadlineOpen(term.advisingDeadline, todayStart) || isDeadlineOpen(term.swapDeadline, todayStart)
  ).length;

  function openCreateEditor() {
    setSelectedAcademicTerm(null);
    setAcademicTermForm(emptyTermForm);
    setTermEditorOpen(true);
  }

  function openEditEditor(term) {
    setSelectedAcademicTerm(term);
    setAcademicTermForm({
      year: term.year,
      season: term.season,
      termCode: term.termCode,
      termStart: term.termStart.slice(0, 10),
      termEnd: term.termEnd.slice(0, 10),
      teachingStart: term.teachingStart.slice(0, 10),
      teachingEnd: term.teachingEnd.slice(0, 10),
      advisingDeadline: term.advisingDeadline.slice(0, 10),
      swapDeadline: term.swapDeadline.slice(0, 10)
    });
    setTermEditorOpen(true);
  }

  function closeEditor() {
    setTermEditorOpen(false);
    setSelectedAcademicTerm(null);
    setAcademicTermForm(emptyTermForm);
    onClearFeedback();
  }

  return (
    <section className="terms-page" aria-label="Academic terms management">
      <dialog
        ref={editorDialog}
        className="terms-editor-dialog"
        aria-labelledby="term-editor-title"
        onCancel={event => {
          event.preventDefault();
          if (!busy) closeEditor();
        }}
      >
        {termEditorOpen && (
          <form
            id="term-editor"
            onSubmit={selectedAcademicTerm ? onUpdateTerm : onCreateTerm}
            className="terms-editor-form"
          >
            <header className="terms-editor-header">
              <div>
                <span className={`terms-editor-mode-pill${selectedAcademicTerm ? ' editing' : ''}`}>
                  {selectedAcademicTerm ? `Editing · ${selectedAcademicTerm.termCode}` : 'New Academic Term'}
                </span>
                <h2 id="term-editor-title">{selectedAcademicTerm ? 'Edit academic term' : 'Create academic term'}</h2>
                <p>Set the term calendar, teaching window, and registration deadlines before scheduling begins.</p>
              </div>
              <ActionButton
                type="button"
                className="secondary terms-editor-close"
                icon="close"
                aria-label="Close"
                title="Close"
                disabled={busy}
                onClick={closeEditor}
              />
            </header>

            <div className="terms-editor-body">
              <DraftBar
                controller={termDraft}
                value={academicTermForm}
                onRestore={setAcademicTermForm}
                disabled={busy}
              />

              <fieldset className="terms-field-group group-identity">
                <legend><Icon name="calendar" size={13} />Term identity</legend>
                <div className="terms-field-grid">
                  <div>
                    <label htmlFor="term-year">Year</label>
                    <input
                      id="term-year"
                      type="number"
                      min="2000"
                      placeholder="e.g. 2027"
                      value={academicTermForm.year}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, year: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="term-season">Season</label>
                    <select
                      id="term-season"
                      value={academicTermForm.season}
                      disabled={busy}
                      onChange={e => setAcademicTermForm({ ...academicTermForm, season: e.target.value })}
                    >
                      <option value="Winter">Winter</option>
                      <option value="Spring">Spring</option>
                      <option value="Summer">Summer</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="term-code">Term Code</label>
                    <input
                      id="term-code"
                      type="text"
                      placeholder="e.g. FALL2027"
                      value={academicTermForm.termCode}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, termCode: e.target.value })}
                    />
                  </div>
                </div>
              </fieldset>

              <fieldset className="terms-field-group group-calendar">
                <legend><Icon name="clock" size={13} />Term &amp; teaching calendar</legend>
                <div className="terms-field-grid">
                  <div>
                    <label htmlFor="term-start">Term Start</label>
                    <input
                      id="term-start"
                      type="date"
                      value={academicTermForm.termStart}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, termStart: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="term-end">Term End</label>
                    <input
                      id="term-end"
                      type="date"
                      value={academicTermForm.termEnd}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, termEnd: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="teaching-start">Teaching Start</label>
                    <input
                      id="teaching-start"
                      type="date"
                      value={academicTermForm.teachingStart}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, teachingStart: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="teaching-end">Teaching End</label>
                    <input
                      id="teaching-end"
                      type="date"
                      value={academicTermForm.teachingEnd}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, teachingEnd: e.target.value })}
                    />
                  </div>
                </div>
              </fieldset>

              <fieldset className="terms-field-group group-deadlines">
                <legend><Icon name="shield" size={13} />Registration &amp; advising deadlines</legend>
                <div className="terms-field-grid">
                  <div>
                    <label htmlFor="advising-deadline">Advising Deadline</label>
                    <input
                      id="advising-deadline"
                      type="date"
                      value={academicTermForm.advisingDeadline}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, advisingDeadline: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="swap-deadline">Whole-Schedule Swap Deadline</label>
                    <input
                      id="swap-deadline"
                      type="date"
                      value={academicTermForm.swapDeadline}
                      disabled={busy}
                      required
                      onChange={e => setAcademicTermForm({ ...academicTermForm, swapDeadline: e.target.value })}
                    />
                  </div>
                </div>
              </fieldset>

              <p
                id="term-save-reason"
                className={`terms-validation-bar ${termInvalidReason ? 'is-invalid' : 'is-valid'}`}
                role="status"
              >
                <Icon name={termInvalidReason ? 'clock' : 'check'} size={15} />
                {termInvalidReason || 'All term details and dates are valid and ready to save.'}
              </p>

              <div className="terms-editor-actions">
                <ActionButton
                  className="primary"
                  type="submit"
                  disabled={busy || Boolean(termInvalidReason)}
                  title={termInvalidReason || undefined}
                  aria-describedby="term-save-reason"
                >
                  {busy
                    ? selectedAcademicTerm ? 'Updating…' : 'Creating…'
                    : selectedAcademicTerm ? 'Update Academic Term' : 'Create Academic Term'}
                </ActionButton>
                <ActionButton
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={closeEditor}
                >
                  Cancel
                </ActionButton>
              </div>
            </div>
          </form>
        )}
      </dialog>

      <header className="terms-hero">
        <div className="terms-hero-copy">
          <span className="terms-hero-icon" aria-hidden="true">
            <Icon name="calendar" size={24} />
          </span>
          <div>
            <h2>Academic Terms</h2>
          </div>
        </div>
        <div className="terms-hero-actions">
          <ActionButton
            type="button"
            className="primary terms-create-btn"
            onClick={openCreateEditor}
          >
            Create academic term
          </ActionButton>
          <ActionButton
            type="button"
            className="secondary terms-refresh-btn"
            disabled={busy || termListLoading}
            onClick={onRefresh}
          >
            Refresh
          </ActionButton>
        </div>
      </header>

      <div className="terms-stats" aria-label="Academic term summary">
        <article className="terms-stat-card stat-black">
          <span className="terms-stat-icon" aria-hidden="true"><Icon name="calendar" size={20} /></span>
          <div>
            <strong>{academicTerms.length}</strong>
            <span>Total academic terms</span>
          </div>
        </article>
        <article className="terms-stat-card stat-red">
          <span className="terms-stat-icon" aria-hidden="true"><Icon name="check" size={20} /></span>
          <div>
            <strong>{activeTerms.length ? activeTerms[0].termCode : 'None'}</strong>
            <span>{activeTerms.length > 1 ? `${activeTerms.length} active terms` : 'Current active term'}</span>
          </div>
        </article>
        <article className="terms-stat-card stat-gold">
          <span className="terms-stat-icon" aria-hidden="true"><Icon name="clock" size={20} /></span>
          <div>
            <strong>{openDeadlinesCount}</strong>
            <span>Terms with open deadlines</span>
          </div>
        </article>
      </div>

      <div className="terms-toolbar" role="search" aria-label="Find academic terms">
        <div className="terms-search-wrap">
          <Icon name="search" size={16} className="search-icon" />
          <input
            id="term-search"
            type="search"
            aria-label="Search academic terms"
            placeholder="Search by code, year, or season…"
            value={termSearch}
            onChange={event => setTermSearch(event.target.value)}
          />
          {termSearch && (
            <ActionButton
              type="button"
              className="clear-search-btn"
              aria-label="Clear search"
              title="Clear search"
              onClick={() => setTermSearch('')}
            >
              <Icon name="close" size={14} />
            </ActionButton>
          )}
        </div>

        <div className="terms-toolbar-right">
          <div className="terms-season-pills" role="group" aria-label="Filter by season">
            {SEASONS.map(season => (
              <button
                key={season}
                type="button"
                className="terms-season-pill"
                data-season={season}
                aria-pressed={seasonFilter === season}
                onClick={() => setSeasonFilter(season)}
              >
                {season}
              </button>
            ))}
          </div>

          <div className="terms-view-toggle" role="group" aria-label="Layout view">
            <button
              type="button"
              aria-pressed={viewMode === 'cards'}
              onClick={() => setViewMode('cards')}
            >
              <Icon name="grid" size={13} />Cards
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
            >
              <Icon name="menu" size={13} />Table
            </button>
          </div>

          <span className="terms-count-pill" role="status">
            {displayedTerms.length} of {academicTerms.length} terms
          </span>
        </div>
      </div>

      {termListLoading ? (
        <LoadingIndicator label="Loading academic terms" />
      ) : !displayedTerms.length ? (
        <div className="terms-empty">
          <span className="terms-empty-icon" aria-hidden="true">
            <Icon name="calendar" size={24} />
          </span>
          <h3>{academicTerms.length ? 'No matching terms' : 'No academic terms found'}</h3>
          <p>
            {academicTerms.length
              ? 'Try another search query or switch the season filter.'
              : 'Create your first academic term to define teaching dates and deadlines.'}
          </p>
          {academicTerms.length ? (
            <ActionButton
              type="button"
              className="secondary"
              onClick={() => { setTermSearch(''); setSeasonFilter('All'); }}
            >
              Clear filters
            </ActionButton>
          ) : (
            <ActionButton type="button" className="primary" onClick={openCreateEditor}>
              Create academic term
            </ActionButton>
          )}
        </div>
      ) : viewMode === 'cards' ? (
        <div className="terms-grid">
          {displayedTerms.map(term => {
            const state = getTermState(term, todayStart);
            const advisingOpen = isDeadlineOpen(term.advisingDeadline, todayStart);
            const swapOpen = isDeadlineOpen(term.swapDeadline, todayStart);
            return (
              <article key={term._id} className="term-card" data-season={term.season}>
                <div className="term-card-header">
                  <div className="term-card-title">
                    <div className="term-card-title-row">
                      <h3 className="term-card-code">{term.termCode}</h3>
                      <span className="term-card-year">{term.year}</span>
                    </div>
                    <div className="term-badges">
                      <span className="term-season-badge" data-season={term.season}>
                        {term.season}
                      </span>
                      <span className="term-state-badge" data-state={state.key}>
                        {state.label}
                      </span>
                    </div>
                  </div>
                  <ActionButton
                    type="button"
                    className="secondary term-card-edit-btn"
                    disabled={busy}
                    onClick={() => openEditEditor(term)}
                  >
                    <Icon name="edit" size={14} /> Edit
                  </ActionButton>
                </div>

                <dl className="term-card-dates">
                  <div className="term-date-tile tile-wide">
                    <dt>Term period</dt>
                    <dd>{formatDate(term.termStart)} → {formatDate(term.termEnd)}</dd>
                  </div>
                  <div className="term-date-tile tile-wide">
                    <dt>Teaching period</dt>
                    <dd>{formatDate(term.teachingStart)} → {formatDate(term.teachingEnd)}</dd>
                  </div>
                  <div className="term-date-tile tile-deadline">
                    <dt>
                      Advising deadline
                      <span className={`term-deadline-tag ${advisingOpen ? 'open' : 'passed'}`}>
                        {advisingOpen ? 'Open' : 'Passed'}
                      </span>
                    </dt>
                    <dd>{formatDate(term.advisingDeadline)}</dd>
                  </div>
                  <div className="term-date-tile tile-deadline-gold">
                    <dt>
                      Swap deadline
                      <span className={`term-deadline-tag ${swapOpen ? 'open' : 'passed'}`}>
                        {swapOpen ? 'Open' : 'Passed'}
                      </span>
                    </dt>
                    <dd>{formatDate(term.swapDeadline)}</dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="terms-table-card">
          <div className="terms-table-scroll" tabIndex={0} role="region" aria-label="Academic terms table">
            <table className="management-table">
              <thead>
                <tr>
                  <th scope="col">Term</th>
                  <th scope="col">Season</th>
                  <th scope="col">Status</th>
                  <th scope="col">Term Period</th>
                  <th scope="col">Teaching Period</th>
                  <th scope="col">Advising Deadline</th>
                  <th scope="col">Swap Deadline</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {displayedTerms.map(term => {
                  const state = getTermState(term, todayStart);
                  return (
                    <tr key={term._id}>
                      <td>
                        <strong>{term.termCode}</strong>
                        <br />
                        <span className="term-card-year">{term.year}</span>
                      </td>
                      <td>
                        <span className="term-season-badge" data-season={term.season}>
                          {term.season}
                        </span>
                      </td>
                      <td>
                        <span className="term-state-badge" data-state={state.key}>
                          {state.label}
                        </span>
                      </td>
                      <td>{formatDate(term.termStart)} → {formatDate(term.termEnd)}</td>
                      <td>{formatDate(term.teachingStart)} → {formatDate(term.teachingEnd)}</td>
                      <td>{formatDate(term.advisingDeadline)}</td>
                      <td>{formatDate(term.swapDeadline)}</td>
                      <td>
                        <ActionButton
                          type="button"
                          className="secondary term-card-edit-btn"
                          disabled={busy}
                          onClick={() => openEditEditor(term)}
                        >
                          <Icon name="edit" size={14} /> Edit
                        </ActionButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
