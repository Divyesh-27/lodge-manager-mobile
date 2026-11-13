import { useState } from 'react';
import { Ban, BedDouble, Pencil } from 'lucide-react';
import { Button, Notice, Sheet } from '@/components/ui';
import { RoomPicker } from '@/screens/booking/RoomPicker';
import type { BookingRow } from '@/data/cloudRows';
import { bookingFromRow } from '@/data/mappers';
import { useData } from '@/data/store';
import { changeStay } from '@/data/writes';
import { getLocalDb } from '@/db';
import { discard, type OutboxItem } from '@/db/outbox';
import { formatRupees } from '@/lib/format';
import { conflictSummary, type Conflict } from '@/sync/conflicts';
import { normalizeToDayStr } from '@/utils/availabilityUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';

/**
 * Conflicts the sender could not resolve. The desktop won; the user decides
 * what happens to their own change: move it to another room, edit the stay, or
 * throw it away. Nothing is merged automatically (PRD: Conflicts).
 */
export function NeedsAttentionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = useData((s) => s.needsAttention);
  const [changing, setChanging] = useState<OutboxItem | null>(null);

  return (
    <>
      <Sheet open={open && !changing} onClose={onClose} title={`Needs attention (${items.length})`}>
        {items.length === 0 ? (
          <Notice>Nothing is waiting. Changes that clash with the desktop appear here.</Notice>
        ) : (
          items.map((item) => <ConflictCard key={item.id} item={item} onChangeRoom={() => setChanging(item)} />)
        )}
      </Sheet>
      {changing && <ChangeRoomSheet item={changing} onClose={() => setChanging(null)} />}
    </>
  );
}

function rowOf(item: OutboxItem): BookingRow {
  return (item.payload as { row: BookingRow }).row;
}

function ConflictCard({ item, onChangeRoom }: { item: OutboxItem; onChangeRoom: () => void }) {
  const row = rowOf(item);
  const booking = bookingFromRow(row);
  const conflict = item.conflict as Conflict | null;
  const [busy, setBusy] = useState(false);

  const throwAway = async () => {
    if (!window.confirm(`Throw away your change for ${booking.guestName}? The desktop version stays as it is.`)) return;
    setBusy(true);
    const { db } = await getLocalDb();
    await discard(db, item.id);
    setBusy(false);
  };

  return (
    <div className="space-y-3 rounded-xl border border-status-maintenance/40 bg-card p-4">
      <div>
        <div className="text-base font-bold">{booking.guestName}</div>
        <div className="text-sm text-muted-foreground">
          {item.op === 'delete' ? 'Cancellation' : item.op === 'insert' ? 'New booking' : 'Change'} · room {booking.roomNos.join(', ')} ·{' '}
          {formatDayLabel(normalizeToDayStr(booking.checkIn))} · {booking.days} night{booking.days === 1 ? '' : 's'}
          {booking.advance > 0 ? ` · advance ${formatRupees(booking.advance)}` : ''}
        </div>
      </div>
      {conflict && <div className="rounded-lg bg-status-maintenance/10 px-3 py-2 text-sm">{conflictSummary(conflict)}</div>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onChangeRoom} disabled={busy}>
          <BedDouble size={18} aria-hidden /> Change room
        </Button>
        <Button variant="secondary" onClick={onChangeRoom} disabled={busy}>
          <Pencil size={18} aria-hidden /> Edit stay
        </Button>
        <Button variant="outline" className="col-span-2 text-destructive" onClick={() => void throwAway()} disabled={busy}>
          <Ban size={18} aria-hidden /> Discard my change
        </Button>
      </div>
    </div>
  );
}

/** Pick different rooms or dates for the refused booking and queue it again. */
function ChangeRoomSheet({ item, onClose }: { item: OutboxItem; onClose: () => void }) {
  const row = rowOf(item);
  const booking = bookingFromRow(row);
  const [roomNos, setRoomNos] = useState<string[]>(booking.roomNos);
  const [checkIn, setCheckIn] = useState(booking.checkIn);
  const [days, setDays] = useState(booking.days);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const { db } = await getLocalDb();
      // Drop the refused attempt, then queue the corrected stay afresh.
      await discard(db, item.id);
      await changeStay(booking.id, { roomNos, checkIn, days });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title={`Move ${booking.guestName}`}>
      <label className="block">
        <span className="mb-1 block text-sm font-semibold">Check-in</span>
        <input type="datetime-local" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className="min-h-[52px] w-full rounded-lg border bg-background px-4 text-base" />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-semibold">Nights</span>
        <input
          type="number"
          min={1}
          value={days}
          onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))}
          className="min-h-[52px] w-full rounded-lg border bg-background px-4 text-base"
        />
      </label>
      <RoomPicker
        checkIn={checkIn}
        days={days}
        selected={roomNos}
        onToggle={(roomNo) => setRoomNos((p) => (p.includes(roomNo) ? p.filter((r) => r !== roomNo) : [...p, roomNo]))}
      />
      {error && <div className="text-sm text-destructive">{error}</div>}
      <Button className="min-h-[56px] w-full" disabled={busy || roomNos.length === 0} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save and try again'}
      </Button>
    </Sheet>
  );
}
