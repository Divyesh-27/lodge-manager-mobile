import { todayStr } from '@/utils/roomDayStatus';
import { installRipples, withViewTransition } from '@/lib/motion';
import { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { BedDouble, CalendarDays, ClipboardList, Ellipsis, LayoutDashboard } from 'lucide-react';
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
import { PurchaseScreen } from '@/screens/purchase/PurchaseScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { UpdateBanner } from '@/update/UpdateBanner';
import { SyncErrorBanner } from '@/components/SyncErrorBanner';
import { checkForUpdate } from '@/update/updater';
import type { MobileBooking } from '@/data/mappers';
import { CloudCheckSheet } from '@/screens/CloudCheckSheet';
import { NeedsAttentionSheet } from '@/screens/NeedsAttentionSheet';
import { startSync, stopSync } from '@/sync/engine';
import { NotificationsSheet } from '@/screens/NotificationsSheet';
import { ReserveSheet } from '@/screens/requests/ReserveSheet';
import { RequestsSheet } from '@/screens/requests/RequestsSheet';
import { AddFab } from '@/components/AddFab';
import { purgeOldSharedDocs } from '@/sync/cloud';
import { askAlertPermission, clearAlerts, OPEN_REQUESTS_EVENT, startAlerts } from '@/notify/notify';
import { useSyncStatus } from '@/sync/useSyncStatus';
import { useTheme } from '@/theme/theme';

type TabId = 'dashboard' | 'rooms' | 'calendar' | 'bookings';

const SUPPORTS_VT = typeof document !== 'undefined' && 'startViewTransition' in document;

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
    goTab('rooms');
  };
  /** Switch tabs with a sideways glide in the direction of travel. */
  const goTab = (next: TabId) => {
    const from = TABS.findIndex((t) => t.id === tab);
    const to = TABS.findIndex((t) => t.id === next);
    if (next === tab) return;
    withViewTransition(() => setTab(next), to >= from ? 'forward' : 'back');
  };
  useEffect(() => installRipples(), []);
  const activeIndex = TABS.findIndex((t) => t.id === tab);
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
      void clearAlerts();
      resetData();
      setTab('dashboard');
    }
    return undefined;
  }, [auth.status]);

  // Phone notifications (arrivals, checkouts, day summary, new bookings,
  // guest forms). Android asks once for permission after sign-in.
  const openRoomRef = useRef(openRoom);
  openRoomRef.current = openRoom;
  useEffect(() => {
    if (auth.status !== 'signedIn') return undefined;
    if (!localStorage.getItem('alert_permission_asked')) {
      localStorage.setItem('alert_permission_asked', '1');
      void askAlertPermission().catch(() => undefined);
    }
    // Bill/receipt links last 7 days; clear old PDFs from the cloud once a day.
    const today = todayStr();
    if (localStorage.getItem('shared_docs_purged_on') !== today) {
      localStorage.setItem('shared_docs_purged_on', today);
      void purgeOldSharedDocs().catch(() => undefined);
    }
    const openRequests = () => setOverlay('requests');
    window.addEventListener(OPEN_REQUESTS_EVENT, openRequests);
    const stop = startAlerts((roomNo) => openRoomRef.current(roomNo));
    return () => {
      window.removeEventListener(OPEN_REQUESTS_EVENT, openRequests);
      stop();
    };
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
      <main key={tab} className={`min-h-0 flex-1 ${SUPPORTS_VT ? '' : 'screen-in'}`}>
        {tab === 'dashboard' && <DashboardScreen sync={sync} onOpenRoom={openRoom} onOpenRequests={() => setOverlay('requests')} />}
        {tab === 'rooms' && <RoomCardsScreen onNewBooking={setNewBooking} focusRoom={focusRoom} onFocusDone={() => setFocusRoom(null)} />}
        {tab === 'calendar' && <CalendarScreen onNewBooking={setNewBooking} />}
        {tab === 'bookings' && <BookingsScreen onNewBooking={setNewBooking} onReserve={() => setOverlay('reserve')} />}
      </main>

      {/* "+": New booking / Reserve booking (Bookings has its own buttons). */}
      {tab !== 'bookings' && !overlay && !newBooking && (
        <AddFab onNewBooking={() => setNewBooking({ roomNos: [], date: todayStr(), isReservation: false })} onReserve={() => setOverlay('reserve')} />
      )}

      <SyncErrorBanner online={sync.online} />
      <UpdateBanner />

      {saved && (
        <div role="status" key={saved} className="toast-spring mx-3 mb-2 rounded-2xl border border-status-available/40 bg-card px-4 py-3 text-sm font-medium shadow-lg">
          <span className="flex items-center gap-3">
            <svg width="24" height="24" viewBox="0 0 24 24" className="shrink-0 text-status-available" aria-hidden>
              <circle className="tick-circle" cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
              <path className="tick-mark" d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {saved}
          </span>
        </div>
      )}

      <nav className="vt-static pb-safe border-t bg-card" aria-label="Main">
        <ul className="relative grid grid-cols-5">
          {/* The pill glides (with a little spring) to the active tab. */}
          <li aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/5 transition-transform duration-[420ms]" style={{ transform: `translateX(${Math.max(0, activeIndex) * 100}%)`, transitionTimingFunction: 'cubic-bezier(0.34, 1.4, 0.64, 1)', opacity: overlay ? 0 : 1 }}>
            <span className="absolute left-1/2 top-1.5 h-8 w-14 -translate-x-1/2 rounded-full bg-accent/15" />
          </li>
          {TABS.map(({ id, label, Icon }) => {
            const active = tab === id && !overlay;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => { goTab(id); setOverlay(null); }}
                  aria-current={active ? 'page' : undefined}
                  className={`press-scale relative flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors duration-200 ${
                    active ? 'text-accent' : 'text-muted-foreground'
                  }`}
                >
                  <Icon key={active ? 'on' : 'off'} size={22} strokeWidth={active ? 2.4 : 2} aria-hidden className={`relative ${active ? 'nav-icon-pop' : ''}`} />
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
              <Ellipsis size={22} strokeWidth={2} aria-hidden />
              More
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
      {overlay === 'purchase' && <PurchaseScreen onClose={() => setOverlay(null)} />}
      {overlay === 'profile' && <ProfileScreen onClose={() => setOverlay(null)} sync={sync} email={auth.email} />}
      {overlay === 'history' && <HistoryScreen onClose={() => setOverlay(null)} />}
      {overlay === 'admin' && <AdminScreen onClose={() => setOverlay(null)} />}
      <CloudCheckSheet open={overlay === 'cloud-check'} onClose={() => setOverlay(null)} />
      <NeedsAttentionSheet open={overlay === 'needs-attention'} onClose={() => setOverlay(null)} />
      <NotificationsSheet open={overlay === 'notifications'} onClose={() => setOverlay(null)} />
      <ReserveSheet open={overlay === 'reserve'} onClose={() => setOverlay(null)} onSent={() => setSaved('Request link sent')} />
      <RequestsSheet open={overlay === 'requests'} onClose={() => setOverlay(null)} />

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
