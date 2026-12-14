# Roadmap

Goal of this stage: a working sample app (Android and iOS) and dashboard that a gym owner can use for a few days, so we learn whether it helps them connect with clients and makes workouts easy to perform and track. No gym has committed. The handoff's P0 to P9 phases stay the scope reference; this file is the build order (ADR-010).

Status key: [x] done and verified, [ ] not started. Nothing is ticked because only its UI exists.

## M0: Foundation (handoff P0)
- [x] Personal app isolated in `recomp_jeff`; GymRelay is a separate repository (ADR-001); ground rules in `CLAUDE.md`.
- [x] Android and shared Kotlin project builds, tests pass, runs on the emulator; shared code and UI compile for iOS.
- [x] API, dashboard, contracts and local Supabase run together; foundation migration; tenant-isolation pattern proven against the real database (ADR-006).
- [x] Content scan (`scripts/scan-content.sh`) catches personal terms, private paths, media files and camera/storage permissions, in the tree and in built packages.
- [x] Emulator-only guard on every on-device test task.
- [x] iOS: Xcode 27.2 in use; `iosApp` created (ADR-013); the app builds and runs on the iPhone 17 simulator; the 66 shared tests pass on the iOS simulator too.
- [ ] iOS on a real iPhone: needs the owner's Apple Developer team (see `runbooks/ios-setup.md`).

## M1: Walking skeleton (first demo for gym owners): built and verified
The smallest end-to-end story: a gym is set up, a member joins by invitation, shows a rotating QR, and staff scan it. Android and the web dashboard (iOS is frozen, ADR-014).
- [x] Tenancy schema and policies for gyms, staff, members, invitations, attendance, audit; roles enforced in the database too (ADR-006, 94 database-level tests).
- [x] Email and password sign-in, account recovery, invitation emails (captured in the local inbox); public registration off (ADR-015).
- [x] Owner onboarding in the dashboard: gym name, time zone, brand colour (contrast checked), team, member roster, CSV import with preview (ADR-016).
- [x] Member app (Android): invitation link, sign-in, gym picker, branded home, rotating QR that works offline (ADR-017, ADR-018).
- [x] Dashboard attendance: camera scanner with manual fallback, today's list, cancelling a visit (ADR-019).
- [x] Run on the owner's phone: installed and reached the server over Wi-Fi (the owner's walk-through is the next check).
- [ ] Gym logo upload (needs the asset pipeline, M2).
- [ ] Trainer assignment screens (the database and API rules exist; screens arrive with plans, M3).
- [ ] App Links / Universal Links (need a real https domain; the custom link and a pasted link work today).
- Demo checkpoint D1: ready to show gym owners (`scripts/demo-up.sh`).

## M2: Exercise library and equipment (handoff P2)
- [ ] Equipment setup with capability combinations; eligibility rules (ALL-of, ANY-of, unknown is not permission).
- [ ] Catalog importer, manifests, review states, and the production publishing gate that rejects dev-only, unverified or missing media (ADR-004).
- [ ] Animation player, plan download and cache manifest.

## M3: Templates, plan builder, assignment (handoff P3)
- [ ] Original, reviewed templates (a named qualified reviewer is needed before anything is published).
- [ ] Deterministic equipment-aware generation, trainer review, publish, assign, versions.
- Demo checkpoint D2: a trainer builds and assigns a plan in under five minutes.

## M4: Member workouts offline and synchronisation (handoff P4)
- [ ] Session logging, previous performance, rest timers on both platforms, summary, history.
- [ ] Outbox push and snapshot pull (ADR-008), idempotent operations, safe logout and account switch.
- Demo checkpoint D3: the member logs a workout in airplane mode and it syncs once.

## M4b: Personal routine (ADR-012, `specs/member-routine.md`)
Reminders (notification and alarm), morning welcome, shopping list, and the workout table in summary, history and calendar. Needs the local database and notification foundations from M4.
- [x] Pure logic in `shared`, table-tested on Android and iOS (66 tests).
- [ ] Local storage keyed to the account; privacy rules (on device only, never synced, never visible to staff).
- [ ] Android and iOS scheduling, including the ringing alarm style, verified on real devices.
- [ ] Screens: Today, calendar day sheet, reminders, shopping, Settings, workout summary and history table.

## M5: Reports, metrics, attention queue (handoff P6)
- [ ] Numeric metrics, individual and gym reports (including the trainer's view of the workout table), attention queue, scoped CSV export.

## M6: Announcements and notifications (handoff P7)
- [ ] Announcements, push through FCM (APNs for iOS), inbox as the source of truth. Optional for the first trial.

## M7: Trial hand-off gate
Before any gym receives a build, all of these are true. Nothing here is started.
- [ ] Switch Supabase to a paid plan; hosted project in the Mumbai region; Data API off; backups verified by a restore drill (ADR-007).
- [ ] Strict test pass: every tenancy, permission, idempotency, sync and attendance acceptance criterion in the handoff for the milestones shipped.
- [ ] Media: the sample set's licence name, link, commercial-use terms and any attribution recorded (ADR-004), and licensed or original media for every exercise shipped beyond the one sample exercise; manifests complete.
- [ ] A named qualified reviewer has approved the shipped templates and exercise instructions.
- [ ] Privacy notice and consent text reviewed by a lawyer; health-related fields minimised; India's DPDP Act considered.
- [ ] Android: project-owned release signing key, App Links verified. iOS: paid Apple Developer Program account, signing team set in `iosApp/project.yml`, TestFlight, Universal Links verified.
- [ ] Monitoring and error reporting on; budget alerts set; support and incident contacts written down.
- [ ] Owner and trainer end-to-end scripts pass with synthetic data; then a limited real pilot only after authorised onboarding.

## Later (not needed for the first trial)
Challenges and recognition (handoff P8), richer reporting, payments are out of scope.
