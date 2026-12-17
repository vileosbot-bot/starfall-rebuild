"""V3 prototypes only. Run: blender -b --factory-startup -P scripts/blender/props_v3_r362.py

Each builder returns an r353 Prop. The script measures the actual packed
geometry without writing to the loader or drawing from the game's RNG.
"""
import hashlib
import json
import sys
from math import cos, sin, tau
from pathlib import Path

from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from props_r353 import Prop, ROCK_BOUNDS, TREE_BOUNDS


# Explicit offline contract, in the packed Y-up coordinate system.
TREE_AABB = ((-1.1426, -0.04, -0.8606), (1.0399, 3.14, 1.009))
ROCK_AABB = ((-0.8396, -0.08, -0.5934), (0.6795, 0.8585, 0.6312))
if TREE_AABB != TREE_BOUNDS or ROCK_AABB != ROCK_BOUNDS:
    raise ValueError("V3 is not aligned with the reference packing bounds")

# name: (offline seed, exact triangles, packed bounds)
SPECS = {
    "tree_forest": (36201, 148, TREE_AABB),
    "tree_river": (36202, 148, TREE_AABB),
    "rock_cracked": (36203, 72, ROCK_AABB),
    "rock_flat": (36204, 72, ROCK_AABB),
}

# Existing r353 pigments; Prop.export applies its original bake unchanged.
LEAVES = (
    ("0D393A", "146553", "50A858", "9ACC52"),
    ("083638", "187658", "54AE58", "B7D95E"),
    ("083F42", "258158", "75C056", "C0DF63"),
    ("0D453A", "237D50", "71B945", "D3E457"),
    ("16513F", "34965B", "92C845", "E9E967"),
)


def _new(name):
    seed, count, bounds = SPECS[name]
    return Prop(seed, bounds, count)


def _wood(p, trunk, limbs):
    # 36 faces in the bole, 16 in two branches and 8 in two buttresses.
    rings = []
    for (x, y, z, r), rgb in zip(trunk, ("4A302B", "995235", "783C2C", "AC623A")):
        rings.append([
            p.point((x+r*cos(a), y+r*sin(a), z), rgb, k)
            for i, k in enumerate((1, .87, 1.05, 1.2, .83))
            for a in (.2+i*tau/5,)
        ])
    p.tube(rings)
    for a, b, width in limbs:
        axis = (Vector(b)-Vector(a)).normalized()
        right = axis.cross(Vector((0, 1, 0))).normalized()
        up = axis.cross(right)
        p.tube([
            [p.point(Vector(c)+r*(right*cos(i*tau/3)+up*sin(i*tau/3)), "935234", gain)
             for i, gain in enumerate((.82, 1.17, .97))]
            for c, r in ((a, width), (b, width*.48))
        ])
    for s in (-1, 1):
        p.tetrahedron(
            ((-.12, -.08, -.04), (.20, -.04, -.04), (.57*s, -.31, -.025), (.07, -.10, .52)),
            ("462A24", "643529", "77503A", "B97847"),
        )


def tree_forest():
    """A lifted, almost straight stem with a high crown swept to the right."""
    p = _new("tree_forest")
    _wood(p, ((0, 0, -.04, .31), (.01, 0, .48, .17), (.03, 0, 1.65, .115),
              (.08, 0, 2.48, .085)),
          (((.02, 0, 1.51), (-.74, -.02, 2.03), .12),
           ((.02, 0, 1.71), (1.02, .02, 2.33), .14)))
    for crown in (
        (-.72, -.02, 1.99, .49, .55, .43, 5, .23, LEAVES[0]),
        (.18, -.38, 2.19, .79, .56, .48, 5, .41, LEAVES[1]),
        (.97, .08, 2.30, .82, .62, .53, 6, .28, LEAVES[2]),
        (.55, .26, 2.53, .95, .74, .75, 6, .05, LEAVES[4]),
    ):
        p.crown(*crown)
    return p


def tree_river():
    """Low fork and hanging fans. A single upturned tip keeps the full height."""
    p = _new("tree_river")
    _wood(p, ((0, 0, -.04, .36), (-.06, .03, .36, .25), (.12, .01, .74, .19),
              (.05, 0, 1.60, .11)),
          (((.08, 0, .69), (-.88, -.05, 1.33), .17),
           ((.09, 0, .72), (.91, -.04, 1.30), .17)))
    for x, y, z, rx, ry, phase, palette in (
        (-.93, -.04, 1.31, .61, .61, .20, LEAVES[0]),
        (.93, -.11, 1.30, .66, .66, .56, LEAVES[1]),
        (.01, -.68, 1.40, .72, .57, .32, LEAVES[3]),
        (-.13, .68, 1.54, .80, .59, .53, LEAVES[2]),
    ):
        start = len(p.points)
        p.crown(x, y, z, rx, ry, .80, 4, phase, palette)
        # Hang the basal point toward the outside of each fan.
        p.points[start] = Vector((1.17*x, 1.17*y, z-.89))
    apex = len(p.points)+1
    p.crown(.03, .02, 1.85, 1.44, 1.23, .84, 6, .24, LEAVES[4])
    # The apex is raised without lifting the canopy skirt.
    p.points[apex] = Vector((-.39, .16, 3.14))
    return p


STONE = ("728590", "798D94", "748193", "647A88", "647B86", "738996", "546B7E", "64818D")
RIM = ("577474", "6B7E83", "809593", "8FA088", "567C78", "7D847A", "778B91", "859D9F")
MOSS = ("50853C", "79AC42", "BED952", "98C257", "427E42", "91AD78", "5D8E70", "AABA85")


def _slab(p, outline, top, shoulder, inset, crack=()):
    cx, cy = (sum(axis)/len(outline) for axis in zip(*outline))
    rings = [[], [], [], []]
    for i, (x, y) in enumerate(outline):
        z = top[i]
        shade = "27373D" if i in crack else STONE[i]
        rings[0].append(p.point((x, y, -.08), "27373D", p.rng.uniform(.8, 1.15)))
        for level, scale, height, rgb in (
            (1, .98, z*shoulder, shade),
            (2, inset+.055, z-.055, RIM[i]),
            (3, inset, z, MOSS[i]),
        ):
            rings[level].append(p.point((cx+(x-cx)*scale, cy+(y-cy)*scale, height), rgb))
    p.tube(rings)


def rock_cracked():
    """Paired pentagonal spires with a narrow open cleft and offset shoulders."""
    p = _new("rock_cracked")
    # 2 x 36 triangles. Split runs approximately along the preview sightline.
    _slab(p, ((-.75, -.30), (.08, -.52), (-.14, .51), (-.55, .48), (-.85, .15)),
          (.77, .82, .94, .89, .83), .64, .87, (1, 2))
    _slab(p, ((.16, -.54), (.71, -.37), (.86, .09), (.39, .56), (-.05, .52)),
          (.58, .55, .62, .69, .73), .69, .84, (0, 4))
    return p


def rock_flat():
    """Broad level cap over a projecting low shelf, rather than a domed peak."""
    p = _new("rock_flat")
    # 60 triangles in the plateau and 12 in its detached-looking front lip.
    _slab(p, ((-.76, -.26), (-.49, -.46), (.43, -.45), (.83, -.21),
              (.79, .31), (.42, .58), (-.47, .54), (-.82, .28)),
          (.83,)*8, .34, .75)
    ledge = ((-.85, -.33), (-.14, -.69), (.86, -.51), (.45, -.16))
    p.tube((
        [p.point((x, y, -.08), "273A43") for x, y in ledge],
        [p.point((x*.95, y+.06, (.23, .39, .33, .34)[i]), RIM[i]) for i, (x, y) in enumerate(ledge)],
    ))
    return p


BUILDERS = (tree_forest, tree_river, rock_cracked, rock_flat)


def measure():
    for build in BUILDERS:
        name = build.__name__
        data = build().export(name)
        xyz = [data["positions"][i::3] for i in range(3)]
        bounds = tuple(map(min, xyz)), tuple(map(max, xyz))
        packed = json.dumps(data, separators=(",", ":"), allow_nan=False).encode()
        print(name, "seed", SPECS[name][0], "triangles", len(data["indices"])//3,
              "AABB", bounds, "SHA256", hashlib.sha256(packed).hexdigest())


if __name__ == "__main__":
    measure()
