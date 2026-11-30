#!/bin/bash
# Double-click to open MathTube. It serves this folder at http://localhost:8711
# (YouTube's player needs a web address; it won't play from a file:// page).
# Close this window, or press Ctrl+C, to stop.
cd "$(dirname "$0")" || exit 1
PY=$(command -v python3 || command -v python)
if [ -z "$PY" ]; then echo "Python 3 is needed. Install it from https://www.python.org/downloads/ and try again."; read -r; exit 1; fi
URL="http://localhost:8711/"
( sleep 1; open "$URL" 2>/dev/null || xdg-open "$URL" 2>/dev/null ) &
echo "MathTube is running at $URL  (Ctrl+C to stop)"
exec "$PY" -m http.server 8711 --bind 127.0.0.1
