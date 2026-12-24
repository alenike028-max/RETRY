"""Splits a car into the named parts the game animates and breaks.

blender -b --python build_cars.py -- <i20|yaris> <scene.gltf> <out.glb>
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bmesh
import bpy
from common import args, bake, centre, export, flat_axis, frame_with_z, join, load, points, set_frame, shrink_images
from mathutils import Matrix, Vector

# Physics axle positions in the vehicle frame.
FRONT_Y, AXLE_Z, RADIUS = -1.24, -0.14, 0.32
CORNERS = ("fl", "fr", "rl", "rr")

I20 = (
    ("wipers1", "wiper_b"), ("wipers", "wiper_a"), ("STEER_HR", "steering"), ("shift_paddle", "steering"),
    ("rim_lf", "rim_fl"), ("rim_rf", "rim_fr"), ("rim_lr", "rim_rl"), ("rim_rr", "rim_rr"),
    ("tire_lf", "tire_fl"), ("tire_rf", "tire_fr"), ("tire_lr", "tire_rl"), ("tire_rr", "tire_rr"),
    ("disc_lf", "tire_fl"), ("disc_rf", "tire_fr"), ("disc_lr", "tire_rl"), ("disc_rr", "tire_rr"),
    ("bumper_f", "bumper_front"), ("bumper_r", "bumper_rear"), ("hood", "hood"), ("rwing", "wing"),
    ("LIGHT_REAR", "lights_rear"), ("rlight", "lights_rear"), ("LIGHT_FRONT", "lights_front"), ("hlight", "lights_front"),
    ("window_banner", "shell"), ("window01", "shell"), ("window02", "shell"), ("window", "glass"),
    ("door_l", "door_l"), ("mirror_l", "door_l"), ("door_r", "door_r"), ("mirror_r", "door_r"),
    ("COCKPIT", "interior"), ("handbrake", "interior"), ("LCD", "interior"), ("led", "interior"),
)
YARIS = {
    "Object_11": "wheel_fl", "Object_17": "wheel_fr", "Object_14": "wheel_rl", "Object_20": "wheel_rr",
    "Object_111": "bumper_front", "Object_114": "bumper_front", "Object_117": "bumper_rear", "Object_120": "bumper_rear",
    "Object_93": "hood", "Object_96": "hood", "Object_156": "steering", "Object_159": "glass", "Object_90": "glass",
    "Object_99": "wing", "Object_102": "wing", "Object_105": "wing", "Object_108": "wing",
    "Object_132": "door_l", "Object_135": "door_l", "Object_138": "door_l", "Object_141": "door_l",
    "Object_144": "door_r", "Object_147": "door_r", "Object_150": "door_r", "Object_153": "door_r",
    "Object_123": "interior", "Object_126": "interior", "Object_129": "interior", "Object_72": "interior",
}


def role(kind, obj):
    if kind == "yaris":
        return None if obj.name.startswith("Icosphere") else YARIS.get(obj.name, "shell")
    if obj.data.materials and obj.data.materials[0].name.startswith("material_9"):
        return None
    name = obj.parent.name if obj.parent else obj.name
    return next((part for prefix, part in I20 if name.startswith(prefix)), "shell")


def split(obj, name, keep):
    """Moves faces for which `keep(centre)` holds into a new object."""
    other = obj.copy()
    other.data = obj.data.copy()
    other.name = other.data.name = name
    bpy.context.scene.collection.objects.link(other)
    for target, wanted in ((obj, False), (other, True)):
        bm = bmesh.new()
        bm.from_mesh(target.data)
        doomed = [f for f in bm.faces if keep(f) != wanted]
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        bm.to_mesh(target.data)
        bm.free()
    return other


def islands_in(obj, test):
    """Faces of the loose parts whose bounding box centre and size pass `test`."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    # UV seams split vertices, so weld a copy to find real islands.
    found, seen = set(), set()
    key = {v: tuple(round(c, 4) for c in v.co) for v in bm.verts}
    at = {}
    for v in bm.verts:
        at.setdefault(key[v], []).append(v)
    for start in bm.verts:
        if start in seen:
            continue
        stack, verts, faces = [start], [], set()
        seen.add(start)
        while stack:
            v = stack.pop()
            verts.append(v)
            near = list(at[key[v]])
            for f in v.link_faces:
                faces.add(f.index)
                near.extend(f.verts)
            for n in near:
                if n not in seen:
                    seen.add(n)
                    stack.append(n)
        lo = Vector([min(v.co[i] for v in verts) for i in range(3)])
        hi = Vector([max(v.co[i] for v in verts) for i in range(3)])
        if test(lo, hi):
            found |= faces
    bm.free()
    return found


def main():
    kind, source, out = args()
    load(source)
    groups = {}
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        part = role(kind, obj)
        if part:
            groups.setdefault(part, []).append(bake(obj))
    parts = {name: join(objects, "part_" + name) for name, objects in groups.items()}

    if kind == "yaris":
        for c in CORNERS:
            wheel = parts.pop("wheel_" + c)
            mid = centre(wheel)
            rim = split(wheel, "part_rim_" + c, lambda f, m=mid: (f.calc_center_median() - m).yz.length < 0.236)
            parts["rim_" + c], parts["tire_" + c] = rim, wheel
        shell = parts["shell"]
        for name, side in (("wiper_a", -1), ("wiper_b", 1)):
            found = islands_in(shell, lambda lo, hi, side=side: (
                lo.y > -1.45 and hi.y < -1.28 and lo.z > 0.74 and hi.z < 0.87
                and 0.3 < hi.x - lo.x < 0.7 and (lo.x + hi.x + 0.2) * side > 0))
            parts[name] = split(shell, name, lambda f, found=found: f.index in found)

    hub = {c: centre(parts["tire_" + c]) for c in CORNERS}
    move = Vector((0, FRONT_Y - hub["fl"].y, AXLE_Z - hub["fl"].z))
    for obj in parts.values():
        obj.data.transform(Matrix.Translation(move))

    for c in CORNERS:
        mid = hub[c] + move
        radius = (points(parts["tire_" + c]).max(0) - points(parts["tire_" + c]).min(0))[2] / 2
        for part in ("rim_", "tire_"):
            set_frame(parts[part + c], Matrix.Translation(mid))
            parts[part + c].data.transform(Matrix.Scale(RADIUS / radius, 4))

    wheel = parts["steering"]
    axis = flat_axis(wheel)
    if axis.y < 0:
        axis.negate()
    set_frame(wheel, frame_with_z(centre(wheel), axis))
    for name in ("wiper_a", "wiper_b"):
        if name not in parts:
            continue
        blade = parts[name]
        p = points(blade)
        low = p[p[:, 2] <= p[:, 2].min() + 0.03]
        set_frame(blade, frame_with_z(Vector(low.mean(0)), Vector((0, -0.52, 0.85)).normalized()))

    for name, obj in parts.items():
        obj.name = obj.data.name = name
        print("PART", name, len(obj.data.polygons), [m.name for m in obj.data.materials])
    shrink_images(1024, ("body_baseColor", "car_paint", "cockpit_baseColor", "cabin2"))
    export(out, list(parts.values()))


main()
