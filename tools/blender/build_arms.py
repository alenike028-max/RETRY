"""Cuts the driver's arms out of the race driver, puts gloves on, and closes the hands around a bar.

blender -b --python build_arms.py -- <scene.gltf> <out.glb> [preview.png]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bmesh
import bpy
import numpy as np
from common import args, export, join, load, shrink_images
from mathutils import Matrix, Vector

# How far each finger joint closes, in degrees.
CURL = {"Index": (42, 78, 50), "Middle": (48, 80, 52), "Ring": (54, 82, 52), "Pinky": (60, 80, 50)}


def bone_named(rig, part):
    return next(b.name for b in rig.data.bones if b.name.rsplit("_", 1)[0] == part)


def turn(rig, bone, axis, angle):
    pb = rig.pose.bones[bone]
    pivot = Matrix.Translation(pb.head)
    pb.matrix = pivot @ Matrix.Rotation(angle, 4, axis) @ pivot.inverted() @ pb.matrix
    bpy.context.view_layer.update()


def main():
    source, out, *rest = args()
    load(source)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    keep = {}
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        kind = next((m.name for m in o.data.materials if m), "")
        if kind.startswith(("Wolf3D_Outfit_Top", "Wolf3D_Body")):
            keep["suit" if "Top" in kind else "glove"] = o
        else:
            bpy.data.objects.remove(o)
    world = rig.matrix_world
    turned = world.to_3x3()
    joints, bars = {}, {}
    for side, word, s in (("L", "Left", 1), ("R", "Right", -1)):
        at = lambda part: world @ rig.pose.bones[bone_named(rig, word + part)].head
        reach = (at("HandMiddle1") - at("Hand")).normalized()
        across = (at("HandIndex1") - at("HandPinky1")).normalized()
        across = (across - reach * across.dot(reach)).normalized()
        palm = reach.cross(across) * s
        inverse = turned.inverted()
        for finger, angles in CURL.items():
            for i, angle in enumerate(angles):
                # Fingertips swing from the reach direction towards the palm.
                turn(rig, bone_named(rig, f"{word}Hand{finger}{i + 1}"), (inverse @ reach.cross(palm)).normalized(), math.radians(angle))
        for i, angle in enumerate((18, 28, 30)):
            turn(rig, bone_named(rig, f"{word}HandThumb{i + 1}"), (inverse @ -across).normalized() * -s, math.radians(angle))
        knuckles = [at(f"Hand{f}{i}") for f in ("Index", "Middle", "Ring", "Pinky") for i in (1, 2, 3, 4)]
        bars[side] = (sum(knuckles, Vector()) / len(knuckles), across, palm)
        joints[side] = (at("Arm"), at("ForeArm"), at("Hand"), at("HandMiddle1"))
    graph = bpy.context.evaluated_depsgraph_get()
    pieces = []
    for kind, o in keep.items():
        mesh = bpy.data.meshes.new_from_object(o.evaluated_get(graph), depsgraph=graph)
        mesh.transform(o.matrix_world)
        names = {g.index: g.name for g in o.vertex_groups}
        side_of, share = {}, {}
        for v in o.data.vertices:
            weights = {"L": [0.0, 0.0, 0.0], "R": [0.0, 0.0, 0.0]}
            other = 0.0
            for g in v.groups:
                name = names[g.group]
                side = "L" if name.startswith("Left") else "R"
                if name.startswith(("LeftArm", "RightArm")):
                    weights[side][0] += g.weight
                elif "ForeArm" in name:
                    weights[side][1] += g.weight
                elif name.startswith(("LeftHand", "RightHand")):
                    weights[side][2] += g.weight
                else:
                    other += g.weight
            side = max("LR", key=lambda k: sum(weights[k]))
            if sum(weights[side]) > max(0.35, other * 0.7):
                side_of[v.index], share[v.index] = side, weights[side]
        piece = bpy.data.objects.new(kind, mesh)
        bpy.context.scene.collection.objects.link(piece)
        for side in "LR":
            for b in ("upper", "fore", "hand"):
                piece.vertex_groups.new(name=f"{b}_{side}")
        for i, side in side_of.items():
            total = sum(share[i])
            for b, w in zip(("upper", "fore", "hand"), share[i]):
                if w > 0.01:
                    piece.vertex_groups[f"{b}_{side}"].add([i], w / total, "REPLACE")
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in side_of], context="VERTS")
        bm.to_mesh(mesh)
        bm.free()
        for f in mesh.polygons:
            f.use_smooth = True
        pieces.append(piece)
    for o in [*keep.values(), rig]:
        bpy.data.objects.remove(o)

    # Leather over the skin: thicker than the hand, dark, with a cuff over the sleeve.
    glove = next(p for p in pieces if p.name == "glove")
    leather = bpy.data.materials.new("glove")
    leather.use_nodes = True
    shader = leather.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (0.022, 0.022, 0.024, 1)
    shader.inputs["Roughness"].default_value = 0.52
    grip = bpy.data.materials.new("glove_grip")
    grip.use_nodes = True
    shader = grip.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (0.42, 0.03, 0.02, 1)
    shader.inputs["Roughness"].default_value = 0.8
    glove.data.materials.clear()
    glove.data.materials.append(leather)
    glove.data.materials.append(grip)
    bpy.context.view_layer.objects.active = glove
    weld = glove.modifiers.new("weld", "WELD")
    weld.merge_threshold = 0.0002
    bpy.ops.object.modifier_apply(modifier="weld")
    normals = [v.normal.copy() for v in glove.data.vertices]
    for v, n in zip(glove.data.vertices, normals):
        v.co += n * 0.0032
    for f in glove.data.polygons:
        side = "L" if f.center.x > 0 else "R"
        middle, across, palm = bars[side]
        wrist, knuckle = joints[side][2], joints[side][3]
        along = (f.center - wrist).dot((knuckle - wrist).normalized()) / (knuckle - wrist).length
        # A red band over the knuckles and a strap at the wrist.
        if f.normal.dot(palm) < -0.35 and 0.55 < along < 0.95 or -0.12 < along < 0.1:
            f.material_index = 1
    glove.modifiers.new("smooth", "SUBSURF").levels = 1
    bpy.context.view_layer.objects.active = glove
    bpy.ops.object.modifier_apply(modifier="smooth")

    # The jacket is cut for a cartoon. Slimmer sleeves that end before the glove leave the hands in view.
    suit = next(p for p in pieces if p.name == "suit")
    for v in suit.data.vertices:
        shoulder, elbow, wrist, _ = joints["L" if v.co.x > 0 else "R"]
        best = None
        for a, b, low in ((shoulder, elbow, False), (elbow, wrist, True)):
            t = (v.co - a).dot(b - a) / (b - a).length_squared
            foot = a + (b - a) * max(0, min(1 if not low else 1.3, t))
            if best is None or (v.co - foot).length < best[0]:
                best = ((v.co - foot).length, foot, a, b, t if low else 0)
        _, foot, a, b, t = best
        slim = 0.72 - 0.1 * max(0, min(1, t))
        offset = (v.co - foot) * slim
        back = (b - a) * (-0.14 * max(0, t - 0.3)) if t > 0.3 else Vector()
        v.co = foot + offset + back

    arms = bpy.data.objects.new("arms", bpy.data.armatures.new("arms"))
    bpy.context.scene.collection.objects.link(arms)
    bpy.context.view_layer.objects.active = arms
    bpy.ops.object.mode_set(mode="EDIT")
    for side, (shoulder, elbow, wrist, knuckle) in joints.items():
        parent = None
        for name, head, tail in (("upper", shoulder, elbow), ("fore", elbow, wrist), ("hand", wrist, knuckle)):
            b = arms.data.edit_bones.new(f"{name}_{side}")
            b.head, b.tail, b.parent = head, tail, parent
            parent = b
        middle, across, palm = bars[side]
        # Marks the bar in the hand, a point further along it, and one behind the hand.
        for name, point in (("bar", middle), ("along", middle + across * 0.05), ("behind", middle - palm * 0.05)):
            b = arms.data.edit_bones.new(f"{name}_{side}")
            b.head, b.tail, b.parent = point, point + Vector((0, 0, 0.02)), parent
    bpy.ops.object.mode_set(mode="OBJECT")
    for piece in pieces:
        piece.parent = arms
        piece.modifiers.new("arms", "ARMATURE").object = arms
        print("ARMS", piece.name, len(piece.data.polygons))
    for side in "LR":
        print("JOINTS", side, [tuple(round(c, 3) for c in j) for j in joints[side]], [tuple(round(c, 3) for c in v) for v in bars[side]])
    if rest:
        preview(rest[0], bars)
    shrink_images(512)
    export(out, [*pieces, arms])


def preview(path, bars):
    s = bpy.context.scene
    made = []
    for side, (middle, across, _) in bars.items():
        bpy.ops.mesh.primitive_cylinder_add(radius=0.015, depth=0.2, location=middle, rotation=across.to_track_quat("Z", "Y").to_euler())
        made.append(bpy.context.object)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN"))
    sun.data.energy = 4
    sun.rotation_euler = (0.7, 0.3, 0.4)
    for o in (cam, sun):
        s.collection.objects.link(o)
    made += [cam, sun]
    s.camera = cam
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.5, 0.5, 1)
    s.render.engine = "BLENDER_EEVEE_NEXT"
    s.render.resolution_x = s.render.resolution_y = 600
    middle, across, palm = bars["R"]
    for name, off in (("back", -palm * 0.5), ("palm", palm * 0.5), ("end", across * 0.5), ("arm", Vector((-0.5, -0.9, 0.5)))):
        cam.location = middle + off
        cam.rotation_euler = (middle - cam.location).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = 45
        cam.data.clip_start = 0.02
        s.render.filepath = path.replace(".png", f"_{name}.png")
        bpy.ops.render.render(write_still=True)
    for o in made:
        bpy.data.objects.remove(o)


main()
