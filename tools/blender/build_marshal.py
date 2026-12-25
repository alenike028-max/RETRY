"""Turns the downloaded mechanic into the start marshal: own uniform and headset, a closed fist, and one-frame poses.

blender -b --factory-startup --python build_marshal.py -- <folder of the car mechanic> <out.glb>
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from common import args, export, points
from mathutils import Matrix, Vector
from person import armature, atlas, bind, read_person, turn_bones
from rename_poses import rename_poses

SCALE = 0.92
LEGS = 0.86
FONT = "C:/Windows/Fonts/arialbd.ttf"

ORANGE = (0.93, 0.33, 0.08)
DARK = (0.115, 0.125, 0.145)
GLOVE = (0.075, 0.08, 0.09)
SILVER = (0.84, 0.86, 0.86)
WHITE = (0.95, 0.95, 0.93)

STANCE = {"thigh_L": (0.16, -0.1, -1), "shin_L": (0.1, 0.06, -1), "thigh_R": (-0.05, 0.02, -1)}
ON_HIP = {"upper_arm_L": (0.72, 0.36, -0.85), "forearm_L": (-0.72, -0.5, -0.5), "hand_L": (-0.7, -0.45, -0.75)}
BEHIND = {"upper_arm_L": (0.24, 0.12, -1), "forearm_L": (0.02, -0.3, -1), "hand_L": (-0.05, -0.2, -1)}

# Bones, and the direction of the flag pole held in the right fist.
POSES = {
    "stand": ({}, None),
    "show": ({**STANCE, **ON_HIP, "chest": (0.02, 0.03, 1), "head": (-0.03, -0.02, 1), "upper_arm_R": (-0.42, -0.3, -1), "forearm_R": (-0.42, -0.9, 0.42), "hand_R": (-0.4, -0.95, 0.25)}, (-0.12, -0.1, 1)),
    "hold": ({**STANCE, **BEHIND, "upper_arm_R": (-0.55, -0.72, -0.5), "forearm_R": (-0.25, -1, 0.12), "hand_R": (-0.15, -1, 0.05)}, (-1, -0.12, 0.06)),
    "raise": ({**STANCE, **BEHIND, "chest": (0.04, 0.03, 1), "upper_arm_R": (-0.6, -0.35, 0.75), "forearm_R": (-0.1, -0.5, 1), "hand_R": (-0.05, -0.75, 0.8)}, (-0.12, 0.25, 1)),
    "go": ({**STANCE, **BEHIND, "chest": (-0.06, -0.12, 1), "upper_arm_R": (-0.85, -0.55, -0.3), "forearm_R": (-0.7, -0.75, -0.25), "hand_R": (-0.6, -0.8, -0.25)}, (-0.75, 0.3, -0.6)),
    "rest": ({**STANCE, **BEHIND, "upper_arm_R": (-0.3, 0.02, -1), "forearm_R": (-0.16, -0.3, -1), "hand_R": (-0.08, -0.2, -1)}, (-0.2, -0.87, -0.4)),
}


def close_hands(body, at):
    """Folds the right fingers around a pole and relaxes the left ones. Adds two loose points: the middle of the fist, and one beside it on the thumb's side."""
    names = {g.index: g.name.rsplit("_", 1)[0] for g in body.vertex_groups}
    co = points(body)
    moved = np.zeros_like(co)
    total = np.zeros(len(co))
    transforms = {}
    knuckles = []
    for word, s, bend, thumb in (("RightHand", -1, (66, 88, 52), (38, 30, 30)), ("LeftHand", 1, (22, 30, 22), (12, 10, 10))):
        along = (at[word + "Middle2"] - at[word + "Middle1"]).normalized()
        across = at[word + "Index1"] - at[word + "Pinky1"]
        across = (across - along * across.dot(along)).normalized()
        palm = along.cross(across) * s
        if s < 0:
            side = across
            print("HAND along", along, "thumb side", across, "palm", palm)
        for finger in ("Index", "Middle", "Ring", "Pinky", "Thumb"):
            chain = Matrix.Identity(4)
            for k in range(3):
                joint = at[f"{word}{finger}{k + 1}"]
                angle, axis = (np.radians(thumb[k]), across.cross(palm)) if finger == "Thumb" else (np.radians(bend[k]), along.cross(palm))
                chain = chain @ Matrix.Translation(joint) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-joint)
                transforms[f"{word}{finger}{k + 1}"] = np.array(chain)
                if s < 0 and finger in ("Index", "Middle", "Ring"):
                    knuckles.append(chain @ joint)
            transforms[f"{word}{finger}4"] = np.array(chain)
    for v in body.data.vertices:
        for g in v.groups:
            m = transforms.get(names[g.group])
            p = co[v.index]
            moved[v.index] += g.weight * (m[:3, :3] @ p + m[:3, 3] if m is not None else p)
            total[v.index] += g.weight
    good = total > 0.01
    co[good] = moved[good] / total[good, None]
    body.data.vertices.foreach_set("co", co.ravel())
    fist = sum(knuckles, Vector()) / len(knuckles)
    n = len(co)
    body.data.vertices.add(2)
    body.data.vertices[n].co = fist
    body.data.vertices[n + 1].co = fist + side * 0.1
    hand = next(g for g in body.vertex_groups if g.name.startswith("RightHand_"))
    hand.add([n, n + 1], 1, "REPLACE")
    print("FIST", [round(c, 3) for c in fist], "wrist", [round(c, 3) for c in at["RightHand"]])


def plain(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*[c ** 2.2 for c in rgb], 1)
    return m


def headset(body):
    """Ear cups, a band over the hat, and a microphone, sized to the head."""
    co = points(body)
    names = [m.name for m in body.data.materials]
    hat = {v for f in body.data.polygons if "Headwear" in names[f.material_index] for v in f.vertices}
    skin = {v for f in body.data.polygons if "Skin" in names[f.material_index] for v in f.vertices}
    h, s = co[list(hat)], co[list(skin)]
    top = h[:, 2].max()
    middle = (h[:, 1].min() + h[:, 1].max()) / 2
    ear = top - 0.155
    wide = np.abs(s[(s[:, 2] > ear - 0.03) & (s[:, 2] < ear + 0.03), 0]).max() + 0.012
    print("HEAD top", round(top, 3), "ear", round(ear, 3), "wide", round(wide, 3), "y", h[:, 1].min(), h[:, 1].max(), "face", s[:, 1].min())
    dark, bright = plain("Gear", (0.07, 0.075, 0.085)), plain("Cup", ORANGE)
    made = []

    def add(material):
        o = bpy.context.object
        o.data.materials.append(material)
        for f in o.data.polygons:
            f.use_smooth = True
        o.data.uv_layers[0].name = body.data.uv_layers.active.name
        o.vertex_groups.new(name="head").add(range(len(o.data.vertices)), 1, "REPLACE")
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        made.append(o)

    y = middle + 0.012
    for side in (-1, 1):
        for radius, depth, out, material in ((0.041, 0.03, 0.0, dark), (0.03, 0.012, 0.019, bright)):
            bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=radius, depth=depth, location=(side * (wide + out), y, ear), rotation=(0, np.pi / 2, 0))
            bevel = bpy.context.object.modifiers.new("b", "BEVEL")
            bevel.width, bevel.segments = 0.005, 2
            bpy.ops.object.modifier_apply(modifier="b")
            add(material)
    path = [Vector((np.cos(a) * (wide + 0.006), y, ear + max(0, np.sin(a)) * (top - ear + 0.014))) for a in np.linspace(0, np.pi, 25)]
    boom = [Vector((wide + 0.01, y, ear)), Vector((wide + 0.012, y - 0.05, ear - 0.035)), Vector((wide - 0.012, s[:, 1].min() + 0.02, ear - 0.075)), Vector((0.03, s[:, 1].min() - 0.012, ear - 0.082))]
    for line, radius in ((path, 0.0085), (boom, 0.0035)):
        curve = bpy.data.curves.new("wire", "CURVE")
        curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", radius, 2
        spline = curve.splines.new("NURBS" if line is boom else "POLY")
        spline.points.add(len(line) - 1)
        for p, q in zip(spline.points, line):
            p.co = (*q, 1)
        if line is boom:
            spline.use_endpoint_u, spline.order_u = True, 3
        o = bpy.data.objects.new("wire", curve)
        bpy.context.scene.collection.objects.link(o)
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target="MESH")
        if not bpy.context.object.data.uv_layers:
            bpy.context.object.data.uv_layers.new()
        add(dark)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.009, location=boom[-1])
    add(dark)
    bpy.ops.object.select_all(action="DESELECT")
    for o in (*made, body):
        o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()


def lettering(text, width, height):
    """The words as a grid of 0 and 1, filling it from edge to edge. The first row is the bottom."""
    curve = bpy.data.curves.new("text", "FONT")
    curve.body, curve.font, curve.offset, curve.shear = text, bpy.data.fonts.load(FONT), 0.012, 0.15
    o = bpy.data.objects.new("text", curve)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    mesh = o.to_mesh()
    mesh.calc_loop_triangles()
    p = np.array([v.co[:2] for v in mesh.vertices])
    p = (p - p.min(0)) / (p.max(0) - p.min(0)) * (width - 1, height - 1)
    out = np.zeros((height, width))
    for t in mesh.loop_triangles:
        for rows, columns, _ in texels(p[list(t.vertices)], width, height):
            out[rows, columns] = 1
    bpy.data.objects.remove(o)
    return out


def texels(corners, width, height):
    """Pixels inside a triangle, with the share of each corner."""
    lo = np.maximum(np.floor(corners.min(0) - 0.5), 0).astype(int)
    hi = np.minimum(np.ceil(corners.max(0) + 0.5), (width - 1, height - 1)).astype(int)
    if (hi < lo).any():
        return
    x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
    (ax, ay), (bx, by), (cx, cy) = corners
    area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    if abs(area) < 1e-9:
        return
    u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area
    v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area
    w = 1 - u - v
    inside = (u > -0.02) & (v > -0.02) & (w > -0.02)
    yield y[inside], x[inside], np.stack([u[inside], v[inside], w[inside]], 1)


def blur(a, size):
    for axis in (0, 1):
        pad = np.pad(a, [(size, size) if i == axis else (0, 0) for i in range(2)], mode="edge")
        c = np.cumsum(np.insert(pad, 0, 0, axis=axis), axis=axis)
        n = 2 * size + 1
        a = (np.take(c, range(n, c.shape[axis]), axis) - np.take(c, range(c.shape[axis] - n), axis)) / n
    return a


def print_on(colour, mask, across, up, text, centre, size, ink):
    """Prints words where `across` and `up`, in metres, fall inside a box."""
    grid = lettering(text, 900, 200)
    u = (across - centre[0]) / size[0] + 0.5
    v = (up - centre[1]) / size[1] + 0.5
    hit = mask & (u >= 0) & (u < 1) & (v >= 0) & (v < 1)
    on = np.zeros(mask.shape, bool)
    on[hit] = grid[(v[hit] * 200).astype(int), (u[hit] * 900).astype(int)] > 0
    colour[on] = ink


def paint(body, kinds, image, place):
    """Repaints the clothes. Works from each pixel's place on the body, so stripes run straight across seams."""
    mesh = body.data
    width, height = image.size
    data = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(data)
    data = data.reshape(height, width, 4)
    co = points(body)
    normals = np.empty(len(co) * 3)
    mesh.vertices.foreach_get("normal", normals)
    normals = normals.reshape(-1, 3)
    arm = np.zeros(len(co))
    arms = {g.index for g in body.vertex_groups if "arm" in g.name}
    for v in mesh.vertices:
        arm[v.index] = sum(g.weight for g in v.groups if g.group in arms)
    hand = np.zeros(len(co))
    hands = {g.index for g in body.vertex_groups if "hand" in g.name}
    for v in mesh.vertices:
        hand[v.index] = sum(g.weight for g in v.groups if g.group in hands)
    values = np.column_stack([co, normals[:, 1], arm, hand])
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) * (width, height) - 0.5
    at = np.zeros((height, width, 6))
    kind = np.zeros((height, width), np.int8)
    number = {"Top": 1, "Bottom": 2, "Headwear": 3, "Body": 4, "Skin": 5}
    mesh.calc_loop_triangles()
    for t in mesh.loop_triangles:
        k = next((n for word, n in number.items() if word in kinds[t.polygon_index]), 0)
        if not k:
            continue
        for rows, columns, share in texels(uv[list(t.loops)], width, height):
            at[rows, columns] = share @ values[list(t.vertices)]
            kind[rows, columns] = k
    x, y, z, front, sleeve, fingers = np.moveaxis(at, 2, 0)
    colour = data[..., :3].copy()
    light = colour @ (0.3, 0.6, 0.1)
    red = (colour[..., 0] > 0.45) & (colour[..., 0] > colour[..., 2] * 1.8)
    pale = colour.min(2) > 0.5
    # Folds without the old colours: brightness compared with the neighbourhood of the same colour.
    tone = np.where(red, 0.36, np.where(pale, 0.85, 0.27))
    even = light / tone
    fold = np.clip(even / np.maximum(blur(even, 45), 0.05), 0.72, 1.22)

    # Nothing of the old print may show through as a fold.
    edge = np.zeros(fold.shape, bool)
    for old in (red, pale):
        share = blur(old.astype(float), 4)
        edge |= (share > 0.001) & (share < 0.999)
    top = kind == 1
    fold[top & (edge | pale)] = 1
    fold = np.where(top, blur(fold, 2), fold)
    # The gloves share the shirt's texture.
    gloves = top & ((fingers > 0.3) | ((sleeve > 0.5) & (z < 1.12)))
    torso, arms_ = top & ~gloves & (sleeve < 0.55), top & ~gloves & (sleeve >= 0.55)
    zs = z[torso]
    low, high = zs.min(), zs.max()
    print("TORSO", round(low, 3), round(high, 3), "x", x[torso].min(), x[torso].max(), "SLEEVE z", z[arms_].min(), z[arms_].max(), "LEGS", z[kind == 2].min(), z[kind == 2].max())
    shirt = top & pale & (np.abs(x) < 0.02 + (z - high + 0.17) * 0.4) & (front < 0.3)
    new = colour.copy()
    new[torso] = ORANGE
    new[arms_] = DARK
    new[gloves] = GLOVE
    chest, waist = high - 0.27, low + 0.1
    bands = torso & ((np.abs(z - chest) < 0.026) | (np.abs(z - waist) < 0.026) | ((z > chest) & (np.abs(np.abs(x) - 0.115) < 0.022)))
    edges = torso & ((np.abs(z - chest) < 0.031) | (np.abs(z - waist) < 0.031) | ((z > chest) & (np.abs(np.abs(x) - 0.115) < 0.027)))
    new[edges] = DARK
    new[bands] = SILVER
    # A dark zip down the front, collar, and hem.
    new[torso & (np.abs(x) < 0.005) & (front < 0)] = DARK
    new[torso & (z > high - 0.055)] = DARK
    new[torso & (z < low + 0.022)] = DARK
    cuff = z[arms_].min()
    new[arms_ & (np.abs(z - cuff - 0.05) < 0.016)] = SILVER
    new[arms_ & (z < cuff + 0.012)] = ORANGE
    print_on(new, torso & (front > 0), -x, z, "RETRY", (0, chest + 0.09), (0.15, 0.05), WHITE)
    print_on(new, torso & (front > 0), -x, z, "MARSHAL", (0, (chest + waist) / 2), (0.25, 0.05), DARK)
    print_on(new, torso & (front < 0), x, z, "RETRY", (0.0605, chest + 0.062), (0.062, 0.02), WHITE)
    new[top] *= fold[top][:, None]
    new[shirt] = colour[shirt]

    legs = kind == 2
    new[legs] = DARK
    new[legs & red] = ORANGE
    for band in (0.36, 0.44):
        new[legs & (np.abs(z - band) < 0.017)] = SILVER
    new[legs] *= fold[legs][:, None]

    hat = kind == 3
    new[hat] = np.array(DARK) * np.clip(light[hat] / max(np.median(light[hat]), 0.02), 0.75, 1.25)[:, None]
    brim = z[hat].min()
    print("HAT", round(brim, 3), round(z[hat].max(), 3))
    print_on(new, hat & (front < 0), x, z, "RETRY", (0, 1.785), (0.05, 0.015), WHITE)
    face = kind == 5
    tan = np.median(colour[face & (colour[..., 0] > 0.6) & (z > brim - 0.12)], axis=0)
    print("SKIN", tan)
    new[kind == 4] = tan
    # Colours spread past the seams, so they do not show from afar.
    done = kind > 0
    for _ in range(6):
        for step, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            near, ready = np.roll(new, step, axis), np.roll(done, step, axis)
            fill = ready & ~done & (np.abs(new - data[..., :3]).sum(2) == 0)
            new[fill] = near[fill]
            done = done | fill
    # Eyes, glasses, and gear were not touched above, and the spread must not reach them.
    for name, (px, py, size) in place.items():
        if not any(word in name for word in number):
            new[py:py + size, px:px + size] = data[py:py + size, px:px + size, :3]
    glass = next(v for k, v in place.items() if "Glasses" in k)
    px, py, size = glass
    new[py:py + size, px:px + size] *= (0.42, 0.34, 0.3)
    data[..., :3] = np.clip(new, 0, 1)
    image.pixels.foreach_set(data.ravel())
    image.pack()


def folds(folder, place, width, height):
    """Joins the fabric's normal maps, at half the size of the colours."""
    sheet = np.ones((height // 2, width // 2, 4), np.float32) * (0.5, 0.5, 1, 1)
    for name, (x, y, size) in place.items():
        path = os.path.join(folder, "textures", f"{name.split('.')[0]}_normal.png")
        if not os.path.exists(path) or "Body" in name:
            continue
        source = bpy.data.images.load(path)
        source.colorspace_settings.name = "Non-Color"
        source.scale(size // 2, size // 2)
        part = np.empty((size // 2) ** 2 * 4, np.float32)
        source.pixels.foreach_get(part)
        sheet[y // 2:(y + size) // 2, x // 2:(x + size) // 2, :3] = part.reshape(size // 2, size // 2, 4)[..., :3]
    image = bpy.data.images.new("marshal_folds", width // 2, height // 2)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(sheet.astype(np.float32).ravel())
    image.pack()
    return image


def hold_pole(rig, pole, thumb):
    """Turns the forearm and the hand until the fist's opening points along the pole."""
    for bone, share in (("forearm_R", 0.5), ("hand_R", 1)):
        pb = rig.pose.bones[bone]
        along = (pb.tail - pb.head).normalized()
        hand = rig.pose.bones["hand_R"]
        now = (hand.matrix @ hand.bone.matrix_local.inverted()).to_3x3() @ thumb
        a, b = (v - along * v.dot(along) for v in (now, Vector(pole).normalized()))
        angle = np.arctan2(along.dot(a.cross(b)), a.dot(b)) * share
        pivot = Matrix.Translation(pb.head)
        pb.matrix = pivot @ Matrix.Rotation(angle, 4, along) @ pivot.inverted() @ pb.matrix
        bpy.context.view_layer.update()
    # The wrist bends for the rest.
    now = (hand.matrix @ hand.bone.matrix_local.inverted()).to_3x3() @ thumb
    bend = now.rotation_difference(Vector(pole))
    pivot = Matrix.Translation(hand.head)
    hand.matrix = pivot @ bend.to_matrix().to_4x4() @ pivot.inverted() @ hand.matrix
    bpy.context.view_layer.update()
    return round(np.degrees(bend.angle))


def main():
    folder, out = args()
    body, joints = read_person(os.path.join(folder, "scene.gltf"), ("Teeth",), close_hands)
    marks = len(body.data.vertices) - 2
    headset(body)
    names = [m.name for m in body.data.materials]
    kinds = [names[f.material_index] for f in body.data.polygons]
    size = (2048, 1536)
    place = atlas([body], "marshal", *size, lambda n: 1024 if any(k in n for k in ("Top", "Bottom")) else 512 if any(k in n for k in ("Skin", "Headwear")) else 256 if "Foot" in n or "Body" in n else 128)
    feet = points(body)[:, 2].min()
    # Paint in the size of a standing person, with the feet at zero.
    body.data.transform(Matrix.Translation((0, 0, -feet)))
    paint(body, kinds, bpy.data.images["marshal"], place)
    body.data.transform(Matrix.Translation((0, 0, feet)))
    material = body.data.materials[0]
    tree = material.node_tree
    tex, bump = tree.nodes.new("ShaderNodeTexImage"), tree.nodes.new("ShaderNodeNormalMap")
    tex.image = folds(folder, place, *size)
    tree.links.new(tex.outputs["Color"], bump.inputs["Color"])
    tree.links.new(bump.outputs["Normal"], tree.nodes["Principled BSDF"].inputs["Normal"])

    move = Matrix.Scale(SCALE, 4) @ Matrix.Translation((0, 0, -(feet + LEGS / SCALE)))
    body.data.transform(move)
    rig = armature("rig", {b: (move @ h, move @ t) for b, (h, t) in joints.items()})
    body.parent = rig
    bind(body, rig)
    fist, beside = (body.data.vertices[marks + i].co.copy() for i in (0, 1))
    thumb = (beside - fist).normalized()
    grip = rig.data.bones["hand_R"].matrix_local.inverted() @ fist
    print("GRIP in the hand's axes", [round(c, 4) for c in grip], "thumb", [round(c, 2) for c in thumb])
    rig.animation_data_create()
    for name, (pose, pole) in POSES.items():
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        if pose:
            # Toes point a little outwards, with the soles flat.
            for side, angle in (("L", 24), ("R", -14)):
                bone = rig.data.bones[f"foot_{side}"]
                pose = {**pose, f"foot_{side}": Matrix.Rotation(np.radians(angle), 3, "Z") @ (bone.tail_local - bone.head_local)}
        turn_bones(rig, pose)
        if pole:
            print("POLE", name, "wrist bends", hold_pole(rig, pole, thumb))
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
    body.name = body.data.name = "marshal"
    print("MARSHAL", len(body.data.polygons), [round(float(c), 2) for c in (*points(body).min(0), *points(body).max(0))])
    export(out, [body, rig], export_animation_mode="NLA_TRACKS", export_force_sampling=False, export_optimize_animation_size=False)
    rename_poses(out, list(POSES))


main()
