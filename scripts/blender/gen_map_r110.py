"""r110 Blender procedural map & base-building asset generator.

Run the twelve-piece build with Blender 4.5+:
  sh scripts/build-blender.sh

Eleven procedural pieces can also regenerate preview PNGs and JSON.
The remaining piece uses the preserved, shipped r177 mesh; its authoring experiment
is not a byte-equivalent source. To regenerate procedural previews, run:
  blender -b --factory-startup --python-exit-code 1 --python scripts/blender/gen_map_r110.py

Coordinate convention:
- Built in Blender right-handed Z-up (+Y points inland/upstairs for laneSteps & riverBank).
- Exported to runtime right-handed Y-up via (x, z, -y).
- Vertex colors baked into COLOR_0 corner attribute (no external textures).
- All geometry uses deterministic per-piece RNG seeds.
"""
from base64 import b64decode, b64encode
from hashlib import sha256
import json
from math import cos, sin, tau
from pathlib import Path
import zlib
import re
from random import Random
from struct import iter_unpack, pack, unpack_from
import sys
from tempfile import NamedTemporaryFile

import bpy
from mathutils import Vector

# Blender's --python launcher does not necessarily put this directory on sys.path.
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from props_r353 import build_jungle_rock as build_r353_rock, build_jungle_tree as build_r353_tree
from props_v3_r362 import BUILDERS as V3_BUILDERS, SPECS as V3_SPECS
from scene_accounting import synchronize_tower

REPO = Path(__file__).resolve().parents[2]
LOADER_TEMPLATE = Path(__file__).with_name("loader.js.in")
OUT_JS = REPO / "dist/blender-assets.js"
TOWER_JS = REPO / "dist/blender-assets-towers.js"
R353_PROPS = ("jungleRock", "jungleTree")
R353_SCRIPT = "scripts/blender/props_r353.py"
V3_VARIANTS = {
    "tree_forest": ("jungleTreeForest", "jungleTree"),
    "tree_river": ("jungleTreeRiver", "jungleTree"),
    "rock_cracked": ("jungleRockCracked", "jungleRock"),
    "rock_flat": ("jungleRockFlat", "jungleRock"),
}
V3_SCRIPT = "scripts/blender/props_v3_r362.py"
PREVIEW_ROOT = REPO / "assets/preview"

SUN = Vector((-0.45, -0.35, 0.82)).normalized()
SCENERY_FALLBACK = 89049  # Measured Renderer3D._buildScenery without BlenderAssets (seed 20261122)
SCENERY_BUDGET = 90000

# Instance counts & replaced procedural triangle counts (seed 20261122 / dist/sim.js MAP)
PIECE_META = {
    "laneSteps": {
        "category": "map_static",
        "budget": 2000,
        "instances": 3,
        "replacedTriangles": 270,  # r84 laneSteps: 3 * 90
        "replacementMode": "upgrade_wired",
        "seed": 11001,
    },
    "riverBank": {
        "category": "map_static",
        "budget": 2000,
        "instances": 6,
        "replacedTriangles": 456,  # r84 riverBank: 6 * 76
        "replacementMode": "upgrade_wired",
        "seed": 11002,
    },
    "grassWall": {
        "category": "grass_instance",
        "budget": 500,
        "instances": 854,
        "replacedTriangles": 411 * 15 + 443 * 18,  # 14,139 procedural addGrassTuft
        "replacementMode": "replace_wired",
        "seed": 11003,
    },
    "jungleRock": {
        "category": "map_static",
        "budget": 2000,
        "instances": 64,
        "replacedTriangles": 64 * 76,  # 4,864 procedural addRock
        "replacementMode": "replace_wired",
        "seed": 11004,
    },
    "jungleTree": {
        "category": "map_static",
        "budget": 2000,
        "instances": 120,
        "replacedTriangles": 120 * 190,  # 22,800 procedural addTree on walls
        "replacementMode": "replace_wired",
        "seed": 11005,
    },
    "crystalPedestal": {
        "category": "building",
        "budget": 5000,
        "instances": 2,  # blue + red cores in MAP.cores
        "replacedTriangles": 2 * 800,  # 1,600 procedural core(team).base
        "replacementMode": "replace_pending_wire",
        "seed": 11006,
    },
    "towerBase": {
        "category": "building",
        "budget": 5000,
        "instances": 18,  # 6 tier1 + 6 tier2 + 6 tier3 in MAP.towers
        "replacedTriangles": 6 * 432 + 12 * 464,  # 8,160 procedural tower(team, tier).base
        "replacementMode": "replace_pending_wire",
        "seed": 11007,
    },
}


def clamp01(x):
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


class Piece:
    def __init__(self, height_scale=0.45):
        self.points = []
        self.faces = []
        self.tints = []
        self.height_scale = height_scale

    def point(self, xyz, tint, wear=1.0):
        self.points.append(xyz)
        self.tints.append(Vector(tint) * wear)
        return len(self.points) - 1

    def stone(self, ring, center, tint, taper, rng, base_z=-0.045):
        """Open buried base with tapered beveled rim and separate cap center."""
        x, y, _ = center
        bottom = [self.point((a, b, base_z), tint, 0.72) for a, b, _ in ring]
        rim = [
            self.point(
                (x + (a - x) * taper, y + (b - y) * taper, z),
                tint,
                rng.uniform(0.88, 1.12),
            )
            for a, b, z in ring
        ]
        cap = self.point(center, tint, 1.04)
        for i in range(len(rim)):
            self.faces.extend([
                (bottom[i - 1], bottom[i], rim[i], rim[i - 1]),
                (rim[i - 1], rim[i], cap),
            ])

    def beveled_slab(self, outline, z_base, z_top, bevel, tint, rng, top_wear=1.05):
        """Extruded polygon with open buried bottom and beveled top nosing."""
        cx = sum(a for a, _ in outline) / len(outline)
        cy = sum(b for _, b in outline) / len(outline)
        bot = [self.point((a, b, z_base), tint, 0.72) for a, b in outline]
        shoulder = [
            self.point((a, b, z_top - bevel), tint, rng.uniform(0.90, 1.04))
            for a, b in outline
        ]
        taper = 0.965
        rim = [
            self.point(
                (cx + (a - cx) * taper, cy + (b - cy) * taper, z_top),
                tint,
                rng.uniform(0.96, 1.10),
            )
            for a, b in outline
        ]
        cap = self.point((cx, cy, z_top + 0.004), tint, top_wear)
        n = len(outline)
        for i in range(n):
            self.faces.append((bot[i - 1], bot[i], shoulder[i], shoulder[i - 1]))
            self.faces.append((shoulder[i - 1], shoulder[i], rim[i], rim[i - 1]))
            self.faces.append((rim[i - 1], rim[i], cap))

    def loft(self, rings, cap_bottom=False, cap_top=False, center_xy=(0.0, 0.0)):
        """Loft a list of (ring_vertex_indices, z, tint) tuples into outward-facing quads."""
        for k in range(1, len(rings)):
            prev, cur = rings[k - 1][0], rings[k][0]
            n = len(cur)
            for i in range(n):
                self.faces.append((prev[i - 1], prev[i], cur[i], cur[i - 1]))
        cx, cy = center_xy
        if cap_bottom:
            r0, z0, t0 = rings[0]
            c = self.point((cx, cy, z0), t0, 0.72)
            for i in range(len(r0)):
                self.faces.append((r0[i], r0[i - 1], c))
        if cap_top:
            rt, zt, tt = rings[-1]
            c = self.point((cx, cy, zt), tt, 1.06)
            for i in range(len(rt)):
                self.faces.append((rt[i - 1], rt[i], c))

    def ring_poly(self, sides, radius, z, tint, phase=0.0, cx=0.0, cy=0.0, wear=1.0, aspect=1.0):
        pts = []
        for i in range(sides):
            a = phase + i * tau / sides
            pts.append(
                self.point((cx + radius * cos(a), cy + radius * aspect * sin(a), z), tint, wear)
            )
        return (pts, z, tint)

    def box_prism(self, cx, cy, z0, z1, hx, hy, angle, tint, top_taper=0.92, cap_top=True, wear_top=1.06):
        """Rotated rectangular prism (open bottom) with subtle top taper."""
        ca, sa = cos(angle), sin(angle)
        corners = [(-hx, -hy), (hx, -hy), (hx, hy), (-hx, hy)]
        bot, top = [], []
        for lx, ly in corners:
            rx, ry = cx + lx * ca - ly * sa, cy + lx * sa + ly * ca
            bot.append(self.point((rx, ry, z0), tint, 0.76))
            tx = cx + (lx * top_taper) * ca - (ly * top_taper) * sa
            ty = cy + (lx * top_taper) * sa + (ly * top_taper) * ca
            top.append(self.point((tx, ty, z1), tint, wear_top))
        for i in range(4):
            self.faces.append((bot[i - 1], bot[i], top[i], top[i - 1]))
        if cap_top:
            self.faces.append((top[0], top[1], top[2], top[3]))

    def blade(self, bx, by, bz, angle, radius, height, width, sway, bend, root_c, mid_c, tip_c, folded=False):
        """Single or 2-segment curved grass/fern blade."""
        ca, sa = cos(angle), sin(angle)

        def pt(side, lift, fwd, col):
            d = radius + fwd
            t = width * side + sway * lift
            return self.point((bx + d * ca - t * sa, by + d * sa + t * ca, bz + lift * height), col)

        left = pt(1.0, -0.02, 0.0, root_c)
        right = pt(-1.0, -0.02, 0.0, root_c)
        tip = pt(0.0, 1.0, bend, tip_c)
        if folded:
            lmid = pt(0.76, 0.56, bend * 0.24, mid_c)
            rmid = pt(-0.76, 0.56, bend * 0.24, mid_c)
            self.faces.extend([(left, right, rmid, lmid), (lmid, rmid, tip)])
        else:
            self.faces.append((left, right, tip))

    def export(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.update()
        bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
        colors = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
        h_scale = self.height_scale
        for loop in mesh.loops:
            i = loop.vertex_index
            height = clamp01(mesh.vertices[i].co.z / h_scale)
            light = 0.68 + 0.28 * max(0.0, loop.normal.dot(SUN)) + 0.10 * height
            rgb = self.tints[i] * light
            colors.data[loop.index].color = (
                clamp01(rgb[0]),
                clamp01(rgb[1]),
                clamp01(rgb[2]),
                1.0,
            )

        # Right-handed Z-up to Y-up. Split only where a normal or colour differs.
        def convert(v):
            return tuple(round(a, 4) for a in (v.x, v.z, -v.y))

        mesh.calc_loop_triangles()
        data = dict(positions=[], normals=[], colors=[], indices=[])
        seen = {}
        for tri in mesh.loop_triangles:
            for j in tri.loops:
                loop = mesh.loops[j]
                p = convert(mesh.vertices[loop.vertex_index].co)
                n = convert(loop.normal)
                c = tuple(round(a, 4) for a in colors.data[j].color[:3])
                key = (p, n, c)
                if key not in seen:
                    seen[key] = len(seen)
                    data["positions"].extend(p)
                    data["normals"].extend(n)
                    data["colors"].extend(c)
                data["indices"].append(seen[key])
        print(f"{name:16s} pts={len(self.points):4d} verts={len(seen):4d} tris={len(mesh.loop_triangles):4d}")
        return data


# ---------------------------------------------------------------------------
# 1. Three-lane stone steps with carved curbstone edging (三路石阶收边)
# ---------------------------------------------------------------------------
def build_lane_steps(seed=11001):
    piece, rng = Piece(height_scale=0.35), Random(seed)
    # 3 staggered flagstone rows climbing toward +Y (runtime -Z) with beveled step nosing.
    for row, seam in enumerate((-0.56, 0.64, -0.18)):
        y = (row - 1) * 0.87
        h = 0.062 + row * 0.054
        for left, right in ((-3.58, seam - 0.032), (seam + 0.032, 3.58)):
            chip = rng.uniform(0.08, 0.20)
            outline = [
                (left + chip, y - 0.405),
                (right, y - 0.405),
                (right, y + 0.405),
                (left, y + 0.405),
                (left, y - 0.405 + chip),
            ]
            tint = Vector((0.58, 0.55, 0.48)) * rng.uniform(0.93, 1.04)
            piece.beveled_slab(outline, -0.045, h, 0.022, tint, rng)

    # Flanking stepped stone curbs (收边路缘石) along left/right lane edges.
    for side in (-1, 1):
        for row in range(3):
            y = (row - 1) * 0.87
            h_curb = 0.105 + row * 0.056
            x_in = side * 3.63
            x_out = side * 3.92
            a0, a1 = (x_in, x_out) if side > 0 else (x_out, x_in)
            curb_outline = [
                (a0, y - 0.415),
                (a1, y - 0.415),
                (a1, y + 0.415),
                (a0, y + 0.415),
            ]
            curb_tint = Vector((0.46, 0.47, 0.40)) * rng.uniform(0.93, 1.05)
            piece.stone(
                [(px, py, h_curb) for px, py in curb_outline],
                ((a0 + a1) * 0.5, y, h_curb + 0.014),
                curb_tint,
                0.88,
                rng,
                base_z=-0.045,
            )
    return piece


# ---------------------------------------------------------------------------
# 2. Riverbank retaining curb, cobble riprap & mossy shoulder (河岸收边)
# ---------------------------------------------------------------------------
def build_river_bank(seed=11002):
    piece, rng = Piece(height_scale=0.60), Random(seed)
    # 6-bay tileable embankment: X in [-3, +3] with matching end cross-sections.
    # -Y (runtime +Z) faces water; +Y (runtime -Z) blends into grassy shore.
    stations = [
        (-3.0,  0.00, 0.22),
        (-2.0, -0.16, 0.27),
        (-1.0,  0.06, 0.23),
        ( 0.0,  0.14, 0.20),
        ( 1.0, -0.10, 0.30),
        ( 2.0, -0.05, 0.26),
        ( 3.0,  0.00, 0.22),
    ]
    prev = None
    for x, off, h in stations:
        prof = [
            piece.point((x, -1.00 + off, -0.05), (0.21, 0.20, 0.16)),  # wet submerged toe
            piece.point((x, -0.38 + off, h * 0.68), (0.40, 0.37, 0.28)),  # retaining stone curb lip
            piece.point((x,  0.30 + off, h), (0.45, 0.43, 0.27)),  # mossy shoulder crest
            piece.point((x,  1.20, -0.03), (0.28, 0.42, 0.22)),  # landward turf skirt
        ]
        if prev:
            for i in range(3):
                piece.faces.append((prev[i], prof[i], prof[i + 1], prev[i + 1]))
        prev = prof

    # Primary shoreline retaining stones embedded along the curb.
    for x, y, size, sides in [
        (-2.22, -0.34, 0.68, 5),
        (-1.12, -0.54, 0.46, 5),
        (-0.12, -0.26, 0.54, 5),
        ( 0.92, -0.30, 0.76, 5),
        ( 2.18, -0.44, 0.56, 5),
    ]:
        ring = []
        for i in range(sides):
            ang = tau * i / sides + rng.uniform(-0.20, 0.20)
            ring.append((
                x + size * cos(ang),
                y + 0.72 * size * sin(ang),
                size * rng.uniform(0.38, 0.62),
            ))
        piece.stone(ring, (x, y, 0.72 * size), (0.43, 0.46, 0.42), 0.70, rng)

    # Low waterline riprap cobbles reinforcing the submerged toe.
    for x, y, size in [(-2.65, -0.68, 0.28), (-0.62, -0.66, 0.26), (1.58, -0.68, 0.30), (2.68, -0.62, 0.25)]:
        ring = [
            (x + size * cos(tau * i / 4 + 0.35), y + 0.75 * size * sin(tau * i / 4 + 0.35), size * 0.45)
            for i in range(4)
        ]
        piece.stone(ring, (x, y, size * 0.56), (0.34, 0.36, 0.33), 0.68, rng)

    # Two small bankside sedge/reed tufts tucked beside stones.
    for rx, ry in [(-1.58, 0.08), (1.52, 0.02)]:
        for k in range(3):
            a = rng.uniform(0, tau)
            piece.blade(
                rx, ry, 0.14, a, 0.05, rng.uniform(0.34, 0.48), 0.055,
                rng.uniform(-0.04, 0.04), 0.14,
                (0.16, 0.34, 0.15), (0.28, 0.50, 0.19), (0.44, 0.62, 0.24),
                folded=False,
            )
    return piece


# ---------------------------------------------------------------------------
# 3. High-density jungle brush wall cell (野区草墙密度 — 12 blades in 16 tris)
# ---------------------------------------------------------------------------
def build_grass_wall(seed=11003):
    # Fits the existing 0.695 grid pitch in render3d.js.
    # 2 tall arched 2-segment crown blades (6 tris) + 10 broad overlapping wall blades (10 tris) = 16 tris.
    # +50% more blades than r88 (12 vs 8) at identical 16-triangle budget -> dense silhouette with zero budget hike!
    piece, rng = Piece(height_scale=1.35), Random(seed)
    root_dark = (0.10, 0.29, 0.13)
    mid_green = (0.27, 0.52, 0.18)

    # 2 hero tall curved crown blades near center-inner ring
    for i in range(2):
        a = i * tau / 2 + rng.uniform(0.25, 0.75)
        r = rng.uniform(0.06, 0.14)
        h = rng.uniform(1.18, 1.38)
        w = rng.uniform(0.15, 0.18)
        sway = rng.uniform(-0.14, 0.14)
        tip_c = (0.58, 0.74, 0.26) if i == 0 else (0.46, 0.68, 0.22)
        piece.blade(0.0, 0.0, 0.0, a, r, h, w, sway, 0.32, root_dark, mid_green, tip_c, folded=True)

    # 10 wide staggered wall blades arranged in inner (4) + outer (6) rings to seal gaps
    for i in range(10):
        outer = i >= 4
        ring_idx = (i - 4) if outer else i
        ring_n = 6 if outer else 4
        a = tau * ring_idx / ring_n + (0.31 if outer else 0.08) + rng.uniform(-0.18, 0.18)
        r = rng.uniform(0.22, 0.34) if outer else rng.uniform(0.08, 0.18)
        h = rng.uniform(0.76, 1.12) if outer else rng.uniform(1.02, 1.28)
        w = rng.uniform(0.17, 0.22) if outer else rng.uniform(0.16, 0.20)
        sway = rng.uniform(-0.13, 0.13)
        bend = rng.uniform(0.24, 0.36) if outer else rng.uniform(0.16, 0.26)
        tip_c = (0.62, 0.75, 0.28) if (i % 3 == 0) else (0.44, 0.67, 0.22)
        piece.blade(0.0, 0.0, 0.0, a, r, h, w, sway, bend, root_dark, mid_green, tip_c, folded=False)
    return piece


# ---------------------------------------------------------------------------
# 4. Layered mossy rock & crevice-fern outcrop group (野区岩石成组)
# ---------------------------------------------------------------------------
def build_jungle_rock(seed=11004):
    piece, rng = Piece(height_scale=0.95), Random(seed)
    # Stratified 6-sided main crag with beveled fracture shelf (30 tris).
    rings = []
    for radius, height, tint in [
        (1.00, -0.08, (0.32, 0.32, 0.31)),
        (0.92,  0.46, (0.55, 0.55, 0.52)),
        (0.64,  0.76, (0.64, 0.67, 0.56)),  # warm moss-dusted upper ledge
    ]:
        ring = []
        for i in range(6):
            a = tau * i / 6 + 0.18
            x, y = 0.62 * radius * cos(a), 0.52 * radius * sin(a)
            z = height + (0.24 * x + rng.uniform(-0.05, 0.05) if rings else 0.0)
            ring.append(piece.point((x + 0.09 * height, y + 0.08 * height, z), tint, rng.uniform(0.92, 1.08)))
        if rings:
            prev = rings[-1]
            for i in range(6):
                piece.faces.append((prev[i - 1], prev[i], ring[i], ring[i - 1]))
        rings.append(ring)
    cap = piece.point((0.08, 0.07, 0.83), (0.60, 0.66, 0.52), 1.04)
    for i in range(6):
        piece.faces.append((rings[-1][i - 1], rings[-1][i], cap))

    # Three nested companion boulders (5-sided + two 4-sided = 15 + 12 + 12 = 39 tris)
    for x, y, size, sides, col in [
        (-0.52, -0.20, 0.34, 5, (0.52, 0.56, 0.47)),
        ( 0.42, -0.34, 0.27, 4, (0.56, 0.57, 0.51)),
        ( 0.24,  0.42, 0.22, 4, (0.48, 0.53, 0.45)),
    ]:
        outline = [
            (x + size * cos(tau * i / sides + 0.28), y + 0.82 * size * sin(tau * i / sides + 0.28),
             size * rng.uniform(0.76, 1.22))
            for i in range(sides)
        ]
        piece.stone(outline, (x, y, size * 1.32), col, 0.66, rng)

    # Crevice wild fern sprig nestled visibly between front-left companion rock and main crag (5 tris)
    for i in range(5):
        a = -2.1 + (i - 2) * 0.42 + rng.uniform(-0.08, 0.08)
        piece.blade(
            -0.26, -0.36, 0.02, a, 0.05, rng.uniform(0.36, 0.54), 0.09,
            rng.uniform(-0.04, 0.04), 0.22,
            (0.13, 0.34, 0.15), (0.27, 0.54, 0.19), (0.46, 0.69, 0.25),
            folded=False,
        )
    return piece


# ---------------------------------------------------------------------------
# 5. Jungle tree + gripped root boulders + understory shrub group (野区树木成组)
# ---------------------------------------------------------------------------
def build_jungle_tree(seed=11005):
    piece, rng = Piece(height_scale=2.8), Random(seed)
    # Flared buttress root base and leaning tapered trunk (24 tris)
    prev = None
    for h, radius, ox, oy, tint in [
        (-0.04, 0.42,  0.00,  0.00, (0.26, 0.19, 0.13)),
        ( 0.38, 0.22,  0.04,  0.02, (0.45, 0.31, 0.19)),
        ( 1.78, 0.14, -0.11, -0.02, (0.53, 0.38, 0.22)),
    ]:
        ring = [
            piece.point((ox + radius * cos(i * tau / 6), oy + radius * sin(i * tau / 6), h), tint)
            for i in range(6)
        ]
        if prev:
            for i in range(6):
                piece.faces.append((prev[i - 1], prev[i], ring[i], ring[i - 1]))
        prev = ring

    # Two companion mossy boulders tucked tightly against the flared roots (24 tris)
    for rx, ry, rsize in [(-0.44, -0.22, 0.28), (0.36, 0.26, 0.23)]:
        outline = [
            (rx + rsize * cos(tau * i / 4 + 0.35), ry + 0.85 * rsize * sin(tau * i / 4 + 0.35),
             rsize * rng.uniform(0.68, 1.08))
            for i in range(4)
        ]
        piece.stone(outline, (rx, ry, rsize * 1.18), (0.47, 0.51, 0.45), 0.68, rng, base_z=-0.04)

    # Understory fern/shrub sprout nestled at the opposite root side (4 tris)
    for i in range(4):
        a = -0.7 + (i - 1.5) * 0.55
        piece.blade(
            0.24, -0.26, 0.0, a, 0.06, rng.uniform(0.36, 0.52), 0.10,
            rng.uniform(-0.05, 0.05), 0.24,
            (0.13, 0.32, 0.15), (0.26, 0.50, 0.19), (0.44, 0.66, 0.24),
            folded=False,
        )

    # 5 staggered multi-tone faceted foliage clusters (5 * 20 = 100 tris)
    crowns = [
        (-0.48, -0.10, 1.46, 0.72, 0.64, (0.18, 0.41, 0.25)),
        ( 0.42,  0.24, 1.62, 0.72, 0.70, (0.25, 0.49, 0.22)),
        ( 0.22, -0.46, 1.88, 0.62, 0.60, (0.32, 0.55, 0.23)),
        (-0.22,  0.38, 1.98, 0.58, 0.58, (0.29, 0.53, 0.23)),
        (-0.10,  0.02, 2.34, 0.78, 0.80, (0.40, 0.62, 0.24)),
    ]
    for x, y, z, r, h, tint in crowns:
        base = piece.point((x, y, z - 0.65 * h), tint, 0.54)
        peak = piece.point((x - 0.12 * r, y + 0.07 * r, z + h), tint, 1.15)
        phase = rng.random() * tau
        lower, upper = [], []
        for i in range(5):
            a = phase + i * tau / 5
            d = r * rng.uniform(0.86, 1.08)
            lower.append(piece.point((x + d * cos(a), y + d * sin(a), z + rng.uniform(-0.09, 0.08)), tint, 0.80))
            upper.append(piece.point((
                x + 0.68 * d * cos(a + 0.26),
                y + 0.68 * d * sin(a + 0.26),
                z + h * rng.uniform(0.54, 0.80),
            ), tint, rng.uniform(0.94, 1.12)))
        for i in range(5):
            piece.faces.extend([
                (base, lower[i], lower[i - 1]),
                (lower[i - 1], lower[i], upper[i], upper[i - 1]),
                (upper[i - 1], upper[i], peak),
            ])
    return piece


# ---------------------------------------------------------------------------
# 6. Base Crystal Pedestal (基地水晶座 — replaces core(team).base, 2 instances)
# ---------------------------------------------------------------------------
def build_crystal_pedestal(seed=11006):
    # Drop-in replacement matching core(team).base footprint:
    # outer radius 3.55, deck at y=0.82, central chalice at y=1.25 (= core().gemY),
    # 4 corner obelisk-pylons at R=2.75 rising to y=1.90 for the 4 team pylon shards.
    piece, rng = Piece(height_scale=1.90), Random(seed)
    stone_dark = (0.48, 0.47, 0.44)
    stone_mid = (0.64, 0.62, 0.56)
    stone_light = (0.74, 0.72, 0.66)
    gold_deep = (0.68, 0.52, 0.22)
    gold_bright = (0.88, 0.71, 0.30)
    rune_slate = (0.34, 0.40, 0.48)

    # Stepped 16-sided plinth + sharp gilded trim + recessed rune channel + deck (separate bands for crisp colors)
    plinth_stone = [
        piece.ring_poly(16, 3.56, -0.04, stone_dark, wear=0.76),
        piece.ring_poly(16, 3.42,  0.34, stone_mid, wear=0.96),
        piece.ring_poly(16, 3.26,  0.35, stone_mid, wear=0.98),
    ]
    piece.loft(plinth_stone, cap_bottom=False, cap_top=False)

    gold_collar = [
        piece.ring_poly(16, 3.32, 0.34, gold_deep, wear=0.92),
        piece.ring_poly(16, 3.26, 0.52, gold_bright, wear=1.08),
        piece.ring_poly(16, 2.98, 0.52, gold_bright, wear=1.04),
    ]
    piece.loft(gold_collar, cap_bottom=False, cap_top=False)

    upper_deck = [
        piece.ring_poly(16, 3.00, 0.52, stone_mid, wear=0.94),
        piece.ring_poly(16, 2.86, 0.80, stone_light, wear=1.02),
        piece.ring_poly(16, 2.44, 0.81, stone_light, wear=1.02),
    ]
    piece.loft(upper_deck, cap_bottom=False, cap_top=False)

    rune_channel = [
        piece.ring_poly(16, 2.44, 0.81, rune_slate, wear=0.88),
        piece.ring_poly(16, 2.38, 0.78, rune_slate, wear=0.84),
        piece.ring_poly(16, 2.04, 0.78, rune_slate, wear=0.86),
        piece.ring_poly(16, 1.98, 0.82, rune_slate, wear=0.92),
    ]
    piece.loft(rune_channel, cap_bottom=False, cap_top=False)

    inner_gold_ring = [
        piece.ring_poly(16, 1.98, 0.82, gold_bright, wear=1.06),
        piece.ring_poly(16, 1.82, 0.85, gold_bright, wear=1.08),
        piece.ring_poly(16, 1.56, 0.85, gold_deep, wear=0.96),
    ]
    piece.loft(inner_gold_ring, cap_bottom=False, cap_top=True)

    # 8 radial stepped stone buttress wedges cleanly clearing the sloped outer skirt
    for i in range(8):
        a = i * tau / 8
        rx, ry = 3.28 * cos(a), 3.28 * sin(a)
        piece.box_prism(rx, ry, -0.04, 0.62, 0.30, 0.21, a, stone_mid, top_taper=0.78)

    # Sculpted 8-sided gilded astral chalice cradling central core crystal (top at z=1.25)
    chalice = [
        piece.ring_poly(8, 1.56, 0.84, gold_deep, phase=tau / 16, wear=0.94),
        piece.ring_poly(8, 1.24, 1.06, stone_light, phase=tau / 16, wear=1.02),
        piece.ring_poly(8, 1.44, 1.22, gold_bright, phase=tau / 16, wear=1.08),
        piece.ring_poly(8, 1.06, 1.25, gold_deep, phase=tau / 16, wear=0.92),
    ]
    piece.loft(chalice, cap_bottom=False, cap_top=True)

    # 8 radial gilded petal fins around the central chalice
    for i in range(8):
        a = i * tau / 8 + tau / 16
        px, py = 1.46 * cos(a), 1.46 * sin(a)
        piece.box_prism(px, py, 0.84, 1.28, 0.24, 0.08, a, gold_bright, top_taper=0.72)

    # 4 corner sentinel obelisk-pylons at R=2.75, angles 45/135/225/315 deg, top z=1.90
    for i in range(4):
        a = i * tau / 4 + tau / 8
        px, py = 2.75 * cos(a), 2.75 * sin(a)
        pylon = [
            piece.ring_poly(6, 0.44, 0.48, stone_dark, phase=a, cx=px, cy=py, wear=0.84),
            piece.ring_poly(6, 0.36, 0.78, stone_mid, phase=a, cx=px, cy=py, wear=0.98),
            piece.ring_poly(6, 0.26, 1.62, stone_light, phase=a, cx=px, cy=py, wear=1.02),
            piece.ring_poly(6, 0.34, 1.78, gold_bright, phase=a, cx=px, cy=py, wear=1.08),
            piece.ring_poly(6, 0.22, 1.90, gold_deep, phase=a, cx=px, cy=py, wear=0.96),
        ]
        piece.loft(pylon, cap_bottom=False, cap_top=True, center_xy=(px, py))
    return piece


# ---------------------------------------------------------------------------
# 7. Sentinel Tower Base (基地/三路防御塔基座 — replaces tower(team, tier).base, 18 instances)
# ---------------------------------------------------------------------------
def build_tower_base(seed=11007):
    # Drop-in replacement matching tower(team, tier=1).base footprint:
    # outer octagonal base R=1.78, column top y=3.85, parapet crown y=4.40..4.80,
    # central gold crystal socket y=4.40..4.68 (supporting gem at gemY=5.05).
    piece, rng = Piece(height_scale=4.80), Random(seed)
    stone_dark = (0.48, 0.47, 0.43)
    stone_mid = (0.64, 0.62, 0.56)
    stone_light = (0.75, 0.73, 0.66)
    gold_deep = (0.68, 0.52, 0.22)
    gold_bright = (0.87, 0.70, 0.30)
    band_slate = (0.36, 0.42, 0.49)  # neutral metallic accent collar for team-gem contrast

    # Main continuous octagonal stone tower body from buried plinth to gallery deck
    body = [
        piece.ring_poly(8, 1.78, -0.04, stone_dark, phase=tau / 16, wear=0.76),
        piece.ring_poly(8, 1.54,  0.46, stone_mid, phase=tau / 16, wear=0.95),
        piece.ring_poly(8, 1.30,  0.48, stone_light, phase=tau / 16, wear=1.00),
        piece.ring_poly(8, 1.04,  1.34, stone_mid, phase=tau / 16, wear=0.96),
        piece.ring_poly(8, 0.96,  1.38, stone_light, phase=tau / 16, wear=1.00),
        piece.ring_poly(8, 0.80,  3.84, stone_light, phase=tau / 16, wear=1.00),
        piece.ring_poly(8, 1.24,  4.20, stone_mid, phase=tau / 16, wear=1.02),    # corbelled gallery flare
        piece.ring_poly(8, 1.24,  4.40, stone_dark, phase=tau / 16, wear=0.96),   # gallery cornice
    ]
    piece.loft(body, cap_bottom=False, cap_top=True)

    # Two razor-sharp raised gilded-bronze collar bands around the shaft (zero color bleed onto stone)
    for z0, z1, r_band, col_bot, col_top in [
        (1.74, 1.98, 1.00, gold_deep, gold_bright),
        (2.98, 3.22, 0.90, gold_deep, gold_bright),
    ]:
        collar = [
            piece.ring_poly(8, r_band - 0.05, z0 - 0.02, col_bot, phase=tau / 16, wear=0.88),
            piece.ring_poly(8, r_band,        z0,        col_top, phase=tau / 16, wear=1.04),
            piece.ring_poly(8, r_band,        z1,        col_top, phase=tau / 16, wear=1.08),
            piece.ring_poly(8, r_band - 0.05, z1 + 0.02, col_bot, phase=tau / 16, wear=0.92),
        ]
        piece.loft(collar, cap_bottom=False, cap_top=False)

    # 4 sturdy diagonal base anchor plinths (45/135/225/315 deg)
    for i in range(4):
        a = i * tau / 4 + tau / 8
        rx, ry = 1.46 * cos(a), 1.46 * sin(a)
        piece.box_prism(rx, ry, -0.03, 0.78, 0.28, 0.22, a, stone_dark, top_taper=0.76)

    # 4 tall vertical sentinel fin-buttresses framing the column (0/90/180/270 deg)
    for i in range(4):
        a = i * tau / 4
        rx, ry = 0.96 * cos(a), 0.96 * sin(a)
        piece.box_prism(rx, ry, 1.26, 3.68, 0.14, 0.11, a, stone_light, top_taper=0.78)

    # 8 sculpted beveled battlement merlons crowning the octagonal gallery
    for i in range(8):
        a = i * tau / 8 + tau / 16
        mx, my = 1.04 * cos(a), 1.04 * sin(a)
        col = stone_light if i % 2 == 0 else stone_mid
        piece.box_prism(mx, my, 4.38, 4.80, 0.15, 0.22, a, col, top_taper=0.86)

    # Central hexagonal gilded crystal socket atop gallery (z=4.40..4.68)
    cradle = [
        piece.ring_poly(6, 0.54, 4.40, gold_deep, wear=0.94),
        piece.ring_poly(6, 0.34, 4.68, gold_bright, wear=1.10),
    ]
    piece.loft(cradle, cap_bottom=False, cap_top=True)
    return piece


# ---------------------------------------------------------------------------
# Packing, PNG metadata stripping & deterministic 4-view Cycles preview
# ---------------------------------------------------------------------------
def encode(data):
    def triples(field):
        values = [round(v * 10000) for v in data[field]]
        return list(zip(*[iter(values)] * 3))

    positions, normals = triples("positions"), triples("normals")
    points = {p: i for i, p in enumerate(dict.fromkeys(positions))}
    directions = {n: i for i, n in enumerate(dict.fromkeys(normals))}
    blob = bytearray(pack("<3H", len(points), len(directions), len(positions)))
    for p in points:
        blob.extend(pack("<3i", *p))
    for n in directions:
        blob.extend(pack("<3h", *n))
    for p, n, c in zip(positions, normals, triples("colors")):
        blob.extend(pack("<5H", points[p], directions[n], *c))
    for index in data["indices"]:
        blob.extend(pack("<H", index))
    return b64encode(blob).decode("ascii")


def encode_variant(data):
    """Lossless r362 envelope; geometry, normals and RGB still use 1e-4 units."""
    from math import floor, sqrt

    def triples(field):
        return list(zip(*[iter(round(v * 10000) for v in data[field])] * 3))

    def number(n):
        while n >= 128:
            out.append((n & 127) | 128)
            n >>= 7
        out.append(n)

    def residual(n):
        number(2 * n if n >= 0 else -2 * n - 1)

    pos, norms, colors = map(triples, ("positions", "normals", "colors"))
    points = {v: i for i, v in enumerate(dict.fromkeys(pos))}
    directions = {v: i for i, v in enumerate(dict.fromkeys(norms))}
    faces = data["indices"]
    out = bytearray(pack("<4H", len(points), len(directions), len(pos), len(faces)))
    for v in points:
        out.extend(pack("<3h", *v))
    out.extend(points[v] for v in pos)
    out.extend(directions[v] for v in norms)

    # First-used vertices are numbered sequentially by Prop.export.
    frontier = 0
    for i in faces:
        number(frontier - i)
        frontier = max(frontier, i + 1)

    seen = set()
    for a, b, c in zip(*[iter(faces)] * 3):
        u = [q-p for p, q in zip(pos[a], pos[b])]
        v = [q-p for p, q in zip(pos[a], pos[c])]
        normal = [u[j]*v[k] - u[k]*v[j] for j, k in ((1, 2), (2, 0), (0, 1))]
        length = sqrt(sum(x*x for x in normal))
        for i in (a, b, c):
            n = norms[i]
            if n in seen:
                continue
            seen.add(n)
            for x, y in zip(n, normal):
                residual(x - floor(y * 10000 / length + .5))

    anchors = {}
    for p, color in zip(pos, colors):
        if p not in anchors:
            anchors[p] = color
            out.extend(pack("<3H", *color))
        else:
            base = anchors[p]
            pivot = max(range(3), key=base.__getitem__)
            gain = base[pivot]
            residual(color[pivot] - gain)
            for i in range(3):
                if i != pivot:
                    residual(color[i] - (base[i] * color[pivot] + gain // 2) // gain if gain else color[i])
    return out

def compress_variants(out):
    compressor = zlib.compressobj(level=9, wbits=-15)
    compressed = compressor.compress(out) + compressor.flush()
    if compressed[0] & 7 != 5:
        raise ValueError("Expected one final dynamic block for variant")
    return b64encode(compressed).decode("ascii")


def strip_render_metadata(path):
    png = path.read_bytes()
    clean = bytearray(png[:8])
    start = 8
    while start < len(png):
        end = start + 12 + int.from_bytes(png[start:start + 4], "big")
        if png[start + 4:start + 8] not in (b"tEXt", b"eXIf", b"tIME", b"iTXt", b"zTXt"):
            clean.extend(png[start:end])
        start = end
    path.write_bytes(clean)


def render_preview_and_manifest(name, assets, encoded_map, scenery_summary, building_summary):
    scene = bpy.context.scene
    obj = bpy.data.objects[name]
    for other in scene.objects:
        other.hide_render = other != obj

    mat = bpy.data.materials.new(name + "_Mat")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "COLOR_0"
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.86
    mat.node_tree.links.new(attr.outputs["Color"], shader.inputs["Base Color"])
    obj.data.materials.append(mat)

    dest = PREVIEW_ROOT / name
    dest.mkdir(parents=True, exist_ok=True)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    if name in R353_PROPS:
        # Keep review images cheap and reproducible on headless CPU workers.
        scene.cycles.samples = 16
        scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.render.resolution_percentage = 100
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.14, 0.18, 0.23, 1.0)

    center = sum((Vector(v) for v in obj.bound_box), Vector()) / 8.0
    max_dim = max(obj.dimensions)
    dist = max(8.0, max_dim * 3.0)

    light = bpy.data.lights.new(name + "_Key", "AREA")
    light.energy = 1100 * (dist / 8.0) ** 2
    light.size = max(5.0, max_dim * 1.4)
    lamp = bpy.data.objects.new(name + "_KeyObj", light)
    scene.collection.objects.link(lamp)
    lamp.location = center + Vector((-0.42, -0.55, 0.92)).normalized() * dist
    lamp.rotation_euler = (center - lamp.location).to_track_quat("-Z", "Y").to_euler()

    camera = bpy.data.cameras.new(name + "_Cam")
    camera.type = "ORTHO"
    camera.clip_end = dist * 4.0
    scene.camera = cam = bpy.data.objects.new(name + "_CamObj", camera)
    scene.collection.objects.link(cam)

    views = [
        ("hero", Vector((0.45, -1.0, 0.68)).normalized() * dist),
        ("front", Vector((0.0, -1.0, 0.0)).normalized() * dist),
        ("side", Vector((1.0, 0.0, 0.0)).normalized() * dist),
        ("top", Vector((0.0, 0.0, 1.0)).normalized() * dist),
    ]
    for view, eye in views:
        rotate = (-eye).to_track_quat("-Z", "Y").inverted()
        projected = [rotate @ (v.co - center) for v in obj.data.vertices]
        scale = 2.28 * max(max(abs(v.x), abs(v.y) * 16.0 / 9.0) for v in projected)
        cam.location = center + eye
        cam.rotation_euler = (-eye).to_track_quat("-Z", "Y").to_euler()
        camera.ortho_scale = scale
        scene.render.filepath = str(dest / f"{view}.png")
        bpy.ops.render.render(write_still=True)
        strip_render_metadata(Path(scene.render.filepath))

    # Clean temporary lamp/cam so subsequent objects render identically
    bpy.data.objects.remove(lamp, do_unlink=True)
    bpy.data.objects.remove(cam, do_unlink=True)

    meta = PIECE_META[name]
    tris = len(obj.data.loop_triangles)
    inst = meta["instances"]
    coords = assets[name]["positions"]
    axes = [coords[i::3] for i in range(3)]
    missing = [p for p in bpy.utils.blend_paths(absolute=True) if not Path(p).exists()]
    nan_count = sum(v != v for values in assets[name].values() for v in values)
    export_bytes = len(encoded_map[name])

    manifest = {
        "name": name,
        "round": meta.get("round", "r110"),
        "script": meta.get("script", "scripts/blender/gen_map_r110.py"),
        "seed": meta["seed"],
        "category": meta["category"],
        "budgetTriangles": meta["budget"],
        "replacementMode": meta["replacementMode"],
        "objects": sum(o.type == "MESH" and not o.hide_render for o in scene.objects),
        "triangles": tris,
        "materials": len(obj.data.materials),
        "boundsXYZ": {
            "min": [round(min(a), 4) for a in axes],
            "max": [round(max(a), 4) for a in axes],
        },
        "dimensionsXYZ": [round(max(a) - min(a), 4) for a in axes],
        "vertexColors": "COLOR_0" in obj.data.color_attributes,
        "missingExternalFiles": len(missing),
        "nanCount": nan_count,
        "instances": inst,
        "instanceTriangles": tris * inst,
        "replacedTriangles": meta["replacedTriangles"],
        "netInstanceDelta": tris * inst - meta["replacedTriangles"],
        "exportBytes": export_bytes,
        "scenery": scenery_summary,
        "buildings": building_summary,
    }

    if (
        missing
        or nan_count
        or tris > meta["budget"]
        or export_bytes > 200000
    ):
        raise ValueError(f"Budget/integrity check failed for {name}: {manifest}")

    (dest / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False) + "\n", encoding="utf8")


def load_shipped_wall():
    """Validate the canonical released r177 input without reading dist/."""
    path = Path(__file__).with_name("jungleWall-r177.json")
    if not path.is_file():
        raise ValueError("Missing required jungleWall-r177.json build input")
    source = json.loads(path.read_text(encoding="utf8"))
    blob = b64decode(source["packed"], validate=True)
    if sha256(blob).hexdigest() != source["sha256"]:
        raise ValueError("jungleWall input digest mismatch")
    points, normals, vertices = unpack_from("<3H", blob)
    vertices_at = 6 + points * 12 + normals * 6
    indices_at = vertices_at + vertices * 10
    if not min(points, normals, vertices) or indices_at >= len(blob) or (len(blob) - indices_at) % 6:
        raise ValueError("Malformed packed jungleWall structure")
    for position, normal, *color in iter_unpack("<5H", blob[vertices_at:indices_at]):
        if position >= points or normal >= normals or max(color) > 10000:
            raise ValueError("Invalid packed jungleWall attribute")
    if any(index >= vertices for (index,) in iter_unpack("<H", blob[indices_at:])):
        raise ValueError("Invalid packed jungleWall index")
    triangles = (len(blob) - indices_at) // 6
    meta = source["metadata"]
    if (triangles != meta["accounting"]["assetTrianglesPerInstance"]
            or triangles * meta["instances"] != meta["accounting"]["assetTrianglesGross"]
            or meta["replacedTriangles"] != meta["accounting"]["proceduralWallReduction"]
            or triangles * meta["instances"] - meta["replacedTriangles"] != meta["accounting"]["netSceneTriangleDelta"]
            or triangles > meta["budget"]):
        raise ValueError("Packed jungleWall budget accounting mismatch")
    return source["packed"], meta, triangles


def write_atomic(path, text):
    with NamedTemporaryFile(mode="w", encoding="utf8", dir=path.parent, prefix=path.name + ".",
                            delete=False) as stream:
        staged = Path(stream.name)
        try:
            stream.write(text)
            stream.close()
            staged.chmod(0o644)
            staged.replace(path)
        finally:
            staged.unlink(missing_ok=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("Studio")

    for name in R353_PROPS:
        PIECE_META[name].update(round="r353", script=R353_SCRIPT)

    builders = [
        ("laneSteps", build_lane_steps),
        ("riverBank", build_river_bank),
        ("grassWall", build_grass_wall),
        ("jungleRock", build_r353_rock),
        ("jungleTree", build_r353_tree),
        ("crystalPedestal", build_crystal_pedestal),
        ("towerBase", build_tower_base),
    ]
    assets = {}
    for name, fn in builders:
        assets[name] = fn(PIECE_META[name]["seed"]).export(name)

    # Keep the legacy tree and rock records as the sole accounting owners.
    # These shape variants cannot be charged as additional scene placements.
    for fn in V3_BUILDERS:
        key = fn.__name__
        name, base = V3_VARIANTS[key]
        seed, triangles, bounds = V3_SPECS[key]
        data = fn().export(name)
        xyz = [data["positions"][i::3] for i in range(3)]
        base_xyz = [assets[base]["positions"][i::3] for i in range(3)]
        if (len(data["indices"]) != len(assets[base]["indices"]) or len(data["indices"]) != 3 * triangles
                or (tuple(map(min, xyz)), tuple(map(max, xyz))) != bounds
                or (tuple(map(min, base_xyz)), tuple(map(max, base_xyz))) != bounds):
            raise ValueError(f"{name} must match the triangle count and AABB of {base}")
        PIECE_META[name] = {
            "category": PIECE_META[base]["category"],
            "budget": PIECE_META[base]["budget"],
            "instances": 0,
            "replacedTriangles": 0,
            "replacementMode": "variant_wired",
            "seed": seed,
            "round": "r362",
            "script": V3_SCRIPT,
        }
        assets[name] = data

    variant_names = {name for name, _ in V3_VARIANTS.values()}
    variant_bytes = {k: encode_variant(v) for k, v in assets.items() if k in variant_names}
    encoded_map = {k: encode(v) if k not in variant_names else variant_bytes[k] for k, v in assets.items()}
    wall_payload, wall_meta, wall_triangles = load_shipped_wall()
    # Compute static scenery & building replacement accounting
    tri_of = lambda k: len(assets[k]["indices"]) // 3
    additive_added = sum(tri_of(k) * PIECE_META[k]["instances"] for k in ("laneSteps", "riverBank"))
    scenery_rep_added = sum(tri_of(k) * PIECE_META[k]["instances"] for k in ("grassWall", "jungleRock", "jungleTree"))
    scenery_rep_removed = sum(PIECE_META[k]["replacedTriangles"] for k in ("grassWall", "jungleRock", "jungleTree"))
    scenery_rep_added += wall_triangles * wall_meta["instances"]
    scenery_rep_removed += wall_meta["replacedTriangles"]
    scenery_total = SCENERY_FALLBACK + additive_added + scenery_rep_added - scenery_rep_removed

    bldg_added = sum(tri_of(k) * PIECE_META[k]["instances"] for k in ("crystalPedestal", "towerBase"))
    bldg_removed = sum(PIECE_META[k]["replacedTriangles"] for k in ("crystalPedestal", "towerBase"))
    bldg_net = bldg_added - bldg_removed

    scenery_summary = {
        "fallbackBaseline": SCENERY_FALLBACK,
        "additiveStepsAndBank": additive_added,
        "replacedAdded": scenery_rep_added,
        "replacedRemoved": scenery_rep_removed,
        "netVsFallback": scenery_total - SCENERY_FALLBACK,
        "total": scenery_total,
        "budget": SCENERY_BUDGET,
        "headroom": SCENERY_BUDGET - scenery_total,
        "totalWithBuildingNetDelta": scenery_total + bldg_net,
        "headroomWithBuildingNetDelta": SCENERY_BUDGET - (scenery_total + bldg_net),
    }
    building_summary = {
        "added": bldg_added,
        "removed": bldg_removed,
        "net": bldg_net,
        "pendingRender3dWire": True,
    }
    print("SCENERY_SUMMARY:", json.dumps(scenery_summary))
    print("BUILDING_SUMMARY:", json.dumps(building_summary))

    if max(scenery_total, scenery_total + bldg_net) >= SCENERY_BUDGET:
        raise ValueError(f"Triangle budget requires headroom below {SCENERY_BUDGET}: {scenery_summary}")

    for name in assets:
        if tri_of(name) > PIECE_META[name]["budget"] or len(encoded_map[name]) > 200000:
            raise ValueError(f"Mesh budget exceeded for {name}")
        if bpy.data.objects[name].data.attributes.get("COLOR_0") is None:
            raise ValueError(f"Missing vertex colors for {name}")

    wall_meta["accounting"].update(resultingSceneTriangles=scenery_total, sceneBudget=SCENERY_BUDGET,
                                  sceneHeadroom=SCENERY_BUDGET - scenery_total)
    payload = json.dumps({k: v for k, v in encoded_map.items() if k not in variant_names}, separators=(",", ":"), allow_nan=False)
    variant_stream = compress_variants(b"".join(variant_bytes.values()))
    variants = json.dumps({k: [len(v), PIECE_META[k]["seed"]] for k, v in variant_bytes.items()}, separators=(",", ":"))
    metadata = json.dumps({k: v for k, v in PIECE_META.items() if k not in variant_names}, separators=(",", ":"), allow_nan=False)
    template = LOADER_TEMPLATE.read_text(encoding="utf8")
    output = (template.replace("__ASSETS__", payload)
              .replace("__METADATA__", metadata)
              .replace("__VARIANTS__", variants)
              .replace("__VARIANT_STREAM__", variant_stream)
              .replace("__WALL_ASSETS__", json.dumps({"jungleWall": wall_payload}, separators=(",", ":"), allow_nan=False))
              .replace("__WALL_METADATA__", json.dumps({"jungleWall": wall_meta}, separators=(",", ":"), allow_nan=False))
              .replace("__SCENERY_FALLBACK__", str(SCENERY_FALLBACK))
              .replace("__SCENERY_BUDGET__", str(SCENERY_BUDGET)))
    for name, value in scenery_summary.items():
        output = output.replace(f"__SCENE_{name}__", str(value))
    for name in ("added", "removed", "net"):
        output = output.replace(f"__BUILD_{name}__", str(building_summary[name]))
    # Validate the optional existing tower sidecar against the new main pack
    # before either runtime file is replaced. Its blue/red mesh bytes stay intact.
    tower_output = synchronize_tower(TOWER_JS.read_text(encoding="utf8"), scenery_total + bldg_net) if TOWER_JS.is_file() else None
    if "--no-preview" not in sys.argv:
        for name in (R353_PROPS if "--props-preview" in sys.argv else assets):
            render_preview_and_manifest(name, assets, encoded_map, scenery_summary, building_summary)
        # Refresh shared numbers in untouched manifest receipts, not their PNGs.
        paths = [PREVIEW_ROOT / n / "manifest.json" for n in (*assets, "jungleWall")]
        paths.append(REPO / "tools/blender/jungleWall.manifest.json")
        for path in paths:
            if not path.is_file():
                continue
            receipt = json.loads(path.read_text(encoding="utf8"))
            receipt.update(scenery=scenery_summary, buildings=building_summary)
            if receipt["name"] == "jungleWall":
                receipt["accounting"] = wall_meta["accounting"]
            write_atomic(path, json.dumps(receipt, indent=2, allow_nan=False) + "\n")
    # Keep the pack gate without changing the legacy payload or the
    # scene_accounting.py / fixture source records read by downstream tools.
    exact_prefixes = ('// Generated ', '  const packed = ', '  Object.assign(packed, ', '  const SCENERY_FALLBACK = ')
    def compact_lines(source):
        keep_scene = False
        for line in source.splitlines():
            if line.startswith("  const LEGACY_SCENERY = "):
                keep_scene = True
            if keep_scene or line.startswith(exact_prefixes):
                yield line
                if keep_scene and line == "  });":
                    keep_scene = False
                continue
            line = line.lstrip()
            if not line or line.startswith("//"):
                continue
            # Preserve quoted text and JS automatic-semicolon-insertion boundaries.
            if not any(c in line for c in ("'", '"', "`")):
                line = re.sub(r" *(=>|[,:;{}=]) *", r"\1", line)
            yield line
    output = "\n".join(compact_lines(output)) + "\n"
    if len(output.encode("utf8")) > 120 * 1024:
        raise ValueError(f"Main Blender asset pack exceeds 120 KiB: {len(output.encode())}")
    write_atomic(OUT_JS, output)
    if tower_output is not None:
        write_atomic(TOWER_JS, tower_output)
    print(f"Exported {len(assets) + 1} pieces: payload={len(payload) + len(variants) + len(variant_stream)} bytes, dist/blender-assets.js={OUT_JS.stat().st_size} bytes")


if __name__ == "__main__":
    main()
