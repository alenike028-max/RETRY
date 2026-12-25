"""Makes a light, one-piece copy of a converted car, for the roadside.

Usage: blender --background --factory-startup --python build_parked.py -- in.glb out.glb
"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).parent))
from common import args, bake, export, join, load, shrink_images  # noqa: E402

DROP = ("steering", "interior", "wiper_a", "wiper_b")
BUDGET = {"shell": 6500, "hood": 700, "wing": 900, "bumper_front": 1500, "bumper_rear": 1200, "glass": 700}


def main():
    source, out = args()
    load(source)
    kept = []
    for obj in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        name = obj.name
        if name in DROP:
            continue
        budget = BUDGET.get(name, 420 if name.startswith("rim") else 260 if name.startswith("tire") else 600)
        weld = obj.modifiers.new("weld", "WELD")
        weld.merge_threshold = 0.0005
        light = obj.modifiers.new("light", "DECIMATE")
        light.ratio = min(1, budget / max(1, len(obj.data.polygons)))
        kept.append(bake(obj))
    car = join(kept, "car")
    dark = bpy.data.materials.new("darkglass")
    dark.use_nodes = True
    dark.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.012, 0.016, 0.02, 1)
    for slot in car.material_slots:
        if any(k in slot.material.name for k in ("window", "transparent", "glass_light")):
            slot.material = dark
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = car
    car.select_set(True)
    bpy.ops.object.material_slot_remove_unused()
    print("TRIANGLES", len(car.data.polygons), [m.name for m in car.data.materials])
    shrink_images(256, ("body_baseColor", "car_paint"), 1024)
    export(out, [car], export_normals=True)


main()
