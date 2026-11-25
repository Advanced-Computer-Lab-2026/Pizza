import { useEffect, useId, useRef, useState } from 'react';
import { countDirectoryResults } from './studentDirectoryCount';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';

const countFormat = new Intl.NumberFormat('en-GB');

function renderOption(option) {
  const { value, label } = typeof option === 'string' ? { value: option, label: option } : option;
  return <option key={value} value={value}>{label}</option>;
}

function DirectoryFilterField({ field, value, disabled, onChange }) {
  return <label className="directory-filter-field">
    {field.label}
    <select value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="">{field.placeholder}</option>
      {field.options?.map(renderOption)}
      {field.optionGroups?.map(({ group, items }) => <optgroup key={group} label={group}>{items.map(renderOption)}</optgroup>)}
    </select>
  </label>;
}

function selectedLabel(field, value) {
  const matching = field.options?.find(option => option.value === value)
    || field.optionGroups?.flatMap(group => group.items).find(option => option.value === value);
  return matching?.label || value;
}

export default function StudentDirectoryFilters({ groups, quickFields, values, directoryPath, search, onApply, busy, unavailable, error }) {
  const [draft, setDraft] = useState(null);
  const [countPreview, setCountPreview] = useState(null);
  const drawer = useRef(null);
  const headingId = useId();
  const fields = groups.flatMap(group => group.fields);
  const applied = Object.fromEntries(fields.map(field => [field.name, values[field.name] ?? '']));
  const active = fields.filter(field => applied[field.name]);
  const empty = Object.fromEntries(fields.map(field => [field.name, '']));
  const draftValues = draft ?? applied;
  const disabled = busy || unavailable;
  const countQuery = draft === null ? null : new URLSearchParams(
    Object.entries({ ...draft, search }).filter(([, value]) => Boolean(value))
  ).toString();
  const preview = countPreview?.query === countQuery ? countPreview : null;
  const total = preview?.total;
  const showLabel = total != null
    ? `Show ${countFormat.format(total)} ${total === 1 ? 'result' : 'results'}`
    : preview || unavailable ? 'Show results' : 'Show … results';

  useEffect(() => {
    if (countQuery === null || unavailable) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const total = await countDirectoryResults(directoryPath, countQuery, () => current);
        if (current) setCountPreview({ query: countQuery, total });
      } catch {
        if (current) setCountPreview({ query: countQuery, total: null });
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [countQuery, directoryPath, unavailable]);

  function openDrawer() {
    setDraft(applied);
    drawer.current.showModal();
  }

  return <section className="student-filter-card directory-filter-bar" aria-label="Student filters">
    <div className="directory-quick-filters">
      {quickFields.map(name => <DirectoryFilterField key={name} field={fields.find(field => field.name === name)}
        value={applied[name]} disabled={disabled} onChange={value => onApply({ ...applied, [name]: value })} />)}
      <ActionButton type="button" className="directory-all-filters" icon="filter" aria-haspopup="dialog" onClick={openDrawer}>
        All filters
        {active.length > 0 && <span className="directory-filter-count" aria-label={`${active.length} active`}>{active.length}</span>}
      </ActionButton>
    </div>

    {active.length > 0 && <div className="filter-footer-row">
      <div className="active-tags-container" role="group" aria-label="Active filters">
        {active.map(field => <span key={field.name} className="active-tag-chip">
          <span className="tag-val">{field.label} · {selectedLabel(field, applied[field.name])}</span>
          <ActionButton type="button" className="tag-remove-btn" disabled={disabled} aria-label={`Remove ${field.label} filter`}
            onClick={() => onApply({ ...applied, [field.name]: '' })}><Icon name="close" size={13} /></ActionButton>
        </span>)}
      </div>
      <ActionButton type="button" className="text-button directory-filter-clear" disabled={disabled} onClick={() => onApply(empty)}>
        Clear filters
      </ActionButton>
    </div>}
    {error && <p className="alert error directory-filter-error" role="alert">{error}</p>}

    <dialog className="directory-filter-drawer" ref={drawer} aria-labelledby={headingId}
      onClose={() => {
        setDraft(null);
        setCountPreview(null);
      }} onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
      <header className="directory-drawer-header">
        <span className="student-filter-icon"><Icon name="filter" size={19} /></span>
        <h2 id={headingId}>All filters</h2>
        <ActionButton type="button" className="directory-drawer-close" icon="close" aria-label="Close filters"
          onClick={() => drawer.current.close()} />
      </header>
      <form onSubmit={event => {
        event.preventDefault();
        if (disabled) return;
        drawer.current.close();
        onApply(draftValues);
      }}>
        <div className="directory-drawer-body">
          {groups.map(group => <fieldset className="student-filter-group" key={group.title}>
            <legend>{group.title}</legend>
            <div className="directory-drawer-grid">
              {group.fields.map(field => <DirectoryFilterField key={field.name} field={field} disabled={disabled}
                value={draftValues[field.name]} onChange={value => setDraft({ ...draftValues, [field.name]: value })} />)}
            </div>
          </fieldset>)}
        </div>
        <footer className="directory-drawer-footer">
          {preview?.total === null && <span className="directory-count-status" role="status">Count unavailable</span>}
          <ActionButton type="button" className="secondary" disabled={disabled || !Object.values(draftValues).some(Boolean)}
            onClick={() => setDraft(empty)}>Clear all</ActionButton>
          <ActionButton type="submit" className="primary" disabled={disabled} icon="forward" aria-live="polite">{showLabel}</ActionButton>
        </footer>
      </form>
    </dialog>
  </section>;
}
