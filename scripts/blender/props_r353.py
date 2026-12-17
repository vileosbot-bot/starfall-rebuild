"""r353 wind-bent tree and stratified lichen rock for the r110 packed loader.

Geometry is authored in Blender Z-up and normalised against the original
packed mesh's full AABB, including its offset about the planting origin.
Only jungleTree / jungleRock use these builders. Gameplay and all runtime
transforms, wind, RNG draws, shaders and visibility remain in the renderer.
"""

from collections import Counter
from math import cos, sin, tau
from random import Random

import bpy
from mathutils import Vector


# Quantized runtime XYZ (Y-up) AABB, measured from main 19a9872's loader.
TREE_BOUNDS = ((-1.1426, -.04, -.8606), (1.0399, 3.14, 1.009))
ROCK_BOUNDS = ((-.8396, -.08, -.5934), (.6795, .8585, .6312))
BAKE_SUN = Vector((-.45, -.35, .82)).normalized()


def display_rgb(hex_rgb, gain=1):
    """Use the same RGB/255 pigments as the game's Geo.hex."""
    return Vector(tuple(min(1, v * gain / 255) for v in bytes.fromhex(hex_rgb)))


def file_axes(v):
    """Z-up right-handed Blender to the loader's Y-up right-handed basis."""
    return (round(v[0], 4), round(v[2], 4), round(-v[1], 4))


class Prop:
    """Single mesh constructed from deliberately overlapping closed shells."""

    def __init__(self, seed, bounds, triangle_count):
        self.rng = Random(seed)
        self.bounds = bounds
        self.triangle_count = triangle_count
        self.points = []
        self.colors = []
        self.faces = []

    def point(self, p, color, gain=1):
        i = len(self.points)
        self.points.append(Vector(p))
        self.colors.append(display_rgb(color, gain))
        return i

    def strip(self, low, high):
        for i in range(len(low)):
            self.faces.extend((
                (low[i-1], low[i], high[i-1]),
                (high[i-1], low[i], high[i]),
            ))

    def tube(self, rings):
        for low, high in zip(rings, rings[1:]):
            self.strip(low, high)
        for i in range(1, len(rings[0])-1):
            self.faces.extend((
                (rings[0][0], rings[0][i+1], rings[0][i]),
                (rings[-1][0], rings[-1][i], rings[-1][i+1]),
            ))

    def tetrahedron(self, points, colors):
        a, b, c, d = [self.point(p, color) for p, color in zip(points, colors)]
        pa, pb, pc, pd = (self.points[j] for j in (a, b, c, d))
        if (pb-pa).cross(pc-pa).dot(pd-pa) < 0:
            b, c = c, b
        self.faces.extend(((a, c, b), (a, b, d), (b, c, d), (c, a, d)))

    def crown(self, x, y, z, rx, ry, h, n, phase, palette):
        pole = self.point((x, y, z-.47*h), palette[0])
        peak = self.point((x+.13*rx, y+.08*ry, z+h), palette[3])
        lower, upper = [], []
        for i in range(n):
            a = phase + i*tau/n
            r = self.rng.uniform(.88, 1.07)
            lower.append(self.point(
                (x+r*rx*cos(a), y+r*ry*sin(a), z+h*self.rng.uniform(-.15, .12)),
                palette[1], self.rng.uniform(.87, 1.09),
            ))
            a += .46
            r = self.rng.uniform(.58, .83)
            upper.append(self.point(
                (x+r*rx*cos(a), y+r*ry*sin(a), z+h*self.rng.uniform(.49, .82)),
                palette[2], self.rng.uniform(.88, 1.11),
            ))
        self.strip(lower, upper)
        for i in range(n):
            self.faces.extend(((pole, lower[i], lower[i-1]), (peak, upper[i-1], upper[i])))

    def export(self, name):
        edges = Counter(
            (a, b) for face in self.faces for a, b in zip(face, (*face[1:], face[0]))
        )
        if any(count != 1 or edges[b, a] != 1 for (a, b), count in edges.items()):
            raise ValueError(f"{name}: not a closed, consistently wound mesh")
        lo, hi = self.bounds
        target_min = (lo[0], -hi[2], lo[1])
        target_max = (hi[0], -lo[2], hi[1])
        axes = list(zip(*self.points))
        source_min = tuple(min(axis) for axis in axes)
        source_max = tuple(max(axis) for axis in axes)
        points = [
            tuple(a + (b-a) * (t-u)/(v-u) for a, b, t, u, v in
                  zip(target_min, target_max, vert, source_min, source_max))
            for vert in self.points
        ]
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(points, [], self.faces)
        if mesh.validate():
            raise ValueError(f"{name}: Blender found invalid geometry")
        mesh.update()
        mesh.calc_loop_triangles()
        if len(mesh.loop_triangles) != self.triangle_count or any(
            polygon.area <= 1e-8 for polygon in mesh.polygons
        ):
            raise ValueError(f"{name}: triangle count or area changed")
        palette = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
        for loop in mesh.loops:
            i = loop.vertex_index
            height = min(1, max(0, mesh.vertices[i].co.z / hi[1]))
            light = .68 + .28 * max(0, loop.normal.dot(BAKE_SUN)) + .10 * height
            palette.data[loop.index].color = (
                *(min(1, channel * light) for channel in self.colors[i]), 1,
            )

        data = dict(positions=[], normals=[], colors=[], indices=[])
        indices = {}
        for tri in mesh.loop_triangles:
            for j in tri.loops:
                loop = mesh.loops[j]
                p = file_axes(mesh.vertices[loop.vertex_index].co)
                n = file_axes(loop.normal)
                c = tuple(round(v, 4) for v in palette.data[j].color[:3])
                key = (p, n, c)
                if key not in indices:
                    indices[key] = len(indices)
                    data["positions"].extend(p)
                    data["normals"].extend(n)
                    data["colors"].extend(c)
                data["indices"].append(indices[key])

        xyz = [data["positions"][i::3] for i in range(3)]
        if tuple(map(min, xyz)) != lo or tuple(map(max, xyz)) != hi:
            raise ValueError(f"{name}: packed bounds changed")
        bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
        return data


def build_jungle_tree(seed=11005):
    p = Prop(seed, TREE_BOUNDS, 148)
    # 36 trunk + 16 angled limbs + 8 roots + 88 windswept leaf facets.
    rings = []
    for x, y, z, r, phase, color in (
        (0, 0, -.04, .34, .13, "4A302B"), (.08, -.02, .47, .20, .28, "995235"),
        (-.14, .03, 1.12, .153, .11, "783C2C"), (.14, .02, 2.18, .10, .42, "AC623A"),
    ):
        rings.append([
            p.point((x+r*cos(phase+i*tau/5), y+r*sin(phase+i*tau/5), z), color, gain)
            for i, gain in enumerate((1, .87, 1.05, 1.2, .83))
        ])
    p.tube(rings)
    for a, b, width in (
        ((-.085, .005, 1.02), (-.79, .08, 1.73), .145),
        ((-.09, .02, 1.17), (.84, .16, 1.98), .13),
    ):
        axis = (Vector(b)-Vector(a)).normalized()
        right = axis.cross(Vector((0, 1, 0))).normalized()
        up = axis.cross(right)
        p.tube([
            [p.point(Vector(c) + r*(right*cos(i*tau/3) + up*sin(i*tau/3)), "935234", gain)
             for i, gain in enumerate((.82, 1.17, .97))]
            for c, r in ((a, width), (b, width*.48))
        ])
    for s in (-1, 1):
        p.tetrahedron(
            ((-.12, -.08, -.04), (.20, -.04, -.04), (.56*s, -.31, -.025), (.07, -.10, .52)),
            ("462A24", "643529", "77503A", "B97847"),
        )
    for crown in (
        (-.64, .05, 1.62, .75, .72, .62, 5, .27, ("0D393A", "146553", "50A858", "9ACC52")),
        (.63, .19, 1.86, .80, .66, .67, 4, .46, ("083638", "187658", "54AE58", "B7D95E")),
        (.06, .49, 2.14, .80, .76, .64, 4, .84, ("083F42", "258158", "75C056", "C0DF63")),
        (.10, -.45, 2.11, .73, .58, .58, 4, .25, ("0D453A", "237D50", "71B945", "D3E457")),
        (-.16, .025, 2.49, .92, .81, .70, 5, .60, ("16513F", "34965B", "92C845", "E9E967")),
    ):
        p.crown(*crown)
    return p


def build_jungle_rock(seed=11004):
    p = Prop(seed, ROCK_BOUNDS, 72)
    # 52 eroded outer faces + 16 spalled chip faces + 4 wedge faces.
    ring = (
        (.73, .10, .61), (.42, .60, .71), (-.12, .62, .94), (-.57, .31, .83),
        (-.57, -.25, .61), (-.22, -.49, .53), (.39, -.49, .46),
    )
    shoulder_rgb = ("728590", "798D94", "748193", "647A88", "647B86", "738996", "546B7E")
    rim_rgb = ("577474", "6B7E83", "809593", "8FA088", "567C78", "7D847A", "778B91")
    cap_rgb = ("50853C", "79AC42", "BED952", "98C257", "427E42", "91AD78", "5D8E70")
    base, shoulder, rim, cap = [], [], [], []
    for i, (x, y, z) in enumerate(ring):
        base.append(p.point((x*1.02-.10, y*.96-.05, -.08), "27373D", p.rng.uniform(.8, 1.15)))
        shoulder.append(p.point((x, y, z*.75), shoulder_rgb[i]))
        rim.append(p.point((x*.88+.028, y*.86+.035, z-.055), rim_rgb[i]))
        cap.append(p.point((x*.76+.06, y*.74+.05, z), cap_rgb[i]))
    p.tube((base, shoulder, rim, cap))
    chip = ((-.48, -.10, .46), (-.74, -.20, .38), (-.56, -.49, .32),
            (-.18, -.66, .25), (-.16, -.37, .34))
    p.tube((
        [p.point((x-.038, y-.018, -.08), "273A43") for x, y, z in chip],
        [p.point((x, y, z), col) for (x, y, z), col in
         zip(chip, ("869E93", "64818D", "859D9F", "A0B1A1", "AABA85"))],
    ))
    p.tetrahedron(
        ((.18, -.44, -.08), (.47, -.38, -.08), (.30, -.62, -.08), (.43, -.46, .31)),
        ("263D48", "405663", "597078", "97ADD0"),
    )
    return p
