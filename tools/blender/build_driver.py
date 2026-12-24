"""Rigs the rally driver and stores one-frame poses as actions.

blender -b --python build_driver.py -- <scene.gltf> <out.glb>
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bmesh
import bpy
from common import args, bake, export, join, load, shrink_images
from mathutils import Matrix, Vector
from rename_poses import rename_poses

SCALE = 0.89
BONES = {
    "hips": ((0, 0, 0.02), (0, 0, 0.24), None),
    "spine": ((0, 0, 0.24), (0, 0, 0.45), "hips"),
    "chest": ((0, 0, 0.45), (0, 0, 0.64), "spine"),
    "head": ((0, 0, 0.66), (0, 0, 0.98), "chest"),
}
for side, s in (("L", 1), ("R", -1)):
    BONES.update({
        f"upper_arm_{side}": ((0.2 * s, 0, 0.56), (0.31 * s, 0.02, 0.28), "chest"),
        f"forearm_{side}": ((0.31 * s, 0.02, 0.28), (0.4 * s, -0.02, 0.04), f"upper_arm_{side}"),
        f"hand_{side}": ((0.4 * s, -0.02, 0.04), (0.41 * s, -0.05, -0.16), f"forearm_{side}"),
        f"thigh_{side}": ((0.1 * s, 0, 0.0), (0.15 * s, 0, -0.38), "hips"),
        f"shin_{side}": ((0.15 * s, 0, -0.38), (0.21 * s, 0.02, -0.82), f"thigh_{side}"),
        f"foot_{side}": ((0.21 * s, 0.02, -0.82), (0.22 * s, -0.16, -0.95), f"shin_{side}"),
    })


def both(bone, x, y, z):
    return {f"{bone}_L": (x, y, z), f"{bone}_R": (-x, y, z)}


SEAT = {
    "hips": (0, 0.28, 1), "spine": (0, 0.24, 1), "chest": (0, 0.14, 1), "head": (0, 0, 1),
    **both("thigh", 0.1, -1, 0.3), **both("shin", 0.02, -0.85, -0.6), **both("foot", 0, -0.55, 0.6),
}


def wheel_grip(turn):
    """Hands on the steering wheel. `turn` lifts one hand and lowers the other."""
    pose = dict(SEAT)
    for side, s in (("L", 1), ("R", -1)):
        lift = turn * s
        pose[f"upper_arm_{side}"] = (0.18 * s, -0.8, -0.62 + 0.35 * lift)
        pose[f"forearm_{side}"] = (-0.12 * s - 0.3 * turn, -1, 0.42 + 0.35 * lift)
        pose[f"hand_{side}"] = (-0.25 * s, -1, 0.25 + 0.3 * lift)
    return pose


POSES = {
    "stand": {},
    "stop": {"upper_arm_R": (-0.25, -1, 0.05), "forearm_R": (-0.05, -1, 0.18), "hand_R": (0, -0.15, 1), "upper_arm_L": (0.45, 0.1, -1), "forearm_L": (-0.25, -0.35, -0.75)},
    "raise": {"upper_arm_R": (-0.45, -0.15, 1), "forearm_R": (0.02, -0.12, 1), "hand_R": (0, -0.05, 1)},
    "go": {"chest": (0.12, -0.05, 1), "upper_arm_R": (-1, -0.35, -0.12), "forearm_R": (-1, -0.2, -0.1), "hand_R": (-1, 0, -0.1), "upper_arm_L": (0.6, 0.2, -0.9)},
    "drive": wheel_grip(0),
    "drive_left": wheel_grip(-1),
    "drive_right": wheel_grip(1),
    "codrive": {**SEAT, **both("upper_arm", 0.16, -0.4, -0.9), **both("forearm", -0.3, -1, 0.12), **both("hand", -0.3, -1, 0.1), "head": (0, -0.28, 1)},
}


def main():
    source, out = args()
    load(source)
    body = join([bake(o) for o in bpy.data.objects if o.type == "MESH"], "driver")
    bpy.context.view_layer.objects.active = body
    weld = body.modifiers.new("weld", "WELD")
    weld.merge_threshold = 0.0004
    thin = body.modifiers.new("thin", "DECIMATE")
    thin.ratio = 0.085
    for m in ("weld", "thin"):
        bpy.ops.object.modifier_apply(modifier=m)

    rig = bpy.data.objects.new("rig", bpy.data.armatures.new("rig"))
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (head, tail, parent) in BONES.items():
        bone = rig.data.edit_bones.new(name)
        bone.head, bone.tail = head, tail
        if parent:
            bone.parent = rig.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")

    # Distance to each bone segment. Automatic heat weights fail on this open, overlapping mesh.
    import numpy as np
    p = np.array([v.co for v in body.data.vertices])
    names = list(BONES)
    reach = {"hips": 0.75, "spine": 0.8, "chest": 0.75, "head": 0.62, "thigh": 0.85, "shin": 0.8, "foot": 0.75}
    dist = np.empty((len(p), len(names)))
    for j, name in enumerate(names):
        a, b = (np.array(v) for v in BONES[name][:2])
        t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)[:, None]
        dist[:, j] = np.linalg.norm(p - (a + t * (b - a)), axis=1) * reach.get(name.split("_")[0], 1)
        # Limbs only take the side of the body they are on.
        if name.endswith("_L"):
            dist[p[:, 0] < 0, j] += 0.5
        if name.endswith("_R"):
            dist[p[:, 0] > 0, j] += 0.5
        if name == "head":
            dist[p[:, 2] > 0.7, j] = 0
            dist[p[:, 2] < 0.6, j] += 0.5
    weight = 1 / np.maximum(dist, 1e-3) ** 7
    weight[weight < weight.max(1, keepdims=True) * 0.06] = 0
    weight /= weight.sum(1, keepdims=True)
    # The scan fuses gloves to pockets and sleeves to the chest. Cut faces that bridge an arm and the trunk.
    main_bone = [names[j].split("_")[0] for j in weight.argmax(1)]
    arm, trunk = {"forearm", "hand"}, {"hips", "spine", "chest", "thigh"}
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bridges = [f for f in bm.faces if {main_bone[v.index] for v in f.verts} & arm and {main_bone[v.index] for v in f.verts} & trunk]
    bmesh.ops.delete(bm, geom=bridges, context="FACES_ONLY")
    bm.to_mesh(body.data)
    bm.free()
    groups = [body.vertex_groups.new(name=n) for n in names]
    for i, j in zip(*np.nonzero(weight)):
        groups[j].add([int(i)], float(weight[i, j]), "REPLACE")
    body.parent = rig
    body.modifiers.new("rig", "ARMATURE").object = rig

    rig.animation_data_create()
    torn = set()
    rest = [max((body.data.vertices[a].co - body.data.vertices[b].co).length for a, b in f.edge_keys) for f in body.data.polygons]
    for name, pose in POSES.items():
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        for pb in rig.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.matrix_basis.identity()
        bpy.context.view_layer.update()
        for bone in BONES:
            pb = rig.pose.bones[bone]
            if bone in pose:
                now = (pb.tail - pb.head).normalized()
                turn = now.rotation_difference(Vector(pose[bone]).normalized()).to_matrix().to_4x4()
                pivot = Matrix.Translation(pb.head)
                pb.matrix = pivot @ turn @ pivot.inverted() @ pb.matrix
                bpy.context.view_layer.update()
        posed = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        for f in posed.polygons:
            longest = max((posed.vertices[a].co - posed.vertices[b].co).length for a, b in f.edge_keys)
            if longest > max(0.05, rest[f.index] * 2.4):
                torn.add(f.index)
        for pb in rig.pose.bones:
            pb.location = (0, 0, 0)
            for frame in (1, 2):
                pb.keyframe_insert("rotation_quaternion", frame=frame)
        track = rig.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 1, action)
        rig.animation_data.action = None
    # Leftover webs of fused cloth stretch wildly in some poses, so drop them.
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in torn], context="FACES_ONLY")
    bm.to_mesh(body.data)
    bm.free()
    for pb in rig.pose.bones:
        pb.matrix_basis.identity()
    rig.scale = (SCALE,) * 3
    print("DRIVER", len(body.data.polygons))
    shrink_images(1024)
    export(out, [body, rig], export_animation_mode="NLA_TRACKS", export_force_sampling=False, export_optimize_animation_size=False)
    rename_poses(out)


main()
