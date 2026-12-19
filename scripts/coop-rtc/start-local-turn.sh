#!/usr/bin/env bash
# Test fixture only. Run in the same execution namespace as Chromium.
# TURN_SERVER can point to an unpacked coturn binary; set LD_LIBRARY_PATH
# to that distribution's matching libs when it is not installed system-wide.
set -euo pipefail
port=${1:-34832}
min=${2:-53045}
max=${3:-53070}
for p in "$port" "$min" "$max"; do
  [[ "$p" =~ ^[0-9]{4,5}$ ]] && ((10#$p >= 1024 && 10#$p <= 65535)) || {
    echo 'Fixture ports must be unprivileged TCP/UDP ports.' >&2; exit 2;
  }
done
((10#$max > 10#$min)) || { echo 'Invalid fixture relay range.' >&2; exit 2; }
d=$(mktemp -d "${TMPDIR:-/tmp}/starfall-turn.XXXXXX")
cleanup() { if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf -- "$d"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Deliberate loopback allowance. Do not reuse for a public/production relay.
"${TURN_SERVER:-turnserver}" -n --listening-ip=127.0.0.1 --relay-ip=127.0.0.1 \
  --listening-port="$port" --min-port="$min" --max-port="$max" \
  --allow-loopback-peers --denied-peer-ip=0.0.0.0-255.255.255.255 --allowed-peer-ip=127.0.0.1 --no-multicast-peers --realm=starfall-loopback.local --lt-cred-mech \
  --user=starfall-fixture:dot-local-test-only --no-tls --no-dtls --no-cli \
  --no-tcp-relay --relay-threads=1 --userdb="$d/db.sqlite" --pidfile="$d/pid" --log-file=stdout -v &
pid=$!
wait "$pid"
