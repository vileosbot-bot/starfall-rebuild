#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
exec "${BLENDER_BIN:-blender}" -b --factory-startup --python-exit-code 1 \
  --python "$repo/scripts/blender/gen_map_r110.py" -- --no-preview
