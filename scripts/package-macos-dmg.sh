#!/usr/bin/env bash
set -euo pipefail

INPUT="$(cd "$1" && pwd)"
mkdir -p "$2"
OUTPUT="$(cd "$2" && pwd)"
VERSION="$3"
ARCH="$4"
ARTIFACT="${5:-AraraCode-darwin}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
[[ "$ARTIFACT" =~ ^[A-Za-z][A-Za-z0-9-]*$ ]] || exit 1
case "$ARCH" in x64) CPU=x86_64 ;; arm64) CPU=arm64 ;; *) exit 1 ;; esac
WORK="$(mktemp -d "${TMPDIR:-/tmp}/arara-dmg.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/app"
ditto -x -k "$INPUT/$ARTIFACT-$ARCH-$VERSION.zip" "$WORK/app"
APPS=("$WORK/app/"*.app)
[[ ${#APPS[@]} -eq 1 && -d "${APPS[0]}" ]] || exit 1
APP="${APPS[0]}"
EXECUTABLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Contents/Info.plist")"
lipo "$APP/Contents/MacOS/$EXECUTABLE" -verify_arch "$CPU"
codesign --verify --strict --deep "$APP"
DMG="$OUTPUT/$ARTIFACT-$ARCH-$VERSION.dmg"
test ! -e "$DMG"
python3 "$(dirname "$0")/macos-dmg.py" build "$APP" "$DMG"
hdiutil verify "$DMG"
