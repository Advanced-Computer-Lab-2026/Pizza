import { Children, isValidElement } from 'react';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';

function textOf(children) {
  return Children.toArray(children).map(child => typeof child === 'string' || typeof child === 'number' ? child : isValidElement(child) && child.props['aria-hidden'] !== true && child.props['aria-hidden'] !== 'true' ? textOf(child.props.children) : '').join(' ');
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

export default function ActionButton({ children, icon, showLabel = false, className = '', disabled, loading, title, ...props }) {
  const label = textOf(children).trim();
  const actionLabel = props['aria-label'] || label;
  const actionIcon = !showLabel && (/^edit\b/i.test(actionLabel) ? 'edit'
    : /^(remove|delete)\b/i.test(actionLabel) ? 'trash' : null);
  const hasIcon = Children.toArray(children).some(child => isValidElement(child) && child.type === Icon);
  const name = actionIcon || icon || (!hasIcon && !/nav|brand|link|dismiss|remove-btn|clear-search/.test(className) ? iconFor(label) : null);
  const trashButton = name === 'trash' || Children.toArray(children).some(child => isValidElement(child) && child.type === Icon && child.props.name === 'trash');
  return <button {...props} aria-label={props['aria-label'] || (actionIcon ? label : undefined)} aria-current={props['aria-current'] || (/\bnav active\b/.test(className) ? 'page' : undefined)} aria-busy={loading || props['aria-busy']} disabled={disabled} title={title || (actionIcon ? actionLabel : disabled ? 'Complete the required fields or wait for the current action to finish.' : undefined)} className={`${className} action-button${trashButton && !/\bdanger\b/.test(className) ? ' danger' : ''}`}>
    {loading ? <LoadingIndicator label={null} variant="inline" /> : name && <Icon name={name} size={16} />}{!actionIcon && children}
  </button>;
}
