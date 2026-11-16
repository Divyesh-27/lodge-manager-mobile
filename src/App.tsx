import { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { BedDouble, CalendarDays, CircleCheck, ClipboardList, Ellipsis, LayoutDashboard, Users } from 'lucide-react';
import { useAuth } from '@/auth/useAuth';
import { resetData, useData } from '@/data/store';
import { handleBack } from '@/lib/backStack';
import { BookingForm, type BookingPrefill } from '@/screens/booking/BookingForm';
import { BookingsScreen } from '@/screens/BookingsScreen';
import { CalendarScreen } from '@/screens/CalendarScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { MoreScreen } from '@/screens/MoreScreen';
import { StaffScreen } from '@/screens/staff/StaffScreen';
import { RoomCardsScreen } from '@/screens/roomCards/RoomCardsScreen';
import { SignInScreen } from '@/screens/SignInScreen';
import { AccessDeniedScreen } from '@/screens/AccessDeniedScreen';
import { startSync, stopSync } from '@/sync/engine';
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
  const auth = useAuth();
  const [tab, setTab] = useState<TabId>('dashboard');
  const [newBooking, setNewBooking] = useState<BookingPrefill | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const sync = useSyncStatus();
  const access = useData((s) => s.access);
  const { pref, choose } = useTheme();

  const tabRef = useRef(tab);
  tabRef.current = tab;

  // Sync runs only while signed in.
  useEffect(() => {
    if (auth.status === 'signedIn') {
      void startSync();
      return () => stopSync();
    }
    if (auth.status === 'signedOut') {
      resetData();
      setTab('dashboard');
    }
    return undefined;
  }, [auth.status]);

  // Android back: open sheet/mode/form first, then other tab -> Dashboard, then leave.
  useEffect(() => {
    const handle = CapApp.addListener('backButton', () => {
      if (handleBack()) return;
      if (tabRef.current === 'dashboard') void CapApp.minimizeApp();
      else setTab('dashboard');
    });
    return () => void handle.then((h) => h.remove());
  }, []);

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 6000);
    return () => clearTimeout(t);
  }, [saved]);

  if (auth.status === 'loading') {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Starting…</div>;
  }
  if (auth.status !== 'signedIn') return <SignInScreen />;
  if (access === 'denied') return <AccessDeniedScreen email={auth.email} />;

  return (
    <div className="flex h-full flex-col">
      <main className="min-h-0 flex-1">
        {tab === 'dashboard' && <DashboardScreen sync={sync} />}
        {tab === 'rooms' && <RoomCardsScreen onNewBooking={setNewBooking} />}
        {tab === 'calendar' && <CalendarScreen />}
        {tab === 'bookings' && <BookingsScreen onNewBooking={setNewBooking} />}
        {tab === 'staff' && <StaffScreen />}
        {tab === 'more' && <MoreScreen sync={sync} theme={pref} onTheme={choose} email={auth.email} />}
      </main>

      {saved && (
        <div role="status" className="border-t border-status-available/40 bg-status-available/10 px-4 py-3 text-sm font-medium">
          <span className="flex items-start gap-2">
            <CircleCheck size={18} className="mt-0.5 shrink-0 text-status-available" aria-hidden />
            {saved}
          </span>
        </div>
      )}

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

      {newBooking && (
        <BookingForm
          prefill={newBooking}
          onClose={() => setNewBooking(null)}
          onSaved={(message) => {
            setNewBooking(null);
            setSaved(message);
          }}
        />
      )}
    </div>
  );
}
