"""Run blender -b --python-exit-code 1 --python tools/blender/gen_ranged_minion.py.

Keep gen_melee_minion.py alongside this file for the shared builder and exporter.
All three outputs stay beside this script. No game files are written.
"""
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import gen_melee_minion as base

SEED = 210
ASSETS = HERE / "ranged-minion-assets.json"
MANIFEST = HERE / "ranged-minion-manifest.json"
PREVIEW = HERE / "ranged-minion-preview.png"


def build(primary):
    b = base.MeshBuilder(SEED, primary)
    b.palettes["light"] = ((.12, .43, .60), (.34, .86, .99), (.86, 1, 1))

    def loft(rows, bands, sides=8, toward_front=False):
        """Connect elliptical sections along Z or toward the face (-Y)."""
        rings = []
        for x, y, z, w, d in rows:
            ring = []
            for i in range(sides):
                angle = math.tau * i / sides
                u, v = w * math.cos(angle), d * math.sin(angle)
                ring.append((x+u, y, z+v) if toward_front else (x+u, y+v, z))
            rings.append(ring)
        b.add_face(rings[0][::-1], bands[0][0], 0)
        for lower, upper, (paint, tone) in zip(rings, rings[1:], bands):
            for i in range(sides):
                j = (i+1) % sides
                b.add_face((lower[i], lower[j], upper[j], upper[i]), paint, tone)
        b.add_face(rings[-1], bands[-1][0], 0 if toward_front else 2)

    # Staggered boots under a flared robe with a woven gold hem.
    for s in (-1, 1):
        x, y = .133*s, .05*s
        loft([(x,y-.04,0,.108,.155), (x,y-.04,.105,.115,.16),
              (x,y,.19,.084,.09), (x,y,.41,.088,.095)],
             [('dark',1), ('leather',1), ('leather',0)], 6)
    loft([(0,.04,.265,.32,.24), (0,.038,.302,.313,.236),
          (0,0,.73,.178,.142), (0,0,.815,.19,.15),
          (0,0,1.075,.25,.182), (0,0,1.15,.15,.12)],
         [('gold',1), ('team',1), ('leather',1), ('dark',2), ('team',0)])
    b.add_prism_xz([(0,.305), (.098,.43), (.078,.74), (-.078,.74), (-.098,.43)],
                   -.212, -.113, 'team', 0)
    b.add_prism_xz([(0,.695), (.08,.775), (0,.855), (-.08,.775)], -.225,-.14,'gold')
    loft([(0,0,.945,.33,.212), (0,0,.976,.334,.215),
          (0,0,1.125,.28,.205), (0,0,1.17,.18,.17)],
         [('gold',1), ('team',1), ('team',2)])

    # Swept hood, bright bound rim, recessed dark mask and two star-lit eyes.
    loft([(0,.35,1.49,.039,.046), (0,.135,1.36,.218,.24),
          (0,-.105,1.33,.271,.27), (0,-.214,1.31,.244,.227),
          (0,-.232,1.31,.217,.201), (0,-.217,1.31,.193,.178)],
         [('team',1), ('team',1), ('team',2), ('gold',1), ('dark',1)], toward_front=True)
    for s in (-1, 1):
        x = s*.082
        b.add_prism_xz([(x,1.26), (x+.026,1.314), (x,1.361), (x-.026,1.314)],
                       -.226,-.216,'light',2)
        # Sleeves reach forward. The open hand supports a small floating mote.
        hand = (s*.416, -.248, .887 if s > 0 else .922)
        loft([(s*.238,0,1.056,.108,.11), (s*.335,-.094,.824,.106,.108),
              (*hand,.08,.085)],
             [("team",0), ("steel",1)], 6, toward_front=True)
        b.add_ellipsoid(hand, (.104,.103,.1), 'leather', 6, 2, False)
        b.add_ellipsoid((s*.265,0,1.042), (.15,.177,.122), 'steel', 6, 2)
    b.add_ellipsoid((-.416,-.248,1.116), (.083,.083,.108), 'light', 5, 1)

    # A faceted crystal suspended in a split gilded crescent.
    x, y = .416, -.248
    loft([(x,y,z,r,r) for z,r in [(.115,.046),(.21,.029),(1.17,.034),
                                   (1.225,.075),(1.266,.06)]],
         [('gold',1), ('leather',1), ('gold',1), ('gold',2)], 6)
    for s in (-1, 1):
        wing = [(x+s*u,z) for u,z in [(.012,1.226),(.116,1.267),
                (.166,1.463),(.087,1.352)]]
        b.add_prism_xz(wing,y-.032,y+.032,'gold')
    b.add_ellipsoid((x,y,1.446), (.114,.114,.154), 'light', 6, 1)
    b.normalize_origin()
    return b


def render(objects):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (.12,.16,.23)
    material = base.make_vertex_color_material()
    for obj, side in zip(objects, (-1, 1)):
        obj.data.materials.append(material)
        obj.location.x = side*.81
        obj.rotation_euler.z = -side*.36
    bpy.ops.mesh.primitive_plane_add(size=100, location=(0,0,-.002))
    floor = bpy.data.materials.new('Slate')
    floor.diffuse_color = (.042,.062,.096,1)
    bpy.context.object.data.materials.append(floor)
    target = Vector((0,0,.79))
    for location, power, color in [((-3,-4,5),550,(1,.91,.78)),
                                   ((2,2,3),480,(.56,.77,1))]:
        bpy.ops.object.light_add(type='AREA', location=location)
        lamp = bpy.context.object
        lamp.data.energy, lamp.data.size, lamp.data.color = power, 3, color
        lamp.rotation_euler = (target-lamp.location).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add(location=(0,-6,2.55))
    camera = scene.camera = bpy.context.object
    camera.rotation_euler = (target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 3.48
    scene.render.filepath = str(PREVIEW)
    bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pieces, variants, objects = {}, {}, []
    for team, key, color in [('blue','rangedMinion',base.PRIMARY_COLOR_BLUE),
                             ('red','rangedMinionRed',base.PRIMARY_COLOR_RED)]:
        obj = build(color).create_mesh(key)
        data, triangles, vertices = base.export_mesh(obj.data)
        base.validate_payload(data, triangles, key)
        pieces[key] = data
        objects.append(obj)
        variants[team] = dict(key=key, primaryColor=color, triangles=triangles,
                              exportedVertices=vertices)
    blue, red = pieces.values()
    if any(blue[k] != red[k] for k in ('positions','normals','indices')) or blue['colors'] == red['colors']:
        raise ValueError('Expected a color-only team swap')
    dimensions, bottom, top = base.runtime_dimensions(objects[0])
    if abs(bottom) > .001 or abs(top-base.TARGET_HEIGHT) > .001:
        raise ValueError('Unexpected ground or height')
    payload = json.dumps(pieces, separators=(',', ':'), allow_nan=False)
    manifest = dict(
        asset='rangedMinion', category='field-unit', variants=variants, seed=SEED,
        coordinateSystem=dict(authoring='Blender Z-up', runtime='Y-up', facing='+Z',
                              conversion='(x, y, z) -> (x, z, -y)', unitScale='1 Blender unit = 1 meter'),
        origin='bottom-center of the complete asset bounds at (0, 0, 0)',
        dimensionsRuntimeXYZ=dimensions, heightMeters=dimensions[1],
        vertexColors=dict(attribute='COLOR_0', domain='CORNER'), textures=0, materials=1,
        trianglesPerInstance=triangles, budget=base.MAX_TRIANGLES_PER_VARIANT,
        maxTrianglesPerVariant=base.MAX_TRIANGLES_PER_VARIANT,
        oneWaveInstances=6, oneWaveSceneTriangles=6*triangles,
        instances=12, instanceTriangles=12*triangles, sceneTrianglesAtInstanceBudget=12*triangles,
        exportedVariantGeometryTriangles=2*triangles, exportBytes=len(payload.encode()),
        replacementMode='asset-export-only', pendingRender3dWire=True, loaderTemplateUsed=False,
        replacedTriangles=None, netInstanceDelta=None, nanCount=0,
        previewFiles={'rangedMinionBlue':[PREVIEW.name], 'rangedMinionRed':[PREVIEW.name]},
        outputs=[ASSETS.name, MANIFEST.name])
    ASSETS.write_text(payload, encoding='utf8')
    MANIFEST.write_text(json.dumps(manifest, indent=2, allow_nan=False)+'\n', encoding='utf8')
    print('Triangles per ranged minion:', triangles)
    render(objects)


if __name__ == '__main__':
    main()
