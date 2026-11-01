import { useMemo, useState } from 'react';
import { showToast } from './feedback';
export function useLocalDraft(key) {
  const initial = useMemo(() => {
    try { return key ? JSON.parse(localStorage.getItem(`guc:draft:${key}`) || 'null') : null; }
    catch { return null; }
  }, [key]);
  const [current, setCurrent] = useState(null);
  const draft = current?.key === key ? current.value : initial;
  function save(value) {
    try {
      const entry = { value, savedAt: new Date().toISOString() };
      localStorage.setItem(`guc:draft:${key}`, JSON.stringify(entry));
      setCurrent({ key, value: entry });
      showToast('Draft saved on this device. It has not been submitted.', 'info');
    } catch { showToast('This browser could not save the draft. Keep this page open and try again.', 'error'); }
  }
  function clear() {
    try { localStorage.removeItem(`guc:draft:${key}`); setCurrent({ key, value: null }); }
    catch { showToast('The saved draft could not be removed.', 'error'); }
  }
  return { draft, save, clear };
}

