#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT_DIR/dist/TubeNoad.app"

cargo build --release --manifest-path "$ROOT_DIR/Cargo.toml"

mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cat > "$APP_DIR/Contents/Info.plist" << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleDisplayName</key>
    <string>TubeNoad</string>
    <key>CFBundleExecutable</key>
    <string>tubenoad</string>
    <key>CFBundleIconFile</key>
    <string>icon.icns</string>
    <key>CFBundleIdentifier</key>
    <string>com.local.tubenoad</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>TubeNoad</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>0.1.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSApplicationCategoryType</key>
    <string>public.app-category.video</string>
    <key>LSMinimumSystemVersion</key>
    <string>13.0</string>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSSupportsAutomaticGraphicsSwitching</key>
    <true/>
    <key>NSMicrophoneUsageDescription</key>
    <string>TubeNoad uses your microphone for YouTube voice search.</string>
    <key>NSSpeechRecognitionUsageDescription</key>
    <string>TubeNoad uses speech recognition for YouTube voice search.</string>
</dict>
</plist>
EOF

cp "$ROOT_DIR/target/release/tubenoad" "$APP_DIR/Contents/MacOS/tubenoad"
cp "$ROOT_DIR/assets/icon.icns" "$APP_DIR/Contents/Resources/icon.icns"
chmod +x "$APP_DIR/Contents/MacOS/tubenoad"

codesign --force --deep --sign - "$APP_DIR"
codesign --verify --verbose "$APP_DIR"

echo "Built and signed: $APP_DIR"
