#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT_DIR/dist/TubeNoad.app"

cargo build --release --manifest-path "$ROOT_DIR/Cargo.toml"

mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"
cp "$ROOT_DIR/target/release/tubenoad" "$APP_DIR/Contents/MacOS/tubenoad"
cp "$ROOT_DIR/assets/icon.icns" "$APP_DIR/Contents/Resources/icon.icns"
chmod +x "$APP_DIR/Contents/MacOS/tubenoad"

codesign --force --deep --sign - "$APP_DIR"
codesign --verify --verbose "$APP_DIR"

echo "Built and signed: $APP_DIR"
