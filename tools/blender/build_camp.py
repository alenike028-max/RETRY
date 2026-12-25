"""Builds the service park props from the downloaded packs.

blender -b --factory-startup --python build_camp.py -- <folder with unpacked models> <out.glb>

Each prop becomes one node. Materials called `brand*` take the team's colour in the game.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).parent))
from common import args, bake, export, join, points, shrink_images  # noqa: E402

STREET = "street_asset_pack"
STREET_SCALE = 0.47
FLAT = {"Metal.001": (0.38, 0.4, 0.42), "BLACK.001": (0.02, 0.021, 0.023), "TIRE_1.001": (0.012, 0.012, 0.013),
        "Black_material.001": (0.02, 0.02, 0.022), "Wheel.001": (0.35, 0.36, 0.38), "RED_GLASS.001": (0.4, 0.01, 0.01)}


def fetch(folder, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(folder / name / "scene.gltf"))
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in before and o.type == "MESH"]


def lighten(obj, budget):
    weld = obj.modifiers.new("weld", "WELD")
    weld.merge_threshold = max(obj.dimensions) * 1e-4
    light = obj.modifiers.new("light", "DECIMATE")
    light.ratio = min(1, budget / max(1, len(obj.data.polygons)))
    return bake(obj)


def flat(name, rgb):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1)
    return m


def stand(obj, scale=(1, 1, 1), turn=0.0):
    """Centres the prop on its footprint, on the ground."""
    obj.data.transform(Matrix.Rotation(turn, 4, "Z") @ Matrix.Diagonal((*scale, 1)))
    p = points(obj)
    lo, hi = p.min(0), p.max(0)
    obj.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    print("PROP", obj.name, len(obj.data.polygons), [round(float(x), 2) for x in hi - lo], [m.name for m in obj.data.materials])
    return obj


def main():
    folder, out = args()
    folder = Path(folder)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    done = []

    tent = join([lighten(o, 3200) for o in fetch(folder, "display_tent")], "tent")
    tent.data.materials[0].name = "brand_tent"
    done.append(stand(tent, (3.05, 4.5, 3.1)))

    parts = []
    for o in fetch(folder, "lct_3000_95_-_low_poly_model"):
        name = o.name
        if any(k in name for k in ("Badges", "Numberplate", "Interior", "Steering", "_Inner", "Brakelights", "Reverse", "Blinkers", "Headlights_UCB")):
            continue
        part = lighten(o, 2600 if "Bottom" in name else 420 if "Wheel" in name else 1800)
        if "Glass" in name.split("UCB")[0] and "lights" not in name.split("UCB")[0] or "Windshield" in name:
            part.data.materials[0] = flat("glass", (0.012, 0.016, 0.02))
        elif "Bodymat" in name:
            part.data.materials[0] = flat("brand_truck", (0.8, 0.8, 0.8))
        parts.append(part)
    done.append(stand(join(parts, "truck"), turn=-math.pi / 2))

    keep = {4: 1500, 7: 60, 13: 120, 15: 200, 26: 300, 29: 116, 30: 4, 33: 136, 37: 400, 47: 12, 51: 12, 57: 300, 59: 400, 62: 400, 40: 76, 80: 1500, 85: 500}
    parts = []
    for o in fetch(folder, "truck_trailer_free"):
        number = int(o.name.split("_")[1].split(".")[0])
        if number not in keep:
            continue
        part = lighten(o, keep[number])
        name = part.data.materials[0].name
        part.data.materials[0] = flat("brand_trailer", (0.8, 0.8, 0.8)) if name.startswith("Trailer_White") else flat(name.split(".")[0] + "_flat", FLAT[name])
        parts.append(part)
    done.append(stand(join(parts, "trailer"), (0.355, 0.33, 0.31)))

    chest = join([lighten(o, 260) for o in fetch(folder, "tool_chest")], "chest")
    done.append(stand(chest, (0.284,) * 3, -math.pi / 2))
    done.append(stand(join([lighten(o, 1700) for o in fetch(folder, "diesel_generator")], "generator")))
    done.append(stand(join([lighten(o, 900) for o in fetch(folder, "old_dirty_stacked_tires_pbr_textures_free")], "tyres"), (0.46,) * 3))

    street = fetch(folder, STREET)
    for name, prefixes, budget in (
        ("barrier", ("metal_barrier1_",), 1100), ("cone", ("Cone_",), 420), ("sign", ("warning_",), 200),
        ("barrel", ("Barrel_",), 420), ("crate", ("Cube.001_Cardboard2",), 200), ("block", ("red_barrier_",), 700),
    ):
        prop = join([lighten(o, budget) for o in street if o.name.startswith(prefixes)], name)
        turn = 0.0
        if name in ("barrier", "block"):
            # The pack is laid out at odd angles, so line the long side up with X.
            p = points(prop)[:, :2]
            top = p - p.mean(0)
            import numpy as np
            _, _, axes = np.linalg.svd(top, full_matrices=False)
            turn = -math.atan2(axes[0][1], axes[0][0])
        done.append(stand(prop, (STREET_SCALE,) * 3, turn))

    for m in bpy.data.materials:
        for node in list(m.node_tree.nodes) if m.use_nodes else ():
            if node.type == "NORMAL_MAP":
                m.node_tree.nodes.remove(node)
    shrink_images(256, ("Tools", "lambert", "Material_base", "Barrier1", "UCB_BOTTOM"), 512)
    export(out, done, export_normals=True)


main()
