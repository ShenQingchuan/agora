#!/usr/bin/env bash
set -euo pipefail

SDK_DIR="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
ADB="$SDK_DIR/platform-tools/adb"
EMULATOR="$SDK_DIR/emulator/emulator"

OUT_PATH="android_preview.png"
AVD_NAME=""
APK_PATH=""
WAIT_SECS=3
ACTIVITY="cc.dokduk.agora/.MainActivity"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out) OUT_PATH="$2"; shift 2 ;;
    --avd) AVD_NAME="$2"; shift 2 ;;
    --install) APK_PATH="$2"; shift 2 ;;
    --wait) WAIT_SECS="$2"; shift 2 ;;
    --activity) ACTIVITY="$2"; shift 2 ;;
    *) echo "Unknown arg: $1" >&2; exit 2 ;;
  esac
done

if [[ ! -x "$ADB" ]]; then
  echo "adb not found at $ADB" >&2
  exit 1
fi

DEVICE_COUNT=$("$ADB" devices | awk 'NR>1 && $2=="device" {count++} END {print count+0}')
if [[ "$DEVICE_COUNT" -eq 0 ]]; then
  if [[ -z "$AVD_NAME" ]]; then
    AVD_NAME=$("$EMULATOR" -list-avds | head -n 1)
  fi
  if [[ -z "$AVD_NAME" ]]; then
    echo "No connected Android device and no AVD installed." >&2
    exit 1
  fi
  nohup "$EMULATOR" -avd "$AVD_NAME" -netdelay none -netspeed full >/dev/null 2>&1 &
  "$ADB" wait-for-device
  while [[ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" != "1" ]]; do
    sleep 1
  done
  sleep 2
fi

if [[ -n "$APK_PATH" ]]; then
  "$ADB" install -r "$APK_PATH"
  "$ADB" shell am start -n "$ACTIVITY"
  sleep "$WAIT_SECS"
fi

mkdir -p "$(dirname "$OUT_PATH")"
"$ADB" exec-out screencap -p > "$OUT_PATH"
echo "Saved Android screenshot: $OUT_PATH"
