import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { useEffect, useState } from 'react';
import { api } from './api';
import { askToConfirm } from './ui/feedback';
import CourseOfferingCreate from './CourseOfferingCreate';
import CourseOfferingDuplicate from './CourseOfferingDuplicate';
import './CourseOfferingsView.css';

const components = ['Lecture', 'Tutorial', 'Lab'];
const meetingsFor = slot => slot.meetings?.length ? slot.meetings : [slot];
const names = instructors => instructors.filter(Boolean).map(instructor => instructor.fullName || 'Staff member').join(', ') || 'Not assigned';
const termLabel = term => term ? `${term.year} ${term.season} (${term.termCode})` : 'Term unavailable';

function PublicationStatus({ published }) {
  return <span className={`status-badge ${published ? 'badge-active' : 'badge-inactive'}`}>{published ? 'Published' : 'Unpublished draft'}</span>;
}

export default function CourseOfferingsView({ onError, draftOwner }) {
  const [duplicating, setDuplicating] = useState(false);
  const [query, setQuery] = useState('');
  const [publication, setPublication] = useState('');
  const [terms, setTerms] = useState(null);
  const [termError, setTermError] = useState('');
  const [termRefresh, setTermRefresh] = useState(0);
  const [termId, setTermId] = useState('');
  const [offerings, setOfferings] = useState(null);
  const [listError, setListError] = useState('');
  const [listRefresh, setListRefresh] = useState(0);
  const [offeringId, setOfferingId] = useState('');
  const [offering, setOffering] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [publicationBusy, setPublicationBusy] = useState(false);
  const [publicationError, setPublicationError] = useState('');
  const [viewMode, setViewMode] = useState('table');
  const filteredOfferings = (offerings || []).filter(item =>
    (!publication || Boolean(item.isPublished) === (publication === 'published'))
    && `${item.course?.courseCode} ${item.course?.title} ${names(item.instructors)}`.toLowerCase().includes(query.trim().toLowerCase())
  );
  const publishedCount = (offerings || []).filter(item => item.isPublished).length;
  const draftCount = (offerings || []).length - publishedCount;
  const hasFilters = Boolean(query || publication);

  useEffect(() => {
    let active = true;
    api('/academic-terms').then(data => { if (active) setTerms(data.terms); }).catch(err => {
      if (active) { setTerms([]); setTermError(err.message); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [termRefresh, onError]);

  useEffect(() => {
    if (!termId) return;
    let active = true;
    api('/course-offerings?term=' + encodeURIComponent(termId)).then(data => {
      if (active) setOfferings(data.offerings);
    }).catch(err => {
      if (active) { setOfferings([]); setListError(err.message); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [termId, listRefresh, onError]);

  useEffect(() => {
    if (!offeringId || !termId) return;
    let active = true;
    api('/course-offerings/' + encodeURIComponent(offeringId) + '?term=' + encodeURIComponent(termId)).then(data => {
      if (active) setOffering(data.offering);
    }).catch(err => {
      if (active) { setDetailError(err.message); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [offeringId, termId, detailRefresh, onError]);

  function chooseTerm(id) {
    setTermId(id); setOfferings(null); setListError('');
    setOfferingId(''); setOffering(null); setDetailError('');
  }

  function refreshList() {
    setOfferings(null); setListError(''); setListRefresh(value => value + 1);
  }

  function openOffering(id) {
    setOfferingId(id); setOffering(null); setDetailError(''); setNotice('');
    setDeleteError('');
  }

  function saved(updated) {
    setOffering(updated); setEditing(null); setNotice('Changes saved successfully.');
    setTermId(updated.term._id); setOfferings(null); setListError(''); setListRefresh(value => value + 1);
  }

  async function remove(slot) {
    const label = slot ? `${slot.type} group ${slot.groupNumber}` : `${offering.course?.courseCode || 'this course'} offering`;
    if (!await askToConfirm(`Delete ${label}? ${slot ? 'All weekly meetings in this group will be removed.' : 'All lecture, tutorial and lab groups will be removed.'} This cannot be undone.`, { title: 'Delete offering', destructive: true })) return;
    setDeleting(true); setDeleteError(''); setNotice('');
    try {
      const data = await api('/course-offerings/' + encodeURIComponent(offering._id) +
        (slot ? '/slots/' + encodeURIComponent(slot.slotId) : ''), {
        method: 'DELETE', body: { expectedVersion: offering.__v || 0 }
      });
      if (slot) setOffering(data.offering);
      else { setOfferingId(''); setOffering(null); setDetailError(''); }
      setNotice(data.message); refreshList();
    } catch (err) {
      setDeleteError(err.message);
      if (err.status === 401) onError(err);
    } finally { setDeleting(false); }
  }

  async function updatePublication() {
    if (!offering) return;
    const nextPublished = !offering.isPublished;
    setPublicationBusy(true);
    setPublicationError('');
    setNotice('');

    try {
      const data = await api(
        '/course-offerings/' + encodeURIComponent(offering._id) + '/publication',
        {
          method: 'PATCH',
          body: {
            isPublished: nextPublished,
            expectedVersion: offering.__v || 0
          }
        }
      );
      setOffering(data.offering);
      setNotice(data.message);
      refreshList();
    } catch (err) {
      setPublicationError(err.message);
      if (err.status === 401) onError(err);
    } finally {
      setPublicationBusy(false);
    }
  }

  const selectedTerm = terms?.find(term => term._id === termId);
  const loadingDetails = offeringId && !offering && !detailError;

  if (duplicating) return <CourseOfferingDuplicate terms={terms || []} initialTarget={termId} onError={onError}
    onBack={() => setDuplicating(false)} onReview={target => { chooseTerm(target); setQuery(''); setPublication(''); setNotice('Copied offerings are unpublished drafts. Review their meetings and conflicts before publishing.'); setDuplicating(false); setListRefresh(value => value + 1); }} />;

  if (editing && offering) return <section className="offering-browser">
    <h2>{editing.slotId ? 'Edit slot' : 'Edit offering'} — {offering.course?.courseCode}</h2>
    <CourseOfferingCreate draftOwner={draftOwner} key={editing.slotId || offering._id} offering={offering} slotId={editing.slotId} onError={onError} onSaved={saved} onCancel={() => setEditing(null)} onReload={() => { setEditing(null); setOffering(null); setDetailError(''); setDetailRefresh(value => value + 1); }} />
  </section>;

  if (offeringId) return <section className="off-page" aria-busy={Boolean(loadingDetails || deleting)}>
    <div className="off-detail-topbar">
      <ActionButton type="button" className="secondary" disabled={deleting} onClick={() => { setOfferingId(''); setOffering(null); setDetailError(''); setDeleteError(''); }}>Back to term offerings</ActionButton>
      <ActionButton type="button" className="secondary" disabled={Boolean(loadingDetails || deleting)} onClick={() => { setOffering(null); setDetailError(''); setDeleteError(''); setDetailRefresh(value => value + 1); }}>Refresh details</ActionButton>
    </div>
    {loadingDetails && <LoadingIndicator label="Loading offering details" />}
    {detailError && <p className="alert error" role="alert">{detailError}</p>}
    {deleteError && <p className="alert error" role="alert">{deleteError}</p>}
    {publicationError && <p className="alert error" role="alert">{publicationError}</p>}
    {deleting && <p role="status">Deleting…</p>}
    {publicationBusy && <p role="status">{offering?.isPublished ? 'Unpublishing…' : 'Publishing…'}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {offering && <>
      <div className="off-detail-card">
        <header className="off-detail-banner">
          <h2>{offering.course?.courseCode || 'Course unavailable'} — {offering.course?.title || 'Catalogue record unavailable'}</h2>
          <PublicationStatus published={offering.isPublished} />
        </header>
        <div className="off-detail-body">
          {!offering.isPublished && <p className="muted">This offering is unpublished and cannot be used for scheduling.</p>}
          <div className="offering-actions">
            <ActionButton
              type="button"
              className="primary"
              disabled={deleting || publicationBusy}
              onClick={updatePublication}
            >
              {publicationBusy
                ? (offering.isPublished ? 'Unpublishing…' : 'Publishing…')
                : (offering.isPublished ? 'Unpublish offering' : 'Publish offering')}
            </ActionButton>
            <ActionButton type="button" className="secondary" disabled={deleting || publicationBusy} onClick={() => { setEditing({ slotId: null }); setNotice(''); setDeleteError(''); setPublicationError(''); }}>Edit offering</ActionButton>
            <ActionButton type="button" className="secondary danger" disabled={deleting || publicationBusy || offering.slots.some(slot => slot.assignedCount > 0)} onClick={() => remove()} >Delete offering</ActionButton>
          </div>
          {offering.slots.some(slot => slot.assignedCount > 0) && <p className="muted">Move or remove assigned students before deleting this offering.</p>}
          <dl className="off-detail-facts">
            <div><dt>Academic year and term</dt><dd>{termLabel(offering.term)}</dd></div>
            <div><dt>Credit hours</dt><dd>{offering.course?.credits ?? 'Unavailable'}</dd></div>
            <div><dt>Assigned instructors</dt><dd>{offering.instructors.filter(Boolean).length ? offering.instructors.filter(Boolean).map(instructor => <div key={instructor._id}>{instructor.fullName}<br /><a href={'mailto:' + instructor.email}>{instructor.email}</a></div>) : 'Not assigned'}</dd></div>
            <div><dt>Eligible majors and semesters</dt><dd>{offering.eligibleGroups.length ? offering.eligibleGroups.map((group, index) => <div key={group._id || index}>{group.major} — semester {group.semester}</div>) : 'None specified'}</dd></div>
            <div><dt>Section</dt><dd>{offering.section}</dd></div>
            <div><dt>Total groups</dt><dd>{offering.slots.length}</dd></div>
          </dl>
        </div>
      </div>
      {components.map(type => {
        const slots = offering.slots.filter(slot => slot.type === type).sort((a, b) => a.groupNumber - b.groupNumber);
        return <section className="off-component-card" data-comp={type} key={type}>
          <div className="off-component-head">
            <h2>{type} groups</h2>
            <span className="off-slots-pill">{slots.length} {slots.length === 1 ? 'group' : 'groups'}</span>
          </div>
          {!slots.length ? <p className="muted">No {type.toLowerCase()} groups recorded for this offering.</p> : <div className="offering-table-scroll"><table className="management-table">
            <thead><tr><th scope="col">Group</th><th scope="col">Weekly meetings</th><th scope="col">Instructor(s)</th><th scope="col">Maximum</th><th scope="col">Assigned</th><th scope="col">Remaining</th><th scope="col">Actions</th></tr></thead>
            <tbody>{slots.map(slot => {
              const rem = slot.remainingCapacity ?? (slot.maxCapacity - (slot.assignedCount || 0));
              const capClass = rem <= 0 ? 'is-full' : rem <= 5 ? 'is-low' : 'is-open';
              return <tr key={slot.slotId}>
                <td><strong>Group {slot.groupNumber}</strong></td>
                <td><ul className="offering-meetings">{meetingsFor(slot).map((meeting, index) => <li key={index}>
                  <strong>{meeting.day}</strong> {meeting.startTime}–{meeting.endTime}
                  <span>Room: {meeting.room}</span>
                  {meeting.instructor && <span>Instructor: {meeting.instructor.fullName} ({meeting.instructor.email})</span>}
                </li>)}</ul></td>
                <td>{slot.instructor ? <>{slot.instructor.fullName}<br /><a href={'mailto:' + slot.instructor.email}>{slot.instructor.email}</a></> : names(offering.instructors)}</td>
                <td>{slot.maxCapacity}</td><td>{slot.assignedCount}</td>
                <td><span className={`off-cap-pill ${capClass}`}>{rem}</span></td>
                <td><div className="offering-actions">
                  <ActionButton type="button" className="secondary" disabled={deleting} aria-label={`Edit ${slot.type} group ${slot.groupNumber}`} onClick={() => { setEditing({ slotId: slot.slotId }); setNotice(''); setDeleteError(''); }}>Edit slot</ActionButton>
                  <ActionButton type="button" className="secondary danger" disabled={deleting || slot.assignedCount > 0} aria-label={`Delete ${slot.type} group ${slot.groupNumber}`} onClick={() => remove(slot)}>Delete slot</ActionButton>
                </div>{slot.assignedCount > 0 && <p className="muted">Move or remove assignments first.</p>}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        </section>;
      })}
      <p className="muted">Remaining seats are calculated separately for each group. Multiple meetings in a group share the same capacity.</p>
    </>}
  </section>;

  return <section className="off-page" aria-busy={terms === null || Boolean(termId && offerings === null)}>
    {notice && <p className="alert success" role="status">{notice}</p>}

    <header className="off-hero">
      <div className="off-term-picker">
        <label htmlFor="offering-view-term">Academic year and term
          <select id="offering-view-term" value={termId} disabled={terms === null} onChange={event => chooseTerm(event.target.value)}>
            <option value="">Select an academic term</option>
            {terms?.map(term => <option key={term._id} value={term._id}>{termLabel(term)}</option>)}
          </select>
        </label>
      </div>
      <div className="off-hero-actions">
        <ActionButton type="button" className="primary off-btn-gold" disabled={!terms || terms.length < 2} title={!terms || terms.length < 2 ? 'At least two academic terms are needed to duplicate offerings.' : undefined} onClick={() => setDuplicating(true)}>Duplicate course offerings</ActionButton>
        <ActionButton type="button" className="secondary off-btn-ghost" disabled={!termId || offerings === null} onClick={refreshList}>Refresh offerings</ActionButton>
        <ActionButton type="button" className="secondary off-btn-ghost" disabled={terms === null} onClick={() => { chooseTerm(''); setTerms(null); setTermError(''); setTermRefresh(value => value + 1); }}>Refresh terms</ActionButton>
      </div>
    </header>

    {terms === null && <LoadingIndicator label="Loading academic terms" />}
    {termError && <p className="alert error" role="alert">{termError}</p>}
    {terms?.length === 0 && !termError && <div className="off-empty"><span className="off-empty-icon" aria-hidden="true"><Icon name="calendar" size={24} /></span><h3>No academic terms yet</h3><p>Create an academic term, then refresh the terms here.</p></div>}
    {Boolean(terms?.length) && !termId && <div className="off-empty"><span className="off-empty-icon" aria-hidden="true"><Icon name="book" size={24} /></span><h3>Choose an academic term</h3><p>Select a term above to view its published offerings and unpublished drafts.</p></div>}

    {termId && <>
      {offerings !== null && (
        <div className="off-stats" aria-label="Course offerings summary">
          <article className="off-stat-card stat-black">
            <span className="off-stat-icon" aria-hidden="true"><Icon name="book" size={20} /></span>
            <div><strong>{offerings.length}</strong><span>Total offerings</span></div>
          </article>
          <article className="off-stat-card stat-green">
            <span className="off-stat-icon" aria-hidden="true"><Icon name="check" size={20} /></span>
            <div><strong>{publishedCount}</strong><span>Published</span></div>
          </article>
          <article className="off-stat-card stat-gold">
            <span className="off-stat-icon" aria-hidden="true"><Icon name="clock" size={20} /></span>
            <div><strong>{draftCount}</strong><span>Unpublished drafts</span></div>
          </article>
        </div>
      )}

      <div className="off-toolbar" role="search" aria-label="Filter course offerings">
        <div className="off-search-wrap">
          <Icon name="search" size={16} className="search-icon" />
          <input type="search" aria-label="Search offerings" value={query} onChange={event => setQuery(event.target.value)} placeholder="Course code, title, or instructor…" />
          {query && <ActionButton type="button" className="clear-search-btn" aria-label="Clear search" title="Clear search" onClick={() => setQuery('')}><Icon name="close" size={14} /></ActionButton>}
        </div>

        <div className="off-toolbar-right">
          <div className="off-pills" role="group" aria-label="Publication status">
            {[['', 'All'], ['published', 'Published'], ['draft', 'Unpublished draft']].map(([val, label]) => (
              <button key={label} type="button" className="off-pill" data-pub={val || 'all'} aria-pressed={publication === val} onClick={() => setPublication(val)}>{label}</button>
            ))}
          </div>

          {hasFilters && <button type="button" className="off-clear-link" onClick={() => { setQuery(''); setPublication(''); }}>Clear all</button>}

          <div className="off-view-toggle" role="group" aria-label="Layout view">
            <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}><Icon name="menu" size={13} />Table</button>
            <button type="button" aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')}><Icon name="grid" size={13} />Cards</button>
          </div>

          {offerings !== null && <span className="off-count-pill" role="status">{filteredOfferings.length} of {offerings.length} offerings</span>}
        </div>
      </div>

      {offerings === null && <LoadingIndicator label="Loading course offerings" />}
      {listError && <p className="alert error" role="alert">{listError}</p>}
      {offerings?.length === 0 && !listError && <div className="off-empty"><span className="off-empty-icon" aria-hidden="true"><Icon name="book" size={24} /></span><h3>No offerings for this term</h3><p>Create a course offering from the catalogue or duplicate offerings from a previous term.</p></div>}
      {Boolean(offerings?.length) && !filteredOfferings.length && <div className="off-empty"><span className="off-empty-icon" aria-hidden="true"><Icon name="search" size={24} /></span><h3>No matching offerings</h3><p>Try another course code, title, instructor, or publication status.</p><ActionButton type="button" className="secondary" onClick={() => { setQuery(''); setPublication(''); }}>Clear filters</ActionButton></div>}

      {Boolean(filteredOfferings.length) && (viewMode === 'table' ? (
        <div className="off-table-card">
          <div className="off-table-header">
            <span className="off-term-chip"><Icon name="calendar" size={13} />{termLabel(selectedTerm)}</span>
          </div>
          <div className="offering-table-scroll"><table className="management-table">
            <thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col">Publication status</th><th scope="col">Instructors</th><th scope="col">Eligible groups</th><th scope="col">Slots</th><th scope="col">Details</th></tr></thead>
            <tbody>{filteredOfferings.map(item => <tr key={item._id}>
              <td className="off-code-cell">{item.course?.courseCode || 'Unavailable'}</td>
              <td>{item.course?.title || 'Catalogue record unavailable'}</td>
              <td><PublicationStatus published={item.isPublished} /></td>
              <td>{names(item.instructors)}</td>
              <td>{item.eligibleGroups.map(group => `${group.major} / semester ${group.semester}`).join(', ') || 'None specified'}</td>
              <td><span className="off-slots-pill">{item.slots.length}</span></td>
              <td><ActionButton type="button" className="secondary" aria-label={`View details for ${item.course?.courseCode || 'course offering'}`} onClick={() => openOffering(item._id)}>View details</ActionButton></td>
            </tr>)}</tbody>
          </table></div>
        </div>
      ) : (
        <div className="off-grid">
          {filteredOfferings.map(item => (
            <article key={item._id} className="off-card" data-published={String(Boolean(item.isPublished))}>
              <div className="off-card-head">
                <div>
                  <h3 className="off-card-code">{item.course?.courseCode || 'Unavailable'}</h3>
                  <p className="off-card-title">{item.course?.title || 'Catalogue record unavailable'}</p>
                </div>
                <PublicationStatus published={item.isPublished} />
              </div>
              <dl className="off-card-meta">
                <div><dt>Instructors</dt><dd>{names(item.instructors)}</dd></div>
                <div><dt>Eligible groups</dt><dd>{item.eligibleGroups.map(group => `${group.major} / sem ${group.semester}`).join(', ') || 'None specified'}</dd></div>
              </dl>
              <div className="off-card-footer">
                <span className="off-slots-pill">{item.slots.length} {item.slots.length === 1 ? 'slot' : 'slots'}</span>
                <ActionButton type="button" className="secondary" aria-label={`View details for ${item.course?.courseCode || 'course offering'}`} onClick={() => openOffering(item._id)}>View details</ActionButton>
              </div>
            </article>
          ))}
        </div>
      ))}
    </>}
  </section>;
}
