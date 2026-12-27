/**
 * Shapes of the Supabase rows the phone reads. They follow the desktop's
 * migrations plus docs/BACKEND_CONTRACT.md. Hand-written until
 * `npm run gen:types` can be run against the project; keep in step with it.
 */

export interface Bookkeeping {
  created_at?: string | null;
  updated_at?: string | null;
  version?: number | null;
  device?: string | null;
  source?: string | null;
}

export type BookingStatus = 'RESERVED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED' | 'DELETED';

export interface BookingRow extends Bookkeeping {
  id: string;
  status: BookingStatus | null;
  bill_no: number | null;
  bill_prefix?: string | null; // contract 2.1
  bill_date: string | null;
  guest_name: string | null;
  mobile: string | null;
  address: string | null;
  persons: string | null;
  adults?: number | null;
  children?: number | null;
  other_persons: string | null;
  age: string | null;
  occupation: string | null;
  identity_proof_type: string | null;
  coming_from: string | null;
  going_to: string | null;
  car_no: string | null;
  car_model: string | null;
  check_in: string | null;
  check_out: string | null;
  checkout_date: string | null;
  days: number | string | null;
  room_nos: string[] | null;
  room_rates: Record<string, number> | null;
  /** Nights priced differently (weekend / rate period): day -> room -> rate. */
  room_night_rates?: Record<string, Record<string, number>> | null;
  rate_mode: string | null;
  rate_mode_name?: string | null; // contract 2.1
  advance_total: number | string | null;
  advance_payments: unknown[] | null;
  pay_mode: string | null;
  extras: unknown[] | null;
  discount: number | string | null;
  discount_note: string | null;
  discount_reason: string | null;
  show_discount_on_invoice: boolean | null;
  enable_gst_invoice: boolean | null;
  customer_gstin: string | null;
  gst_rate: number | null;
  cgst_amount: number | null;
  sgst_amount: number | null;
  total_gst: number | null;
  grand_total_with_gst: number | null;
  final_amount: number | string | null;
  total_paid: number | string | null;
  identity_proof_url: string | null;
  /** Desktop-only. The phone never reads or writes signatures, so it is optional here. */
  digital_signature_url?: string | null;
  guest_submission_id: string | null;
  id_pending?: boolean | null; // contract 2.1
  id_photo_uploaded_at?: string | null;
  cancelled_at?: string | null;
  /** Set when a bill is moved to the 30-day Deleted bin. */
  deleted_at?: string | null;
  /** "HM-0042": given when a requested booking's advance is received (13 Dec 2026). */
  booking_no?: string | null;
  /** A requested booking holds its room until this time unless the advance comes in. */
  hold_until?: string | null;
  /** The booking request (link) this booking came from. */
  request_id?: string | null;
  cancel_reason?: string | null;
  created_by?: string | null;
}

export interface RoomRow extends Bookkeeping {
  id: string;
  room_no: string;
  category: string | null;
  bed_type: string | null;
  rent: number | string | null;
  room_name: string | null;
  room_type: string | null;
  floor: string | null;
  description: string | null;
}

export interface RoomStatusRow extends Bookkeeping {
  id: string;
  room_no: string;
  status: string | null;
}

export interface NameRow extends Bookkeeping {
  id: string;
  name: string;
}

export interface InvoiceSettingsRow extends Bookkeeping {
  id: string;
  gst_enabled: boolean | null;
  gst_number: string | null;
  slab1_limit: number | null;
  slab1_gst: number | null;
  slab1_cgst: number | null;
  slab1_sgst: number | null;
  slab2_from: number | null;
  slab2_to: number | null;
  slab2_gst: number | null;
  slab2_cgst: number | null;
  slab2_sgst: number | null;
  slab3_from: number | null;
  slab3_gst: number | null;
  slab3_cgst: number | null;
  slab3_sgst: number | null;
  show_gstin_advance: boolean | null;
  show_gstin_final: boolean | null;
  show_breakup_advance: boolean | null;
  show_breakup_final: boolean | null;
  hotel_name: string | null;
  hotel_address: string | null;
  hotel_phone: string | null;
  custom_bed_types: string[] | null;
  custom_categories: string[] | null;
  ac_to_non_ac_discount_rates: { rent: number; discount: number }[] | null;
}

// Contract section 3 (not in the desktop schema yet).
export interface RateModeRow extends Bookkeeping {
  id: string;
  name: string;
  is_active: boolean | null;
  sort_order: number | null;
}

/** Weekend (Sat + Sun nights) or a dated rate period; a period beats the weekend. */
export interface RateRuleRow extends Bookkeeping {
  id: string;
  kind: 'weekend' | 'period';
  name: string | null;
  mode_id: string;
  start_date: string | null;
  end_date: string | null;
  is_active: boolean | null;
  deleted_at: string | null;
}

/** A payment QR code (Admin > Payment QR codes); the image is in the public 'payment-qr' folder. */
export interface PaymentQrRow extends Bookkeeping {
  id: string;
  label: string;
  upi_id: string | null;
  payee_name: string | null;
  image_path: string | null;
  is_default: boolean | null;
  sort_order: number | null;
  deleted_at: string | null;
}

export interface RoomModeRateRow extends Bookkeeping {
  id: string;
  mode_id: string;
  room_no: string;
  rate: number | string | null;
}

export interface RoomHoldRow {
  id: string;
  room_no: string;
  device_id: string;
  status: 'active' | 'released' | 'converted' | string;
  expires_at: string;
  created_at?: string | null;
}

// ---------- staff and salary (docs/BACKEND_CONTRACT.md 4; none exist yet) ----------

/** Tables the desktop soft-deletes. The phone treats deleted_at as gone and never hard-deletes. */
export interface SoftDeletable {
  deleted_at?: string | null;
}

export interface StaffRoleRow extends Bookkeeping, SoftDeletable {
  id: string;
  name: string;
}

export interface ShiftRow extends Bookkeeping, SoftDeletable {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
}

export interface EmployeeRow extends Bookkeeping, SoftDeletable {
  id: string;
  name: string;
  role_id: string | null;
  shift_id: string | null;
  monthly_salary: number | string | null;
  joining_date: string;
  status: string | null;
  phone: string | null;
  last_working_date: string | null;
}

export interface AttendanceRow extends Bookkeeping, SoftDeletable {
  id: string;
  employee_id: string;
  date: string;
  status: string;
}

export interface SalaryAdvanceRow extends Bookkeeping, SoftDeletable {
  id: string;
  employee_id: string;
  amount: number | string;
  deducted_amount: number | string | null;
  date: string;
  transaction_date: string | null;
  status: string | null;
  payout_id: string | null;
  reason: string | null;
  kind: string | null;
  source_payout_id: string | null;
  debt_from_cycle_index: number | null;
  owed_by_employee: boolean | null;
  resolutions: unknown[] | null;
}

export interface BorrowRow extends Bookkeeping, SoftDeletable {
  id: string;
  employee_id: string;
  amount: number | string;
  repaid_amount: number | string | null;
  status: string;
  date: string;
  transaction_date: string | null;
  payout_id: string | null;
  reason: string | null;
}

export interface SalaryAdjustmentRow extends Bookkeeping, SoftDeletable {
  id: string;
  employee_id: string;
  cycle_id: string | null;
  amount: number | string;
  reason: string;
  type: string;
  status: string;
  payout_id: string | null;
}

export interface SalaryPaymentRow extends Bookkeeping, SoftDeletable {
  id: string;
  employee_id: string;
  month: string;
  slip_number: string | null;
  cycle_start: string | null;
  cycle_end: string | null;
  cycle_days: number | null;
  salary_used: number | string | null;
  per_day: number | string | null;
  gross: number | string;
  present_days: number | string | null;
  absent_days: number | string | null;
  paid_leave_days: number | string | null;
  unpaid_leave_days: number | string | null;
  not_marked_days: number | string | null;
  half_days: number | string | null;
  pay_basis_days: number | null;
  payable_amount: number | string | null;
  is_transition_cycle: boolean | null;
  attendance_deduction: number | string | null;
  earned_amount: number | string | null;
  advance_deducted: number | string | null;
  carried_forward_advance_in: number | string | null;
  carried_forward_advance_out: number | string | null;
  borrow_deducted: number | string | null;
  adjustments_total: number | string | null;
  net_paid: number | string;
  paid_on: string;
  payment_ref: string | null;
  note: string | null;
  status: string | null;
  is_final_settlement: boolean | null;
  last_working_date: string | null;
}

// ---------- revenue (docs/BACKEND_CONTRACT.md 5a; the desktop is adding it) ----------

/**
 * One row per local calendar day, written by the desktop with exactly the
 * rules of its Revenue screen. The phone only adds days up; it never
 * computes revenue from bookings, because it keeps only 30 days of history.
 */
export interface RevenueDailyRow extends Bookkeeping {
  /** The day, 'YYYY-MM-DD'. */
  id: string;
  /** Same as id when present; read as a fallback name too. */
  day?: string | null;
  date?: string | null;
  cash: number | string | null;
  online: number | string | null;
  total?: number | string | null;
  /** Distinct bookings with money on this day, so a month can count each booking once. */
  booking_ids?: string[] | null;
  /** Only a fallback when booking_ids is not sent: summing counts over days can count a booking twice. */
  booking_count?: number | null;
}

/** One settings row the staff change (id 'default'). 14 Dec 2026. */
export interface AppSettingsRow extends Bookkeeping {
  id: string;
  show_qr_on_guest_form?: boolean | null;
  checkout_time_enabled?: boolean | null;
  checkout_time?: string | null;
  room_card_view?: string | null;
}

/** Tables the phone caches, with their row types. */
export interface CloudTables {
  bookings: BookingRow;
  rooms: RoomRow;
  room_statuses: RoomStatusRow;
  room_categories: NameRow;
  room_bed_types: NameRow;
  invoice_settings: InvoiceSettingsRow;
  rate_modes: RateModeRow;
  room_mode_rates: RoomModeRateRow;
  rate_rules: RateRuleRow;
  payment_qrs: PaymentQrRow;
  app_settings: AppSettingsRow;
  booking_requests: import('./bookingRequest').BookingRequestRow & Bookkeeping;
  staff_roles: StaffRoleRow;
  shifts: ShiftRow;
  employees: EmployeeRow;
  attendance: AttendanceRow;
  salary_advances: SalaryAdvanceRow;
  borrows: BorrowRow;
  salary_adjustments: SalaryAdjustmentRow;
  salary_payments: SalaryPaymentRow;
  revenue_daily: RevenueDailyRow;
  inventory_purchases: import('@/utils/purchaseUtils').InventoryPurchase & Bookkeeping;
  inventory_vendors: import('@/utils/purchaseUtils').InventoryVendor & Bookkeeping;
  room_marks: import('@/utils/roomMarks').RoomMark & Bookkeeping;
}

export type CloudTable = keyof CloudTables;

/** Everything the staff screen needs. Writes stay off until all of them sync. */
export const STAFF_TABLES = [
  'staff_roles',
  'shifts',
  'employees',
  'attendance',
  'salary_advances',
  'borrows',
  'salary_adjustments',
  'salary_payments',
] as const satisfies readonly CloudTable[];

export const CLOUD_TABLES: CloudTable[] = [
  'rooms',
  'room_statuses',
  'room_categories',
  'room_bed_types',
  'invoice_settings',
  'rate_modes',
  'room_mode_rates',
  'rate_rules',
  'payment_qrs',
  'app_settings',
  'booking_requests',
  'bookings',
  ...STAFF_TABLES,
  'revenue_daily',
  'inventory_purchases',
  'inventory_vendors',
  'room_marks',
];

/** Inventory (22 Dec 2026): writes stay off until both sync. */
export const PURCHASE_TABLES = ['inventory_purchases', 'inventory_vendors'] as const satisfies readonly CloudTable[];

/*
 * Every table is replaced in full on each pull (src/data/cache.ts replaceTable).
 * For bookings the pull is "every active booking plus 30 days of history",
 * the same window the phone keeps.
 */

/** Tables that may not exist yet (docs/BACKEND_CONTRACT.md). The UI shows "not synced yet". */
export const OPTIONAL_TABLES: ReadonlySet<CloudTable> = new Set<CloudTable>(['rate_modes', 'room_mode_rates', 'rate_rules', 'payment_qrs', 'app_settings', 'booking_requests', ...STAFF_TABLES, 'revenue_daily', 'inventory_purchases', 'inventory_vendors', 'room_marks']);
