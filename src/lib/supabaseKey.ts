/**
 * The app may only hold the publishable key. Reject anything that looks like
 * a secret / service_role key so it can never ship inside an APK.
 */
export function checkPublishableKey(key: string): { ok: true } | { ok: false; reason: string } {
  const k = key.trim();
  if (!k) return { ok: false, reason: 'missing' };
  if (k.startsWith('sb_secret_')) return { ok: false, reason: 'secret key (sb_secret_…) is not allowed in the app' };
  if (k.split('.').length === 3) {
    // Legacy JWT key: read the role claim.
    try {
      const b64 = k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const claims = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')));
      if (claims?.role === 'service_role') return { ok: false, reason: 'service_role key is not allowed in the app' };
    } catch {
      return { ok: false, reason: 'unreadable JWT key' };
    }
  }
  return { ok: true };
}
