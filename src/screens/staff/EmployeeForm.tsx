import { useState } from 'react';
import { DateTimeField } from '@/components/DateTimeField';
import { ChipSelect, NumberField, Switch, TextField } from '@/components/fields';
import { Button, Sheet } from '@/components/ui';
import { saveEmployee, type EmployeeInput } from '@/data/adminWrites';
import type { Employee } from '@/types';
import { toLocalDateString } from '@/utils/dateUtils';

const todayIso = () => toLocalDateString(new Date());

/** Add or edit a staff member (Admin and the Staff screen). Aadhaar and address stay on the PC. */
export function EmployeeSheet({
  employee,
  roles,
  shifts,
  onClose,
}: {
  employee: Employee | null;
  roles: { id: string; name: string; deleted_at?: string | null }[];
  shifts: { id: string; name: string; deleted_at?: string | null }[];
  onClose: () => void;
}) {
  const liveRoles = roles.filter((r) => !r.deleted_at);
  const liveShifts = shifts.filter((s) => !s.deleted_at);
  const [form, setForm] = useState<EmployeeInput>(() => ({
    id: employee?.id,
    name: employee?.name ?? '',
    roleId: employee?.roleId ?? liveRoles[0]?.id ?? '',
    shiftId: employee?.shiftId ?? liveShifts[0]?.id ?? '',
    monthlySalary: employee?.monthlySalary ?? 0,
    joiningDate: employee?.joiningDate ?? todayIso(),
    phone: employee?.phone ?? '',
    status: employee?.status === 'inactive' ? 'inactive' : 'active',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof EmployeeInput>(k: K, v: EmployeeInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveEmployee(form);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title={employee ? `Edit ${employee.name}` : 'New employee'}>
      <TextField label="Name" value={form.name} onChange={(v) => set('name', v)} autoCapitalize="words" />
      <NumberField label="Monthly salary" prefix="₹" value={form.monthlySalary} onChange={(v) => set('monthlySalary', v)} />
      <ChipSelect
        label="Role"
        value={liveRoles.find((r) => r.id === form.roleId)?.name ?? ''}
        options={liveRoles.map((r) => r.name)}
        onChange={(n) => set('roleId', liveRoles.find((r) => r.name === n)?.id ?? '')}
      />
      <ChipSelect
        label="Shift"
        value={liveShifts.find((s) => s.id === form.shiftId)?.name ?? ''}
        options={liveShifts.map((s) => s.name)}
        onChange={(n) => set('shiftId', liveShifts.find((s) => s.name === n)?.id ?? '')}
      />
      <DateTimeField label="Joining date" value={`${form.joiningDate}T09:00`} onChange={(v) => set('joiningDate', v.slice(0, 10))} />
      <TextField label="Phone" hint="optional" value={form.phone ?? ''} onChange={(v) => set('phone', v)} type="tel" inputMode="tel" />
      <Switch label="Active" hint={form.status === 'active' ? 'Shows in attendance and salary' : 'Hidden from attendance'} checked={form.status === 'active'} onChange={(v) => set('status', v ? 'active' : 'inactive')} />
      {error && <div className="text-sm text-destructive">{error}</div>}
      <Button className="min-h-[56px] w-full" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
    </Sheet>
  );
}
