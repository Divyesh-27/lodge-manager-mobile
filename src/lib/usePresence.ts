import { useEffect, useState } from 'react';

/**
 * Keeps a panel mounted for `ms` after it closes so its exit animation can
 * play. `closing` is true during that window.
 */
export function usePresence(open: boolean, ms = 200): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return { mounted: mounted || open, closing: mounted && !open };
}
