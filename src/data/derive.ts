import type { BookingRateSnapshot, InvoiceSettings, RateMode, Room, RoomModeRates } from '@/types';
import { DEFAULT_RATE_MODES, NORMAL_RATE_MODE_ID } from '@/utils/rateModeUtils';
import type { CloudTable, CloudTables } from './cloudRows';
import {
  bookingFromRow,
  historyFromRow,
  invoiceSettingsFromRow,
  isHistoryRow,
  roomFromRow,
  snapshotFromRow,
  type MobileBooking,
  type MobileHistoryRecord,
} from './mappers';

export type RowsByTable = { [T in CloudTable]?: CloudTables[T][] };

/** Everything the screens read. Derived from cached cloud rows; never edited directly. */
export interface DerivedData {
  rooms: Room[];
  bookings: MobileBooking[];
  history: MobileHistoryRecord[];
  roomStatus: Record<string, string | undefined>;
  invoiceSettings: InvoiceSettings;
  customCategories: string[];
  customBedTypes: string[];
  /** Null until the backend has rate_modes (docs/BACKEND_CONTRACT.md 3). */
  rateModes: RateMode[] | null;
  activeRateModeId: string;
  roomModeRates: RoomModeRates;
  bookingRateSnapshots: Record<string, BookingRateSnapshot>;
}

const roomSort = (a: Room, b: Room) => a.roomNo.localeCompare(b.roomNo, undefined, { numeric: true });

export function deriveData(rows: RowsByTable, missingTables: ReadonlySet<CloudTable> = new Set()): DerivedData {
  const rooms = (rows.rooms ?? []).map(roomFromRow).sort(roomSort);

  const roomStatus: Record<string, string | undefined> = {};
  for (const r of rows.room_statuses ?? []) {
    const st = String(r.status ?? '').toLowerCase();
    if (st === 'cleaning' || st === 'maintenance') roomStatus[r.room_no] = st;
  }

  const bookings: MobileBooking[] = [];
  const history: MobileHistoryRecord[] = [];
  const bookingRateSnapshots: Record<string, BookingRateSnapshot> = {};
  for (const row of rows.bookings ?? []) {
    if (isHistoryRow(row)) history.push(historyFromRow(row));
    else bookings.push(bookingFromRow(row));
    const snap = snapshotFromRow(row);
    if (snap) bookingRateSnapshots[row.id] = snap;
  }
  bookings.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  history.sort((a, b) => b.checkoutDate.localeCompare(a.checkoutDate));

  const settingsRow = (rows.invoice_settings ?? []).find((r) => r.id === 'default-settings') ?? rows.invoice_settings?.[0];
  const invoiceSettings = invoiceSettingsFromRow(settingsRow);

  const names = (list: { name: string }[] | undefined, fallback: string[]) => {
    const fromTable = (list ?? []).map((r) => r.name).filter(Boolean);
    return fromTable.length ? fromTable : fallback;
  };
  const customCategories = names(rows.room_categories, invoiceSettings.custom_categories ?? []);
  const customBedTypes = names(rows.room_bed_types, invoiceSettings.custom_bed_types ?? []);

  // Rate modes: only trusted once the table exists. Until then rates are
  // "not synced yet" and the Normal rate (rooms.rent) is used for display.
  let rateModes: RateMode[] | null = null;
  let activeRateModeId = NORMAL_RATE_MODE_ID;
  if (!missingTables.has('rate_modes') && rows.rate_modes) {
    const sorted = [...rows.rate_modes].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    rateModes = sorted.length ? sorted.map((m) => ({ id: m.id, name: m.name })) : DEFAULT_RATE_MODES;
    activeRateModeId = sorted.find((m) => m.is_active)?.id ?? NORMAL_RATE_MODE_ID;
  }
  const roomModeRates: RoomModeRates = {};
  for (const r of rows.room_mode_rates ?? []) {
    const rate = Number(r.rate);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    (roomModeRates[r.mode_id] ??= {})[r.room_no] = rate;
  }

  return {
    rooms,
    bookings,
    history,
    roomStatus,
    invoiceSettings,
    customCategories,
    customBedTypes,
    rateModes,
    activeRateModeId,
    roomModeRates,
    bookingRateSnapshots,
  };
}

export const EMPTY_DATA: DerivedData = deriveData({}, new Set(['rate_modes', 'room_mode_rates']));
