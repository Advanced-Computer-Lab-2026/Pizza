import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export default function useSchedule(path, onSessionError, scope = '') {
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const requestKey = `${path}:${scope}:${revision}`;

  useEffect(() => {
    if (!path) return;
    let active = true;
    api(path).then(data => {
      if (active) setResult({ key: requestKey, data });
    }).catch(error => {
      if (!active) return;
      setResult({ key: requestKey, error: error.message });
      if (error.status === 401) onSessionError?.(error);
    });
    return () => { active = false; };
  }, [path, requestKey, onSessionError]);

  const current = path && result?.key === requestKey ? result : null;
  return { data: current?.data, error: current?.error, loading: Boolean(path && !current), refresh, requestKey };
}
