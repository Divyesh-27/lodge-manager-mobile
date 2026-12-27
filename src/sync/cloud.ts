import { addDays, todayStr } from '@/utils/roomDayStatus';
import { MARK_KEEP_DAYS, type RoomCardView } from '@/utils/roomMarks';
import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import { supabase, supabaseProblem } from '@/lib/supabase';
import type { BookingRow, CloudTable, CloudTables, RoomHoldRow } from '@/data/cloudRows';
import type { GuestFormData, GuestFormRow } from '@/data/guestForm';
import { holdExpiresAt } from './holds';
import { RETENTION_DAYS } from './constants';

/**
 * The ONLY module that talks to Supabase. Everything else goes through
 * these functions, so the backend contract lives in one place.
 */

export const cloudProblem = supabaseProblem;
export const cloudAvailable = supabase !== null;

function client() {
  if (!supabase) throw new Error(supabaseProblem ?? 'Supabase not configured');
  return supabase;
}

// ---------- auth ----------

export async function signIn(email: string, password: string): Promise<{ error: string | null }> {
  const { error } = await client().auth.signInWithPassword({ email: email.trim(), password });
  return { error: error ? friendlyAuthError(error.message) : null };
}

export async function signOut(): Promise<void> {
  await client().auth.signOut({ scope: 'local' });
}

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function onAuthChange(cb: (session: Session | null) => void): () => void {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((_event, session) => cb(session));
  return () => data.subscription.unsubscribe();
}

/**
 * One account signs in on the desktop and the phone. Once the desktop's
 * staff-only migration is applied, that account must be on
 * public.staff_allowlist, and claim_staff_seat() links it on first sign-in.
 *
 * - 'staff'  : on the allowlist, full access.
 * - 'open'   : the staff-only migration is not applied yet (the function
 *              does not exist), so the old open access still applies.
 * - 'denied' : signed in, but not on the allowlist. Under RLS every read then
 *              returns ZERO rows instead of an error, so the phone must not
 *              pull, or it would replace its cached rooms with nothing.
 * - 'error'  : could not ask (offline); try again later.
 */
export type AccessResult = { kind: 'staff' | 'open' | 'denied' } | { kind: 'error'; message: string };

export async function claimSeat(): Promise<AccessResult> {
  try {
    const { data, error } = await client().rpc('claim_staff_seat');
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message)) return { kind: 'open' };
      return { kind: 'error', message: error.message };
    }
    return { kind: data === true ? 'staff' : 'denied' };
  } catch (e) {
    return { kind: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

function friendlyAuthError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login')) return 'Wrong email or password.';
  if (m.includes('email not confirmed')) return 'This account has not been confirmed yet.';
  if (m.includes('fetch') || m.includes('network')) return 'No connection. Check the internet and try again.';
  return msg;
}

// ---------- reads ----------

export type FetchResult<T> = { ok: true; rows: T[] } | { ok: false; missing: true } | { ok: false; missing: false; error: string };

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205', 'PGRST204']);

function classify(error: { code?: string; message: string }): FetchResult<never> {
  if (MISSING_TABLE_CODES.has(error.code ?? '') || /could not find the table|does not exist/i.test(error.message)) {
    return { ok: false, missing: true };
  }
  return { ok: false, missing: false, error: error.message };
}

export async function fetchTable<T extends CloudTable>(table: T): Promise<FetchResult<CloudTables[T]>> {
  // Supabase returns at most 1,000 rows a read; purchase bills grow past that.
  const rows: CloudTables[T][] = [];
  for (let from = 0; ; from += 1000) {
    const paged = table === 'inventory_purchases' || table === 'room_marks';
    let base = client().from(table).select('*');
    if (table === 'room_marks') base = base.gte('start_date', addDays(todayStr(), -MARK_KEEP_DAYS));
    const { data, error } = paged ? await base.order('id').range(from, from + 999) : await base;
    if (error) return classify(error);
    rows.push(...((data ?? []) as CloudTables[T][]));
    if (!paged || (data ?? []).length < 1000) return { ok: true, rows };
  }
}

/**
 * Bookings the phone keeps: every active one plus stays checked out in the
 * last `retentionDays`. `checkout_date` is null on active rows.
 */
export async function fetchBookings(retentionDays: number = RETENTION_DAYS, now: Date = new Date()): Promise<FetchResult<BookingRow>> {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000).toISOString();
  const { data, error } = await client()
    .from('bookings')
    .select('*')
    .or(`status.neq.COMPLETED,status.is.null,checkout_date.gte.${cutoff}`);
  if (error) return classify(error);
  return { ok: true, rows: (data ?? []) as BookingRow[] };
}

// ---------- counts (More > Cloud check) ----------

export type CountKey = 'rooms' | 'activeBookings' | 'history' | 'employees' | 'revenueDays';
export type CountResult = { ok: true; count: number } | { ok: false; missing: boolean; error?: string };

/**
 * How many rows the cloud has, counted the same way the phone keeps them:
 * history over the same 30-day window, employees not soft-deleted.
 * A HEAD request with an exact count: no rows are downloaded.
 */
export async function countCloud(key: CountKey, retentionDays: number = RETENTION_DAYS, now: Date = new Date()): Promise<CountResult> {
  try {
    const c = client();
    const head = { count: 'exact' as const, head: true };
    const cutoff = new Date(now.getTime() - retentionDays * 86_400_000).toISOString();
    const query =
      key === 'rooms'
        ? c.from('rooms').select('id', head)
        : key === 'activeBookings'
          ? c.from('bookings').select('id', head).or('status.is.null,status.in.(RESERVED,CHECKED_IN)')
          : key === 'history'
            ? c.from('bookings').select('id', head).eq('status', 'COMPLETED').gte('checkout_date', cutoff)
            : key === 'employees'
              ? c.from('employees').select('id', head).is('deleted_at', null)
              : c.from('revenue_daily').select('id', head);
    const { count, error } = await query;
    if (error) {
      const r = classify(error);
      return r.ok ? { ok: true, count: 0 } : { ok: false, missing: r.missing, error: r.missing ? undefined : r.error };
    }
    return { ok: true, count: count ?? 0 };
  } catch (e) {
    return { ok: false, missing: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------- writes ----------

export type WriteOutcome = { ok: true } | { ok: false; retry: boolean; error: string };

/** Network and server hiccups are retried; anything the server refuses is not. */
function classifyWrite(error: { code?: string; message: string }): WriteOutcome {
  const code = error.code ?? '';
  const msg = error.message || 'Unknown error';
  if (/fetch|network|timeout|socket|offline/i.test(msg) && !code) return { ok: false, retry: true, error: msg };
  // The cloud table is older than this app: say which side has to change.
  if (code === 'PGRST204' || /column .* does not exist/i.test(msg)) {
    return { ok: false, retry: false, error: `The cloud bookings table is missing a column this app writes (${msg}). The desktop has to add it — see docs/BACKEND_CONTRACT.md section 2.` };
  }
  // 42xxx undefined column/table or no privilege, 23xxx constraint, PGRSTxxx schema: sending again cannot help.
  if (/^(42|23)/.test(code) || code.startsWith('PGRST')) return { ok: false, retry: false, error: `${code}: ${msg}` };
  if (/^5\d\d$/.test(code)) return { ok: false, retry: true, error: msg };
  return { ok: false, retry: true, error: code ? `${code}: ${msg}` : msg };
}

/** Upsert by id: sending the same row twice cannot create a second booking. */
export async function upsertBooking(row: BookingRow): Promise<WriteOutcome> {
  try {
    const { error } = await client().from('bookings').upsert(row, { onConflict: 'id' });
    return error ? classifyWrite(error) : { ok: true };
  } catch (e) {
    return { ok: false, retry: true, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Only a user's cancel reaches this (PRD: Deletes). */
export async function deleteBooking(id: string): Promise<WriteOutcome> {
  try {
    const { error } = await client().from('bookings').delete().eq('id', id);
    return error ? classifyWrite(error) : { ok: true };
  } catch (e) {
    return { ok: false, retry: true, error: e instanceof Error ? e.message : String(e) };
  }
}

/** The current cloud copies of specific rows, for the sender's conflict check. */
export async function fetchRowsByIds<T extends CloudTable>(table: T, ids: string[]): Promise<FetchResult<CloudTables[T]>> {
  if (ids.length === 0) return { ok: true, rows: [] };
  const { data, error } = await client().from(table).select('*').in('id', ids);
  if (error) return classify(error);
  return { ok: true, rows: (data ?? []) as CloudTables[T][] };
}

/** Upsert by id for the staff tables. Sending the same row twice is a no-op. */
export async function upsertRow(table: CloudTable, row: { id: string }): Promise<WriteOutcome> {
  try {
    const { error } = await client().from(table).upsert(row, { onConflict: 'id' });
    return error ? classifyWrite(error) : { ok: true };
  } catch (e) {
    return { ok: false, retry: true, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------- room statuses ----------

/**
 * "Mark clean": the desktop's markCleaned deletes the room's row (id = room
 * number). The delete only matches while the row still says cleaning, so it
 * can never clear a maintenance flag the desktop set in the meantime, and
 * sending it twice is harmless.
 */
export async function clearRoomStatus(roomNo: string): Promise<WriteOutcome> {
  try {
    const { error } = await client().from('room_statuses').delete().eq('id', roomNo).eq('status', 'cleaning');
    return error ? classifyWrite(error) : { ok: true };
  } catch (e) {
    return { ok: false, retry: true, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------- room holds ----------

export async function fetchHolds(): Promise<FetchResult<RoomHoldRow>> {
  const { data, error } = await client().from('room_holds').select('*');
  if (error) return classify(error);
  return { ok: true, rows: (data ?? []) as RoomHoldRow[] };
}

/** Takes or renews this device's hold on a room. One row per (room, device). */
export async function putHold(roomNo: string, deviceId: string, now: Date = new Date()): Promise<WriteOutcome> {
  try {
    const { data, error: readError } = await client()
      .from('room_holds')
      .select('id')
      .eq('room_no', roomNo)
      .eq('device_id', deviceId)
      .limit(1);
    if (readError) return classifyWrite(readError);
    const existing = (data ?? [])[0] as { id: string } | undefined;
    const row = {
      id: existing?.id ?? crypto.randomUUID(),
      room_no: roomNo,
      device_id: deviceId,
      status: 'active',
      expires_at: holdExpiresAt(now),
    };
    const { error } = await client().from('room_holds').upsert(row, { onConflict: 'id' });
    return error ? classifyWrite(error) : { ok: true };
  } catch (e) {
    return { ok: false, retry: true, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Releases this device's hold, as the desktop's releaseRoomHold does. */
export async function releaseHold(roomNo: string, deviceId: string): Promise<WriteOutcome> {
  try {
    const { error } = await client().from('room_holds').delete().eq('room_no', roomNo).eq('device_id', deviceId);
    return error ? classifyWrite(error) : { ok: true };
  } catch (e) {
    return { ok: false, retry: true, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------- realtime ----------

export type RealtimeTable = CloudTable | 'room_holds';
export type ChangeEvent = 'INSERT' | 'UPDATE' | 'DELETE';
export interface Change {
  table: RealtimeTable;
  event: ChangeEvent;
  row: (CloudTables[CloudTable] | RoomHoldRow) | null;
  oldId: string | null;
}

export type ChannelState = 'connecting' | 'live' | 'down';

export function subscribe(tables: RealtimeTable[], onChange: (c: Change) => void, onState: (s: ChannelState) => void): () => void {
  if (!supabase) return () => undefined;
  const sb = supabase;
  let channel: RealtimeChannel = sb.channel(`lodge-mobile-${Math.random().toString(36).slice(2, 8)}`);
  for (const table of tables) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
      const event = payload.eventType as ChangeEvent;
      const row = event === 'DELETE' ? null : (payload.new as CloudTables[CloudTable]);
      const old = payload.old as { id?: string } | undefined;
      onChange({ table, event, row, oldId: old?.id ?? null });
    });
  }
  // A channel being replaced reports CLOSED after the new one is live; ignore it.
  let closed = false;
  onState('connecting');
  channel.subscribe((status) => {
    if (closed) return;
    if (status === 'SUBSCRIBED') onState('live');
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') onState('down');
  });
  return () => {
    closed = true;
    void sb.removeChannel(channel);
  };
}

// ---------- guest forms (online only: a link needs the cloud anyway) ----------

const GUEST_ID_BUCKET = 'guest-id-photos';

export interface NewGuestForm {
  token: string;
  booking_id: string;
  hotel_name: string;
  room_nos: string[];
  check_in: string;
  days: number;
  prefill: GuestFormData;
  device: string;
}

export async function createGuestForm(form: NewGuestForm): Promise<GuestFormRow> {
  const { data, error } = await client()
    .from('guest_forms')
    .insert({ ...form, source: 'mobile' })
    .select('*')
    .single();
  if (error) {
    if (/guest_form_limit_reached/.test(error.message)) {
      const u = await guestFormUsage().catch(() => null);
      throw new Error(
        `This month's guest forms are used up${u ? ` (${u.used} of ${u.limit})` : ''}. They open again on the 1st, or ask for the bigger plan.`,
      );
    }
    throw new Error(/fetch|network/i.test(error.message) ? 'No internet. The form link needs the internet.' : error.message);
  }
  return data as GuestFormRow;
}

export interface GuestFormUsage {
  used: number;
  limit: number;
  plan: string;
}

/** Guest forms made this month (India time) against the plan's monthly limit. */
export async function guestFormUsage(): Promise<GuestFormUsage | null> {
  const { data, error } = await client().rpc('guest_form_usage');
  if (error || !data) return null;
  const d = data as { used?: number; limit?: number; plan?: string };
  return { used: Number(d.used) || 0, limit: Number(d.limit) || 0, plan: d.plan || 'Standard' };
}

export async function fetchGuestForms(bookingIds: string[]): Promise<GuestFormRow[]> {
  if (bookingIds.length === 0) return [];
  const { data, error } = await client().from('guest_forms').select('*').in('booking_id', bookingIds).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as GuestFormRow[];
}

/** Marks a form applied, or cancels a link the guest has not filled. */
export async function setGuestFormStatus(id: string, status: 'applied' | 'revoked', device: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await client()
    .from('guest_forms')
    .update({ status, updated_at: now, device, ...(status === 'applied' ? { applied_at: now } : {}) })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

/** Short-lived links to view a guest's ID photos; the files stay private. */
export async function guestIdPhotoLinks(paths: string[], seconds = 300): Promise<string[]> {
  if (paths.length === 0) return [];
  const { data, error } = await client().storage.from(GUEST_ID_BUCKET).createSignedUrls(paths, seconds);
  if (error) throw new Error(error.message);
  return (data ?? []).map((d) => d.signedUrl).filter((u): u is string => !!u);
}

/** The fields an alert needs from a guest form row. */
export type GuestFormLike = Pick<GuestFormRow, 'id' | 'status' | 'booking_id' | 'room_nos' | 'data'>;

/** Live updates of guest forms while a booking is open on screen. */
export function watchGuestForms(onRow: (row: GuestFormRow) => void): () => void {
  if (!supabase) return () => undefined;
  const sb = supabase;
  const channel = sb
    .channel(`guest-forms-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'guest_forms' }, (payload) => {
      if (payload.eventType !== 'DELETE') onRow(payload.new as GuestFormRow);
    })
    .subscribe();
  return () => void sb.removeChannel(channel);
}

// ---------- bills and receipts sent as links (13 Dec 2026) ----------

const SHARED_DOCS_BUCKET = 'shared-docs';
export const SHARED_DOC_DAYS = 7;

/**
 * Uploads a PDF to the private 'shared-docs' folder and returns a link that
 * works for 7 days. Throws when offline or when the folder is not set up.
 */
export async function sharedPdfLink(fileName: string, pdf: ArrayBuffer): Promise<string> {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const path = `${month}/${crypto.randomUUID()}/${fileName.replace(/[^\w.-]+/g, '_')}`;
  const bucket = client().storage.from(SHARED_DOCS_BUCKET);
  const up = await bucket.upload(path, new Blob([pdf], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: false });
  if (up.error) throw new Error(up.error.message);
  const signed = await bucket.createSignedUrl(path, SHARED_DOC_DAYS * 86_400, { download: fileName });
  if (signed.error || !signed.data?.signedUrl) throw new Error(signed.error?.message ?? 'No link');
  return signed.data.signedUrl;
}

/** Deletes shared PDFs older than their 7-day link (run now and then). */
export async function purgeOldSharedDocs(now: Date = new Date()): Promise<number> {
  const bucket = client().storage.from(SHARED_DOCS_BUCKET);
  const cutoff = now.getTime() - (SHARED_DOC_DAYS + 1) * 86_400_000;
  let removed = 0;
  const months = await bucket.list('', { limit: 100 });
  if (months.error) return 0;
  for (const m of months.data ?? []) {
    const folders = await bucket.list(m.name, { limit: 1000 });
    for (const f of folders.data ?? []) {
      const files = await bucket.list(`${m.name}/${f.name}`, { limit: 10 });
      const old = (files.data ?? []).filter((x) => x.created_at && Date.parse(x.created_at) < cutoff).map((x) => `${m.name}/${f.name}/${x.name}`);
      if (old.length && !(await bucket.remove(old)).error) removed += old.length;
    }
  }
  return removed;
}

// ---------- booking requests (Reserve booking links, 13 Dec 2026) ----------

export async function createBookingRequest(input: {
  token: string;
  mobile: string;
  hotel_name: string;
  prefill: { guest_name?: string; mobile?: string };
  device: string;
}): Promise<import('@/data/bookingRequest').BookingRequestRow> {
  const { data, error } = await client()
    .from('booking_requests')
    .insert({ ...input, source: 'mobile' })
    .select('*')
    .single();
  if (error) {
    if (/guest_form_limit_reached/.test(error.message)) {
      const u = await guestFormUsage().catch(() => null);
      throw new Error(`This month's links are used up${u ? ` (${u.used} of ${u.limit})` : ''}. They open again on the 1st, or ask for the bigger plan.`);
    }
    throw new Error(/fetch|network/i.test(error.message) ? 'No internet. The request link needs the internet.' : error.message);
  }
  return data as import('@/data/bookingRequest').BookingRequestRow;
}

/** Changes a request (offer, confirmation, decline) and returns the saved row. */
export async function updateBookingRequest(
  id: string,
  patch: Record<string, unknown>,
  device: string,
): Promise<import('@/data/bookingRequest').BookingRequestRow> {
  const { data, error } = await client()
    .from('booking_requests')
    .update({ ...patch, device, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet. Try again when online.' : error.message);
  return data as import('@/data/bookingRequest').BookingRequestRow;
}

/**
 * Deletes a request at any stage (14 Dec 2026); an unfilled link stops
 * working. The caller cancels a held or confirmed booking first, so it stays
 * in History → Cancelled. ID photos
 * of a request that never got a booking are deleted with it; a booking's
 * photos are looked after by the lodge PC.
 */
export async function deleteBookingRequest(req: { id: string; token: string; booking_id: string | null; status: string }): Promise<void> {
  const sb = client();
  if (!req.booking_id) {
    const ls = await sb.storage.from(GUEST_ID_BUCKET).list(req.token);
    const paths = (ls.data ?? []).map((o) => `${req.token}/${o.name}`);
    if (paths.length) await sb.storage.from(GUEST_ID_BUCKET).remove(paths);
  }
  const { error } = await sb.from('booking_requests').delete().eq('id', req.id);
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet. Try again when online.' : error.message);
}

/** "HM-0042": the next booking number, one series for every device. */
export async function nextBookingNo(): Promise<string> {
  const { data, error } = await client().rpc('next_booking_no');
  if (error || typeof data !== 'string') throw new Error(error?.message ?? 'Could not get a booking number.');
  return data;
}

export function watchBookingRequests(onRow: (row: import('@/data/bookingRequest').BookingRequestRow) => void): () => void {
  if (!supabase) return () => undefined;
  const sb = supabase;
  const channel = sb
    .channel(`booking-requests-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_requests' }, (payload) => {
      if (payload.eventType !== 'DELETE') onRow(payload.new as import('@/data/bookingRequest').BookingRequestRow);
    })
    .subscribe();
  return () => void sb.removeChannel(channel);
}

// ---------- print at the lodge PC (18 Dec 2026) ----------

export type PrintKind = 'bill' | 'advance' | 'salary_slip' | 'other';
export type PrintJobStatus = 'waiting' | 'printing' | 'printed' | 'failed' | 'cancelled';
export interface PrintJobState {
  status: PrintJobStatus;
  error: string | null;
  printer: string | null;
}

/**
 * Sends a PDF to the lodge PC's printer: uploads it to the private
 * shared-docs folder and adds a print_jobs row. Returns the job id.
 */
export async function sendPrintJob(input: { kind: PrintKind; title: string; fileName: string; pdf: ArrayBuffer; from: string; device: string }): Promise<string> {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const path = `${month}/${crypto.randomUUID()}/${input.fileName.replace(/[^\w.-]+/g, '_')}`;
  const up = await client()
    .storage.from(SHARED_DOCS_BUCKET)
    .upload(path, new Blob([input.pdf], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: false });
  if (up.error) throw new Error(/fetch|network/i.test(up.error.message) ? 'No internet. Nothing was sent to the lodge.' : up.error.message);
  const { data, error } = await client()
    .from('print_jobs')
    .insert({ kind: input.kind, title: input.title, pdf_path: path, requested_by: input.from, device: input.device })
    .select('id')
    .single();
  if (error || !data) {
    void client().storage.from(SHARED_DOCS_BUCKET).remove([path]);
    throw new Error(error?.message ?? 'The print request was not saved.');
  }
  return (data as { id: string }).id;
}

/** Follows one print job until it is printed or failed (live, with a 5-second check as a backup). */
export function watchPrintJob(id: string, onState: (s: PrintJobState) => void): () => void {
  if (!supabase) return () => undefined;
  const sb = supabase;
  let done = false;
  const emit = (row: { status: PrintJobStatus; error: string | null; printer: string | null }) => {
    if (done) return;
    onState({ status: row.status, error: row.error, printer: row.printer });
    if (row.status === 'printed' || row.status === 'failed' || row.status === 'cancelled') stop();
  };
  const channel = sb
    .channel(`print-job-${id.slice(0, 8)}-${Math.random().toString(36).slice(2, 6)}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'print_jobs', filter: `id=eq.${id}` }, (p) => emit(p.new as never))
    .subscribe();
  const poll = setInterval(async () => {
    const { data } = await sb.from('print_jobs').select('status, error, printer').eq('id', id).maybeSingle();
    if (data) emit(data as never);
  }, 5000);
  function stop() {
    done = true;
    clearInterval(poll);
    void sb.removeChannel(channel);
  }
  return stop;
}

/**
 * Links ID photos to a booking for the lodge PC to keep (14 Dec 2026): a
 * guest_forms row marked 'applied' with source 'request' (photos the guest
 * sent with a Reserve link) or 'desk' (photos taken at the desk). These rows
 * are not guest links and don't count towards the monthly limit.
 */
export async function linkIdPhotos(input: {
  token: string;
  bookingId: string;
  photoPaths: string[];
  kind: 'request' | 'desk';
  data?: GuestFormData;
  hotelName: string;
  roomNos: string[];
  checkIn: string;
  days: number;
  device: string;
}): Promise<void> {
  if (input.photoPaths.length === 0) return;
  const now = new Date().toISOString();
  const { error } = await client()
    .from('guest_forms')
    .upsert(
      {
        token: input.token,
        booking_id: input.bookingId,
        hotel_name: input.hotelName,
        room_nos: input.roomNos,
        check_in: input.checkIn,
        days: input.days,
        prefill: {},
        data: input.data ?? {},
        status: 'applied',
        submitted_at: now,
        applied_at: now,
        photo_paths: input.photoPaths,
        device: input.device,
        source: input.kind,
        updated_at: now,
      },
      { onConflict: 'token' },
    );
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet. The ID photo will be linked when online.' : error.message);
}

/** Uploads one desk ID photo (JPEG) into the private folder; returns its path. */
export async function uploadDeskIdPhoto(folder: string, name: string, jpeg: Blob): Promise<string> {
  const path = `${folder}/${name}`;
  const { error } = await client().storage.from(GUEST_ID_BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet.' : error.message);
  return path;
}

/** Saves the lodge checkout time (app_settings): on/off and "HH:MM". */
export async function setCheckoutPolicy(enabled: boolean, time: string, device: string): Promise<void> {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Pick a valid time.');
  const { error } = await client()
    .from('app_settings')
    .upsert({ id: 'default', checkout_time_enabled: enabled, checkout_time: time, updated_at: new Date().toISOString(), device, source: 'mobile' });
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet. Try again when online.' : error.message);
}

/** Which room cards every device shows (app_settings): normal, marker or both. */
export async function setRoomCardView(view: RoomCardView, device: string): Promise<void> {
  const { error } = await client()
    .from('app_settings')
    .upsert({ id: 'default', room_card_view: view, updated_at: new Date().toISOString(), device, source: 'mobile' });
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet. Try again when online.' : error.message);
}

/** The staff's QR-on-guest-form switch (app_settings). On when not set. */
export async function getShowQrOnGuestForm(): Promise<boolean> {
  const { data, error } = await client().from('app_settings').select('show_qr_on_guest_form').eq('id', 'default').maybeSingle();
  if (error || !data) return true;
  return (data as { show_qr_on_guest_form: boolean }).show_qr_on_guest_form !== false;
}

export async function setShowQrOnGuestForm(on: boolean, device: string): Promise<void> {
  const { error } = await client()
    .from('app_settings')
    .upsert({ id: 'default', show_qr_on_guest_form: on, updated_at: new Date().toISOString(), device, source: 'mobile' });
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet. Try again when online.' : error.message);
}

// ---------- purchase bill photos (private 'purchase-photos' folder, 22 Dec 2026) ----------

const PURCHASE_PHOTO_BUCKET = 'purchase-photos';

export async function uploadPurchasePhoto(name: string, jpeg: Blob): Promise<void> {
  const { error } = await client().storage.from(PURCHASE_PHOTO_BUCKET).upload(name, jpeg, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new Error(error.message);
}

/** null when the cloud does not have it (the lodge PC keeps it after copying). */
export async function downloadPurchasePhoto(name: string): Promise<Blob | null> {
  const { data, error } = await client().storage.from(PURCHASE_PHOTO_BUCKET).download(name);
  return error || !data ? null : data;
}

// ---------- payment QR images (public 'payment-qr' folder) ----------

const PAYMENT_QR_BUCKET = 'payment-qr';

export function paymentQrUrl(path: string | null | undefined): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from(PAYMENT_QR_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Uploads a QR image and returns its storage path. */
export async function uploadPaymentQr(id: string, image: Blob): Promise<string> {
  const ext = image.type === 'image/png' ? 'png' : image.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${id}-${Date.now()}.${ext}`;
  const { error } = await client().storage.from(PAYMENT_QR_BUCKET).upload(path, image, { contentType: image.type || 'image/jpeg', upsert: false });
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No internet. Adding a QR needs the internet.' : error.message);
  return path;
}

export async function removePaymentQrImage(path: string): Promise<void> {
  await client().storage.from(PAYMENT_QR_BUCKET).remove([path]);
}

// ---------- delete a staff member everywhere (18 Dec 2026) ----------

/**
 * Removes one employee and all their attendance, advances, borrows,
 * adjustments and salary payments in the cloud, and leaves a tombstone so the
 * PC removes its copy too and nothing brings them back. Needs the internet.
 */
export async function deleteEmployeeEverything(employeeId: string, deviceId: string): Promise<void> {
  const { error } = await client().rpc('delete_employee_everything', { p_id: employeeId, p_device: deviceId });
  if (error) throw new Error(error.message);
}
