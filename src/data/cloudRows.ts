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

export type BookingStatus = 'RESERVED' | 'CHECKED_IN' | 'COMPLETED';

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
}

export type CloudTable = keyof CloudTables;

export const CLOUD_TABLES: CloudTable[] = [
  'rooms',
  'room_statuses',
  'room_categories',
  'room_bed_types',
  'invoice_settings',
  'rate_modes',
  'room_mode_rates',
  'bookings',
];

/**
 * Tables where a pull returns the complete set, so a row missing from the
 * pull really is gone. `bookings` is NOT one: the cloud keeps only 30 days,
 * so a missing booking means "unknown" and is never removed on a pull.
 */
export const SNAPSHOT_TABLES: ReadonlySet<CloudTable> = new Set<CloudTable>([
  'rooms',
  'room_statuses',
  'room_categories',
  'room_bed_types',
  'invoice_settings',
  'rate_modes',
  'room_mode_rates',
]);

/** Tables that may not exist yet (docs/BACKEND_CONTRACT.md). The UI shows "not synced yet". */
export const OPTIONAL_TABLES: ReadonlySet<CloudTable> = new Set<CloudTable>(['rate_modes', 'room_mode_rates']);
