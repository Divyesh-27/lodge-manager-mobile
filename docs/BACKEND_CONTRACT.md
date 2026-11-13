# Backend contract: what the mobile app needs from Supabase and the desktop

Written for the desktop repo. The desktop owns the Supabase schema and the
migrations; the phone never creates or alters tables. Everything below is
what the phone reads or writes, with exact names and types. Where the
phone can already work without an item, it says so and shows a
"not synced yet" state until the item exists.

Conventions used by both sides
- Every table has the bookkeeping columns the desktop's `syncEngine`
  already writes: `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
  `updated_at TIMESTAMPTZ`, `version INTEGER`, `device TEXT`, `source TEXT`.
- `id` is TEXT. The phone generates UUIDs (lower-case, v4) for the rows
  it creates. The desktop keeps its own ids.
- Mobile writes carry `source = 'mobile'` and `device = <phone device id>`.
  The phone never sets `version` higher than the value it last pulled for
  that row (it sends the pulled value unchanged; the desktop may bump it).
- Dates that are calendar days are `TEXT` `YYYY-MM-DD` in local time.
  Instants are `TIMESTAMPTZ`. Check-in stays `TEXT` `YYYY-MM-DDTHH:mm`
  (local), as today.
- Soft deletes: tables that the desktop soft-deletes (staff module) carry
  `deleted_at TIMESTAMPTZ NULL`. The phone treats `deleted_at IS NOT NULL`
  as deleted and never hard-deletes those rows.
- Realtime: every table below must be in the `supabase_realtime`
  publication, with `REPLICA IDENTITY FULL` so DELETE events carry the
  old row.

----------------------------------------------------------------------
## 1. Security: staff-only access

Required before the APK leaves the building. The phone is built for this
design and does not depend on anon access.

1. A staff allowlist tied to Supabase Auth:

   ```sql
   ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE;
   ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS email TEXT;
   CREATE OR REPLACE FUNCTION public.is_staff() RETURNS BOOLEAN
   LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
     SELECT EXISTS (
       SELECT 1 FROM public.app_users
       WHERE auth_user_id = auth.uid() AND status = 'active'
     );
   $$;
   ```

   The desktop creates the Supabase Auth user (email + password) from
   Admin > Users and stores `auth_user_id` and `email` on the `app_users`
   row. The phone signs in with that email and password.

2. On every public table (existing and new): drop the `TEMP sync access`
   policies, `REVOKE ALL ... FROM anon`, and
   `CREATE POLICY staff_all ON <table> FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());`

3. Storage: bucket `identity-proofs` stays `public = false`. Replace the
   `TEMP guest media sync access` policy with staff-only
   `SELECT, INSERT, UPDATE, DELETE` on `storage.objects` where
   `bucket_id = 'identity-proofs' AND public.is_staff()`. The phone reads
   photos only through `createSignedUrl` (60 s). It checks the bucket
   with `storage.getBucket('identity-proofs')` and refuses to upload if
   `public = true` or the bucket is missing.

4. The desktop itself must sign in (service account email + password
   stored in the OS keychain), because once anon is revoked its sync
   stops otherwise.

----------------------------------------------------------------------
## 2. Bookings: slim payload, locked rates, phone fields

### 2.1 Columns to ADD to `public.bookings`

> These are **blocking for Phase 2**. The phone writes them on every booking.
> Until they exist PostgREST rejects the whole row (`PGRST204`), the write is
> not retried, and it lands in the phone's "Needs attention" list naming the
> missing column. The phone does not drop them to get a write through: without
> `bill_prefix` a phone bill number could be read as a desktop one, and without
> `room_rates` the bill would be recomputed at the current rate.

| column | type | meaning |
|---|---|---|
| `bill_prefix` | `TEXT` | `''`/NULL for desktop bills, `'M'` for phone bills. Display is `bill_prefix + '-' + bill_no` when prefix is set (M-7), else `bill_no`. |
| `rate_mode_name` | `TEXT` | Name of the mode at booking time (snapshot `modeName`). `rate_mode` (exists) holds the mode id. |
| `id_pending` | `BOOLEAN NOT NULL DEFAULT false` | True when the phone has uploaded an ID photo the desktop has not yet imported into the vault. |
| `id_photo_uploaded_at` | `TIMESTAMPTZ` | When the phone finished the upload. The phone shows "ID photo expired, capture again at the desk" when `id_pending` and this is older than 7 days. |
| `cancelled_at` | `TIMESTAMPTZ` | Set by whoever cancels. |
| `cancel_reason` | `TEXT` | Required by the phone when cancelling. |
| `created_by` | `TEXT` | `app_users.id` of the signed-in user, or `'desktop'`. |

### 2.2 Columns the desktop must START FILLING

- `room_rates JSONB`: `{ "<roomNo>": <per-night rate>, ... }` from
  `bookingRateSnapshots[booking.id].rates`. Phone bills use these.
- `rate_mode TEXT`: the snapshot `modeId`; `rate_mode_name`: `modeName`.
- `identity_proof_url TEXT`: a storage PATH inside bucket
  `identity-proofs`, e.g. `bookings/<booking_id>/id.jpg`. Never a
  public URL.

### 2.3 Columns the desktop must STOP SENDING

`pushBookingToCloud` / `pushHistoryToCloud` (`src/lib/syncActions.ts`)
spread the whole booking and add `identity_proof`, `digital_signature`
(base64) and `invoiceHtml`. None of those columns exist, so PostgREST
rejects the row. Send only the columns in the table. Base64 images and
signatures never go to the cloud.

### 2.4 What the phone writes

Insert/update of its own bookings (ids it generated), with:
`id, status ('RESERVED' | 'CHECKED_IN' | 'COMPLETED'), bill_no, bill_prefix = 'M',
bill_date, guest_name, mobile, address, persons, other_persons, age,
occupation, identity_proof_type, coming_from, going_to, car_no, car_model,
check_in, check_out, days, room_nos, room_rates, rate_mode,
rate_mode_name, advance_total, advance_payments, pay_mode, extras,
discount, discount_note, discount_reason, show_discount_on_invoice,
enable_gst_invoice, customer_gstin, gst_rate, cgst_amount, sgst_amount,
total_gst, grand_total_with_gst, final_amount, total_paid,
identity_proof_url, id_pending, id_photo_uploaded_at, cancelled_at,
cancel_reason, created_by, updated_at, version, device = <id>, source = 'mobile'`.

The phone also updates desktop-created bookings for: convert reservation
to check-in (`status`), add advance (`advance_total`, `advance_payments`),
edit guest fields, cancel (DELETE the row, see 2.6), checkout
(`status = 'COMPLETED'`, `check_out`, totals, GST fields).

### 2.5 Importer on the desktop

When a row with `source = 'mobile'` arrives, validate it with the same
`getAvailableRoomsForPeriod` rule, then adopt `room_rates` as that
booking's `bookingRateSnapshots` entry (never recompute from the current
mode). Keep `bill_prefix`/`bill_no` as they are; never renumber a phone
bill. Desktop wins conflicts: if the desktop rejects a mobile row, it
re-pushes its own version (as `realtimeSync.ts:70` already does); the
phone moves its write to "Needs attention".

### 2.6 Deletes

Only a user's cancel is a DELETE. The 30-day retention delete of
COMPLETED rows keeps running; the phone keeps its last 30 days locally and
treats a row missing from a pull as "unknown", never "deleted".

### 2.7 Realtime delete fix

`ALTER TABLE public.bookings REPLICA IDENTITY FULL;` so DELETE events
include `old.id`. Without it the phone (and the desktop) cannot tell
which row was deleted.

----------------------------------------------------------------------
## 3. Rate modes

The desktop keeps these only in local JSON (`rateModes`, `activeRateModeId`,
`roomModeRates`). The phone needs them to show the active rate on a room
and to lock rates into its bookings. Until they exist the Dashboard and
booking form show "Rates not synced yet" and fall back to `rooms.rent`
(the Normal rate) for display only; the phone does not create bookings
with a non-Normal snapshot until the tables exist.

```sql
CREATE TABLE public.rate_modes (
  id          TEXT PRIMARY KEY,          -- 'normal', 'summer', ... (rateModeUtils ids)
  name        TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT false,  -- exactly one row true
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ,
  version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.room_mode_rates (
  id          TEXT PRIMARY KEY,          -- '<mode_id>:<room_no>'
  mode_id     TEXT NOT NULL REFERENCES public.rate_modes(id) ON DELETE CASCADE,
  room_no     TEXT NOT NULL,
  rate        NUMERIC NOT NULL,          -- per night; absent row = inherits Normal (rooms.rent)
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ,
  version INTEGER, device TEXT, source TEXT,
  UNIQUE (mode_id, room_no)
);
```

Desktop pushes: on `addRateMode`, `renameRateMode`, `deleteRateMode`,
`setActiveRateMode` (two upserts: old active false, new true), and
`setRoomModeRates` (upsert each `<mode,room>` with a valid rate; DELETE
the row when the rate is cleared/null). `Room.rent` stays the Normal rate
on `rooms`.

The phone writes these from Admin (Phase 5) with the same shapes.

----------------------------------------------------------------------
## 4. Staff and salary

The desktop keeps the whole staff module in local JSON and pushes only
the legacy `staff` / `staff_logs`. The phone needs the real records, since
it runs the same `salaryCycleUtils` on them. Column names are the
snake_case of `src/types/index.ts`.

> **Blocking for Phase 3.** The phone's staff screen is built and tested
> but stays empty and read-only until ALL of `staff_roles`, `shifts`,
> `employees`, `attendance`, `salary_advances`, `borrows`,
> `salary_adjustments` and `salary_payments` exist. `salary_payments` is
> part of that list even though the phone never writes it: without it the
> phone cannot tell which cycles are already paid, and it refuses to touch
> a paid cycle (see below).
>
> **Two rules the phone deliberately does not copy.** On the desktop,
> marking attendance inside an already paid cycle creates an
> `auto_attendance_change` adjustment, and backdating an advance into one
> creates a `late_advance` adjustment and marks the advance Settled
> (`useStore.markAttendance`, `useStore.addSalaryAdvance`). Rather than
> keep a second copy of that money rule, the phone refuses both and tells
> the user to do it on the desktop. Everything else uses the shared
> functions unchanged. If you would rather the phone handled these, the
> desktop should expose the rule (or accept a plain row and generate the
> adjustment itself on import) and I will wire it up.
>
> The phone writes only `attendance`, `salary_advances` and `borrows`. It
> never writes employees, shifts, roles, adjustments or payments.

No `aadhaar_last4` and no `address` in the cloud.

```sql
CREATE TABLE public.staff_roles (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.shifts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  start_time TEXT, end_time TEXT,               -- 'HH:mm'
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.employees (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role_id TEXT, shift_id TEXT,
  monthly_salary NUMERIC NOT NULL DEFAULT 0,
  joining_date TEXT NOT NULL,                  -- YYYY-MM-DD
  status TEXT NOT NULL DEFAULT 'active',       -- active | inactive
  phone TEXT,
  last_working_date TEXT,                      -- YYYY-MM-DD
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.attendance (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  date TEXT NOT NULL,                          -- YYYY-MM-DD
  status TEXT NOT NULL,                        -- Present | Absent | Half Day | Paid Leave | Unpaid Leave (legacy)
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT,
  UNIQUE (employee_id, date)                   -- one mark per day; "Unmark" = soft delete
);
CREATE TABLE public.salary_advances (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  deducted_amount NUMERIC NOT NULL DEFAULT 0,
  date TEXT NOT NULL,                          -- legacy / display
  transaction_date TEXT,                       -- decides the cycle
  status TEXT,                                 -- Open | Settled | Voided | Written off
  payout_id TEXT,
  reason TEXT,
  kind TEXT,                                   -- advance | debt
  source_payout_id TEXT,
  debt_from_cycle_index INTEGER,
  owed_by_employee BOOLEAN,
  resolutions JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.borrows (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  repaid_amount NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL,                        -- outstanding | partially_repaid | settled | Voided
  date TEXT NOT NULL, transaction_date TEXT,
  payout_id TEXT, reason TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.salary_adjustments (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL, cycle_id TEXT,
  amount NUMERIC NOT NULL, reason TEXT NOT NULL,
  type TEXT NOT NULL,                          -- manual | auto_attendance_change | late_advance
  status TEXT NOT NULL,                        -- Open | Applied | Voided
  payout_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.salary_payments (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  month TEXT NOT NULL,                         -- YYYY-MM (legacy)
  slip_number TEXT,                            -- SLIP-YYYY-####
  cycle_start TEXT, cycle_end TEXT, cycle_days INTEGER,
  salary_used NUMERIC, per_day NUMERIC, gross NUMERIC NOT NULL,
  present_days NUMERIC, absent_days NUMERIC, paid_leave_days NUMERIC,
  unpaid_leave_days NUMERIC, not_marked_days NUMERIC, half_days NUMERIC,
  deducted_dates JSONB,                        -- [{date,type,amount}]
  pay_basis_days INTEGER,
  debt_in_lines JSONB,                         -- [{id,label,amount}]
  payable_amount NUMERIC,
  is_transition_cycle BOOLEAN,
  attendance_deduction NUMERIC, earned_amount NUMERIC,
  advance_deducted NUMERIC NOT NULL DEFAULT 0,
  carried_forward_advance_in NUMERIC, carried_forward_advance_out NUMERIC,
  borrow_deducted NUMERIC NOT NULL DEFAULT 0,
  borrow_recoveries JSONB,                     -- [{borrowId,amount,reason}]
  adjustments_total NUMERIC, adjustments_applied JSONB,
  net_paid NUMERIC NOT NULL,
  paid_on TEXT NOT NULL,                       -- YYYY-MM-DD
  payment_ref TEXT, note TEXT,
  status TEXT,                                 -- Paid | Reversed
  reversed_at TIMESTAMPTZ, reversed_reason TEXT,
  is_legacy BOOLEAN, is_final_settlement BOOLEAN, last_working_date TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.salary_deduction_ledger (
  id TEXT PRIMARY KEY,
  salary_payment_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
CREATE TABLE public.salary_audit_log (
  id TEXT PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL, by TEXT NOT NULL,
  employee_id TEXT NOT NULL, action TEXT NOT NULL, record_id TEXT NOT NULL,
  amount NUMERIC NOT NULL, balance_after NUMERIC NOT NULL, reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
```

Desktop pushes: every store action in the staff module upserts the
affected rows (`addEmployee`, `updateEmployee`, `changeJoiningDate`,
`softDeleteEmployee`, `markAttendance` (null status = set `deleted_at`),
`markAllPresent`, `addSalaryAdvance` ..., `executeCyclePayout` (payment +
ledger + updated advances/borrows/adjustments + any new debt record),
`reverseCyclePayout`, `finalSettlement`, `resolveOwedDebt`, `addShift`,
`updateShift`, `deleteShift`, `addStaffRole`). Plus a one-time backfill of
the existing local JSON.

Phone writes (Phase 3): `attendance` upsert by `(employee_id, date)`
using the phone's own UUID for new rows and the existing id for edits;
`salary_advances` and `borrows` inserts with `transaction_date` backdated
by the user. Phase 5: payouts with the same `executeCyclePayout` rules,
which the desktop must accept without recomputing.

A cycle-summary table is not needed: the phone computes summaries from
the same records with the same `salaryCycleUtils` code.

----------------------------------------------------------------------
## 5. Guest-form inbox

Neither the desktop code nor the schema has this today. Proposed table,
filled by the guest form (website) and read by both apps:

```sql
CREATE TABLE public.guest_submissions (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'new',          -- new | converted | discarded
  guest_name TEXT NOT NULL, mobile TEXT NOT NULL, address TEXT,
  persons TEXT, other_persons TEXT, age TEXT, occupation TEXT,
  identity_proof_type TEXT, coming_from TEXT, going_to TEXT,
  car_no TEXT, car_model TEXT,
  check_in TEXT,                               -- requested, YYYY-MM-DDTHH:mm local
  days NUMERIC,
  room_preference TEXT, notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  converted_booking_id TEXT, handled_by TEXT, handled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ, version INTEGER, device TEXT, source TEXT
);
```

The guest form inserts with an `anon`-scoped INSERT-only policy limited
to this table (no SELECT). Staff read and update. The phone sets
`status = 'converted'`, `converted_booking_id`, `handled_by`, `handled_at`
when it accepts one, or `status = 'discarded'`.

----------------------------------------------------------------------
## 6. ID photo claim (desktop side)

1. Desktop subscribes to `bookings` where `id_pending = true`.
2. Download `identity_proof_url` from bucket `identity-proofs` via a
   signed URL, import into the vault as it does for a webcam capture.
3. `UPDATE bookings SET id_pending = false` and
   `storage.remove([identity_proof_url])`.
4. A daily job removes objects under `bookings/` older than 7 days and
   leaves `id_pending` true; the phone shows "expired" from
   `id_photo_uploaded_at`.

----------------------------------------------------------------------
## 6a. Room holds

`public.room_holds` already exists and the phone uses it as the desktop does
(5-minute `expires_at`, one row per device, deleted on release). Two small
additions:

```sql
-- One hold per room per device, so taking or renewing a hold is a single upsert
-- instead of select-then-upsert.
CREATE UNIQUE INDEX IF NOT EXISTS room_holds_room_device_idx ON public.room_holds (room_no, device_id);
ALTER TABLE public.room_holds REPLICA IDENTITY FULL;
```

Expiry is enforced when reading on both sides; the desktop's sweep of expired
rows (`syncEngine.ts`) stays as it is. A hold is advisory only: it stops two
people starting the same booking, while the real protection is the overlap
check both apps run against `bookings` before saving.

## 7. Existing tables the phone reads as they are

`rooms`, `room_statuses`, `room_categories`, `room_bed_types`,
`invoice_settings` (single row `default-settings`), `room_holds`,
`app_users` (own row only is enough; see 1), `bookings` (with section 2).
The legacy `staff` and `staff_logs` tables are ignored by the phone.

The phone needs these in realtime: `bookings`, `rooms`, `room_statuses`,
`invoice_settings`, `room_holds`, `rate_modes`, `room_mode_rates`,
`employees`, `attendance`, `salary_advances`, `borrows`,
`salary_adjustments`, `salary_payments`, `guest_submissions`.

----------------------------------------------------------------------
## 8. Order of work that unblocks the phone

1. 2.3 (stop sending base64) and 2.7 (replica identity): bookings sync
   starts working at all. Unblocks Phase 1 fully.
2. 2.1 + 2.2 (new columns, locked rates), 3 (rate modes). Unblocks
   Phase 2 bookings with correct rates and Phase 4 billing.
3. 1 (staff-only). Required before the APK is used outside testing.
4. 4 (staff). Unblocks Phase 3.
5. 5 and 6. Unblocks Phase 5.
