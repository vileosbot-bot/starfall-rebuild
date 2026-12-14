#!/usr/bin/env python3
"""Pack generated melee-minion JSON into the shared Blender extra-asset bundle.

Run after tools/blender/gen_melee_minion.py:
    python3 tools/blender/repack_melee_minion.py

The output is dist/blender-assets-extra.js. Existing extra assets in that file
are preserved; the two melee-minion keys are replaced deterministically.
"""

import argparse
import base64
import json
import math
import re
import struct
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DEFAULT_ASSETS = ROOT / "dist" / "melee-minion-assets.json"
DEFAULT_MANIFEST = ROOT / "dist" / "melee-minion-manifest.json"
DEFAULT_OUTPUT = ROOT / "dist" / "blender-assets-extra.js"
DEFAULT_TEMPLATE = HERE / "loader-extra.js.in"
MAX_TRIANGLES_PER_VARIANT = 750
MAX_ENCODED_BYTES_PER_ASSET = 200000
PROCEDURAL_MELEE_TRIANGLES = 732
PROCEDURAL_MELEE_WORLD_HEIGHT = 2.15 * 0.806
ASSET_HEIGHT = 1.6


def triples(values, label):
    if len(values) % 3:
        raise ValueError(f"{label} component count is not divisible by three")
    return [tuple(int(round(float(values[i + j]) * 10000)) for j in range(3))
            for i in range(0, len(values), 3)]


def validate_mesh(data, label):
    if not isinstance(data, dict):
        raise TypeError(f"{label} must be an object")
    positions = data.get("positions")
    normals = data.get("normals")
    colors = data.get("colors")
    indices = data.get("indices")
    if not all(isinstance(values, list) for values in (positions, normals, colors, indices)):
        raise TypeError(f"{label} requires positions, normals, colors and indices arrays")
    if not positions or len(positions) % 3 or len(normals) != len(positions) or len(colors) != len(positions):
        raise ValueError(f"{label} has mismatched XYZ, normal and RGB arrays")
    if not indices or len(indices) % 3:
        raise ValueError(f"{label} has an invalid triangle index array")
    if any(not isinstance(value, (int, float)) or not math.isfinite(value) for value in positions + normals + colors):
        raise ValueError(f"{label} contains a non-finite attribute")
    if any(value < 0 or value > 1 for value in colors):
        raise ValueError(f"{label} has a color outside [0, 1]")
    for i in range(0, len(normals), 3):
        length = math.sqrt(sum(float(normals[i + j]) ** 2 for j in range(3)))
        if not math.isfinite(length) or abs(length - 1.0) >= 0.001:
            raise ValueError(f"{label} has a non-unit normal at vertex {i // 3}")
    vertex_count = len(positions) // 3
    if any(not isinstance(index, int) or isinstance(index, bool) or index < 0 or index >= vertex_count for index in indices):
        raise ValueError(f"{label} has an invalid vertex index")
    triangles = len(indices) // 3
    if triangles > MAX_TRIANGLES_PER_VARIANT:
        raise ValueError(f"{label} has {triangles} triangles; limit is {MAX_TRIANGLES_PER_VARIANT}")
    return triangles, vertex_count


def encode(data):
    positions = triples(data["positions"], "positions")
    normals = triples(data["normals"], "normals")
    colors = triples(data["colors"], "colors")
    points = list(dict.fromkeys(positions))
    directions = list(dict.fromkeys(normals))
    if max(len(points), len(directions), len(positions)) > 65535:
        raise ValueError("Packed mesh exceeds 16-bit vertex tables")
    point_ids = {point: index for index, point in enumerate(points)}
    normal_ids = {normal: index for index, normal in enumerate(directions)}
    if any(any(value < -2147483648 or value > 2147483647 for value in point) for point in points):
        raise ValueError("Position exceeds packed int32 range")
    if any(any(value < -32768 or value > 32767 for value in normal) for normal in directions):
        raise ValueError("Normal exceeds packed int16 range")
    if any(any(value < 0 or value > 10000 for value in color) for color in colors):
        raise ValueError("Color exceeds packed uint16 range")

    blob = bytearray(struct.pack("<3H", len(points), len(directions), len(positions)))
    for point in points:
        blob.extend(struct.pack("<3i", *point))
    for normal in directions:
        blob.extend(struct.pack("<3h", *normal))
    for point, normal, color in zip(positions, normals, colors):
        blob.extend(struct.pack("<5H", point_ids[point], normal_ids[normal], *color))
    for index in data["indices"]:
        if index > 65535:
            raise ValueError("Index exceeds packed uint16 range")
        blob.extend(struct.pack("<H", index))
    return base64.b64encode(blob).decode("ascii")


def bounds(data):
    axes = [[float(data["positions"][i]) for i in range(axis, len(data["positions"]), 3)] for axis in range(3)]
    minimum = [round(min(axis), 4) for axis in axes]
    maximum = [round(max(axis), 4) for axis in axes]
    dimensions = [round(maximum[i] - minimum[i], 4) for i in range(3)]
    return {"min": minimum, "max": maximum}, dimensions


def read_existing_bundle(path):
    if not path.exists():
        return {}, {}
    source = path.read_text(encoding="utf8")
    packed_match = re.search(r"^\s*const packed = (.+);$", source, re.MULTILINE)
    metadata_match = re.search(r"^\s*const metadata = (.+);$", source, re.MULTILINE)
    if not packed_match or not metadata_match:
        raise ValueError(f"Existing extra bundle is not merge-compatible: {path}")
    packed = json.loads(packed_match.group(1))
    metadata = json.loads(metadata_match.group(1))
    if not isinstance(packed, dict) or not isinstance(metadata, dict) or set(packed) != set(metadata):
        raise ValueError("Existing extra bundle has mismatched packed and metadata keys")
    return packed, metadata


def build_metadata(name, team, source_key, triangles, encoded, mesh_data, seed,
                   instances, one_wave_instances, replaced_per_instance):
    replaced_total = replaced_per_instance * instances
    instance_triangles = triangles * instances
    one_wave_triangles = triangles * one_wave_instances
    box, dimensions = bounds(mesh_data)
    return {
        "seed": seed,
        "category": "minion",
        "budget": MAX_TRIANGLES_PER_VARIANT,
        "replacementMode": "replace_wired",
        "instances": instances,
        "replacedTrianglesPerInstance": replaced_per_instance,
        "replacedTriangles": replaced_total,
        "triangles": triangles,
        "instanceTriangles": instance_triangles,
        "netInstanceDelta": instance_triangles - replaced_total,
        "exportBytes": len(encoded),
        "team": team,
        "exclusiveVariantGroup": "meleeMinionTeam",
        "sourceKey": source_key,
        "assetVariant": name,
        "heightMeters": ASSET_HEIGHT,
        "worldHeightMeters": round(PROCEDURAL_MELEE_WORLD_HEIGHT, 4),
        "worldScale": round(PROCEDURAL_MELEE_WORLD_HEIGHT / ASSET_HEIGHT, 7),
        "oneWaveInstances": one_wave_instances,
        "oneWaveTriangles": one_wave_triangles,
        "twoWaveInstances": instances,
        "twoWaveTriangles": instance_triangles,
        "boundsXYZ": box,
        "dimensionsXYZ": dimensions,
        "vertexColors": True,
        "textures": 0,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=DEFAULT_ASSETS)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--template", type=Path, default=DEFAULT_TEMPLATE)
    parser.add_argument("--instances", type=int, default=36)
    parser.add_argument("--one-wave-instances", type=int, default=18)
    parser.add_argument("--replaced-triangles-per-instance", type=int, default=PROCEDURAL_MELEE_TRIANGLES)
    args = parser.parse_args()

    if args.instances < 1 or args.one_wave_instances < 1 or args.one_wave_instances > args.instances:
        raise ValueError("Expected 1 <= one-wave instances <= total instances")
    if args.replaced_triangles_per_instance < 1:
        raise ValueError("Replacement baseline must be a positive triangle count")
    if not args.template.is_file():
        raise FileNotFoundError(f"Missing extra loader template: {args.template}")
    assets = json.loads(args.assets.read_text(encoding="utf8"))
    manifest = json.loads(args.manifest.read_text(encoding="utf8"))
    if set(assets) != {"meleeMinion", "meleeMinionRed"}:
        raise ValueError("Expected exactly meleeMinion and meleeMinionRed in the source JSON")
    if manifest.get("coordinateSystem", {}).get("runtime") != "Y-up" or manifest.get("coordinateSystem", {}).get("facing") != "+Z":
        raise ValueError("Expected Y-up runtime coordinates and +Z facing")
    if abs(float(manifest.get("heightMeters", 0)) - ASSET_HEIGHT) > 0.001:
        raise ValueError("Expected a 1.6 m source asset")

    blue, red = assets["meleeMinion"], assets["meleeMinionRed"]
    blue_triangles, blue_vertices = validate_mesh(blue, "meleeMinionBlue")
    red_triangles, red_vertices = validate_mesh(red, "meleeMinionRed")
    if blue_triangles != red_triangles:
        raise ValueError("Blue and red variants must have equal triangle counts")
    for team, triangles, vertices in (("blue", blue_triangles, blue_vertices), ("red", red_triangles, red_vertices)):
        source_variant = manifest.get("variants", {}).get(team, {})
        if source_variant.get("triangles") != triangles or source_variant.get("exportedVertices") != vertices:
            raise ValueError(f"{team} manifest counts do not match exported mesh")
    for field in ("positions", "normals", "indices"):
        if blue[field] != red[field]:
            raise ValueError(f"Team variants differ in non-color geometry: {field}")
    if blue["colors"] == red["colors"]:
        raise ValueError("Team variants must have distinct baked vertex colors")
    min_y = min(blue["positions"][1::3])
    max_y = max(blue["positions"][1::3])
    if abs(min_y) > 0.001 or abs((max_y - min_y) - ASSET_HEIGHT) > 0.001:
        raise ValueError("Expected runtime Y bounds from 0 to 1.6 m")
    min_x, max_x = min(blue["positions"][0::3]), max(blue["positions"][0::3])
    min_z, max_z = min(blue["positions"][2::3]), max(blue["positions"][2::3])
    if abs((min_x + max_x) * 0.5) > 0.001 or abs((min_z + max_z) * 0.5) > 0.001:
        raise ValueError("Expected the asset footprint to be centered on X/Z origin")

    variants = (
        ("meleeMinionBlue", "blue", "meleeMinion", blue, blue_triangles, blue_vertices),
        ("meleeMinionRed", "red", "meleeMinionRed", red, red_triangles, red_vertices),
    )
    new_packed, new_metadata = {}, {}
    variant_ledger = {}
    for name, team, source_key, mesh_data, triangles, vertices in variants:
        encoded = encode(mesh_data)
        if len(encoded) > MAX_ENCODED_BYTES_PER_ASSET:
            raise ValueError(f"{name} encoded payload is {len(encoded)} bytes; limit is {MAX_ENCODED_BYTES_PER_ASSET}")
        new_packed[name] = encoded
        new_metadata[name] = build_metadata(
            name, team, source_key, triangles, encoded, mesh_data,
            int(manifest.get("seed", 176)), args.instances, args.one_wave_instances,
            args.replaced_triangles_per_instance,
        )
        variant_ledger[team] = {
            "key": name,
            "triangles": triangles,
            "exportedVertices": vertices,
            "packedBytes": len(encoded),
            "oneWaveSceneTriangles": triangles * args.one_wave_instances,
            "twoWaveSceneTriangles": triangles * args.instances,
            "replacedTriangles": args.replaced_triangles_per_instance * args.instances,
            "netInstanceDelta": triangles * args.instances - args.replaced_triangles_per_instance * args.instances,
        }

    old_packed, old_metadata = read_existing_bundle(args.output)
    old_packed.update(new_packed)
    old_metadata.update(new_metadata)
    if set(old_packed) != set(old_metadata):
        raise ValueError("Merged extra bundle packed and metadata keys differ")
    template = args.template.read_text(encoding="utf8")
    if "__ASSETS__" not in template or "__METADATA__" not in template:
        raise ValueError("Extra loader template requires __ASSETS__ and __METADATA__ placeholders")
    output = template.replace("__ASSETS__", json.dumps(old_packed, separators=(",", ":"), allow_nan=False))
    output = output.replace("__METADATA__", json.dumps(old_metadata, separators=(",", ":"), allow_nan=False))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(output, encoding="utf8")

    manifest["replacementMode"] = "replace_wired"
    manifest["replacedTrianglesPerInstance"] = args.replaced_triangles_per_instance
    manifest["replacedTriangles"] = args.replaced_triangles_per_instance * args.instances
    manifest["trianglesPerInstance"] = blue_triangles
    manifest["instanceTriangles"] = blue_triangles * args.instances
    manifest["oneWaveSceneTriangles"] = blue_triangles * args.one_wave_instances
    manifest["sceneTrianglesAtInstanceBudget"] = blue_triangles * args.instances
    manifest["netInstanceDelta"] = blue_triangles * args.instances - args.replaced_triangles_per_instance * args.instances
    manifest["pendingRender3dWire"] = False
    manifest["packedOutput"] = args.output.name
    manifest["packedExportBytes"] = sum(len(value) for value in new_packed.values())
    manifest["packedAssets"] = list(new_packed)
    for team in ("blue", "red"):
        manifest.setdefault("variants", {}).setdefault(team, {}).update(variant_ledger[team])
    manifest["instanceAccounting"] = {
        "assumption": "3 lanes x 3 melee minions per side x 2 sides per wave",
        "oneWaveInstances": args.one_wave_instances,
        "oneWaveSceneTriangles": blue_triangles * args.one_wave_instances,
        "twoOverlappingWavesInstances": args.instances,
        "twoOverlappingWavesSceneTriangles": blue_triangles * args.instances,
        "proceduralTrianglesPerInstance": args.replaced_triangles_per_instance,
        "proceduralTrianglesAtInstanceBudget": args.replaced_triangles_per_instance * args.instances,
        "formula": "assetTrianglesPerInstance x activeInstances; blue/red are mutually exclusive",
    }
    manifest["replacementAccountingNote"] = (
        "Procedural melee baseline is 732 triangles per instance on main 8513fd7; "
        "the packed asset triangle count is measured from the generated JSON."
    )
    args.manifest.write_text(json.dumps(manifest, indent=2, allow_nan=False) + "\n", encoding="utf8")

    print("packed melee minion variants:", blue_triangles, "triangles each")
    print("one-wave triangles:", blue_triangles * args.one_wave_instances)
    print("two-wave triangles:", blue_triangles * args.instances)
    print("procedural triangles removed:", args.replaced_triangles_per_instance * args.instances)
    print("net instance delta:", blue_triangles * args.instances - args.replaced_triangles_per_instance * args.instances)
    print("new minion payload bytes:", sum(len(value) for value in new_packed.values()))
    print("wrote:", args.output)
    print("updated:", args.manifest)


if __name__ == "__main__":
    main()
