# Recomp Gym Platform — Technical Requirements and Claude Handoff

Version: 1.0 · 25 October 2026 · Owner: Srikanth

Status: implementation brief based on the owner's accepted business scope. No commercial application code has been implemented by this document. Product name is provisional.

## 1. Read this first

Build a gym-paid, multi-tenant coaching platform consisting of one universal member Android app and one responsive staff dashboard. Each gym configures its equipment, branding, staff, members, workout assignments, announcements, and optional challenges. Trainers create plans quickly from our reviewed default templates and exercise catalog; members follow and log those plans; staff monitor attendance, adherence, and progress.

The existing Recomp app is a personal, offline-first Android app. Reuse its working session experience and appropriate domain logic. Do not assume its local database, content, permissions, or backup model is already suitable for a commercial service.

### 1.1 Instruction precedence and authorized scope

Read root `CLAUDE.md`, `docs/feature.md`, `docs/project_plan.md`, `docs/decisions.md`, the latest five `docs/change_log.md` entries, and `docs/dev_setup.md` before implementation.

This document is an explicit commercial-scope amendment, reflecting Srikanth's subsequent instructions. Where the old personal-only contract conflicts with this commercial product, this document governs the commercial implementation only:

- Runtime network requests, managed authentication, cloud storage, a backend, a dashboard, and appropriately licensed commercial exercise content are required for the commercial product.
- The purchased Jeff Nippard programs and their derived content remain personal-only and must never enter commercial builds, seeds, fixtures, APIs, reports, screenshots, or cloud backups.
- Member photos and videos are excluded from the commercial product, including profile pictures, progress pictures, self-check recordings, and message attachments.
- The root personal app's behavior and data remain protected. Do not rewrite its documentation to claim the commercial product is already built.
- The stack families in section 4 are the baseline for this brief. Select and pin compatible maintained versions during P0; routine implementation choices within this scope do not need repeated confirmation. Document additional dependencies and their purpose. Ask only when a choice materially changes accepted scope, cost, data handling, or licensing.
- No purchase, paid-service activation, production deployment, real member invitation, or phone installation is authorized by this handoff alone. Develop and test locally or with explicitly configured development services. Prepare deployment artifacts for later approval.

Do not stop because the old file says "personal only" or "no runtime network"; those restrictions remain applicable to the personal product, and the commercial exception is explicitly authorized here. Preserve the original content/IP restrictions.

### 1.2 Safety of existing work

- Do not delete, reset, upload, or migrate Srikanth's real workout database without a separate, explicit instruction.
- Do not overwrite the installed personal app. Use a distinct commercial application ID and local database namespace.
- Do not run instrumentation on a connected physical phone. Preserve the existing emulator-only safeguard. Test-task names change with flavors; protect every commercial connected-test task too, and verify the selected emulator before execution.
- Do not use `install-phone.sh --fresh`, uninstall commands, or destructive data resets on the user's phone.
- If git is available, use an isolated branch/worktree without discarding uncommitted work. If the directory is not git-backed, record that fact and proceed additively; do not silently initialize, publish, or push a repository.
- Never copy real personal data into test fixtures, telemetry, demo accounts, or reports.

## 2. Product contract

### 2.1 Included scope

| ID | Requirement | First delivery |
| --- | --- | --- |
| R01 | One universal member app; gym-specific branding after authentication | P1/P4 |
| R02 | Gym accounts, staff roles, members, invitations, account recovery | P1 |
| R03 | Gym equipment and capability catalog; unavailable exercises excluded | P2 |
| R04 | Independently authored/licensed exercise library with animation and instructions for every published exercise | P2 |
| R05 | Reviewed default templates; deterministic equipment-aware plan generation; trainer review and publish | P3 |
| R06 | Individual assignments, schedules, shift/skip missed-session policies, versioned history | P3/P4 |
| R07 | Offline workout logging, previous performance, timers, summaries, and reliable synchronization | P4 |
| R08 | Member presents static membership QR; staff scans using existing phone/dashboard | P5 |
| R09 | Individual and gym reports; numeric body metrics; trainer attention queue | P6 |
| R10 | Gym announcements and targeted push notifications | P7 |
| R11 | Optional cohort-based consistency challenges and verified milestone recognition | P8 |
| R12 | Data isolation, audits, exports, backups, operational monitoring, deletion workflows | P1–P9 |

### 2.2 Explicit exclusions and deferrals

- No purchased personal program content, scraping of Hevy assets, or unlicensed content.
- No member image/video uploads, public body metrics, or public transformation comparisons.
- No separate app-store listing or independent app binary for each gym.
- No automated working-load recommendations or automatic progression engine. Prior performance remains a reference; warm-up calculations may use a member-entered working load or prior performance and must be labeled accordingly.
- No LLM dependency for plan generation. Use reviewed templates and transparent rules.
- No nutrition planning, calorie/protein logging, adaptive TDEE, step tracking, Health Connect, smartwatch integration, or scheduled cardio system in this release. Preserve ordinary supported exercise types where applicable.
- No biometric attendance, door-access hardware, payments/accounting replacement, GST invoicing, PT booking calendar, full CRM, marketplace, public social feed, live chat, or attachment messaging in this release.
- iOS member application is a later phase; retain KMP boundaries and record iPhone demand during pilots.
- Platform billing may be tracked manually for pilots; do not invent payment gateway integration.

### 2.3 User journeys

**Owner:** platform operator provisions gym → owner accepts invitation → sets gym timezone and branding → invites staff → records equipment → imports/onboards members → oversees assignments, attention queue, attendance, and reports.

**Trainer:** opens assigned members → reviews goals/experience/time/limitations → selects default template → generates equipment-compatible draft → reviews warnings and exercise previews → adjusts → publishes and assigns → reviews member activity and requests → revises upcoming plan.

**Member:** accepts expiring invitation → establishes own credentials → chooses gym if multiple memberships → reads assignment → downloads session/animations → trains and logs offline → sees sync state and history → optionally records numeric measurements or joins challenges.

**Reception:** invites/onboards members, maintains basic membership dates/status, and scans attendance. Does not access health limitations, body metrics, private coaching notes, or progress reports.

### 2.4 Pilot learning requirements

Use two or three gyms with approximately 100–500 members each. Record onboarding time, invitation acceptance, time to assign a plan, weekly trainer use, repeat member logging, support incidents, and willingness to renew. Record explicit denominators; distinguish invited, activated, assigned, attending, and logging members.

Suggested learning targets, not industry benchmarks: at least 70% invitation acceptance; at least 50% of activated members log twice weekly; normal template-based assignment under five minutes; responsible trainers review weekly; at least two of three gyms renew at agreed price; post-onboarding support under two hours/gym/month. Do not present these targets as demonstrated outcomes.

## 3. Existing implementation and reuse boundaries

Observed starting point:

- `app/`: Kotlin/Compose Android UI, Koin wiring, foreground rest timer/exact alarms, reminders, photo/self-check features, file backup, navigation.
- `shared/`: KMP with Android target; Room schema version 6; domain/data repositories; local settings; scheduling, session, body, and analytics logic.
- `tools/ingest/`, `seed/`: Python ingestion of the owner's paid files. Personal-only.
- `app/build.gradle.kts`: `CopySeedTask` currently injects the personal seed into every variant; release currently uses debug signing.
- Existing tests include unit and emulator coverage. The source docs record destructive test execution on the real phone in the past; do not repeat it.

Reuse session logging, timer domain logic/services, set types, plate calculation, history snapshots, unit handling, scheduling concepts, analytics math, and suitable UI components after reviewing their assumptions. Do not transfer Jeff-specific warm-up rules, program notes, narrative summaries, paid-derived fixtures, or source-specific defaults into commercial content.

Commercial packaging default: add `personal` and `gym` product flavors (or an equivalent isolated module if P0 proves flavors unsafe). Keep personal `applicationId=app.recomp`; provisional commercial ID `app.recomp.gym`. Do not silently change the personal install identity. Keep the current personal Room v6 database untouched. Add separate commercial tables/database or isolate adapted persistence behind a new commercial database; do not reuse an unscoped personal database across cloud users.

The commercial manifest and DI graph must not register member photo/self-check flows. The member app does not need a camera for displaying its QR; staff camera access belongs in the dashboard scanner. Gym logo upload is a narrowly allowed admin asset type.

## 4. Baseline technical architecture

### 4.1 Stack

| Layer | Baseline | Constraint |
| --- | --- | --- |
| Member Android | Existing Kotlin, Compose, Material 3, Koin, Room, coroutines/Flow, serialization | Preserve `commonMain` without Android imports |
| Networking | Ktor client in shared code | Refresh/auth and transport behind interfaces; do not leak provider SDK types into domain |
| Persistent Android sync | WorkManager adapter in Android code | Rest alert remains local service/alarm; no cloud timer dependency |
| Dashboard | Next.js, React, TypeScript; responsive layouts | One deploy, phone-friendly staff workflows; accessible controls |
| Backend | Fastify + TypeScript modular application | One business API; no microservices or duplicate domain logic in Next.js routes |
| Database/auth | Supabase managed PostgreSQL + Supabase Auth | Local Supabase development; migration-controlled SQL; cloud region recorded before production |
| SQL access | `pg` with parameterized statements, repositories, explicit transactions | Single SQL migration authority: Supabase migrations; no competing ORM migrations |
| API contracts | JSON-schema validation and OpenAPI; typed TS client and Kotlin DTO contract tests | Pin generator/validator versions; do not hand-maintain divergent specifications |
| Animations/logos | Private object storage, initially R2-compatible | Application-controlled asset delivery; license-permitted offline caching |
| Push | FCM | Optional notifications, never required for correct data |
| Web/API tests | Vitest, Fastify integration tests, Playwright | Real local PostgreSQL for tenancy and transaction tests |
| CI/deploy | Portable CI scripts and containers | Do not assume a connected GitHub account; no paid CI requirement |

Verify current compatible versions against official documentation during P0 and record them. Do not copy unverified version numbers or add unrelated upgrades to the personal toolchain.

### 4.2 Deployment shape

One dashboard deployment, one API service, one database/auth project per environment, one object-storage namespace, and a lightweight scheduled worker from the same backend codebase. Use a database-backed jobs table initially. No Redis, Kubernetes, vector database, or AI service is required.

Android and dashboard call `/v1` business APIs. The API verifies auth tokens, evaluates live memberships, and executes transactional writes. Clients never receive database credentials, service-role secrets, or object-storage keys. FCM messages contain an opaque event/reference and trigger authorized data refresh; do not include measurements, pain details, or private notes in push payloads.

Proposed additive layout:

```text
platform/
  apps/dashboard/
  services/api/
  packages/contracts/
  supabase/migrations/
  supabase/seed/              # original synthetic development data only
  scripts/
  compose/                   # local/runtime examples; no production secrets
commercial-content/
  catalog/                   # independently authored metadata + review state
  templates/                 # independently authored templates + reviewer state
  manifests/                 # asset/license/checksum manifests; no paid files
docs/commercial/
  CLAUDE_TECHNICAL_HANDOFF.md
  decisions.md
  implementation_status.md
  change_log.md
  runbooks/
```

Do not commit vendor asset bundles unless their license permits it. Keep raw purchased media in excluded private paths. Keep reviewed commercial content distinct from the existing personal `seed/` pipeline.

### 4.3 Authorization and tenant isolation

- Every tenant-owned row carries `gym_id`. Parent/child relationships use matching gym IDs, enforced with appropriate composite constraints as well as service checks.
- All business access goes through the API. Disable direct anon/authenticated business-table writes through provider-generated endpoints; do not rely on hiding URLs.
- API database connections use a restricted non-owner, non-`BYPASSRLS` role. Run each request's database operations in a transaction with server-derived, transaction-local actor context. Never accept actor context directly from client headers or leave connection session state behind in the pool.
- PostgreSQL row-level security provides defense in depth. Define policies for gym membership, trainer/member assignment, field-sensitive resources, and member self-access. Test policies with the real restricted runtime role, not the schema owner.
- The API also enforces command permissions, state transitions, and response-field filtering. RLS alone is not a field-level access system.
- Auth administration and operational jobs use separate narrowly scoped server-side paths. Never use an unrestricted admin credential for normal application requests. Privileged operations are audited.
- Authorization is derived from current database records, not editable JWT user metadata or a client-selected gym ID. A valid JWT alone does not establish gym access.
- Trainer access is limited to assigned members; staff reassignment/removal takes effect on the next online request. No cross-gym global member search for gym staff.
- Require owner/admin MFA before a production pilot; rate-limit auth, invitations, exports, QR lookups, and bulk operations.
- Decide and document web session protection in P1: secure, HttpOnly cookies with CSRF protection for cookie-authenticated mutations. Android stores session secrets using Keystore-backed protection. Never log tokens or embed them in URLs.

### 4.4 Roles

| Capability | Owner | Admin | Assigned trainer | Reception | Member |
| --- | --- | --- | --- | --- | --- |
| Gym branding/equipment | Yes | Yes | Read | Read limited | Read relevant |
| Staff management | Yes | Limited, cannot elevate to owner | No | No | No |
| Basic member onboarding/status | Yes | Yes | Assigned member view | Yes | Own basic profile |
| Plan draft/publish/assign | Yes | Yes | Assigned members | No | Read assigned; request changes |
| Body metrics/private coaching data | Yes when needed for coaching | Yes when needed for coaching | Assigned members | No | Own data |
| Staff attendance scanning | Yes | Yes | Yes | Yes | Display own QR/history |
| Reports/exports | Gym scope | Gym scope | Assigned members | Attendance/basic roster only | Own records |
| Announcements/challenges | Yes | Yes | Only if delegated | No | Read/opt in |

Platform operator access is separate from gym roles. Default to operational metadata; exceptional content access requires a reason, narrow scope, expiration, and audit. No silent impersonation.

## 5. Data model requirements

Use UUIDs for server and offline-created entity identities. Retain personal local Long IDs only in the personal product or behind explicit commercial mapping; do not expose them as globally unique IDs. Store SI units, UTC instants, and gym IANA timezone/civil dates for scheduling and attendance. Records include schema/revision metadata and appropriate created/updated/deleted audit fields.

| Area | Required entities and invariants |
| --- | --- |
| Identity/tenancy | `user_profile`, `gym`, `gym_theme`, `staff_membership`, `member_membership`, `trainer_assignment`, `invitation`; global identity separate from gym-local membership |
| Membership | Pending/active/paused/expired/archived state; start/end dates; member number; no payment-accounting engine |
| Equipment | Global equipment types/capabilities, `gym_equipment`, attachments, availability, load range/units where useful, revision |
| Catalog | `exercise`, immutable `exercise_revision`, aliases, muscles, movement pattern, requirements, approved alternatives, cues/mistakes, media/license/reviewer metadata |
| Templates | `template`, immutable published `template_version`, weeks/days/slots/set prescriptions, slot purposes, ranked approved alternatives, reviewer |
| Gym plans | `plan`, draft/published `plan_version`, member assignment, effective date, schedule, missed policy, generation input/explanation snapshot |
| Workout | `workout_session`, `logged_exercise`, `logged_set`, target/exercise-revision snapshots; client IDs; current server revision; no silent rewriting of history |
| Sync | Device registration, operation receipts, change feed/cursors, tombstones; bounded receipt/change retention with documented full-resync behavior |
| Attendance | Membership QR credential hash, attendance events, dedupe keys, correction events, staff/device ID, client occurrence and server receipt timestamps |
| Coaching | Goal/experience/session preferences, optional numeric metrics, private limitations, member-visible feedback, staff-only coaching notes, review requests |
| Community | Announcements, audience, publication/expiry; challenges, rules/eligibility snapshots, enrollment/consent, baseline/verification, scores, award review |
| Operations | Audit events, jobs/outbox, device tokens, export/deletion requests, manually tracked platform subscription status |

Use separately permissioned resources for private notes and body metrics. Reports and CSVs enforce the same access rules as screens. No photo/video columns, arbitrary attachment buckets, or avatar upload endpoints in commercial scope.

Published library records are immutable revisions and can be deprecated. Existing histories must remain intelligible when an exercise is renamed, hidden, or replaced. Do not cascade-delete historical targets when a template is archived. Legal erasure workflows may deliberately remove personal data after a documented retention decision; immutable history is not an excuse to ignore an authorized erasure request.

## 6. API and synchronization contract

### 6.1 API families

| Family | Representative endpoints | Important rules |
| --- | --- | --- |
| Identity | `GET /v1/me`, `GET /v1/me/gyms` | Explicit membership-scoped selection; no password list |
| Gym/staff | `/v1/gyms/{gymId}`, `/staff`, `/theme` | Owner-only elevation/ownership transfer |
| Onboarding | `/members`, `/invitations`, `/invitations/accept` | Expiring single-use token; identity binding; rate limits |
| Equipment/catalog | `/equipment`, `/exercises`, `/exercises/{id}` | Return eligibility and reason; revision-aware |
| Programming | `/templates`, `/plans/generate`, `/plans/{id}/versions`, `/publish`, `/assignments` | Atomic publish/assign; stale-draft checks |
| Member bootstrap | `/member/bootstrap`, `/assignments/current` | Minimal authorized data plus server cursor, no other members |
| Sync | `/sync/push`, `/sync/pull` | Per-operation idempotency/revision; deletions and cursor expiry |
| Attendance | `/attendance/scan`, `/attendance`, `/attendance/{id}/corrections`, `/member/qr` | Staff-only scan; revocable QR; duplicate defense |
| Coaching/reports | `/metrics`, `/feedback`, `/attention`, `/reports`, `/exports` | Scope/date filters; freshness and units |
| Community | `/announcements`, `/challenges`, `/enrollments`, `/leaderboards` | Consent/audience enforcement, moderated publication |
| Operations | `/health/live`, `/health/ready` | Public responses disclose no secrets/PII |

These are route families to implement progressively, not permission to ship unauthenticated placeholder handlers. Keep contracts versioned and validated. Use bounded pagination, UTC timestamps plus explicit local dates, and one consistent structured error envelope: code, safe message, request ID, and optional validation/conflict details.

### 6.2 Idempotent commands

Mutating operations include an operation UUID. Scope receipts by actor, gym, and operation; store a request hash and committed result. Retrying an identical operation returns its original result. Reusing an operation ID with different payload returns a conflict. Persist the receipt and business change in the same transaction. Network timeout after commit must not duplicate a workout, set, assignment, or attendance event.

### 6.3 Offline workout writes

1. Every input is written to Room immediately, together with an outbox operation in the same local transaction.
2. Debounce transport, not persistence. Do not send a request per timer tick or require a server call per keystroke.
3. Push bounded batches in dependency order. Return per-operation acknowledgements, conflicts, validation failures, and authorization failures. One bad operation must not cause endless retries of the full batch.
4. Server validates ownership, gym, assignment snapshot, entity relationships, and expected revision. Responses include canonical revision and server timestamp.
5. Pull changes using server-issued, scoped cursors with pagination and tombstones. Handle cursor expiry through a full authorized resync that preserves local pending operations.
6. Use retry with backoff/jitter for transient failures; surface durable failures. Expired authentication retains pending writes and requests reauthentication; never marks them synced or drops them.
7. Switching gym/account cannot mix local records, outboxes, or media entitlements. Namespace member databases by authenticated identity and gym (opaque names). Shared public content may be cached globally only when licensing permits.

Conflict policy:

| Situation | Required behavior |
| --- | --- |
| Trainer publishes while member is training | Current session keeps its downloaded target/exercise snapshots; next eligible session uses the effective version |
| Two devices edit the same set | Expected-revision conflict; show/recover both values; no silent last-write-wins based on device clocks |
| Duplicate completion/finish request | Original committed result, no duplicate analytics or notifications |
| Member changes sessions locally | Local session-only edits; permanent plan changes require authorized trainer action |
| Staff changes availability | Flag upcoming incompatible assignments; no silent history rewrite |
| Access revoked while offline | No new online access when reconnected; quarantine rejected pending writes for documented recovery; do not silently erase them |
| Expired membership | Own history/export remains accessible according to lifecycle policy; new gym assignments and staff features blocked |

For pilot simplicity, allow one active workout device per member/gym. Acquire a lease at online session start; show recovery/takeover explicitly. Existing downloaded sessions can start offline, so leases cannot eliminate all conflicts. Server revision checks and duplicate detection remain mandatory. Do not promise immediate remote revocation of data already cached offline. Revalidate gym access on each online session and use an explicit bounded offline entitlement (default seven days, configurable only by platform policy). Never terminate a workout or discard data mid-session because the entitlement expires.

On logout, remove active credentials, disable push/account display, and lock private local records. Warn about pending writes; preserve them for reauthentication by the same identity. Never upload them under the next account. P9 defines retention/recovery and safe removal.

### 6.4 Local timers and media

Rest/hold/tempo timing runs entirely on-device. Preserve existing alarm and foreground-service reliability; new networking must not regress it. A plan download includes an asset manifest of exercise IDs/revisions, approved media IDs, checksums, sizes, and permitted cache policy. Cache the assigned plan's demonstrations with progress/retry and storage limits. Do not require downloading the whole catalog or decoding all animations simultaneously. If offline media is not downloaded, show a clear unavailable state plus written instructions; never pretend the asset is present.

## 7. Plan generation rules

Inputs: gym equipment revision, member goal, experience, sessions/week, selected weekdays, session duration, trainer-recorded exclusions/preferences, selected reviewed template version, and deterministic generator version.

Each slot defines movement purpose, muscle emphasis, complexity bounds, sets/reps/rest/RPE/tempo, and ranked approved exercise options. Filter out unmet equipment combinations or unavailable assets; filter member exclusions; select the highest-ranked compatible option; calculate duration/volume warnings; record why each exercise was selected.

Use equipment requirements that can express ALL of a set and reviewed ANY-of alternatives, attachments, bench capabilities, and machine types. Bodyweight requirements are represented explicitly. Missing values are unknown, not automatic permission.

Never substitute by muscle alone. Do not substitute a hinge for knee-flexion isolation without an explicitly reviewed slot alternative. Do not translate loads or compare PRs across machines/variants. Do not silently change sets/reps because a replacement happens to have different vendor metadata.

Generation is deterministic for the same complete inputs. No compatible option produces an unresolved slot with a reason; publishing is blocked until resolved. Template and exercise instructional content require a qualified reviewer before public use. Generate is a draft action, never automatic prescription delivery.

Start with 8–12 independently authored template families (for example beginner 2/3-day full body, intermediate 3-day full body, 4-day upper/lower, and appropriate 5/6-day variants), represented as independently reviewed versions. Goal is a tag/input, not a rule that everyone seeking fat loss must do a different lifting split. Actual prescriptions must be authored/reviewed; Claude must not label invented programs as clinically validated or copied from Jeff.

## 8. Animation and content pipeline

Every published default exercise must have a reviewed looping demonstration, setup/execution/breathing instructions, common mistakes, equipment requirements, units/load convention, and provenance/license manifest. Initial public scope: 150–250 reviewed exercises, expandable as coverage permits. Importing 1,000 vendor records does not make them all publishable.

Accept GIF masters and, if product-owner intent is preserved and license permits transcoding, deliver animated WebP or silent looping MP4 for efficiency. The user-facing requirement is clear Hevy-like looping instruction, not a requirement to use Hevy's files. Support looping playback, pause/replay, accessible instructions, reduced-motion behavior, bounded memory, and offline plan caching.

Candidate supplier evaluation (not procurement authorization): ExerciseDB.io, MoveKit, RepDB, Exercise Animatic. Their quantities, prices, and license versions can change. Verify original supplier terms before purchase; do not confuse similarly named APIs with downloadable libraries.

Required license record: provider, exact purchased package/license version, purchaser entity, proof/reference, commercial platform scope, tenant branding permission, permitted transformations, offline cache permission, attribution, redistribution limits, expiry/update entitlement. Get written clarification for one universal app with different gym logos/themes and controlled offline caching if public terms are ambiguous.

Pipeline: private raw files → import/mapping to stable internal exercise IDs → technical checks (format/dimensions/loop/file size/checksum) → movement/instruction review → approved derivatives → private object storage → signed/application-controlled delivery → cache manifest. Do not expose bulk-download endpoints or open asset buckets where prohibited. Protected playback cannot promise that determined users cannot extract rendered assets.

Source-of-truth metadata is our normalized, reviewed catalog. Vendor metadata/substitution graphs are inputs to review, not automatic fitness advice. Do not feed licensed media into generative AI if the license prohibits it. If creating original media, use a reusable character/rig/equipment pipeline, with per-movement review; no unattended bulk text-to-video publication.

Development can proceed with clearly labeled original test metadata and dev-only placeholder assets. A development placeholder is not an approved exercise demonstration. Production publishing and release checks must reject missing/rejected/placeholder media. Content procurement may run alongside infrastructure development; it must not block building local contracts and workflows.

## 9. Phased implementation

Implement in order, using one complete vertical slice at a time. P8 community competition is optional and is not a dependency for the core paid pilot. Do not defer security, tenant isolation, or data-loss protection to P9.

| Phase | Depends on | Outcome |
| --- | --- | --- |
| P0 | Existing project review | Protected personal product, commercial build boundary, verified development baseline |
| P1 | P0 | Secure gym/staff/member identity and branded dashboard shell |
| P2 | P1 | Reviewed exercise/media pipeline and gym equipment filtering |
| P3 | P2 | Template generation, trainer plan builder, publication and assignment |
| P4 | P1–P3 | Universal member app with offline sessions and robust sync |
| P5 | P1, P4 identity | Staff-scanned member QR attendance |
| P6 | P3–P5 | Useful reports, numeric metrics, trainer attention queue |
| P7 | P1, P4 | Announcements, text check-ins, push |
| P8 | Stable P5/P6; owner enables pilot | Cohort challenges and reviewed recognition |
| P9 | P1–P7 | Production readiness and paid-pilot operation |

### P0 — Protect and establish the commercial foundation

Tasks:

- Inventory reuse, dependency versions, test commands, current data schema, private content paths, and licenses of reused code/fonts/assets. Record existing test failures separately from new failures.
- Create additive commercial docs/status/ADR files. Establish flavor/module boundary and commercial application ID/database isolation.
- Make personal seed copying personal-only. Inspect the commercial merged assets/resources, APK, and AAB if built. Remove paid-derived form cues, guides, screenshots, videos, demo data, and generated artifacts from commercial packaging; do not assume only `seed.json` contains derived content.
- Disable personal photo/self-check and whole-database import/restore/export paths in the gym product. Later member export is API-scoped, not a full tenant database copy.
- Add dashboard/API workspace skeleton, local Supabase configuration, environment examples, lockfiles, and health checks.
- Add clean CI commands for both Android flavors, TypeScript checks, API tests, and content/package scans. Ensure test fixtures for commercial tests do not depend on private paid files.
- Run the existing unit/lint baseline where tooling is available; add equivalent flavor-specific commands after the split.

Acceptance:

- Personal app still builds with the same identity and protected local schema; no personal phone installation or data migration occurred.
- Commercial debug app installs on an emulator alongside personal without reading its files; no member photo UI or personal content appears.
- Commercial build succeeds with `source_programs/`, `seed/generated/`, and `seed/review/` absent.
- Local API and dashboard run against synthetic data; no cloud spend or real invitations required.
- `implementation_status.md` lists exact commands, verified versions, known baseline issues, and packaging evidence. Resolve architecture assumptions with an ADR rather than undocumented guesses.

### P1 — Tenancy, authentication, onboarding, branding, staff shell

Tasks:

- Implement tenant schema, RLS, restricted API role, token verification, permissions, audit foundation, membership lifecycle, and staff-to-member assignment.
- Local platform bootstrap creates an owner invitation; owner accepts and configures gym identity, timezone (default Asia/Kolkata), theme, staff, and member roster.
- Email/password authentication with account recovery; email invitations are the pilot default. Phone is optional contact data; no SMS/WhatsApp dependency. Dev email is captured locally. Mobile App Links and web fallback for invitations/recovery are required.
- Invitation token is high-entropy, hashed at rest, expiring and single-use. Membership acceptance binds a verified intended identity, in an atomic transaction. Existing users may accept another gym invitation without creating a duplicate account. No account enumeration in public errors.
- Support invitation status, resend/revoke, member search, pagination, CSV preview/import with dedupe and row validation, and trainer assignment. No automatic real messages during tests.
- Dashboard navigation: Overview, Members, Plans, Library, Equipment, Attendance, Reports, Announcements, Challenges (feature-flagged), Settings. Unbuilt sections may be clearly marked unavailable, never fake working screens.
- Theme includes constrained colors/logo and contrast checks; logo uploads are admin-only, allowlisted raster formats with size/dimension limits, re-encoding, and no arbitrary SVG/HTML execution. No member uploads.

Acceptance:

- Automated tests use two gyms, overlapping roles, two trainers, reception, and members. Guessed IDs, forged gym selectors, expired/replayed invites, direct provider-table calls, and role escalation fail.
- The same user can hold legitimate memberships in two gyms; contexts, branding, and authorization stay separate.
- Reception cannot retrieve private notes/body metrics through screens, API, exports, or database policies.
- Removed staff lose access on subsequent requests; pooled connections do not leak actor context.
- Owner invitation → onboarding → member invitation → member login works end to end with synthetic users.

### P2 — Equipment, exercise catalog, reviewed animations

Tasks:

- Equipment setup with capability/attachment combinations and availability; useful prefilled equipment choices, not a free-text-only list.
- Catalog importer with stable internal IDs and alias mapping, required metadata, provenance/license manifests, content versions, review statuses, technical checks, and reversible imports.
- Platform catalog management for platform editors; gyms cannot edit global originals. Gyms can select from the catalog and add local notes/aliases. A proposed custom exercise stays draft until required instructions, allowed animation, and review are supplied; no arbitrary member media uploads.
- Search/filter/preview on dashboard and member app; gym-eligible view excludes unavailable machine-specific movements while global library retains them.
- Animation player and assigned-plan download/cache manifest. Storage access is entitlement-aware, with server-derived object IDs and bounded delivery.
- Invalidation flagging when equipment is removed or temporarily unavailable.

Acceptance:

- A gym without a chest-press machine cannot assign that exercise; compatible dumbbell/barbell alternatives remain only when all their own requirements exist.
- An exercise requiring dumbbells AND a bench is excluded when only dumbbells exist. Unknown attachment/capability is flagged instead of assumed.
- Missing media, unresolved license, unreconciled instruction, or rejected review blocks production publishing.
- Dev placeholder demonstrations are impossible to publish accidentally. Catalog import is idempotent and does not rewrite logged snapshots.
- Download interrupted halfway resumes safely; checksum failure is recovered; offline completed downloads play; no unbounded animation decoding or bulk public asset exposure.

### P3 — Default templates, generation, trainer builder, publication

Tasks:

- Implement template version schema/import/review, slot-purpose rules, generation inputs, eligibility explanations, warnings, and draft output.
- Builder supports day/exercise ordering, sets/reps/RPE/rest/tempo/warm-ups, supported set types, supersets, notes, swap/add/remove, preview, and duration/volume summaries. Use actual reviewed prescriptions; no paid-program defaults.
- Assigned-trainer member page collects goal/experience, schedule, duration, preferences, optional limitations; selects template; generates preview; resolves incompatible slots; adjusts; publishes and assigns.
- Draft autosave and optimistic locking. Concurrent staff edits produce a recoverable conflict, not silent overwrites.
- Publish creates an immutable version in one transaction, validates catalog/media/review/equipment, records approver, and schedules effective date. No mandatory second staff reviewer for every assignment; trainer self-review is sufficient when role permits. Global default content still needs reviewer status.
- Gym publishes its own plan copy; platform defaults remain intact. Revisions preserve prior versions and member history. Bulk assignment is explicit and previews affected members; one member's customization does not change everyone else.
- Set clear member permissions: member can request changes and make permitted session-only substitutions; member cannot publish permanent plan revisions.

Acceptance:

- A common member can receive a compatible draft in under five minutes in a usability trial, excluding first-time gym equipment setup.
- Same versioned inputs yield identical output; unresolved requirements block publish with clear reasons.
- Template original remains unchanged after gym edits; changing one assignment leaves others unchanged.
- Stale draft publish is rejected; publish/assign retries cannot duplicate assignments. Published version, effective date, audit, and notification job commit atomically.
- Preview accurately represents the member's schedule and prescription. A later edit cannot change a started/completed session snapshot.

### P4 — Universal member application and offline synchronization

Tasks:

- Implement auth/recovery/invitation links, gym selector, branding bootstrap, scoped persistence, local access entitlement, secure credential storage, and logout behavior.
- Adapt Today, Calendar, plan/day preview, exercise library, Session, Summary, History, Progress, Settings, and QR display entry. Keep familiar one-handed logging; hide advanced controls unless the assignment uses them.
- Download assignments/revisions and demonstrations. Explicit empty/loading/error/offline/stale/sync-conflict states; last-successful-sync timestamp and retry action.
- Implement section 6 sync protocol, revision conflicts, operation receipts, pull cursor/tombstones, local transactional outbox, bounded batching, WorkManager retry, and app-foreground sync.
- Reuse safe supported set types, previous performance, notes, RPE, session-only swaps, plate calculator, warm-up logic from commercial prescriptions, optional reviewed cool-downs, timers, and local process-death recovery.
- Global defaults and gym assignments cannot be permanently edited by members. Historical backdating/corrections are explicit, audited, and distinguishable from verified attendance/challenge eligibility.
- Numeric body metrics and richer reports arrive in P6; do not port the photo screens temporarily.

Acceptance:

- Download → airplane mode → start/log/finish → process death/relaunch → reconnect synchronizes exactly once with unchanged targets and timers.
- Simulate timeout after server commit, partial-batch failure, expired token, malformed operation, database restart, revision conflict, deleted assignment, and cursor expiry. No acknowledged record is lost or duplicated.
- Switch between two gym memberships and two accounts on the same device; pending writes, metrics, exercise history, and private content cannot cross contexts.
- Publish a new plan during an offline workout; that workout uses old snapshots; next applicable workout uses the new version after sync.
- Logout with pending writes preserves recoverable records for the same identity and exposes none to another account.
- On real-device tests only when separately authorized, rest alerts retain reliability with backgrounding/screen off; no cloud connection required.

### P5 — Attendance with static member QR and staff phone scanner

Tasks:

- Member QR represents a random revocable gym-membership identifier, not a login credential or encoded PII. Store a lookup hash; QR rotation invalidates the old credential.
- Staff scans using dashboard/PWA camera on an existing phone over HTTPS, or localhost in development. Use a maintained QR decoding fallback rather than relying only on a browser-specific barcode API.
- Staff sees name/member number/status and confirms attendance (no photo). Default mode is check-in; no inferred checkout/occupancy promises. Add checkout only if explicitly needed later.
- Server verifies scanner role/gym, QR ownership, membership status, gym-local attendance date, and idempotency. Default one attendance credit per gym-local day; raw correction/scan events may be retained separately with bounded retention.
- Manual staff lookup/check-in is available if camera permission is denied or member has no phone. No unauthenticated QR lookup reveals personal data.
- Offline staff mode uses a deliberately downloaded minimal encrypted-or-device-protected roster where feasible; if no authorized cached match exists, do not claim verification. Queue pending attendance with event UUID/client time; server records receipt and flags stale/skewed events. Display pending/confirmed/rejected states.
- Staff correction/void requires reason and audit. Attendance history and CSV report respect roles.

Acceptance:

- Static member QR scanned on a staff phone records attendance with no new hardware. Test Android Chrome and the intended iPhone staff browser; manual fallback works.
- Repeated scans, retries after timeout, QR replay after rotation, foreign-gym QR, suspended staff, expired membership, and concurrent scans behave predictably without duplicate daily credit.
- Offline events cannot backdate themselves silently into a finalized competition. Disputed/skewed records require review.
- Presence verification is described accurately: staff-assisted attendance, not biometric proof and not proof of completing a workout.

### P6 — Reports, numeric progress, trainer attention queue

Tasks:

- Member numeric profile/metrics: units, optional goal, height/appropriate formula inputs, weigh-ins, waist/other selected measurements, optional body-fat estimate with method. Minimize collection; do not require irrelevant profile data to train.
- Adapt suitable existing trend, e1RM, PR, volume, and strength-index logic, with consistent exercise/equipment/load conventions and formula tests. Show insufficient-data and method-change states. No cross-machine equivalence or guaranteed recomp verdict.
- Individual report: assigned plan/revision, attendance, planned versus completed sessions, selected lift history, volume, PRs, weight/waist trends if provided, trainer observations, and next review date. Date range and timezone are explicit.
- Gym report: invited/activated/assigned/attending/logging members, assignment coverage, trainer workload, review completion, and participation trends. Do not present short-pilot attendance as proven retention uplift.
- Attention queue: never started plan, absent for configurable days, overdue review, requested change, member-reported difficulty/pain, attendance without logging. Explain each flag; acknowledge/dismiss/defer; do not diagnose or pretend non-logging means non-training.
- Members submit text feedback/change requests; trainers record private notes and optionally share a response. Notes are private unless explicitly marked member-visible.
- Export own records for members; scoped CSV and printable report for authorized staff. Escape spreadsheet formulas in CSV; export files have private, expiring access and retention.
- Materialize/index daily summaries and incrementally update after committed events; do not scan all sets on every dashboard load. Display freshness/last-sync caveats.

Acceptance:

- Hand-calculated synthetic examples match metrics, dates, unit conversions, and report totals. Warm-ups/extra sets/technique sets follow documented counting rules.
- Reports separate attendance, workout completion, and plan adherence with defined denominators. Added sessions do not inflate prescribed adherence beyond 100%.
- Reception and unrelated trainers cannot access sensitive report fields or exports. Gym A cannot infer Gym B membership/activity.
- Missing weigh-ins or a changed exercise produce honest insufficient/comparability states, not false progress rankings.
- Dashboard attention flags link to the evidence and can be resolved without deleting history.

### P7 — Announcements, check-ins, notifications

Tasks:

- Announcements: draft/publish/schedule/expire, gym audience or explicit staff-managed subgroup, title/body, pin, and read state if needed. Plain text or sanitized restricted formatting; no arbitrary HTML, external executable embeds, or member media.
- Push: device tokens scoped to user and entitlement; server outbox retries, dedupe, invalid-token cleanup, quiet hours, opt-out, and rate caps. App inbox remains authoritative when push is delayed/disabled.
- Trainer/member text feedback remains a lightweight check-in/request flow from P6; no full chat product.
- Reminders for planned training, numeric check-ins, and review prompts; avoid duplicate local/server reminders. Respect gym-local schedule and device preferences.

Acceptance:

- Announcement audience is enforced server-side; scheduled/expired posts show correct state; revoked users receive no private content through refresh.
- Push failure never loses an announcement, assignment, or feedback request. Retries do not send duplicate user-facing messages.
- Logout/account switch invalidates old device associations; payloads contain no sensitive measurements/notes. Notification permissions are optional.

### P8 — Optional healthy competition and recognition

Start only after reliable attendance and report data. Keep behind a gym-level feature flag and explicit member opt-in; this phase is not required for initial paid pilot.

Tasks:

- Challenge lifecycle: draft → enrollment → active → provisional results → reviewed/finalized → archived/cancelled. Defined start/end dates, gym timezone, comparable goal/experience/start-window cohorts, eligibility, metric, minimum observations, privacy, corrections cutoff, and award rules.
- Freeze rules and scoring version on start. Late joiners enter an appropriate next cohort or receive clearly separate results. Small cohorts need privacy protection; default no public ranking below five consenting participants, but individual private badges remain possible.
- MVP metric: consistency = credited eligible planned sessions / eligible scheduled sessions, capped at 100%. Extra visits/sets earn no extra credit. Training rest days are not missed sessions. Attendance-only and completed-workout challenges are distinct and clearly named.
- Schedule/pause changes are prospective, trainer-approved, audited, and cannot remove past missed days to inflate scores. If a correction needs retrospective adjustment, record evidence/reviewer and recompute provisional results transparently.
- Recognition: consistency tiers, ties/shared winners, verified personal milestones, optional pseudonym/display name. No default weight-loss/body-fat/photo rankings and no universal mixed progress score.
- Strength/improvement challenge is later within this phase only after a reviewed baseline protocol: same exercise revision, equipment identity/convention, test rules, start/end verification, minimum reliable observations, and explicit comparability. Raw self-reported percentage gains must not auto-award winners.
- Backdated workouts and offline/skewed attendance are provisional until eligibility/review policy accepts them. Finalization produces an audited score snapshot; appeals/corrections do not silently rewrite a published result.
- Recognition permission is separate from enrollment. Opt-out hides public identity; keep only justified internal records. Staff preview, verify, and publish awards; no automatic sensitive-data announcements.

Acceptance:

- Three of three planned sessions scores 100%; six visits cannot beat it. Two people following different frequencies can each achieve full adherence without incentivizing daily training.
- Test rest days, pauses, changed schedules, late sync, duplicate scans, backdating, timezone boundaries, ties, zero denominator, revoked consent, and baseline manipulation.
- Member can opt out without affecting access to training. Public outputs contain only consented fields.
- Optional pilot compares planned adherence, opt-ins/outs, feedback, staff effort, and reported negative effects. Feature success is not defined solely by more check-ins.

### P9 — Production readiness, launch, and pilot operations

Tasks:

- Environment isolation: distinct local/staging/production auth, database, storage, signing, secrets, and domains. Production migrations are repeatable and reviewed; forward-compatible deployment and rollback/runbook required.
- Correct release signing for commercial app, independent of personal debug key; secure key ownership/backup, App Links verification, versioning, Android permission/platform policy review, and commercial package/IP scan. No production release signed with the debug key.
- Backups: provider backups plus independently stored encrypted logical exports with access restrictions and retention. Include exercise/license manifests, gym logos, critical auth/config recovery procedure, and clear statements of what provider auth data is restorable. Prove restore into isolated staging with synthetic pilot data; personal Android database restore cannot serve as tenant backup.
- Target initial RPO <=24 hours, RTO <=8 hours as operational objectives (not an SLA). If business needs tighter RPO, price and implement PITR before promising it. Record actual drill outcomes.
- Logging/monitoring: structured request IDs, safe errors, API latency/error rate, DB load/size, sync backlog/conflicts, job failures, media errors, invite failures, attendance reconciliation, backup age, and spending. Redact identifiers where feasible; never log passwords, QR tokens, auth secrets, or unrestricted health notes.
- Document retention/export/deletion and account/gym closure policies; privacy notices/consents, member access recovery, abusive content/tenant handling, and incident response. Arrange appropriate legal review before real public operation; do not claim compliance solely because a policy page exists.
- Malware/content-type protection for the narrow logo pipeline; no general upload endpoint. Validate links/text inputs and add web security headers, origin restrictions, dependency/security scans, and authorization regression tests.
- Load-test representative evening peaks, batch sync, media cache misses, report generation, and several years of projected history. Define pilot envelope: 2,000 registered members, 1,200 MAU, 100 simultaneous active clients, 20 batched mutation requests/s for ten minutes; require no duplicates/loss and measure p95 API latency. Initial target <=500 ms for ordinary reads and <=1 s for bounded mutation batches, excluding exports/media transfer. These are engineering targets to verify, not claimed capacity.
- Onboarding/runbooks: equipment setup, template review, staff/member invite, QR scan, member offline training, report review, export, suspension, restore, subscription cancellation, and cost escalation.
- Record platform subscription/renewal manually for pilot gyms. Suspension behavior is explicit and does not erase member history or exports.

Acceptance:

- No critical tenant-isolation/data-loss issues; every applicable P1–P7 acceptance criterion passes. Optional P8 is disabled until its criteria pass.
- Every production-published exercise and default template has approved review and media/license status; commercial release is clean of personal paid content.
- Staging restore drill, auth/session recovery drill, and rollback rehearsal are documented. Monitoring detects a deliberately failed sync/job/backup test.
- Owner/trainer/reception/member end-to-end scripts pass with synthetic data, then limited real pilot data only after authorized onboarding.
- Deployment manifest and cost estimate are reviewable. Obtain production deployment/service-spend approval only after the local/staging candidate is concrete; do not block earlier reversible development on that future approval.

## 10. Infrastructure budget and scaling controls

Only technology infrastructure/tooling costs are in scope. Exclude salaries, engineering labor, human support, design, coaching review labor, and marketing. Separate any one-time content purchase from recurring hosting. No procurement is authorized here.

Planning assumptions: 60% of registered members monthly active, 16 workouts/active member/month, 20 logged sets/workout, metadata-only member records, cached demonstrations, no SMS/WhatsApp by default, shared infrastructure across gyms, incremental reports. Registered users are not concurrent users.

| Registered | MAU | Logged sets/month | Indicative recurring infrastructure/month |
| --- | --- | --- | --- |
| 500 | 300 | 96,000 | INR 4,000–8,000 |
| 2,000 | 1,200 | 384,000 | INR 5,000–12,000 |
| 10,000 | 6,000 | 1.92 million | INR 12,000–30,000 |
| 50,000 | 30,000 | 9.6 million | INR 40,000–100,000 |

These are initial planning envelopes, not provider quotes/capacity guarantees; tax, currency fees, stricter redundancy/PITR, additional messaging, and unusually heavy report traffic can increase them. USD conversion assumption for earlier estimates was INR 90/USD, not a live exchange quote. Replace with actual rates/usage at procurement.

Include prod and staging DB/auth, API/worker/dashboard hosting, email, media operations/delivery, monitoring, and independent backup storage. Target an early pilot near INR 5,000–10,000/month if measured load permits. Configure alerts at 50/80/100% of the agreed budget; budget alerts are not hard spending caps. Add workload quotas/rate limits and log retention controls. Never shut down an active workout due to a cloud budget alert.

Measure effective bytes per set including indexes. At a provisional 1–2 KB per set, 1.92 million sets add approximately 1.9–3.8 GB/month before backups. Review connection pooling, index sizes, history retention, summaries, and data growth before increasing compute. Purchase provider capacity based on measurements, not auth MAU allowances alone.

Prefer shared immutable exercise media rather than per-member copies on the server. Devices cache their assigned exercises. Template-based generation has no per-generation AI API fee. Defer Redis, separate analytics warehouses, and database partitioning until a measured need exists.

## 11. Definition of done for every phase

- Required implementation is complete across UI, API, data, authorization, and relevant error states; no mock success responses in completed flows.
- Meaningful tests cover the risks introduced: tenancy, permissions, transaction/idempotency, sync conflicts, data loss, content eligibility, timers, and destructive lifecycle actions. Do not create tests that merely mirror trivial code.
- Type checks, relevant lint/build/unit/integration/UI checks pass, or pre-existing/environment blockers are precisely documented. Never claim a test ran when it did not.
- No production data/secrets or personal paid program fixtures entered code, reports, telemetry, or cloud services.
- Commercial status/checklist, change log, ADRs, schema/API docs, and operations notes reflect the implementation. Do not tick later phases because only their UI shells exist.
- Report exact files changed, verification evidence, known limitations, next phase, and a short manual test script for owner/trainer/member. No phone tests without separate authorization.

## 12. Claude kickoff prompt

Paste the following into Claude Code from this project's root:

```text
Read CLAUDE.md, docs/feature.md, docs/project_plan.md, docs/decisions.md,
the latest five entries of docs/change_log.md, docs/dev_setup.md, and
docs/commercial/CLAUDE_TECHNICAL_HANDOFF.md.

We are extending my personal Recomp app into the gym platform described in
the commercial handoff. That document is the explicit commercial-scope
amendment to the old personal-only instructions. Keep my personal app,
paid files, installed application, and workout data protected.

Start with P0 only. Inspect the actual code and environment, state a short
implementation plan, then carry out the additive commercial foundation:
commercial docs/status/ADRs; safe personal-versus-gym packaging; exclusion
of paid program content and member photo/video features from the commercial
product; separate application/data identity; dashboard/API/local database
skeleton; and relevant build/packaging/test checks.

Use the baseline stack in the handoff. Verify and pin compatible versions.
Make routine reversible implementation decisions, documenting them. Do not
ask me again about decisions already settled in the handoff. If a decision
truly changes product scope, data handling, licensing, or cost, explain it
concretely and continue independent authorized work while it is resolved.

Do not purchase services or content, deploy production, invite real users,
run tests on my physical phone, uninstall/reset my app, or upload my personal
data. Use synthetic fixtures and local services. If paid media is not yet
licensed, keep placeholders dev-only and enforce the production publishing
gate; do not block the infrastructure skeleton on procurement.

Keep changes small and reviewable. Finish P0 acceptance criteria, update
the commercial implementation status, and report what changed, what was
actually verified, any remaining blockers, and the next step. Do not begin
all phases in one turn or claim the entire platform is complete.
```

For subsequent sessions:

```text
Read the commercial handoff and current commercial status, decisions, and
change log, plus the root project safety instructions. Continue the earliest
unfinished phase in dependency order, completing one coherent vertical slice
with its acceptance criteria. Preserve previous working behavior and personal
data. Use the same constraints on paid content, uploads, deployment, and phone
testing. Update status and report verification and the next manual test.
```

## 13. Source references and verification boundaries

Architecture choices above are proposed implementation defaults for this project, not vendor guarantees. Current official references checked 25 October 2026; recheck versions, terms, platform requirements, and prices at implementation/procurement:

- Supabase JWT verification: https://supabase.com/docs/guides/auth/jwts
- Supabase PostgreSQL RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase pricing/backup allowances: https://supabase.com/pricing
- Fastify documentation: https://fastify.dev/docs/latest/
- Next.js documentation: https://nextjs.org/docs
- Ktor client: https://ktor.io/docs/client-create-new-application.html
- Android persistent background work: https://developer.android.com/develop/background-work/background-tasks/persistent
- Browser camera secure-context requirements: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
- FCM and pricing: https://firebase.google.com/products/cloud-messaging
- R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Hevy experience reference (no content rights granted): https://www.hevyapp.com/features/exercise-library/
- ExerciseDB.io data/media terms: https://exercisedb.io/terms
- MoveKit license: https://movekit.com/license
- RepDB license: https://repdb.co/license/
- Exercise Animatic license: https://www.exerciseanimatic.com/license

No media supplier has been purchased, no supplier's complete movement library has been reviewed, no commercial infrastructure has been provisioned, and no production capacity has been demonstrated by this requirements document.
