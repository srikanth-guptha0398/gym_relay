# Source before running Gradle: `source ./dev-env.sh`
# Selects JDK 21, the Android SDK and the Xcode developer dir (when full Xcode is installed) for this shell only.
# Nothing global is changed: Xcode is selected with DEVELOPER_DIR, so no `sudo xcode-select` is needed.
export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

# GymRelay's tests only ever run on the emulator, never on a physical phone (CLAUDE.md rule 3).
export GYMRELAY_TEST_SERIAL="emulator-5554"

if [ -d "/Applications/Xcode.app/Contents/Developer" ]; then
  export DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer"
fi
