"""Splits a car into the named parts the game animates and breaks.

blender -b --python build_cars.py -- <i20|yaris|audi|lancia> <scene.gltf> <out.glb>
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bmesh
import bpy
import numpy as np
from common import args, bake, by_island, centre, erase_rings, erase_sponsor, export, flat_axis, frame_with_z, join, load, points, set_frame, shrink_images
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


# Audi: (word in the object's name, word in its material, part, share of triangles to keep). First match wins.
AUDI = (
    ("", "logo", None, 0), ("", "glass_light", None, 0), ("Caliper", "", None, 0), ("Brake_101", "", None, 0), ("", "tinfoil", None, 0),
    ("", "glass_in", "glass", 1),
    ("Body_Bones", "", "column", 0.7),
    ("Tyre_101", "", "wheel", 1), ("Disc_Scale", "", "wheel", 1),
    ("Hood_", "", "hood", 0.8), ("Spoiler_", "", "wing", 0.7),
    ("Door_FL", "", "door_l", 0.8), ("SideMirror_L", "", "door_l", 0.6), ("Door_FR", "", "door_r", 0.8), ("SideMirror_R", "", "door_r", 0.6),
    ("Bumper_F", "1443", "bumper_front", 0.8), ("Bumper_F", "", "bumper_front", 0.4), ("Bumper_B", "", "bumper_rear", 0.8),
    ("Diffuser_B", "", "bumper_rear", 0.8), ("Exhaust_101", "", "bumper_rear", 0.8),
    ("Light_B", "", "lights_rear", 0.5), ("Light_F", "", "lights_front", 0.5), ("Trunk", "light1", "lights_rear", 0.5),
    ("Trunk", "cabin1", "shell", 0.15), ("Engine", "1443", "shell", 1), ("Engine", "", "shell", 0.05), ("Suspension", "", "shell", 0.2),
    ("SM_Body", "cabin_plastic_c", "interior", 0.35), ("SM_Body", "cabin1", "interior", 0.35), ("SM_Body", "cabin", "interior", 0.45),
    ("SM_Body", "dashboard", "interior", 1), ("SM_Body", "changea", None, 0), ("", "", "shell", 0.8),
)
# Uniform scale, or one for each axis, that brings the axles to where the physics has them.
SCALE = {"audi": (95.8, 95.8, 95.8), "lancia": (1.09, 1.026, 1.026)}


def place(kind, obj, share=1.0):
    """Bakes an object at the car's final size, with fewer triangles."""
    if share < 1:
        weld = obj.modifiers.new("weld", "WELD")
        weld.merge_threshold = max(obj.dimensions) * 1e-5
        obj.modifiers.new("light", "DECIMATE").ratio = share
    out = bake(obj)
    out.data.transform(Matrix.Diagonal((*SCALE[kind], 1)))
    return out


def corner(obj):
    mid = centre(obj)
    return ("f" if mid.y < 0 else "r") + ("l" if mid.x > 0 else "r")


def audi_parts():
    groups = {}
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        material = obj.data.materials[0].name.lower()
        part, share = next((p, s) for word, stuff, p, s in AUDI if word in obj.name and stuff in material)
        if part is None:
            continue
        if part == "wheel":
            share = 0.38 if "rim" in material else 1
        obj = place("audi", obj, share)
        if part == "wheel":
            part = ("rim_" if "rim" in material else "tire_") + corner(obj)
        elif part == "column":
            # Wipers, the steering column, and the wheel share a bone.
            size = points(obj).max(0) - points(obj).min(0)
            if size[0] > 1:
                for name, blade in by_island(obj, lambda lo, hi: "wiper_a" if lo[0] + hi[0] < -0.1 else "wiper_b").items():
                    groups.setdefault(name, []).append(blade)
                continue
            part = "interior" if size[1] > 0.2 else "steering"
        groups.setdefault(part, []).append(obj)
    return groups


def lancia_role(lo, hi, material):
    """Which part a loose piece belongs to, from its box in metres. The left side is +X."""
    side = "l" if lo[0] > 0 else "r"
    if material == "Black":
        if hi[0] - lo[0] < 0.4 and lo[0] > 0.1 and -0.7 < lo[1] < -0.55 and hi[1] < -0.3 and lo[2] > 0.6:
            return "steering"
        return "shell" if lo[1] < -0.95 or lo[2] < 0.3 else "interior"
    if material == "detail_1" and lo[1] > -0.95 and hi[1] < -0.78 and lo[2] > 0.86 and hi[2] < 0.98 and hi[0] - lo[0] > 0.05:
        return "wiper_a" if lo[0] + hi[0] < 0 else "wiper_b"
    if min(abs(lo[0]), abs(hi[0])) > 0.5 and lo[0] * hi[0] > 0 and lo[1] > -0.86 and hi[1] < 0.3 and lo[2] > 0.27 and hi[2] < 1.28:
        return "door_" + side
    if lo[2] > 0.73 and hi[2] < 0.9 and hi[1] < -0.88 and lo[1] > -1.91:
        return "hood"
    if hi[1] < -1.45 and hi[2] < 0.57:
        return "bumper_front"
    if lo[1] > 1.4 and hi[2] < 0.58:
        return "bumper_rear"
    if lo[1] > 1.1 and lo[2] > 1.1:
        return "wing"
    return "shell"


def lancia_parts():
    groups = {}

    def add(part, obj):
        groups.setdefault(part, []).append(obj)

    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        name, material = obj.name, obj.data.materials[0].name
        if material in ("LightBump", "LightBump_rear", "Logo", "Number", "Shield_2", "Red_Suns", "Legend", "Legion", "Alpha_mask") or "Heating" in name:
            continue
        if name.startswith("rim F.001"):
            whole = bake(obj)
            for part, half in by_island(whole, lambda lo, hi: "rim_rl" if lo[0] + hi[0] > 0 else "rim_rr").items():
                add(part, place("lancia", half, 0.35))
        elif name.startswith("rim"):
            wheel = place("lancia", obj, 0.4)
            add("rim_" + corner(wheel), wheel)
        elif name.startswith("Tire"):
            wheel = place("lancia", obj)
            add("tire_" + corner(wheel), wheel)
        elif material == "glass":
            add("glass", place("lancia", obj))
        elif material == "Cube":
            add("interior", place("lancia", obj))
        elif name.startswith("Exhaust"):
            add("bumper_rear", place("lancia", obj))
        elif material in ("Light", "Light_Rear", "Chrome_Detail"):
            def lamp(lo, hi, material=material):
                if lo[1] > 1.4:
                    return "lights_rear"
                return "lights_front" if hi[1] < -1.7 and material != "Light_Rear" else "shell"
            for part, piece in by_island(bake(obj), lamp).items():
                add(part, place("lancia", piece, 0.6))
        else:
            for part, piece in by_island(bake(obj), lambda lo, hi, m=material: lancia_role(lo, hi, m)).items():
                add(part, place("lancia", piece, 1 if material == "Paint" else 0.75))
    return groups


NAMES = {
    "a3MI_1443010001_008": "paint", "Paint": "paint", "a3MI_ChangeA_Tyre1": "tire", "Tire": "tire", "a3MI_ChangeA_Rim1": "rim_alloy", "material": "rim_alloy",
    "a3MI_Exhaust1": "trim", "Black": "cabin_black", "detail_1": "trim", "Chrome_Detail": "chrome",
}


def cut_out(path):
    """Marks stickers and grilles as cut out, so that they do not need sorting like glass."""
    with open(path, "rb") as f:
        data = f.read()
    size = int.from_bytes(data[12:16], "little")
    head = json.loads(data[20:20 + size])
    for material in head["materials"]:
        if material.get("alphaMode") == "BLEND" and "glass" not in material["name"]:
            if "light" in material["name"]:
                material.pop("alphaMode")
            else:
                material.update(alphaMode="MASK", alphaCutoff=0.5)
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    rest = data[20 + size:]
    with open(path, "wb") as f:
        f.write(data[:8] + (20 + len(text) + len(rest)).to_bytes(4, "little") + len(text).to_bytes(4, "little") + data[16:20] + text + rest)


def main():
    kind, source, out = args()
    load(source)
    if kind in SCALE:
        (erase_sponsor if kind == "lancia" else erase_rings)()
        groups = audi_parts() if kind == "audi" else lancia_parts()
        for m in bpy.data.materials:
            m.name = NAMES.get(m.name, m.name.lower())
    else:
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
    if kind == "lancia":
        # Round again after widening the car.
        mid = centre(wheel)
        wheel.data.transform(Matrix.Translation(mid) @ Matrix.Diagonal((SCALE[kind][1] / SCALE[kind][0], 1, 1, 1)) @ Matrix.Translation(-mid))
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
        p = points(obj)
        print("PART", name, len(obj.data.polygons), p.min(0).round(2).tolist(), p.max(0).round(2).tolist(), [m.name for m in obj.data.materials])
    shrink_images(1024, ("body_baseColor", "car_paint", "cockpit_baseColor", "cabin2", "1443010001", "Paint_base", "detail_1"))
    export(out, list(parts.values()))
    if kind in SCALE:
        cut_out(out)


main()
