# Map asset build

`BLENDER_BIN=/path/to/blender npm run build:blender` and
`BLENDER_BIN=/path/to/blender sh scripts/build-blender.sh` are the same
headless entrypoint (Blender 4.5.0 verified). A successful build writes
`dist/blender-assets.js` atomically after asset and budget checks.

`jungleWall-r177.json` is the canonical packed export for the eighth piece,
preserved from the released `19a98728cf237578bb4e3f93b315ac7e899c77d4`
`dist/blender-assets.js` payload. The other seven meshes are regenerated.
The current standalone `tools/blender/gen_jungle_wall.py` authoring script
does not reproduce the released 116-triangle mesh; running it silently would
change the shape and invalidate the accounting. The checked-in wall payload
is a required build input, not a fallback read of the output being rebuilt.
Its SHA-256 is over the decoded packed bytes; indices, attributes and triangle
accounting are checked before writing. Runtime loader validation remains intact.

The two r353 props are authored in `props_r353.py`, using the historical
seeds (tree 11005, rock 11004) and shipped local AABBs. The builder retains
one indexed color mesh per prop; placements and wind stay in the renderer.
To refresh only their checked-in previews and shared manifest accounting:

```sh
"${BLENDER_BIN:-blender}" -b -t 4 --factory-startup --python-exit-code 1 \
  --python scripts/blender/gen_map_r110.py -- --props-preview
```

The preview mode refreshes other manifest receipts' shared accounting without
rendering their PNGs. Packing without previews keeps the original standalone
build contract (no preview directory creation). If the repository's tower
pack already exists, the canonical build also validates and synchronizes its
derived totals before writing, without modifying its blue/red mesh payloads.
The standalone tower repacker reads the same generated map accounting now.
