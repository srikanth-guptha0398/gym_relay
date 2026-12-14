# Implementation status

Last updated: 2026-11-17. Milestones M0 (foundation) and **M1 (walking skeleton) are built and verified**. iOS is frozen (ADR-014). Next: the owner's walk-through on their phone, then M2 (exercise library and equipment).

## Verified (commands that ran on 2026-11-17, and their results)
| Check | Command | Result |
| --- | --- | --- |
| Shared Kotlin tests, Android host | `./gradlew :shared:testAndroidHostTest` | 140 passed, 0 skipped |
| The same tests on the iOS simulator | `./gradlew :shared:iosSimulatorArm64Test` | 140 passed (checks the shared code stays portable) |
| iOS compile | `./gradlew :composeApp:compileKotlinIosArm64 :composeApp:compileKotlinIosSimulatorArm64` | successful |
| Android debug app | `./gradlew :androidApp:assembleDebug` | builds; the only permissions are INTERNET and, in debug only, ACCESS_LOCAL_NETWORK |
| Platform build, types, lint | `cd platform && pnpm build && pnpm check` | clean |
| Contracts tests | (in `pnpm check`) | 13 passed |
| Dashboard unit tests | (in `pnpm check`) | 25 passed |
| API tests | (in `pnpm check`) | 266 passed, 0 skipped, nearly all against the real local Postgres as the restricted role |
| Dashboard in a real browser | `pnpm --filter @gymrelay/dashboard e2e` | 11 of 11 passed: owner accepts an emailed invitation, brands the gym, invites reception; reception adds and imports members; a member joins; the camera scanner reads a real member QR through a fake camera and checks the member in; cancelling a visit; sign-out; identical answers for a wrong password and an unknown account |
| The real Android app on the emulator | driven by `adb` against the real services | tapped invitation link, joined, saw the gym in its colour, opened the code; the code decoded from the phone's screen by an independent reader was **accepted by the real server**; also accepted when made with the phone offline (cold start in airplane mode) and when the phone's clock was 3 hours wrong |
| The app on the owner's phone | `scripts/android-install.sh 192.168.1.15:44191 lan` | installed as `app.gymrelay`; the app reached the Mac's API over Wi-Fi (the API log shows the phone's invitation lookup); the personal app was not touched |
| Content scan | `scripts/scan-content.sh <apk> <app>` | OK; it fails correctly for a camera permission or the local-network permission outside the debug manifest |

Tests can fail: deliberate breaks were made in the policies (3 loosened, 11 tests failed), in QR verification (window, retry replay, no-store header) and in the phone logic (clock offset sign, offline fallback, refresh retry, refresh failure handling). Each was caught by named tests and then restored.

Bugs found by checking and fixed this round: a trainer could not scan a member they were not assigned to (now two narrow database functions); a retry after a code expired answered "invalid" for a credited visit (retries are answered from the stored result first); re-importing a roster added people with no email or number again; an admin changing an owner answered "not found" instead of "forbidden"; Android 17 blocks private-network addresses without a permission, which made the app look offline; dark text on the dark background and dark status-bar icons; a stale link re-opened from the recent-apps list. Not run, on purpose: no instrumentation tests on any phone (and none exist yet); no hosted service exists.

## Environment
macOS 26.6.2 arm64, Xcode 27.2, JDK 21 (builds), Android SDK platform 37, emulator `emulator-5554` (Android 17), Node 22.14, pnpm 10.6.5, Docker Desktop, Playwright 1.65.1 with Chromium (installed), uv. The owner's phone: Galaxy S24, Android 17, wireless debugging.

## What exists
- **Database** (`platform/supabase/migrations`): identity and tenancy tables with row-level security and role rules, narrow security-definer functions (invitation lookup and acceptance, scan lookup, scan recording), audit log.
- **API** (`platform/services/api`, `/v1`): sign-in, refresh, logout, recovery, reset; `/me`; gym, brand colour, overview; staff and invitations; members (search, add, edit, CSV preview and import, invite, rotate entry code); attendance (scan, manual, day list, cancel); the member's entry-code key and own visits; public invitation lookup and accept. Operator commands: `pnpm gym:create`, `pnpm demo:seed`.
- **Dashboard** (`platform/apps/dashboard`): sign-in, forgot and reset password, invitation page, overview, members, roster import, attendance desk with camera scanner, settings (gym, brand colour, team, invitations). Unbuilt sections are marked "soon".
- **Member app** (`shared`, `composeApp`, `androidApp`): invitation, sign-in, gym picker, branded home with visits, the rotating entry code (works offline), secure storage on the Android Keystore. Also from the personal-app rebuild: reminder, welcome, shopping-list and workout-table logic (ADR-012, not on screen yet).
- **Scripts**: `scripts/demo-up.sh` and `demo-down.sh` (a demo on this Mac for a phone on the same Wi-Fi), `scripts/android-install.sh <serial> [lan|emulator]`, `scripts/scan-content.sh`, `platform` `pnpm env:local`.

## Known issues and limits
- **The owner's own walk-through on the phone is still to do** (`runbooks/local-dev.md`, "Testing on your phone").
- Staff accounts opened in the phone app see "No gym yet": the app is for members; staff use the dashboard.
- No automated UI tests for the Android screens yet; they were checked by driving the real app. No Kotlin lint (ktlint or detekt) is set up.
- Clock-jump limit described in ADR-017. No App Links; no logo upload; no trainer-assignment screens.
- Dashboard: scripts allow inline code (nonce is a production-readiness step); needs https or localhost for the camera; `standalone` container build deferred.
- API: the rate limiter keeps counts in memory (one instance only); the local-network permission and plain-http allowance are debug-only by design.
- Free-tier Supabase caveats (ADR-007); media licence name still to be recorded (ADR-004); iOS frozen (ADR-014).

## Owner actions open
1. Walk through the demo on your phone and tell me what feels wrong.
2. Licence name and link of the sample media (before any gym trial).
3. A Supabase account when a hosted demo project is wanted; an Apple Developer team when iOS resumes.
4. A named qualified reviewer for templates and exercise instructions before M3 content is published.
