"""Run with Blender in a factory-startup session. Local +Y points inland/upstairs."""
import json
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
SUN = Vector((-0.45, -0.35, 0.82)).normalized()


class Piece:
    def __init__(self):
        self.points, self.faces, self.tints = [], [], []

    def point(self, xyz, tint, wear=1):
        self.points.append(xyz)
        self.tints.append(Vector(tint) * wear)
        return len(self.points) - 1

    def stone(self, ring, center, tint, taper, rng):
        # Open buried base. A separate cap centre keeps edge wear off the interior.
        x, y, h = center
        bottom = [self.point((a, b, -.045), tint, .75) for a, b, _ in ring]
        rim = [self.point((x + (a-x)*taper, y + (b-y)*taper, z), tint,
                          rng.uniform(.86, 1.16)) for a, b, z in ring]
        cap = self.point(center, tint)
        for i in range(len(rim)):
            self.faces.extend([(bottom[i-1], bottom[i], rim[i], rim[i-1]),
                               (rim[i-1], rim[i], cap)])

    def export(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.update()
        bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
        colors = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
        for loop in mesh.loops:
            i = loop.vertex_index
            height = min(1, max(0, mesh.vertices[i].co.z / .45))
            light = .68 + .30 * max(0, loop.normal.dot(SUN)) + .12 * height
            colors.data[loop.index].color = (*self.tints[i] * light, 1)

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
        print(name, len(self.points), "points", len(seen), "vertices", len(mesh.loop_triangles), "triangles")
        return data


def stairs():
    piece, rng = Piece(), Random(84)
    for row, seam in enumerate((-.54, .67, -.21)):
        y, h = (row-1)*.87, .06 + row*.055
        for left, right in ((-3.85, seam-.026), (seam+.026, 3.85)):
            chip = rng.uniform(.08, .23)
            outline = [(left+chip, y-.41), (right, y-.41), (right, y+.41),
                       (left, y+.41), (left, y-.41+chip)]
            tint = Vector((.56, .54, .48)) * rng.uniform(.92, 1.04)
            piece.stone([(a, b, h) for a, b in outline],
                        ((left+right)/2, y, h), tint, .993, rng)
    return piece


def bank():
    piece, rng = Piece(), Random(840)
    # Wet toe, mossy shoulder and landward skirt. End profiles match at six units.
    previous = None
    for x, offset, h in [(-3, 0, .21), (-1.5, -.2, .28), (0, .12, .19),
                         (1.5, -.09, .32), (3, 0, .21)]:
        profile = [piece.point((x, -.95+offset, -.04), (.24, .22, .17)),
                   piece.point((x, .25+offset, h), (.48, .41, .27)),
                   piece.point((x, 1.2, -.03), (.29, .41, .22))]
        if previous:
            for i in range(2):
                piece.faces.append((previous[i], profile[i], profile[i+1], previous[i+1]))
        previous = profile
    for x, y, size in [(-2.13, -.32, .72), (-.94, -.56, .45),
                       (.74, -.24, .81), (2.14, -.43, .58)]:
        ring = []
        for i in range(5):
            angle = tau*i/5 + rng.uniform(-.23, .23)
            ring.append((x+size*cos(angle), y+.73*size*sin(angle), size*rng.uniform(.4, .66)))
        piece.stone(ring, (x, y, .76*size), (.41, .45, .42), .69, rng)
    return piece


assets = {"laneSteps": stairs().export("laneSteps"), "riverBank": bank().export("riverBank")}
payload = json.dumps(assets, separators=(",", ":"), allow_nan=False)
template = (HERE / "loader.js.in").read_text(encoding="utf8")
output = HERE.parents[1] / "dist/blender-assets.js"
output.write_text(template.replace("__ASSETS__", payload), encoding="utf8")
print(len(payload), "JSON bytes,", output.stat().st_size, "JS bytes")
