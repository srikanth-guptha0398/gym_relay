# Local development

Everything runs on this Mac with synthetic data. No cloud account, no real people.

## One-time
- JDK 21, the Android SDK and an emulator (already present). `source ./dev-env.sh` selects them for the shell.
- Docker Desktop (start it; the Supabase stack runs in containers).
- Node 22 and pnpm. In `platform/`: `pnpm install`.
- Copy `platform/services/api/.env.example` to `.env` (git-ignored) and `platform/apps/dashboard/.env.example` to `.env.local`.

## Start the database
```
cd platform
pnpm db:start            # first run downloads the container images (a few GB); later runs take seconds
pnpm db:provision        # sets the local password of the restricted role gymrelay_api (needs services/api/.env)
```
Studio is at http://127.0.0.1:54323, captured email (Mailpit) at http://127.0.0.1:54324. The provider's Data API is switched off on purpose. `pnpm db:reset` rebuilds the database from the migrations (local only), `pnpm db:stop` stops it.

## Run the API and the dashboard
```
cd platform
pnpm build
(cd services/api && node --env-file=.env dist/server.js)       # http://127.0.0.1:8787/v1/health/ready
(cd apps/dashboard && pnpm exec next start --port 3000)        # http://localhost:3000
# or, while developing:  pnpm --filter @gymrelay/api dev   and   pnpm --filter @gymrelay/dashboard dev
```

## Checks
```
cd platform && pnpm check                 # typecheck, lint, all tests (database tests need the stack above)
cd .. && source ./dev-env.sh
./gradlew :shared:testAndroidHostTest     # shared logic tests
./gradlew :shared:compileKotlinIosSimulatorArm64 :composeApp:compileKotlinIosSimulatorArm64   # iOS compile, no Xcode needed
./gradlew :shared:iosSimulatorArm64Test   # the same shared tests on the iOS simulator (needs Xcode)
./gradlew :androidApp:assembleDebug       # debug APK
python3 commercial-content/tools/import_sample_set.py   # rebuild the placeholder catalog from the sample media
scripts/scan-content.sh androidApp/build/outputs/apk/debug/androidApp-debug.apk <path-to-GymRelay.app>   # source tree + built packages
```

## Run the Android app on the emulator
```
adb -s emulator-5554 install -r androidApp/build/outputs/apk/debug/androidApp-debug.apk
adb -s emulator-5554 shell am start -n app.gymrelay/.MainActivity
```
Always name the emulator serial. The build refuses on-device test tasks unless `ANDROID_SERIAL` starts with `emulator-`. Installing on your own phone is a separate, deliberate step: it uses a different application id (`app.gymrelay`), so it cannot touch the personal app, but do it only when you ask.

## iOS
See `runbooks/ios-setup.md` (build, run on the simulator, real iPhone).

## Run a demo (Android phone and dashboard)
```
scripts/demo-up.sh          # starts the database, API and dashboard on this Mac, creates a demo gym, prints everything to sign in with
scripts/demo-down.sh        # stops them (add "db" to stop the database too)
scripts/android-install.sh <adb-serial> [lan|emulator]    # builds the app for the Mac's Wi-Fi address and installs it on the device you name
```
The phone and the Mac must be on the same Wi-Fi. `adb devices` lists the serials; the emulator is `emulator-5554`. The scripts install `app.gymrelay` only and never run tests. Running the test suites wipes the local database, including the demo gym: run `scripts/demo-up.sh` again afterwards.

## Testing on your phone
1. `scripts/demo-up.sh`, then `scripts/android-install.sh <your phone's adb serial> lan`.
2. On the phone, open GymRelay. Tap "Open the invitation" and paste the demo's invitation link (or have it sent to the phone with `adb -s <serial> shell am start -a android.intent.action.VIEW -d '<app link>' app.gymrelay`). Choose a name and a password of 10 or more characters and join. Android 17 asks once to allow access to the local network: allow it.
3. Open "Show my entry code". On the Mac, open http://localhost:3000, sign in as the reception account, go to Attendance, press "Start the camera" and point the Mac's webcam at the phone. You should see "Checked in" with the member's name, and the visit in today's list. Try manual check-in by name, and cancelling a visit as the owner.
4. Try the hard cases: put the phone in airplane mode and reopen the code (it still works); scan the same member twice (the second says "Already checked in today"); in the dashboard choose "Reset entry code" for the member and watch the old code stop working.
5. Email: invitations and password-reset emails arrive in the local inbox at http://127.0.0.1:54324.

## End-to-end tests in a browser
`cd platform && pnpm build && pnpm --filter @gymrelay/dashboard e2e` (needs the database running; it starts or reuses the API and dashboard).
