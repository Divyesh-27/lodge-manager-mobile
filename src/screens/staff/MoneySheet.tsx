import { useState } from 'react';
import { NumberField, TextField } from '@/components/fields';
import { Button, Notice, Sheet } from '@/components/ui';
import { addBorrow, addSalaryAdvance } from '@/data/staffWrites';
import { formatRupees } from '@/lib/format';
import type { Employee } from '@/types';

export type MoneyKind = 'advance' | 'borrow';

/**
 * An advance or a borrow, with the date open so it can be backdated. The date
 * decides which salary cycle it belongs to.
 */
export function MoneySheet({ employee, kind, today, onClose }: { employee: Employee | null; kind: MoneyKind; today: string; onClose: () => void }) {
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setAmount(0);
    setDate(today);
    setReason('');
    setError(null);
    onClose();
  };

  const save = async () => {
    if (!employee) return;
    setBusy(true);
    setError(null);
    try {
      const entry = { employeeId: employee.id, amount, date, reason };
      if (kind === 'advance') await addSalaryAdvance(entry);
      else await addBorrow(entry);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={!!employee} onClose={close} title={`${kind === 'advance' ? 'Advance' : 'Borrow'} for ${employee?.name ?? ''}`}>
      <NumberField label="Amount" prefix="₹" value={amount} onChange={setAmount} />
      <label className="block">
        <span className="mb-1 block text-sm font-semibold">
          Date <span className="font-normal text-muted-foreground">{date !== today ? '(backdated)' : ''}</span>
        </span>
        <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="min-h-[52px] w-full rounded-lg border bg-background px-4 text-base" />
      </label>
      <TextField label="Reason" hint="optional" value={reason} onChange={setReason} />
      <Notice>
        {kind === 'advance'
          ? 'An advance is deducted from the pay of the cycle this date falls in.'
          : 'A borrow is recovered at a payout, and only out of what is left after the advances.'}
      </Notice>
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          {error}
        </div>
      )}
      <Button className="min-h-[56px] w-full" disabled={busy || amount <= 0} onClick={() => void save()}>
        {busy ? 'Saving…' : `Save ${formatRupees(amount)}`}
      </Button>
    </Sheet>
  );
}
