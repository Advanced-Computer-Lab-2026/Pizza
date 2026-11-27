import { useSyncExternalStore } from 'react';
import { hasPendingApiReads, subscribeToApiReads } from '../apiReadActivity';
import './LoadingIndicator.css';

export default function LoadingIndicator({ label = 'Loading', variant = 'section' }) {
  return <span className="portal-loader" data-variant={variant} role={label ? 'status' : undefined}>
    <span className="portal-loader-flag" aria-hidden="true"><span /><span /><span /></span>
    {label && <span className="portal-loader-label">{label}</span>}
  </span>;
}

export function ApiReadIndicator() {
  const pending = useSyncExternalStore(subscribeToApiReads, hasPendingApiReads);
  return pending ? <div className="portal-read-progress" role="progressbar" aria-label="Loading data" /> : null;
}
