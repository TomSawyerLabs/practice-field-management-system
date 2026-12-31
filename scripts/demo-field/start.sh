#!/bin/sh
# Inside the container: wire the network up, then start the radio, the robots,
# pFMS (for real: VLANs, NAT, packet capture) and the laptops. Logs are in
# /run/demo/*.log, pFMS's state in /data.
set -e
D=/app/scripts/demo-field
mkdir -p /run/demo /data
sh "$D/net.sh"

in_ns() { # namespace, log name, command…
  ns=$1 log=$2
  shift 2
  ip netns exec "$ns" "$@" >"/run/demo/$log.log" 2>&1 &
}
in_ns radio radio bun "$D/radio.ts"
sleep 1
for n in 1 2 3 4 5 6; do in_ns "rob$n" "rob$n" bun "$D/robot.ts" "$n"; done

cd /data
export TZ=America/Los_Angeles
export FILM_DIR=/film
bun "$D/seed.ts"
bun "$D/camera.ts" "$FILM_DIR/field.mp4" >/run/demo/camera.log 2>&1 &
WEBSOCKET_PORT=80 WEB_ROOT=/app/frontend/dist VLAN_INTERFACE=trunk0 MDNS_REFLECTOR=true \
  RADIO_RECONCILE_DEBOUNCE_MS=2000 LAN_URL=http://192.168.1.5/ \
  bun --no-env-file /app/src/index.ts >/run/demo/pfms.log 2>&1 &
sleep 3
for n in 1 2 3 4 5 6 7; do in_ns "lap$n" "lap$n" bun "$D/laptop.ts" "$n"; done
echo "demo field: up"
wait
