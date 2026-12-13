import type { BookingRow } from './cloudRows';

/**
 * Guest self-registration by link (8 Dec 2026). The desk makes a form for a
 * booking, the phone sends its link on WhatsApp, the guest fills it on the
 * page in guest-form/ (GitHub Pages), and the desk checks the answers and
 * applies them to the booking. The cloud side is public.guest_forms plus the
 * guest_form_* functions (desktop repo, supabase/migrations/20261208100000).
 */

export const GUEST_FORM_PAGE = 'https://divyesh-27.github.io/lodge-manager-mobile/';

export type GuestFormStatus = 'pending' | 'submitted' | 'applied' | 'expired' | 'revoked';

/** The answers a guest can send. The server keeps only these keys. */
export interface GuestFormData {
  guest_name?: string;
  mobile?: string;
  address?: string;
  persons?: string;
  adults?: string;
  children?: string;
  other_persons?: string;
  age?: string;
  occupation?: string;
  identity_proof_type?: string;
  coming_from?: string;
  going_to?: string;
  car_no?: string;
  car_model?: string;
  customer_gstin?: string;
}

export interface GuestFormRow {
  id: string;
  token: string;
  booking_id: string;
  hotel_name: string | null;
  room_nos: string[];
  check_in: string | null;
  days: number | null;
  prefill: GuestFormData;
  status: GuestFormStatus;
  opened_at: string | null;
  first_input_at: string | null;
  submitted_at: string | null;
  applied_at: string | null;
  data: GuestFormData | null;
  photo_paths: string[];
  photos_archived_at: string | null;
  created_at: string;
  updated_at: string;
  device: string | null;
  source: string | null;
}

/** 32 random bytes, base64url: 43 characters nobody can guess. */
export function newFormToken(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(32))): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The token goes after # so it never reaches a server log. */
export const formLink = (token: string): string => `${GUEST_FORM_PAGE}#t=${token}`;

export function formMessage(guestName: string, hotelName: string, link: string): string {
  const name = guestName.trim().split(/\s+/)[0] || 'Guest';
  const hotel = hotelName.trim() || 'Hotel Mauli Guest House';
  return (
    `Namaste ${name}, welcome to ${hotel}! Please fill in your check-in details here:\n${link}\n\n` +
    'The link works for 5 minutes after you open it (30 minutes once you start typing).'
  );
}

/** Same rule as public.guest_form_deadline() on the server. */
export function formDeadline(f: Pick<GuestFormRow, 'created_at' | 'opened_at' | 'first_input_at'>): Date {
  const at = (iso: string, mins: number) => new Date(Date.parse(iso) + mins * 60_000);
  if (f.first_input_at) return at(f.first_input_at, 30);
  if (f.opened_at) return at(f.opened_at, 5);
  return at(f.created_at, 24 * 60);
}

/** What the desk sees on the booking. */
export function formStatusText(f: GuestFormRow, now: Date = new Date()): string {
  if (f.status === 'applied') return 'Guest details applied';
  if (f.status === 'submitted') return 'Guest filled the form: check and apply';
  if (f.status === 'revoked') return 'Form link cancelled';
  if (f.status === 'expired' || now > formDeadline(f)) return 'Form link expired';
  if (f.first_input_at) return 'Guest is filling the form…';
  if (f.opened_at) return 'Guest opened the form';
  return 'Form sent, waiting for the guest';
}

export const formIsLive = (f: GuestFormRow, now: Date = new Date()): boolean =>
  f.status === 'pending' && now <= formDeadline(f);

/** The newest form of a booking, if any. */
export function latestForm(forms: GuestFormRow[], bookingId: string): GuestFormRow | null {
  let best: GuestFormRow | null = null;
  for (const f of forms) if (f.booking_id === bookingId && (!best || f.created_at > best.created_at)) best = f;
  return best;
}

/**
 * What a booking's Guest form box shows: the newest form the guest filled
 * (even if a newer link was sent later), and the newest link still open.
 */
export function formsForBooking(forms: GuestFormRow[], bookingId: string): { filled: GuestFormRow | null; link: GuestFormRow | null } {
  const mine = forms.filter((f) => f.booking_id === bookingId).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return {
    filled: mine.find((f) => f.status === 'submitted' || f.status === 'applied') ?? null,
    // Desk / reserve-link photo rows are not links the guest can open.
    link: mine.find((f) => f.source !== 'desk' && f.source !== 'request') ?? null,
  };
}

const FIELD_MAP: [keyof GuestFormData, keyof BookingRow][] = [
  ['guest_name', 'guest_name'],
  ['mobile', 'mobile'],
  ['address', 'address'],
  ['adults', 'persons'],
  ['children', 'persons'],
  ['persons', 'persons'],
  ['other_persons', 'other_persons'],
  ['age', 'age'],
  ['occupation', 'occupation'],
  ['identity_proof_type', 'identity_proof_type'],
  ['coming_from', 'coming_from'],
  ['going_to', 'going_to'],
  ['car_no', 'car_no'],
  ['car_model', 'car_model'],
  ['customer_gstin', 'customer_gstin'],
];

export const FIELD_LABELS: Record<keyof GuestFormData, string> = {
  guest_name: 'Name',
  mobile: 'Mobile',
  address: 'Address',
  persons: 'Total persons',
  adults: 'Adults',
  children: 'Children',
  other_persons: 'Others staying',
  age: 'Age',
  occupation: 'Occupation',
  identity_proof_type: 'ID proof',
  coming_from: 'Coming from',
  going_to: 'Going to',
  car_no: 'Vehicle no.',
  car_model: 'Vehicle model',
  customer_gstin: 'GSTIN',
};

/** The answers the guest gave, in form order, blanks left out. */
export function formAnswers(data: GuestFormData | null): { key: keyof GuestFormData; label: string; value: string }[] {
  if (!data) return [];
  return FIELD_MAP.map(([k]) => ({ key: k, label: FIELD_LABELS[k], value: String(data[k] ?? '').trim() })).filter((a) => a.value);
}

/**
 * The booking with the guest's answers filled in. A blank answer keeps what
 * the desk already had; money, rooms and dates are never touched.
 */
export function applyFormToRow(row: BookingRow, data: GuestFormData, formId: string): BookingRow {
  const next: BookingRow = { ...row, guest_submission_id: formId };
  for (const [k, col] of FIELD_MAP) {
    let v = String(data[k] ?? '').trim();
    if (!v) continue;
    if (k === 'adults' || k === 'children') continue; // set together below
    if (k === 'customer_gstin' || k === 'car_no') v = v.toUpperCase();
    (next as unknown as Record<string, unknown>)[col] = v;
  }
  const adults = parseInt(String(data.adults ?? ''), 10);
  if (adults >= 1) {
    const children = Math.max(0, parseInt(String(data.children ?? '0'), 10) || 0);
    next.adults = adults;
    next.children = children;
    next.persons = String(adults + children);
  }
  return next;
}
