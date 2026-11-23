import { Children, isValidElement } from 'react';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';

function textOf(children) {
  return Children.toArray(children).map(child => typeof child === 'string' || typeof child === 'number' ? child : isValidElement(child) ? textOf(child.props.children) : '').join(' ');
}

function iconFor(label) {
  if (/delete|remove|deactivate/i.test(label)) return 'trash';
  if (/back|return|cancel/i.test(label)) return 'arrow';
  if (/save|update|assign/i.test(label)) return 'save';
  if (/add|create/i.test(label)) return 'plus';
  if (/edit/i.test(label)) return 'edit';
  if (/search|find/i.test(label)) return 'search';
  if (/filter/i.test(label)) return 'filter';
  if (/refresh|reload|reset|clear/i.test(label)) return 'refresh';
  if (/download/i.test(label)) return 'download';
  if (/print/i.test(label)) return 'print';
  if (/view|open|details/i.test(label)) return 'external';
  if (/publish|confirm|validate|read|log in/i.test(label)) return 'check';
  return null;
}

export default function ActionButton({ children, icon, className = '', disabled, loading, title, ...props }) {
  const hasIcon = Children.toArray(children).some(child => isValidElement(child) && child.type === Icon);
  const name = icon || (!hasIcon && !/nav|brand|link|dismiss|remove-btn|clear-search/.test(className) ? iconFor(textOf(children)) : null);
  return <button {...props} aria-current={props['aria-current'] || (/\bnav active\b/.test(className) ? 'page' : undefined)} aria-busy={loading || props['aria-busy']} disabled={disabled} title={title || (disabled ? 'Complete the required fields or wait for the current action to finish.' : undefined)} className={`${className} action-button`}>
    {loading ? <LoadingIndicator label={null} variant="inline" /> : name && <Icon name={name} size={16} />}{children}
  </button>;
}
