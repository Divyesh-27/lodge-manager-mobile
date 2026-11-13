import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import * as cloud from '@/sync/cloud';

export type AuthStatus = 'loading' | 'unconfigured' | 'signedOut' | 'signedIn';

export interface AuthState {
  status: AuthStatus;
  email: string | null;
  userId: string | null;
}

/** Session from secure storage, kept in step with Supabase auth events. */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>({
    status: cloud.cloudAvailable ? 'loading' : 'unconfigured',
    email: null,
    userId: null,
  });

  useEffect(() => {
    if (!cloud.cloudAvailable) return;
    const apply = (s: Session | null) =>
      setState({ status: s ? 'signedIn' : 'signedOut', email: s?.user.email ?? null, userId: s?.user.id ?? null });
    let alive = true;
    void cloud.getSession().then((s) => alive && apply(s));
    const off = cloud.onAuthChange((s) => alive && apply(s));
    return () => {
      alive = false;
      off();
    };
  }, []);

  return state;
}
