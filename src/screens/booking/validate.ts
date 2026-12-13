import type { AcToNonAcDiscountRate, Booking } from '@/types';
import { DEFAULT_AC_TO_NON_AC_DISCOUNT_RATES } from '@/types';
import { findFirstConflictDate, stayOverlapMessage } from '@/utils/roomDayStatus';

/**
 * Save-time rules, copied from the desktop's Registration.handleSaveAndPrint.
 * The room list already hides overlapping rooms, but a room ticked earlier
 * stays selected when the dates change, so every room is re-checked here.
 */

export interface BookingFormValues {
  isReservation: boolean;
  guestName: string;
  mobile: string;
  address: string;
  persons: string;
  adults: number;
  children: number;
  otherPersons: string;
  age: string;
  occupation: string;
  identityProofType: string;
  carNo: string;
  carModel: string;
  coming: string;
  going: string;
  /** Local "YYYY-MM-DDTHH:mm". */
  checkIn: string;
  days: number;
  advance: number;
  advancePayMode: 'Cash' | 'UPI' | 'Card' | 'Other';
  advanceNote: string;
  payMode: string;
  discount: number;
  discountReason: string;
  discountNote: string;
  showDiscountOnInvoice: boolean;
  extraNote: string;
  extraAmt: number;
  customerGstin: string;
}

export type FormStep = 'stay' | 'guest' | 'money';

export interface Problem {
  step: FormStep;
  field?: keyof BookingFormValues | 'roomNos';
  message: string;
}

export const emptyForm = (checkIn: string, isReservation: boolean): BookingFormValues => ({
  isReservation,
  guestName: '',
  mobile: '',
  address: '',
  persons: '1',
  adults: 1,
  children: 0,
  otherPersons: '',
  age: '',
  occupation: '',
  identityProofType: '',
  carNo: '',
  carModel: '',
  coming: '',
  going: '',
  checkIn,
  days: 1,
  advance: 0,
  advancePayMode: 'Cash',
  advanceNote: '',
  payMode: 'Cash',
  discount: 0,
  discountReason: 'Normal Discount',
  discountNote: '',
  showDiscountOnInvoice: true,
  extraNote: '',
  extraAmt: 0,
  customerGstin: '',
});

/** Problems on one step, so Next can refuse to move on. */
export function stepProblems(step: FormStep, v: BookingFormValues, roomNos: string[], bookings: Booking[], stayMax?: number): Problem[] {
  const out: Problem[] = [];
  if (step === 'stay') {
    if (!v.checkIn) out.push({ step, field: 'checkIn', message: 'Pick a check-in date and time.' });
    if (!(v.days >= 1)) out.push({ step, field: 'days', message: 'A stay is at least one night.' });
    if (roomNos.length === 0) out.push({ step, field: 'roomNos', message: 'Select at least one room.' });
    // The desktop's save-time re-check, run as soon as the step is left.
    for (const roomNo of roomNos) {
      const day = findFirstConflictDate(roomNo, v.checkIn, v.days, bookings);
      if (day) out.push({ step, field: 'roomNos', message: stayOverlapMessage(roomNo, day) });
    }
  }
  if (step === 'guest') {
    if (!v.guestName.trim()) out.push({ step, field: 'guestName', message: 'Please enter the guest name.' });
    if (!v.mobile.trim()) out.push({ step, field: 'mobile', message: 'Please enter a mobile number.' });
    // Address, persons, ID and the rest are optional (owner's rule, 5 Dec
    // 2026): a pre-booking saves with name, mobile, dates and room, and the
    // desk is reminded of missing details at check-in.
  }
  if (step === 'money') {
    if (v.advance < 0) out.push({ step, field: 'advance', message: 'An advance cannot be negative.' });
    else if (stayMax !== undefined && v.advance > stayMax)
      out.push({ step, field: 'advance', message: `The advance cannot be more than the room total for this stay (₹${stayMax.toLocaleString('en-IN')}).` });
    if (v.discount < 0) out.push({ step, field: 'discount', message: 'A discount cannot be negative.' });
    if (v.extraAmt > 0 && !v.extraNote.trim()) out.push({ step, field: 'extraNote', message: 'Give the extra charge a description.' });
  }
  return out;
}

/** Every problem across the form, for the Save button. */
export function allProblems(v: BookingFormValues, roomNos: string[], bookings: Booking[], stayMax?: number): Problem[] {
  return [...stepProblems('stay', v, roomNos, bookings), ...stepProblems('guest', v, roomNos, bookings), ...stepProblems('money', v, roomNos, bookings, stayMax)];
}

/**
 * The desktop warns (and asks to continue) when the same mobile is already on
 * an active booking. It is a question, never a refusal.
 */
export function duplicateMobileWarning(mobile: string, bookings: Booking[]): string | null {
  const trimmed = mobile.trim();
  if (!trimmed) return null;
  const existing = bookings.find((b) => b.mobile && b.mobile.trim() === trimmed);
  if (!existing) return null;
  const rooms = existing.roomNos?.length ? existing.roomNos.join(', ') : 'another room';
  return `This guest is already in Room ${rooms} — continue anyway?`;
}

export type AcDiscountResult = { ok: true; discount: number } | { ok: false; missingRent: number };

/**
 * AC to Non-AC conversion discount, exactly as Registration.tsx computes it:
 * each selected room's rate must have a configured discount, otherwise nothing
 * is applied and the missing rate is named.
 */
export function acToNonAcDiscount(roomNos: string[], rateOf: (roomNo: string) => number, configured?: AcToNonAcDiscountRate[]): AcDiscountResult {
  const rates = configured && configured.length > 0 ? configured : DEFAULT_AC_TO_NON_AC_DISCOUNT_RATES;
  let discount = 0;
  for (const roomNo of roomNos) {
    const rent = rateOf(roomNo);
    const match = rates.find((r) => r.rent === rent);
    if (!match) return { ok: false, missingRent: rent };
    discount += match.discount;
  }
  return { ok: true, discount };
}

export const DISCOUNT_REASONS = ['Normal Discount', 'AC to Non AC Conversion', 'Corporate', 'Long Stay', 'Staff', 'Custom'];

export const OCCUPATIONS = [
  'Business',
  'Job / Service',
  'Agriculture',
  'Freelancer',
  'Self Employed',
  'Student',
  'Homemaker',
  'Retired',
  'Unemployed',
  'Other',
];

export const ID_PROOF_TYPES = ['Aadhaar Card', 'Driving Licence', 'PAN Card', 'Election Card (Voter ID)', 'Passport'];

export const PAY_MODES: BookingFormValues['advancePayMode'][] = ['Cash', 'UPI', 'Card', 'Other'];

/** What is still missing when a guest checks in. Empty when nothing is. */
export function missingAtCheckIn(b: { address?: string; identityProofType?: string }): string[] {
  const out: string[] = [];
  if (!b.address?.trim()) out.push('address');
  if (!b.identityProofType?.trim()) out.push('ID proof');
  return out;
}

/** The check-in reminder; true when the desk chooses to go on. */
export function confirmMissingDetails(b: { guestName?: string; address?: string; identityProofType?: string }): boolean {
  const missing = missingAtCheckIn(b);
  if (missing.length === 0) return true;
  return window.confirm(`${b.guestName || 'This guest'} has no ${missing.join(' or ')} yet. Check in anyway? You can add it later with Edit.`);
}
