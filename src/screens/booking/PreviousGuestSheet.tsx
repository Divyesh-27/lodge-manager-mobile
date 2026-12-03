import { useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { Sheet } from '@/components/ui';
import { useData } from '@/data/store';
import { formatDateTime } from '@/lib/datetime';
import { RETENTION_DAYS } from '@/sync/constants';
import { previousGuests, searchGuests, type PreviousGuest } from './previousGuests';

/** Pick a guest who stayed before; their details fill the guest step. */
export function PreviousGuestSheet({ open, onPick, onClose }: { open: boolean; onPick: (g: PreviousGuest) => void; onClose: () => void }) {
  const bookings = useData((s) => s.bookings);
  const history = useData((s) => s.history);
  const [query, setQuery] = useState('');
  const guests = useMemo(() => previousGuests([...history, ...bookings]), [bookings, history]);
  const found = useMemo(() => searchGuests(guests, query), [guests, query]);

  return (
    <Sheet open={open} onClose={onClose} title="Previous guest">
      <label className="flex items-center gap-2 rounded-lg bg-secondary px-3">
        <Search size={18} className="text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name or mobile number"
          aria-label="Search previous guests"
          className="min-h-touch min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/60"
        />
      </label>
      <p className="text-sm text-muted-foreground">
        Fills name, mobile, address, ID proof type and vehicle. Room, dates and advance stay as you set them. Guests from current bookings and the last {RETENTION_DAYS} days.
      </p>
      {found.length === 0 ? (
        <div className="py-6 text-center text-sm text-muted-foreground">{guests.length === 0 ? 'No guests on this phone yet.' : 'No guest matches.'}</div>
      ) : (
        <div className="divide-y overflow-hidden rounded-xl border bg-card">
          {found.map((g) => (
            <button
              key={`${g.mobile}|${g.guestName}`}
              type="button"
              onClick={() => {
                onPick(g);
                setQuery('');
              }}
              className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left active:bg-secondary"
            >
              <History size={20} className="shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-semibold">{g.guestName}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  {g.mobile || 'No mobile'}
                  {g.address ? ` · ${g.address}` : ''}
                </span>
                <span className="block text-sm text-muted-foreground">
                  Last: {formatDateTime(g.lastCheckIn)} · Room {g.lastRooms.join(', ') || '—'}
                  {g.visits > 1 ? ` · ${g.visits} stays` : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
