import { useEffect, useRef, useState } from 'react';

let nextToastId = 0;

export default function FeedbackLayer() {
  const [toasts, setToasts] = useState([]);
  const [confirmation, setConfirmation] = useState(null);
  const dialog = useRef(null);
  const confirmationQueue = useRef([]);
  const timers = useRef(new Set());
  const hovered = useRef(false);

  useEffect(() => {
    const activeTimers = timers.current;
    const onToast = event => {
      const item = { id: ++nextToastId, ...event.detail };
      setToasts(current => [...current.filter(toast => toast.message !== item.message).slice(-3), item]);
      if (item.tone !== 'error') {
        const dismiss = () => {
          if (hovered.current) { const timer = window.setTimeout(dismiss, 1500); activeTimers.add(timer); return; }
          setToasts(current => current.filter(toast => toast.id !== item.id));
        };
        const timer = window.setTimeout(dismiss, 8000);
        activeTimers.add(timer);
      }
    };
    const onConfirm = event => {
      confirmationQueue.current.push(event.detail);
      if (confirmationQueue.current.length === 1) setConfirmation(event.detail);
    };
    window.addEventListener('portal:toast', onToast);
    window.addEventListener('portal:confirm', onConfirm);
    return () => {
      window.removeEventListener('portal:toast', onToast);
      window.removeEventListener('portal:confirm', onConfirm);
      activeTimers.forEach(window.clearTimeout);
      activeTimers.clear();
      confirmationQueue.current.forEach(item => item.resolve(false));
      confirmationQueue.current = [];
    };
  }, []);

  useEffect(() => {
    if (confirmation && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [confirmation]);

  function finish(answer) {
    dialog.current?.close();
    confirmation?.resolve(answer);
    confirmationQueue.current.shift();
    setConfirmation(confirmationQueue.current[0] || null);
  }

  return <>
    <div className="toast-stack" aria-label="Messages" onMouseEnter={() => { hovered.current = true; }} onMouseLeave={() => { hovered.current = false; }} onFocusCapture={() => { hovered.current = true; }} onBlurCapture={() => { hovered.current = false; }}>
      {toasts.map(item => <div className={`toast toast-${item.tone || 'success'}`} role={item.tone === 'error' ? 'alert' : 'status'} key={item.id}>
        <span className="toast-symbol" aria-hidden="true">{item.tone === 'error' ? '!' : item.tone === 'info' ? 'i' : '✓'}</span>
        <span className="toast-copy"><strong>{item.tone === 'error' ? 'Action needs attention' : item.tone === 'info' ? 'Draft update' : 'Action completed'}</strong><span>{item.message}</span></span>
        <button type="button" className="toast-dismiss" aria-label="Dismiss message" onClick={() => setToasts(current => current.filter(toast => toast.id !== item.id))}>×</button>
      </div>)}
    </div>
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-heading" aria-describedby="confirm-description" onCancel={event => { event.preventDefault(); finish(false); }}>
      {confirmation && <>
        <span className="confirm-mark" aria-hidden="true">?</span>
        <h2 id="confirm-heading">{confirmation.title}</h2>
        <p id="confirm-description">{confirmation.message}</p>
        <div className="confirm-actions">
          <button type="button" className="secondary" autoFocus onClick={() => finish(false)}>{confirmation.cancelLabel || 'Cancel'}</button>
          <button type="button" className={confirmation.destructive ? 'danger' : 'primary'} onClick={() => finish(true)}>{confirmation.confirmLabel || 'Confirm action'}</button>
        </div>
      </>}
    </dialog>
  </>;
}
