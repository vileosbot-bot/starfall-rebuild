#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
BLENDER_BIN=${BLENDER_BIN:-blender}

for team in blue red; do
  "$BLENDER_BIN" -b --factory-startup --python-exit-code 1 \
    --python "$ROOT/tools/blender/gen_defense_tower.py" \
    -- --team "$team" --no-preview
done

python3 "$ROOT/tools/blender/repack_defense_tower.py"
