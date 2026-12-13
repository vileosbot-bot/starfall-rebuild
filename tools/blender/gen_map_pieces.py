"""Run with Blender in a factory-startup session. Local +Y points inland/upstairs."""
from base64 import b64encode
import json
import sys
from struct import pack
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


def grass_wall(seed=8801):
    # A cell at the existing .695 pitch. Four folded blades and four shorter shoots.
    piece, rng = Piece(), Random(seed)
    for i in range(8):
        a = tau*i/8 + rng.uniform(-.22, .22)
        short = i % 2
        radius = rng.uniform(.08, .24) + .10*short
        h = rng.uniform(.98, 1.4) - .35*short
        width = rng.uniform(.11, .16)
        sway = rng.uniform(-.16, .16)

        def blade(side, lift, bend, tint):
            d, t = radius + bend, width*side + sway*lift
            return piece.point((d*cos(a)-t*sin(a), d*sin(a)+t*cos(a), lift*h), tint)

        root = (.115, .32, .14)
        mid = (.31, .54, .18)
        left, right = [blade(k, -.02, 0, root) for k in (1, -1)]
        tip = blade(0, 1, .32, (.48, .70, .24) if i % 3 else (.66, .76, .29))
        if short:
            piece.faces.append((left, right, tip))
        else:
            lmid, rmid = [blade(k, .56, .065, mid) for k in (.77, -.77)]
            piece.faces.extend([(left, right, rmid, lmid), (lmid, rmid, tip)])
    return piece


def jungle_rock(seed=8802):
    piece, rng = Piece(), Random(seed)
    # A tilted fracture plane above a darker buried foot, flanked by two chips.
    rings = []
    for radius, height, tint in [(1, -.08, (.34, .33, .32)),
                                 (.92, .49, (.56, .56, .54)),
                                 (.68, .74, (.72, .71, .63))]:
        ring = []
        for i in range(7):
            a = tau*i/7 + .17
            x, y = .61*radius*cos(a), .50*radius*sin(a)
            z = height + (.26*x + rng.uniform(-.055, .055) if rings else 0)
            ring.append(piece.point((x+.10*height, y+.09*height, z), tint, rng.uniform(.91, 1.08)))
        if rings:
            prev = rings[-1]
            for i in range(7):
                piece.faces.append((prev[i-1], prev[i], ring[i], ring[i-1]))
        rings.append(ring)
    cap = piece.point((.08, .07, .79), (.68, .70, .61))
    for i in range(7):
        piece.faces.append((ring[i-1], ring[i], cap))
    for x, y, size in [(-.48, -.19, .31), (.36, -.36, .23)]:
        outline = [(x+size*cos(a), y+.83*size*sin(a), size*rng.uniform(.75, 1.3))
                   for a in (.29, 1.51, 3.52, 4.94)]
        piece.stone(outline, (x, y, size*1.36), (.55, .59, .49), .66, rng)
    return piece


def jungle_tree(seed=8803):
    piece, rng = Piece(), Random(seed)
    # Flared roots and leaning trunk. Stagger the crowns to break up the top view.
    prev = None
    for h, radius, offset, tint in [(-.035, .40, 0, (.28, .20, .14)),
                                    (.36, .21, .04, (.47, .32, .20)),
                                    (1.77, .145, -.12, (.54, .39, .23))]:
        ring = [piece.point((offset+radius*cos(i*tau/6), radius*sin(i*tau/6), h), tint)
                for i in range(6)]
        if prev:
            for i in range(6):
                piece.faces.append((prev[i-1], prev[i], ring[i], ring[i-1]))
        prev = ring

    for x, y, z, r, h, tint in [
        (-.44, -.08, 1.48, .72, .65, (.19, .42, .26)),
        (.40, .26, 1.67, .73, .72, (.26, .49, .22)),
        (.21, -.48, 1.93, .60, .62, (.34, .55, .23)),
        (-.16, .08, 2.31, .78, .79, (.39, .60, .24)),
    ]:
        base = piece.point((x, y, z-.67*h), tint, .54)
        peak = piece.point((x-.14*r, y+.07*r, z+h), tint, 1.16)
        phase = rng.random()*tau
        lower, upper = [], []
        for i in range(7):
            a = phase + i*tau/7
            d = r*rng.uniform(.84, 1.08)
            lower.append(piece.point((x+d*cos(a), y+d*sin(a), z+rng.uniform(-.10, .08)), tint, .80))
            upper.append(piece.point((x+.69*d*cos(a+.21), y+.69*d*sin(a+.21),
                                      z+h*rng.uniform(.54, .81)), tint, rng.uniform(.94, 1.12)))
        for i in range(7):
            piece.faces.extend([(base, lower[i], lower[i-1]),
                                (lower[i-1], lower[i], upper[i], upper[i-1]),
                                (upper[i-1], upper[i], peak)])
    return piece


def encode(data):
    # Preserve all four decimal places, including the wider r84 stair coordinates.
    def triples(field):
        values = [round(v*10000) for v in data[field]]
        return list(zip(*[iter(values)]*3))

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


# Replacement counts from _buildScenery with seed 20261122 (r84 already placed).
REPLACEMENTS = {"grassWall": (854, 411*15 + 443*18),
                "jungleRock": (64, 64*76), "jungleTree": (120, 120*190)}


def strip_render_metadata(path):
    # Blender writes wall-clock time and Cycles timings even with the stamp disabled.
    png = path.read_bytes()
    clean = bytearray(png[:8])
    start = 8
    while start < len(png):
        end = start + 12 + int.from_bytes(png[start:start+4], "big")
        if png[start+4:start+8] not in (b"tEXt", b"eXIf", b"tIME", b"iTXt", b"zTXt"):
            clean.extend(png[start:end])
        start = end
    path.write_bytes(clean)


def preview(name, assets):
    scene = bpy.context.scene
    obj = bpy.data.objects[name]
    for other in scene.objects:
        other.hide_render = other != obj
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "COLOR_0"
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = .88
    mat.node_tree.links.new(attr.outputs["Color"], shader.inputs["Base Color"])
    obj.data.materials.append(mat)

    dest = HERE.parents[1] / "assets/preview" / name
    dest.mkdir(parents=True, exist_ok=True)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.render.resolution_percentage = 100
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.14, .18, .23, 1)
    light = bpy.data.lights.new(name, "AREA")
    light.energy, light.size = 1100, 6
    lamp = bpy.data.objects.new(name + "Key", light)
    scene.collection.objects.link(lamp)
    lamp.location = (-3, -4, 7)
    lamp.rotation_euler = (-lamp.location).to_track_quat('-Z', 'Y').to_euler()
    camera = bpy.data.cameras.new(name)
    camera.type = "ORTHO"
    scene.camera = cam = bpy.data.objects.new(name + "Camera", camera)
    scene.collection.objects.link(cam)
    views = [
        ("hero", (4, -10, 7), 9.6), ("front", (0, -10, 0), 8.8),
        ("side", (10, 0, 0), 3.5), ("top", (0, 0, 10), 8.8)
    ]
    center = Vector((0, 0, .12))
    if name in REPLACEMENTS:
        center = sum((Vector(v) for v in obj.bound_box), Vector()) / 8
    for view, eye, scale in views:
        if name in REPLACEMENTS:
            # Fit the projected mesh in the 16:9 frame, with equal margins on both sides.
            rotate = (-Vector(eye)).to_track_quat('-Z', 'Y').inverted()
            projected = [rotate @ (v.co - center) for v in obj.data.vertices]
            scale = 2.32 * max(max(abs(v.x), abs(v.y)*16/9) for v in projected)
        cam.location = Vector(eye) + center
        cam.rotation_euler = (-Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
        camera.ortho_scale = scale
        scene.render.filepath = str(dest / (view + ".png"))
        bpy.ops.render.render(write_still=True)
        if name in REPLACEMENTS:
            strip_render_metadata(Path(scene.render.filepath))

    counts = {"laneSteps": 3, "riverBank": 6}
    baseline = 89049
    if name in REPLACEMENTS:
        baseline += sum(count * len(assets[k]["indices"])//3 for k, count in counts.items())
        counts = {k: pair[0] for k, pair in REPLACEMENTS.items()}
    delta = sum(count * len(assets[k]["indices"])//3 for k, count in counts.items())
    missing = [p for p in bpy.utils.blend_paths(absolute=True) if not Path(p).exists()]
    manifest = dict(
        name=name, objects=sum(o.type == 'MESH' and not o.hide_render for o in scene.objects),
        triangles=len(obj.data.loop_triangles), materials=len(obj.data.materials),
        dimensionsXYZ=[round(obj.dimensions[i], 4) for i in (0, 2, 1)],  # runtime Y-up
        vertexColors="COLOR_0" in obj.data.color_attributes,
        missingExternalFiles=len(missing),
        nanCount=sum(v != v for values in assets[name].values() for v in values),
        instances=counts[name], instanceTriangles=counts[name]*len(obj.data.loop_triangles),
        scenery=dict(baseline=baseline, added=delta, total=baseline+delta, budget=90000))
    if name in REPLACEMENTS:
        coords = assets[name]["positions"]
        axes = [coords[i::3] for i in range(3)]
        removed = sum(pair[1] for pair in REPLACEMENTS.values())
        manifest.update(boundsXYZ=dict(min=list(map(min, axes)), max=list(map(max, axes))),
                        dimensionsXYZ=[round(max(a)-min(a), 4) for a in axes],
                        replacedTriangles=REPLACEMENTS[name][1], exportBytes=len(encode(assets[name])))
        manifest["scenery"].update(removed=removed, net=delta-removed, total=baseline+delta-removed)
        if delta > removed or manifest["exportBytes"] > 200000 or manifest["triangles"] > (500 if name == "grassWall" else 2000):
            raise ValueError(manifest)
    if missing or manifest["nanCount"] or manifest["scenery"]["total"] > 90000:
        raise ValueError(manifest)
    (dest / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False)+"\n")


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.world = bpy.data.worlds.new("Studio")
assets = {"laneSteps": stairs().export("laneSteps"), "riverBank": bank().export("riverBank")}
for name, build in [("grassWall", grass_wall), ("jungleRock", jungle_rock), ("jungleTree", jungle_tree)]:
    assets[name] = build().export(name)
payload = json.dumps({k: encode(v) for k, v in assets.items()}, separators=(",", ":"), allow_nan=False)
template = (HERE / "loader.js.in").read_text(encoding="utf8")
output = HERE.parents[1] / "dist/blender-assets.js"
output.write_text(template.replace("__ASSETS__", payload), encoding="utf8")
print(len(payload), "JSON bytes,", output.stat().st_size, "JS bytes")
for name in assets:
    if name not in REPLACEMENTS and "--r88-only" in sys.argv:
        continue
    preview(name, assets)
