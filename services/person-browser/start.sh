#!/bin/sh
# A screen nobody sees, for a Chromium that is a real one and not a headless.
set -e
rm -f /tmp/.X9-lock
Xvfb :9 -screen 0 1920x1440x24 -nolisten tcp >/dev/null 2>&1 &
export DISPLAY=:9
for i in $(seq 50); do [ -e /tmp/.X11-unix/X9 ] && break; sleep 0.1; done
exec node services/person-browser/server.mjs
