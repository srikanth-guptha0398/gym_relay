#!/bin/zsh
# Builds the debug app for a device and installs it. You must name the device; there is no default, so a phone is never
# touched by accident.
#   scripts/android-install.sh <adb-serial> [lan|emulator]
#     lan       (default) the app talks to this Mac's Wi-Fi address (for a real phone on the same Wi-Fi)
#     emulator  the app talks to 10.0.2.2, the emulator's alias for this Mac
# Installs the app as app.gymrelay only. It never touches any other app, and runs no tests.
set -e
cd "$(dirname "$0")/.."
source ./dev-env.sh
SERIAL="$1"; MODE="${2:-lan}"
if [ -z "$SERIAL" ]; then print -u2 "Usage: scripts/android-install.sh <adb-serial> [lan|emulator]   (see: adb devices)"; exit 1; fi
adb devices | grep -q "^${SERIAL}[[:space:]]*device" || { print -u2 "Device $SERIAL is not connected."; exit 1; }

if [ "$MODE" = emulator ]; then
  API="http://10.0.2.2:8787"; DASH="http://10.0.2.2:3000"
else
  LAN="${GYMRELAY_LAN_IP:-$(ipconfig getifaddr en0 2>/dev/null || true)}"
  [ -n "$LAN" ] || { print -u2 "Could not find this Mac's Wi-Fi address. Set GYMRELAY_LAN_IP."; exit 1; }
  API="http://$LAN:8787"; DASH="http://$LAN:3000"
fi
print "Building the app for $API ..."
./gradlew :androidApp:assembleDebug -q -Pgymrelay.apiBaseUrl="$API" -Pgymrelay.dashboardUrl="$DASH"
APK=androidApp/build/outputs/apk/debug/androidApp-debug.apk
print "Installing on $SERIAL ..."
adb -s "$SERIAL" install -r "$APK" | tail -1
# Android 17 asks before an app may reach a private network; development builds declare it, so grant it up front.
adb -s "$SERIAL" shell pm grant app.gymrelay android.permission.ACCESS_LOCAL_NETWORK 2>/dev/null || true
print "Installed. Open GymRelay on the device, or send it the member invitation with:"
print "  adb -s $SERIAL shell am start -a android.intent.action.VIEW -d '<app link from the demo output>' app.gymrelay"
