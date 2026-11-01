export function showToast(message, tone = 'success') {
  if (typeof window !== 'undefined' && message) {
    window.dispatchEvent(new CustomEvent('portal:toast', { detail: { message, tone } }));
  }
}

export function askToConfirm(message, { title = 'Confirm this action', destructive = false } = {}) {
  if (typeof window === 'undefined') return Promise.resolve(false);
  return new Promise(resolve => {
    window.dispatchEvent(new CustomEvent('portal:confirm', {
      detail: { message, title, destructive, resolve }
    }));
  });
}
