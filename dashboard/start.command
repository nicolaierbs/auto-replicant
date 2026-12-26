#!/bin/sh
# Öffnet den Control Room. Läuft der Dauerdienst nicht, startet ihn dieses Fenster; Fenster schließen beendet ihn dann.
cd "$(dirname "$0")/.." || exit 1
if curl -s -m 2 -H 'X-Leitstand: 1' http://127.0.0.1:4173/stand/status | grep -q leitstand; then open http://localhost:4173; exit 0; fi
command -v node >/dev/null || { echo "Node.js is missing."; exit 1; }
(sleep 1; open http://localhost:4173) &
exec node control.js dienst
