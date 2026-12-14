#!/bin/zsh
# Starts everything a demo needs on this Mac and makes it reachable from a phone on the same Wi-Fi: the local database, the API
# and the dashboard, plus a freshly seeded demo gym. Local development only: the servers listen on the network without TLS.
#   scripts/demo-up.sh            start (and seed a new demo gym)
#   scripts/demo-down.sh          stop what this started
# Output (and the demo's sign-in details) is also saved in .demo/ (git-ignored).
set -e
cd "$(dirname "$0")/.."
source ./dev-env.sh
mkdir -p .demo

LAN="${GYMRELAY_LAN_IP:-$(ipconfig getifaddr en0 2>/dev/null || true)}"
if [ -z "$LAN" ]; then print -u2 "Could not find this Mac's Wi-Fi address. Set GYMRELAY_LAN_IP and run again."; exit 1; fi

if ! docker info >/dev/null 2>&1; then
  print "Starting Docker Desktop..."
  open -a Docker
  for i in {1..40}; do docker info >/dev/null 2>&1 && break || sleep 3; done
  docker info >/dev/null 2>&1 || { print -u2 "Docker did not start."; exit 1; }
fi

scripts/demo-down.sh quiet || true

print "Database and build..."
(cd platform && pnpm db:start >/dev/null 2>&1 && pnpm env:local >/dev/null && pnpm db:provision >/dev/null && pnpm build >/dev/null 2>&1)

print "Starting the API and the dashboard on $LAN..."
(cd platform/services/api && HOST=0.0.0.0 PUBLIC_APP_URL="http://$LAN:3000" nohup node --env-file=.env dist/server.js > ../../../.demo/api.log 2>&1 & echo $! > ../../../.demo/api.pid)
(cd platform/apps/dashboard && API_BASE_URL="http://127.0.0.1:8787" INSECURE_COOKIES=1 nohup pnpm exec next start --port 3000 --hostname 0.0.0.0 > ../../../.demo/dashboard.log 2>&1 & echo $! > ../../../.demo/dashboard.pid)
for i in {1..40}; do curl -sf "http://127.0.0.1:8787/v1/health/ready" >/dev/null 2>&1 && break || sleep 1; done
for i in {1..40}; do curl -sf -o /dev/null "http://127.0.0.1:3000/login" && break || sleep 1; done
curl -sf "http://127.0.0.1:8787/v1/health/ready" >/dev/null || { print -u2 "The API did not start; see .demo/api.log"; exit 1; }

print "Creating the demo gym..."
(cd platform && PUBLIC_APP_URL="http://$LAN:3000" pnpm demo:seed 2>/dev/null | sed -n '/^{/,$p') > .demo/demo.json
python3 - "$LAN" <<'PY'
import json, sys
lan = sys.argv[1]
d = json.load(open(".demo/demo.json"))
print(f"""
Demo is running.

  Dashboard (this Mac):   http://localhost:3000        (camera scanning needs this address, or https)
  Dashboard (network):    http://{lan}:3000
  API for the phone app:  http://{lan}:8787
  Email inbox (Mailpit):  {d['inbox']}

  Gym:        {d['gymName']}
  Owner:      {d['owner']}
  Reception:  {d['reception']}
  Password:   {d['password']}   (same for every demo account)

  Member invited and waiting to join the app: {d['memberToInvite']['name']} <{d['memberToInvite']['email']}>
    invitation link: {d['memberToInvite']['inviteLink']}
    app link:        {d['memberToInvite']['appLink']}
  Other members (no app yet): {', '.join(d['otherMembers'])}

Stop with: scripts/demo-down.sh
""")
PY
