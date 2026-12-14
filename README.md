# GymRelay

A coaching platform paid for by the gym: a member app for Android and iOS, a staff dashboard, and one API. Gyms set up their equipment, staff and members; trainers build workout plans from reviewed templates; members log workouts offline; staff see attendance (by a rotating QR) and progress.

Start with `CLAUDE.md` (the rules), then `docs/roadmap.md` (what is built and what is next), `docs/implementation_status.md` (what is verified), and `docs/runbooks/local-dev.md` (how to run it).

```
androidApp/  composeApp/  shared/  iosApp/     member app (Kotlin Multiplatform, Compose Multiplatform)
platform/                                       dashboard, API, contracts, Supabase SQL
commercial-content/                             original content and licence manifests
docs/  scripts/                                 documentation and repo checks
```

Private, never committed: `workout_media/` (raw media), `.env` files, keys.
