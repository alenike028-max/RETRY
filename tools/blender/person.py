"""Rigs downloaded people on one simple skeleton. Blender frame: -Y forward, +Z up, +X left."""
import re

import bpy
import numpy as np
from common import bake, join, load
from mathutils import Matrix, Vector

# Bones of the downloaded skeletons, by the bone that takes over their vertices.
TAKES = {
    "hips": ("Hips", "_rootJoint"), "spine": ("Spine", "Spine1"), "chest": ("Spine2", "LeftShoulder", "RightShoulder"),
    "head": ("Neck", "Head", "HeadTop", "LeftEye", "RightEye"),
}
for side, word in (("L", "Left"), ("R", "Right")):
    TAKES.update({
        f"upper_arm_{side}": (word + "Arm",), f"forearm_{side}": (word + "ForeArm",), f"hand_{side}": (word + "Hand",),
        f"thigh_{side}": (word + "UpLeg",), f"shin_{side}": (word + "Leg",), f"foot_{side}": (word + "Foot", word + "Toe"),
    })
PARENTS = {"spine": "hips", "chest": "spine", "head": "chest"}
for side in "LR":
    PARENTS.update({f"upper_arm_{side}": "chest", f"forearm_{side}": f"upper_arm_{side}", f"hand_{side}": f"forearm_{side}",
                    f"thigh_{side}": "hips", f"shin_{side}": f"thigh_{side}", f"foot_{side}": f"shin_{side}"})
ORDER = ["hips", "spine", "chest", "head"] + [f"{b}_{s}" for s in "LR" for b in ("upper_arm", "forearm", "hand", "thigh", "shin", "foot")]


def owner(group):
    name = re.sub(r"_\d+$", "", group)
    for bone, words in TAKES.items():
        if name in words:
            return bone
    # Fingers, toes, and end markers go with the closest named bone.
    for word, bone in (("LeftHand", "hand_L"), ("RightHand", "hand_R"), ("LeftToe", "foot_L"), ("RightToe", "foot_R")):
        if name.startswith(word):
            return bone
    return "head" if name.startswith("Head") else "hips"


def armature(name, joints):
    rig = bpy.data.objects.new(name, bpy.data.armatures.new(name))
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for bone in ORDER:
        b = rig.data.edit_bones.new(bone)
        b.head, b.tail = joints[bone]
        if bone in PARENTS:
            b.parent = rig.data.edit_bones[PARENTS[bone]]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def turn_bones(rig, pose):
    """Points bones along the given directions, parents first."""
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis.identity()
    bpy.context.view_layer.update()
    for bone in ORDER:
        if bone not in pose:
            continue
        pb = rig.pose.bones[bone]
        turn = (pb.tail - pb.head).normalized().rotation_difference(Vector(pose[bone]).normalized()).to_matrix().to_4x4()
        pivot = Matrix.Translation(pb.head)
        pb.matrix = pivot @ turn @ pivot.inverted() @ pb.matrix
        bpy.context.view_layer.update()


def bind(body, rig):
    body.modifiers.new("rig", "ARMATURE").object = rig


def read_person(path, drop=(), shape=None):
    """Loads a person whose arms are spread. Returns a mesh with hanging arms and its skeleton's joints.

    `shape` may change the mesh first, while the arms are spread and the fingers still have their own groups.
    """
    load(path)
    source = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    # The skeleton is stored with +Y up.
    at = {}
    for b in source.data.bones:
        x, y, z = source.matrix_world @ b.head_local
        at.setdefault(re.sub(r"_\d+$", "", b.name), Vector((x, -z, y)))
    parts = []
    for o in [o for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("Icosphere")]:
        if any(d in m.name for d in drop for m in o.data.materials):
            continue
        part = bake(o)
        for g in o.vertex_groups:
            part.vertex_groups.new(name=g.name)
        parts.append(part)
    body = join(parts, "person")
    if shape:
        shape(body, at)
    weights = np.zeros((len(body.data.vertices), len(ORDER)))
    column = [ORDER.index(owner(g.name)) for g in body.vertex_groups]
    for v in body.data.vertices:
        for g in v.groups:
            weights[v.index, column[g.group]] += g.weight
    body.vertex_groups.clear()
    groups = [body.vertex_groups.new(name=n) for n in ORDER]
    for i, j in zip(*np.nonzero(weights > 0.01)):
        groups[j].add([int(i)], float(weights[i, j]), "REPLACE")

    up = Vector((0, 0, 1))
    joints = {
        "hips": (at["Hips"], at["Spine"]), "spine": (at["Spine"], at["Spine2"]), "chest": (at["Spine2"], at["Neck"]),
        "head": (at["Neck"], at["Neck"] + up * 0.3),
    }
    for side, word in (("L", "Left"), ("R", "Right")):
        arm, elbow, hand = at[word + "Arm"], at[word + "ForeArm"], at[word + "Hand"]
        hip, knee, foot, toe = at[word + "UpLeg"], at[word + "Leg"], at[word + "Foot"], at[word + "ToeBase"]
        joints.update({
            f"upper_arm_{side}": (arm, elbow), f"forearm_{side}": (elbow, hand), f"hand_{side}": (hand, hand + (hand - elbow).normalized() * 0.18),
            f"thigh_{side}": (hip, knee), f"shin_{side}": (knee, foot), f"foot_{side}": (foot, toe),
        })
    rig = armature("spread", joints)
    bind(body, rig)
    hang = {}
    for side, s in (("L", 1), ("R", -1)):
        hang.update({f"upper_arm_{side}": (0.2 * s, 0.03, -1), f"forearm_{side}": (0.12 * s, -0.16, -1), f"hand_{side}": (0.04 * s, -0.16, -1)})
    turn_bones(rig, hang)
    joints = {b: (rig.pose.bones[b].head.copy(), rig.pose.bones[b].tail.copy()) for b in ORDER}
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier="rig")
    bpy.data.objects.remove(rig)
    return body, joints


def picture(material, size):
    """Base colour of a material as pixels, lit textures and plain colours alike."""
    nodes = material.node_tree.nodes if material.use_nodes else ()
    shader = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    image = None
    for name in ("Base Color", "Emission Color"):
        socket = shader.inputs.get(name) if shader else None
        queue = [link.from_node for link in socket.links] if socket else []
        while queue and image is None:
            node = queue.pop()
            if node.type == "TEX_IMAGE" and node.image:
                image = node.image
            queue += [link.from_node for i in node.inputs for link in i.links]
        if image:
            break
    if image is None:
        rgb = tuple(shader.inputs["Base Color"].default_value)[:3] if shader else (0.5,) * 3
        srgb = [12.92 * c if c < 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055 for c in rgb]
        return np.tile(np.array([*srgb, 1], np.float32), (size, size, 1))
    copy = image.copy()
    copy.scale(size, size)
    data = np.empty(size * size * 4, np.float32)
    copy.pixels.foreach_get(data)
    bpy.data.images.remove(copy)
    return data.reshape(size, size, 4)


def atlas(objects, name, width, height, size_of, dark=()):
    """Gives the objects one material, and returns where each old one went. `size_of` returns the side in pixels of a material's square. Materials in `dark` turn into black gloves."""
    wanted = {}
    for o in objects:
        for m in o.data.materials:
            wanted[m.name] = size_of(m.name)
    sheet = np.zeros((height, width, 4), np.float32)
    sheet[..., 3] = 1
    place = {}
    x = y = row = 0
    for material, size in sorted(wanted.items(), key=lambda i: -i[1]):
        if x + size > width:
            x, y, row = 0, y + row, 0
        if y + size > height:
            raise SystemExit(f"{name} does not fit")
        sheet[y:y + size, x:x + size, :3] = picture(bpy.data.materials[material], size)[..., :3] * (0.25 if material in dark else 1)
        place[material] = (x, y, size)
        x, row = x + size, max(row, size)
    image = bpy.data.images.new(name, width, height)
    image.pixels.foreach_set(sheet.ravel())
    image.pack()
    joint = bpy.data.materials.new(name)
    joint.use_nodes = True
    node = joint.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    shader = joint.node_tree.nodes["Principled BSDF"]
    joint.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.8
    for o in objects:
        mesh = o.data
        uv = np.empty(len(mesh.loops) * 2, np.float32)
        mesh.uv_layers.active.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        for f in mesh.polygons:
            px, py, size = place[mesh.materials[f.material_index].name]
            part = uv[f.loop_start:f.loop_start + f.loop_total]
            part -= np.floor(part.mean(0))
            np.clip(part, 0.002, 0.998, out=part)
            part *= size
            part += (px, py)
            part /= (width, height)
            f.material_index = 0
        mesh.uv_layers.active.data.foreach_set("uv", uv.ravel())
        mesh.materials.clear()
        mesh.materials.append(joint)
    return place
