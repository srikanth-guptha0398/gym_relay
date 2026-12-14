# iOS setup

Status: Xcode 27.2 is installed and working; the app builds and runs on the iOS simulator (ADR-013).

## Build and run on the simulator
```
cd GymRelay && source ./dev-env.sh                      # also selects Xcode for this shell (DEVELOPER_DIR), no sudo needed
xcodebuild -project iosApp/GymRelay.xcodeproj -scheme GymRelay -configuration Debug -sdk iphonesimulator \
  -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath /tmp/gymrelay-ios build
xcrun simctl boot "iPhone 17"            # skip if already booted
xcrun simctl install booted /tmp/gymrelay-ios/Build/Products/Debug-iphonesimulator/GymRelay.app
xcrun simctl launch booted app.gymrelay
```
Or open `iosApp/GymRelay.xcodeproj` in Xcode and press Run. The first build also builds the shared Kotlin framework through Gradle (a few minutes); later builds are fast. Use `xcrun simctl list devices available` to see the simulators on this Mac.

## Shared tests on the iOS simulator
`./gradlew :shared:iosSimulatorArm64Test`

## Changing the Xcode project
Edit `iosApp/project.yml`, then run `xcodegen generate` in `iosApp/` (install once with `brew install xcodegen`; it is a build tool only). The generated project is committed.

## Running on a real iPhone (owner action)
1. Join the **Apple Developer Program** (paid, annual; check Apple's current price) and sign in to Xcode with that Apple ID.
2. Put your team id in `iosApp/project.yml` (`DEVELOPMENT_TEAM`) or pick the team under Signing in Xcode.
3. Plug in the iPhone, enable Developer Mode on it, choose it as the run destination.
Distributing builds to gym owners uses TestFlight, which needs the same paid account. Nothing here buys or enrols anything for you.

## What is not done yet
Signing and a real device, Universal Links, push (APNs through FCM), the Keychain and the local-notification rest timer. They are built with the features that need them (see `roadmap.md`).
