import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { navigationGroupsFor } from '../workspaceNavigation';

export default function WorkspaceSearch({ profile, onNavigate }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    function shortcut(event) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setQuery('');
      dialog.current?.showModal();
      input.current?.focus();
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  const term = query.trim().toLowerCase();
  const groups = [...navigationGroupsFor(profile), { label: 'Account', pages: [{ tab: 'profile', label: 'My profile', icon: 'user' }] }]
    .map(group => ({ ...group, pages: group.pages.filter(page => term.split(/\s+/).every(word => `${group.label} ${page.label}`.toLowerCase().includes(word))) }))
    .filter(group => group.pages.length);

  return <>
    <button type="button" className="workspace-search-trigger" aria-label="Find a page" title="Find a page (Ctrl+K)" onClick={() => {
      setQuery(''); dialog.current.showModal(); input.current.focus();
    }}><Icon name="search" size={19} /><span>Find a page</span><kbd>Ctrl K</kbd></button>
    <dialog ref={dialog} className="workspace-search-dialog" aria-labelledby="page-search-title">
      <header><h2 id="page-search-title">Find a page</h2><button type="button" className="workspace-icon-button" aria-label="Close page search" onClick={() => dialog.current.close()}><Icon name="close" /></button></header>
      <div className="workspace-search-input"><Icon name="search" size={19} /><input ref={input} type="search" aria-label="Search workspace pages" placeholder="Search schedules, advising, and more" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); dialog.current.querySelector('.workspace-search-result')?.focus(); }
        if (event.key === 'Enter' && groups.length) {
          dialog.current.close();
          onNavigate(groups[0].pages[0].tab);
        }
      }} /></div>
      <div className="workspace-search-results" onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        const rows = [...dialog.current.querySelectorAll('.workspace-search-result')];
        const index = rows.indexOf(document.activeElement);
        if (index < 0) return;
        event.preventDefault();
        const next = index + (event.key === 'ArrowDown' ? 1 : -1);
        (next < 0 ? input.current : rows[Math.min(next, rows.length - 1)])?.focus();
      }}>
        {groups.length ? groups.map(group => <section key={group.label} aria-label={group.label}><p>{group.label}</p>
          {group.pages.map(item => <button type="button" className="workspace-search-result" key={item.tab} onClick={() => {
            dialog.current.close();
            onNavigate(item.tab);
          }}>
            <Icon name={item.icon} /><span>{item.label}</span><Icon name="chevron" size={14} />
          </button>)}
        </section>) : <p role="status" className="workspace-search-empty">No pages match. Try a different name.</p>}
      </div>
    </dialog>
  </>;
}
