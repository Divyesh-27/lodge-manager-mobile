import type { SqlDb } from '@/db/types';
import { getMeta, setMeta } from '@/db/schema';
import { toLocalDateString } from '@/utils/dateUtils';

/**
 * Phone bill numbers. Same rule as the desktop's getNextBillNumber (per local
 * day, reset to 1), but with the "M" prefix so a phone number can never
 * collide with or advance the desktop's counter (PRD: BILL NUMBERS).
 */
export const MOBILE_BILL_PREFIX = 'M';

export interface BillNumber {
  billNo: number;
  billDate: string;
  billPrefix: string;
}

/** Consumes the next number for `today`. Call once per booking, inside the save transaction. */
export async function nextBillNumber(db: SqlDb, today: string = toLocalDateString()): Promise<BillNumber> {
  const date = await getMeta(db, 'bill_counter_date');
  const count = Number((await getMeta(db, 'bill_counter_count')) ?? 0);
  const billNo = date === today ? count + 1 : 1;
  await setMeta(db, 'bill_counter_date', today);
  await setMeta(db, 'bill_counter_count', String(billNo));
  return { billNo, billDate: today, billPrefix: MOBILE_BILL_PREFIX };
}

/**
 * Receipt id of the nth advance on a booking, exactly as the desktop builds it
 * (Registration.tsx, BillingModal.tsx) but with the prefixed bill number.
 */
export function advanceReceiptId(bill: { billNo: number; billDate: string; billPrefix?: string }, n: number): string {
  const no = bill.billPrefix ? `${bill.billPrefix}-${bill.billNo}` : String(bill.billNo);
  return `ADV-${bill.billDate.replace(/\//g, '')}-${no}-${n}`;
}
