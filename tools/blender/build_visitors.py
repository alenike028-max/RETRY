"""Makes light parked cars from downloaded ones, in the game's vehicle frame.

blender -b --factory-startup --python build_visitors.py -- <lancia|audi|civil> <scene.gltf> <out.glb>
"""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).parent))
from common import args, bake, centre, export, join, load, points, shrink_images  # noqa: E402

GROUND = -0.46
CIVIL = {"Hatchback": "hatchback", "minivan": "van", "Offroad": "offroad", "Pickup": "pickup"}
# Triangles for each material. Materials that are not listed are left out.
LANCIA = {"Paint": 5200, "Black": 1600, "detail_1": 3200, "glass": 400, "Chrome_Detail": 1500, "Light": 500, "Light_Rear": 400, "material": 2400, "Tire": 1300}
AUDI = {"a3MI_1443010001_008": 7500, "a3MI_Exhaust1": 1800, "a3MI_Glass_In_WindowGlass1": 500, "a3MI_Cabin_Plastic_A1": 900, "CrbnMI_Cabin_Carbon_A1": 1200,
        "a3MI_ChangeA_Tyre1": 1400, "a3MI_ChangeA_Rim1": 2600, "a3MI_Light1": 900, "CrbnMI_Grid_B1": 500, "grid_2MI_Grid_A1": 500, "a3MI_Special_Patch_A1": 500}


def dark():
    m = bpy.data.materials.get("darkglass")
    if not m:
        m = bpy.data.materials.new("darkglass")
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.012, 0.016, 0.02, 1)
    return m


def lighten(obj, budget):
    weld = obj.modifiers.new("weld", "WELD")
    weld.merge_threshold = 0.0005
    light = obj.modifiers.new("light", "DECIMATE")
    light.ratio = min(1, budget / max(1, len(obj.data.polygons)))
    out = bake(obj)
    bpy.data.objects.remove(obj)
    return out


def rally(source, budgets, tyre, paint, glass, scale):
    load(source)
    groups = {}
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        material = o.data.materials[0].name if o.data.materials else ""
        groups.setdefault(material, []).append(bake(o))
    for name, objects in sorted(groups.items()):
        print("MATERIAL", name, sum(len(o.data.polygons) for o in objects), "kept" if name in budgets else "left out")
    parts = {}
    for name, budget in budgets.items():
        if name in groups:
            part = join(groups[name], "part_" + name)
            part.data.transform(Matrix.Scale(scale, 4))
            parts[name] = lighten(part, budget)
    wheels = points(parts[tyre])
    lo, hi = wheels.min(0), wheels.max(0)
    for name in glass:
        if name in parts:
            parts[name].data.materials[0] = dark()
    parts[paint].data.materials[0].name = "paint"
    parts[tyre].data.materials[0].name = "tire"
    car = join(list(parts.values()), "car")
    car.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, GROUND - lo[2])))
    return [car]


def erase_sponsor():
    """Paints over a drinks brand on the Lancia. Boxes are left, right, top, bottom as parts of the image."""
    image = next(i for i in bpy.data.images if i.name.startswith("Paint_base"))
    w, h = image.size
    data = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(data)
    data = data.reshape(h, w, 4)
    for left, right, top, bottom in ((0.425, 0.72, 0.322, 0.362), (0.832, 0.862, 0.37, 0.585)):
        rows, columns = slice(int(h * (1 - bottom)), int(h * (1 - top))), slice(int(w * left), int(w * right))
        data[rows, columns] = np.median(data[rows, columns].reshape(-1, 4), axis=0)
    image.pixels.foreach_set(data.ravel())
    image.pack()


def civil(source):
    load(source)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    cars = []
    for word, name in CIVIL.items():
        body = [o for o in meshes if o.name.startswith(word)]
        baked = {o.name: bake(o) for o in body}
        middle = centre(next(b for n, b in baked.items() if "_Body_" in n))
        wheels = [bake(o) for o in meshes if o.name.startswith("Wheel_")]
        wheels.sort(key=lambda w: (centre(w) - middle).xy.length)
        for w in wheels[4:]:
            bpy.data.objects.remove(w)
        wheels = wheels[:4]
        hub = sum((centre(w) for w in wheels), Vector()) / 4
        ground = min(points(w)[:, 2].min() for w in wheels)
        # The pack stands in a circle, all noses toward the middle.
        inward = -middle.xy.normalized()
        turn = -math.pi / 2 - math.atan2(inward.y, inward.x)
        parts = []
        for part in [*baked.values(), *wheels]:
            glass = "_Glass_" in part.name
            part = lighten(part, 3000 if "_Body_" in part.name else 200 if "Wheel" not in part.name else 260)
            if glass:
                part.data.materials[0] = dark()
            parts.append(part)
        car = join(parts, name)
        car.data.transform(Matrix.Rotation(turn, 4, "Z") @ Matrix.Translation((-hub.x, -hub.y, GROUND - ground)))
        for m in car.data.materials:
            if m.name.startswith("Body"):
                m.name = "paint_" + name
            elif m.name.startswith("Whe"):
                m.name = "tire_" + name
        cars.append(car)
    return cars


def main():
    kind, source, out = args()
    if kind == "lancia":
        cars = rally(source, LANCIA, "Tire", "Paint", ("glass",), 1)
        erase_sponsor()
    elif kind == "audi":
        cars = rally(source, AUDI, "a3MI_ChangeA_Tyre1", "a3MI_1443010001_008", ("a3MI_Glass_In_WindowGlass1",), 100)
    else:
        cars = civil(source)
    for car in cars:
        p = points(car)
        print("CAR", car.name, len(car.data.polygons), [round(float(v), 2) for v in p.min(0)], [round(float(v), 2) for v in p.max(0)], [m.name for m in car.data.materials])
    for m in bpy.data.materials:
        for node in list(m.node_tree.nodes) if m.use_nodes else ():
            if node.type == "NORMAL_MAP":
                m.node_tree.nodes.remove(node)
    shrink_images(256, ("1443010001", "Paint_base", "detail_1", "Body"), 512 if kind == "civil" else 1024)
    export(out, cars, export_normals=True)


main()
