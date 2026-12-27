#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"

if [ -x "$ANDROID_DIR/gradlew" ]; then
  GRADLE_CMD="$ANDROID_DIR/gradlew"
else
  GRADLE_CMD="$(find "$HOME/.gradle/wrapper/dists" -maxdepth 4 -type f -name gradle 2>/dev/null | sort -V | tail -n 1 || true)"
fi

if [ -z "${GRADLE_CMD:-}" ]; then
  echo "Error: gradle/gradlew not found. Run 'gradle wrapper' inside android/ or install Gradle." >&2
  exit 1
fi

cd "$ANDROID_DIR"
"$GRADLE_CMD" assembleDebug

APK_SRC="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
APK_OUT="$ROOT_DIR/SpotiFree.apk"
cp "$APK_SRC" "$APK_OUT"
echo ""
echo "Built installable APK: $APK_OUT"
