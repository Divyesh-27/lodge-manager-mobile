=== PRD: LODGE MANAGER MOBILE v1 ===

PURPOSE
A companion to the desktop Lodge Manager for the owner, the manager and the
front desk. It shows the rooms, creates bookings on the go, and handles
staff attendance and advances. The desktop does billing, checkout and
printing. Target device: iQOO phone, 6.7 inch, Android.

RULES (go into CLAUDE.md)
- The desktop SQLite database is the permanent master. Supabase is a
  temporary sync bridge. The phone is a client.
- Offline-first. Every write is saved locally first, then queued.
- No Aadhaar, ID images, signatures or photos on the phone or in the cloud.
  Collect the ID proof TYPE only.
- The Supabase schema is owned by the desktop repo. This app never
  creates or alters tables. Generate types with supabase gen types.
- Reuse the pure logic in reference/logic (roomDayStatus,
  availabilityUtils, dateUtils, rateModeUtils) unchanged. Never write a
  second availability rule.
- Dates use local time, shown as DD-MM-YYYY. Amounts are in rupees.
- The app holds only the Supabase URL and the publishable key. No
  service_role key, no secrets in the repo. .env stays out of git.
- No paid services. Don't push, tag or publish unless I ask.
- Read the relevant files and report in a few lines before coding. Say
  plainly what you did not run or test.

SCREENS (bottom tabs: Dashboard, Room Cards, Calendar, Bookings, Staff,
More)
1. Sign-in: Supabase email and password. The session is kept in secure
   storage. An optional app lock (fingerprint or PIN).
2. Dashboard: counts (Occupied, Reserved, Available, Cleaning,
   Maintenance), rooms by category, the active rate mode and its rates.
3. Room Cards: one day at a time, a card for every room. Colours: green
   free, blue reserved, red occupied, orange maintenance. Swipe left for
   the next day and right for the previous day. A swipe must start at
   least 24 dp from the screen edge so it doesn't clash with Android's
   back gesture. Also prev/next buttons, a Today button, and a month
   picker opened from the month title. A three-finger swipe is optional
   and only where the OS lets it through. Free card, future date: new
   reservation. Today: check-in. Past: disabled. Booked card: details.
4. Calendar: room rows by day columns for the month, scrolling sideways
   with the room column fixed. Coloured bars span every day of a stay,
   even if the guest hasn't checked in. Tapping a bar opens the booking
   details with a Call button.
5. Bookings: search by name, mobile or room. Filters Active, Future and
   Today's arrivals.
6. New booking (reservation or check-in): the desktop's fields without
   the ID photo or signature. Rooms show the active mode's rate. The
   booking saves the locked nightly rates. The ID is flagged "pending"
   for the desktop. A room hold is created while the form is open.
7. Booking details: edit contact, notes and add an advance. Convert a
   reservation to a check-in, or cancel it (needs a reason). No checkout,
   billing or printing.
8. Staff (role-gated): attendance on a grid with Present by default, and
   a popup with Present, Absent, Half Day plus Unmark. Advances and
   borrows with backdating. A read-only salary summary for the cycle
   (earned, deductions, advances, debt, payable) published by the
   desktop. Shifts displayed. No add or edit employee, no payout, no
   Aadhaar.
9. More: sync chip (Synced, Pending N, Offline, Needs attention N), the
   Needs attention list with resolve actions, last sync, app version,
   check for updates, sign out.

SYNC AND OFFLINE
- Outbox in SQLite, which must survive an app kill, a reboot and storage
  pressure. Retry with backoff. Writes are idempotent through
  client-generated UUIDs. Never use array indexes as ids.
- Pull: realtime plus a pull on app foreground plus a 60-second fallback
  poll while the app is open. No polling in the background. Echoes of the
  device's own writes never cause another write.
- Conflicts: the desktop wins. Before sending, check the cached state. On
  reconnect, refresh first and re-check every outbox item against fresh
  data and against the other outbox items. A conflict goes to "Needs
  attention" with Edit, Change room or Discard. It is never silently
  merged or duplicated.
- Holds: room_holds with device_id and a 5-minute expiry. Renew while the
  form is open. Release on save or cancel. Other devices show the room as
  "booking in progress", and expiry is enforced when reading, not only on
  delete events.
- Deletes: only a user's cancel syncs as a delete. A row missing from the
  cloud means "unknown", never "deleted", so the 30-day cloud cleanup can
  never remove local data.
- Retention on the phone: all current and future reservations plus the
  last 30 days. Older history stays on the desktop.
- Rates: read the active rate mode and each room's rate per mode. The
  desktop adopts a booking's locked rates when it imports it.

ROLES AND SECURITY
- Supabase Auth users from the staff allowlist, with the desktop's three
  roles. Each role's permissions come from the desktop. The app hides
  what a role can't use.
- Every table is staff-only through RLS. Storage is private with signed
  links.
- Sign-out warns if the outbox isn't empty and clears the cache when it
  completes.

BACKEND AND DESKTOP WORK THAT MOBILE DEPENDS ON
Staff-only rewrite of the migrations. Desktop sign-in for sync. Slim
booking payload that includes the locked rates. The realtime delete fix.
Staff tables (employees with limited fields, attendance, advances,
borrows, shifts, cycle summaries). Rate modes and per-mode rates. A
desktop importer that validates mobile bookings.

NON-FUNCTIONAL
Any screen opens in under 300 ms with 25 rooms. Cold start under 3 s.
Touch targets at least 48 dp. Portrait only. Light and dark theme using
the desktop's colours. APK under 30 MB.

RELEASE
A sideloaded APK first. A public releases-only repo that holds the APK
and no source. An in-app update check that reads the latest release,
downloads the APK and opens the Android installer. Create the signing
keystore once, back it up in two places, never put it in the repo. Play
Store later and optional.

OUT OF SCOPE FOR v1
Billing, checkout, PDF and printing. Revenue. GST invoices. Admin (rooms,
rates, users). Staff add, edit and payout. The Aadhaar vault. The guest
form inbox. iOS. Play Store.

PHASES AND "DONE WHEN"
0. Shell: tabs, theme, local database and outbox, the shared logic
   copied in with passing tests, Supabase client with no sign-in yet,
   debug APK on the phone.
1. Read-only: sign-in, roles, pull, Dashboard, Room Cards, Calendar,
   Bookings, offline cache. Done when the screens match the desktop for
   the same day.
2. Bookings: new booking, holds, overlap checks, outbox, conflicts,
   convert and cancel. Done when two devices can't double-book.
3. Staff: attendance, advances, borrows, summary. Done when the desktop
   shows the phone's entries and the payout maths is unchanged.
4. Hardening and release: sync tests (loops, duplicates, conflicts, long
   offline), signing, the update check, a release candidate.

PHASE 0 DELIVERABLES
Vite, React, TypeScript, Tailwind with the palette from reference/theme,
Capacitor Android (app id com.hotelmauli.lodgemanager, app name
Hotel Mauli), the bottom-tab shell with placeholder screens, light and
dark theme, SQLite via @capacitor-community/sqlite with an outbox table
and the sync chip (no network yet), the Supabase client reading
VITE_SUPABASE_URL and the publishable key from .env, a committed
.env.example, the reference logic copied into src/shared with vitest
tests (include the multi-day reservation and overlap cases), small
commits with no remote.
