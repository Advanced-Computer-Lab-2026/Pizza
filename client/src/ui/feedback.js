export function showToast(message, tone = 'success') {
  if (typeof window !== 'undefined' && message) {
    window.dispatchEvent(new CustomEvent('portal:toast', { detail: { message, tone } }));
  }
}

// confirmLabel/cancelLabel let a dialog name its actions (e.g. "Withdraw request" / "Keep request").
export function askToConfirm(message, { title = 'Confirm this action', destructive = false, confirmLabel = 'Confirm action', cancelLabel = 'Cancel' } = {}) {
  if (typeof window === 'undefined') return Promise.resolve(false);
  return new Promise(resolve => {
    window.dispatchEvent(new CustomEvent('portal:confirm', {
      detail: { message, title, destructive, confirmLabel, cancelLabel, resolve }
    }));
  });
}
