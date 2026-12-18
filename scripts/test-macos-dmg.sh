#!/usr/bin/env bash
set -euo pipefail

DMG="$1"
WORK="$(mktemp -d "/private/tmp/arara-dmg-test.XXXXXX")"
MOUNT="$WORK/mount"
APP_PID=""
cleanup() {
  if [[ -n "$APP_PID" ]]; then kill "$APP_PID" 2>/dev/null || true; wait "$APP_PID" 2>/dev/null || true; fi
  if mount | grep -Fq " on $MOUNT "; then hdiutil detach "$MOUNT"; fi
  rm -rf "$WORK"
}
trap cleanup EXIT
hdiutil verify "$DMG"
mkdir -p "$MOUNT"
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$DMG"
test "$(readlink "$MOUNT/Applications")" = /Applications
python3 "$(dirname "$0")/macos-dmg.py" check "$MOUNT"
ditto "$MOUNT/Arara Code.app" "$WORK/Arara Code.app"
hdiutil detach "$MOUNT"
APP="$WORK/Arara Code.app"
codesign --verify --strict --deep "$APP"
node "$(dirname "$0")/tests/macos-icon-theme-live.cjs" "$APP"
EXECUTABLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Contents/Info.plist")"
CPU="$(uname -m)"
lipo "$APP/Contents/MacOS/$EXECUTABLE" -verify_arch "$CPU"
lipo "$APP/Contents/Resources/app/node_modules.asar.unpacked/kerberos/build/Release/kerberos.node" -verify_arch "$CPU"
EXTENSIONS=(arara-ai arara-orchestra arara-update)
if [[ -n "${ARARA_BOT_SHA:-}" ]]; then EXTENSIONS+=(arara-bot); fi
if [[ -n "${ARARA_STUDIO_SHA:-}" ]]; then EXTENSIONS+=(arara-studio); fi
for extension in "${EXTENSIONS[@]}"; do
  if [[ ! -s "$APP/Contents/Resources/app/extensions/$extension/package.json" ]]; then
    echo "FAIL: missing built-in extension $extension" >&2
    exit 1
  fi
done
ISOLATED_ARGS=(--use-inmemory-secretstorage --user-data-dir "$WORK/profile" --extensions-dir "$WORK/extensions" --shared-data-dir "$WORK/shared" --agent-plugins-dir "$WORK/plugins" --agents-user-data-dir "$WORK/agents-profile" --agents-extensions-dir "$WORK/agents-extensions")
"$APP/Contents/Resources/app/bin/arara-code" --version "${ISOLATED_ARGS[@]}"
env -u ELECTRON_RUN_AS_NODE "$APP/Contents/MacOS/$EXECUTABLE" "${ISOLATED_ARGS[@]}" --prof-append-timers "$WORK/startup.txt" --disable-telemetry --skip-welcome --skip-release-notes --disable-updates > "$WORK/startup.log" 2>&1 &
APP_PID=$!
for attempt in {1..90}; do
  if [[ -s "$WORK/startup.txt" ]]; then
    echo "PASS: DMG mounted, installed and started on $(uname -m)"
    exit 0
  fi
  if ! kill -0 "$APP_PID" 2>/dev/null; then break; fi
  sleep 1
done
cat "$WORK/startup.log"
echo "FAIL: installed app did not report startup" >&2
exit 1
