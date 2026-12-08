import { useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button, Notice } from '@/components/ui';
import * as cloud from '@/sync/cloud';
import logo from '@/assets/app-icon.png';

export function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email || !password || busy) return;
    setBusy(true);
    setError(null);
    const res = await cloud.signIn(email, password);
    setBusy(false);
    if (res.error) setError(res.error);
  };

  return (
    <div className="pt-safe pb-safe flex h-full flex-col items-center justify-center overflow-y-auto px-6">
      <div className="screen-in w-full max-w-sm">
      <div className="mb-8 flex flex-col items-center text-center">
        <img src={logo} alt="" className="mb-4 h-36 w-36 rounded-full shadow-lg" />
        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Lodge Manager</div>
        <h1 className="mt-2 text-3xl font-bold">Hotel Mauli</h1>
        <p className="mt-2 text-sm text-muted-foreground">Sign in with the lodge account: the same email and password as the desktop.</p>
      </div>

      <form onSubmit={submit} className="stagger space-y-3 rounded-2xl border bg-card p-5 shadow-sm">
        {!cloud.cloudAvailable && <Notice tone="warn">Supabase is not configured: {cloud.cloudProblem}. Add .env and rebuild.</Notice>}
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Email</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-[52px] w-full rounded-lg border px-4 text-base"
            required
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Password</span>
          <span className="flex items-center rounded-lg border bg-background pr-1">
            <input
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-[52px] w-full min-w-0 flex-1 rounded-lg border-0 bg-transparent px-4 text-base"
              required
            />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="flex h-12 w-12 items-center justify-center text-muted-foreground">
              {show ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </span>
        </label>
        {error && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            {error}
          </div>
        )}
        <Button type="submit" disabled={busy || !cloud.cloudAvailable} className="min-h-[56px] w-full">
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      </div>
    </div>
  );
}
