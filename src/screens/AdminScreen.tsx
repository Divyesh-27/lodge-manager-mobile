import { useMemo, useState } from 'react';
import { PaymentQrs } from './admin/PaymentQrs';
import { RoomDetails } from './admin/RoomDetails';
import { CheckoutTime } from './admin/CheckoutTime';
import { checkoutTimeLabel } from '@/utils/availabilityUtils';
import { ArrowLeft, BedDouble, Building2, CalendarRange, Clock, QrCode, ChevronRight, IndianRupee, Plus, Shield, Sparkles, Trash2, Users } from 'lucide-react';
import { ChipSelect, NumberField, Switch, TextField } from '@/components/fields';
import { Button, Notice, Section, Sheet } from '@/components/ui';
import { DateField, DateTimeField } from '@/components/DateTimeField';
import { addRatePeriod, addRateMode, deleteRatePeriod, setWeekendRule, saveEmployee, saveHotelDetails, setActiveRateMode, setSeasonRate, type EmployeeInput } from '@/data/adminWrites';
import { useData } from '@/data/store';
import { useBackHandler } from '@/lib/backStack';
import { formatRupees } from '@/lib/format';
import type { Employee } from '@/types';
import { getRoomRateForMode } from '@/utils/rateModeUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';

type Page = 'home' | 'seasonRates' | 'ratePeriods' | 'employees' | 'qrs' | 'rooms' | 'checkout';

function AdminItem({ icon, label, subtitle, onClick, disabled }: { icon: React.ReactNode; label: string; subtitle: string; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="press-scale flex min-h-[64px] w-full items-center gap-3 border-b border-border/50 px-4 py-2 text-left last:border-b-0 active:bg-secondary disabled:opacity-50"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{label}</span>
        <span className="block text-sm text-muted-foreground">{subtitle}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

/** Admin Controls: the same settings as the desktop's Admin screen, saved to every device. */
export function AdminScreen({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState<Page>('home');
  const [sheet, setSheet] = useState<'season' | 'hotel' | 'allowlist' | null>(null);
  const { rateModes, activeRateModeId, invoiceSettings, employees, rateRules, paymentQrs, checkoutPolicy } = useData();
  const weekendOn = rateRules.some((r) => r.kind === 'weekend' && r.isActive);
  const periodCount = rateRules.filter((r) => r.kind === 'period').length;
  const activeName = rateModes?.find((m) => m.id === activeRateModeId)?.name ?? 'Normal';
  const activeStaff = employees.filter((e) => !e.deleted_at && e.status !== 'inactive').length;

  useBackHandler(page !== 'home' && !sheet, () => setPage('home'));

  return (
    <div className="pt-safe fixed inset-0 z-40 flex flex-col bg-background" style={{ animation: 'slide-in-right 240ms cubic-bezier(0.22, 1, 0.36, 1) both' }}>
      <div className="flex min-h-[56px] items-center gap-2 border-b px-2">
        <button
          type="button"
          onClick={page === 'home' ? onClose : () => setPage('home')}
          aria-label="Back"
          className="press-scale flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="flex-1 text-lg font-bold">{page === 'home' ? 'Admin Controls' : page === 'seasonRates' ? 'Season rates' : page === 'ratePeriods' ? 'Weekends & rate periods' : page === 'qrs' ? 'Payment QR codes' : page === 'rooms' ? 'Rooms' : page === 'checkout' ? 'Checkout time' : 'Employees'}</h1>
        <span className="pr-3 text-xs text-muted-foreground">v{__APP_VERSION__}</span>
      </div>

      <div key={page} className="screen-in pb-safe min-h-0 flex-1 overflow-y-auto p-4">
        {page === 'home' && (
          <div className="stagger space-y-4">
            <Section title="Rates & pricing">
              <AdminItem icon={<Sparkles size={20} />} label={`Season in use: ${activeName}`} subtitle="New bookings use this season's rates. Tap to switch or add a season." onClick={() => setSheet('season')} />
              <AdminItem icon={<IndianRupee size={20} />} label="Season rates" subtitle="Per-night rate of every room in each season" onClick={() => setPage('seasonRates')} />
              <AdminItem
                icon={<CalendarRange size={20} />}
                label="Weekends & rate periods"
                subtitle={`Weekend prices ${weekendOn ? 'on' : 'off'} · ${periodCount} rate period${periodCount === 1 ? '' : 's'}`}
                onClick={() => setPage('ratePeriods')}
              />
            </Section>
            <Section title="Staff">
              <AdminItem
                icon={<Clock size={20} />}
                label="Checkout time"
                subtitle={checkoutPolicy.enabled ? `${checkoutTimeLabel(checkoutPolicy.time)} · late rooms go to Checkout first` : 'Off'}
                onClick={() => setPage('checkout')}
              />
              <AdminItem icon={<QrCode size={20} />} label="Payment QR codes" subtitle={`${paymentQrs.length} QR code${paymentQrs.length === 1 ? '' : 's'} · shown on advance and check-in forms`} onClick={() => setPage('qrs')} />
              <AdminItem icon={<BedDouble size={20} />} label="Rooms: floor & beds" subtitle="Used to match booking requests" onClick={() => setPage('rooms')} />
              <AdminItem icon={<Users size={20} />} label="Employees" subtitle={`${activeStaff} active · add, edit, salary, joining date`} onClick={() => setPage('employees')} />
              <AdminItem icon={<Shield size={20} />} label="Who can sign in" subtitle="Accounts allowed on the apps" onClick={() => setSheet('allowlist')} />
            </Section>
            <Section title="Bills">
              <AdminItem icon={<Building2 size={20} />} label="Hotel & GST details" subtitle={invoiceSettings.hotel_name || 'Hotel name, address, phone, GST number'} onClick={() => setSheet('hotel')} />
            </Section>
          </div>
        )}
        {page === 'seasonRates' && <SeasonRates />}
        {page === 'ratePeriods' && <RatePeriods />}
        {page === 'employees' && <Employees />}
        {page === 'qrs' && <PaymentQrs />}
        {page === 'checkout' && <CheckoutTime />}
        {page === 'rooms' && <RoomDetails />}
      </div>

      <SeasonSheet open={sheet === 'season'} onClose={() => setSheet(null)} />
      <HotelSheet open={sheet === 'hotel'} onClose={() => setSheet(null)} />
      <Sheet open={sheet === 'allowlist'} onClose={() => setSheet(null)} title="Who can sign in">
        <Notice>
          Two accounts can sign in today: the owner's and hotelmauli.mahurgad@gmail.com. Accounts are added or removed in the cloud by Divyesh, not from a phone, so a lost phone can never give itself or anyone else access.
        </Notice>
      </Sheet>
    </div>
  );
}

/** Switch the season new bookings use, or add a new one. */
function SeasonSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { rateModes, activeRateModeId } = useData();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Season in use">
      {!rateModes && <Notice tone="warn">Seasons have not synced to this phone yet. Tap Sync now in the Menu, then try again.</Notice>}
      {(rateModes ?? []).map((m) => {
        const active = m.id === activeRateModeId;
        return (
          <button
            key={m.id}
            type="button"
            disabled={busy || active}
            onClick={() => {
              if (window.confirm(`Switch to ${m.name}? New bookings on every device will use ${m.name} rates.`)) void run(() => setActiveRateMode(m.id));
            }}
            className={`press-scale flex min-h-touch w-full items-center justify-between rounded-xl border px-4 text-left text-base font-semibold ${active ? 'border-accent bg-accent/10 text-accent' : 'bg-card'}`}
          >
            {m.name}
            {active && <span className="text-sm">In use</span>}
          </button>
        );
      })}
      <div className="flex gap-2 pt-2">
        <div className="flex-1">
          <TextField label="New season" hint="e.g. Christmas" value={name} onChange={setName} />
        </div>
        <Button className="mt-6 self-start" disabled={busy || !name.trim()} onClick={() => void run(async () => { await addRateMode(name); setName(''); })}>
          <Plus size={18} aria-hidden /> Add
        </Button>
      </div>
      {error && <div className="text-sm text-destructive">{error}</div>}
    </Sheet>
  );
}

/**
 * Automatic prices by date: weekend (Saturday and Sunday nights) and dated
 * rate periods, each using a season's rates. A period beats the weekend.
 * Applies to new bookings in the season in use; made bookings keep prices.
 */
function RatePeriods() {
  const { rateModes, rateRules } = useData();
  const seasons = (rateModes ?? []).filter((m) => m.id !== 'normal');
  const names = seasons.map((m) => m.name);
  const idOf = (name: string) => seasons.find((m) => m.name === name)?.id ?? '';
  const nameOf = (id: string) => (rateModes ?? []).find((m) => m.id === id)?.name ?? 'Deleted season';
  const weekend = rateRules.find((r) => r.kind === 'weekend');
  const periods = rateRules.filter((r) => r.kind === 'period').sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? ''));

  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [season, setSeason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!rateModes) return <Notice tone="warn">Seasons have not synced to this phone yet. Tap Sync now in the Menu, then try again.</Notice>;
  if (seasons.length === 0) return <Notice>Add a season first (for example "Weekend" or "Diwali") and set its rates in Season rates.</Notice>;

  const weekendSeason = weekend ? nameOf(weekend.modeId) : '';
  return (
    <div className="space-y-5">
      <Notice>New bookings in the season in use get these prices on matching nights. A rate period beats the weekend. Bookings already made keep their prices.</Notice>

      <Section title="Weekend">
        <div className="space-y-3 p-3">
          <Switch
            label="Weekend prices"
            hint="Saturday and Sunday nights"
            checked={!!weekend?.isActive}
            onChange={(on) => void run(() => setWeekendRule(on, weekend?.modeId ?? seasons[0].id))}
          />
          {weekend?.isActive && (
            <ChipSelect label="Use the rates of" value={names.includes(weekendSeason) ? weekendSeason : ''} options={names} onChange={(n) => n && void run(() => setWeekendRule(true, idOf(n)))} />
          )}
        </div>
      </Section>

      <Section title="Rate periods">
        {periods.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No rate periods yet.</p>}
        {periods.map((p) => (
          <div key={p.id} className="flex items-center gap-3 border-b border-border/50 px-4 py-3 last:border-b-0">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{p.name || nameOf(p.modeId)}</div>
              <div className="text-sm text-muted-foreground">
                {formatDayLabel(p.startDate ?? '')} to {formatDayLabel(p.endDate ?? '')} · {nameOf(p.modeId)}
              </div>
            </div>
            <button
              type="button"
              aria-label="Delete rate period"
              disabled={busy}
              onClick={() => window.confirm('Delete this rate period? Bookings already made keep their prices.') && void run(() => deleteRatePeriod(p.id))}
              className="press-scale flex h-11 w-11 items-center justify-center rounded-full text-destructive active:bg-destructive/10"
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </Section>

      <Section title="Add a rate period">
        <div className="space-y-3 p-3">
          <TextField label="Name" hint="optional, e.g. Diwali week" value={name} onChange={setName} />
          <DateField label="First night" value={from} onChange={setFrom} />
          <DateField label="Last night" value={to} min={from || undefined} onChange={setTo} />
          <ChipSelect label="Use the rates of" value={season} options={names} onChange={(n) => setSeason(n)} />
          <Button
            className="w-full"
            disabled={busy || !from || !to || !season}
            onClick={() =>
              void run(async () => {
                await addRatePeriod({ name, startDate: from, endDate: to, modeId: idOf(season) });
                setName('');
                setFrom('');
                setTo('');
              })
            }
          >
            <Plus size={18} aria-hidden /> Add rate period
          </Button>
        </div>
      </Section>
      {error && <div className="text-sm text-destructive">{error}</div>}
    </div>
  );
}

/** Every room's per-night rate for one season. Normal is the room's own rent. */
function SeasonRates() {
  const { rooms, rateModes, activeRateModeId, roomModeRates } = useData();
  const modes = rateModes ?? [{ id: 'normal', name: 'Normal' }];
  const [modeId, setModeId] = useState(activeRateModeId);
  const mode = modes.find((m) => m.id === modeId) ?? modes[0];
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rateFor = (roomNo: string) => getRoomRateForMode(rooms.find((r) => r.roomNo === roomNo), mode.id, roomModeRates);
  const changed = Object.entries(draft).filter(([roomNo, v]) => v !== rateFor(roomNo));

  const save = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      for (const [roomNo, v] of changed) await setSeasonRate(mode.id, roomNo, v > 0 ? v : null);
      setMessage(`${changed.length} rate${changed.length === 1 ? '' : 's'} saved for ${mode.name}. Every device gets them on its next sync.`);
      setDraft({});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 pb-24">
      <ChipSelect
        label="Season"
        value={mode.name}
        options={modes.map((m) => m.name)}
        onChange={(n) => {
          const m = modes.find((x) => x.name === n);
          if (m) {
            setModeId(m.id);
            setDraft({});
            setMessage(null);
          }
        }}
      />
      <p className="text-sm text-muted-foreground">
        {mode.id === 'normal'
          ? 'Normal is each room’s standard rent.'
          : `Leave a room at its Normal rate, or type a ${mode.name} rate. Clear it to 0 to go back to Normal.`}{' '}
        Existing bookings keep the rate they were made with.
      </p>
      <div className="stagger space-y-2">
        {rooms.map((r) => (
          <div key={r.roomNo} className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2">
            <div className="w-16 shrink-0">
              <div className="text-base font-bold">{r.roomNo}</div>
              <div className="truncate text-xs text-muted-foreground">{r.category}</div>
            </div>
            <div className="min-w-0 flex-1">
              <NumberField label={mode.id === 'normal' ? 'Normal rate' : `${mode.name} rate`} prefix="₹" value={draft[r.roomNo] ?? rateFor(r.roomNo)} onChange={(v) => setDraft((d) => ({ ...d, [r.roomNo]: v }))} />
            </div>
            {mode.id !== 'normal' && <div className="w-20 shrink-0 text-right text-xs text-muted-foreground">Normal {formatRupees(r.rent)}</div>}
          </div>
        ))}
      </div>
      {message && <Notice>{message}</Notice>}
      {error && <div className="text-sm text-destructive">{error}</div>}
      <div className="pb-safe fixed inset-x-0 bottom-0 border-t bg-card p-4">
        <Button className="min-h-[56px] w-full text-base" disabled={busy || changed.length === 0} onClick={() => void save()}>
          {busy ? 'Saving…' : changed.length ? `Save ${changed.length} rate${changed.length === 1 ? '' : 's'}` : 'No changes'}
        </Button>
      </div>
    </div>
  );
}

/** Hotel name, address, phone and GST details printed on bills and receipts. */
function HotelSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useData((d) => d.invoiceSettings);
  const [name, setName] = useState(s.hotel_name ?? '');
  const [address, setAddress] = useState(s.hotel_address ?? '');
  const [phone, setPhone] = useState(s.hotel_phone ?? '');
  const [gst, setGst] = useState(s.gst_number ?? '');
  const [gstOn, setGstOn] = useState(!!s.gst_enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveHotelDetails({ hotel_name: name, hotel_address: address, hotel_phone: phone, gst_number: gst, gst_enabled: gstOn });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Hotel & GST details">
      <TextField label="Hotel name" value={name} onChange={setName} />
      <TextField label="Address" value={address} onChange={setAddress} multiline />
      <TextField label="Phone" value={phone} onChange={setPhone} type="tel" inputMode="tel" />
      <TextField label="GST number" value={gst} onChange={(v) => setGst(v.toUpperCase())} />
      <Switch label="GST on bills" hint="Add CGST and SGST at checkout" checked={gstOn} onChange={setGstOn} />
      {error && <div className="text-sm text-destructive">{error}</div>}
      <Button className="min-h-[56px] w-full" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
    </Sheet>
  );
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Employees: add one, or tap to edit salary, role, shift, phone or active status. */
function Employees() {
  const { employees, staffRoles, shifts } = useData();
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const list = useMemo(
    () => employees.filter((e) => !e.deleted_at).sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'active' ? -1 : 1)),
    [employees],
  );
  const roleName = (id: string) => staffRoles.find((r) => r.id === id)?.name ?? '';
  return (
    <div className="space-y-3">
      <Button className="min-h-[56px] w-full text-base" onClick={() => setEditing('new')}>
        <Plus size={20} aria-hidden /> Add employee
      </Button>
      <div className="stagger space-y-2">
        {list.map((e) => (
          <button key={e.id} type="button" onClick={() => setEditing(e)} className="press-scale flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left active:bg-secondary">
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-semibold">{e.name}</div>
              <div className="text-sm text-muted-foreground">
                {roleName(e.roleId) || 'No role'} · {formatRupees(e.monthlySalary)}/month
              </div>
            </div>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${e.status === 'active' ? 'bg-status-available/15 text-status-available' : 'bg-muted text-muted-foreground'}`}>
              {e.status === 'active' ? 'Active' : 'Inactive'}
            </span>
          </button>
        ))}
      </div>
      {editing && <EmployeeSheet employee={editing === 'new' ? null : editing} roles={staffRoles} shifts={shifts} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EmployeeSheet({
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
