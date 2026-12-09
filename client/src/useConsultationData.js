import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export default function useConsultationData(path) {
  const [generation, setGeneration] = useState(0);
  const [result, setResult] = useState({ path: null, generation: -1, data: null, error: '' });
  const reload = useCallback(() => setGeneration(value => value + 1), []);
  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    api(path, { readOnly: true }).then(data => {
      if (active) setResult({ path, generation, data, error: '' });
    }).catch(error => {
      if (active) setResult({ path, generation, data: null, error: error.message });
    });
    return () => { active = false; };
  }, [path, generation]);
  return {
    data: result.path === path ? result.data : null,
    error: result.path === path && result.generation === generation ? result.error : '',
    loading: Boolean(path) && (result.path !== path || result.generation !== generation), reload
  };
}
