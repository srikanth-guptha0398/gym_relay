#!/bin/zsh
# Fails if anything from the owner's personal program, or media from a source we must not use, appears in a place
# that ships or is committed. Rules: CLAUDE.md section 2. Run before every hand-off.
#
# Usage: scripts/scan-content.sh [path-to-built-apk-or-aab ...]
# With no arguments it scans the source tree. Given built packages, it also scans their contents (resources, strings,
# assets, dex), since derived content can hide outside the obvious files.
set -u
setopt NULL_GLOB   # an unmatched pattern means 'nothing there', not an error
cd "$(dirname "$0")/.."

# Terms that must never appear in shipped code, assets, seeds, fixtures or packages. Case-insensitive.
TERMS='nippard|jeff[ _-]?n|recomp_jeff|source_programs|ultimate[ _-]push|ppl[ _-]system|repdb'

# The private media folder's name is also forbidden in code, but a manifest must be able to point at it.
PATH_TERM='workout_media'

# Where the rules themselves may legitimately name the terms above.
ALLOW_DOCS='^(CLAUDE\.md|docs/|scripts/scan-|\.gitignore)|(^|/)README\.md$'
ALLOW_MANIFESTS='^commercial-content/(manifests|tools)/'

rc=0
fail() { print -u2 "FAIL: $1"; rc=1; }

print "Scanning the source tree..."
hits=$(git ls-files --cached --others --exclude-standard 2>/dev/null \
  | grep -Ev "$ALLOW_DOCS" \
  | grep -Ev '(^|/)(pnpm-lock\.yaml|gradle-wrapper\.jar)$' \
  | while read -r f; do [ -f "$f" ] && grep -IlEi "$TERMS" "$f" 2>/dev/null; done)
if [ -n "$hits" ]; then fail "forbidden terms found in:"; print -u2 -- "$hits"; fi

path_hits=$(git ls-files --cached --others --exclude-standard 2>/dev/null \
  | grep -Ev "$ALLOW_DOCS|$ALLOW_MANIFESTS" \
  | grep -Ev '(^|/)(pnpm-lock\.yaml|gradle-wrapper\.jar)$' \
  | while read -r f; do [ -f "$f" ] && grep -IlE "$PATH_TERM" "$f" 2>/dev/null; done)
if [ -n "$path_hits" ]; then fail "reference to the private media folder found in:"; print -u2 -- "$path_hits"; fi

# Private paths must never be tracked or sit un-ignored.
for p in workout_media source_programs seed/generated seed/review; do
  if git ls-files --cached --others --exclude-standard -- "$p" 2>/dev/null | grep -q .; then
    fail "private path is not ignored: $p"
  fi
done

# Media files must be tracked only if a manifest entry exists for them (none are tracked yet).
tracked_media=$(git ls-files --cached --others --exclude-standard 2>/dev/null | grep -Ei '\.(gif|webp|mp4|mov|webm)$' | grep -v '^docs/' || true)
if [ -n "$tracked_media" ]; then fail "media files in the tree (must be private and listed in a manifest):"; print -u2 -- "$tracked_media"; fi

# Member photo/video features are out of scope: no camera or storage permission in any Android manifest.
if grep -rIlE 'android\.permission\.(CAMERA|READ_MEDIA_IMAGES|READ_MEDIA_VIDEO|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|RECORD_AUDIO)' androidApp composeApp shared --include='AndroidManifest.xml' 2>/dev/null | grep -q .; then
  fail "a camera/storage/microphone permission is declared in an Android manifest"
fi

# The development-only "local network" permission must never be in a release manifest: it belongs to androidApp/src/debug only.
if grep -rIl 'ACCESS_LOCAL_NETWORK' androidApp/src --include='AndroidManifest.xml' 2>/dev/null | grep -v '^androidApp/src/debug/' | grep -q .; then
  fail "ACCESS_LOCAL_NETWORK is declared outside the debug manifest"
fi

# Same rule for iOS: no camera, photo-library or microphone usage description in the project or its Info.plist.
if grep -rIlE 'NS(Camera|PhotoLibrary|PhotoLibraryAdd|Microphone)UsageDescription' iosApp --include='*.yml' --include='*.plist' --include='*.pbxproj' 2>/dev/null | grep -q .; then
  fail "a camera/photo/microphone usage description is declared in the iOS project"
fi

# Built packages, when given: .apk/.aab/.ipa (zip files) or an .app folder.

for pkg in "$@"; do
  print "Scanning package: $pkg"
  tmp=$(mktemp -d)
  if [ -d "$pkg" ]; then
    cp -R "$pkg"/. "$tmp"/ 2>/dev/null || { fail "cannot read $pkg"; rm -rf "$tmp"; continue; }
  elif [ -f "$pkg" ]; then
    unzip -q -o "$pkg" -d "$tmp" 2>/dev/null || { fail "cannot unzip $pkg"; rm -rf "$tmp"; continue; }
  else
    fail "not a file or folder: $pkg"; rm -rf "$tmp"; continue
  fi
  PKG_TERMS="$TERMS|$PATH_TERM"
  # File names, then text content, then compiled strings (Android dex files and iOS executables/frameworks).
  if find "$tmp" -type f | grep -Ei "$PKG_TERMS" | grep -q .; then fail "forbidden term in a file name inside $pkg"; fi
  if grep -rIlEi "$PKG_TERMS" "$tmp" 2>/dev/null | grep -q .; then fail "forbidden term in text inside $pkg"; fi
  while IFS= read -r bin; do
    [ -f "$bin" ] || continue
    found=$(python3 "$(dirname "$0")/scan-binary.py" "$bin") || fail "forbidden term '$found' in compiled code $(basename "$bin") of $pkg"
  done < <(find "$tmp" -type f \( -name 'classes*.dex' -o -name '*.dylib' -o -name '*.so' -o -perm -u+x -o -path '*.framework/*' \) ! -name '*.plist' ! -name '*.json' ! -name '*.png' 2>/dev/null)
  # Declared permissions: Android via aapt2 when available; iOS via the Info.plist usage-description keys.
  aapt2=$(ls ~/Library/Android/sdk/build-tools/*/aapt2 2>/dev/null | tail -1)
  if [ -f "$pkg" ] && [ -n "$aapt2" ] && [[ "$pkg" == *.apk || "$pkg" == *.aab ]]; then
    if "$aapt2" dump permissions "$pkg" 2>/dev/null | grep -Eq 'CAMERA|READ_MEDIA_IMAGES|READ_MEDIA_VIDEO|STORAGE|RECORD_AUDIO'; then
      fail "camera/storage/microphone permission declared in $pkg"
    fi
  fi
  for plist in $(find "$tmp" -name Info.plist -maxdepth 4 2>/dev/null); do
    if plutil -p "$plist" 2>/dev/null | grep -Eq 'NS(Camera|PhotoLibrary|PhotoLibraryAdd|Microphone)UsageDescription'; then
      fail "camera/photo/microphone usage description in $pkg"
    fi
  done
  rm -rf "$tmp"
done

if [ "$rc" -eq 0 ]; then print "OK: no forbidden content found."; else print -u2 "Content scan FAILED."; fi
exit $rc
