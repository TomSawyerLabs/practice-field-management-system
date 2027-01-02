#!/bin/sh
# Take pictures of pFMS running a field of fake robots (Linux with Docker):
#
#   scripts/demo-field/run.sh <output folder> [scene…]
#
# Every scene in screenshots.ts gets a demo field of its own, side by side. So
# do those in problems.ts, as problems-new, problems-links, and so on.
# The fields have no network but their own, so they can't reach a real one.
# KEEP=1 leaves them running; BUILD_FLAGS go to `docker build`.
set -e
here=$(cd "$(dirname "$0")" && pwd)
[ -n "$1" ] || { echo "usage: $0 <output folder> [scene…]" >&2; exit 1; }
mkdir -p "$1"
out=$(cd "$1" && pwd)
shift
[ $# -gt 0 ] || set -- practice queue match

docker build -q -t pfms-demo $BUILD_FLAGS -f "$here/Dockerfile" "$here/../.."

# Late afternoon, whatever the time here: by then the made-up day has matches
# in it. (Etc/GMT-7 is seven hours ahead of UTC.)
ahead=$((16 - $(date -u +%-H)))
[ $ahead -le 14 ] || ahead=$((ahead - 24))
if [ $ahead -ge 0 ]; then tz=Etc/GMT-$ahead; else tz=Etc/GMT+$((-ahead)); fi

shoot() {
  field=pfms-demo-$1
  docker rm -f "$field" >/dev/null 2>&1 || true
  # Its own VLANs, routes and packet capture need the capabilities.
  docker run -d --name "$field" --network none -e TZ="$tz" \
    --cap-add NET_ADMIN --cap-add NET_RAW --cap-add SYS_ADMIN \
    --security-opt apparmor=unconfined --security-opt seccomp=unconfined \
    -v "$out:/out" pfms-demo sh /app/scripts/demo-field/start.sh >/dev/null
  until docker logs "$field" 2>&1 | grep -q 'demo field: up'; do sleep 1; done
  case "$1" in
    problems-*) script="problems.ts ${1#problems-}" ;;
    *) script="screenshots.ts $1" ;;
  esac
  # shellcheck disable=SC2086 # the script and its argument
  docker exec "$field" node /app/scripts/demo-field/$script 2>&1 | sed -u "s/^/$1: /"
  [ -n "$KEEP" ] || docker rm -f "$field" >/dev/null
}
for scene in "$@"; do shoot "$scene" & done
wait
