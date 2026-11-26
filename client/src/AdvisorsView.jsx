import { useState } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisorsView.css';

function initialsOf(name) {
  return (name || 'A')
    .trim()
    .replace(/^(?:(?:prof|dr|mr|ms|mrs)\.?\s+)+/i, '')
    .split(/\s+/)
    .map(part => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export default function AdvisorsView({
  advisors,
  advisorEmail,
  lookupUser,
  lookupError,
  lookupBusy,
  createdCredentials,
  setCreatedCredentials,
  busy,
  onEmailChange,
  onAddAdvisor,
  onRemoveAdvisor,
  onRefresh
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [viewMode, setViewMode] = useState('table');

  const activeCount = advisors.filter(a => a.accountStatus === 'Active').length;
  const inactiveCount = advisors.length - activeCount;

  const query = search.trim().toLowerCase();
  const visibleAdvisors = advisors.filter(adv => {
    const matchesQuery = !query || `${adv.fullName} ${adv.email}`.toLowerCase().includes(query);
    const matchesStatus = !statusFilter || adv.accountStatus === statusFilter;
    return matchesQuery && matchesStatus;
  });

  const hasFilters = Boolean(search || statusFilter);

  return (
    <section className="adv-page" aria-label="Advisor management">
      {/* KPI Summary Strip */}
      <div className="adv-stats" aria-label="Advisor summary">
        <article className="adv-stat-card stat-black">
          <span className="adv-stat-icon" aria-hidden="true"><Icon name="people" size={20} /></span>
          <div>
            <strong>{advisors.length}</strong>
            <span>Total advisors</span>
          </div>
        </article>
        <article className="adv-stat-card stat-green">
          <span className="adv-stat-icon" aria-hidden="true"><Icon name="check" size={20} /></span>
          <div>
            <strong>{activeCount}</strong>
            <span>Active accounts</span>
          </div>
        </article>
        <article className="adv-stat-card stat-red">
          <span className="adv-stat-icon" aria-hidden="true"><Icon name="shield" size={20} /></span>
          <div>
            <strong>{inactiveCount}</strong>
            <span>Inactive accounts</span>
          </div>
        </article>
      </div>

      {/* Add Advisor Panel */}
      <section className="adv-panel" aria-labelledby="add-advisor-heading">
        <header className="adv-panel-header">
          <span className="adv-panel-icon" aria-hidden="true"><Icon name="plus" size={19} /></span>
          <h2 id="add-advisor-heading">Add an Advisor</h2>
        </header>

        <div className="adv-panel-body">
          <form onSubmit={onAddAdvisor}>
            <div className="adv-input-row">
              <div className="adv-input-field">
                <label htmlFor="advisor-email">Advisor GUC Email</label>
                <input
                  id="advisor-email"
                  type="email"
                  placeholder="e.g. tarek.mahmoud@guc.edu.eg"
                  value={advisorEmail}
                  disabled={busy}
                  onChange={e => onEmailChange(e.target.value)}
                  required
                />
              </div>
              <ActionButton
                type="submit"
                className="primary"
                disabled={busy || !lookupUser || (lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem)}
                title={
                  !lookupUser
                    ? 'Enter a GUC staff email and wait for account lookup'
                    : lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem
                      ? 'This advisor is already in the advising system'
                      : undefined
                }
              >
                {busy ? 'Adding…' : 'Add to Advising System'}
              </ActionButton>
            </div>

            {lookupBusy && <LoadingIndicator label="Looking up staff member" />}
            {lookupError && <p className="adv-lookup-error" role="alert">{lookupError}</p>}

            {lookupUser && (
              <div className="adv-preview-box">
                <div className="adv-preview-head">
                  <span className="adv-preview-kicker">Advisor Details</span>
                  <span className={`status-badge ${lookupUser.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>
                    {lookupUser.accountStatus}
                  </span>
                </div>
                <div className="adv-preview-name">{lookupUser.fullName}</div>
                <div className="adv-preview-meta">
                  <span><strong>Email:</strong> {lookupUser.email}</span>
                  <span>
                    <strong>System Status:</strong>{' '}
                    {lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem
                      ? 'Already in Advising System'
                      : 'Eligible to Add (Account will be created/activated)'}
                  </span>
                </div>
                {lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem ? (
                  <div className="adv-preview-actions">
                    <ActionButton
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() => onRemoveAdvisor(lookupUser.email, lookupUser.fullName)}
                    >
                      Remove from Advising System
                    </ActionButton>
                    <span className="field-hint" style={{ margin: 0 }}>
                      Past schedule activity history will be retained.
                    </span>
                  </div>
                ) : (
                  <p className="field-hint" style={{ margin: 0 }}>
                    Click &ldquo;Add to Advising System&rdquo; to create this account with a generated password and notify them via email.
                  </p>
                )}
              </div>
            )}
          </form>

          {createdCredentials && (
            <div className="adv-preview-box is-created" role="status">
              <div className="adv-preview-head">
                <span className="adv-preview-kicker">Advisor account created &amp; added</span>
                <ActionButton type="button" className="text-button" onClick={() => setCreatedCredentials(null)}>
                  Dismiss
                </ActionButton>
              </div>
              <div className="adv-preview-name">{createdCredentials.fullName}</div>
              <div className="adv-preview-meta">
                <span><strong>Login Email:</strong> <code>{createdCredentials.email}</code></span>
                <span><strong>Generated Password:</strong> <code>{createdCredentials.password}</code></span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Advisors Search & Filter Toolbar */}
      <div className="adv-toolbar" role="search" aria-label="Filter advisors">
        <div className="adv-search-wrap">
          <Icon name="search" size={16} className="search-icon" />
          <input
            type="search"
            aria-label="Search advisors"
            placeholder="Search advisor by name or email…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && (
            <ActionButton
              type="button"
              className="clear-search-btn"
              aria-label="Clear search"
              title="Clear search"
              onClick={() => setSearch('')}
            >
              <Icon name="close" size={14} />
            </ActionButton>
          )}
        </div>

        <div className="adv-toolbar-right">
          <div className="adv-pills" role="group" aria-label="Account status filter">
            {[['', 'All'], ['Active', 'Active'], ['Inactive', 'Inactive']].map(([val, label]) => (
              <button
                key={label}
                type="button"
                className="adv-pill"
                data-status={val || 'All'}
                aria-pressed={statusFilter === val}
                onClick={() => setStatusFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>

          {hasFilters && (
            <button type="button" className="adv-clear-link" onClick={() => { setSearch(''); setStatusFilter(''); }}>
              Clear all
            </button>
          )}

          <div className="adv-view-toggle" role="group" aria-label="Layout view">
            <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}>
              <Icon name="menu" size={13} />Table
            </button>
            <button type="button" aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')}>
              <Icon name="grid" size={13} />Cards
            </button>
          </div>

          <span className="adv-count-pill" role="status">
            {visibleAdvisors.length} of {advisors.length} advisors
          </span>

          <ActionButton type="button" className="secondary" disabled={busy} onClick={onRefresh}>
            Refresh
          </ActionButton>
        </div>
      </div>

      {/* Advisors Directory Results */}
      {!visibleAdvisors.length ? (
        <div className="adv-empty">
          <h3>{advisors.length ? 'No matching advisors' : 'No advisors in advising system'}</h3>
          <p>{advisors.length ? 'Try another search query or status filter.' : 'Add an advisor using the form above.'}</p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="adv-table-card">
          <div className="adv-table-scroll" tabIndex={0} role="region" aria-label="Active advisors table">
            <table className="management-table">
              <thead>
                <tr>
                  <th scope="col">Full Name</th>
                  <th scope="col">GUC Email</th>
                  <th scope="col">Advising Status</th>
                  <th scope="col">Account</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleAdvisors.map(adv => (
                  <tr key={adv.id}>
                    <td>
                      <span className="adv-person">
                        <span className="adv-avatar" aria-hidden="true">{initialsOf(adv.fullName)}</span>
                        <strong>{adv.fullName}</strong>
                      </span>
                    </td>
                    <td>{adv.email}</td>
                    <td><span className="status-badge badge-active">In Advising System</span></td>
                    <td>
                      <span className={`status-badge ${adv.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>
                        {adv.accountStatus}
                      </span>
                    </td>
                    <td>
                      <ActionButton
                        className="secondary danger"
                        style={{ padding: '6px 14px', fontSize: '12px' }}
                        disabled={busy}
                        onClick={() => onRemoveAdvisor(adv.email, adv.fullName)}
                      >
                        Remove
                      </ActionButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="adv-grid">
          {visibleAdvisors.map(adv => (
            <article key={adv.id} className="adv-card">
              <div className="adv-card-head">
                <span className="adv-avatar" aria-hidden="true">{initialsOf(adv.fullName)}</span>
                <div>
                  <h3>{adv.fullName}</h3>
                  <span className="adv-card-email">{adv.email}</span>
                </div>
              </div>
              <div className="adv-card-badges">
                <span className="status-badge badge-active">In Advising System</span>
                <span className={`status-badge ${adv.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>
                  {adv.accountStatus}
                </span>
              </div>
              <div className="adv-card-footer">
                <ActionButton
                  className="secondary danger"
                  style={{ padding: '6px 14px', fontSize: '12px' }}
                  disabled={busy}
                  onClick={() => onRemoveAdvisor(adv.email, adv.fullName)}
                >
                  Remove
                </ActionButton>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

