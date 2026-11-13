import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sessionStorage } from './sessionStorage';
import { checkPublishableKey } from './supabaseKey';

const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

const keyCheck = checkPublishableKey(key);

/** Why the client is unavailable, or null when it is ready. */
export const supabaseProblem: string | null = !url
  ? 'VITE_SUPABASE_URL is not set (.env)'
  : !keyCheck.ok
    ? `VITE_SUPABASE_PUBLISHABLE_KEY: ${keyCheck.reason}`
    : null;

/**
 * The one Supabase client. Only src/sync/cloud.ts may call it; screens never
 * import this file. The session is kept in secure storage (sessionStorage.ts).
 */
export const supabase: SupabaseClient | null = supabaseProblem
  ? null
  : createClient(url, key, {
      auth: {
        storage: sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      realtime: { params: { eventsPerSecond: 2 } },
    });

export const supabaseHost = (() => {
  try {
    return url ? new URL(url).host : '';
  } catch {
    return '';
  }
})();
