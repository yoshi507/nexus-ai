#!/usr/bin/env bash
# Emulator smoke test: install, install-over, launch, drawer sidebar,
# settings, and adding a custom website, with screenshots at each step.
# Usage: emulator-smoke.sh <apk-path> <screenshot-dir>
set -euo pipefail

APK="$1"
SHOTS="${2:-emulator-screenshots}"
PKG="com.yoshi507.nexusai"
mkdir -p "$SHOTS"

tap_by() {
  # tap_by <text-or-desc> : tap the centre of the first UI element whose
  # text or content-desc matches exactly.
  local target="$1"
  adb shell uiautomator dump /sdcard/window_dump.xml >/dev/null
  adb exec-out cat /sdcard/window_dump.xml > /tmp/window_dump.xml
  python3 - "$target" <<'PY'
import re, subprocess, sys
target = sys.argv[1]
xml = open('/tmp/window_dump.xml', encoding='utf-8', errors='replace').read()
for node in re.findall(r'<node [^>]+>', xml):
    text = re.search(r'text="([^"]*)"', node)
    desc = re.search(r'content-desc="([^"]*)"', node)
    bounds = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node)
    if not bounds:
        continue
    if (text and text.group(1) == target) or (desc and desc.group(1) == target):
        x1, y1, x2, y2 = map(int, bounds.groups())
        subprocess.run(['adb', 'shell', 'input', 'tap',
                        str((x1 + x2) // 2), str((y1 + y2) // 2)], check=True)
        sys.exit(0)
print(f'UI element not found: {target!r}', file=sys.stderr)
sys.exit(1)
PY
  sleep 2
}

assert_ui_contains() {
  adb shell uiautomator dump /sdcard/window_dump.xml >/dev/null
  adb exec-out cat /sdcard/window_dump.xml > /tmp/window_dump.xml
  if ! grep -q "$1" /tmp/window_dump.xml; then
    echo "Expected UI to contain: $1" >&2
    exit 1
  fi
  echo "UI contains: $1"
}

shot() {
  adb exec-out screencap -p > "$SHOTS/$1"
  echo "screenshot: $1"
}

echo "== install =="
adb install -r "$APK"
echo "== install over the top (same signing key) =="
adb install -r "$APK"

echo "== launch =="
adb shell am start -n "$PKG/.MainActivity"
sleep 10
adb shell pidof "$PKG"
shot 01-launch.png

echo "== drawer sidebar =="
tap_by "Websites"
shot 02-drawer.png
assert_ui_contains "ChatGPT"
assert_ui_contains "Google Gemini"
assert_ui_contains "Microsoft Copilot"
assert_ui_contains "Add website"
assert_ui_contains "Settings"

echo "== settings =="
tap_by "Settings"
shot 03-settings.png
assert_ui_contains "Appearance"
assert_ui_contains "Accent colour"
# Privacy section is below the fold: scroll to it.
adb shell input swipe 540 1800 540 600 400
sleep 1
adb shell input swipe 540 1800 540 600 400
sleep 1
shot 03b-settings-privacy.png
assert_ui_contains "Clear cookies"
adb shell input keyevent 4
sleep 2

echo "== add custom website =="
tap_by "Websites"
tap_by "Add website"
shot 04-add-website.png
assert_ui_contains "Website address"
tap_by "Name"
adb shell input text "Example"
tap_by "Website address (https://…)"
adb shell input text "example.com"
adb shell input keyevent 4
sleep 1
tap_by "Save"
sleep 8
shot 05-custom-site.png
tap_by "Websites"
assert_ui_contains "Example"
shot 06-drawer-with-custom-site.png

echo "== crash check =="
if adb logcat -d | grep -A5 "FATAL EXCEPTION" | grep -q "$PKG"; then
  echo "App crashed during smoke test" >&2
  adb logcat -d | grep -A20 "FATAL EXCEPTION" | head -40 >&2
  exit 1
fi
adb shell pidof "$PKG"
echo "Emulator smoke test passed."
