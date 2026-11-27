import { useEffect, useState } from 'react';
import { campusDateFormat } from './calendarLayout';

export default function useCampusDate(enabled = true) {
  const [date, setDate] = useState(() => new Date());

  useEffect(() => {
    if (!enabled) return;
    function updateDate() {
      const now = new Date();
      setDate(current => campusDateFormat.format(current) === campusDateFormat.format(now) ? current : now);
    }
    const timer = window.setInterval(updateDate, 60_000);
    document.addEventListener('visibilitychange', updateDate);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateDate);
    };
  }, [enabled]);

  return date;
}
