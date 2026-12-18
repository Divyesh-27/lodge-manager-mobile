import type { Booking, BookingRateSnapshot, HistoryRecord, InvoiceSettings, Room } from '@/types';
import { toLocalDateTimeString } from '@/utils/dateUtils';
import { calculateAccommodationGST, type GSTCalculationResult } from '@/utils/gstUtils';
import { getBookingStayDailyRate } from '@/utils/rateModeUtils';

/**
 * The checkout bill, line for line the desktop's BillingModal.tsx
 * (src/components/sections/BillingModal.tsx, "CALCULATION LOGIC" and
 * printFinalBill). The GST maths itself is the desktop's own
 * calculateAccommodationGST (src/shared/gstUtils.ts, an unchanged copy).
 * Keep this file in step with BillingModal; do not "improve" the maths here.
 */

export const DISCOUNT_REASONS = [
  'Normal Discount',
  'AC to Non AC Conversion',
  'Corporate Discount',
  'Long Stay Discount',
  'Staff Discount',
  'Custom / Other',
] as const;

/** What the person at the desk can change on the checkout screen (BillingModal state). */
export interface BillOptions {
  /** Local "YYYY-MM-DDTHH:mm". */
  checkInTime: string;
  checkOutTime: string;
  days: number;
  enableGstInvoice: boolean;
  showDiscountOnInvoice: boolean;
  discountReason: string;
  showOtherPersons: boolean;
}

export interface BillContext {
  rooms: Room[];
  bookingRateSnapshots: Record<string, BookingRateSnapshot>;
  invoiceSettings: InvoiceSettings | null | undefined;
}

export interface BillTotals {
  dailyRent: number;
  originalRoomTotal: number;
  netRoomTotal: number;
  extrasTotal: number;
  extrasLabel: string;
  gstInfo: GSTCalculationResult;
  /** Grand total incl. GST and extras (the desktop's totalAmount). */
  totalAmount: number;
  totalAdvancePaid: number;
  /** What is left to collect at checkout. */
  remaining: number;
  /** settings.gst_enabled (true when there are no settings). */
  gstEnabled: boolean;
  /** Whether the GST breakup block is shown on the bill. */
  showBreakupFinal: boolean;
  /** Whether the hotel's GSTIN is printed (and only if one is set). */
  showGstin: boolean;
}

/** BillingModal's initial state for a booking. `now` is a local "YYYY-MM-DDTHH:mm". */
export function defaultBillOptions(booking: Booking | HistoryRecord, settings: InvoiceSettings | null | undefined, now: string): BillOptions {
  const gstEnabled = settings ? settings.gst_enabled : true;
  const checkoutDate = (booking as HistoryRecord).checkoutDate;
  return {
    checkInTime: toLocalDateTimeString(booking.checkIn) || now,
    checkOutTime: (checkoutDate && toLocalDateTimeString(checkoutDate)) || now,
    days: booking.days || 1,
    // GST starts ON at checkout (18 Dec 2026); a finished bill keeps what it was printed with.
    enableGstInvoice: checkoutDate ? (booking.enableGstInvoice ?? gstEnabled) : true,
    showDiscountOnInvoice: booking.showDiscountOnInvoice ?? true,
    discountReason: booking.discountReason || booking.discountNote || 'Normal Discount',
    showOtherPersons: false,
  };
}

/**
 * Nights between two local datetimes, as BillingModal.handleTimeChange: the
 * difference rounded up to whole days, at least 1. Null when check-out is not
 * after check-in (the desktop then leaves the days as they were).
 */
export function daysBetween(checkIn: string, checkOut: string): number | null {
  const a = new Date(checkIn);
  const b = new Date(checkOut);
  if (isNaN(a.getTime()) || isNaN(b.getTime()) || !(b > a)) return null;
  return Math.max(1, Math.ceil(Math.abs(b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24)));
}

/** Same date as the desktop's pdfUtils GSTIN_ALWAYS_FROM. */
export const GSTIN_ALWAYS_FROM = '2026-12-19';

export function computeBill(booking: Booking | HistoryRecord, opts: BillOptions, ctx: BillContext): BillTotals {
  const settings = ctx.invoiceSettings ?? undefined;
  const gstEnabled = settings ? settings.gst_enabled : true;
  const showGstinFinal = settings ? settings.show_gstin_final : true;
  const showBreakupFinalSetting = settings ? settings.show_breakup_final && gstEnabled : true;
  const showBreakupFinal = opts.enableGstInvoice && showBreakupFinalSetting;
  const days = opts.days;

  const dailyRent = getBookingStayDailyRate(booking.id, booking.roomNos, booking.checkIn, days, { rooms: ctx.rooms, bookingRateSnapshots: ctx.bookingRateSnapshots });

  const originalRoomTotal = dailyRent * days;
  const netRoomTotal = Math.max(0, originalRoomTotal - booking.discount);
  const extrasTotal = booking.extras.reduce((sum, ex) => sum + ex.amt, 0);

  const rawGstInfo: GSTCalculationResult =
    booking.gst_rate !== undefined && booking.total_gst !== undefined
      ? {
          gstRate: booking.gst_rate,
          cgstRate: booking.gst_rate / 2,
          sgstRate: booking.gst_rate / 2,
          baseRent: netRoomTotal,
          cgstAmount: booking.cgst_amount || 0,
          sgstAmount: booking.sgst_amount || 0,
          totalGST: booking.total_gst || 0,
          grandTotal: booking.grand_total_with_gst || netRoomTotal + (booking.total_gst || 0),
        }
      : calculateAccommodationGST(dailyRent, days, booking.discount, booking.roomNos.length, settings);

  const gstInfo: GSTCalculationResult = opts.enableGstInvoice
    ? rawGstInfo
    : { gstRate: 0, cgstRate: 0, sgstRate: 0, baseRent: netRoomTotal, cgstAmount: 0, sgstAmount: 0, totalGST: 0, grandTotal: netRoomTotal };

  const totalAmount = gstInfo.grandTotal + extrasTotal;
  const totalAdvancePaid = booking.advancePayments?.reduce((sum, p) => sum + p.amount, 0) || booking.advance;
  const remaining = totalAmount - totalAdvancePaid;
  const extrasLabel = booking.extras.length > 0 ? booking.extras.map((e) => e.desc).join(' + ') : 'Custom Charges';

  const gstNumber = settings?.gst_number?.trim() ?? '';
  return {
    dailyRent,
    originalRoomTotal,
    netRoomTotal,
    extrasTotal,
    extrasLabel,
    gstInfo,
    totalAmount,
    totalAdvancePaid,
    remaining,
    gstEnabled,
    showBreakupFinal,
    // From 19-12-2026 the GST number prints on every final bill (as the desktop);
    // older bills reprint exactly as before. Never the desktop's placeholder GSTIN.
    showGstin: gstNumber !== '' && (opts.checkOutTime.slice(0, 10) >= GSTIN_ALWAYS_FROM || (opts.enableGstInvoice && showGstinFinal && gstEnabled)),
  };
}

/**
 * The cloud columns a checkout writes (contract 2.4: status COMPLETED,
 * check_out, totals, GST fields), the same values the desktop's
 * printFinalBill puts into its history record and pushHistoryToCloud sends.
 */
export function checkoutColumns(opts: BillOptions, t: BillTotals, now: Date) {
  const iso = (local: string) => {
    const d = new Date(local);
    return local && !isNaN(d.getTime()) ? d.toISOString() : now.toISOString();
  };
  return {
    status: 'COMPLETED' as const,
    check_in: iso(opts.checkInTime),
    check_out: iso(opts.checkOutTime),
    days: opts.days,
    final_amount: t.totalAmount,
    total_paid: t.totalAmount,
    enable_gst_invoice: opts.enableGstInvoice,
    show_discount_on_invoice: opts.showDiscountOnInvoice,
    discount_reason: opts.discountReason,
    gst_rate: t.gstInfo.gstRate,
    cgst_amount: t.gstInfo.cgstAmount,
    sgst_amount: t.gstInfo.sgstAmount,
    total_gst: t.gstInfo.totalGST,
    grand_total_with_gst: t.totalAmount,
  };
}
