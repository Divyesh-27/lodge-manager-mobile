import { useState } from 'react';
import { LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button, Notice } from '@/components/ui';
import * as cloud from '@/sync/cloud';
import { retryAccess, stopSync } from '@/sync/engine';

/**
 * Signed in, but the account is not on public.staff_allowlist. Under the
 * desktop's staff-only rules every read would quietly return nothing, so the
 * phone stops here instead of showing an empty lodge.
 */
export function AccessDeniedScreen({ email }: { email: string | null }) {
  const [busy, setBusy] = useState(false);
  const [stillDenied, setStillDenied] = useState(false);

  const retry = async () => {
    setBusy(true);
    setStillDenied(false);
    const ok = await retryAccess();
    setStillDenied(!ok);
    setBusy(false);
  };

  return (
    <div className="pt-safe pb-safe flex h-full flex-col px-6">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <ShieldAlert size={48} className="text-status-maintenance" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold">This account can't sync</h1>
        <p className="mt-2 text-base text-muted-foreground">
          {email ?? 'This account'} signed in, but it is not on the lodge's staff list in Supabase, so the cloud shows it nothing.
        </p>
      </div>
      <div className="space-y-3 pb-6">
        <Notice>
          The desktop and the phone use one account. In the Supabase SQL editor, add the same email the desktop signs in with to
          <span className="font-semibold"> public.staff_allowlist</span>, then tap Try again. Or sign out and use that account here.
        </Notice>
        {stillDenied && <div className="text-sm text-destructive">Still not on the list.</div>}
        <Button className="min-h-[56px] w-full" disabled={busy} onClick={() => void retry()}>
          <RefreshCw size={18} className={busy ? 'animate-spin' : ''} aria-hidden /> Try again
        </Button>
        <Button
          variant="outline"
          className="min-h-[56px] w-full"
          onClick={() => {
            stopSync();
            void cloud.signOut();
          }}
        >
          <LogOut size={18} aria-hidden /> Sign out
        </Button>
      </div>
    </div>
  );
}
