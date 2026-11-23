import { useId } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import './RecordsPages.css';

export default function RecordsFilters({ searchLabel, placeholder, search, onSearchChange, filterCount, onClear, children }) {
  const searchId = useId();
  const filtersId = useId();
  return <div className="records-controls">
    <div className="student-search-panel records-search" role="search" aria-labelledby={`${searchId}-label`}>
      <label id={`${searchId}-label`} htmlFor={searchId}>{searchLabel}</label>
      <div className="search-input-wrapper">
        <Icon name="search" size={17} className="search-icon" />
        <input id={searchId} className="search-input-field" type="search" placeholder={placeholder}
          value={search} onChange={event => onSearchChange(event.target.value)} />
        {search && <ActionButton type="button" className="clear-search-btn" aria-label="Clear search" title="Clear search"
          onClick={() => {
            document.getElementById(searchId)?.focus();
            onSearchChange('');
          }}><Icon name="close" size={16} /></ActionButton>}
      </div>
    </div>
    <div className="records-filter-panel" role="group" aria-labelledby={filtersId}>
      <div className="records-filter-heading">
        <span className="student-filter-icon"><Icon name="filter" size={16} /></span>
        <h2 id={filtersId}>Filters</h2>
        {filterCount > 0 && <span className="active-filter-badge">{filterCount} active</span>}
        <ActionButton type="button" className="secondary records-filter-clear" disabled={!search && !filterCount}
          onClick={onClear}>Clear all</ActionButton>
      </div>
      <div className="records-filter-fields">{children}</div>
    </div>
  </div>;
}
