"""Generate a low-poly, vertex-coloured jungle wall for the Starfall WebGL2 pipeline.

Run:
  blender -b --factory-startup --python-exit-code 1 --python gen_jungle_wall.py

Outputs are written beside this script: jungleWall.json and manifest.json.
Coordinates in Blender are Z-up; exported runtime coordinates are Y-up.
No textures, external assets, absolute paths, exec/eval, or third-party code.
"""
import json
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

# ----------------------------- Parameters -----------------------------
SEED = 174
LENGTH = 4.0
HEIGHT = 2.2
THICKNESS = 1.2
INSTANCE_COUNT = 24
MAX_TRIANGLES = 600

# Density controls are deterministic and deliberately kept low-poly.
ROCK_COLUMNS = 5
ROCK_ROWS = 3
PEBBLE_COUNT = 5
LEAF_CLUSTER_COUNT = 5

# Linear vertex colours: dark base, body, and worn/highlight tones.
STONE_DARK = (0.19, 0.205, 0.19)
STONE_BODY = (0.39, 0.405, 0.37)
STONE_LIGHT = (0.58, 0.57, 0.49)
MOSS_DARK = (0.13, 0.22, 0.12)
MOSS_BODY = (0.28, 0.39, 0.19)
MOSS_LIGHT = (0.48, 0.56, 0.27)
LEAF_DARK = (0.12, 0.24, 0.11)
LEAF_BODY = (0.24, 0.42, 0.17)
LEAF_LIGHT = (0.43, 0.58, 0.23)
SUN = Vector((-0.45, -0.35, 0.82)).normalized()

HERE = Path(__file__).resolve().parent


class MeshBuilder:
    def __init__(self):
        self.vertices = []
        self.faces = []
        self.face_tints = []

    def add_vertex(self, xyz):
        self.vertices.append(tuple(float(v) for v in xyz))
        return len(self.vertices) - 1

    def add_face(self, indices, tint):
        self.faces.append(tuple(indices))
        self.face_tints.append(tuple(tint))

    def prism(self, cx, cy, z0, z1, sx, sy, rng, tint, taper=0.88, wobble=0.10, sides=8):
        """Bevelled, irregular low-poly rock block with an inset upper ring."""
        phase = rng.uniform(-0.12, 0.12)
        footprint = []
        # A clipped-rectangle/octagonal outline gives broad planar rock faces.
        for i in range(sides):
            a = tau * i / sides + phase
            ca, sa = cos(a), sin(a)
            denom = max(abs(ca), abs(sa), 1e-6)
            scale = 1.0 / denom
            jitter = rng.uniform(1.0 - wobble, 1.0 + wobble)
            footprint.append((cx + ca * sx * 0.5 * scale * jitter,
                              cy + sa * sy * 0.5 * scale * jitter))
        lower, upper = [], []
        for x, y in footprint:
            lower.append(self.add_vertex((x, y, z0 + rng.uniform(-0.025, 0.025))))
            upper.append(self.add_vertex((cx + (x-cx)*taper,
                                          cy + (y-cy)*taper,
                                          z1 + rng.uniform(-0.045, 0.045))))
        n = len(footprint)
        # Side quads are triangulated by Blender; alternating tints create hand-painted facets.
        for i in range(n):
            j = (i + 1) % n
            shade = rng.uniform(0.84, 1.04)
            self.add_face((lower[i], lower[j], upper[j], upper[i]),
                          tuple(min(1.0, c * shade) for c in tint))
        self.add_face(tuple(reversed(lower)), tuple(c * 0.62 for c in tint))
        self.add_face(tuple(upper), tuple(min(1.0, c * 1.08) for c in tint))

    def wedge(self, points, tint):
        ids = [self.add_vertex(p) for p in points]
        self.add_face(ids, tint)

    def leaf(self, base, tip, width, tint, rng):
        """A two-triangle folded leaf blade, with a raised central ridge."""
        b = Vector(base)
        t = Vector(tip)
        axis = t - b
        side = axis.cross(Vector((0.0, 1.0, 0.0)))
        if side.length < 1e-5:
            side = axis.cross(Vector((1.0, 0.0, 0.0)))
        side.normalize()
        side *= width * 0.5
        mid = b.lerp(t, 0.48) + Vector((0.0, 0.0, rng.uniform(0.025, 0.07)))
        left = self.add_vertex(b - side)
        right = self.add_vertex(b + side)
        peak = self.add_vertex(mid)
        end = self.add_vertex(t)
        self.add_face((left, peak, end), tint)
        self.add_face((peak, right, end), tuple(min(1.0, c * 1.12) for c in tint))

    def build_object(self, name):
        # Fit the generated organic silhouette to the exact requested envelope.
        # This preserves the base plane and centres the asset in X/Y.
        mins = [min(v[i] for v in self.vertices) for i in range(3)]
        maxs = [max(v[i] for v in self.vertices) for i in range(3)]
        spans = [maxs[i] - mins[i] for i in range(3)]
        targets = (LENGTH, THICKNESS, HEIGHT)
        fitted = []
        for v in self.vertices:
            fitted.append(((v[0] - (mins[0] + maxs[0]) * 0.5) * targets[0] / spans[0],
                           (v[1] - (mins[1] + maxs[1]) * 0.5) * targets[1] / spans[1],
                           (v[2] - mins[2]) * targets[2] / spans[2]))
        self.vertices = fitted
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        colors = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
        for poly in mesh.polygons:
            tint = Vector(self.face_tints[poly.index])
            for loop_index in poly.loop_indices:
                loop = mesh.loops[loop_index]
                normal = loop.normal
                z = mesh.vertices[loop.vertex_index].co.z
                height_light = 0.92 + 0.08 * max(0.0, min(1.0, z / HEIGHT))
                directional = 0.82 + 0.24 * max(0.0, normal.dot(SUN))
                c = tint * height_light * directional
                colors.data[loop_index].color = (c.x, c.y, c.z, 1.0)
        return obj, colors


def build_wall():
    rng = Random(SEED)
    m = MeshBuilder()

    # Three staggered rock courses. The rear course is taller and set inward;
    # the front course is broken into projecting, chamfered buttresses.
    col_w = LENGTH / ROCK_COLUMNS
    for row in range(ROCK_ROWS):
        for col in range(ROCK_COLUMNS):
            stagger = 0.5 * (row % 2)
            x = -LENGTH * 0.5 + (col + 0.5 + stagger * 0.32) * col_w
            x = max(-LENGTH * 0.5 + 0.34, min(LENGTH * 0.5 - 0.34, x))
            y = (-0.28, 0.16, 0.34)[row]
            base_z = (0.02, 0.47, 0.98)[row]
            top_z = (0.66, 1.25, 1.76)[row]
            # Broken skyline; central blocks rise higher, ends step down.
            top_z += (0.12 if col in (1, 3) else -0.04) + rng.uniform(-0.10, 0.10)
            sx = col_w * rng.uniform(0.88, 1.08)
            sy = (0.62, 0.68, 0.54)[row] * rng.uniform(0.88, 1.05)
            z1 = min(HEIGHT - 0.22, top_z)
            tint = (STONE_DARK, STONE_BODY, STONE_BODY)[row]
            m.prism(x, y, base_z, z1, sx, sy, rng, tint,
                    taper=rng.uniform(0.80, 0.94), wobble=0.075, sides=8)

    # Continuous irregular moss/grass cap, in five broad sloping panels.
    # Front and rear edges are offset to create a readable turf overhang.
    for i in range(ROCK_COLUMNS):
        x0 = -LENGTH * 0.5 + i * col_w
        x1 = x0 + col_w
        z0 = 1.69 + rng.uniform(-0.07, 0.07)
        z1 = 1.72 + rng.uniform(-0.08, 0.08)
        front0, front1 = -0.56, -0.52
        back0, back1 = 0.57, 0.55
        a = m.add_vertex((x0, front0, z0 - 0.16))
        b = m.add_vertex((x1, front1, z1 - 0.16))
        c = m.add_vertex((x1, back1, z1))
        d = m.add_vertex((x0, back0, z0))
        e = m.add_vertex((x0, front0 + 0.10, z0 + 0.04))
        f = m.add_vertex((x1, front1 + 0.10, z1 + 0.04))
        g = m.add_vertex((x1, back1 - 0.08, z1 + 0.035))
        h = m.add_vertex((x0, back0 - 0.08, z0 + 0.035))
        m.add_face((a, b, f, e), MOSS_DARK)
        m.add_face((e, f, g, h), MOSS_BODY)
        m.add_face((h, g, c, d), MOSS_LIGHT)

    # Small loose stones at the toe and at two broken wall shoulders.
    for i in range(PEBBLE_COUNT):
        x = rng.uniform(-1.78, 1.78)
        y = rng.choice((-0.53, 0.50))
        z = rng.uniform(0.04, 0.16)
        size = rng.uniform(0.13, 0.24)
        m.prism(x, y, z, z + size, size * 1.35, size * 0.95, rng,
                tuple(c * 0.88 for c in STONE_BODY), taper=0.76, wobble=0.14, sides=6)

    # Mossy shoulder wedges break the straight silhouette at the two ends.
    for side in (-1, 1):
        x = side * 1.72
        m.wedge(((x, -0.49, 0.76), (x + side * 0.30, -0.40, 0.90),
                 (x + side * 0.12, -0.05, 1.20)), MOSS_BODY)
        m.wedge(((x, -0.49, 0.76), (x + side * 0.12, -0.05, 1.20),
                 (x - side * 0.06, 0.24, 1.18)), MOSS_DARK)

    # Compact leaf tufts: each blade is two triangles; deterministic placement.
    for cluster in range(LEAF_CLUSTER_COUNT):
        x = -1.55 + cluster * 0.77 + rng.uniform(-0.12, 0.12)
        y = rng.choice((-0.48, 0.48))
        z = rng.uniform(0.45, 1.50)
        for blade in range(3):
            angle = rng.uniform(-0.95, 0.95)
            reach = rng.uniform(0.18, 0.30)
            tip = (x + sin(angle) * reach, y + rng.uniform(-0.08, 0.08), z + reach * rng.uniform(0.60, 1.05))
            base = (x, y, z)
            m.leaf(base, tip, rng.uniform(0.055, 0.085),
                   (LEAF_DARK, LEAF_BODY, LEAF_LIGHT)[blade], rng)

    obj, colors = m.build_object("jungleWall")
    obj.name = "jungleWall"
    obj.data.name = "jungleWall"
    return obj, colors


def export_indexed_mesh(obj, colors):
    mesh = obj.data
    mesh.calc_loop_triangles()

    def convert(v):
        # Same right-handed Z-up -> Y-up mapping as gen_map_pieces.py.
        return tuple(round(a, 4) for a in (v.x, v.z, -v.y))

    data = {"positions": [], "normals": [], "colors": [], "indices": []}
    seen = {}
    for tri in mesh.loop_triangles:
        for loop_index in tri.loops:
            loop = mesh.loops[loop_index]
            position = convert(mesh.vertices[loop.vertex_index].co)
            normal = convert(loop.normal)
            color = tuple(round(a, 4) for a in colors.data[loop_index].color[:3])
            key = (position, normal, color)
            if key not in seen:
                seen[key] = len(seen)
                data["positions"].extend(position)
                data["normals"].extend(normal)
                data["colors"].extend(color)
            data["indices"].append(seen[key])
    return data, len(mesh.loop_triangles), len(seen)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    obj, colors = build_wall()
    data, triangle_count, vertex_count = export_indexed_mesh(obj, colors)

    if triangle_count > MAX_TRIANGLES:
        raise RuntimeError("Triangle budget exceeded: %d > %d" % (triangle_count, MAX_TRIANGLES))
    # All three attributes are flattened scalar arrays: XYZ, XYZ, and RGB.
    # The exporter appends one position/normal/colour triple for each unique
    # (position, normal, colour) corner key, so their vertex counts must match.
    scalar_lengths = {
        "positions": len(data["positions"]),
        "normals": len(data["normals"]),
        "colors": len(data["colors"]),
    }
    if any(length % 3 for length in scalar_lengths.values()):
        raise RuntimeError("Indexed mesh attribute arrays must contain scalar triples: %r" % scalar_lengths)

    vertex_counts = {name: length // 3 for name, length in scalar_lengths.items()}
    if len(set(vertex_counts.values())) != 1:
        raise RuntimeError("Position/normal/color vertex counts differ: %r" % vertex_counts)
    if len(data["indices"]) != triangle_count * 3:
        raise RuntimeError("Index count does not match triangle count")
    if data["indices"] and (min(data["indices"]) < 0 or max(data["indices"]) >= vertex_counts["positions"]):
        raise RuntimeError("Index references a vertex outside the exported attribute arrays")

    json_path = HERE / "jungleWall.json"
    json_path.write_text(json.dumps({"jungleWall": data}, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf8")

    # Bounds are reported in runtime X/Y/Z order after exact-envelope fitting.
    dims = [round(obj.dimensions[i], 4) for i in (0, 2, 1)]
    bbox = {
        "min": [-LENGTH / 2, 0.0, -THICKNESS / 2],
        "max": [LENGTH / 2, HEIGHT, THICKNESS / 2],
        "dimensions": dims,
    }
    # The mesh contains intentionally open foliage/turf sheets. Report the
    # envelope volume, not a misleading watertight-solid volume.
    volume = round(LENGTH * HEIGHT * THICKNESS, 5)
    instance_triangles = triangle_count * INSTANCE_COUNT
    manifest = {
        "name": "jungleWall",
        "seed": SEED,
        "triangles": triangle_count,
        "indexedVertices": vertex_count,
        "maxTrianglesPerInstance": MAX_TRIANGLES,
        "dimensionsRuntimeXYZ": dims,
        "boundingBoxRuntimeXYZ": bbox,
        "boundingBoxVolumeCubicMeters": volume,
        "volumeNote": "Envelope volume; mesh is intentionally non-watertight because foliage and turf include open sheets.",
        "vertexColors": "COLOR_0",
        "textures": 0,
        "instances": INSTANCE_COUNT,
        "instanceTrianglesGross": instance_triangles,
        "existingWallTrianglesPerInstance": None,
        "netTriangleDelta": None,
        "netDeltaNote": "Existing procedural wall triangle count was not provided; gross replacement asset count is reported instead.",
        "arrays": {
            "positionsScalars": len(data["positions"]),
            "normalsScalars": len(data["normals"]),
            "colorsScalars": len(data["colors"]),
            "indices": len(data["indices"]),
        },
    }
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False) + "\n", encoding="utf8")

    print("jungleWall:", triangle_count, "triangles,", vertex_count, "indexed vertices")
    print("24 instances gross:", instance_triangles, "triangles")
    print("JSON:", json_path)
    print("Manifest:", HERE / "manifest.json")


def mesh_volume(mesh):
    # Blender's mesh.calc_volume is available in supported Blender 3.x/4.x.
    if hasattr(mesh, "calc_volume"):
        return mesh.calc_volume()
    # Fallback: signed tetrahedron sum over triangulated polygons.
    mesh.calc_loop_triangles()
    total = 0.0
    for tri in mesh.loop_triangles:
        a, b, c = (mesh.vertices[i].co for i in tri.vertices)
        total += a.dot(b.cross(c)) / 6.0
    return abs(total)


if __name__ == "__main__":
    main()
