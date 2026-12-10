#!/usr/bin/env bash
# Copy staging source to the radar's own folder and restart the radar only.
set -euo pipefail
FROM="${RAIL_CORE_DEV:-/home/darwin/rail-core-dev}"
TO="${RAIL_CORE_RADAR_DEV:-/home/darwin/rail-core-radar-dev}"

if [[ ! -f "$FROM/src/radar-server.js" ]]; then
  echo "missing $FROM/src/radar-server.js" >&2
  exit 1
fi

rsync -a "$FROM/src/" "$TO/src/"
cp "$FROM/package.json" "$TO/package.json"
chown -R darwin:darwin "$TO/src" "$TO/package.json"
systemctl restart rail-core-radar-dev
systemctl --no-pager --full status rail-core-radar-dev | head -n 12
