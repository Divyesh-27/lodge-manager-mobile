/**
 * A guest's mobile as WhatsApp wants it: digits with the country code.
 * Ten-digit Indian numbers get 91; a leading 0 or +91 is handled. Null when
 * the number cannot be a phone number.
 */
export function whatsAppNumber(mobile: string | undefined | null): string | null {
  let d = String(mobile ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

/** The message that goes with a receipt or bill. */
export function guestMessage(kind: 'receipt' | 'bill', guestName: string, hotelName: string): string {
  const name = guestName.trim().split(/\s+/)[0] || 'Guest';
  const hotel = hotelName.trim() || 'Hotel Mauli Guest House';
  return kind === 'receipt'
    ? `Namaste ${name}, here is your advance receipt from ${hotel}. Thank you!`
    : `Namaste ${name}, thank you for staying at ${hotel}. Here is your bill.`;
}
