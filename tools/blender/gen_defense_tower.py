"""Procedural low-poly MOBA defense tower asset for Blender 4.x.

Run from the repository's tools/blender directory:
    blender -b --factory-startup --python-exit-code 1 --python gen_defense_tower.py -- --team blue
    blender -b --factory-startup --python-exit-code 1 --python gen_defense_tower.py -- --team red

The script writes a plain JSON indexed mesh and a matching manifest under
assets/exported/, plus four deterministic preview renders under assets/preview/.
"""

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector


HERE = Path(__file__).resolve().parent
if HERE.name == "blender" and HERE.parent.name == "tools":
    ROOT = HERE.parents[1]
else:
    ROOT = HERE

SUN = Vector((-0.45, -0.35, 0.82)).normalized()
MAX_TRIANGLES = 2500
SEGMENTS = 12

STONE_DARK = (0.25, 0.27, 0.29)
STONE_MID = (0.43, 0.45, 0.46)
STONE_LIGHT = (0.62, 0.61, 0.57)
STONE_HIGHLIGHT = (0.74, 0.72, 0.66)
METAL_DARK = (0.18, 0.21, 0.24)

TEAM_PALETTES = {
    "blue": {
        "primary": (0.08, 0.31, 0.78),
        "bright": (0.24, 0.66, 1.00),
        "dark": (0.035, 0.12, 0.36),
        "metal": (0.34, 0.52, 0.70),
    },
    "red": {
        "primary": (0.72, 0.095, 0.075),
        "bright": (1.00, 0.30, 0.16),
        "dark": (0.34, 0.035, 0.028),
        "metal": (0.72, 0.34, 0.27),
    },
}


class Piece:
    """Collect one mesh from procedural points, polygon faces and vertex tints."""

    def __init__(self):
        self.points = []
        self.faces = []
        self.tints = []

    def point(self, xyz, tint, wear=1.0):
        self.points.append(tuple(float(value) for value in xyz))
        self.tints.append(tuple(max(0.0, min(1.0, float(channel) * wear)) for channel in tint))
        return len(self.points) - 1

    def face(self, indices):
        self.faces.append(tuple(indices))


def add_lathe(piece, profile, segments, rng, radial_jitter=0.008):
    """Create a capped polygonal body from (z, radius, tint) profile rings."""
    phase = rng.uniform(-0.018, 0.018)
    angles = [phase + math.tau * i / segments + rng.uniform(-0.006, 0.006)
              for i in range(segments)]
    rings = []
    for z, radius, tint in profile:
        ring = []
        for angle in angles:
            r = radius * (1.0 + rng.uniform(-radial_jitter, radial_jitter))
            ring.append(piece.point((r * math.cos(angle), r * math.sin(angle), z),
                                    tint, rng.uniform(0.96, 1.04)))
        rings.append(ring)

    for lower, upper in zip(rings, rings[1:]):
        for i in range(segments):
            nxt = (i + 1) % segments
            piece.face((lower[i], lower[nxt], upper[nxt], upper[i]))

    bottom_center = piece.point((0.0, 0.0, profile[0][0]), profile[0][2], 0.90)
    top_center = piece.point((0.0, 0.0, profile[-1][0]), profile[-1][2], 1.02)
    for i in range(segments):
        nxt = (i + 1) % segments
        piece.face((bottom_center, rings[0][nxt], rings[0][i]))
        piece.face((top_center, rings[-1][i], rings[-1][nxt]))


def add_ring_band(piece, z0, z1, inner_radius, outer_radius, segments, tint, rng,
                  highlight=None):
    """Create a closed annular trim with outer, inner, top and bottom faces."""
    highlight = highlight or tint
    phase = rng.uniform(-0.012, 0.012)
    angles = [phase + math.tau * i / segments for i in range(segments)]
    outer_bottom, outer_top, inner_top, inner_bottom = [], [], [], []
    for angle in angles:
        jitter = rng.uniform(0.996, 1.004)
        c, s = math.cos(angle), math.sin(angle)
        outer_bottom.append(piece.point((outer_radius * jitter * c,
                                         outer_radius * jitter * s, z0), tint,
                                        rng.uniform(0.96, 1.03)))
        outer_top.append(piece.point((outer_radius * jitter * c,
                                      outer_radius * jitter * s, z1), highlight,
                                     rng.uniform(0.98, 1.05)))
        inner_top.append(piece.point((inner_radius * c, inner_radius * s, z1),
                                     tint, 0.82))
        inner_bottom.append(piece.point((inner_radius * c, inner_radius * s, z0),
                                        tint, 0.78))

    for i in range(segments):
        nxt = (i + 1) % segments
        piece.face((outer_bottom[i], outer_bottom[nxt], outer_top[nxt], outer_top[i]))
        piece.face((outer_top[i], outer_top[nxt], inner_top[nxt], inner_top[i]))
        piece.face((inner_top[i], inner_top[nxt], inner_bottom[nxt], inner_bottom[i]))
        piece.face((inner_bottom[i], inner_bottom[nxt], outer_bottom[nxt], outer_bottom[i]))


def _radial_xy(angle, radius, tangent):
    c, s = math.cos(angle), math.sin(angle)
    return radius * c - tangent * s, radius * s + tangent * c


def add_radial_rib(piece, angle, layers, rng):
    """Create a tapered rectangular buttress from (z, radius, width, depth, tint)."""
    loops = []
    for z, center_radius, width, depth, tint in layers:
        loop = []
        corners = ((center_radius - depth / 2.0, -width / 2.0),
                   (center_radius + depth / 2.0, -width / 2.0),
                   (center_radius + depth / 2.0, width / 2.0),
                   (center_radius - depth / 2.0, width / 2.0))
        for radius, tangent in corners:
            x, y = _radial_xy(angle, radius, tangent)
            loop.append(piece.point((x, y, z), tint, rng.uniform(0.96, 1.04)))
        loops.append(loop)

    for lower, upper in zip(loops, loops[1:]):
        for i in range(4):
            nxt = (i + 1) % 4
            piece.face((lower[i], lower[nxt], upper[nxt], upper[i]))
    piece.face(tuple(reversed(loops[0])))
    piece.face(tuple(loops[-1]))


def add_radial_prism(piece, angle, center_radius, polygon, z0, z1, tint, rng,
                     top_tint=None):
    """Extrude a CCW polygon in radial/tangent coordinates."""
    top_tint = top_tint or tint
    bottom, top = [], []
    for radial_offset, tangent in polygon:
        x, y = _radial_xy(angle, center_radius + radial_offset, tangent)
        bottom.append(piece.point((x, y, z0), tint, rng.uniform(0.96, 1.02)))
        top.append(piece.point((x, y, z1), top_tint, rng.uniform(0.98, 1.05)))
    piece.face(tuple(reversed(bottom)))
    piece.face(tuple(top))
    for i in range(len(polygon)):
        nxt = (i + 1) % len(polygon)
        piece.face((bottom[i], bottom[nxt], top[nxt], top[i]))


def add_crystal(piece, palette, rng):
    """Build a faceted, pointed team crystal; its apex defines the 4.5 m height."""
    segments = 8
    phase = math.pi / 8.0
    angles = [phase + math.tau * i / segments for i in range(segments)]
    rings = []
    levels = ((3.965, 0.145), (4.175, 0.285), (4.355, 0.155))
    for ring_index, (z, radius) in enumerate(levels):
        ring = []
        for i, angle in enumerate(angles):
            tint = palette["bright"] if (i + ring_index) % 3 == 0 else palette["primary"]
            if (i + ring_index) % 2:
                tint = tuple((a + b) * 0.5 for a, b in zip(tint, palette["dark"]))
            r = radius * rng.uniform(0.975, 1.025)
            ring.append(piece.point((r * math.cos(angle), r * math.sin(angle), z),
                                    tint, rng.uniform(0.94, 1.08)))
        rings.append(ring)

    bottom = piece.point((0.0, 0.0, 3.91), palette["dark"], 0.92)
    apex = piece.point((0.0, 0.0, 4.50), palette["bright"], 1.0)
    for i in range(segments):
        nxt = (i + 1) % segments
        piece.face((bottom, rings[0][nxt], rings[0][i]))
        piece.face((rings[0][i], rings[0][nxt], rings[1][nxt], rings[1][i]))
        piece.face((rings[1][i], rings[1][nxt], rings[2][nxt], rings[2][i]))
        piece.face((rings[2][i], rings[2][nxt], apex))


def build_tower(team, seed):
    palette = TEAM_PALETTES[team]
    rng = Random(seed)
    piece = Piece()

    # Broad, stepped stone foundation: maximum footprint is 2.2 m.
    add_lathe(piece, [
        (0.00, 0.94, STONE_DARK),
        (0.08, 1.08, STONE_DARK),
        (0.19, 1.10, STONE_MID),
        (0.29, 1.02, STONE_MID),
        (0.35, 0.90, STONE_LIGHT),
    ], SEGMENTS, rng, 0.004)
    add_lathe(piece, [
        (0.34, 0.82, STONE_DARK),
        (0.43, 0.84, STONE_MID),
        (0.51, 0.77, STONE_LIGHT),
        (0.61, 0.73, STONE_MID),
    ], SEGMENTS, rng, 0.006)

    # Tapered masonry shaft, widening subtly at the shoulder under the turret.
    add_lathe(piece, [
        (0.55, 0.72, STONE_DARK),
        (0.82, 0.69, STONE_MID),
        (1.35, 0.64, STONE_MID),
        (2.15, 0.585, STONE_MID),
        (2.88, 0.535, STONE_LIGHT),
        (3.13, 0.565, STONE_MID),
    ], SEGMENTS, rng, 0.006)

    # Eight vertical stone ribs reinforce the taper and break the cylindrical silhouette.
    for i in range(8):
        angle = math.tau * i / 8.0 + math.pi / 8.0
        add_radial_rib(piece, angle, [
            (0.62, 0.675, 0.19, 0.15, STONE_DARK),
            (1.72, 0.605, 0.145, 0.115, STONE_LIGHT),
            (2.91, 0.555, 0.17, 0.13, STONE_MID),
        ], rng)

    # Four raised heraldic plates provide readable team identity on the shaft.
    shield_back = [(-0.105, -0.125), (0.025, -0.155), (0.165, 0.0),
                   (0.025, 0.155), (-0.105, 0.125)]
    shield_face = [(-0.075, -0.095), (0.020, -0.118), (0.125, 0.0),
                   (0.020, 0.118), (-0.075, 0.095)]
    shield_gem = [(-0.060, 0.0), (0.0, -0.047), (0.060, 0.0), (0.0, 0.047)]
    for i in range(4):
        angle = math.tau * i / 4.0 + math.pi / 4.0
        add_radial_prism(piece, angle, 0.550, shield_back, 1.57, 2.12,
                         METAL_DARK, rng, STONE_LIGHT)
        add_radial_prism(piece, angle, 0.630, shield_face, 1.63, 2.06,
                         palette["dark"], rng, palette["primary"])
        add_radial_prism(piece, angle, 0.720, shield_gem, 1.76, 1.94,
                         palette["primary"], rng, palette["bright"])

    # Horizontal stone and team-metal rings articulate the shaft.
    add_ring_band(piece, 1.015, 1.105, 0.635, 0.705, SEGMENTS,
                  STONE_DARK, rng, STONE_HIGHLIGHT)
    add_ring_band(piece, 2.765, 2.835, 0.525, 0.605, SEGMENTS,
                  STONE_DARK, rng, STONE_LIGHT)
    add_ring_band(piece, 2.835, 2.875, 0.565, 0.625, SEGMENTS,
                  palette["dark"], rng, palette["primary"])

    # Turret drum and its overhanging crown.
    add_lathe(piece, [
        (3.06, 0.545, STONE_DARK),
        (3.17, 0.625, STONE_MID),
        (3.43, 0.625, STONE_MID),
        (3.52, 0.705, STONE_LIGHT),
        (3.62, 0.705, STONE_MID),
    ], SEGMENTS, rng, 0.005)
    add_ring_band(piece, 3.465, 3.535, 0.625, 0.735, SEGMENTS,
                  palette["dark"], rng, palette["metal"])

    # Eight crenellations form a compact defensive crown around the crystal mount.
    for i in range(8):
        angle = math.tau * i / 8.0
        add_radial_rib(piece, angle, [
            (3.58, 0.635, 0.205, 0.185, STONE_DARK),
            (3.91, 0.635, 0.155, 0.150, STONE_LIGHT),
        ], rng)

    # Raised crystal socket with a team-coloured inlay ring.
    add_lathe(piece, [
        (3.62, 0.365, METAL_DARK),
        (3.72, 0.385, STONE_DARK),
        (3.82, 0.315, STONE_MID),
        (3.91, 0.285, palette["dark"]),
    ], SEGMENTS, rng, 0.004)
    add_ring_band(piece, 3.735, 3.795, 0.315, 0.405, SEGMENTS,
                  palette["dark"], rng, palette["bright"])
    add_crystal(piece, palette, rng)

    return piece


def _convert_position(value):
    return (value.x, value.z, -value.y)


def export_mesh(piece, name):
    mesh = bpy.data.meshes.new(name + "Mesh")
    mesh.from_pydata(piece.points, [], piece.faces)
    mesh.update()
    mesh.calc_loop_triangles()
    triangle_count = len(mesh.loop_triangles)
    if triangle_count > MAX_TRIANGLES:
        raise RuntimeError("Triangle budget exceeded: %d > %d" %
                           (triangle_count, MAX_TRIANGLES))

    color_attribute = mesh.color_attributes.new(
        name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
    for polygon in mesh.polygons:
        polygon.use_smooth = False

    for loop in mesh.loops:
        vertex_index = loop.vertex_index
        z = mesh.vertices[vertex_index].co.z
        height = max(0.0, min(1.0, z / 4.5))
        light = 0.66 + 0.34 * max(0.0, loop.normal.dot(SUN)) + 0.08 * height
        tint = piece.tints[vertex_index]
        color_attribute.data[loop.index].color = tuple(
            max(0.0, min(1.0, channel * light)) for channel in tint
        ) + (1.0,)

    data = {"positions": [], "normals": [], "colors": [], "indices": []}
    seen = {}
    for triangle in mesh.loop_triangles:
        for loop_index in triangle.loops:
            loop = mesh.loops[loop_index]
            position = tuple(round(float(value), 4)
                             for value in _convert_position(mesh.vertices[loop.vertex_index].co))
            normal = tuple(round(float(value), 4)
                           for value in _convert_position(loop.normal))
            color = tuple(round(float(value), 4)
                          for value in color_attribute.data[loop_index].color[:3])
            key = (position, normal, color)
            if key not in seen:
                seen[key] = len(seen)
                data["positions"].extend(position)
                data["normals"].extend(normal)
                data["colors"].extend(color)
            data["indices"].append(seen[key])

    if len(data["indices"]) != triangle_count * 3:
        raise RuntimeError("Export index count does not match Blender loop triangles")
    if len(data["positions"]) != len(data["normals"]) or len(data["positions"]) != len(data["colors"]):
        raise RuntimeError("Export attribute lengths do not match")

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj, data, triangle_count


def _strip_render_metadata(path):
    png = path.read_bytes()
    clean = bytearray(png[:8])
    start = 8
    while start + 12 <= len(png):
        chunk_length = int.from_bytes(png[start:start + 4], "big")
        end = start + 12 + chunk_length
        if end > len(png):
            break
        chunk_type = png[start + 4:start + 8]
        if chunk_type not in (b"tEXt", b"eXIf", b"tIME", b"iTXt", b"zTXt"):
            clean.extend(png[start:end])
        start = end
    path.write_bytes(clean)


def render_previews(obj, team):
    scene = bpy.context.scene
    for other in scene.objects:
        other.hide_render = other != obj

    material = bpy.data.materials.new("MAT_DefenseTower_" + team)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    vertex_color = nodes.new("ShaderNodeVertexColor")
    vertex_color.layer_name = "COLOR_0"
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.86
    material.node_tree.links.new(vertex_color.outputs["Color"], shader.inputs["Base Color"])
    obj.data.materials.append(material)

    scene.world = bpy.data.worlds.new("DefenseTowerStudio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.14, 0.17, 0.22, 1.0)

    light_data = bpy.data.lights.new("DefenseTowerKey", "AREA")
    light_data.energy = 1250
    light_data.size = 5.0
    light_obj = bpy.data.objects.new("DefenseTowerKey", light_data)
    scene.collection.objects.link(light_obj)
    light_obj.location = (-3.5, -4.5, 7.0)
    light_obj.rotation_euler = (-light_obj.location).to_track_quat("-Z", "Y").to_euler()

    camera_data = bpy.data.cameras.new("DefenseTowerCamera")
    camera_data.type = "ORTHO"
    camera_obj = bpy.data.objects.new("DefenseTowerCamera", camera_data)
    scene.collection.objects.link(camera_obj)
    scene.camera = camera_obj

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False

    preview_dir = ROOT / "assets" / "preview" / ("defenseTower-" + team)
    preview_dir.mkdir(parents=True, exist_ok=True)
    center = Vector((0.0, 0.0, 2.25))
    views = [
        ("hero", (4.0, -8.0, 4.5), 8.8),
        ("front", (0.0, -9.0, 0.0), 8.8),
        ("side", (9.0, 0.0, 0.0), 8.8),
        ("top", (0.0, 0.0, 10.0), 4.1),
    ]
    preview_files = []
    for view_name, eye, scale in views:
        direction = Vector(eye)
        camera_obj.location = center + direction
        camera_obj.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
        camera_data.ortho_scale = scale
        image_path = preview_dir / (view_name + ".png")
        scene.render.filepath = str(image_path)
        bpy.ops.render.render(write_still=True)
        _strip_render_metadata(image_path)
        preview_files.append(str(image_path.relative_to(ROOT)))

    return preview_files


def _runtime_bounds(mesh):
    vertices = [_convert_position(vertex.co) for vertex in mesh.vertices]
    minimum = [min(vertex[axis] for vertex in vertices) for axis in range(3)]
    maximum = [max(vertex[axis] for vertex in vertices) for axis in range(3)]
    dimensions = [round(maximum[i] - minimum[i], 4) for i in range(3)]
    return {
        "min": [round(value, 4) for value in minimum],
        "max": [round(value, 4) for value in maximum],
        "dimensions": dimensions,
    }


def parse_args():
    # Blender arguments before '--' belong to Blender, not argparse.
    raw_args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Build a procedural MOBA defense tower")
    parser.add_argument("--team", choices=("blue", "red"), default="blue")
    parser.add_argument("--seed", type=int, default=20261214)
    parser.add_argument("--no-preview", action="store_true",
                        help="Skip the four preview renders")
    return parser.parse_args(raw_args)


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("DefenseTowerWorld")

    piece = build_tower(args.team, args.seed)
    object_name = "building_defense_tower_" + args.team
    obj, data, triangle_count = export_mesh(piece, object_name)

    nan_count = sum(
        1 for field in ("positions", "normals", "colors", "indices")
        for value in data[field]
        if not math.isfinite(float(value))
    )
    if nan_count:
        raise RuntimeError("Export contains %d non-finite values" % nan_count)

    export_dir = ROOT / "assets" / "exported"
    export_dir.mkdir(parents=True, exist_ok=True)
    export_path = export_dir / ("defenseTower-" + args.team + ".json")
    manifest_path = export_dir / ("defenseTower-" + args.team + "-manifest.json")
    export_bytes = json.dumps(data, separators=(",", ":"), allow_nan=False).encode("utf-8")
    export_path.write_bytes(export_bytes)
    sha256 = hashlib.sha256(export_bytes).hexdigest()

    export_material_count = len(obj.data.materials)
    preview_files = []
    if not args.no_preview:
        preview_files = render_previews(obj, args.team)

    missing_files = [path for path in bpy.utils.blend_paths(absolute=True)
                     if not Path(path).exists()]
    bounds = _runtime_bounds(obj.data)
    manifest = {
        "name": "defenseTower",
        "team": args.team,
        "seed": args.seed,
        "objectCount": 1,
        "triangleCount": triangle_count,
        "triangleBudget": MAX_TRIANGLES,
        "budgetPass": triangle_count <= MAX_TRIANGLES,
        "meshPointCount": len(piece.points),
        "exportVertexCount": len(data["positions"]) // 3,
        "indexCount": len(data["indices"]),
        "materials": export_material_count,
        "previewMaterial": "COLOR_0 node material (preview only)" if preview_files else None,
        "vertexColors": "COLOR_0" in obj.data.color_attributes,
        "colorAttribute": "COLOR_0",
        "coordinateSystem": "Y-up; Blender Z-up converted by (x, z, -y)",
        "origin": "base center",
        "unit": "1 unit = 1 meter",
        "boundsXYZ": bounds,
        "missingExternalFiles": len(missing_files),
        "nanCount": nan_count,
        "exportFile": export_path.name,
        "exportBytes": len(export_bytes),
        "sha256": sha256,
        "previewFiles": preview_files,
        "source": "procedural geometry and vertex colours; no external meshes or textures",
    }
    manifest_bytes = (json.dumps(manifest, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    manifest_path.write_bytes(manifest_bytes)

    print("Export:", export_path)
    print("Manifest:", manifest_path)
    print("Team:", args.team)
    print("Triangles:", triangle_count, "/", MAX_TRIANGLES)
    print("Runtime Y-up bounds:", json.dumps(bounds, separators=(",", ":")))
    print("Export SHA256:", sha256)
    print("Export bytes:", len(export_bytes))
    if missing_files:
        raise RuntimeError("Missing external files: %s" % missing_files)


if __name__ == "__main__":
    main()
