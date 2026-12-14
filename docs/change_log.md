# Change log

Newest first.

## 2026-11-17: M1 walking skeleton (Android and dashboard); iOS frozen
**What changed**
- **iOS frozen** on the owner's instruction (ADR-014): shared code stays portable and its checks keep running; the iPhone app says "coming soon".
- **Database and API**: identity and tenancy with role rules enforced in the database; sign-in, recovery, invitations, gym settings and brand colour, staff, members, CSV import, rotating-QR key, scanning, attendance, voiding, overview (ADR-015, ADR-016, ADR-017). 266 API tests.
- **Dashboard**: sign-in and reset, invitation page, overview, members, import, attendance desk with camera scanner, settings (ADR-019). 25 unit tests and 11 real-browser end-to-end tests.
- **Android member app**: invitation link, sign-in, branded home, entry code that works offline, Keystore storage (ADR-018). 140 shared tests on Android and iOS.
- **Rotating QR** implemented and cross-checked: reference code, independent Python check, shared vectors, plain-Kotlin crypto verified against NIST and RFC vectors.
- **Scripts**: demo stack (`demo-up.sh`), device install (`android-install.sh`), demo data (`pnpm demo:seed`), operator command (`pnpm gym:create`). Content scan extended for the local-network permission.
- Installed on the owner's phone (Galaxy S24, Android 17); the app reached the Mac over Wi-Fi.

**Why.** The owner asked to continue the plan with Android and the dashboard, and to test on their phone when ready.

**Verified.** See `implementation_status.md`, including the real app's code accepted by the real server (online, offline, and with the phone's clock three hours wrong).

**Not done / follow-ups.** The owner's own walk-through; logo upload; trainer screens; App Links (need a domain); Android UI tests; Kotlin lint. Next: M2 (exercise library and equipment), after the walk-through.

## 2026-11-16: iOS runs; personal-app features rebuilt; sample media adopted
**What changed**
- **iOS.** Xcode 27.2 is in use. `iosApp` created (XcodeGen spec plus the generated project, ADR-013); the app builds and runs on the iPhone 17 simulator with the shared UI. The shared tests also run on the iOS simulator. `dev-env.sh` selects Xcode per shell, no `sudo`.
- **Features from the personal app** (read there, rebuilt here with no copying; ADR-012, `specs/member-routine.md`): own reminders with notification or alarm style, morning welcome, shopping list, and the per-exercise workout table. Built now as pure, tested logic in `shared` (`time`, `routine`, `workout`): 66 tests on Android and on iOS. Storage, scheduling and screens come at M4b. Adapted for a gym product: private to the member and on-device only, no supplement or diet suggestions, nothing preloaded from the personal diet plan, safer data models.
- **Sample media adopted** (ADR-004): per the owner's statement it is open-source and usable in the app. `commercial-content/tools/import_sample_set.py` builds the placeholder catalog entry from the sample JSON (checksum-checked); vendor substitutions kept as unreviewed candidates. Licence name and link still to be recorded before a trial hand-off.
- **Content scan** now covers iOS apps (folders and `.ipa`): forbidden terms in files and compiled code (ASCII and UTF-16), camera, photo and microphone declarations.
- Docs: ADR-004 amended, ADR-012 and ADR-013 added, roadmap (M0 iOS done, new M4b), iOS runbook rewritten, implementation status rewritten.

**Why.** The owner installed Xcode, confirmed the media source, and asked for the personal app's latest features in the commercial product.

**Verified.** See `implementation_status.md`: 66 Kotlin tests on both platforms, 42 platform tests (0 skipped), builds and lint clean, iOS app running on the simulator, the scan proven able to fail in ten ways. Bugs found while verifying and fixed: the scan's compiled-code check silently skipped files; `pnpm db:provision` pointed to a missing script.

**Not done / follow-ups.** The four features are not visible in the app yet (M4b); real iPhone needs the Apple Developer team; media licence name and link. Next: M1, the walking skeleton.

## 2026-11-01: M0 Foundation
**What changed**
- Separated the projects: `recomp` renamed to `recomp_jeff` (personal, never leaves the machine), `v2` renamed to `GymRelay` (this repository, `git init` done, nothing committed). Ground rule recorded in `CLAUDE.md` and in the assistant's memory: nothing is ever copied from `recomp_jeff`.
- New Android and iOS-ready Kotlin Multiplatform project (`shared`, `composeApp`, `androidApp`) with a tested WCAG contrast helper; Gradle wrapper generated from the official download with its checksum pinned.
- New TypeScript workspace `platform/`: contracts, Fastify API, Next.js dashboard shell; local Supabase configuration with a foundation migration (restricted role, actor helper, no provider access).
- Proved the tenant-isolation pattern against the real database with the restricted role (ADR-006).
- `scripts/scan-content.sh`, emulator-only guard on on-device tests, dev-only placeholder media manifest, original dev exercise metadata.
- Docs: decisions ADR-001 to ADR-011, roadmap, rotating QR specification, runbooks (local development, iOS setup, hosted Supabase), implementation status.

**Why.** The owner decided on a fully separate commercial codebase, both mobile platforms in the first pilot (Android first), a rotating QR instead of a static one, the free Supabase tier until the first trial hand-off, no use of RepDB, and a demo-first build order. The handoff is amended accordingly (see the ADRs).

**Verified.** See `implementation_status.md`: 49 automated tests pass (7 Kotlin, 4 contracts, 6 dashboard, 32 API of which 14 use the real database), lint and builds are clean, the debug app runs on the emulator, the content scan passes on the built APK and was shown able to fail.

**Not done / follow-ups.** iOS linking (needs Xcode); media provenance; hosted Supabase (needs the owner's account); everything in milestones M1 to M7. Next: M1, the walking skeleton.
