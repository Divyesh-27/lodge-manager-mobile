# Lodge Manager Mobile — rules

Android companion app (Capacitor) to the desktop Lodge Manager. Full spec:
[docs/PRD.md](docs/PRD.md).

## Rules

- The desktop SQLite database is the permanent master. Supabase is a
  temporary sync bridge. The phone is an offline-first client.
- Offline-first. Every write is saved locally first, then queued.
- ID photos are allowed only under the ID PHOTO PIPELINE in the PRD
  (private bucket, signed links, storage path only in rows). Signatures
  are not. No Aadhaar numbers on the phone or in the cloud.
- The Supabase schema is owned by the desktop repo. This app never
  creates or alters tables. Generate types with supabase gen types. What
  the backend must add is in docs/BACKEND_CONTRACT.md.
- Reuse the pure logic in src/shared (copied from the desktop) unchanged.
  Never write a second availability, GST, date, rate-mode or salary rule.
  If a rule is missing, copy it from the desktop and add tests.
- Money: GST and billing use the desktop's exact round2 float arithmetic,
  tested against desktop-computed fixtures. Integer paise only where the
  desktop already uses it (salary). Show rupees.
- Dates use local time, shown as DD-MM-YYYY with a 12-hour time
  ("14-11-2026, 5:02 AM"). Use src/lib/datetime.ts and
  components/DateTimeField.tsx; never a native date/time input (they follow
  the phone's locale).
- Never bump a row's version above what was last pulled. Mobile writes
  carry source = 'mobile' and the device id.
- Every Supabase call goes through src/sync/cloud.ts.
- One account: the same Supabase account signs in on desktop and phone.
  No roles, no users, no created_by/handled_by. Sync only runs after
  claim_staff_seat() says the account is on staff_allowlist.
- The desktop CODE is the truth. MOBILE_APP_SOURCE_OF_TRUTH.md in the
  desktop repo is stale; don't follow it.
- The app holds only the Supabase URL and the publishable key. No
  service_role key, no secrets in the repo. .env stays out of git.
- No paid services. Don't push, tag or publish unless I ask.
- Read the relevant files and report in a few lines before coding. Say
  plainly what you did not run or test.

## Where things live

- `src/shared/` — byte-identical copies of `reference/logic/*`. Their
  `@/types` and `@/utils/*` imports resolve to `src/shared` through aliases
  in `tsconfig.json` and `aliases.ts` (used by Vite and Vitest). Do not edit
  these files; `src/shared/reference.test.ts` fails if they drift from
  `reference/logic`. `gstUtils.ts` also imports the desktop's
  `@/store/useStore`; that alias points at `src/data/desktopStoreShim.ts`
  (invoice settings only).
- `src/billing/` — checkout maths, line for line the desktop's BillingModal.
- `src/print/` — A4 PDFs (advance receipt, final bill) and share/print.
- `src/db/` — local SQLite (outbox, meta). `src/sync/` — sync status.
- `src/lib/supabase.ts` — Supabase client (URL + publishable key from `.env`).

## Build

- `npx tsc --noEmit`, `npm test`, `npm run build`, `npx cap sync android`.
- Debug APK (Windows, PowerShell): set `JAVA_HOME` to a JDK 21 (Android
  Studio's `jbr` folder works), then `cd android; .\gradlew.bat assembleDebug`.
  Output: `android/app/build/outputs/apk/debug/app-debug.apk`.
- `android/local.properties` (sdk.dir) is machine-local and git-ignored.
- Manifest: portrait only, `allowBackup=false` (guest data stays off cloud backups).
