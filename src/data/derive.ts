import { DEFAULT_CHECKOUT_POLICY, type CheckoutPolicy } from '@/utils/availabilityUtils';
import type {
  AttendanceRecord,
  BookingRateSnapshot,
  BorrowRecord,
  Employee,
  InvoiceSettings,
  RateMode,
  RateRule,
  Room,
  RoomModeRates,
  SalaryAdjustment,
  SalaryAdvance,
  SalaryPayment,
  Shift,
  StaffRole,
} from '@/types';
import { DEFAULT_RATE_MODES, NORMAL_RATE_MODE_ID } from '@/utils/rateModeUtils';
import { PURCHASE_TABLES, STAFF_TABLES, type CloudTable, type CloudTables, type PaymentQrRow } from './cloudRows';
import type { PurchaseBill, PurchaseItem, StockMove } from '@/utils/purchaseUtils';
import type { BookingRequestRow } from './bookingRequest';
import { revenueDayFromRow, type RevenueDay } from './revenueMappers';
import {
  bookingFromRow,
  historyFromRow,
  invoiceSettingsFromRow,
  isCancelledRow, isDeletedRow, isHistoryRow,
  roomFromRow,
  snapshotFromRow,
  type MobileBooking,
  type MobileHistoryRecord,
} from './mappers';
import {
  adjustmentFromRow,
  advanceFromRow,
  attendanceFromRow,
  borrowFromRow,
  employeeFromRow,
  paymentFromRow,
  shiftFromRow,
  staffRoleFromRow,
} from './staffMappers';

export type RowsByTable = { [T in CloudTable]?: CloudTables[T][] };

/** Everything the screens read. Derived from cached cloud rows; never edited directly. */
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export interface DerivedData {
  /** Purchase (20 Dec 2026), shared with the PC. Deleted rows are dropped here. */
  purchaseItems: PurchaseItem[];
  purchaseBills: PurchaseBill[];
  stockMoves: StockMove[];
  purchaseSynced: boolean;
  /** Lodge checkout time from Admin (cloud app_settings); on at 12:00 when not set. */
  checkoutPolicy: CheckoutPolicy;
  rooms: Room[];
  bookings: MobileBooking[];
  history: MobileHistoryRecord[];
  /** Newest cancellation first. Restorable from History. */
  cancelled: MobileBooking[];
  /** Bills in the 30-day Deleted bin, newest first. Restorable from History. */
  deleted: (MobileHistoryRecord & { deletedAt: string })[];
  roomStatus: Record<string, string | undefined>;
  invoiceSettings: InvoiceSettings;
  customCategories: string[];
  customBedTypes: string[];
  /** Null until the backend has rate_modes (docs/BACKEND_CONTRACT.md 3). */
  rateModes: RateMode[] | null;
  activeRateModeId: string;
  roomModeRates: RoomModeRates;
  /** Weekend and rate-period pricing; empty until the cloud has the table. */
  rateRules: RateRule[];
  /** Payment QR codes, default first. */
  paymentQrs: PaymentQrRow[];
  /** Booking requests (Reserve booking links), newest first. */
  bookingRequests: BookingRequestRow[];
  bookingRateSnapshots: Record<string, BookingRateSnapshot>;

  // Staff. Soft-deleted records are kept as the desktop's store keeps them:
  // the shared salary logic filters on deleted_at itself.
  staffRoles: StaffRole[];
  shifts: Shift[];
  employees: Employee[];
  attendance: AttendanceRecord[];
  salaryAdvances: SalaryAdvance[];
  borrows: BorrowRecord[];
  salaryAdjustments: SalaryAdjustment[];
  salaryPayments: SalaryPayment[];
  /** False while any staff table is missing in the cloud: the screen stays read-only. */
  staffSynced: boolean;

  /** Days with money in them, oldest first. */
  revenueDays: RevenueDay[];
  /** False until the desktop publishes revenue_daily. */
  revenueSynced: boolean;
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
  const cancelled: MobileBooking[] = [];
  const deleted: (MobileHistoryRecord & { deletedAt: string })[] = [];
  const bookingRateSnapshots: Record<string, BookingRateSnapshot> = {};
  for (const row of rows.bookings ?? []) {
    if (isHistoryRow(row)) history.push(historyFromRow(row));
    else if (isCancelledRow(row)) cancelled.push(bookingFromRow(row));
    else if (isDeletedRow(row)) deleted.push({ ...historyFromRow(row), deletedAt: row.deleted_at ?? row.updated_at ?? '' });
    else bookings.push(bookingFromRow(row));
    const snap = snapshotFromRow(row);
    if (snap) bookingRateSnapshots[row.id] = snap;
  }
  bookings.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  history.sort((a, b) => b.checkoutDate.localeCompare(a.checkoutDate));
  cancelled.sort((a, b) => (b.cancelledAt ?? '').localeCompare(a.cancelledAt ?? ''));
  deleted.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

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

  const rateRules: RateRule[] = (rows.rate_rules ?? [])
    .filter((r) => !r.deleted_at)
    .map((r) => ({
      id: r.id,
      kind: r.kind === 'weekend' ? 'weekend' : 'period',
      name: r.name ?? undefined,
      modeId: r.mode_id,
      startDate: r.start_date ?? undefined,
      endDate: r.end_date ?? undefined,
      isActive: r.is_active !== false,
    }));

  const paymentQrs = (rows.payment_qrs ?? [])
    .filter((q) => !q.deleted_at)
    .sort((a, b) => Number(!!b.is_default) - Number(!!a.is_default) || (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.label.localeCompare(b.label));
  const appSettings = (rows.app_settings ?? []).find((r) => r.id === 'default');
  const checkoutPolicy: CheckoutPolicy = appSettings
    ? { enabled: appSettings.checkout_time_enabled !== false, time: appSettings.checkout_time || DEFAULT_CHECKOUT_POLICY.time }
    : DEFAULT_CHECKOUT_POLICY;
  const bookingRequests = [...(rows.booking_requests ?? [])].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  const employees = (rows.employees ?? []).map(employeeFromRow).sort((a, b) => a.name.localeCompare(b.name));

  return {
    rooms,
    bookings,
    history,
    cancelled,
    deleted,
    roomStatus,
    invoiceSettings,
    customCategories,
    customBedTypes,
    rateModes,
    activeRateModeId,
    roomModeRates,
    rateRules,
    paymentQrs,
    checkoutPolicy,
    bookingRequests,
    bookingRateSnapshots,
    staffRoles: (rows.staff_roles ?? []).map(staffRoleFromRow),
    shifts: (rows.shifts ?? []).map(shiftFromRow),
    employees,
    attendance: (rows.attendance ?? []).map(attendanceFromRow),
    salaryAdvances: (rows.salary_advances ?? []).map(advanceFromRow),
    borrows: (rows.borrows ?? []).map(borrowFromRow),
    salaryAdjustments: (rows.salary_adjustments ?? []).map(adjustmentFromRow),
    salaryPayments: (rows.salary_payments ?? []).map(paymentFromRow),
    staffSynced: STAFF_TABLES.every((t) => !missingTables.has(t)),
    revenueDays: (rows.revenue_daily ?? [])
      .map(revenueDayFromRow)
      .filter((d): d is RevenueDay => d !== null)
      .sort((a, b) => a.day.localeCompare(b.day)),
    revenueSynced: !missingTables.has('revenue_daily'),
    purchaseItems: (rows.purchase_items ?? [])
      .filter((r) => !r.deleted_at)
      .map((r) => ({ ...r, opening_quantity: num(r.opening_quantity), min_quantity: num(r.min_quantity), purchase_price: num(r.purchase_price) }))
      .sort((a, b) => a.item_name.localeCompare(b.item_name)),
    purchaseBills: (rows.purchase_bills ?? [])
      .filter((r) => !r.deleted_at)
      .map((r) => ({ ...r, invoice_amount: num(r.invoice_amount), gst_amount: num(r.gst_amount), total_amount: num(r.total_amount) }))
      .sort((a, b) => b.bill_date.localeCompare(a.bill_date) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))),
    stockMoves: (rows.purchase_stock_moves ?? [])
      .filter((r) => !r.deleted_at)
      .map((r) => ({ ...r, quantity_added: num(r.quantity_added), quantity_removed: num(r.quantity_removed) }))
      .sort((a, b) => b.move_date.localeCompare(a.move_date) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))),
    purchaseSynced: PURCHASE_TABLES.every((t) => !missingTables.has(t)),
  };
}

export const EMPTY_DATA: DerivedData = deriveData({}, new Set(['rate_modes', 'room_mode_rates', 'rate_rules', 'payment_qrs', 'app_settings', 'booking_requests', ...STAFF_TABLES, 'revenue_daily', ...PURCHASE_TABLES]));
