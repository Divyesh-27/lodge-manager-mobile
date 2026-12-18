import type { EmployeeRow, InvoiceSettingsRow, PaymentQrRow, RateModeRow, RateRuleRow, RoomModeRateRow, RoomRow } from './cloudRows';
import { cachedRow, commitRow, writeContext, type WriteContext } from './writeCore';
import { useData } from './store';

/**
 * Admin Controls on the phone: seasons, season rates, Normal rates, invoice
 * details and employees. Same rows, same ids as the desktop's Admin screen
 * (syncActions.ts), so the desktop applies them as if typed there. Saved
 * locally and queued in one transaction, like every phone write.
 */

const NORMAL = 'normal';

const stamp = (c: WriteContext, version: number | null | undefined, now: Date) => ({
  updated_at: now.toISOString(),
  device: c.deviceId,
  source: 'mobile',
  // Never bumped (CLAUDE.md): the value last pulled.
  version: version ?? 1,
});

async function allRows<T>(c: WriteContext, table: string): Promise<T[]> {
  const rows = await c.db.query<{ row: string }>('SELECT row FROM cloud_cache WHERE tbl = ?', [table]);
  return rows.map((r) => JSON.parse(r.row) as T);
}

/** Makes `modeId` the season new bookings use, and turns the old one off. */
export async function setActiveRateMode(modeId: string, now: Date = new Date()): Promise<void> {
  const c = await writeContext();
  const modes = await allRows<RateModeRow>(c, 'rate_modes');
  const target = modes.find((m) => m.id === modeId);
  if (!target) throw new Error('That season is not on this phone yet. Sync and try again.');
  for (const m of modes) {
    const shouldBeActive = m.id === modeId;
    if (!!m.is_active === shouldBeActive) continue;
    await commitRow(c, { table: 'rate_modes', entity: 'rate_modes', row: { ...m, is_active: shouldBeActive, ...stamp(c, m.version, now) } as RateModeRow, op: 'update' });
  }
}

/**
 * Weekend prices: Saturday and Sunday nights of new bookings use `modeId`'s
 * rates. One shared row, id "weekend", the same as the desktop's.
 */
export async function setWeekendRule(on: boolean, modeId: string, now: Date = new Date()): Promise<void> {
  if (!modeId) throw new Error('Pick the season to use on weekends.');
  const c = await writeContext();
  const old = await cachedRow<RateRuleRow>(c, 'rate_rules', 'weekend');
  const row: RateRuleRow = {
    id: 'weekend',
    kind: 'weekend',
    name: 'Weekend',
    mode_id: modeId,
    start_date: null,
    end_date: null,
    is_active: on,
    deleted_at: null,
    created_at: old?.created_at ?? now.toISOString(),
    ...stamp(c, old?.version, now),
  } as RateRuleRow;
  await commitRow(c, { table: 'rate_rules', entity: 'rate_rules', row, op: old ? 'update' : 'insert' });
}

/** A rate period: nights from `startDate` to `endDate` (inclusive) use `modeId`. */
export async function addRatePeriod(input: { name: string; startDate: string; endDate: string; modeId: string }, now: Date = new Date()): Promise<void> {
  if (!input.startDate || !input.endDate) throw new Error('Pick the first and last night.');
  if (input.endDate < input.startDate) throw new Error('The last night is before the first night.');
  if (!input.modeId) throw new Error('Pick a season.');
  const c = await writeContext();
  const row = {
    id: `period-${crypto.randomUUID()}`,
    kind: 'period',
    name: input.name.trim() || null,
    mode_id: input.modeId,
    start_date: input.startDate,
    end_date: input.endDate,
    is_active: true,
    deleted_at: null,
    created_at: now.toISOString(),
    ...stamp(c, 1, now),
  } as RateRuleRow;
  await commitRow(c, { table: 'rate_rules', entity: 'rate_rules', row, op: 'insert' });
}

/** Removes a rate period on every device (kept as a deleted row so devices hear of it). */
export async function deleteRatePeriod(id: string, now: Date = new Date()): Promise<void> {
  const c = await writeContext();
  const old = await cachedRow<RateRuleRow>(c, 'rate_rules', id);
  if (!old) return;
  const row = { ...old, is_active: false, deleted_at: now.toISOString(), ...stamp(c, old.version, now) } as RateRuleRow;
  await commitRow(c, { table: 'rate_rules', entity: 'rate_rules', row, op: 'update' });
}

/** A new season (e.g. "Christmas"). Its rates start as the Normal rates until set. */
export async function addRateMode(name: string, now: Date = new Date()): Promise<string> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Give the season a name.');
  const c = await writeContext();
  const modes = await allRows<RateModeRow>(c, 'rate_modes');
  if (modes.some((m) => m.name.trim().toLowerCase() === trimmed.toLowerCase())) throw new Error(`A season named "${trimmed}" already exists.`);
  const id = `mode-${crypto.randomUUID()}`;
  const sortOrder = modes.reduce((max, m) => Math.max(max, m.sort_order ?? 0), 0) + 1;
  const row = { id, name: trimmed, is_active: false, sort_order: sortOrder, created_at: now.toISOString(), ...stamp(c, 1, now) } as RateModeRow;
  await commitRow(c, { table: 'rate_modes', entity: 'rate_modes', row, op: 'insert' });
  return id;
}

/**
 * One room's per-night rate in a season. Normal is the room's own rent; any
 * other season stores an override, and clearing it falls back to Normal.
 */
export async function setSeasonRate(modeId: string, roomNo: string, rate: number | null, now: Date = new Date()): Promise<void> {
  const c = await writeContext();
  if (modeId === NORMAL) {
    if (!(rate && rate > 0)) throw new Error('The Normal rate must be more than zero.');
    const rooms = await allRows<RoomRow>(c, 'rooms');
    const room = rooms.find((r) => r.room_no === roomNo || r.id === roomNo);
    if (!room) throw new Error(`Room ${roomNo} is not on this phone yet.`);
    await commitRow(c, { table: 'rooms', entity: 'rooms', row: { ...room, rent: rate, ...stamp(c, room.version, now) } as RoomRow, op: 'update' });
    return;
  }
  const id = `${modeId}:${roomNo}`;
  const existing = await cachedRow<RoomModeRateRow>(c, 'room_mode_rates', id);
  if (!(rate && rate > 0)) {
    if (existing) await commitRow(c, { table: 'room_mode_rates', entity: 'room_mode_rates', row: existing, op: 'delete' });
    return;
  }
  const row = { ...(existing ?? { created_at: now.toISOString() }), id, mode_id: modeId, room_no: roomNo, rate, ...stamp(c, existing?.version, now) } as RoomModeRateRow;
  await commitRow(c, { table: 'room_mode_rates', entity: 'room_mode_rates', row, op: existing ? 'update' : 'insert' });
}

export type HotelDetails = Pick<InvoiceSettingsRow, 'hotel_name' | 'hotel_address' | 'hotel_phone' | 'gst_number' | 'gst_enabled'>;

/** Hotel name, address, phone and GST details printed on bills. */
export async function saveHotelDetails(details: HotelDetails, now: Date = new Date()): Promise<void> {
  const c = await writeContext();
  const rows = await allRows<InvoiceSettingsRow>(c, 'invoice_settings');
  const current = rows.find((r) => r.id === 'default-settings') ?? rows[0];
  if (!current) throw new Error('Invoice settings are not on this phone yet. Sync and try again.');
  const row = {
    ...current,
    hotel_name: details.hotel_name?.trim() || current.hotel_name,
    hotel_address: details.hotel_address?.trim() || current.hotel_address,
    hotel_phone: details.hotel_phone?.trim() ?? current.hotel_phone,
    gst_number: details.gst_number?.trim().toUpperCase() ?? current.gst_number,
    gst_enabled: details.gst_enabled ?? current.gst_enabled,
    ...stamp(c, current.version, now),
  } as InvoiceSettingsRow;
  await commitRow(c, { table: 'invoice_settings', entity: 'invoice_settings', row, op: 'update' });
}

export interface EmployeeInput {
  id?: string;
  name: string;
  roleId: string;
  shiftId: string;
  monthlySalary: number;
  /** YYYY-MM-DD */
  joiningDate: string;
  phone?: string;
  status: 'active' | 'inactive';
}

/** Adds or edits an employee. Aadhaar and address stay on the desktop only. */
export async function saveEmployee(input: EmployeeInput, now: Date = new Date()): Promise<string> {
  if (!input.name.trim()) throw new Error('Enter the employee name.');
  if (!(input.monthlySalary > 0)) throw new Error('Enter the monthly salary.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.joiningDate)) throw new Error('Pick the joining date.');
  // As on the desktop: once a salary month is paid, the joining date changes only on the PC (with a reason).
  if (input.id) {
    const { employees, salaryPayments } = useData.getState();
    const before = employees.find((e) => e.id === input.id);
    const paid = salaryPayments.some((p) => p.employeeId === input.id && p.status === 'Paid' && !p.deleted_at);
    if (before && paid && before.joiningDate !== input.joiningDate) {
      throw new Error('A salary month is already paid, so the joining date can only be changed on the PC.');
    }
  }
  const c = await writeContext();
  const id = input.id ?? crypto.randomUUID();
  const existing = input.id ? await cachedRow<EmployeeRow>(c, 'employees', id) : null;
  const row = {
    ...(existing ?? { created_at: now.toISOString(), deleted_at: null, last_working_date: null }),
    id,
    name: input.name.trim(),
    role_id: input.roleId || null,
    shift_id: input.shiftId || null,
    monthly_salary: input.monthlySalary,
    joining_date: input.joiningDate,
    phone: input.phone?.trim() || null,
    status: input.status,
    ...stamp(c, existing?.version, now),
  } as EmployeeRow;
  await commitRow(c, { table: 'employees', entity: 'employees', row, op: existing ? 'update' : 'insert' });
  return id;
}

/** A room's floor and bed type (used to match booking requests). */
export async function saveRoomDetails(roomNo: string, details: { floor: string; bedType: string }, now: Date = new Date()): Promise<void> {
  const c = await writeContext();
  const rooms = await allRows<RoomRow>(c, 'rooms');
  const room = rooms.find((r) => r.room_no === roomNo);
  if (!room) throw new Error(`Room ${roomNo} is not on this phone yet.`);
  const row = {
    ...room,
    floor: details.floor.trim() || null,
    bed_type: details.bedType.trim() || room.bed_type,
    ...stamp(c, room.version, now),
  } as RoomRow;
  await commitRow(c, { table: 'rooms', entity: 'rooms', row, op: 'update' });
}

/** Adds or edits a payment QR code. `isDefault` makes it the only default. */
export async function savePaymentQr(
  input: { id?: string; label: string; upiId: string; payeeName: string; imagePath: string | null; isDefault: boolean },
  now: Date = new Date(),
): Promise<string> {
  if (!input.label.trim()) throw new Error('Give the QR a name, for example "GPay – Divyesh".');
  if (!input.imagePath && !input.upiId.trim()) throw new Error('Add the QR photo or a UPI ID.');
  const c = await writeContext();
  const all = await allRows<PaymentQrRow>(c, 'payment_qrs');
  const id = input.id ?? `qr-${crypto.randomUUID()}`;
  const old = all.find((q) => q.id === id);
  const live = all.filter((q) => !q.deleted_at);
  const row = {
    ...(old ?? { created_at: now.toISOString(), sort_order: live.length }),
    id,
    label: input.label.trim(),
    upi_id: input.upiId.trim() || null,
    payee_name: input.payeeName.trim() || null,
    image_path: input.imagePath,
    // The first QR is the default even if not ticked.
    is_default: input.isDefault || live.length === 0 || (live.length === 1 && !!old),
    deleted_at: null,
    ...stamp(c, old?.version, now),
  } as PaymentQrRow;
  await commitRow(c, { table: 'payment_qrs', entity: 'payment_qrs', row, op: old ? 'update' : 'insert' });
  if (row.is_default) {
    for (const q of live) {
      if (q.id !== id && q.is_default) {
        await commitRow(c, { table: 'payment_qrs', entity: 'payment_qrs', row: { ...q, is_default: false, ...stamp(c, q.version, now) } as PaymentQrRow, op: 'update' });
      }
    }
  }
  return id;
}

/** Removes a QR code on every device (kept as a deleted row so devices hear of it). */
export async function deletePaymentQr(id: string, now: Date = new Date()): Promise<PaymentQrRow | null> {
  const c = await writeContext();
  const old = await cachedRow<PaymentQrRow>(c, 'payment_qrs', id);
  if (!old) return null;
  await commitRow(c, { table: 'payment_qrs', entity: 'payment_qrs', row: { ...old, deleted_at: now.toISOString(), is_default: false, ...stamp(c, old.version, now) } as PaymentQrRow, op: 'update' });
  return old;
}
