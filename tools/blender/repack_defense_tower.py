#!/usr/bin/env python3

import base64
import hashlib
import json
import math
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "scripts" / "blender"))
from scene_accounting import read_scene_total

EXPORT = ROOT / "assets" / "exported"
DIST = ROOT / "dist"
TEMPLATE = Path(__file__).with_name("defense-tower-loader.js.in")
OUTPUT = DIST / "blender-assets-towers.js"

EXPECTED_TRIANGLES = 1536
MAX_TRIANGLES = 2500
MAX_PACKED_BYTES = 200000
MAX_PACK_FILE_BYTES = 512 * 1024
MAX_DETAIL_INSTANCES = 4
POTENTIAL_INSTANCES = 18
LOW_LOD_BASE_TRIANGLES = 394
LOW_LOD_MIN_GEM_TRIANGLES = 80
BASE_BUILDING_NET = -1068
SCENERY_BUDGET = 90000


def triples(values, label):
    if not isinstance(values, list) or len(values) % 3:
        raise ValueError(f"invalid {label} array")
    result = []
    for i in range(0, len(values), 3):
        vector = tuple(float(v) for v in values[i:i + 3])
        if not all(math.isfinite(v) for v in vector):
            raise ValueError(f"non-finite value in {label}")
        result.append(tuple(round(v * 10000) for v in vector))
    return result


def encode(data):
    positions = triples(data["positions"], "positions")
    normals = triples(data["normals"], "normals")
    colors = triples(data["colors"], "colors")
    indices = data["indices"]

    if not positions or len(positions) != len(normals):
        raise ValueError("positions/normals count mismatch")
    if len(positions) != len(colors):
        raise ValueError("positions/colors count mismatch")
    if not indices or len(indices) % 3:
        raise ValueError("invalid triangle indices")
    if any(not isinstance(i, int) or i < 0 or i >= len(positions) for i in indices):
        raise ValueError("index outside vertex range")

    points = list(dict.fromkeys(positions))
    directions = list(dict.fromkeys(normals))
    if max(len(points), len(directions), len(positions)) > 65535:
        raise ValueError("packed mesh exceeds uint16 vertex limits")

    point_index = {point: i for i, point in enumerate(points)}
    normal_index = {normal: i for i, normal in enumerate(directions)}
    blob = bytearray(struct.pack("<3H", len(points), len(directions), len(positions)))

    for point in points:
        blob.extend(struct.pack("<3i", *point))
    for normal in directions:
        blob.extend(struct.pack("<3h", *normal))
    for point, normal, color in zip(positions, normals, colors):
        if any(value < 0 or value > 65535 for value in color):
            raise ValueError("color outside uint16 range")
        blob.extend(struct.pack("<5H", point_index[point], normal_index[normal], *color))
    for index in indices:
        blob.extend(struct.pack("<H", index))

    return base64.b64encode(blob).decode("ascii")


def load_variant(team):
    json_path = EXPORT / f"defenseTower-{team}.json"
    manifest_path = EXPORT / f"defenseTower-{team}-manifest.json"
    raw = json_path.read_bytes()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    data = json.loads(raw)

    if hashlib.sha256(raw).hexdigest() != manifest["sha256"]:
        raise ValueError(f"{team} JSON SHA256 mismatch")
    if manifest["team"] != team:
        raise ValueError(f"{team} manifest team mismatch")

    triangles = len(data["indices"]) // 3
    if triangles != manifest["triangleCount"]:
        raise ValueError(f"{team} manifest triangle count mismatch")
    if triangles != EXPECTED_TRIANGLES:
        raise ValueError(
            f"{team} geometry changed: expected {EXPECTED_TRIANGLES}, got {triangles}; "
            "recalculate the agreed LOD budget before packing"
        )
    if triangles > MAX_TRIANGLES:
        raise ValueError(f"{team} exceeds per-asset triangle budget")

    bounds = manifest["boundsXYZ"]
    dimensions = bounds["dimensions"]
    if len(dimensions) != 3 or any(
        not math.isfinite(float(value)) or float(value) <= 0 for value in dimensions
    ):
        raise ValueError(f"{team} has invalid dimensions")

    encoded = encode(data)
    if len(encoded) > MAX_PACKED_BYTES:
        raise ValueError(f"{team} exceeds packed asset size limit")
    return data, manifest, encoded


def main():
    blue, blue_manifest, blue_encoded = load_variant("blue")
    red, red_manifest, red_encoded = load_variant("red")

    for field in ("positions", "normals", "indices"):
        if blue[field] != red[field]:
            raise ValueError(f"blue/red geometry mismatch: {field}")

    triangles = blue_manifest["triangleCount"]
    added = MAX_DETAIL_INSTANCES * triangles
    replaced = MAX_DETAIL_INSTANCES * (LOW_LOD_BASE_TRIANGLES + LOW_LOD_MIN_GEM_TRIANGLES)
    net_delta = added - replaced
    base_combined = read_scene_total(DIST / "blender-assets.js")
    combined_total = base_combined + net_delta
    headroom = SCENERY_BUDGET - combined_total

    if headroom <= 0:
        raise ValueError(f"defense tower requires positive scene headroom: {headroom} triangles")

    accounting = {
        "potentialInstances": POTENTIAL_INSTANCES,
        "potentialInstancesByTeam": {"blue": 9, "red": 9},
        "maxConcurrentInstances": MAX_DETAIL_INSTANCES,
        "trianglesPerInstance": triangles,
        "instanceTriangles": added,
        "replacedTrianglesWorstCase": replaced,
        "netInstanceDelta": net_delta,
        "baseBuildingNet": BASE_BUILDING_NET,
        "baseCombinedSceneTriangles": base_combined,
        "combinedSceneTriangles": combined_total,
        "sceneBudget": SCENERY_BUDGET,
        "sceneHeadroom": headroom,
    }

    packed = {
        "defenseTowerBlue": blue_encoded,
        "defenseTowerRed": red_encoded,
    }
    metadata = {
        "blue": {
            "team": "blue",
            "triangles": triangles,
            "triangleBudget": MAX_TRIANGLES,
            "boundsXYZ": blue_manifest["boundsXYZ"],
            "dimensionsXYZ": blue_manifest["boundsXYZ"]["dimensions"],
            "exportBytes": blue_manifest["exportBytes"],
            "packedBytes": len(blue_encoded),
            "sha256": blue_manifest["sha256"],
        },
        "red": {
            "team": "red",
            "triangles": triangles,
            "triangleBudget": MAX_TRIANGLES,
            "boundsXYZ": red_manifest["boundsXYZ"],
            "dimensionsXYZ": red_manifest["boundsXYZ"]["dimensions"],
            "exportBytes": red_manifest["exportBytes"],
            "packedBytes": len(red_encoded),
            "sha256": red_manifest["sha256"],
        },
        "accounting": accounting,
    }

    template = TEMPLATE.read_text(encoding="utf-8")
    if "__PACKED__" not in template or "__METADATA__" not in template:
        raise ValueError("extension loader template placeholders missing")
    output = template.replace(
        "__PACKED__", json.dumps(packed, separators=(",", ":"))
    ).replace(
        "__METADATA__", json.dumps(metadata, separators=(",", ":"))
    )
    encoded_output = output.encode("utf-8")
    if len(encoded_output) > MAX_PACK_FILE_BYTES:
        raise ValueError("defense tower extension exceeds 512 KiB")

    DIST.mkdir(parents=True, exist_ok=True)
    temporary = OUTPUT.with_suffix(".js.tmp")
    temporary.write_bytes(encoded_output)
    temporary.replace(OUTPUT)

    print(
        f"defenseTower: {triangles} triangles/instance, "
        f"high LOD {MAX_DETAIL_INSTANCES}, net +{net_delta}, "
        f"scene {combined_total}/{SCENERY_BUDGET}, headroom {headroom}, "
        f"extension {len(encoded_output)} bytes"
    )


if __name__ == "__main__":
    main()
