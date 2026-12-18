import { normalizeAttendanceStatus, type AttendanceMark } from '@/utils/salaryCycleUtils';

/** The three marks (no leave or other marks at the lodge). */
export const MARKS: { mark: AttendanceMark; short: string; label: string; on: string }[] = [
  { mark: 'Present', short: 'P', label: 'Present', on: 'bg-status-available text-white' },
  { mark: 'Half Day', short: '½', label: 'Half day', on: 'bg-status-maintenance text-white' },
  { mark: 'Absent', short: 'A', label: 'Absent', on: 'bg-status-occupied text-white' },
];
export const markInfo = (status?: string | null) => {
  const n = normalizeAttendanceStatus(status ?? undefined);
  return n ? MARKS.find((m) => m.mark === n) ?? null : null;
};
