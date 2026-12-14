#!/bin/zsh
# Stops the API and dashboard started by demo-up.sh. Pass "db" to stop the local database too, "quiet" to say nothing.
cd "$(dirname "$0")/.."
quiet=0; [ "$1" = quiet ] && quiet=1
for name in api dashboard; do
  pidfile=".demo/$name.pid"
  if [ -f "$pidfile" ]; then
    pid=$(cat "$pidfile"); kill "$pid" 2>/dev/null && [ $quiet -eq 0 ] && print "Stopped $name ($pid)"
    # the dashboard runs under pnpm, which starts a child
    pkill -P "$pid" 2>/dev/null || true
    rm -f "$pidfile"
  fi
done
pkill -f "next start --port 3000" 2>/dev/null || true
if [ "$1" = db ]; then source ./dev-env.sh; (cd platform && pnpm db:stop >/dev/null 2>&1); print "Stopped the local database."; fi
exit 0
