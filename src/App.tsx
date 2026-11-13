import { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { BedDouble, CalendarDays, ClipboardList, Ellipsis, LayoutDashboard, Users } from 'lucide-react';
import { BookingsScreen, CalendarScreen, DashboardScreen, RoomCardsScreen, StaffScreen } from '@/screens/placeholders';
import { MoreScreen } from '@/screens/MoreScreen';
import { useSyncStatus } from '@/sync/useSyncStatus';
import { useTheme } from '@/theme/theme';

type TabId = 'dashboard' | 'rooms' | 'calendar' | 'bookings' | 'staff' | 'more';

const TABS: { id: TabId; label: string; Icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'rooms', label: 'Rooms', Icon: BedDouble },
  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
  { id: 'bookings', label: 'Bookings', Icon: ClipboardList },
  { id: 'staff', label: 'Staff', Icon: Users },
  { id: 'more', label: 'More', Icon: Ellipsis },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('dashboard');
  const sync = useSyncStatus();
  const { pref, choose } = useTheme();

  const tabRef = useRef(tab);
  tabRef.current = tab;

  // Android back: other tab -> Dashboard; Dashboard -> leave the app.
  useEffect(() => {
    const handle = CapApp.addListener('backButton', () => {
      if (tabRef.current === 'dashboard') void CapApp.minimizeApp();
      else setTab('dashboard');
    });
    return () => void handle.then((h) => h.remove());
  }, []);

  return (
    <div className="flex h-full flex-col">
      <main className="min-h-0 flex-1">
        {tab === 'dashboard' && <DashboardScreen />}
        {tab === 'rooms' && <RoomCardsScreen />}
        {tab === 'calendar' && <CalendarScreen />}
        {tab === 'bookings' && <BookingsScreen />}
        {tab === 'staff' && <StaffScreen />}
        {tab === 'more' && <MoreScreen sync={sync} theme={pref} onTheme={choose} />}
      </main>

      <nav className="pb-safe border-t bg-card" aria-label="Main">
        <ul className="grid grid-cols-6">
          {TABS.map(({ id, label, Icon }) => {
            const active = tab === id;
            const badge = id === 'more' && sync.chip.kind !== 'synced';
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => setTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                    active ? 'text-accent' : 'text-muted-foreground'
                  }`}
                >
                  <Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden />
                  {label}
                  {badge && <span className="absolute right-3 top-2 h-2 w-2 rounded-full bg-status-maintenance" aria-label="sync needs a look" />}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
