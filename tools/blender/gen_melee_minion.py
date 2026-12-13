"""Generate a low-poly melee minion with deterministic vertex colors.

Run from a repository checkout with:
    blender -b --python tools/blender/gen_melee_minion.py

The script writes a separate indexed-mesh JSON bundle and manifest under
 dist/, plus per-variant preview renders/manifests under assets/preview/.
It does not modify source files or overwrite dist/blender-assets.js.
"""

import json
import math
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector


# Repository-relative paths only. This script is intended for tools/blender/.
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUTPUT_DIR = ROOT / "dist"
ASSET_OUTPUT = OUTPUT_DIR / "melee-minion-assets.json"
JS_OUTPUT = OUTPUT_DIR / "melee-minion-assets.js"
MANIFEST_OUTPUT = OUTPUT_DIR / "melee-minion-manifest.json"
PREVIEW_ROOT = ROOT / "assets" / "preview"
LOADER_TEMPLATE = HERE / "loader.js.in"

SEED = 176
MAX_TRIANGLES_PER_VARIANT = 750
DEFAULT_INSTANCE_BUDGET = 36
ONE_WAVE_INSTANCES = 18
TARGET_HEIGHT = 1.6
RENDER_PREVIEWS = True

# Team identity is the only variant-specific modeling input.
PRIMARY_COLOR_BLUE = (0.16, 0.36, 0.82)
PRIMARY_COLOR_RED = (0.78, 0.16, 0.12)

SUN = Vector((-0.45, -0.35, 0.82)).normalized()


def clamp01(value):
    return max(0.0, min(1.0, float(value)))


def derive_palette(primary_color):
    """Derive three paint layers from one team primary color."""
    primary = tuple(clamp01(c) for c in primary_color)
    dark = tuple(clamp01(c * 0.43) for c in primary)
    main = primary
    highlight = tuple(clamp01(c * 1.18 + 0.10) for c in primary)
    return {
        "team": (dark, main, highlight),
        "steel": (
            (0.105, 0.135, 0.17),
            (0.34, 0.405, 0.47),
            (0.68, 0.75, 0.81),
        ),
        "leather": (
            (0.075, 0.047, 0.026),
            (0.22, 0.135, 0.075),
            (0.39, 0.265, 0.145),
        ),
        "gold": (
            (0.22, 0.125, 0.035),
            (0.62, 0.405, 0.105),
            (0.94, 0.73, 0.30),
        ),
        "dark": (
            (0.018, 0.024, 0.032),
            (0.055, 0.072, 0.088),
            (0.13, 0.16, 0.18),
        ),
    }


class MeshBuilder:
    """Small face-oriented builder; per-corner colors stay explicit."""

    def __init__(self, seed, primary_color):
        self.rng = Random(seed)
        self.palettes = derive_palette(primary_color)
        self.points = []
        self.faces = []
        self.vertex_colors = []

    def add_face(self, points, material="team", layer=1, jitter=True):
        palette = self.palettes[material]
        base = palette[max(0, min(2, int(layer)))]
        face = []
        for point in points:
            idx = len(self.points)
            self.points.append(tuple(float(v) for v in point))
            factor = self.rng.uniform(0.975, 1.025) if jitter else 1.0
            color = tuple(clamp01(c * factor) for c in base)
            self.vertex_colors.append(color)
            face.append(idx)
        if len(face) >= 3:
            self.faces.append(tuple(face))

    def add_prism_xz(self, polygon, front_y, back_y, material="team",
                     front_layer=1, side_layer=0, back_layer=0):
        """Extrude a convex X/Z polygon; the front is toward local -Y."""
        signed_area = sum(
            polygon[i][0] * polygon[(i + 1) % len(polygon)][1]
            - polygon[(i + 1) % len(polygon)][0] * polygon[i][1]
            for i in range(len(polygon))
        )
        if signed_area < 0.0:
            polygon = tuple(reversed(polygon))
        front = [(x, front_y, z) for x, z in polygon]
        back = [(x, back_y, z) for x, z in polygon]
        count = len(polygon)
        if count < 3:
            return
        for i in range(1, count - 1):
            layer = 2 if i == count - 2 else front_layer
            self.add_face((front[0], front[i], front[i + 1]), material, layer)
            self.add_face((back[0], back[i + 1], back[i]), material, back_layer)
        for i in range(count):
            j = (i + 1) % count
            self.add_face((front[i], back[i], back[j], front[j]),
                          material, side_layer)

    def add_ellipsoid(self, center, scale, material="team", segments=8,
                      rings=2, highlight_top=True):
        cx, cy, cz = center
        sx, sy, sz = scale
        ring_points = []
        for ring_index in range(rings):
            phi = -math.pi / 2 + math.pi * (ring_index + 1) / (rings + 1)
            cp, sp = math.cos(phi), math.sin(phi)
            ring = []
            for i in range(segments):
                angle = math.tau * i / segments
                ring.append((cx + sx * cp * math.cos(angle),
                             cy + sy * cp * math.sin(angle),
                             cz + sz * sp))
            ring_points.append(ring)
        bottom = (cx, cy, cz - sz)
        top = (cx, cy, cz + sz)
        for i in range(segments):
            j = (i + 1) % segments
            self.add_face((bottom, ring_points[0][j], ring_points[0][i]),
                          material, 0)
            self.add_face((top, ring_points[-1][i], ring_points[-1][j]),
                          material, 2 if highlight_top else 1)
        for r in range(len(ring_points) - 1):
            lower, upper = ring_points[r], ring_points[r + 1]
            layer = 1 if r == 0 else (2 if highlight_top else 1)
            for i in range(segments):
                j = (i + 1) % segments
                self.add_face((lower[i], lower[j], upper[j], upper[i]),
                              material, layer)

    def add_limb(self, start, end, profile, material="leather", sides=6):
        """Create a capped low-sided tapered limb between two 3D points.

        profile entries are (t, radius_u, radius_v), with t in [0, 1].
        """
        a, b = Vector(start), Vector(end)
        axis = (b - a).normalized()
        reference = Vector((0.0, 1.0, 0.0))
        if abs(axis.dot(reference)) > 0.9:
            reference = Vector((1.0, 0.0, 0.0))
        u = axis.cross(reference).normalized()
        v = axis.cross(u).normalized()
        rings = []
        for t, radius_u, radius_v in profile:
            center = a.lerp(b, float(t))
            ring = []
            for i in range(sides):
                angle = math.tau * i / sides
                p = center + u * (math.cos(angle) * radius_u) + v * (math.sin(angle) * radius_v)
                ring.append(tuple(p))
            rings.append(ring)
        for i in range(sides):
            j = (i + 1) % sides
            self.add_face((tuple(a), rings[0][j], rings[0][i]), material, 0)
            self.add_face((tuple(b), rings[-1][i], rings[-1][j]), material, 2)
        for r in range(len(rings) - 1):
            lower, upper = rings[r], rings[r + 1]
            layer = 1 if r == 0 else 2
            for i in range(sides):
                j = (i + 1) % sides
                self.add_face((lower[i], lower[j], upper[j], upper[i]),
                              material, layer)

    def add_box_xz(self, center_x, center_z, width, height, front_y,
                   back_y, material="steel", front_layer=1):
        x0, x1 = center_x - width / 2, center_x + width / 2
        z0, z1 = center_z - height / 2, center_z + height / 2
        self.add_prism_xz(((x0, z0), (x1, z0), (x1, z1), (x0, z1)),
                          front_y, back_y, material, front_layer, 0, 0)

    def normalize_origin(self):
        """Center the complete asset footprint at XY origin and ground at Z=0."""
        xs = [point[0] for point in self.points]
        ys = [point[1] for point in self.points]
        zs = [point[2] for point in self.points]
        offset_x = (min(xs) + max(xs)) * 0.5
        offset_y = (min(ys) + max(ys)) * 0.5
        offset_z = min(zs)
        self.points = [
            (x - offset_x, y - offset_y, z - offset_z)
            for x, y, z in self.points
        ]

    def create_mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.update()
        color_attr = mesh.color_attributes.new(
            name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
        for loop in mesh.loops:
            vertex = mesh.vertices[loop.vertex_index]
            tint = self.vertex_colors[loop.vertex_index]
            height = clamp01(vertex.co.z / TARGET_HEIGHT)
            light = 0.72 + 0.23 * max(0.0, loop.normal.dot(SUN)) + 0.10 * height
            color_attr.data[loop.index].color = (
                clamp01(tint[0] * light),
                clamp01(tint[1] * light),
                clamp01(tint[2] * light),
                1.0,
            )
        mesh.calc_loop_triangles()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def build_melee_minion(primary_color, seed=SEED, object_name="meleeMinion"):
    """Build one team variant. Geometry is independent of primary_color."""
    b = MeshBuilder(seed, primary_color)

    # Legs, boots and shin plates.
    for side in (-1, 1):
        x = side * 0.12
        b.add_limb((x, 0.015, 0.17), (x, 0.015, 0.69),
                   ((0.0, 0.075, 0.080), (1.0, 0.085, 0.085)),
                   "leather", 5)
        b.add_ellipsoid((x, -0.025, 0.10), (0.105, 0.165, 0.10),
                        "leather", 5, 2, False)
        shin = ((x - 0.075, 0.20), (x + 0.075, 0.20),
                (x + 0.090, 0.43), (x + 0.055, 0.49),
                (x - 0.055, 0.49), (x - 0.090, 0.43))
        b.add_prism_xz(shin, -0.125, -0.085, "steel", 1, 0, 0)

    # Tunic, chest plate, belt and the single central buckle.
    b.add_prism_xz(((-0.19, 0.68), (0.19, 0.68), (0.22, 0.86),
                    (0.18, 0.90), (-0.18, 0.90), (-0.22, 0.86)),
                   -0.135, 0.135, "team", 1, 0, 0)
    b.add_prism_xz(((-0.20, 0.84), (0.20, 0.84), (0.245, 1.16),
                    (0.18, 1.23), (-0.18, 1.23), (-0.245, 1.16)),
                   -0.145, 0.145, "leather", 1, 0, 0)
    b.add_prism_xz(((-0.17, 0.91), (0.17, 0.91), (0.19, 1.13),
                    (0.145, 1.18), (-0.145, 1.18), (-0.19, 1.13)),
                   -0.165, -0.14, "steel", 1, 0, 0)
    b.add_box_xz(0.0, 0.795, 0.43, 0.065, -0.18, 0.17,
                 "leather", 1)
    b.add_box_xz(0.0, 0.795, 0.085, 0.085, -0.205, -0.18,
                 "gold", 2)
    b.add_box_xz(0.0, 1.045, 0.075, 0.105, -0.185, -0.165,
                 "team", 2)

    # Neck and a single integrated helmet shell with brow, face guard and crest.
    b.add_ellipsoid((0.0, 0.0, 1.245), (0.095, 0.095, 0.075),
                    "leather", 5, 2, False)
    b.add_ellipsoid((0.0, 0.0, 1.43), (0.17, 0.155, 0.17),
                    "steel", 8, 2, True)
    b.add_box_xz(0.0, 1.365, 0.355, 0.075, -0.17, -0.135,
                 "steel", 2)
    b.add_prism_xz(((-0.105, 1.385), (0.105, 1.385), (0.092, 1.315),
                    (0.0, 1.285), (-0.092, 1.315)),
                   -0.195, -0.17, "steel", 1, 0, 0)
    b.add_box_xz(0.0, 1.365, 0.155, 0.018, -0.202, -0.195,
                 "dark", 0)
    b.add_prism_xz(((-0.035, 1.475), (0.035, 1.475),
                    (0.022, 1.585), (-0.022, 1.585)),
                   -0.035, 0.035, "team", 2, 0, 0)

    # Arms, shoulder pauldrons, wrist guards and hands.
    for side in (-1, 1):
        shoulder = (side * 0.235, 0.0, 1.145)
        wrist = (side * 0.405, -0.045, 0.765)
        b.add_ellipsoid((side * 0.255, 0.0, 1.17),
                        (0.125, 0.145, 0.105), "steel", 5, 2, True)
        b.add_limb(shoulder, wrist,
                   ((0.0, 0.075, 0.075), (1.0, 0.065, 0.065)),
                   "leather", 5)
        b.add_limb((side * 0.37, -0.035, 0.835), wrist,
                   ((0.0, 0.082, 0.075), (1.0, 0.073, 0.068)),
                   "steel", 5)
        hand_y = -0.285 if side > 0 else -0.085
        hand_z = 0.805 if side > 0 else 0.705
        b.add_ellipsoid((side * 0.415, hand_y, hand_z),
                        (0.068, 0.065, 0.065), "leather", 5, 2, False)
        # Small gold rivet on each shoulder; same generator and seed.
        b.add_ellipsoid((side * 0.255, -0.137, 1.18),
                        (0.022, 0.012, 0.022), "gold", 4, 2, True)

    # Two short rear pennants and their crossbar.
    b.add_limb((-0.205, 0.205, 1.245), (0.205, 0.205, 1.245),
               ((0.0, 0.012, 0.012), (1.0, 0.012, 0.012)),
               "gold", 4)
    left_flag = ((-0.19, 1.225), (-0.10, 1.225), (-0.10, 1.045),
                 (-0.145, 1.075), (-0.19, 1.045))
    right_flag = ((0.10, 1.225), (0.19, 1.225), (0.19, 1.045),
                  (0.145, 1.075), (0.10, 1.045))
    b.add_prism_xz(left_flag, 0.215, 0.245, "team", 1, 0, 0)
    b.add_prism_xz(right_flag, 0.215, 0.245, "team", 1, 0, 0)

    # Shield on the left: dark outer body, team-color inset and raised boss.
    shield_x, shield_z = -0.425, 0.795
    shield_outline = (
        (shield_x, shield_z - 0.205),
        (shield_x + 0.105, shield_z - 0.125),
        (shield_x + 0.145, shield_z + 0.045),
        (shield_x + 0.12, shield_z + 0.155),
        (shield_x - 0.12, shield_z + 0.155),
        (shield_x - 0.145, shield_z + 0.045),
        (shield_x - 0.105, shield_z - 0.125),
    )
    b.add_prism_xz(shield_outline, -0.315, -0.245, "steel", 1, 0, 0)
    inset = tuple((shield_x + (x - shield_x) * 0.77,
                   shield_z + (z - shield_z) * 0.77)
                  for x, z in shield_outline)
    b.add_prism_xz(inset, -0.337, -0.315, "team", 1, 0, 0)
    b.add_ellipsoid((shield_x, -0.36, shield_z),
                    (0.052, 0.026, 0.061), "gold", 5, 2, True)

    # Sword on the right: pointed blade, cross guard, grip and pommel.
    sword_x = 0.425
    blade = ((sword_x - 0.032, 0.955), (sword_x + 0.032, 0.955),
             (sword_x + 0.028, 1.265), (sword_x, 1.345),
             (sword_x - 0.028, 1.265))
    b.add_prism_xz(blade, -0.315, -0.255, "steel", 2, 0, 0)
    b.add_box_xz(sword_x, 0.935, 0.19, 0.035, -0.315, -0.245,
                 "gold", 2)
    b.add_limb((sword_x, -0.275, 0.735), (sword_x, -0.275, 0.925),
               ((0.0, 0.026, 0.026), (1.0, 0.026, 0.026)),
               "leather", 6)
    b.add_ellipsoid((sword_x, -0.275, 0.715),
                    (0.037, 0.037, 0.037), "gold", 5, 2, True)

    b.normalize_origin()
    obj = b.create_mesh(object_name)
    obj["asset_id"] = "meleeMinion"
    obj["primary_color"] = [float(c) for c in primary_color]
    return obj, b


def convert_vector(vector):
    """Convert Blender Z-up coordinates to runtime Y-up coordinates."""
    return tuple(round(float(v), 4) for v in (vector.x, vector.z, -vector.y))


def export_mesh(mesh):
    mesh.update()
    mesh.calc_loop_triangles()
    colors = mesh.color_attributes.get("COLOR_0")
    if colors is None:
        raise ValueError("COLOR_0 corner color attribute is missing")
    data = {"positions": [], "normals": [], "colors": [], "indices": []}
    seen = {}
    for triangle in mesh.loop_triangles:
        for loop_index in triangle.loops:
            loop = mesh.loops[loop_index]
            position = convert_vector(mesh.vertices[loop.vertex_index].co)
            normal = convert_vector(loop.normal)
            color = tuple(round(float(v), 4)
                          for v in colors.data[loop_index].color[:3])
            key = (position, normal, color)
            if key not in seen:
                seen[key] = len(seen)
                data["positions"].extend(position)
                data["normals"].extend(normal)
                data["colors"].extend(color)
            data["indices"].append(seen[key])
    return data, len(mesh.loop_triangles), len(seen)


def validate_payload(data, triangles, label):
    if triangles > MAX_TRIANGLES_PER_VARIANT:
        raise ValueError(
            "%s has %d triangles; limit is %d" %
            (label, triangles, MAX_TRIANGLES_PER_VARIANT))
    if len(data["positions"]) != len(data["normals"]):
        raise ValueError("position/normal component counts differ")
    if len(data["positions"]) != len(data["colors"]):
        raise ValueError("position/color component counts differ")
    if len(data["indices"]) != triangles * 3:
        raise ValueError("index count does not match triangle count")
    vertex_count = len(data["positions"]) // 3
    if any(index < 0 or index >= vertex_count for index in data["indices"]):
        raise ValueError("index outside exported vertex range")
    values = data["positions"] + data["normals"] + data["colors"]
    if any(not math.isfinite(value) for value in values):
        raise ValueError("non-finite value found in exported mesh")
    return 0


def make_vertex_color_material():
    material = bpy.data.materials.new("MeleeMinion_COLOR_0_Preview")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    vertex_color = nodes.new("ShaderNodeVertexColor")
    vertex_color.layer_name = "COLOR_0"
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.86
    material.node_tree.links.new(vertex_color.outputs["Color"],
                                 shader.inputs["Base Color"])
    return material


def runtime_dimensions(obj):
    vertices = obj.data.vertices
    min_x = min(vertex.co.x for vertex in vertices)
    max_x = max(vertex.co.x for vertex in vertices)
    min_y = min(vertex.co.y for vertex in vertices)
    max_y = max(vertex.co.y for vertex in vertices)
    min_z = min(vertex.co.z for vertex in vertices)
    max_z = max(vertex.co.z for vertex in vertices)
    return [round(max_x - min_x, 4), round(max_z - min_z, 4),
            round(max_y - min_y, 4)], min_z, max_z


def render_previews(obj, variant_name, triangles, exported_vertices,
                    primary_color, export_bytes, nan_count):
    """Render four reference views and write a pipeline-style manifest."""
    scene = bpy.context.scene
    destination = PREVIEW_ROOT / variant_name
    destination.mkdir(parents=True, exist_ok=True)

    for other in scene.objects:
        other.hide_render = other != obj

    target = Vector((0.0, 0.0, TARGET_HEIGHT * 0.5))
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("MeleeMinionStudio_" + variant_name)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (
        0.14, 0.18, 0.23, 1.0)

    light = bpy.data.lights.new("MeleeMinionKey_" + variant_name, "AREA")
    light.energy = 950
    light.size = 4.0
    lamp = bpy.data.objects.new("MeleeMinionKey_" + variant_name, light)
    scene.collection.objects.link(lamp)
    lamp.location = target + Vector((-3.0, -4.0, 5.0))
    lamp.rotation_euler = (target - lamp.location).to_track_quat(
        "-Z", "Y").to_euler()

    camera_data = bpy.data.cameras.new("MeleeMinionCamera_" + variant_name)
    camera_data.type = "ORTHO"
    camera = bpy.data.objects.new(
        "MeleeMinionCamera_" + variant_name, camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera

    views = (
        ("hero", (3.2, -5.0, 2.4), 2.55),
        ("front", (0.0, -5.0, 0.0), 2.15),
        ("side", (5.0, 0.0, 0.0), 2.15),
        ("top", (0.0, 0.0, 5.0), 2.15),
    )
    preview_files = []
    for view_name, eye, scale in views:
        camera.location = target + Vector(eye)
        camera.rotation_euler = (target - camera.location).to_track_quat(
            "-Z", "Y").to_euler()
        camera_data.ortho_scale = scale
        output_path = destination / (view_name + ".png")
        scene.render.filepath = str(output_path)
        bpy.ops.render.render(write_still=True)
        preview_files.append(output_path.name)

    dimensions, _, _ = runtime_dimensions(obj)
    missing = [path for path in bpy.utils.blend_paths(absolute=True)
               if not Path(path).exists()]
    variant_manifest = {
        "category": "field-unit",
        "name": variant_name,
        "objects": sum(o.type == "MESH" and not o.hide_render
                        for o in scene.objects),
        "triangles": triangles,
        "trianglesPerInstance": triangles,
        "exportedVertices": exported_vertices,
        "materials": len(obj.data.materials),
        "dimensionsXYZ": dimensions,
        "vertexColors": "COLOR_0" in obj.data.color_attributes,
        "missingExternalFiles": len(missing),
        "nanCount": nan_count,
        "budget": MAX_TRIANGLES_PER_VARIANT,
        "instances": DEFAULT_INSTANCE_BUDGET,
        "instanceTriangles": triangles * DEFAULT_INSTANCE_BUDGET,
        "replacedTriangles": None,
        "replacementMode": "asset-export-only",
        "netInstanceDelta": None,
        "seed": SEED,
        "exportBytes": export_bytes,
        "pendingRender3dWire": True,
        "primaryColor": list(primary_color),
        "previewFiles": preview_files,
        "replacementAccountingNote": (
            "Runtime minion baseline was not supplied; net replacement delta is unknown."
        ),
    }
    (destination / "manifest.json").write_text(
        json.dumps(variant_manifest, indent=2, allow_nan=False) + "\n",
        encoding="utf8")
    return destination, preview_files


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    blue_obj, _ = build_melee_minion(PRIMARY_COLOR_BLUE, SEED, "meleeMinion")
    red_obj, _ = build_melee_minion(PRIMARY_COLOR_RED, SEED, "meleeMinionRed")

    preview_material = make_vertex_color_material()
    blue_obj.data.materials.append(preview_material)
    red_obj.data.materials.append(preview_material)

    blue_data, blue_triangles, blue_vertices = export_mesh(blue_obj.data)
    red_data, red_triangles, red_vertices = export_mesh(red_obj.data)
    validate_payload(blue_data, blue_triangles, "meleeMinion")
    validate_payload(red_data, red_triangles, "meleeMinionRed")

    # The two team variants must differ only in their baked vertex colors.
    for field in ("positions", "normals", "indices"):
        if blue_data[field] != red_data[field]:
            raise ValueError("team variants unexpectedly differ in %s" % field)
    if blue_triangles != red_triangles:
        raise ValueError("team variants have different triangle counts")

    dimensions, min_z, max_z = runtime_dimensions(blue_obj)
    height = max_z - min_z
    if abs(height - TARGET_HEIGHT) > 0.001:
        raise ValueError("expected height %.3f m, got %.4f m" %
                         (TARGET_HEIGHT, height))
    if abs(min_z) > 0.001:
        raise ValueError("asset ground plane is not at local z=0")

    instance_triangles = blue_triangles * DEFAULT_INSTANCE_BUDGET
    one_wave_triangles = blue_triangles * ONE_WAVE_INSTANCES
    nan_count = 0
    for payload in (blue_data, red_data):
        for values in payload.values():
            nan_count += sum(1 for value in values
                             if isinstance(value, float) and not math.isfinite(value))
    if nan_count:
        raise ValueError("manifest nanCount is non-zero")

    assets = {
        "meleeMinion": blue_data,
        "meleeMinionRed": red_data,
    }
    payload = json.dumps(assets, separators=(",", ":"), allow_nan=False)
    ASSET_OUTPUT.write_text(payload, encoding="utf8")
    export_bytes = ASSET_OUTPUT.stat().st_size

    js_written = False
    if LOADER_TEMPLATE.is_file():
        template = LOADER_TEMPLATE.read_text(encoding="utf8")
        if "__ASSETS__" not in template:
            raise ValueError("loader.js.in does not contain __ASSETS__ placeholder")
        JS_OUTPUT.write_text(template.replace("__ASSETS__", payload),
                             encoding="utf8")
        js_written = True

    preview_dirs = []
    preview_files = {}
    if RENDER_PREVIEWS:
        for obj, name, triangles, vertices, color in (
            (blue_obj, "meleeMinionBlue", blue_triangles,
             blue_vertices, PRIMARY_COLOR_BLUE),
            (red_obj, "meleeMinionRed", red_triangles,
             red_vertices, PRIMARY_COLOR_RED),
        ):
            directory, files = render_previews(
                obj, name, triangles, vertices, color, export_bytes, nan_count)
            preview_dirs.append(str(directory.relative_to(ROOT)))
            preview_files[name] = files

    manifest = {
        "asset": "meleeMinion",
        "category": "field-unit",
        "variants": {
            "blue": {
                "key": "meleeMinion",
                "primaryColor": list(PRIMARY_COLOR_BLUE),
                "triangles": blue_triangles,
                "exportedVertices": blue_vertices,
            },
            "red": {
                "key": "meleeMinionRed",
                "primaryColor": list(PRIMARY_COLOR_RED),
                "triangles": red_triangles,
                "exportedVertices": red_vertices,
            },
        },
        "coordinateSystem": {
            "authoring": "Blender Z-up",
            "runtime": "Y-up",
            "conversion": "(x, y, z) -> (x, z, -y)",
            "unitScale": "1 Blender unit = 1 meter",
            "facing": "+Z",
        },
        "origin": "bottom-center of the complete asset bounds at (0, 0, 0)",
        "dimensionsRuntimeXYZ": dimensions,
        "heightMeters": round(height, 4),
        "vertexColors": {"attribute": "COLOR_0", "domain": "CORNER"},
        "textures": 0,
        "materials": 1,
        "budget": MAX_TRIANGLES_PER_VARIANT,
        "instances": DEFAULT_INSTANCE_BUDGET,
        "trianglesPerInstance": blue_triangles,
        "instanceTriangles": instance_triangles,
        "oneWaveInstances": ONE_WAVE_INSTANCES,
        "oneWaveSceneTriangles": one_wave_triangles,
        "replacedTriangles": None,
        "replacementMode": "asset-export-only",
        "netInstanceDelta": None,
        "replacementAccountingNote": (
            "Runtime minion baseline was not supplied; net replacement delta is unknown."
        ),
        "seed": SEED,
        "exportBytes": export_bytes,
        "pendingRender3dWire": True,
        "scenery": None,
        "buildings": None,
        "maxTrianglesPerVariant": MAX_TRIANGLES_PER_VARIANT,
        "instanceAccounting": {
            "assumption": "3 lanes x 3 melee minions per side x 2 sides per wave",
            "oneWaveInstances": ONE_WAVE_INSTANCES,
            "oneWaveSceneTriangles": one_wave_triangles,
            "twoOverlappingWavesInstances": DEFAULT_INSTANCE_BUDGET,
            "twoOverlappingWavesSceneTriangles": instance_triangles,
            "formula": "trianglesPerInstance x activeInstances",
        },
        "exportedVariantGeometryTriangles": blue_triangles + red_triangles,
        "sceneTrianglesAtInstanceBudget": instance_triangles,
        "nanCount": nan_count,
        "previewDirectories": preview_dirs,
        "previewFiles": preview_files,
        "outputs": ([ASSET_OUTPUT.name] + ([JS_OUTPUT.name] if js_written else [])
                    + [MANIFEST_OUTPUT.name]),
        "loaderTemplateUsed": js_written,
    }
    MANIFEST_OUTPUT.write_text(
        json.dumps(manifest, indent=2, allow_nan=False) + "\n",
        encoding="utf8")

    print("meleeMinion triangles:", blue_triangles)
    print("meleeMinion exported vertices:", blue_vertices)
    print("one-wave scene triangles:", one_wave_triangles)
    print("two-wave scene triangles:", instance_triangles)
    print("runtime dimensions XYZ:", dimensions)
    print("wrote:", ASSET_OUTPUT)
    if js_written:
        print("wrote:", JS_OUTPUT)
    print("wrote:", MANIFEST_OUTPUT)


if __name__ == "__main__":
    main()
