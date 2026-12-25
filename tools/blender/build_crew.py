"""Turns a downloaded person into a crew member with one-frame poses as actions.

blender -b --factory-startup --python build_crew.py -- <driver|marshal> <scene.gltf> <out.glb>
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy
from common import args, export, points
from mathutils import Matrix
from person import ORDER, armature, atlas, bind, read_person, turn_bones
from rename_poses import rename_poses

SCALE = 0.92
# The game puts the origin of a standing person 0.86 m above the ground.
LEGS = 0.86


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
    kind, source, out = args()
    # Teeth and eyes are behind the driver's helmet.
    body, joints = read_person(source, ("Teeth", "Eye", "Skin") if kind == "driver" else ("Teeth",))
    big = ("Top", "Bottom", "Headwear") if kind == "driver" else ("Top", "Bottom")
    atlas([body], "crew_" + kind, 1024, 1024, lambda n: 512 if any(k in n for k in big) else 128 if "Eye" in n or "Glasses" in n else 256,
          ("Wolf3D_Body",) if kind == "driver" else ())
    feet = points(body)[:, 2].min()
    place = Matrix.Scale(SCALE, 4) @ Matrix.Translation((0, 0, -(feet + LEGS / SCALE)))
    body.data.transform(place)
    rig = armature("rig", {b: (place @ h, place @ t) for b, (h, t) in joints.items()})
    body.parent = rig
    bind(body, rig)
    rig.animation_data_create()
    for name, pose in POSES.items():
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        turn_bones(rig, pose)
        for pb in rig.pose.bones:
            pb.location = (0, 0, 0)
            for frame in (1, 2):
                pb.keyframe_insert("rotation_quaternion", frame=frame)
        track = rig.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 1, action)
        rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis.identity()
    body.name = body.data.name = kind
    print("CREW", kind, len(body.data.polygons), [round(float(x), 2) for x in (*points(body).min(0), *points(body).max(0))], len(ORDER))
    export(out, [body, rig], export_animation_mode="NLA_TRACKS", export_force_sampling=False, export_optimize_animation_size=False)
    rename_poses(out)


main()
