#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
adhoc=false release="" part=""
while [ $# -gt 0 ]; do
  case $1 in
    --adhoc) adhoc=true; shift ;;
    --release) [ -f "${2:-}/manifest.json" ] && [ -f "$2/manifest.json.sig" ] || { echo "--release takes the folder of manifest.json and manifest.json.sig." >&2; exit 2; }; release=$(cd "$2" && pwd); shift 2 ;;
    --part) case ${2:-} in build | dmg) part=$2; shift 2 ;; *) echo "--part takes build or dmg." >&2; exit 2 ;; esac ;;
    *) echo "usage: tools/pack-desktop.sh [--adhoc] [--release <folder>] [--part build|dmg]" >&2; exit 2 ;;
  esac
done
case "$(uname)" in
  Darwin) system=mac ;;
  Linux) system=linux ;;
  MINGW* | MSYS* | CYGWIN*) system=win ;;
  *) echo "The desktop app is built on macOS, Windows or Linux." >&2; exit 2 ;;
esac
[ -z "$part" ] || [ "$system" = mac ] || { echo "--part is for macOS." >&2; exit 2; }
APP="build/mac-arm64/Your Canvas.app"

build() {
  pnpm exec install-electron
  rm -rf build/release && mkdir -p build/release
  pnpm exec vite build --logLevel warn
  pnpm exec vite build --config src/desktop/vite.config.ts
  [ -z "$release" ] || cp "$release/manifest.json" "$release/manifest.json.sig" build/release/
  if [ "$system" != mac ]; then
    pnpm exec electron-builder "--$system" "--$(node -p process.arch)" --config src/desktop/builder.yml --publish never
    return
  fi
  rm -rf "$APP"
  CSC_IDENTITY_AUTO_DISCOVERY=false pnpm exec electron-builder --mac --arm64 --config src/desktop/builder.yml --publish never
  rm -f "$APP/Contents/Resources/default_app.asar"
}

IDENTITY=""
[ "$adhoc" = true ] || [ -n "$part" ] || [ "$system" != mac ] \
  || IDENTITY=$(security find-identity -v -p codesigning | sed -n 's/^ *[0-9]*) \([0-9A-F]\{40\}\) "Developer ID Application: .*"$/\1/p' | head -1)

sign_app() {
  if [ -n "$IDENTITY" ]; then
    # The secure timestamp asks Apple's server; notarizing needs it.
    sign=(codesign --force --options runtime --timestamp --entitlements src/desktop/entitlements.plist --sign "$IDENTITY")
  else
    sign=(codesign --force --sign -)
  fi
  # Inside out: the frameworks' own code, the frameworks and Electron's helper apps, then the app.
  while IFS= read -r -d '' file; do
    if file -b "$file" | grep -q '^Mach-O'; then "${sign[@]}" "$file" 2>/dev/null; fi
  done < <(find "$APP/Contents/Frameworks" -type f \( -name '*.dylib' -o -perm +111 \) -print0)
  for bundle in "$APP/Contents/Frameworks/"*.framework "$APP/Contents/Frameworks/"*.app "$APP"; do
    "${sign[@]}" "$bundle" 2>/dev/null
  done
  codesign --verify --deep --strict "$APP"
}

dmg() {
  rm -f build/yourcanvas-*-mac-arm64.dmg
  CSC_IDENTITY_AUTO_DISCOVERY=false pnpm exec electron-builder --mac dmg --arm64 --config src/desktop/builder.yml --publish never --prepackaged "$APP"
}

sign_dmg() {
  dmgs=(build/yourcanvas-*-mac-arm64.dmg)
  [ "${#dmgs[@]}" = 1 ] && [ -f "${dmgs[0]}" ] || { echo "Not one dmg in build/: ${dmgs[*]}" >&2; exit 1; }
  if [ -n "$IDENTITY" ]; then
    codesign --force --timestamp --sign "$IDENTITY" "${dmgs[0]}" 2>/dev/null
    codesign --verify --strict "${dmgs[0]}"
    echo "Built and signed with the Developer ID Application identity, not notarized: ${dmgs[0]}"
  else
    echo "Built and signed ad hoc, for this Mac only, in an unsigned dmg: ${dmgs[0]}"
  fi
}

case $part in
  build) build ;;
  dmg) dmg ;;
  "") build; [ "$system" != mac ] || { sign_app; dmg; sign_dmg; } ;;
esac
