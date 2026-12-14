"""Print the browser matrix as JSON. Read repository-relative paths from stdin."""
import argparse
import json
import sys

VISUAL = ("visual-scenes", "visual-ui")
VFX = (
    "vfx-chengyaojin", "vfx-consistency", "vfx-consistency-viewports",
    "vfx-fanwang", "vfx-jingke-liguang",
)
ALL = (*VISUAL, "game", *VFX)

# Both visual shards contain cases previously selected for VFX and audio changes.
RULES = {
    "dist/vfx.js": (*VISUAL, "game", *VFX),
    "dist/audio.js": (*VISUAL, "game", *VFX),
    "dist/hud.js": (*VISUAL, "game"),
    "dist/hud.css": (*VISUAL, "game"),
    "dist/minimap.js": (*VISUAL, "game"),
    "dist/touch.js": (*VISUAL, "game"),
    "dist/controls.js": (*VISUAL, "game"),
    "dist/portraits.js": (*VISUAL, "game"),
    "tests/visual.test.mjs": VISUAL,
    **{f"tests/skill-{shard}.test.mjs": (shard,) for shard in VFX},
    **{f"tests/{name}.test.mjs": ("game",) for name in (
        "camera-shake", "character-base", "character-heroes24", "passive-detail",
        "sim", "tips-ripple-settings", "touch",
    )},
}


def affected(path):
    if path.startswith((".github/", "scripts/")) or path in (
        "tests/ci-shard.sh", "tests/browser-harness.mjs", "package.json",
    ):
        return ALL
    if path.endswith(".md") or path.startswith("docs/"):
        return ()
    if path.startswith("tests/visual-baseline/"):
        return VISUAL
    return RULES.get(path, ALL)


parser = argparse.ArgumentParser(description=__doc__)
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--full", action="store_true", help="select every browser shard")
mode.add_argument("-0", action="store_true", dest="nul", help="read git diff -z output")
args = parser.parse_args()
selected = set(ALL) if args.full else set()
if not args.full:
    paths = sys.stdin.buffer.read().split(b"\0" if args.nul else b"\n")
    for raw in paths:
        if raw:
            selected.update(affected(raw.decode("utf-8", "surrogateescape")))
print(json.dumps([shard for shard in ALL if shard in selected]))
