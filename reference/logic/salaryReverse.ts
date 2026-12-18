/**
 * Undoing a salary payment (18 Dec 2026). Shared by the desktop store and the
 * phone (copied byte for byte to the phone's src/shared), so both undo a
 * payment the same way.
 *
 * Same steps as the desktop's reverseCyclePayout, plus one it was missing:
 * corrections recorded against the paid month after it was paid (late
 * advances and attendance changes, still Open) are cancelled, and those late
 * advances are put back as "not cut". With the payment gone the month is
 * worked out again from its attendance and advances, so keeping the
 * corrections would cut the same thing twice.
 */
import type { BorrowRecord, Employee, SalaryAdjustment, SalaryAdvance, SalaryPayment, AttendanceRecord } from '@/types';
import { generateEmployeeCycles } from '@/utils/salaryCycleUtils';

export interface ReverseInput {
  employee: Employee;
  paymentId: string;
  reason: string;
  payments: SalaryPayment[];
  advances: SalaryAdvance[];
  borrows: BorrowRecord[];
  adjustments: SalaryAdjustment[];
  attendance: AttendanceRecord[];
  /** YYYY-MM-DD */
  today: string;
  /** ISO timestamp */
  now: string;
}

export type ReverseResult =
  | { ok: false; error: string }
  | { ok: true; payment: SalaryPayment; advances: SalaryAdvance[]; borrows: BorrowRecord[]; adjustments: SalaryAdjustment[] };

/** The changed records for undoing one payment (only the changed ones are returned). */
export function reversePayment(input: ReverseInput): ReverseResult {
  const { employee, paymentId, payments, advances, borrows, adjustments, now } = input;
  const reason = (input.reason || '').trim();
  const payment = payments.find((p) => p.id === paymentId && !p.deleted_at);
  if (!payment || payment.employeeId !== employee.id) return { ok: false, error: 'Payment not found.' };
  if (payment.status === 'Reversed') return { ok: false, error: 'This payment is already undone.' };
  if (!reason) return { ok: false, error: 'Write why the payment is being undone.' };

  // Only the latest paid month can be undone (later months were worked out after it).
  const later = payments.find(
    (p) => p.employeeId === employee.id && !p.deleted_at && p.status !== 'Reversed' && p.id !== paymentId && (p.cycleStart || p.month) > (payment.cycleStart || payment.month),
  );
  if (later) return { ok: false, error: 'Undo the later month first (slip ' + (later.slipNumber || later.id) + ').' };

  // As the desktop: a debt this payout created may already be used or resolved.
  const createdDebts = advances.filter((a) => a.sourcePayoutId === paymentId && !a.deleted_at);
  if (createdDebts.some((d) => (d.resolutions || []).length > 0)) {
    return { ok: false, error: 'This payout created an owed debt that already has recoveries or a write-off recorded. It cannot be undone.' };
  }
  const usedBy = createdDebts
    .map((d) => (d.status === 'Settled' && d.payoutId ? payments.find((p) => p.id === d.payoutId && p.status !== 'Reversed' && !p.deleted_at) : null))
    .find(Boolean);
  if (usedBy) return { ok: false, error: 'The debt from this payout was already deducted on slip ' + (usedBy.slipNumber || usedBy.id) + '. Undo that payout first.' };

  // Borrow recoveries are listed only on the computer that made the payment.
  const recoveries = payment.borrowRecoveries || [];
  if ((Number(payment.borrow_deducted) || 0) > 0 && recoveries.length === 0) {
    return { ok: false, error: 'This payment also recovered a borrow. Undo it on the PC.' };
  }

  const cycleId = generateEmployeeCycles(employee, input.today, payments, input.attendance).find((c) => c.payment?.id === paymentId)?.id ?? null;
  const start = payment.cycleStart || '';
  const end = payment.cycleEnd || '';

  const undonePayment: SalaryPayment = {
    ...payment,
    status: 'Reversed',
    reversed_at: now,
    reversed_reason: reason,
    note: (payment.note ? payment.note + ' · ' : '') + 'Undone: ' + reason,
    updated_at: now,
  };

  const changedAdvances: SalaryAdvance[] = [];
  for (const adv of advances) {
    if (adv.employeeId !== employee.id || adv.deleted_at) continue;
    if (adv.sourcePayoutId === paymentId) {
      changedAdvances.push({ ...adv, status: 'Voided', updated_at: now });
    } else if (adv.payoutId === paymentId) {
      changedAdvances.push({ ...adv, status: 'Open', payoutId: null, deducted_amount: 0, updated_at: now });
    } else if (
      // A late advance: given inside the month after it was paid (desktop: Settled, no payout).
      start && end && adv.kind !== 'debt' && adv.status === 'Settled' && !adv.payoutId &&
      (adv.transactionDate || adv.date) >= start && (adv.transactionDate || adv.date) <= end
    ) {
      changedAdvances.push({ ...adv, status: 'Open', deducted_amount: 0, updated_at: now });
    }
  }

  const recoveryMap = new Map<string, number>();
  for (const rec of recoveries) recoveryMap.set(rec.borrowId, (recoveryMap.get(rec.borrowId) || 0) + Number(rec.amount || 0));
  const changedBorrows: BorrowRecord[] = [];
  for (const b of borrows) {
    const amt = recoveryMap.get(b.id);
    if (!amt || amt <= 0) continue;
    const repaid = Math.max(0, (b.repaid_amount || 0) - amt);
    changedBorrows.push({
      ...b,
      repaid_amount: repaid,
      status: repaid >= b.amount ? 'settled' : repaid > 0 ? 'partially_repaid' : 'outstanding',
      payoutId: null,
      updated_at: now,
    });
  }

  const changedAdjustments: SalaryAdjustment[] = [];
  for (const adj of adjustments) {
    if (adj.employeeId !== employee.id || adj.deleted_at) continue;
    if (adj.payoutId === paymentId) {
      changedAdjustments.push({ ...adj, status: 'Open', payoutId: null, updated_at: now });
    } else if (cycleId && adj.cycleId === cycleId && adj.status === 'Open' && (adj.type === 'late_advance' || adj.type === 'auto_attendance_change')) {
      changedAdjustments.push({ ...adj, status: 'Voided', updated_at: now });
    }
  }

  return { ok: true, payment: undonePayment, advances: changedAdvances, borrows: changedBorrows, adjustments: changedAdjustments };
}
