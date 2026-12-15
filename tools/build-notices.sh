#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(uname)" = Darwin ] || { echo "The notices helper is for macOS only." >&2; exit 2; }
APP=build/yourcanvas-notices.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
swiftc -O -target arm64-apple-macos13 -o "$APP/Contents/MacOS/yourcanvas-notices" src/program/mac/notices.swift
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>ai.yourcanvas.client.notices</string>
  <key>CFBundleName</key><string>yourcanvas</string>
  <key>CFBundleDisplayName</key><string>yourcanvas</string>
  <key>CFBundleExecutable</key><string>yourcanvas-notices</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.0.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
PLIST
IDENTITY=""
if [ "${1:-}" != "--adhoc" ]; then
  IDENTITY=$(security find-identity -v -p codesigning | sed -n 's/^ *[0-9]*) \([0-9A-F]\{40\}\) "Developer ID Application: .*"$/\1/p' | head -1)
fi
if [ -n "$IDENTITY" ]; then
  # The secure timestamp asks Apple's server; notarizing the app it goes into needs it.
  codesign --force --options runtime --timestamp --sign "$IDENTITY" "$APP"
  echo "Built and signed with the Developer ID Application identity: $APP"
else
  codesign --force --sign - "$APP"
  echo "Built and signed ad hoc, for this Mac only: $APP"
fi
codesign --verify --strict "$APP"
