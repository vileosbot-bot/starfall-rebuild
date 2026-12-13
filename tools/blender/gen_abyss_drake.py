#!/usr/bin/env python3
"""Generate the low-poly abyssDrake asset for the Starfall WebGL2 pipeline.

Run from the repository root with:
    blender -b --factory-startup --python-exit-code 1 --python tools/blender/gen_abyss_drake.py
    blender -b --factory-startup --python-exit-code 1 --python tools/blender/gen_abyss_drake.py -- --team red

Default output: dist/blender-assets.js (plus a team manifest under dist/blender-assets/).

The mesh is authored in Blender Z-up coordinates and exported as runtime Y-up
indexed triangles, matching the positions/normals/colors/indices schema used by
gen_map_pieces.py. No textures, external files, dynamic code execution, or
hard-coded absolute paths are used.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path
from random import Random
from typing import Iterable, Sequence

try:
    import bpy  # type: ignore
except ImportError:  # Allows geometry-only auditing outside Blender.
    bpy = None


SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent if SCRIPT_DIR.parent.name == "tools" else SCRIPT_DIR
SUN = (-0.45, -0.35, 0.82)
SUN_LEN = math.sqrt(sum(v * v for v in SUN))
SUN = tuple(v / SUN_LEN for v in SUN)
TONE_INDEX = {"deep": 0, "main": 1, "highlight": 2}

TEAM_MAIN_COLORS = {
    "blue": (0.12, 0.43, 0.61),
    "red": (0.62, 0.18, 0.17),
}


@dataclass(frozen=True)
class DrakeConfig:
    name: str = "abyssDrake"
    team: str = "blue"
    seed: int = 175
    main_color: tuple[float, float, float] = TEAM_MAIN_COLORS["blue"]
    target_length: float = 3.5
    target_width: float = 2.116
    target_height: float = 2.0
    triangle_budget: int = 1400


def v_add(a: Sequence[float], b: Sequence[float]) -> tuple[float, float, float]:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def v_sub(a: Sequence[float], b: Sequence[float]) -> tuple[float, float, float]:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def v_mul(a: Sequence[float], s: float) -> tuple[float, float, float]:
    return (a[0] * s, a[1] * s, a[2] * s)


def v_dot(a: Sequence[float], b: Sequence[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a: Sequence[float], b: Sequence[float]) -> tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def v_length(a: Sequence[float]) -> float:
    return math.sqrt(v_dot(a, a))


def v_normalize(a: Sequence[float]) -> tuple[float, float, float]:
    length = v_length(a)
    if length < 1e-10:
        raise ValueError("Cannot normalize a zero-length direction")
    return (a[0] / length, a[1] / length, a[2] / length)


def clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def derive_palette(main: Sequence[float]) -> tuple[tuple[float, float, float], ...]:
    """Three coherent paint layers; team changes only the main-color input."""
    deep = tuple(clamp01(c * 0.36) for c in main)
    body = tuple(clamp01(c) for c in main)
    highlight = tuple(clamp01(c * 0.68 + 0.28) for c in main)
    return (deep, body, highlight)


class MeshBuilder:
    def __init__(self, seed: int):
        self.points: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.tones: list[tuple[int, float]] = []
        self.rng = Random(seed)
        self.current_part = "unassigned"
        self.part_triangles: dict[str, int] = {}

    def set_part(self, name: str) -> None:
        self.current_part = name
        self.part_triangles.setdefault(name, 0)

    def point(self, xyz: Sequence[float], tone: str = "main", wear: float | None = None) -> int:
        if tone not in TONE_INDEX:
            raise ValueError(f"Unknown vertex-color layer: {tone}")
        self.points.append((float(xyz[0]), float(xyz[1]), float(xyz[2])))
        factor = self.rng.uniform(0.96, 1.04) if wear is None else wear
        self.tones.append((TONE_INDEX[tone], factor))
        return len(self.points) - 1

    def face(self, indices: Iterable[int]) -> None:
        face = tuple(indices)
        if len(face) < 3:
            return
        self.faces.append(face)
        self.part_triangles[self.current_part] = self.part_triangles.get(self.current_part, 0) + len(face) - 2

    def triangle(self, coords: Sequence[Sequence[float]], tone: str = "main", double_sided: bool = True) -> None:
        ids = [self.point(p, tone) for p in coords]
        self.face(ids)
        if double_sided:
            self.face(reversed(ids))

    def ellipsoid(
        self,
        center: Sequence[float],
        radii: Sequence[float],
        segments: int = 8,
        rings: int = 4,
        tone: str = "main",
        layered: bool = True,
    ) -> None:
        cx, cy, cz = center
        rx, ry, rz = radii
        ring_ids: list[list[int]] = []
        for j in range(1, rings):
            phi = -math.pi / 2.0 + math.pi * j / rings
            lat = math.sin(phi)
            if layered:
                band = "deep" if lat < -0.25 else "highlight" if lat > 0.55 else tone
            else:
                band = tone
            current = []
            for i in range(segments):
                theta = math.tau * i / segments
                current.append(self.point((cx + rx * math.cos(phi) * math.cos(theta),
                                           cy + ry * math.cos(phi) * math.sin(theta),
                                           cz + rz * lat), band))
            ring_ids.append(current)

        bottom = self.point((cx, cy, cz - rz), "deep" if layered else tone)
        top = self.point((cx, cy, cz + rz), "highlight" if layered else tone)
        for i in range(segments):
            nxt = (i + 1) % segments
            self.face((bottom, ring_ids[0][nxt], ring_ids[0][i]))
            self.face((ring_ids[-1][i], ring_ids[-1][nxt], top))
        for j in range(len(ring_ids) - 1):
            lower, upper = ring_ids[j], ring_ids[j + 1]
            for i in range(segments):
                nxt = (i + 1) % segments
                self.face((lower[i], lower[nxt], upper[nxt], upper[i]))

    def _basis(self, start: Sequence[float], end: Sequence[float]):
        axis = v_normalize(v_sub(end, start))
        reference = (0.0, 0.0, 1.0) if abs(axis[2]) < 0.88 else (0.0, 1.0, 0.0)
        u = v_normalize(v_cross(axis, reference))
        v = v_normalize(v_cross(axis, u))
        return u, v

    def tube_segment(
        self,
        start: Sequence[float],
        end: Sequence[float],
        radius_start: float,
        radius_end: float,
        sides: int = 5,
        tone: str = "main",
        caps: bool = True,
    ) -> None:
        u, v = self._basis(start, end)
        rings: list[list[int]] = []
        for center, radius in ((start, radius_start), (end, radius_end)):
            ring = []
            for i in range(sides):
                angle = math.tau * i / sides
                radial = v_add(v_mul(u, math.cos(angle)), v_mul(v, math.sin(angle)))
                xyz = v_add(center, v_mul(radial, radius))
                if math.sin(angle) < -0.48:
                    band = "deep"
                elif math.sin(angle) > 0.58:
                    band = "highlight"
                else:
                    band = tone
                ring.append(self.point(xyz, band))
            rings.append(ring)

        first, second = rings
        for i in range(sides):
            nxt = (i + 1) % sides
            self.face((first[i], first[nxt], second[nxt], second[i]))
        if caps:
            start_center = self.point(start, "deep")
            end_center = self.point(end, tone)
            for i in range(sides):
                nxt = (i + 1) % sides
                self.face((start_center, first[nxt], first[i]))
                self.face((end_center, second[i], second[nxt]))

    def cone(
        self,
        base: Sequence[float],
        tip: Sequence[float],
        radius: float,
        sides: int = 5,
        tone: str = "main",
    ) -> None:
        u, v = self._basis(base, tip)
        ring = []
        for i in range(sides):
            angle = math.tau * i / sides
            radial = v_add(v_mul(u, math.cos(angle)), v_mul(v, math.sin(angle)))
            band = "deep" if math.sin(angle) < -0.45 else tone
            ring.append(self.point(v_add(base, v_mul(radial, radius)), band))
        tip_id = self.point(tip, "highlight")
        center_id = self.point(base, "deep")
        for i in range(sides):
            nxt = (i + 1) % sides
            self.face((ring[i], ring[nxt], tip_id))
            self.face((center_id, ring[nxt], ring[i]))


def build_abyss_drake(config: DrakeConfig) -> MeshBuilder:
    p = MeshBuilder(config.seed)

    # Main torso and the short rising neck.
    p.set_part("torso_neck")
    p.ellipsoid((-0.03, 0.0, 0.97), (0.75, 0.36, 0.34), segments=10, rings=5)
    p.tube_segment((0.48, 0.0, 1.10), (0.98, 0.0, 1.27), 0.25, 0.20, sides=7)

    # Skull, tapered muzzle, lower jaw, eyes and mouth seam.
    p.set_part("head_face")
    p.ellipsoid((1.16, 0.0, 1.31), (0.33, 0.27, 0.24), segments=8, rings=4)
    p.cone((1.39, 0.0, 1.20), (1.75, 0.0, 1.12), 0.145, sides=8, tone="main")
    p.ellipsoid((1.43, 0.0, 1.035), (0.27, 0.18, 0.09), segments=8, rings=3, tone="main")
    for sign in (-1.0, 1.0):
        p.ellipsoid((1.18, sign * 0.238, 1.385), (0.066, 0.034, 0.052),
                    segments=6, rings=3, tone="deep", layered=False)
        p.ellipsoid((1.20, sign * 0.265, 1.397), (0.028, 0.014, 0.024),
                    segments=6, rings=3, tone="highlight", layered=False)
        p.tube_segment((1.34, sign * 0.16, 1.075), (1.63, sign * 0.12, 1.08),
                       0.012, 0.008, sides=3, tone="deep", caps=False)

    # Six small teeth on each jaw edge; all are part of the same mesh.
    p.set_part("teeth")
    for sign in (-1.0, 1.0):
        for i in range(3):
            x = 1.42 + i * 0.055
            p.cone((x, sign * 0.125, 1.145), (x + 0.018, sign * 0.125, 1.075),
                   0.022, sides=4, tone="highlight")
            p.cone((x + 0.025, sign * 0.125, 1.055), (x + 0.035, sign * 0.125, 1.115),
                   0.020, sides=4, tone="highlight")

    # Paired swept cheek fins and paired backward horns.
    p.set_part("cheek_fins_horns")
    for sign in (-1.0, 1.0):
        root = (1.06, sign * 0.235, 1.28)
        ridge = (0.95, sign * 0.36, 1.45)
        tip = (0.78, sign * 0.48, 1.42)
        lower = (0.88, sign * 0.40, 1.19)
        p.triangle((root, ridge, tip), "main", double_sided=True)
        p.triangle((root, tip, lower), "deep", double_sided=True)
        p.tube_segment(root, tip, 0.014, 0.008, sides=4, tone="highlight", caps=False)
        p.cone((1.02, sign * 0.16, 1.48), (0.84, sign * 0.205, 2.0),
               0.072, sides=6, tone="main")

    # Dorsal scutes: a broken silhouette rather than a continuous spike row.
    p.set_part("dorsal_scutes")
    for i, x in enumerate((0.46, 0.19, -0.10, -0.39, -0.65)):
        jitter = p.rng.uniform(-0.012, 0.012)
        base_z = 1.255 - max(0.0, abs(x) - 0.2) * 0.08
        p.cone((x, 0.0, base_z), (x - 0.075 + jitter, 0.0, base_z + 0.15 - i * 0.008),
               0.058 - i * 0.004, sides=5, tone="main")

    # Paired bat-like membranes. Each wing is triangulated and double-sided;
    # raised veins are separate low-sided tubes, not textures.
    p.set_part("wings_membranes_veins")
    for sign in (-1.0, 1.0):
        root = (0.22, sign * 0.27, 1.23)
        elbow = (0.05, sign * 0.66, 1.70)
        tip = (-0.35, sign * 1.02, 1.48)
        outer = (-0.75, sign * 1.05, 1.08)
        rear = (-0.53, sign * 0.42, 0.91)
        center = (-0.32, sign * 0.68, 1.13)
        p.triangle((root, elbow, tip), "deep", double_sided=True)
        p.triangle((root, tip, center), "main", double_sided=True)
        p.triangle((root, center, rear), "deep", double_sided=True)
        p.triangle((tip, outer, center), "main", double_sided=True)
        p.triangle((center, outer, rear), "deep", double_sided=True)
        for a, b, r0, r1 in (
            (root, elbow, 0.020, 0.014),
            (elbow, tip, 0.014, 0.010),
            (tip, outer, 0.010, 0.008),
            (root, rear, 0.016, 0.009),
            (root, center, 0.012, 0.008),
        ):
            p.tube_segment(a, b, r0, r1, sides=4, tone="highlight", caps=False)

    # Gill grooves, three per cheek, cut visually into the neck plating.
    p.set_part("gill_grooves")
    for sign in (-1.0, 1.0):
        for i in range(3):
            x = 0.83 - i * 0.065
            z = 1.17 - i * 0.025
            p.tube_segment((x, sign * 0.225, z), (x - 0.055, sign * 0.275, z - 0.095),
                           0.012, 0.008, sides=3, tone="deep", caps=False)

    # Four overlapping ventral plates make the underside readable at game scale.
    p.set_part("belly_plates")
    for x in (0.36, 0.08, -0.20, -0.47):
        p.ellipsoid((x, 0.0, 0.685), (0.12, 0.235, 0.045),
                    segments=6, rings=3, tone="deep", layered=False)

    # Four compact limbs, each with a broad foot and three hooked claws.
    p.set_part("limbs_feet_claws")
    for x_anchor, z_anchor, front in ((0.47, 0.86, True), (-0.47, 0.83, False)):
        for sign in (-1.0, 1.0):
            if front:
                shoulder = (x_anchor, sign * 0.27, z_anchor)
                knee = (0.56, sign * 0.32, 0.49)
                ankle = (0.64, sign * 0.34, 0.20)
            else:
                shoulder = (x_anchor, sign * 0.27, z_anchor)
                knee = (-0.58, sign * 0.32, 0.47)
                ankle = (-0.65, sign * 0.35, 0.20)
            p.tube_segment(shoulder, knee, 0.105, 0.075, sides=5, tone="main")
            p.tube_segment(knee, ankle, 0.075, 0.052, sides=5, tone="main")
            foot_x = ankle[0] + 0.04
            p.ellipsoid((foot_x, sign * 0.35, 0.13), (0.15, 0.105, 0.13),
                        segments=6, rings=3, tone="main")
            for offset in (-0.055, 0.0, 0.055):
                toe_y = sign * 0.35 + offset
                p.cone((foot_x + 0.075, toe_y, 0.085),
                       (foot_x + 0.18, toe_y, 0.022), 0.027, sides=4, tone="highlight")

    # Five articulated tail sections taper into a forked caudal fin.
    p.set_part("segmented_tail")
    tail_segments = (
        ((-0.55, 0.0, 0.93), (-0.82, 0.0, 0.88), 0.225, 0.185),
        ((-0.78, 0.0, 0.88), (-1.06, 0.0, 0.82), 0.185, 0.145),
        ((-1.02, 0.0, 0.82), (-1.30, 0.0, 0.76), 0.145, 0.108),
        ((-1.26, 0.0, 0.76), (-1.51, 0.0, 0.70), 0.108, 0.070),
        ((-1.47, 0.0, 0.70), (-1.69, 0.0, 0.66), 0.070, 0.035),
    )
    for start, end, r0, r1 in tail_segments:
        p.tube_segment(start, end, r0, r1, sides=6, tone="main")

    p.set_part("tail_fin_rays")
    for sign in (-1.0, 1.0):
        root = (-1.51, sign * 0.035, 0.68)
        upper = (-1.75, sign * 0.025, 1.02)
        notch = (-1.61, sign * 0.020, 0.68)
        lower = (-1.75, sign * 0.025, 0.34)
        p.triangle((root, upper, notch), "main", double_sided=True)
        p.triangle((root, notch, lower), "deep", double_sided=True)
        p.tube_segment(root, upper, 0.018, 0.006, sides=4, tone="highlight", caps=False)
        p.tube_segment(root, lower, 0.018, 0.006, sides=4, tone="highlight", caps=False)

    return p


def normalize_dimensions(builder: MeshBuilder, target_length: float,
                         target_width: float, target_height: float) -> None:
    """Center the footprint at X/Y=0 and fit the requested dimensions."""
    bounds = []
    for axis in range(3):
        values = [point[axis] for point in builder.points]
        bounds.append((min(values), max(values)))
    (x_low, x_high), (y_low, y_high), (z_low, z_high) = bounds
    spans = (x_high - x_low, y_high - y_low, z_high - z_low)
    targets = (target_length, target_width, target_height)
    if any(span < 1e-9 for span in spans):
        raise ValueError("Generated mesh has a zero-sized dimension")
    x_center = (x_low + x_high) * 0.5
    y_center = (y_low + y_high) * 0.5
    builder.points = [
        ((point[0] - x_center) * targets[0] / spans[0],
         (point[1] - y_center) * targets[1] / spans[1],
         (point[2] - z_low) * targets[2] / spans[2])
        for point in builder.points
    ]


def geometry_audit(builder: MeshBuilder) -> dict:
    if not builder.points:
        raise ValueError("Generated mesh contains no vertices")
    bounds = []
    for axis in range(3):
        values = [point[axis] for point in builder.points]
        bounds.append((min(values), max(values)))
    dimensions = tuple(high - low for low, high in bounds)
    triangles = sum(len(face) - 2 for face in builder.faces)
    nan_count = sum(1 for point in builder.points for value in point if not math.isfinite(value))
    return {
        "points": len(builder.points),
        "polygons": len(builder.faces),
        "triangles": triangles,
        "dimensionsBlenderXYZ": [round(value, 4) for value in dimensions],
        "boundsBlenderXYZ": [[round(low, 4), round(high, 4)] for low, high in bounds],
        "trianglesByPart": dict(builder.part_triangles),
        "nanCount": nan_count,
    }


def parse_color(raw: str) -> tuple[float, float, float]:
    values = tuple(float(part.strip()) for part in raw.split(","))
    if len(values) != 3 or any(not 0.0 <= value <= 1.0 for value in values):
        raise argparse.ArgumentTypeError("main color must be three comma-separated values in [0,1]")
    return values  # type: ignore[return-value]


def parse_args() -> argparse.Namespace:
    # Blender owns argv before the first "--".  Never feed its flags
    # (-b, --factory-startup, --python, etc.) to this script's parser.
    # With no separator, use script defaults rather than guessing which
    # Blender arguments belong to this script.
    raw = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Generate the abyssDrake indexed vertex-color mesh")
    parser.add_argument("--team", choices=tuple(TEAM_MAIN_COLORS), default="blue")
    parser.add_argument("--main-color", type=parse_color, default=None,
                        help="override team color: R,G,B in the 0..1 range")
    parser.add_argument("--seed", type=int, default=175)
    parser.add_argument("--audit-only", action="store_true",
                        help="build and count geometry without requiring Blender")
    return parser.parse_args(raw)


def convert_runtime(vector: Sequence[float]) -> tuple[float, float, float]:
    # Same right-handed Blender Z-up -> runtime Y-up conversion as the reference.
    return (vector[0], vector[2], -vector[1])


def export_with_blender(builder: MeshBuilder, config: DrakeConfig, audit: dict) -> None:
    if bpy is None:
        raise RuntimeError("Blender's bpy module is required for export")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mesh = bpy.data.meshes.new(config.name)
    mesh.from_pydata(builder.points, [], builder.faces)
    mesh.update()
    mesh.calc_loop_triangles()

    color_attr = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
    palette = derive_palette(config.main_color)
    for loop in mesh.loops:
        vertex_index = loop.vertex_index
        tone_index, wear = builder.tones[vertex_index]
        base = palette[tone_index]
        normal = loop.normal
        n = (normal.x, normal.y, normal.z)
        height = clamp01(mesh.vertices[vertex_index].co.z / config.target_height)
        lighting = 0.70 + 0.28 * max(0.0, v_dot(n, SUN)) + 0.08 * height
        rgb = tuple(clamp01(channel * wear * lighting) for channel in base)
        color_attr.data[loop.index].color = (rgb[0], rgb[1], rgb[2], 1.0)

    obj = bpy.data.objects.new(config.name, mesh)
    scene.collection.objects.link(obj)
    obj.location = (0.0, 0.0, 0.0)

    material = bpy.data.materials.new(name=f"{config.name}_COLOR_0")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    vertex_color = nodes.new("ShaderNodeVertexColor")
    vertex_color.layer_name = "COLOR_0"
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.86
    material.node_tree.links.new(vertex_color.outputs["Color"], shader.inputs["Base Color"])
    obj.data.materials.append(material)

    mesh.calc_loop_triangles()
    data = {"positions": [], "normals": [], "colors": [], "indices": []}
    seen: dict[tuple, int] = {}
    for tri in mesh.loop_triangles:
        for loop_index in tri.loops:
            loop = mesh.loops[loop_index]
            vertex = mesh.vertices[loop.vertex_index]
            position = convert_runtime((vertex.co.x, vertex.co.y, vertex.co.z))
            normal = convert_runtime((loop.normal.x, loop.normal.y, loop.normal.z))
            color = tuple(color_attr.data[loop_index].color[:3])
            key = (
                tuple(round(value, 4) for value in position),
                tuple(round(value, 4) for value in normal),
                tuple(round(value, 4) for value in color),
            )
            if key not in seen:
                seen[key] = len(seen)
                data["positions"].extend(key[0])
                data["normals"].extend(key[1])
                data["colors"].extend(key[2])
            data["indices"].append(seen[key])

    triangle_count = len(mesh.loop_triangles)
    if triangle_count != audit["triangles"]:
        raise RuntimeError(f"Blender triangulation mismatch: audit={audit['triangles']} blender={triangle_count}")
    if triangle_count > config.triangle_budget:
        raise RuntimeError(f"Triangle budget exceeded: {triangle_count}>{config.triangle_budget}")

    all_values = data["positions"] + data["normals"] + data["colors"]
    nan_count = sum(1 for value in all_values if not math.isfinite(value))
    if nan_count:
        raise RuntimeError(f"Export contains {nan_count} non-finite numeric values")

    output_dir = PROJECT_ROOT / "dist"
    output_dir.mkdir(parents=True, exist_ok=True)
    suffix = config.team
    manifest_dir = output_dir / "blender-assets"
    manifest_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = manifest_dir / f"{config.name}-{suffix}.manifest.json"
    payload = {config.name: data}
    json_text = json.dumps(payload, separators=(",", ":"), allow_nan=False)
    # Match the established gen_map_pieces.py pipeline: embed indexed mesh
    # data into dist/blender-assets.js through the sibling loader template.
    template_path = SCRIPT_DIR / "loader.js.in"
    if not template_path.is_file():
        raise FileNotFoundError(
            f"Expected pipeline template beside this script: {template_path}"
        )
    template = template_path.read_text(encoding="utf8")
    if "__ASSETS__" not in template:
        raise ValueError(f"Pipeline template has no __ASSETS__ placeholder: {template_path}")
    js_path = output_dir / "blender-assets.js"
    js_path.write_text(template.replace("__ASSETS__", json_text), encoding="utf8")
    digest = hashlib.sha256(json_text.encode("utf8")).hexdigest()

    dimensions_runtime = [round(obj.dimensions[0], 4), round(obj.dimensions[2], 4), round(obj.dimensions[1], 4)]
    manifest = {
        "asset": config.name,
        "team": config.team,
        "seed": config.seed,
        "mainColor": list(config.main_color),
        "colorLayers": ["deep", "main", "highlight"],
        "vertexColorAttribute": "COLOR_0",
        "textures": "none",
        "objects": 1,
        "meshPolygons": len(mesh.polygons),
        "triangles": triangle_count,
        "triangleBudget": config.triangle_budget,
        "budgetPassed": triangle_count <= config.triangle_budget,
        "sourcePoints": len(builder.points),
        "indexedVertices": len(seen),
        "dimensionsRuntimeXYZ": dimensions_runtime,
        "dimensionsBlenderXYZ": audit["dimensionsBlenderXYZ"],
        "origin": "bottom-center; object location (0,0,0)",
        "axisConversion": "runtime (x,y,z) = Blender (x,z,-y)",
        "trianglesByPart": audit["trianglesByPart"],
        "nanCount": nan_count,
        "sha256": digest,
        "javascript": str(js_path.relative_to(PROJECT_ROOT)),
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, allow_nan=False) + "\n", encoding="utf8")
    print(json.dumps({"javascript": str(js_path.relative_to(PROJECT_ROOT)),
                      "manifest": str(manifest_path.relative_to(PROJECT_ROOT)),
                      "triangles": triangle_count,
                      "indexedVertices": len(seen),
                      "dimensionsRuntimeXYZ": dimensions_runtime,
                      "sha256": digest}, indent=2))


def main() -> None:
    args = parse_args()
    main_color = args.main_color if args.main_color is not None else TEAM_MAIN_COLORS[args.team]
    config = DrakeConfig(team=args.team, seed=args.seed, main_color=main_color)
    builder = build_abyss_drake(config)
    normalize_dimensions(builder, config.target_length, config.target_width, config.target_height)
    audit = geometry_audit(builder)

    if audit["nanCount"]:
        raise RuntimeError(f"Geometry contains {audit['nanCount']} non-finite coordinates")
    if audit["triangles"] > config.triangle_budget:
        raise RuntimeError(f"Triangle budget exceeded: {audit['triangles']}>{config.triangle_budget}")
    x_size, y_size, z_size = audit["dimensionsBlenderXYZ"]
    if abs(x_size - config.target_length) > 0.001:
        raise RuntimeError(f"Length target mismatch: expected {config.target_length}, got {x_size}")
    if abs(y_size - config.target_width) > 0.001:
        raise RuntimeError(f"Width target mismatch: expected {config.target_width}, got {y_size}")
    if abs(z_size - config.target_height) > 0.001:
        raise RuntimeError(f"Height target mismatch: expected {config.target_height}, got {z_size}")

    print(json.dumps({"asset": config.name, "team": config.team, **audit}, indent=2))
    if args.audit_only or bpy is None:
        if bpy is None and not args.audit_only:
            print("Blender bpy is unavailable; geometry audit only. Run this file with blender -b to export.")
        return
    export_with_blender(builder, config, audit)


if __name__ == "__main__":
    main()
