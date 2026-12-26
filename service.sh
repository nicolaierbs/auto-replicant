#!/bin/sh
# Control Room as a background service of this Mac: starts by itself after signing in and after a crash.
# Usage: ./service.sh on | off | restart | status
NAME=local.control-room
FILE="$HOME/Library/LaunchAgents/$NAME.plist"
HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET="gui/$(id -u)"
case "$1" in
on)
  NODE="$(command -v node)" || { echo "Node.js is missing."; exit 1; }
  mkdir -p "$HOME/Library/LaunchAgents" "$HERE/state"
  cat > "$FILE" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$NAME</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$HERE/control.js</string><string>serve</string></array>
  <key>WorkingDirectory</key><string>$HERE</string>
  <key>EnvironmentVariables</key><dict><key>CONTROL_ROOM_AWAKE</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>StandardOutPath</key><string>$HERE/state/service.log</string>
  <key>StandardErrorPath</key><string>$HERE/state/service.log</string>
</dict></plist>
EOF
  launchctl bootout "$TARGET/$NAME" 2>/dev/null
  launchctl bootstrap "$TARGET" "$FILE" && echo "Control Room runs in the background: http://localhost:4173";;
off)
  launchctl bootout "$TARGET/$NAME" 2>/dev/null; rm -f "$FILE"; echo "Background service removed.";;
restart)
  launchctl kickstart -k "$TARGET/$NAME" && echo "Control Room restarted.";;
status)
  launchctl print "$TARGET/$NAME" 2>/dev/null | grep -E "^\t(state|pid|last exit code)" || echo "The background service is not set up.";;
*) echo "Usage: ./service.sh on | off | restart | status"; exit 1;;
esac
