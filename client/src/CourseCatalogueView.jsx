import { useEffect, useRef, useState } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './CourseCatalogueView.css';

const emptyCourseForm = {
  courseCode: '',
  title: '',
  credits: '',
  courseType: 'Core',
  faculty: '',
  major: '',
  recommendedSemester: '',
  offeringSeason: 'Winter',
  restrictedWith: [],
  prerequisites: ''
};

const TYPES = [
  { value: '', label: 'All' },
  { value: 'Core', label: 'Core' },
  { value: 'Elective', label: 'Elective' },
  { value: 'Huma', label: 'Huma' }
];

export default function CourseCatalogueView({
  role,
  courses,
  visibleCourses,
  courseListLoading,
  busy,
  courseSearch,
  setCourseSearch,
  courseTypeFilter,
  setCourseTypeFilter,
  courseEditorOpen,
  setCourseEditorOpen,
  selectedCourse,
  setSelectedCourse,
  courseForm,
  setCourseForm,
  courseInvalidReason,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
  csvImportOpen,
  setCsvImportOpen,
  csvFile,
  setCsvFile,
  csvValidation,
  setCsvValidation,
  onValidateCsv,
  onImportCsv,
  onRefresh,
  onOpenOfferings,
  onCreateOffering,
  onClearFeedback
}) {
  const [seasonFilter, setSeasonFilter] = useState('');
  const [viewMode, setViewMode] = useState('table');
  const [pageSize, setPageSize] = useState('10');
  const [page, setPage] = useState(1);
  const editorDialog = useRef(null);
  const csvDialog = useRef(null);

  useEffect(() => {
    const dialog = editorDialog.current;
    if (!dialog) return;
    if (courseEditorOpen && !dialog.open) dialog.showModal();
    if (!courseEditorOpen && dialog.open) dialog.close();
  }, [courseEditorOpen]);

  useEffect(() => {
    const dialog = csvDialog.current;
    if (!dialog) return;
    if (csvImportOpen && !dialog.open) dialog.showModal();
    if (!csvImportOpen && dialog.open) dialog.close();
  }, [csvImportOpen]);

  const displayedCourses = visibleCourses.filter(
    course => !seasonFilter || course.offeringSeason === seasonFilter
  );
  const pageSizeNum = pageSize === 'all' ? displayedCourses.length || 1 : Number(pageSize);
  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(displayedCourses.length / pageSizeNum));
  const safePage = Math.min(page, totalPages);
  const paginatedCourses = pageSize === 'all'
    ? displayedCourses
    : displayedCourses.slice((safePage - 1) * pageSizeNum, safePage * pageSizeNum);

  const coreCount = courses.filter(c => c.courseType === 'Core').length;
  const electiveCount = courses.filter(c => c.courseType === 'Elective').length;
  const humaCount = courses.filter(c => c.courseType === 'Huma').length;
  const hasFilters = Boolean(courseSearch || courseTypeFilter || seasonFilter);

  function openCreateModal() {
    setSelectedCourse(null);
    setCourseForm(emptyCourseForm);
    setCourseEditorOpen(true);
  }

  function openEditModal(course) {
    setSelectedCourse(course);
    setCourseForm({
      courseCode: course.courseCode || '',
      title: course.title || '',
      credits: course.credits || '',
      courseType: course.courseType || 'Core',
      faculty: course.faculty || '',
      major: course.major || '',
      recommendedSemester: course.recommendedSemester || '',
      offeringSeason: course.offeringSeason || 'Winter',
      restrictedWith: course.restrictedWith || [],
      prerequisites: (course.prerequisites || [])
        .map(p => (typeof p === 'string' ? p : p.courseCode))
        .join(', ')
    });
    setCourseEditorOpen(true);
  }

  function closeEditorModal() {
    setCourseEditorOpen(false);
    setSelectedCourse(null);
    setCourseForm(emptyCourseForm);
    onClearFeedback();
  }

  function closeCsvModal() {
    setCsvImportOpen(false);
    setCsvFile(null);
    setCsvValidation(null);
    onClearFeedback();
  }

  function clearAllFilters() {
    setCourseSearch('');
    setCourseTypeFilter('');
    setSeasonFilter('');
  }

  return (
    <section className="cat-page" aria-label="Course catalogue">
      {/* Create / Edit Course Popup Modal */}
      <dialog
        ref={editorDialog}
        className="cat-dialog"
        aria-labelledby="course-editor-title"
        onCancel={event => {
          event.preventDefault();
          if (!busy) closeEditorModal();
        }}
      >
        {courseEditorOpen && (
          <form id="course-editor" onSubmit={selectedCourse ? onUpdateCourse : onCreateCourse}>
            <header className="cat-dialog-header">
              <div>
                <span className={`cat-dialog-pill${selectedCourse ? ' is-editing' : ''}`}>
                  {selectedCourse ? `Editing · ${selectedCourse.courseCode}` : 'New Course'}
                </span>
                <h2 id="course-editor-title">{selectedCourse ? 'Edit Course' : 'Create Course'}</h2>
              </div>
              <ActionButton
                type="button"
                className="secondary cat-dialog-close"
                icon="close"
                aria-label="Close"
                title="Close"
                disabled={busy}
                onClick={closeEditorModal}
              />
            </header>

            <div className="cat-dialog-body">
              <fieldset className="cat-field-group group-identity">
                <legend><Icon name="book" size={13} />Course identity</legend>
                <div className="cat-field-grid">
                  <div>
                    <label htmlFor="course-code">Course Code</label>
                    <input
                      id="course-code"
                      type="text"
                      placeholder="e.g. CS404"
                      value={courseForm.courseCode}
                      disabled={busy}
                      required
                      onChange={e => setCourseForm({ ...courseForm, courseCode: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="course-title">Course Name</label>
                    <input
                      id="course-title"
                      type="text"
                      placeholder="e.g. Database Systems"
                      value={courseForm.title}
                      disabled={busy}
                      required
                      onChange={e => setCourseForm({ ...courseForm, title: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="course-credits">Credit Hours</label>
                    <input
                      id="course-credits"
                      type="number"
                      min="1"
                      value={courseForm.credits}
                      disabled={busy}
                      required
                      onChange={e => setCourseForm({ ...courseForm, credits: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="course-type">Course Type</label>
                    <select
                      id="course-type"
                      value={courseForm.courseType}
                      disabled={busy}
                      onChange={e => setCourseForm({ ...courseForm, courseType: e.target.value })}
                    >
                      <option value="Core">Core</option>
                      <option value="Elective">Elective</option>
                      <option value="Huma">Huma</option>
                    </select>
                  </div>
                </div>
              </fieldset>

              <fieldset className="cat-field-group group-placement">
                <legend><Icon name="calendar" size={13} />Academic placement</legend>
                <div className="cat-field-grid">
                  <div>
                    <label htmlFor="course-faculty">Faculty (optional)</label>
                    <input
                      id="course-faculty"
                      type="text"
                      placeholder="e.g. MET"
                      value={courseForm.faculty}
                      disabled={busy}
                      onChange={e => setCourseForm({ ...courseForm, faculty: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="course-major">Major (optional)</label>
                    <input
                      id="course-major"
                      type="text"
                      placeholder="e.g. Computer Science"
                      value={courseForm.major}
                      disabled={busy}
                      onChange={e => setCourseForm({ ...courseForm, major: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="course-semester">Recommended Semester</label>
                    <input
                      id="course-semester"
                      type="number"
                      min="1"
                      value={courseForm.recommendedSemester}
                      disabled={busy}
                      required
                      onChange={e => setCourseForm({ ...courseForm, recommendedSemester: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="course-season">Offering Season</label>
                    <select
                      id="course-season"
                      value={courseForm.offeringSeason}
                      disabled={busy}
                      onChange={e => setCourseForm({ ...courseForm, offeringSeason: e.target.value })}
                    >
                      <option value="Winter">Winter</option>
                      <option value="Spring">Spring</option>
                      <option value="Summer">Summer</option>
                    </select>
                  </div>
                </div>
              </fieldset>

              <fieldset className="cat-field-group group-rules">
                <legend><Icon name="shield" size={13} />Prerequisites &amp; restrictions</legend>
                <div className="cat-field-grid">
                  <div>
                    <label htmlFor="course-prerequisites">Prerequisites</label>
                    <input
                      id="course-prerequisites"
                      type="text"
                      placeholder="e.g. CS101, MATH101"
                      value={courseForm.prerequisites}
                      disabled={busy}
                      onChange={e => setCourseForm({ ...courseForm, prerequisites: e.target.value })}
                    />
                  </div>
                </div>
                <div className="cat-restricted-box">
                  <label>
                    Restricted course pairs (CS, Math or Physics)
                    <select
                      multiple
                      value={courseForm.restrictedWith || []}
                      disabled={busy}
                      onChange={e =>
                        setCourseForm({
                          ...courseForm,
                          restrictedWith: Array.from(e.target.selectedOptions, option => option.value)
                        })
                      }
                    >
                      {courses
                        .filter(c => c._id !== selectedCourse?._id)
                        .map(c => (
                          <option key={c._id} value={c._id}>
                            {c.courseCode} · {c.title}
                          </option>
                        ))}
                    </select>
                  </label>
                  <p className="field-hint">
                    Hold Ctrl or Command to select or clear courses that may not be taken together with this course.
                  </p>
                </div>
              </fieldset>

              <p
                id="course-save-reason"
                className={`cat-validation-bar ${courseInvalidReason ? 'is-invalid' : 'is-valid'}`}
                role="status"
              >
                <Icon name={courseInvalidReason ? 'clock' : 'check'} size={15} />
                {courseInvalidReason || 'All required course details are valid and ready to save.'}
              </p>

              <div className="cat-dialog-actions">
                <ActionButton
                  className="primary"
                  type="submit"
                  disabled={busy || Boolean(courseInvalidReason)}
                  title={courseInvalidReason || undefined}
                  aria-describedby="course-save-reason"
                >
                  {busy
                    ? selectedCourse ? 'Updating…' : 'Creating…'
                    : selectedCourse ? 'Update Course' : 'Create Course'}
                </ActionButton>
                <ActionButton type="button" className="secondary" disabled={busy} onClick={closeEditorModal}>
                  Cancel
                </ActionButton>
              </div>
            </div>
          </form>
        )}
      </dialog>

      {/* CSV Import Popup Modal */}
      <dialog
        ref={csvDialog}
        className="cat-dialog cat-dialog-sm"
        aria-labelledby="csv-import-title"
        onCancel={event => {
          event.preventDefault();
          if (!busy) closeCsvModal();
        }}
      >
        {csvImportOpen && (
          <div>
            <header className="cat-dialog-header">
              <div>
                <span className="cat-dialog-pill">Bulk Import · CSV</span>
                <h2 id="csv-import-title">Import courses from CSV</h2>
              </div>
              <ActionButton
                type="button"
                className="secondary cat-dialog-close"
                icon="close"
                aria-label="Close"
                title="Close"
                disabled={busy}
                onClick={closeCsvModal}
              />
            </header>

            <div className="cat-dialog-body">
              <div className="cat-csv-zone">
                <label htmlFor="course-csv">Course catalogue CSV file</label>
                <input
                  id="course-csv"
                  type="file"
                  accept=".csv"
                  disabled={busy}
                  onChange={e => {
                    setCsvFile(e.target.files[0] || null);
                    setCsvValidation(null);
                    onClearFeedback();
                  }}
                />
              </div>

              {csvValidation && (
                <div className={`cat-csv-result ${csvValidation.valid ? 'valid' : 'invalid'}`} role="status">
                  {csvValidation.valid ? (
                    <p>
                      <strong>CSV is valid.</strong> {csvValidation.rows?.length || 0} course(s) are ready to import.
                    </p>
                  ) : (
                    <>
                      <p><strong>CSV has validation errors:</strong></p>
                      <ul>
                        {csvValidation.errors?.map((item, index) => (
                          <li key={index}>Row {item.row}: {item.message}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              <div className="cat-dialog-actions">
                <ActionButton
                  className="primary"
                  type="button"
                  disabled={busy || !csvFile}
                  title={!csvFile ? 'Choose a CSV file before validation' : undefined}
                  onClick={onValidateCsv}
                >
                  {busy ? 'Validating…' : 'Validate CSV'}
                </ActionButton>
                {csvValidation?.valid && (
                  <ActionButton className="primary" type="button" disabled={busy} onClick={onImportCsv}>
                    {busy ? 'Importing…' : 'Import Courses'}
                  </ActionButton>
                )}
                <ActionButton type="button" className="secondary" disabled={busy} onClick={closeCsvModal}>
                  Cancel
                </ActionButton>
              </div>
            </div>
          </div>
        )}
      </dialog>

      {/* Top Offerings Action Bar */}
      <div className="cat-top-bar">
        <div className="cat-hero-actions">
          {role === 'Administrator' && (
            <>
              <ActionButton type="button" className="secondary cat-btn-ghost" disabled={busy} onClick={onOpenOfferings}>
                View course offerings
              </ActionButton>
              <ActionButton type="button" className="primary cat-btn-crimson" disabled={busy} onClick={onCreateOffering}>
                Create course offering
              </ActionButton>
            </>
          )}
          <ActionButton type="button" className="secondary cat-btn-ghost" disabled={busy || courseListLoading} onClick={onRefresh}>
            Refresh
          </ActionButton>
        </div>
      </div>

      {/* Colorful KPI Summary Strip */}
      <div className="cat-stats" aria-label="Course catalogue summary">
        <article className="cat-stat-card stat-black">
          <span className="cat-stat-icon" aria-hidden="true"><Icon name="book" size={20} /></span>
          <div>
            <strong>{courses.length}</strong>
            <span>Total courses</span>
          </div>
        </article>
        <article className="cat-stat-card stat-red">
          <span className="cat-stat-icon" aria-hidden="true"><Icon name="shield" size={20} /></span>
          <div>
            <strong>{coreCount}</strong>
            <span>Core courses</span>
          </div>
        </article>
        <article className="cat-stat-card stat-gold">
          <span className="cat-stat-icon" aria-hidden="true"><Icon name="grid" size={20} /></span>
          <div>
            <strong>{electiveCount}</strong>
            <span>Electives</span>
          </div>
        </article>
        <article className="cat-stat-card stat-green">
          <span className="cat-stat-icon" aria-hidden="true"><Icon name="people" size={20} /></span>
          <div>
            <strong>{humaCount}</strong>
            <span>Humanities</span>
          </div>
        </article>
      </div>

      {/* Warm-Gold Search & Filter Toolbar */}
      <div className="cat-toolbar" role="search" aria-label="Find courses">
        <div className="cat-search-wrap">
          <Icon name="search" size={16} className="search-icon" />
          <input
            id="catalogue-search"
            type="search"
            aria-label="Search courses"
            placeholder="Code, title, faculty, or major…"
            value={courseSearch}
            onChange={event => setCourseSearch(event.target.value)}
          />
          {courseSearch && (
            <ActionButton
              type="button"
              className="clear-search-btn"
              aria-label="Clear search"
              title="Clear search"
              onClick={() => setCourseSearch('')}
            >
              <Icon name="close" size={14} />
            </ActionButton>
          )}
        </div>

        <div className="cat-toolbar-right">
          <div className="cat-pills" role="group" aria-label="Filter by course type">
            {TYPES.map(item => (
              <button
                key={item.label}
                type="button"
                className="cat-pill"
                data-type={item.value || 'All'}
                aria-pressed={courseTypeFilter === item.value}
                onClick={() => setCourseTypeFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <select
            className="cat-season-select"
            aria-label="Filter by offering season"
            value={seasonFilter}
            onChange={event => setSeasonFilter(event.target.value)}
          >
            <option value="">All seasons</option>
            <option value="Winter">Winter</option>
            <option value="Spring">Spring</option>
            <option value="Summer">Summer</option>
          </select>

          {hasFilters && (
            <button type="button" className="cat-clear-link" onClick={clearAllFilters}>
              Clear all
            </button>
          )}

          <div className="cat-view-toggle" role="group" aria-label="Layout view">
            <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}>
              <Icon name="menu" size={13} />Table
            </button>
            <button type="button" aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')}>
              <Icon name="grid" size={13} />Cards
            </button>
          </div>
        </div>
      </div>

      {/* Course List Action Bar */}
      <div className="cat-list-actions">
        <div className="cat-list-buttons">
          <ActionButton type="button" className="primary" disabled={busy} onClick={openCreateModal}>
            Create course
          </ActionButton>
          <ActionButton type="button" className="secondary" disabled={busy} onClick={() => setCsvImportOpen(true)}>
            Import CSV
          </ActionButton>
        </div>
        <div className="cat-list-meta">
          <label className="cat-page-size">
            <span>Per page</span>
            <select
              aria-label="Courses per page"
              value={pageSize}
              onChange={event => { setPageSize(event.target.value); setPage(1); }}
            >
              <option value="10">10</option>
              <option value="20">20</option>
              <option value="50">50</option>
              <option value="all">All</option>
            </select>
          </label>
          <span className="cat-count-pill" role="status">
            {displayedCourses.length} of {courses.length} courses
          </span>
        </div>
      </div>

      {/* Results */}
      {courseListLoading ? (
        <LoadingIndicator label="Loading course catalogue" />
      ) : !displayedCourses.length ? (
        <div className="cat-empty">
          <span className="cat-empty-icon" aria-hidden="true">
            <Icon name="book" size={24} />
          </span>
          <h3>{courses.length ? 'No matching courses' : 'No courses found'}</h3>
          <p>
            {courses.length
              ? 'Try another search query, course type, or season.'
              : 'The course catalogue is currently empty.'}
          </p>
          {courses.length ? (
            <ActionButton type="button" className="secondary" onClick={clearAllFilters}>
              Clear filters
            </ActionButton>
          ) : (
            <ActionButton type="button" className="primary" onClick={openCreateModal}>
              Create course
            </ActionButton>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="cat-table-card">
          <div className="cat-table-scroll" tabIndex={0} role="region" aria-label="Course catalogue table">
            <table className="management-table">
              <thead>
                <tr>
                  <th scope="col">Course Code</th>
                  <th scope="col">Name</th>
                  <th scope="col">Credits</th>
                  <th scope="col">Type</th>
                  <th scope="col">Faculty / Major</th>
                  <th scope="col">Semester</th>
                  <th scope="col">Season</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCourses.map(course => (
                  <tr key={course._id}>
                    <td className="cat-code-cell">{course.courseCode}</td>
                    <td>{course.title}</td>
                    <td><span className="cat-credits-badge">{course.credits} cr</span></td>
                    <td>
                      <span className="cat-type-badge" data-type={course.courseType}>
                        {course.courseType}
                      </span>
                    </td>
                    <td>{course.faculty || course.major || '—'}</td>
                    <td>{course.recommendedSemester ? `Sem ${course.recommendedSemester}` : '—'}</td>
                    <td>
                      {course.offeringSeason ? (
                        <span className="cat-season-badge" data-season={course.offeringSeason}>
                          {course.offeringSeason}
                        </span>
                      ) : '—'}
                    </td>
                    <td>
                      <div className="cat-row-actions">
                        <ActionButton className="table-action" onClick={() => openEditModal(course)} disabled={busy}>
                          <Icon name="edit" size={14} /> Edit
                        </ActionButton>
                        <ActionButton className="table-action" onClick={() => onDeleteCourse(course)} disabled={busy}>
                          <span aria-hidden="true">×</span> Delete
                        </ActionButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="cat-grid">
          {paginatedCourses.map(course => (
            <article key={course._id} className="cat-card" data-type={course.courseType}>
              <div className="cat-card-head">
                <div>
                  <h3 className="cat-card-code">{course.courseCode}</h3>
                  <p className="cat-card-title">{course.title}</p>
                </div>
                <span className="cat-credits-badge">{course.credits} cr</span>
              </div>

              <div className="cat-card-badges">
                <span className="cat-type-badge" data-type={course.courseType}>{course.courseType}</span>
                {course.offeringSeason && (
                  <span className="cat-season-badge" data-season={course.offeringSeason}>{course.offeringSeason}</span>
                )}
              </div>

              <dl className="cat-card-meta">
                <div>
                  <dt>Faculty / Major</dt>
                  <dd>{course.faculty || course.major || '—'}</dd>
                </div>
                <div>
                  <dt>Recommended</dt>
                  <dd>{course.recommendedSemester ? `Semester ${course.recommendedSemester}` : '—'}</dd>
                </div>
              </dl>

              <div className="cat-card-footer">
                <ActionButton className="table-action" onClick={() => openEditModal(course)} disabled={busy}>
                  <Icon name="edit" size={14} /> Edit
                </ActionButton>
                <ActionButton className="table-action" onClick={() => onDeleteCourse(course)} disabled={busy}>
                  <span aria-hidden="true">×</span> Delete
                </ActionButton>
              </div>
            </article>
          ))}
        </div>
      )}

      {!courseListLoading && displayedCourses.length > 0 && totalPages > 1 && (
        <nav className="cat-pagination" aria-label="Course catalogue pagination">
          <ActionButton
            type="button"
            className="secondary"
            disabled={safePage <= 1}
            onClick={() => setPage(safePage - 1)}
          >
            Previous
          </ActionButton>
          <span className="cat-page-status" role="status">
            Page {safePage} of {totalPages}
          </span>
          <ActionButton
            type="button"
            className="secondary"
            disabled={safePage >= totalPages}
            onClick={() => setPage(safePage + 1)}
          >
            Next
          </ActionButton>
        </nav>
      )}
    </section>
  );
}
