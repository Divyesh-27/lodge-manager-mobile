import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import { supabase, supabaseProblem } from '@/lib/supabase';
import type { CloudTable, CloudTables } from '@/data/cloudRows';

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
  const { data, error } = await client().from(table).select('*');
  if (error) return classify(error);
  return { ok: true, rows: (data ?? []) as CloudTables[T][] };
}

/**
 * Bookings the phone keeps: every active one plus stays checked out in the
 * last `retentionDays`. `checkout_date` is null on active rows.
 */
export async function fetchBookings(retentionDays: number, now: Date = new Date()): Promise<FetchResult<CloudTables['bookings']>> {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000).toISOString();
  const { data, error } = await client()
    .from('bookings')
    .select('*')
    .or(`status.neq.COMPLETED,status.is.null,checkout_date.gte.${cutoff}`);
  if (error) return classify(error);
  return { ok: true, rows: (data ?? []) as CloudTables['bookings'][] };
}

// ---------- realtime ----------

export type ChangeEvent = 'INSERT' | 'UPDATE' | 'DELETE';
export interface Change<T extends CloudTable = CloudTable> {
  table: T;
  event: ChangeEvent;
  row: CloudTables[T] | null;
  oldId: string | null;
}

export type ChannelState = 'connecting' | 'live' | 'down';

export function subscribe(
  tables: CloudTable[],
  onChange: (c: Change) => void,
  onState: (s: ChannelState) => void,
): () => void {
  if (!supabase) return () => undefined;
  const sb = supabase;
  let channel: RealtimeChannel = sb.channel(`lodge-mobile-${Math.random().toString(36).slice(2, 8)}`);
  for (const table of tables) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
      const event = payload.eventType as ChangeEvent;
      const row = event === 'DELETE' ? null : (payload.new as CloudTables[typeof table]);
      const old = payload.old as { id?: string } | undefined;
      onChange({ table, event, row, oldId: old?.id ?? null });
    });
  }
  onState('connecting');
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onState('live');
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') onState('down');
  });
  return () => {
    void sb.removeChannel(channel);
  };
}
