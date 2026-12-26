#!/bin/sh
# Control Room als Hintergrunddienst dieses Macs: startet beim Anmelden und nach einem Absturz von selbst.
# Aufruf: ./dauerdienst.sh an | aus | neu | status
NAME=local.control-room
DATEI="$HOME/Library/LaunchAgents/$NAME.plist"
ORT="$(cd "$(dirname "$0")" && pwd)"
ZIEL="gui/$(id -u)"
case "$1" in
an)
  NODE="$(command -v node)" || { echo "Node.js is missing."; exit 1; }
  mkdir -p "$HOME/Library/LaunchAgents" "$ORT/stand"
  cat > "$DATEI" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$NAME</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$ORT/stand.js</string><string>dienst</string></array>
  <key>WorkingDirectory</key><string>$ORT</string>
  <key>EnvironmentVariables</key><dict><key>LEITSTAND_WACH</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>StandardOutPath</key><string>$ORT/stand/dienst.log</string>
  <key>StandardErrorPath</key><string>$ORT/stand/dienst.log</string>
</dict></plist>
EOF
  launchctl bootout "$ZIEL/$NAME" 2>/dev/null
  launchctl bootstrap "$ZIEL" "$DATEI" && echo "Control Room runs in the background: http://localhost:4173";;
aus)
  launchctl bootout "$ZIEL/$NAME" 2>/dev/null; rm -f "$DATEI"; echo "Background service removed.";;
neu)
  launchctl kickstart -k "$ZIEL/$NAME" && echo "Control Room restarted.";;
status)
  launchctl print "$ZIEL/$NAME" 2>/dev/null | grep -E "^\t(state|pid|last exit code)" || echo "The background service is not set up.";;
*) echo "Usage: ./dauerdienst.sh an | aus | neu | status"; exit 1;;
esac
