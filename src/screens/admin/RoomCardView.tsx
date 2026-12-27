import { useState } from 'react';
import { Check } from 'lucide-react';
import { Notice } from '@/components/ui';
import { getLocalDb } from '@/db';
import { useData } from '@/data/store';
import { setRoomCardView } from '@/sync/cloud';
import { syncNow } from '@/sync/engine';
import { ROOM_CARD_VIEWS, type RoomCardView } from '@/utils/roomMarks';

/** Admin → Room cards (27 Dec 2026): which cards to show, on every device. */
export function RoomCardViewPage() {
  const view = useData((s) => s.roomCardView);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (v: RoomCardView) => {
    if (v === view) return;
    setBusy(true);
    setMsg(null);
    try {
      await setRoomCardView(v, (await getLocalDb()).deviceId);
      useData.setState({ roomCardView: v });
      setMsg({ ok: true, text: 'Saved on every device.' });
      void syncNow();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Notice>What the Room Cards tab shows. Marks on the Room Marker do not change bookings, billing or free rooms.</Notice>
      <div role="radiogroup" aria-label="Room cards" className="space-y-2">
        {ROOM_CARD_VIEWS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={view === o.id}
            disabled={busy}
            onClick={() => void save(o.id)}
            className={`press-scale flex min-h-[64px] w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left ${view === o.id ? 'border-accent' : ''}`}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold">{o.label}</span>
              <span className="block text-sm text-muted-foreground">{o.hint}</span>
            </span>
            {view === o.id && <Check size={22} className="text-accent" aria-hidden />}
          </button>
        ))}
      </div>
      {busy && <p className="text-sm text-muted-foreground">Saving…</p>}
      {msg && <p className={`text-sm ${msg.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{msg.text}</p>}
    </div>
  );
}
