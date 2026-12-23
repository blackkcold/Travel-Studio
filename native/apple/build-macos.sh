#!/bin/sh
# Local testing only. Apple distribution requires a separate Developer ID and notarization.
set -eu
cd "$(dirname "$0")"
test -f ../out/apple/web/index.html && test -f ../out/apple/depth.sha256 && test -d ../out/apple/depth.mlpackage || {
  echo 'Stage the verified Core ML model with native/prepare.mjs apple first.' >&2
  exit 1
}
target="../out/Travel Studio.app"
test ! -e "$target" || { echo "Existing app retained: $target" >&2; exit 1; }
bundle="$(mktemp -d ../out/build-mac.XXXXXXXX)"
trap 'rm -rf "$bundle"' EXIT
app="$bundle/Travel Studio.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp -R ../out/apple "$app/Contents/Resources/apple"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Travel Studio</string>
<key>CFBundleIdentifier</key><string>studio.travel.depth.preview15</string>
<key>CFBundleVersion</key><string>10500</string>
<key>CFBundleShortVersionString</key><string>1.5.0</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleExecutable</key><string>TravelStudio</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
xcrun --sdk macosx swiftc -parse-as-library -swift-version 5 -O \
  -target "$(uname -m)-apple-macosx13.0" -o "$app/Contents/MacOS/TravelStudio" \
  TravelDepth.swift LocalWeb.swift app/TravelStudioApp.swift
codesign --force --sign - "$app"
codesign --verify --strict "$app"
mv "$app" "$target"
printf 'Built %s\n' "$target"
