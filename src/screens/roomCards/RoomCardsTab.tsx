import { useState, type ComponentProps } from 'react';
import { useData } from '@/data/store';
import { RoomCardsScreen } from './RoomCardsScreen';
import { RoomMarkerScreen } from './RoomMarkerScreen';

/** Room Cards tab: the normal cards, the Room Marker, or a switch between them (Admin → Room cards). */
export function RoomCardsTab(props: Omit<ComponentProps<typeof RoomCardsScreen>, 'topBar'>) {
  const view = useData((s) => s.roomCardView);
  const [tab, setTab] = useState<'normal' | 'marker'>('normal');
  // A room tapped on the Dashboard always opens in the normal cards.
  const [forced, setForced] = useState(false);
  if (props.focusRoom && !forced) setForced(true);
  if (props.focusRoom && tab !== 'normal') setTab('normal');

  const shown = view === 'both' ? tab : forced ? 'normal' : view;
  const topBar = view === 'both' && (
    <div role="tablist" aria-label="Room cards" className="mx-4 mb-2 grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
      {([['normal', 'Normal cards'], ['marker', 'Room Marker']] as const).map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={shown === id}
          onClick={() => setTab(id)}
          className={`min-h-[44px] rounded-lg text-sm font-semibold ${shown === id ? 'bg-accent text-accent-foreground' : ''}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  return shown === 'marker' ? <RoomMarkerScreen topBar={topBar} /> : <RoomCardsScreen {...props} topBar={topBar} />;
}
