import { useEffect } from 'react';

/**
 * Android back button: the most recently opened sheet/mode handles it first.
 * App.tsx calls `handleBack()`; it returns false when nothing was open.
 */
type Handler = () => void;
const stack: Handler[] = [];

export function pushBackHandler(h: Handler): () => void {
  stack.push(h);
  return () => {
    const i = stack.lastIndexOf(h);
    if (i >= 0) stack.splice(i, 1);
  };
}

export function handleBack(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top();
  return true;
}

/** Registers `onBack` while `active` is true. */
export function useBackHandler(active: boolean, onBack: Handler) {
  useEffect(() => {
    if (!active) return;
    return pushBackHandler(onBack);
  }, [active, onBack]);
}
