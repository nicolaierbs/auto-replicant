#!/bin/sh
# Opens the Control Room. If the background service is not running, this window starts it; closing the window then ends it.
cd "$(dirname "$0")/.." || exit 1
if curl -s -m 2 -H 'X-Control-Room: 1' http://127.0.0.1:4173/state/status | grep -q control-room; then open http://localhost:4173; exit 0; fi
command -v node >/dev/null || { echo "Node.js is missing."; exit 1; }
(sleep 1; open http://localhost:4173) &
exec node control.js serve
