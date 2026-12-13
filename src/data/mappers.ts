import type { AdvancePayment, Booking, BookingRateSnapshot, ExtraCharge, HistoryRecord, InvoiceSettings, Room } from '@/types';
import { DEFAULT_INVOICE_SETTINGS } from '@/types';
import type { BookingRow, BookingStatus, InvoiceSettingsRow, RoomRow } from './cloudRows';

/**
 * Phone-side extras on a booking that the shared `Booking` type has no field
 * for (docs/BACKEND_CONTRACT.md 2.1). Kept as an intersection so src/shared
 * stays untouched.
 */
export interface MobileBookingExtras {
  /** 'M' for phone-issued bills; '' or undefined for desktop bills. */
  billPrefix?: string;
  idPending?: boolean;
  idPhotoUploadedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  /** Device that last wrote the row (phone or desktop id); for "new booking" alerts. */
  device?: string;
  /** "HM-0042" once a requested booking is confirmed. */
  bookingNo?: string;
  /** Room held until this time (ISO) while the advance is awaited. */
  holdUntil?: string;
  requestId?: string;
}

export type MobileBooking = Booking & MobileBookingExtras;
export type MobileHistoryRecord = HistoryRecord & MobileBookingExtras;

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const str = (v: unknown, fallback = ''): string => (v == null ? fallback : String(v));

/**
 * Cloud row -> domain booking. Field for field the desktop's mapping in
 * src/lib/realtimeSync.ts (bookings handler), minus base64 images, plus the
 * contract columns. Whether it is a history record is decided by `status`.
 */
export function bookingFromRow(row: BookingRow): MobileBooking {
  const b: MobileBooking = {
    id: row.id,
    billNo: num(row.bill_no, 0),
    billDate: str(row.bill_date),
    guestName: str(row.guest_name, 'Guest'),
    mobile: str(row.mobile),
    address: str(row.address),
    occupation: str(row.occupation),
    age: str(row.age),
    identityProofType: str(row.identity_proof_type),
    persons: str(row.persons, '1'),
    ...(row.adults != null ? { adults: Number(row.adults) } : {}),
    ...(row.children != null ? { children: Number(row.children) } : {}),
    otherPersons: str(row.other_persons),
    coming: str(row.coming_from),
    going: str(row.going_to),
    checkIn: str(row.check_in),
    days: num(row.days, 1) || 1,
    roomNos: Array.isArray(row.room_nos) ? row.room_nos.map(String) : [],
    advance: num(row.advance_total, 0),
    advancePayments: Array.isArray(row.advance_payments) ? (row.advance_payments as AdvancePayment[]) : [],
    payMode: str(row.pay_mode, 'Cash'),
    extras: Array.isArray(row.extras) ? (row.extras as ExtraCharge[]) : [],
    discount: num(row.discount, 0),
    discountNote: str(row.discount_note),
    discountReason: str(row.discount_reason),
    showDiscountOnInvoice: row.show_discount_on_invoice ?? undefined,
    enableGstInvoice: row.enable_gst_invoice ?? undefined,
    customerGstin: str(row.customer_gstin),
    isReservation: row.status === 'RESERVED',
    carNo: str(row.car_no),
    carModel: str(row.car_model),
    identityProofUrl: str(row.identity_proof_url),
    gst_rate: row.gst_rate ?? undefined,
    cgst_amount: row.cgst_amount ?? undefined,
    sgst_amount: row.sgst_amount ?? undefined,
    total_gst: row.total_gst ?? undefined,
    grand_total_with_gst: row.grand_total_with_gst ?? undefined,
    checkoutDate: row.check_out ?? undefined,
    updated_at: row.updated_at ?? undefined,
    version: row.version ?? 1,
    source: row.source ?? 'cloud',
    billPrefix: row.bill_prefix ?? undefined,
    idPending: row.id_pending ?? undefined,
    idPhotoUploadedAt: row.id_photo_uploaded_at ?? undefined,
    cancelledAt: row.cancelled_at ?? undefined,
    cancelReason: row.cancel_reason ?? undefined,
    device: row.device ?? undefined,
    bookingNo: row.booking_no ?? undefined,
    holdUntil: row.hold_until ?? undefined,
    requestId: row.request_id ?? undefined,
  };
  return b;
}

export function historyFromRow(row: BookingRow): MobileHistoryRecord {
  const b = bookingFromRow(row);
  return {
    ...b,
    isReservation: false,
    checkoutDate: str(row.check_out),
    finalAmount: num(row.final_amount, 0),
    totalPaid: num(row.total_paid, 0),
  };
}

export const isHistoryRow = (row: BookingRow): boolean => row.status === 'COMPLETED';
/** Cancelled on a phone or by the cloud's 7-day rule. Not active, not a bill. */
export const isCancelledRow = (row: BookingRow): boolean => row.status === 'CANCELLED';
/** A bill in the 30-day Deleted bin. */
export const isDeletedRow = (row: BookingRow): boolean => row.status === 'DELETED';

/** Locked per-night rates of a booking, when the desktop has filled them (contract 2.2). */
export function snapshotFromRow(row: BookingRow): BookingRateSnapshot | null {
  const rates = row.room_rates;
  if (!rates || typeof rates !== 'object') return null;
  const clean: Record<string, number> = {};
  for (const [roomNo, rate] of Object.entries(rates)) {
    const n = Number(rate);
    if (Number.isFinite(n)) clean[roomNo] = n;
  }
  if (Object.keys(clean).length === 0) return null;
  const nights = nightsFromRow(row.room_night_rates);
  return {
    modeId: row.rate_mode ?? 'normal',
    modeName: row.rate_mode_name ?? '',
    rates: clean,
    ...(nights ? { nights } : {}),
    created_at: row.created_at ?? row.updated_at ?? '',
  };
}

/** Per-night prices from a row, keeping only real dates and positive rates. */
export function nightsFromRow(v: unknown): Record<string, Record<string, number>> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, Record<string, number>> = {};
  for (const [day, rooms] of Object.entries(v as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !rooms || typeof rooms !== 'object') continue;
    for (const [roomNo, rate] of Object.entries(rooms as Record<string, unknown>)) {
      const n = Number(rate);
      if (Number.isFinite(n) && n > 0) (out[day] ??= {})[roomNo] = n;
    }
  }
  return Object.keys(out).length ? out : null;
}

/** Cloud row -> Room, as the desktop's realtimeSync rooms handler does. */
export function roomFromRow(row: RoomRow): Room {
  return {
    roomNo: row.room_no,
    category: str(row.category, 'AC'),
    bedType: str(row.bed_type, 'Double Bed'),
    rent: num(row.rent, 0),
    roomName: row.room_name ?? undefined,
    roomType: row.room_type ?? undefined,
    floor: row.floor ?? undefined,
    description: row.description ?? undefined,
    updated_at: row.updated_at ?? undefined,
    version: row.version ?? 1,
    source: row.source ?? 'cloud',
  };
}

/** Cloud row -> InvoiceSettings, missing columns fall back to the desktop defaults. */
export function invoiceSettingsFromRow(row: InvoiceSettingsRow | undefined): InvoiceSettings {
  if (!row) return DEFAULT_INVOICE_SETTINGS;
  const d = DEFAULT_INVOICE_SETTINGS;
  const n = (v: number | null | undefined, f: number) => (v == null ? f : num(v, f));
  const b = (v: boolean | null | undefined, f: boolean) => (v == null ? f : v);
  return {
    id: row.id,
    gst_enabled: b(row.gst_enabled, d.gst_enabled),
    gst_number: row.gst_number ?? d.gst_number,
    slab1_limit: n(row.slab1_limit, d.slab1_limit),
    slab1_gst: n(row.slab1_gst, d.slab1_gst),
    slab1_cgst: n(row.slab1_cgst, d.slab1_cgst),
    slab1_sgst: n(row.slab1_sgst, d.slab1_sgst),
    slab2_from: n(row.slab2_from, d.slab2_from),
    slab2_to: n(row.slab2_to, d.slab2_to),
    slab2_gst: n(row.slab2_gst, d.slab2_gst),
    slab2_cgst: n(row.slab2_cgst, d.slab2_cgst),
    slab2_sgst: n(row.slab2_sgst, d.slab2_sgst),
    slab3_from: n(row.slab3_from, d.slab3_from),
    slab3_gst: n(row.slab3_gst, d.slab3_gst),
    slab3_cgst: n(row.slab3_cgst, d.slab3_cgst),
    slab3_sgst: n(row.slab3_sgst, d.slab3_sgst),
    show_gstin_advance: b(row.show_gstin_advance, d.show_gstin_advance),
    show_gstin_final: b(row.show_gstin_final, d.show_gstin_final),
    show_breakup_advance: b(row.show_breakup_advance, d.show_breakup_advance),
    show_breakup_final: b(row.show_breakup_final, d.show_breakup_final),
    hotel_name: row.hotel_name ?? undefined,
    hotel_address: row.hotel_address ?? undefined,
    hotel_phone: row.hotel_phone ?? undefined,
    custom_bed_types: row.custom_bed_types ?? d.custom_bed_types,
    custom_categories: row.custom_categories ?? d.custom_categories,
    ac_to_non_ac_discount_rates: row.ac_to_non_ac_discount_rates ?? d.ac_to_non_ac_discount_rates,
    updated_at: row.updated_at ?? undefined,
  };
}

/**
 * Domain booking -> cloud row, the slim payload of docs/BACKEND_CONTRACT.md 2.4.
 * Only these columns are sent. No base64 ID image, no signature, no invoice
 * HTML — the desktop's pushBookingToCloud sends those today and the rows are
 * rejected for it.
 *
 * `version` is whatever was last pulled for this row (1 for a new booking);
 * the phone never bumps it above that, the desktop may.
 */
export function bookingToRow(
  b: MobileBooking | MobileHistoryRecord,
  opts: { deviceId: string; snapshot?: BookingRateSnapshot | null },
): BookingRow {
  const history = 'finalAmount' in b ? (b as MobileHistoryRecord) : null;
  const status: BookingStatus = history ? 'COMPLETED' : b.isReservation ? 'RESERVED' : 'CHECKED_IN';
  const snap = opts.snapshot;
  return {
    id: b.id,
    status,
    bill_no: b.billNo ?? null,
    bill_prefix: b.billPrefix ?? null,
    bill_date: b.billDate ?? null,
    guest_name: b.guestName ?? null,
    mobile: b.mobile ?? null,
    address: b.address ?? null,
    persons: b.persons ?? null,
    // Sent only when set, like booking_no.
    ...(b.adults != null ? { adults: b.adults } : {}),
    ...(b.children != null ? { children: b.children } : {}),
    other_persons: b.otherPersons ?? null,
    age: b.age ?? null,
    occupation: b.occupation ?? null,
    identity_proof_type: b.identityProofType ?? null,
    coming_from: b.coming ?? null,
    going_to: b.going ?? null,
    car_no: b.carNo ?? null,
    car_model: b.carModel ?? null,
    check_in: b.checkIn ?? null,
    check_out: b.checkoutDate ?? null,
    checkout_date: null, // derived by a trigger on the server; never sent
    days: b.days ?? null,
    room_nos: b.roomNos ?? [],
    room_rates: snap ? snap.rates : null,
    room_night_rates: snap?.nights && Object.keys(snap.nights).length ? snap.nights : null,
    rate_mode: snap ? snap.modeId : null,
    rate_mode_name: snap ? snap.modeName : null,
    advance_total: b.advance ?? 0,
    advance_payments: b.advancePayments ?? [],
    pay_mode: b.payMode ?? null,
    extras: b.extras ?? [],
    discount: b.discount ?? 0,
    discount_note: b.discountNote ?? null,
    discount_reason: b.discountReason ?? null,
    show_discount_on_invoice: b.showDiscountOnInvoice ?? null,
    enable_gst_invoice: b.enableGstInvoice ?? null,
    customer_gstin: b.customerGstin ?? null,
    gst_rate: b.gst_rate ?? null,
    cgst_amount: b.cgst_amount ?? null,
    sgst_amount: b.sgst_amount ?? null,
    total_gst: b.total_gst ?? null,
    grand_total_with_gst: b.grand_total_with_gst ?? null,
    final_amount: history?.finalAmount ?? null,
    total_paid: history?.totalPaid ?? null,
    identity_proof_url: b.identityProofUrl || null,
    // No digital_signature_url key at all: signatures never leave the desktop,
    // and the outbox guard refuses a payload that even mentions them.
    guest_submission_id: null,
    id_pending: b.idPending ?? false,
    id_photo_uploaded_at: b.idPhotoUploadedAt ?? null,
    cancelled_at: b.cancelledAt ?? null,
    cancel_reason: b.cancelReason ?? null,
    // Only when set, so normal bookings never need these newer columns.
    ...(b.bookingNo ? { booking_no: b.bookingNo } : {}),
    ...(b.holdUntil ? { hold_until: b.holdUntil } : {}),
    ...(b.requestId ? { request_id: b.requestId } : {}),
    // One account on both apps, so there is no "who" to record. A desktop
    // value already on the row is kept, because edits patch the cached row.
    created_by: null,
    updated_at: b.updated_at ?? null,
    version: b.version ?? 1,
    device: opts.deviceId,
    source: 'mobile',
  };
}

/** "M-7" for a phone bill, "7" for a desktop bill, "" when there is no number yet. */
export function billLabel(b: { billNo?: number | null; billPrefix?: string | null }): string {
  if (!b.billNo) return '';
  return b.billPrefix ? `${b.billPrefix}-${b.billNo}` : String(b.billNo);
}
