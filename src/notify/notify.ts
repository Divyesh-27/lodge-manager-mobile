import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { useData } from '@/data/store';
import type { MobileBooking } from '@/data/mappers';
import * as cloud from '@/sync/cloud';
import { getCheckoutFirst } from '@/utils/availabilityUtils';
import {
  clashAlert,
  requestAlert,
  DEFAULT_ALERTS,
  guestFormAlert,
  newBookingAlert,
  newFromOthers,
  planAlerts,
  type AlertKind,
  type AlertSettings,
  type PlannedAlert,
} from './plan';

/**
 * Real Android notifications (status bar / notification panel), 10 Dec 2026.
 *
 * - Scheduled (fire even when the app is closed): arrival an hour before
 *   check-in, checkout due, 8 AM day summary. Re-planned on every sync.
 * - Instant (while the app is open or recently used): a booking made on
 *   another device, a guest filling the form link.
 *
 * Settings are per phone (Menu > Notifications).
 */

const CHANNEL = 'lodge-alerts';
const SETTINGS_KEY = 'alert_settings_v1';
const SEEN_KEY = 'alert_seen_bookings_v1';
const FORMS_KEY = 'alert_seen_forms_v1';
const PLAN_KEY = 'alert_plan_v1';
const SCHEDULED_KINDS: AlertKind[] = ['arrival', 'checkout', 'summary', 'clash'];
const CLASH_KEY = 'alert_seen_clashes_v1';
const REQUESTS_KEY = 'alert_seen_requests_v1';
export const OPEN_REQUESTS_EVENT = 'lodge:open-requests';

const native = () => Capacitor.isNativePlatform();

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or blocked: alerts still work this session */
  }
};

export function getAlertSettings(): AlertSettings {
  return { ...DEFAULT_ALERTS, ...readJson<Partial<AlertSettings>>(SETTINGS_KEY, {}) };
}

export async function setAlertSettings(next: AlertSettings): Promise<void> {
  writeJson(SETTINGS_KEY, next);
  localStorage.removeItem(PLAN_KEY);
  await reschedule(useData.getState().bookings);
}

/** 'granted' | 'denied' | 'prompt' (or 'unsupported' off Android). */
export async function alertPermission(): Promise<string> {
  if (!native()) return 'unsupported';
  return (await LocalNotifications.checkPermissions()).display;
}

/** Asks Android for permission to show notifications (Android 13+ shows a dialog). */
export async function askAlertPermission(): Promise<string> {
  if (!native()) return 'unsupported';
  const r = await LocalNotifications.requestPermissions();
  if (r.display === 'granted') await ensureChannel();
  return r.display;
}

let channelReady = false;
async function ensureChannel() {
  if (channelReady || !native()) return;
  await LocalNotifications.createChannel({
    id: CHANNEL,
    name: 'Lodge alerts',
    description: 'Arrivals, checkouts, new bookings and guest forms',
    importance: 4,
    visibility: 1,
    vibration: true,
    lights: true,
    lightColor: '#C9A227',
  });
  channelReady = true;
}

const toNative = (a: PlannedAlert, scheduled: boolean) => ({
  id: a.id,
  channelId: CHANNEL,
  title: a.title,
  body: a.body,
  largeBody: a.body,
  smallIcon: 'ic_stat_lodge',
  iconColor: '#C9A227',
  autoCancel: true,
  extra: { kind: a.kind, bookingId: a.bookingId ?? null },
  ...(scheduled ? { schedule: { at: a.at, allowWhileIdle: true } } : {}),
});

/** Replaces this phone's scheduled alerts with a fresh plan (skips when nothing changed). */
async function reschedule(bookings: MobileBooking[]) {
  if (!native() || (await alertPermission()) !== 'granted') return;
  await ensureChannel();
  const policy = useData.getState().checkoutPolicy;
  const plan = planAlerts(bookings, new Date(), getAlertSettings(), policy);
  const signature = JSON.stringify(plan.map((a) => [a.id, a.at.getTime(), a.title, a.body]));
  const pending = await LocalNotifications.getPending();
  const ours = pending.notifications.filter((n) => SCHEDULED_KINDS.includes((n.extra as { kind?: AlertKind } | undefined)?.kind as AlertKind));
  // Same plan and Android still holds every alert: nothing to do. (An app
  // update or "clear data" wipes Android's alarms, so check what it holds.)
  const held = new Set(ours.map((n) => n.id));
  if (signature === localStorage.getItem(PLAN_KEY) && ours.length === plan.length && plan.every((a) => held.has(a.id))) return;
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
  if (plan.length) await LocalNotifications.schedule({ notifications: plan.map((a) => toNative(a, true)) });
  localStorage.setItem(PLAN_KEY, signature);
}

async function showNow(alerts: PlannedAlert[]) {
  if (!alerts.length || !native() || (await alertPermission()) !== 'granted') return;
  await ensureChannel();
  await LocalNotifications.schedule({ notifications: alerts.map((a) => toNative(a, false)) });
}

/** Announces bookings that other devices made since this phone last looked. */
async function announceNewBookings(bookings: MobileBooking[]) {
  const deviceId = useData.getState().deviceId;
  if (!deviceId) return;
  const stored = readJson<string[] | null>(SEEN_KEY, null);
  const seen = stored ? new Set(stored) : null;
  const fresh = getAlertSettings().newBooking ? newFromOthers(bookings, seen, deviceId) : [];
  // Remember every open booking (and keep the last few hundred ids).
  const all = new Set([...(stored ?? []), ...bookings.map((b) => b.id)]);
  writeJson(SEEN_KEY, [...all].slice(-500));
  if (!fresh.length) return;
  const now = new Date();
  if (fresh.length <= 3) await showNow(fresh.map((b) => newBookingAlert(b, now)));
  else
    await showNow([
      { ...newBookingAlert(fresh[0], now), title: `${fresh.length} new bookings`, body: fresh.map((b) => `${b.guestName} (${b.roomNos.join(', ')})`).join(', ') },
    ]);
}

/** A clash shows once straight away when first spotted; reminders are scheduled. */
async function announceClashes(bookings: MobileBooking[]) {
  if (!getAlertSettings().clash) return;
  const now = new Date();
  const policy = useData.getState().checkoutPolicy;
  const clashes = getCheckoutFirst(bookings, now, policy);
  const keys = clashes.map((c) => `${c.roomNo}:${c.staying.id}:${c.arriving?.id ?? ''}`);
  const shown = new Set(readJson<string[]>(CLASH_KEY, []));
  const fresh = clashes.filter((_, i) => !shown.has(keys[i]));
  // Remember only current clashes, so a clash that comes back is shown again.
  writeJson(CLASH_KEY, keys);
  // Clear clash alerts still sitting in the panel once that guest is checked out.
  if (native()) {
    const stillIn = new Set(clashes.map((c) => c.staying.id));
    const delivered = (await LocalNotifications.getDeliveredNotifications()).notifications.filter((n) => {
      const x = n.extra as { kind?: string; bookingId?: string } | undefined;
      return x?.kind === 'clash' && x.bookingId && !stillIn.has(x.bookingId);
    });
    if (delivered.length) await LocalNotifications.removeDeliveredNotifications({ notifications: delivered });
  }
  // A distinct id from the scheduled reminders, so a replan doesn't cancel it.
  if (fresh.length) await showNow(fresh.map((c) => ({ ...clashAlert(c, now, policy), id: clashAlert(c, now, policy).id + 1 })));
}

/** A booking request the guest has submitted and not announced yet. */
async function announceRequest(row: { id: string; status: string; data: Parameters<typeof requestAlert>[0]['data'] }) {
  if (row.status !== 'submitted' || !getAlertSettings().request) return;
  const done = new Set(readJson<string[]>(REQUESTS_KEY, []));
  if (done.has(row.id)) return;
  done.add(row.id);
  writeJson(REQUESTS_KEY, [...done].slice(-300));
  await showNow([requestAlert(row, new Date())]);
}

/** A guest form that has been filled and not announced yet. */
async function announceForm(row: cloud.GuestFormLike) {
  if (row.status !== 'submitted' || !getAlertSettings().guestForm) return;
  const done = new Set(readJson<string[]>(FORMS_KEY, []));
  if (done.has(row.id)) return;
  done.add(row.id);
  writeJson(FORMS_KEY, [...done].slice(-300));
  await showNow([guestFormAlert(row, new Date())]);
}

let started = false;
let stops: (() => void)[] = [];

/**
 * Starts alerts for a signed-in phone. `openRoom` is called when a
 * notification is tapped. Returns a stop function.
 */
export function startAlerts(openRoom: (roomNo: string) => void): () => void {
  if (started) return stopAlerts;
  started = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastBookings: MobileBooking[] | null = null;
  let lastPolicy: unknown = null;

  const run = () => {
    const s = useData.getState();
    // Wait for the first finished pull, so a fresh install doesn't announce everything.
    if (!s.cacheLoaded || !s.lastSyncAt) return;
    // Plan again when bookings or the Admin checkout time change.
    if (s.bookings === lastBookings && s.checkoutPolicy === lastPolicy) return;
    lastBookings = s.bookings;
    lastPolicy = s.checkoutPolicy;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void reschedule(s.bookings).catch((e) => console.warn('[alerts] schedule failed', e));
      void announceNewBookings(s.bookings).catch((e) => console.warn('[alerts] new bookings failed', e));
      void announceClashes(s.bookings).catch((e) => console.warn('[alerts] clashes failed', e));
    }, 1500);
  };
  stops.push(useData.subscribe(run));
  run();

  // Guest forms and booking requests: live while the app runs, plus any filled in the last day.
  stops.push(cloud.watchGuestForms((row) => void announceForm(row)));
  stops.push(cloud.watchBookingRequests((row) => void announceRequest(row)));
  for (const r of useData.getState().bookingRequests)
    if (r.status === 'submitted' && r.submitted_at && Date.parse(r.submitted_at) > Date.now() - 86_400_000) void announceRequest(r);
  void (async () => {
    try {
      const ids = useData.getState().bookings.map((b) => b.id);
      const since = Date.now() - 86_400_000;
      for (const f of await cloud.fetchGuestForms(ids))
        if (f.status === 'submitted' && f.submitted_at && Date.parse(f.submitted_at) > since) await announceForm(f);
    } catch {
      /* offline */
    }
  })();

  if (native()) {
    let handle: PluginListenerHandle | null = null;
    void LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
      const extra = e.notification.extra as { bookingId?: string; kind?: string } | undefined;
      if (extra?.kind === 'request') {
        window.dispatchEvent(new Event(OPEN_REQUESTS_EVENT));
        return;
      }
      const bookingId = extra?.bookingId;
      const b = bookingId ? useData.getState().bookings.find((x) => x.id === bookingId) : undefined;
      if (b?.roomNos[0]) openRoom(b.roomNos[0]);
    }).then((h) => (handle = h));
    stops.push(() => void handle?.remove());
  }
  return stopAlerts;
}

export function stopAlerts() {
  stops.forEach((f) => f());
  stops = [];
  started = false;
}

/** Signing out: drop scheduled alerts and what this phone remembers. */
export async function clearAlerts() {
  stopAlerts();
  [SEEN_KEY, FORMS_KEY, PLAN_KEY, CLASH_KEY, REQUESTS_KEY].forEach((k) => localStorage.removeItem(k));
  if (!native()) return;
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
}

/** A test notification from the settings page. */
export async function sendTestAlert(): Promise<void> {
  await showNow([{ id: 7, kind: 'summary', at: new Date(), title: 'Notifications are on', body: 'Lodge Manager alerts will show here.' }]);
}
