"""Builds rocks, barriers, bridges, houses, hay, and still animals from the downloaded packs.

blender -b --factory-startup --python build_scenery.py -- <folder with unpacked models> <out.glb>

Each object becomes one node on the ground, long side along -Y (the game's +Z).
"""
import math
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(__file__))
import bmesh
import bpy
from common import args, bake, export, join, points, shrink_images
from mathutils import Matrix

BEASTS = {"goat": ("M_MountainGoat", "MountainGoat_Antle"), "bighorn": ("M_BighornSheep", "M_BighornSheep_Antler"), "moose": ("M_Moose", "M_Moose_Antler"), "fox": ("M_Fox",)}


def fetch(folder, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(folder / name / "scene.gltf"))
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in before and o.type == "MESH" and not o.name.startswith("Icosphere") and o.data.materials]


def light(o, budget):
    if len(o.data.polygons) > budget:
        weld = o.modifiers.new("weld", "WELD")
        weld.merge_threshold = max(o.dimensions) * 1e-4
        o.modifiers.new("light", "DECIMATE").ratio = budget / len(o.data.polygons)
    return bake(o)


def stand(obj, name, scale=1.0, turn=0.0, sink=0.0):
    obj.name = obj.data.name = name
    obj.data.transform(Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(scale, 4))
    p = points(obj)
    lo, hi = p.min(0), p.max(0)
    obj.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2] - sink)))
    print("PROP", name, len(obj.data.polygons), [round(float(x), 2) for x in hi - lo], [m.name for m in obj.data.materials])
    return obj


def main():
    folder, out = args()
    folder = Path(folder)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    done = []
    for i, o in enumerate(sorted(fetch(folder, "rocks_set_stone_collection_scan"), key=lambda o: o.name)):
        done.append(stand(light(o, 700), f"rock_{i}", sink=0.12))

    # Two metres from the middle of the rail, with one post, so pieces join up along a bend.
    rail = bake(next(o for o in fetch(folder, "guardrail_and_terminal") if "terminal" not in o.name))
    bm = bmesh.new()
    bm.from_mesh(rail.data)
    for x, side in ((0.5, -1), (2.5, 1)):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(x, 0, 0), plane_no=(side, 0, 0), clear_outer=True)
    bm.to_mesh(rail.data)
    bm.free()
    # The beam ends up at X = 0, posts toward +X.
    rail.data.transform(Matrix.Translation((-1.5, 0, 0)))
    rail.data.transform(Matrix.Rotation(-math.pi / 2, 4, "Z"))
    rail.name = rail.data.name = "rail"
    print("PROP rail", len(rail.data.polygons), points(rail).min(0).round(2), points(rail).max(0).round(2))
    done.append(rail)

    # The roadway keeps its height above the origin, which the game aligns with the deck.
    bridge = bake(fetch(folder, "stone_bridge_3arch")[0])
    p = points(bridge)
    lo, hi = p.min(0), p.max(0)
    middle = p[(abs(p[:, 1]) < 2.5) & (p[:, 2] > 8)]
    print("DECK", middle[:, 2].min().round(2), middle[:, 2].max().round(2), sorted({round(float(y), 1) for y in abs(p[p[:, 2] > hi[2] - 2.0][:, 1])}))
    bridge.data.transform(Matrix.Rotation(math.pi / 2, 4, "Z") @ Matrix.Translation((-(lo[0] + hi[0]) / 2, 0, 0)))
    bridge.name = bridge.data.name = "bridge"
    done.append(bridge)

    done.append(stand(join([light(o, 1500) for o in fetch(folder, "wooden_log_cabin")], "cabin"), "cabin", 0.0135))
    izba = [light(o, 900) for o in fetch(folder, "russian_izba_-_low-poly_3d_game_asset") if "ground" not in o.data.materials[0].name and "patina" not in o.data.materials[0].name]
    done.append(stand(join(izba, "izba"), "izba"))
    barn = [light(o, 400) for o in fetch(folder, "old_wooden_barn_house_4") if not any(k in o.data.materials[0].name for k in ("grass", "straw", "Wet_ground", "trunk", "Fabric"))]
    done.append(stand(join(barn, "barn"), "barn", 1.45))
    hay = sorted(fetch(folder, "hay_bales"), key=lambda o: -o.dimensions.z)
    done.append(stand(light(hay[0], 700), "hay_round", 0.85, math.pi / 2))
    done.append(stand(light(hay[1], 260), "hay_small"))
    pack = fetch(folder, "ultimate_animal_pack_100_animals__50_off")
    for name, materials in BEASTS.items():
        parts = [light(o, 2600 if o.data.materials[0].name == materials[0] else 500) for o in pack if o.data.materials[0].name.split(".0")[0] in materials]
        done.append(stand(join(parts, name), name))

    for m in bpy.data.materials:
        for node in list(m.node_tree.nodes) if m.use_nodes else ():
            if node.type == "NORMAL_MAP":
                m.node_tree.nodes.remove(node)
    used = {m.name for o in done for m in o.data.materials}
    for material in [m for m in bpy.data.materials if m.name not in used]:
        bpy.data.materials.remove(material)
    for image in [i for i in bpy.data.images if not i.users]:
        bpy.data.images.remove(image)
    bridge_maps = [n.image.name for n in bridge.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
    shrink_images(512, bridge_maps, 1024)
    export(out, done, export_normals=True, export_animations=False)


main()
