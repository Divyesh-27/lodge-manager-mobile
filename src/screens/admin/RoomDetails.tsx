import { useState } from 'react';
import { Button, Notice, Section, Sheet } from '@/components/ui';
import { ChipSelect, TextField } from '@/components/fields';
import { useData } from '@/data/store';
import { saveRoomDetails } from '@/data/adminWrites';
import { bedsOf, floorOf } from '@/data/bookingRequest';
import type { Room } from '@/types';

const FLOORS = ['Ground', '1st', '2nd', '3rd'] as const;

/** Admin > Rooms: floor and beds of each room, used to match booking requests. */
export function RoomDetails() {
  const rooms = useData((s) => s.rooms);
  const [editing, setEditing] = useState<Room | null>(null);
  const missing = rooms.filter((r) => !floorOf(r.floor)).length;
  return (
    <div className="space-y-4">
      {missing > 0 && <Notice tone="warn">{missing} room{missing === 1 ? ' has' : 's have'} no floor set. Booking requests match rooms by floor, type and beds.</Notice>}
      <Section title="Rooms">
        {rooms.map((r) => {
          const f = floorOf(r.floor);
          const b = bedsOf(r.bedType);
          return (
            <button key={r.roomNo} type="button" onClick={() => setEditing(r)} className="flex w-full items-center gap-3 border-b px-4 py-3 text-left last:border-b-0 active:bg-secondary">
              <span className="flex h-11 w-14 shrink-0 items-center justify-center rounded-lg bg-secondary font-bold tabular-nums">{r.roomNo}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{r.category}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  {r.bedType || 'beds not set'}
                  {b ? ` (${b})` : ''} · {f ? `${f} floor` : <span className="text-amber-500">floor not set</span>}
                </span>
              </span>
            </button>
          );
        })}
      </Section>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing ? `Room ${editing.roomNo}` : ''}>
        {editing && <RoomForm key={editing.roomNo} room={editing} onDone={() => setEditing(null)} />}
      </Sheet>
    </div>
  );
}

function RoomForm({ room, onDone }: { room: Room; onDone: () => void }) {
  const [floor, setFloor] = useState<string>(floorOf(room.floor) ?? '');
  const [bedType, setBedType] = useState(room.bedType ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <ChipSelect label="Floor" value={floor as (typeof FLOORS)[number]} options={FLOORS} onChange={(v) => setFloor(v ?? '')} />
      <TextField label="Beds" hint='as shown on bills, e.g. "Double Bed", "4 Bed"' value={bedType} onChange={setBedType} />
      {error && <div className="text-sm text-destructive">{error}</div>}
      <Button
        className="min-h-[52px] w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await saveRoomDetails(room.roomNo, { floor, bedType });
            onDone();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Save
      </Button>
    </div>
  );
}
