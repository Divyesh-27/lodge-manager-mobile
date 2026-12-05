import { create } from 'zustand';
import type { MobileBooking, MobileHistoryRecord } from './mappers';

/** The booking open in the full edit form, from any screen. */
export const useEditBooking = create<{
  editing: MobileBooking | MobileHistoryRecord | null;
  open: (b: MobileBooking | MobileHistoryRecord) => void;
  close: () => void;
}>((set) => ({
  editing: null,
  open: (editing) => set({ editing }),
  close: () => set({ editing: null }),
}));
