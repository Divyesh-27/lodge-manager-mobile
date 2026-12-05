import { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { BedDouble, CalendarDays, CircleCheck, ClipboardList, LayoutDashboard, Menu } from 'lucide-react';
import { useAuth } from '@/auth/useAuth';
import { resetData, useData } from '@/data/store';
import { handleBack } from '@/lib/backStack';
import { BookingForm, type BookingPrefill } from '@/screens/booking/BookingForm';
import { useEditBooking } from '@/data/editBooking';
import { BookingsScreen } from '@/screens/BookingsScreen';
import { CalendarScreen } from '@/screens/CalendarScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { StaffScreen } from '@/screens/staff/StaffScreen';
import { RoomCardsScreen } from '@/screens/roomCards/RoomCardsScreen';
import { SignInScreen } from '@/screens/SignInScreen';
import { AccessDeniedScreen } from '@/screens/AccessDeniedScreen';
import { RevenueScreen } from '@/screens/revenue/RevenueScreen';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { AdminScreen } from '@/screens/AdminScreen';
import { Sidebar, type SidebarPage } from '@/components/Sidebar';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { UpdateBanner } from '@/update/UpdateBanner';
import { SyncErrorBanner } from '@/components/SyncErrorBanner';
import { checkForUpdate } from '@/update/updater';
import type { MobileBooking } from '@/data/mappers';
import { CloudCheckSheet } from '@/screens/CloudCheckSheet';
import { NeedsAttentionSheet } from '@/screens/NeedsAttentionSheet';
import { startSync, stopSync } from '@/sync/engine';
import { useSyncStatus } from '@/sync/useSyncStatus';
import { useTheme } from '@/theme/theme';

type TabId = 'dashboard' | 'rooms' | 'calendar' | 'bookings';

const TABS: { id: TabId; label: string; Icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'rooms', label: 'Rooms', Icon: BedDouble },
  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
  { id: 'bookings', label: 'Bookings', Icon: ClipboardList },
];

export default function App() {
  const auth = useAuth();
  const [tab, setTab] = useState<TabId>('dashboard');
  /** A room tapped on the Dashboard: the Rooms tab opens it for today. */
  const [focusRoom, setFocusRoom] = useState<string | null>(null);
  const openRoom = (roomNo: string) => {
    setFocusRoom(roomNo);
    setTab('rooms');
  };
  const [newBooking, setNewBooking] = useState<BookingPrefill | null>(null);
  const editingBooking = useEditBooking((s) => s.editing);
  const closeEdit = useEditBooking((s) => s.close);
  const [saved, setSaved] = useState<string | null>(null);
  // A just-saved booking whose advance receipt is being offered (never printed by itself).
  const [receiptFor, setReceiptFor] = useState<MobileBooking | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [overlay, setOverlay] = useState<SidebarPage | null>(null);
  const sync = useSyncStatus();
  const access = useData((s) => s.access);
  const { pref, choose } = useTheme();

  const tabRef = useRef(tab);
  tabRef.current = tab;
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;

  // One quiet update check per app start (no background checks; see src/update).
  useEffect(() => {
    void checkForUpdate({ silent: true });
  }, []);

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

  // Android back: overlay -> sidebar -> other tab -> Dashboard -> leave.
  useEffect(() => {
    const handle = CapApp.addListener('backButton', () => {
      if (handleBack()) return;
      if (overlayRef.current) { setOverlay(null); return; }
      if (sidebarOpen) { setSidebarOpen(false); return; }
      if (tabRef.current === 'dashboard') void CapApp.minimizeApp();
      else setTab('dashboard');
    });
    return () => void handle.then((h) => h.remove());
  }, [sidebarOpen]);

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
      <main key={tab} className="screen-in min-h-0 flex-1">
        {tab === 'dashboard' && <DashboardScreen sync={sync} onOpenRoom={openRoom} />}
        {tab === 'rooms' && <RoomCardsScreen onNewBooking={setNewBooking} focusRoom={focusRoom} onFocusDone={() => setFocusRoom(null)} />}
        {tab === 'calendar' && <CalendarScreen onNewBooking={setNewBooking} />}
        {tab === 'bookings' && <BookingsScreen onNewBooking={setNewBooking} />}
      </main>

      <SyncErrorBanner online={sync.online} />
      <UpdateBanner />

      {saved && (
        <div
          role="status"
          className="border-t border-status-available/40 bg-status-available/10 px-4 py-3 text-sm font-medium"
          style={{ animation: 'toast-enter 250ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
        >
          <span className="flex items-start gap-2">
            <CircleCheck size={18} className="mt-0.5 shrink-0 text-status-available" aria-hidden />
            {saved}
          </span>
        </div>
      )}

      <nav className="pb-safe border-t bg-card" aria-label="Main">
        <ul className="grid grid-cols-5">
          {TABS.map(({ id, label, Icon }) => {
            const active = tab === id && !overlay;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => { setTab(id); setOverlay(null); }}
                  aria-current={active ? 'page' : undefined}
                  className={`press-scale relative flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors duration-200 ${
                    active ? 'text-accent' : 'text-muted-foreground'
                  }`}
                >
                  <Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden className="transition-transform duration-200" />
                  {label}
                </button>
              </li>
            );
          })}
          {/* Menu button */}
          <li>
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="press-scale relative flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground"
            >
              <Menu size={22} strokeWidth={2} aria-hidden />
              Menu
              {sync.chip.kind !== 'synced' && (
                <span className="absolute right-3 top-2 h-2 w-2 rounded-full bg-status-maintenance animate-pulse" aria-label="sync needs a look" />
              )}
            </button>
          </li>
        </ul>
      </nav>

      {/* Sidebar drawer */}
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onNavigate={setOverlay}
        sync={sync}
        theme={pref}
        onTheme={choose}
        email={auth.email}
      />

      {/* Full-screen overlays from sidebar navigation */}
      {overlay === 'staff' && (
        <div
          className="fixed inset-0 z-40 flex flex-col bg-background"
          style={{ animation: 'slide-in-right 220ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
        >
          <div className="min-h-0 flex-1"><StaffScreen onBack={() => setOverlay(null)} /></div>
        </div>
      )}
      {overlay === 'revenue' && <RevenueScreen onClose={() => setOverlay(null)} />}
      {overlay === 'history' && <HistoryScreen onClose={() => setOverlay(null)} />}
      {overlay === 'admin' && <AdminScreen onClose={() => setOverlay(null)} />}
      <CloudCheckSheet open={overlay === 'cloud-check'} onClose={() => setOverlay(null)} />
      <NeedsAttentionSheet open={overlay === 'needs-attention'} onClose={() => setOverlay(null)} />

      {newBooking && (
        <BookingForm
          prefill={newBooking}
          onClose={() => setNewBooking(null)}
          onSaved={(message, booking) => {
            setNewBooking(null);
            setSaved(message);
            if (booking.advancePayments.length > 0) setReceiptFor(booking);
          }}
        />
      )}
      {editingBooking && (
        <BookingForm
          key={editingBooking.id}
          prefill={{ roomNos: editingBooking.roomNos, date: editingBooking.checkIn.slice(0, 10), isReservation: !!editingBooking.isReservation }}
          editing={editingBooking}
          onClose={closeEdit}
          onSaved={(message) => {
            closeEdit();
            setSaved(message);
          }}
        />
      )}
      <ReceiptSheet
        booking={receiptFor}
        receiptId={receiptFor?.advancePayments[0]?.receiptId ?? null}
        onClose={() => setReceiptFor(null)}
      />
    </div>
  );
}
