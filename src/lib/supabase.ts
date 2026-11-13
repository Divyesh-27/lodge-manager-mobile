import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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
 * Phase 0: the client exists but nothing signs in and nothing is fetched.
 * Session persistence is off until Phase 1 moves it to secure storage.
 * Typed with generated types once `npm run gen:types` has been run.
 */
export const supabase: SupabaseClient | null = supabaseProblem
  ? null
  : createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

export const supabaseHost = (() => {
  try {
    return url ? new URL(url).host : '';
  } catch {
    return '';
  }
})();
