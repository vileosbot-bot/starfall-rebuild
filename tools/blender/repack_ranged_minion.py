#!/usr/bin/env python3
"""Pack ranged minions into the shared extra bundle.

Run python3 tools/blender/repack_ranged_minion.py with the sandbox exports in
dist/, or pass --assets and --manifest for local gen_ranged_minion.py outputs.
"""

import argparse
import json
import math
from pathlib import Path

from repack_melee_minion import (
    ASSET_HEIGHT, DEFAULT_OUTPUT, DEFAULT_TEMPLATE, MAX_ENCODED_BYTES_PER_ASSET,
    MAX_TRIANGLES_PER_VARIANT, bounds, encode, read_existing_bundle, validate_mesh,
)

WORLD_HEIGHT = 2.56 * 0.79
PROCEDURAL_TRIANGLES = 770
SOURCES = {"blue": "rangedMinion", "red": "rangedMinionRed"}


def flat_mesh(data):
    """Split corners so adjacent faces can have independent normals."""
    result = {key: [] for key in ("positions", "colors", "normals", "indices")}
    indices = data["indices"]
    for i in range(0, len(indices), 3):
        offsets = [3 * index for index in indices[i:i + 3]]
        a, b, c = [data["positions"][j:j + 3] for j in offsets]
        x, y, z = (q - p for p, q in zip(a, b))
        u, v, w = (q - p for p, q in zip(a, c))
        normal = (y*w - z*v, z*u - x*w, x*v - y*u)
        length = math.hypot(*normal)
        if not length:
            raise ValueError(f"Degenerate triangle {i // 3}")
        for j in offsets:
            for field in ("positions", "colors"):
                result[field].extend(data[field][j:j + 3])
            result["normals"].extend(n / length for n in normal)
            result["indices"].append(len(result["indices"]))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=DEFAULT_OUTPUT.with_name("ranged-minion-assets.json"))
    parser.add_argument("--manifest", type=Path, default=DEFAULT_OUTPUT.with_name("ranged-minion-manifest.json"))
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--template", type=Path, default=DEFAULT_TEMPLATE)
    args = parser.parse_args()
    assets = json.loads(args.assets.read_text(encoding="utf8"))
    manifest = json.loads(args.manifest.read_text(encoding="utf8"))
    if set(assets) != set(SOURCES.values()):
        raise ValueError("Expected rangedMinion and rangedMinionRed")
    coords = manifest["coordinateSystem"]
    if coords["runtime"] != "Y-up" or coords["facing"] != "+Z" or manifest["heightMeters"] != ASSET_HEIGHT:
        raise ValueError("Expected 1.6 m, Y-up, +Z facing")
    wave = manifest.get("oneWaveInstances", 6)
    instances = manifest.get("instances", 12)
    if not (type(wave) is int and type(instances) is int and 1 <= wave <= instances):
        raise ValueError("Invalid wave instance counts")

    packed, metadata = read_existing_bundle(args.output)
    blue = assets["rangedMinion"]
    for team, source in SOURCES.items():
        name = "rangedMinion" + team.title()
        data = assets[source]
        # Blender 4.0.2 sandbox exports may have only zero loop normals.
        # Validate source arrays and indices before expanding indexed corners.
        rebuild = len(data["normals"]) == len(data["positions"]) and all(n == 0 for n in data["normals"])
        source_data = data
        if rebuild:
            source_data = dict(data, normals=[0, 1, 0] * (len(data["normals"]) // 3))
        triangles, vertices = validate_mesh(source_data, name)
        variant = manifest["variants"][team]
        if variant["triangles"] != triangles or variant["exportedVertices"] != vertices:
            raise ValueError(f"{team} counts differ from manifest")
        if team == "red":
            if any(data[k] != blue[k] for k in ("positions", "normals", "indices")) or data["colors"] == blue["colors"]:
                raise ValueError("Team variants must differ only in vertex colors")
        if rebuild:
            data = flat_mesh(data)
            validate_mesh(data, name)
        box, dimensions = bounds(data)
        if abs(box["min"][1]) > .001 or abs(dimensions[1] - ASSET_HEIGHT) > .001:
            raise ValueError("Expected Y bounds from 0 to 1.6 m")
        if any(abs(box["min"][i] + box["max"][i]) > .002 for i in (0, 2)):
            raise ValueError("Expected centered X/Z footprint")
        encoded = encode(data)
        if len(encoded) > MAX_ENCODED_BYTES_PER_ASSET:
            raise ValueError(f"{name} exceeds {MAX_ENCODED_BYTES_PER_ASSET} encoded bytes")
        packed[name] = encoded
        metadata[name] = {
            "seed": manifest["seed"], "category": "minion", "budget": MAX_TRIANGLES_PER_VARIANT,
            "replacementMode": "replace_wired", "instances": instances,
            "replacedTrianglesPerInstance": PROCEDURAL_TRIANGLES,
            "replacedTriangles": PROCEDURAL_TRIANGLES * instances,
            "triangles": triangles, "instanceTriangles": triangles * instances,
            "netInstanceDelta": (triangles - PROCEDURAL_TRIANGLES) * instances,
            "exportBytes": len(encoded), "team": team, "exclusiveVariantGroup": "rangedMinionTeam",
            "sourceKey": source, "assetVariant": name, "heightMeters": ASSET_HEIGHT,
            "worldHeightMeters": round(WORLD_HEIGHT, 4), "worldScale": round(WORLD_HEIGHT / ASSET_HEIGHT, 7),
            "oneWaveInstances": wave, "oneWaveTriangles": triangles * wave,
            "twoWaveInstances": instances, "twoWaveTriangles": triangles * instances,
            "boundsXYZ": box, "dimensionsXYZ": dimensions, "vertexColors": True, "textures": 0,
        }
        print(f"{name}: {triangles} triangles, {len(encoded)} encoded bytes")

    template = args.template.read_text(encoding="utf8")
    if "__ASSETS__" not in template or "__METADATA__" not in template:
        raise ValueError("Missing extra loader placeholders")
    output = template.replace("repack_melee_minion.py", "repack_ranged_minion.py")
    output = output.replace("__ASSETS__", json.dumps(packed, separators=(",", ":"), allow_nan=False))
    output = output.replace("__METADATA__", json.dumps(metadata, separators=(",", ":"), allow_nan=False))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(output, encoding="utf8")


if __name__ == "__main__":
    main()
