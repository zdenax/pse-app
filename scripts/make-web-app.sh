#!/bin/bash
# Builds NetSketch.app for macOS: an icon for the Dock and Finder that opens the web version (which is inside the app,
# no internet needed). Run it again after an update of the code.
#
# Usage: scripts/make-web-app.sh [folder]     (default: /Applications)
# Needs Node.js and the Command Line Tools (python3).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="${1:-/Applications}/NetSketch.app"
ID="org.netsketch.web"
WORK="$(mktemp -d)"

if [ -e "$APP" ] && [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$APP/Contents/Info.plist" 2>/dev/null)" != "$ID" ]; then
    echo "error: $APP is another app, move it away first" >&2
    exit 1
fi

cd "$ROOT/web"
[ -d node_modules ] || npm ci
npm run build -- --outDir "$WORK/web" --emptyOutDir

osacompile -s -o "$WORK/NetSketch.app" "$ROOT/scripts/mac-launcher/launcher.applescript"
CONTENTS="$WORK/NetSketch.app/Contents"
cp -R "$WORK/web" "$CONTENTS/Resources/web"
cp "$ROOT/scripts/mac-launcher/NetSketch.icns" "$CONTENTS/Resources/applet.icns"
rm -f "$CONTENTS/Resources/Assets.car" # the stock icon of AppleScript apps, it would win
plist() { /usr/libexec/PlistBuddy -c "$1" "$CONTENTS/Info.plist" >/dev/null 2>&1; }
plist "Delete :CFBundleIconName" || true
plist "Add :CFBundleIdentifier string $ID" || plist "Set :CFBundleIdentifier $ID"
# The contents changed after osacompile signed them.
codesign --force --sign - "$WORK/NetSketch.app"

if [ -e "$APP" ]; then rm -rf "$APP"; fi
ditto "$WORK/NetSketch.app" "$APP"
rm -rf "$WORK"
echo "Built $APP"
