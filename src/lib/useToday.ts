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

/** The current minute ("YYYY-MM-DDTHH:mm"), re-rendering when it changes. For rules that turn on at a clock time. */
export function useMinute(): string {
  const stamp = () => {
    const d = new Date();
    return `${todayStr()}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const [minute, setMinute] = useState(stamp);
  useEffect(() => {
    const t = setInterval(() => {
      const now = stamp();
      setMinute((prev) => (prev === now ? prev : now));
    }, 15_000);
    return () => clearInterval(t);
  }, []);
  return minute;
}
