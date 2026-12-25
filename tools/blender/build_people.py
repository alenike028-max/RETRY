"""Builds the crowd, mechanics, and marshals as still figures that share one texture.

blender -b --factory-startup --python build_people.py -- <folder with unpacked models> <out.glb>

Nodes are called <role>_<number>, with a `_far` copy of few faces. Feet are at the origin, facing the viewer.
"""
import math
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import bmesh
import numpy as np
from common import args, bake, colour_copies, join, points
from mathutils import Matrix
from person import armature, atlas, bind, read_person, turn_bones

NEAR, FAR = 3000, 420


def both(bone, x, y, z):
    return {f"{bone}_L": (x, y, z), f"{bone}_R": (-x, y, z)}


# What the mechanics do in the service park.
WORK = {
    "work_0": {**both("upper_arm", 0.62, 0.35, -0.9), **both("forearm", -0.85, -0.35, -0.5), **both("hand", -0.8, -0.3, -0.6), "head": (0.1, -0.12, 1)},
    "work_1": {**both("upper_arm", 0.2, -0.45, -0.9), **both("forearm", -0.35, -1, 0.25), **both("hand", -0.3, -1, 0.1), "chest": (0, -0.2, 1), "head": (0, -0.5, 1)},
    "work_2": {"upper_arm_R": (-0.35, -1, -0.15), "forearm_R": (-0.2, -1, 0.1), "hand_R": (-0.1, -1, 0), "head": (-0.25, -0.15, 1), "upper_arm_L": (0.5, 0.3, -1), "forearm_L": (-0.7, -0.4, -0.5)},
}


# Outlines of a real-looking badge on one shirt, in pixels of its 1024 px texture, from the top left.
BADGE = (
    ((331, 139), (342, 138), (354, 156), (394, 189), (389, 261), (332, 274), (298, 304), (273, 291), (276, 275), (284, 268), (276, 233), (280, 205), (283, 174), (297, 174), (322, 150)),
    ((845, 391), (908, 394), (921, 392), (926, 383), (946, 380), (946, 392), (924, 402), (893, 428), (847, 396)),
    ((100, 615), (122, 615), (143, 626), (177, 631), (192, 665), (180, 677), (142, 653), (120, 643)),
)


def without_badge(image):
    """Paints the badge over with the colour of the shirt."""
    width, height = image.size
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(height, width, 4)
    x, y = np.meshgrid(np.arange(width) * 1024 / width, (height - 1 - np.arange(height)) * 1024 / height)
    for outline in BADGE:
        inside = np.zeros((height, width), bool)
        for (ax, ay), (bx, by) in zip(outline, outline[1:] + outline[:1]):
            if ay != by:
                inside ^= ((ay > y) != (by > y)) & (x < (bx - ax) * (y - ay) / (by - ay) + ax)
        pixels[inside, :3] = (0.262, 0.212, 0.196)
    image.pixels.foreach_set(pixels.ravel())
    image.pack()


def fetch(folder, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(folder / name / "scene.gltf"))
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in before]


def still(obj, name, turn=0.0, height=None):
    """A copy standing on the origin."""
    out = bake(obj)
    out.name = out.data.name = name
    p = points(out)
    if height:
        out.data.transform(Matrix.Scale(height / (p[:, 2].max() - p[:, 2].min()), 4))
    out.data.transform(Matrix.Rotation(turn, 4, "Z"))
    p = points(out)
    feet = p[p[:, 2] < p[:, 2].min() + 0.25]
    out.data.transform(Matrix.Translation((*(-(feet.min(0) + feet.max(0)) / 2)[:2], -p[:, 2].min())))
    return out


def without_sign(obj):
    """Cuts off what is held above the fists: placards from the protest."""
    if points(obj)[:, 2].max() > 2.2:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 2.02], context="VERTS")
        bm.to_mesh(obj.data)
        bm.free()
    return obj


def thinned(obj, budget, name):
    copy = obj.copy()
    copy.data = obj.data.copy()
    bpy.context.scene.collection.objects.link(copy)
    weld = copy.modifiers.new("weld", "WELD")
    weld.merge_threshold = 0.0005
    light = copy.modifiers.new("light", "DECIMATE")
    light.ratio = min(1, budget / len(copy.data.polygons))
    out = bake(copy)
    bpy.data.objects.remove(copy)
    out.name = out.data.name = name
    for f in out.data.polygons:
        f.use_smooth = True
    print("PERSON", name, len(out.data.polygons), [round(float(x), 2) for x in (*points(out).min(0), *points(out).max(0))])
    return out


def main():
    folder, out = args()
    folder = Path(folder)
    # The mechanic loads into an empty file, so it comes first.
    body, joints = read_person(str(folder / "car_mechanic" / "scene.gltf"), ("Teeth",))
    atlas([body], "mechanic", 1024, 1024, lambda n: 512 if any(k in n for k in ("Top", "Bottom")) else 128 if "Eye" in n or "Glasses" in n else 256)
    rig = armature("mechanic_rig", joints)
    bind(body, rig)
    people = []
    for name, pose in WORK.items():
        turn_bones(rig, pose)
        people.append(still(body, name, height=1.8))

    mob = [o for o in fetch(folder, "angry_mob_of_protesters_posed_and_animated") if o.type == "MESH" and "Protest" not in o.name]
    # Two of them hold their placards too closely to cut those away.
    mob = [o for i, o in enumerate(sorted(mob, key=lambda o: o.name)) if i not in (2, 3)]
    for i, o in enumerate(mob):
        people.append(without_sign(still(o, f"cheer_{i}")))

    bpy.context.scene.frame_set(20)
    promo = fetch(folder, "background_people_for_blender_promo__animated")
    without_badge(next(i for i in bpy.data.images if i.name.startswith("Man_talking") and "normal" not in i.name))
    for o in promo:
        if o.type != "MESH" or not o.data.materials:
            continue
        name = {"Man_cheering": "cheer_8", "Man_talking": "watch_0", "woman1": "watch_1", "Grandma": "watch_2"}.get(o.data.materials[0].name.split(".")[0])
        if name:
            people.append(still(o, name))
    for model, name, frame in (("nathan_animated_003_-_walking_3d_man", "watch_3", 6), ("sophia_animated_003_-_animated_3d_woman", "watch_4", 60)):
        new = fetch(folder, model)
        bpy.context.scene.frame_set(frame)
        for o in new:
            if o.type == "MESH" and o.data.materials and "rp_" in o.data.materials[0].name + o.name:
                people.append(still(o, name, height=1.8 if "nathan" in model else 1.68))
    worker = join([bake(o) for o in fetch(folder, "pointing_construction_worker") if o.type == "MESH"], "worker")
    people.append(still(worker, "warn_0", height=1.8))

    cells = {}
    for p in people:
        cells.setdefault(p.data.materials[0].name, 512)
    print("CELLS", len(cells))
    atlas(people, "people", 2048, 512 * math.ceil(len(cells) / 4), lambda _: 512)
    done = []
    for p in people:
        done += [thinned(p, NEAR, p.name + "_near"), thinned(p, NEAR if p.name.startswith("warn") else FAR, p.name + "_far")]
    colour_copies()
    bpy.ops.object.select_all(action="DESELECT")
    for o in done:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_image_format="WEBP", export_image_quality=84, export_yup=True, export_animations=False)


main()
