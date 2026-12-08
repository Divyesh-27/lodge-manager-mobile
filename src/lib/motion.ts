import { useEffect, useRef, useState } from 'react';

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Runs a screen change inside a View Transition (Chrome / Android WebView
 * 111+): the old screen slides out as the new one slides in, on the GPU.
 * Older WebViews just switch. `direction` picks which way it slides.
 */
export function withViewTransition(update: () => void, direction: 'forward' | 'back' = 'forward') {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (!doc.startViewTransition || reducedMotion()) {
    update();
    return;
  }
  document.documentElement.dataset.navDir = direction;
  doc.startViewTransition(() => {
    // flushSync is not needed: React state updates inside are applied before
    // the snapshot of the new state is taken on the next frame.
    update();
  });
}

/** A number that counts up to its value (ease-out, ~600 ms) when it changes. */
export function useCountUp(value: number, ms = 600): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reducedMotion() || from.current === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/**
 * Material-style ripple on every .press-scale element: a soft circle grows
 * from the finger. One listener for the whole app; transform/opacity only.
 */
export function installRipples() {
  if (typeof document === 'undefined' || reducedMotion()) return () => {};
  const onDown = (e: PointerEvent) => {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('.press-scale');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const r = el.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    const dot = document.createElement('span');
    dot.className = 'ripple';
    dot.style.width = dot.style.height = `${size}px`;
    dot.style.left = `${e.clientX - r.left - size / 2}px`;
    dot.style.top = `${e.clientY - r.top - size / 2}px`;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.classList.add('ripple-host');
    el.appendChild(dot);
    dot.addEventListener('animationend', () => dot.remove(), { once: true });
  };
  document.addEventListener('pointerdown', onDown, { passive: true });
  return () => document.removeEventListener('pointerdown', onDown);
}

/**
 * Swipe a bottom sheet down to close it. The sheet follows the finger, and a
 * flick or a drag past 30% closes it; otherwise it springs back. Starts only
 * from the handle area or when the sheet is scrolled to the top.
 */
export function useSwipeToClose(onClose: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let dragging = false;
    let dy = 0;
    const down = (e: TouchEvent) => {
      if (el.scrollTop > 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [data-no-swipe]')) return;
      startY = lastY = e.touches[0].clientY;
      lastT = performance.now();
      dragging = true;
      dy = 0;
      el.style.transition = 'none';
    };
    const move = (e: TouchEvent) => {
      if (!dragging) return;
      const y = e.touches[0].clientY;
      dy = Math.max(0, y - startY);
      if (dy > 0 && el.scrollTop <= 0) {
        // A little resistance makes it feel attached, not loose.
        el.style.transform = `translateY(${dy * 0.9}px)`;
        if (e.cancelable) e.preventDefault();
      }
      lastY = y;
      lastT = performance.now();
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      const velocity = (lastY - startY) / Math.max(1, performance.now() - lastT + 1);
      const shouldClose = dy > el.offsetHeight * 0.3 || (dy > 40 && velocity > 0.5);
      el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      if (shouldClose) {
        el.style.transform = 'translateY(100%)';
        setTimeout(onClose, 180);
      } else {
        el.style.transform = '';
      }
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [onClose]);
  return ref;
}
