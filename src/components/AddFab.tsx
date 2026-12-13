import { useState } from 'react';
import { CalendarPlus, Plus, UserPlus } from 'lucide-react';
import { useBackHandler } from '@/lib/backStack';

/**
 * The "+" button (13 Dec 2026): opens into New booking (walk-in, full form)
 * and Reserve booking (send the guest a request link).
 */
export function AddFab({ onNewBooking, onReserve }: { onNewBooking: () => void; onReserve: () => void }) {
  const [open, setOpen] = useState(false);
  useBackHandler(open, () => setOpen(false));
  const pick = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  return (
    <>
      {open && <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="fab-scrim fixed inset-0 z-30 bg-black/50" />}
      <div className="fixed right-4 z-40 flex flex-col items-end gap-3" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }}>
        {open && (
          <>
            <FabItem delay={60} icon={<CalendarPlus size={20} />} label="Reserve booking" hint="Send the guest a request link" onClick={() => pick(onReserve)} />
            <FabItem delay={0} icon={<UserPlus size={20} />} label="New booking" hint="Walk-in, full form" onClick={() => pick(onNewBooking)} />
          </>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? 'Close' : 'Add a booking'}
          onClick={() => setOpen((o) => !o)}
          className="press-scale flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-xl shadow-accent/30"
        >
          <Plus size={30} className={`transition-transform duration-300 ${open ? 'rotate-45' : ''}`} aria-hidden />
        </button>
      </div>
    </>
  );
}

function FabItem({ icon, label, hint, onClick, delay }: { icon: React.ReactNode; label: string; hint: string; onClick: () => void; delay: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ animationDelay: `${delay}ms` }}
      className="fab-item press-scale flex items-center gap-3 rounded-2xl border bg-card py-2.5 pl-4 pr-3 text-left shadow-lg active:bg-secondary"
    >
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/15 text-accent">{icon}</span>
    </button>
  );
}
