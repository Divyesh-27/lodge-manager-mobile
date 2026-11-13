import { useEffect, useState } from 'react';
import { todayStr } from '@/utils/roomDayStatus';

/** Today's local date, re-read every 30 s so an app left open rolls over at midnight. */
export function useToday(): string {
  const [today, setToday] = useState(todayStr);
  useEffect(() => {
    const t = setInterval(() => {
      const now = todayStr();
      setToday((prev) => (prev === now ? prev : now));
    }, 30_000);
    return () => clearInterval(t);
  }, []);
  return today;
}
