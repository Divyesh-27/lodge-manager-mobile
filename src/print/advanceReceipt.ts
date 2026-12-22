import { isConvertedToNonAc, roomsWithDetails } from '@/utils/roomLabel';
import { useData } from '@/data/store';
import { daysLabel, personsForBill } from '@/data/people';
import { getBookingRoomTotal } from '@/utils/rateModeUtils';
import type { AdvancePayment, BookingRateSnapshot, ExtraCharge, InvoiceSettings } from '@/types';
import { formatDateTime } from '@/lib/datetime';

/**
 * The advance payment receipt, ported from the desktop's
 * src/utils/printAdvanceReceipt.ts. Same header, fields, wording and maths:
 *   roomTotal  = per-night rates x nights (the desktop's getTotalRate() * days)
 *   balance    = roomTotal - discount + extra charges - advance paid so far
 *
 * Differences, on purpose:
 * - Dates are DD-MM-YYYY with a 12-hour time (CLAUDE.md), not the locale's.
 * - "Date" is when the payment was taken, so a reprint shows the same date.
 *   The desktop prints at the moment of payment, so it reads the same there.
 * - "Total Advance Paid" counts payments up to and including this one, so
 *   the receipt for advance #1 stays the same after advance #2 is added.
 * - GSTIN comes from invoice settings only. The desktop falls back to a
 *   placeholder GSTIN when none is set; a receipt must not show a made-up
 *   one, so the line is left out instead.
 * - Without locked rates (an old desktop booking), the room total and
 *   balance are unknown and are left out rather than shown as wrong numbers.
 */

export const HOTEL = {
  name: 'Hotel Mauli Guest House',
  proprietor: 'Prop. J.R. Jaiswal',
  mobile: 'Mobile: 9405694695',
  website: 'Website: https://hotelmaulimahur.com/',
  address: 'T Point, Renuka Devi Road, Mahurgad, Dist. Nanded – 431721',
} as const;

export const RECEIPT_FOOTNOTE = '* This is an advance receipt. GST and any extra charges added later will be on the final bill.';

export interface ReceiptBooking {
  id: string;
  guestName: string;
  mobile: string;
  roomNos: string[];
  persons: string | number;
  /** "AC to Non AC Conversion" prints the rooms as Non-AC. */
  discountReason?: string | null;
  /** The booking's discount (e.g. AC to Non-AC). Taken off the room total. */
  discount?: number | null;
  /** Show the discount as its own line; off = the rate reads as the discounted one from the start. */
  showDiscountOnInvoice?: boolean | null;
  adults?: number;
  children?: number;
  checkIn: string;
  days: number;
  /** Extra charges on the booking: listed and added to the balance (22 Dec 2026). */
  extras?: ExtraCharge[] | null;
  advancePayments: AdvancePayment[];
}

export interface AdvanceReceipt {
  receiptId: string;
  gstin: string | null;
  guestName: string;
  mobile: string;
  roomNos: string;
  /** "201 (1st floor, AC, Double Bed)"; empty when no room has details. */
  roomDetails?: string;
  persons: string;
  /** "2 days" */
  days: string;
  date: string;
  checkIn: string;
  payMode: string;
  amount: number;
  /** null when the booking has no locked rates. */
  roomTotal: number | null;
  /** Shown as its own line (0 = no line). */
  discount: number;
  discountLabel: string;
  extras: ExtraCharge[];
  /** Room total less discount plus extras; null when roomTotal is null. */
  estimatedTotal: number | null;
  totalAdvancePaid: number;
  /** null when roomTotal is null. */
  balance: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A label short enough for the totals column: "AC to Non-AC discount" or "Discount". */
export function shortDiscountLabel(reason?: string | null): string {
  return /ac to non ac/i.test(reason ?? '') ? 'AC to Non-AC discount' : 'Discount';
}

export function buildAdvanceReceipt(
  booking: ReceiptBooking,
  receiptId: string,
  snapshot: BookingRateSnapshot | null | undefined,
  settings: Pick<InvoiceSettings, 'gst_enabled' | 'gst_number' | 'show_gstin_advance'> | null | undefined,
): AdvanceReceipt {
  const index = booking.advancePayments.findIndex((p) => p.receiptId === receiptId);
  if (index < 0) throw new Error(`No advance payment ${receiptId} on this booking.`);
  const payment = booking.advancePayments[index];

  const paidSoFar = round2(booking.advancePayments.slice(0, index + 1).reduce((s, p) => s + (Number(p.amount) || 0), 0));

  const rates = snapshot?.rates;
  const hasAllRates = !!rates && booking.roomNos.length > 0 && booking.roomNos.every((r) => Number.isFinite(rates[r]));
  const perNight = hasAllRates ? booking.roomNos.reduce((s, r) => s + rates[r], 0) : null;
  const days = Number(booking.days) || 0;
  // Weekend / rate-period nights: the shared rule sums each night's price.
  const roomTotal =
    perNight === null
      ? null
      : snapshot?.nights && Object.keys(snapshot.nights).length
        ? round2(getBookingRoomTotal('receipt', booking.roomNos, booking.checkIn, days, { rooms: [], bookingRateSnapshots: { receipt: snapshot } }))
        : round2(perNight * days);

  const discount = Math.max(0, round2(Number(booking.discount) || 0));
  const showDiscount = discount > 0 && (booking.showDiscountOnInvoice ?? true);

  const extras = (booking.extras ?? []).filter((e) => Number(e.amt) > 0).map((e) => ({ desc: e.desc?.trim() || 'Extra charge', amt: round2(Number(e.amt)) }));
  const estimatedTotal = roomTotal === null ? null : round2(Math.max(0, roomTotal - discount) + extras.reduce((s, e) => s + e.amt, 0));

  const gstNumber = settings?.gst_number?.trim() ?? '';
  // The GST number always prints on the advance receipt (18 Dec 2026), when one is set.
  const showGstin = gstNumber !== '';

  return {
    receiptId: payment.receiptId,
    gstin: showGstin ? gstNumber : null,
    guestName: booking.guestName,
    mobile: booking.mobile,
    roomNos: booking.roomNos.join(', '),
    roomDetails: (() => {
      const d = roomsWithDetails(booking.roomNos, useData.getState().rooms ?? [], { asNonAc: isConvertedToNonAc(booking) });
      return d === booking.roomNos.join(', ') ? '' : d;
    })(),
    persons: personsForBill(booking),
    days: daysLabel(days),
    date: formatDateTime(payment.date),
    checkIn: formatDateTime(booking.checkIn),
    payMode: payment.payMode,
    amount: round2(Number(payment.amount) || 0),
    // 20 Dec 2026: the discount is always taken off. Shown on its own line when
    // "show discount" is on; otherwise the room total is already the discounted one.
    roomTotal: roomTotal === null ? null : showDiscount ? roomTotal : round2(Math.max(0, roomTotal - discount)),
    discount: roomTotal !== null && showDiscount ? discount : 0,
    discountLabel: shortDiscountLabel(booking.discountReason),
    extras,
    estimatedTotal,
    totalAdvancePaid: paidSoFar,
    balance: roomTotal === null ? null : round2(estimatedTotal! - paidSoFar),
  };
}

/** "₹1,600.00", as the desktop's receipt shows money (two decimals). */
export const receiptMoney = (n: number) =>
  `${n < 0 ? '-' : ''}₹ ${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A file name that is safe on Android and readable in WhatsApp. */
export const receiptFileName = (receiptId: string) => `Advance-Receipt-${receiptId.replace(/[^A-Za-z0-9-]/g, '_')}.pdf`;
