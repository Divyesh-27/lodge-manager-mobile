=== PRD: LODGE MANAGER MOBILE v2 ===

Revision history
- v1 (13-11-2026): companion app, three roles, no billing.
- v2 (13-11-2026): full parity with the desktop, one user, ID photos
  allowed under a pipeline, "M-" bill numbers, PDFs shared from the phone.
  Changes from v1 are marked (v2).

PURPOSE
A phone version of the desktop Lodge Manager for Hotel Mauli. (v2) One main
user: the owner's uncle, on a Vivo V30 (about 6.78 inch, portrait). It does
everything the desktop does: rooms, bookings, billing and checkout, GST,
history, revenue, admin, staff and salary, the guest-form inbox. The
desktop's SQLite database stays the permanent master.

RULES (go into CLAUDE.md)
- The desktop SQLite database is the permanent master. Supabase is a
  temporary sync bridge. The phone is an offline-first client.
- Offline-first. Every write is saved locally first, then queued.
- (v2) ID photos ARE allowed on the phone, only under the ID PHOTO
  PIPELINE below. Signatures are not. The Aadhaar vault stays on the
  desktop; no Aadhaar numbers on the phone or in the cloud.
- The Supabase schema is owned by the desktop repo. This app never
  creates or alters tables. Generate types with supabase gen types.
  What the backend must add is listed in docs/BACKEND_CONTRACT.md.
- Reuse the pure logic in src/shared (copied from the desktop) unchanged.
  Never write a second availability, GST, date, rate-mode or salary rule.
  If a rule is missing, copy it from the desktop and add tests rather
  than inventing it.
- (v2) Money: GST and billing match the desktop's exact round2 float
  arithmetic, proven with tests against desktop-computed fixtures. Integer
  paise only where the desktop already uses it (salary). Show rupees.
- Dates use local time, shown as DD-MM-YYYY, with times on a 12-hour
  clock ("14-11-2026, 5:02 AM"). The app has its own date and time picker;
  Android's native inputs follow the phone's locale and are not used.
- The app holds only the Supabase URL and the publishable key. No
  service_role key, no secrets in the repo. .env stays out of git.
- (v2) Never bump a row's version above what was last pulled. Mobile
  writes carry source = 'mobile' and the device id.
- Every Supabase call goes through one module (src/sync/cloud.ts).
- No paid services. Don't push, tag or publish unless I ask.
- Read the relevant files and report in a few lines before coding. Say
  plainly what you did not run or test.

SOURCE OF TRUTH (v2)
The desktop CODE is the truth, not its documents:
- Availability: src/utils/availabilityUtils.ts, roomDayStatus.ts.
- Rate modes and locked rates: src/utils/rateModeUtils.ts.
- GST: src/utils/gstUtils.ts (slab on per-night tariff per room, round2).
- Checkout total: BillingModal.tsx (grandTotal + extras; stored GST
  fields reused when present).
- Bill numbers: useStore.getNextBillNumber (per local day, reset to 1).
- Salary: src/utils/salaryCycleUtils.ts, salarySlipUtils.ts.
- Room holds: src/lib/supabaseBridge.ts (5-minute expiry).
- Invoice layout: src/utils/pdfUtils.ts, printAdvanceReceipt.ts.
- Colours and fonts: src/index.css tokens, copied to reference/theme.
- AC to Non-AC discount: Registration.tsx using
  invoiceSettings.ac_to_non_ac_discount_rates.
MOBILE_APP_SOURCE_OF_TRUTH.md in the desktop repo is STALE (wrong status
colours, wrong AC-to-Non-AC amounts). Do not follow it.

ONE ACCOUNT (v2, 16-11-2026)
One Supabase account signs in on the desktop and on the phone. No roles,
no per-user data, nothing records who did what. The desktop's app_users and
app_roles are not used by the phone. The account must be on the desktop's
staff_allowlist; if it is not, the phone stops on a "This account can't
sync" screen instead of pulling (under staff-only RLS a non-staff account
reads zero rows, which would empty the phone's cache).

SCREENS (bottom tabs: Dashboard, Room Cards, Calendar, Bookings, Staff,
More)
1. Sign-in: the lodge account's email and password, the same as on the
   desktop. The session is kept in secure
   storage (Android Keystore-backed). An optional app lock (fingerprint
   or PIN).
2. Dashboard: counts (Occupied, Reserved, Available, Cleaning,
   Maintenance), rooms by category, the active rate mode and its rates.
   Shows "Rates not synced yet" until the backend has rate modes.
3. Room Cards: one day at a time, a card for every room. Colours from the
   desktop tokens: green free, blue reserved, red occupied, purple
   cleaning, orange maintenance. Swipe left for the next day and right
   for the previous day. A swipe must start at least 24 dp from the
   screen edge so it doesn't clash with Android's back gesture. Also
   prev/next buttons, a Today button, and a month picker opened from the
   month title. Past dates are disabled. Booked cards open the details.
   (v2) Tapping a FREE card opens a bottom sheet with four large options:
     1. Mark Reserved: open the booking form prefilled with this room and
        the selected date, reservation ON.
     2. Mark Checked In: the same, reservation OFF. Disabled on a future
        date, with a short reason shown.
     3. Choose Multiple: enter selection mode.
     4. Nothing: close the sheet, change nothing.
   (v2) Selection mode: tap free rooms to select or deselect, with a clear
   checked state. Reserved, occupied, maintenance and cleaning cards can't
   be selected. A bottom bar shows "N rooms selected" with Continue as
   Reservation, Continue as Check-In (same future-date rule) and Cancel.
   Continue opens the booking form ONCE with every selected room and the
   date. Selection clears on Cancel, on the Android back button and when
   the day changes. The overlap check runs on save for every selected
   room. The desktop is getting the same behaviour; the two must match.
4. Calendar: room rows by day columns for the month, scrolling sideways
   with the room column fixed. Coloured bars span every day of a stay,
   even if the guest hasn't checked in. Tapping a bar opens the booking
   details with a Call button.
5. Bookings: search by name, mobile or room. Filters Active, Future and
   Today's arrivals.
6. New booking (reservation or check-in): the desktop's fields without
   the signature. Rooms show the active mode's rate. The booking saves
   the locked nightly rates. (v2) The ID photo is optional and follows
   the ID PHOTO PIPELINE; the booking is flagged "ID pending" until the
   desktop claims it. A room hold is created while the form is open. The
   advance receipt is offered as a PDF, never printed automatically.
7. Booking details: edit guest details, notes, add an advance. Convert a
   reservation to a check-in, or cancel it (needs a reason). (v2)
   Checkout and billing from here, see BILLING.
8. Staff: attendance on a grid with Present by default (an unmarked day
   never counts as absent), and a popup with Present, Absent, Half Day
   plus Unmark. Advances and borrows with backdating. The cycle summary
   computed on the phone with the desktop's salaryCycleUtils (earned,
   deductions, advances, debt, payable). Shifts displayed. (v2) Salary
   payout and slips, add and edit employee, final settlement: same rules
   as the desktop. No Aadhaar.
   Phase 3 decisions: a cycle that is still running shows no payable
   figure, because the desktop only ever pays a cycle that has ended.
   Marking attendance or backdating an advance into an already PAID cycle
   is refused on the phone and pointed at the desktop, because the desktop
   generates a salary adjustment for those and the phone must not keep a
   second copy of that rule.
9. More: sync chip (Synced, Pending N, Offline, Needs attention N), the
   Needs attention list with resolve actions, last sync, app version,
   check for updates, sign out. Revenue (screen 11). Cloud check: rooms,
   active bookings, history (30 days), employees and revenue days counted
   on the phone and in the cloud, with any difference explained (changes
   still waiting to send) or flagged.
10. (v2) Billing: checkout with GST, discounts, extras, advances; the A4
   PDF; History with search and date range; re-share a past bill.
11. (v2) Revenue: the same figures as the desktop's Revenue screen
   (Daily, Monthly, Yearly; Total = Cash + Online; distinct bookings in the
   period; breakdown percentages), read from revenue_daily, which the
   desktop publishes. The phone never computes revenue from its own 30 days
   of history. No password gate (that would put a password in the APK).
12. (v2) Admin: rooms (add, edit, delete, maintenance), categories and
   bed types, rate modes and per-mode rates, invoice and GST settings.
   (No users: one account.)
13. (v2) Guest-form inbox: submissions from the guest form, accept one
   and turn it into a booking (prefilled form), or discard it.

ID PHOTO PIPELINE (v2)
- Taken in the app, compressed to about 1600 px on the long side and
  under 500 KB, uploaded to the PRIVATE Supabase bucket identity-proofs
  under bookings/<booking_id>/id.jpg, reached only through signed links.
- The booking carries an "ID pending" flag until the desktop claims it.
- The phone deletes its local copy only after the upload is confirmed.
- The desktop imports it into the vault, then deletes the cloud copy.
  That desktop work does not exist yet; the phone side is built to the
  contract in docs/BACKEND_CONTRACT.md.
- Unclaimed photos expire after 7 days. The phone shows "ID photo
  expired, capture again at the desk" instead of a broken image.
- If the bucket is public or missing, refuse to upload and show a clear
  message. Never fall back to a public link.
- The photo never goes into the bookings row or the outbox payload; only
  the storage path does.

BILL NUMBERS (v2)
- The phone issues its own numbers with an "M-" prefix (M-1, M-2 ...),
  counted per local day like the desktop's (reset to 1 each day). It
  never uses or advances the desktop's counter, so offline billing is
  safe and no number can collide. The prefix shows on the bill and in
  History. Advance receipt ids follow the desktop pattern
  ADV-<billDate>-<billNo>-<n> with the prefixed bill number.

PRINTING AND SHARING (v2)
- Bills, advance receipts and salary slips are generated as A4 PDFs on
  the phone, using the desktop's invoice layout and GST rules. Primary
  action: share the PDF (WhatsApp appears in Android's share sheet).
  Secondary: Android's print dialog, for a Wi-Fi printer. Nothing ever
  prints automatically. A payout never prints by itself.

UI FOR ONE-HANDED PHONE USE (v2)
- Match the desktop palette and fonts exactly, from reference/theme.
  Large text, touch targets at least 48 dp, generous spacing, no emojis,
  no generic AI look. Simple over clever.
- Primary actions sit in the lower half of the screen, within thumb
  reach. Long forms are stepped, not one endless scroll. Dialogs only
  where a decision is unavoidable, with sheets elsewhere.
- Every screen opens in under 300 ms with 25 rooms and a year of
  history. Long lists (history, attendance) are virtualised.
- Where the backend is missing something, show a clear "not synced yet"
  state, never fake data.

SYNC AND OFFLINE
- Outbox in SQLite, which must survive an app kill, a reboot and storage
  pressure. Retry with backoff. Writes are idempotent through
  client-generated UUIDs. Never use array indexes as ids.
- Pull: realtime plus a pull on app foreground, on reconnect, plus a
  60-second fallback poll while the app is open. No polling in the
  background. Echoes of the device's own writes never cause another
  write.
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
  never remove local data. An explicit realtime DELETE event is applied.
- Retention on the phone: all current and future reservations plus the
  last 30 days of history. Older history stays on the desktop.
- Rates: read the active rate mode and each room's rate per mode. The
  desktop adopts a booking's locked rates when it imports it.

SECURITY
- One Supabase Auth account, on the desktop's staff_allowlist. Every
  table is staff-only through RLS (public.is_staff()). Storage is private
  with signed links. The desktop applied this on 16-11-2026
  (20261116000000_staff_only_access.sql); the phone calls
  claim_staff_seat() after sign-in and before every pull. Never weaken
  security to make something work.
- Sign-out warns if the outbox isn't empty and clears the cache when it
  completes.

BACKEND AND DESKTOP WORK THAT MOBILE DEPENDS ON
See docs/BACKEND_CONTRACT.md. In short: staff-only RLS and the allowlist
(done); the slim booking payload with locked rates and the phone columns
(done); rate modes (done); staff and salary tables; revenue_daily;
guest_submissions; signed links and the ID photo claim; realtime and the
staff policies on every new table.

NON-FUNCTIONAL
Any screen opens in under 300 ms with 25 rooms and a year of history.
Cold start under 3 s. Touch targets at least 48 dp. Portrait only. Light
and dark theme using the desktop's colours. APK under 30 MB.

RELEASE
A sideloaded APK first. A public releases-only repo that holds the APK
and no source. An in-app update check that reads the latest release,
downloads the APK and opens the Android installer. Create the signing
keystore once, back it up in two places, never put it in the repo. Play
Store later and optional.

OUT OF SCOPE (v2)
iOS and the Play Store only.

PHASES AND "DONE WHEN"
0. Shell: tabs, theme, local database and outbox, the shared logic
   copied in with passing tests, Supabase client with no sign-in yet,
   debug APK on the phone. DONE 13-11-2026.
1. Read-only: sign-in, pull, Dashboard, Room Cards (with the free-card
   sheet and selection mode), Calendar, Bookings, offline cache. Done
   when the phone matches the desktop for a day.
2. Bookings: new reservation, check-in, room holds, overlap checks,
   outbox, conflicts, convert, cancel. Done when two devices cannot
   double-book.
3. Staff: attendance (unmarked never counts as absent), advances and
   borrows with backdating, the cycle summary. Done when the desktop
   shows the phone's entries and the payout maths is unchanged.
4. Billing: checkout, GST, discounts, extras, the A4 PDF, share and
   print, History. Done when a phone bill matches the desktop's for the
   same booking, to the rupee.
5. The rest: salary payout and slips, revenue, Admin, the guest-form
   inbox, the ID photo pipeline.
6. Hardening and release: sync tests (loops, duplicates, conflicts, long
   offline), the signing keystore, the in-app update check, a release
   candidate.
