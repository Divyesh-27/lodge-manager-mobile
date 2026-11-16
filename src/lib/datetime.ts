import { toLocalDateTimeString } from '@/utils/dateUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { formatTime12h } from '@/utils/salaryCycleUtils';

/**
 * Dates and times as the app shows them: DD-MM-YYYY and a 12-hour clock
 * ("14-11-2026, 5:02 AM"). Values are always stored as local
 * "YYYY-MM-DD" / "YYYY-MM-DDTHH:mm", the format the desktop uses. The 12-hour
 * text comes from the desktop's own formatTime12h, so both apps read alike.
 *
 * Android's native date/time inputs follow the phone's locale ("11/14/2026,
 * 5:02 AM") and cannot be told otherwise, which is why the app has its own
 * picker (components/DateTimeField.tsx) built on these helpers.
 */

export type Meridiem = 'AM' | 'PM';

export interface TimeParts {
  /** 1-12 */
  hour: number;
  /** 0-59 */
  minute: number;
  meridiem: Meridiem;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "05:02" -> { hour: 5, minute: 2, meridiem: 'AM' }; "00:30" -> 12:30 AM; "12:00" -> 12:00 PM. */
export function toTimeParts(hhmm: string): TimeParts {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  const h24 = m ? Math.min(23, Number(m[1])) : 12;
  const minute = m ? Math.min(59, Number(m[2])) : 0;
  return { hour: h24 % 12 === 0 ? 12 : h24 % 12, minute, meridiem: h24 < 12 ? 'AM' : 'PM' };
}

/** The reverse of toTimeParts: 12 AM is 00, 12 PM is 12. */
export function fromTimeParts({ hour, minute, meridiem }: TimeParts): string {
  const h = hour % 12;
  return `${pad(meridiem === 'PM' ? h + 12 : h)}:${pad(minute)}`;
}

/**
 * A bare "YYYY-MM-DD" is a calendar day with no time. It must not go through
 * toLocalDateTimeString, which (like new Date('2026-11-14')) reads it as UTC
 * midnight and so invents a 5:30 AM time in IST.
 */
const isPlainDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value.trim());

/** Splits a local "YYYY-MM-DDTHH:mm" into its date and time. */
export function splitDateTime(value: string): { date: string; time: string } {
  if (isPlainDate(value)) return { date: value.trim(), time: '12:00' };
  const local = toLocalDateTimeString(value) || value;
  return { date: local.slice(0, 10), time: local.length >= 16 ? local.slice(11, 16) : '12:00' };
}

export const joinDateTime = (date: string, time: string) => `${date}T${time}`;

/** "5:02 AM" from any check-in value, or "" when there is no time. */
export function formatTimeOf(value: string | undefined | null): string {
  if (!value || isPlainDate(value)) return '';
  const local = toLocalDateTimeString(value);
  if (!local || local.length < 16) return '';
  return formatTime12h(local.slice(11, 16));
}

/** "14-11-2026, 5:02 AM", or just the date when there is no time. */
export function formatDateTime(value: string | undefined | null): string {
  if (!value) return '-';
  const { date } = splitDateTime(value);
  const time = formatTimeOf(value);
  return time ? `${formatDayLabel(date)}, ${time}` : formatDayLabel(date);
}

/** An instant (epoch ms) as "16-11-2026, 10:04 AM" in local time. */
export function formatInstant(epochMs: number): string {
  return formatDateTime(toLocalDateTimeString(new Date(epochMs)));
}
