# Lodge Manager Mobile — rules

Android companion app (Capacitor) to the desktop Lodge Manager. Full spec:
[docs/PRD.md](docs/PRD.md).

## Rules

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

## Where things live

- `src/shared/` — byte-identical copies of `reference/logic/*`. Their
  `@/types` and `@/utils/*` imports resolve to `src/shared` through aliases
  in `tsconfig.json` and `aliases.ts` (used by Vite and Vitest). Do not edit
  these files; `src/shared/reference.test.ts` fails if they drift from
  `reference/logic`.
- `src/db/` — local SQLite (outbox, meta). `src/sync/` — sync status.
- `src/lib/supabase.ts` — Supabase client (URL + publishable key from `.env`).

## Build

- `npx tsc --noEmit`, `npm test`, `npm run build`, `npx cap sync android`.
- Debug APK (Windows, PowerShell): set `JAVA_HOME` to a JDK 21 (Android
  Studio's `jbr` folder works), then `cd android; .\gradlew.bat assembleDebug`.
  Output: `android/app/build/outputs/apk/debug/app-debug.apk`.
- `android/local.properties` (sdk.dir) is machine-local and git-ignored.
- Manifest: portrait only, `allowBackup=false` (guest data stays off cloud backups).
