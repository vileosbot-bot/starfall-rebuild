"""Synchronize the tower pack's derived budget without touching either mesh."""
import json
import re

TOWER_META = re.compile(r"^  const metadata = (\{.*\});$", re.MULTILINE)
SCENERY = re.compile(r"^  const LEGACY_SCENERY = Object\.freeze\(\{\n(.*?)^  \}\);$", re.MULTILINE | re.DOTALL)


def read_scene_total(catalog):
    """Read the generated main catalog's budget for the standalone tower repacker."""
    m = SCENERY.search(catalog.read_text(encoding="utf8"))
    if not m:
        raise ValueError("Missing generated map accounting; run the map Blender build first")
    datum = re.search(r"\btotalWithBuildingNetDelta: (\d+),", m.group(1))
    if not datum:
        raise ValueError("Missing generated scene total including building replacements")
    return int(datum.group(1))


def synchronize_tower(text, scene_total):
    """Return a fully checked replacement string; preserve tower geometry bytes."""
    matches = list(TOWER_META.finditer(text))
    if len(matches) != 1:
        raise ValueError("Expected exactly one packed defense tower metadata record")
    m = matches[0]
    meta = json.loads(m.group(1))
    account = meta["accounting"]
    net = account["netInstanceDelta"]
    budget = account["sceneBudget"]
    if type(scene_total) is not int or scene_total <= 0 or type(net) is not int or net < 0 or budget != 90000:
        raise ValueError("Invalid defense tower scene accounting")
    combined = scene_total + net
    if combined >= budget:
        raise ValueError(f"Defense tower budget requires headroom below {budget}: {combined}")
    account["baseCombinedSceneTriangles"] = scene_total
    account["combinedSceneTriangles"] = combined
    account["sceneHeadroom"] = budget - combined
    replacement = json.dumps(meta, separators=(",", ":"), allow_nan=False)
    return text[:m.start(1)] + replacement + text[m.end(1):]
