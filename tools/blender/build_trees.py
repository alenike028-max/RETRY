"""Extracts trees and grass, grows a spruce, and renders far-away billboards.

blender -b --python build_trees.py -- <scene.gltf> <out.glb> <billboard folder>
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from common import args, bake, centre, export, join, load, points, shrink_images
from mathutils import Matrix, Vector


def base(obj):
    p = points(obj)
    low = p[p[:, 2] < p[:, 2].min() + 0.15]
    return Vector((*low[:, :2].mean(0), p[:, 2].min()))


def decimate(obj, ratio):
    bpy.context.view_layer.objects.active = obj
    obj.modifiers.new("thin", "DECIMATE").ratio = ratio
    bpy.ops.object.modifier_apply(modifier="thin")


def branch_image():
    """A drooping spruce branch, painted needle by needle."""
    w, h = 512, 256
    rng = np.random.default_rng(4)
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[..., :3] = (0.045, 0.085, 0.04)

    def line(x0, y0, x1, y1, colour, thick):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        xs, ys = np.linspace(x0, x1, n), np.linspace(y0, y1, n)
        for ox in range(-thick, thick + 1):
            for oy in range(-thick, thick + 1):
                x, y = np.clip(xs + ox, 0, w - 1).astype(int), np.clip(ys + oy, 0, h - 1).astype(int)
                rgba[y, x] = (*colour, 1)

    def needles(x0, y0, x1, y1, size):
        length = math.hypot(x1 - x0, y1 - y0)
        angle = math.atan2(y1 - y0, x1 - x0)
        line(x0, y0, x1, y1, (0.11, 0.075, 0.045), 1)
        for t in np.linspace(0, 1, max(int(length / 2.0), 2)):
            for s in (-1, 1):
                a = angle + s * rng.uniform(0.5, 1.0)
                reach = size * rng.uniform(0.7, 1.15) * (1 - 0.45 * t)
                x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                g = rng.uniform(0.75, 1.35)
                line(x, y, x + math.cos(a) * reach, y + math.sin(a) * reach, (0.05 * g, 0.11 * g, 0.045 * g), 0)

    needles(4, h / 2, w - 24, h / 2, 26)
    for t in np.linspace(0.05, 0.9, 13):
        for s in (-1, 1):
            x = 4 + (w - 28) * t
            reach = (1 - t) ** 0.7 * 118 + 16
            a = s * rng.uniform(0.75, 1.0)
            needles(x, h / 2, x + math.cos(a) * reach, h / 2 + math.sin(a) * reach, 17)
    image = bpy.data.images.new("spruce_branch", w, h, alpha=True)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


def spruce(bark):
    random.seed(3)
    verts, faces, uvs = [], [], []
    height, layers = 11.0, 25
    for layer in range(layers):
        t = layer / (layers - 1)
        z = 1.1 + (height - 1.5) * t
        reach = 2.55 * (1 - t) ** 0.8 + 0.35
        count = 7 if t < 0.55 else 5
        for i in range(count):
            a = (i + 0.5 * (layer % 2)) / count * math.tau + random.uniform(-0.2, 0.2)
            out, across = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
            r, half = reach * random.uniform(0.85, 1.12), reach * 0.36
            lift = random.uniform(-0.2, 0.2) * (1 - t)
            droop = 0.34 + 0.18 * (1 - t)
            # Two segments along the branch, folded slightly along the stem.
            for fold in (1, -1):
                n = len(verts)
                for u, dz in ((0, 0.12), (0.55, -droop * 0.5), (1, -droop * 0.8)):
                    p = Vector((0, 0, z + lift + dz * r)) + out * (r * u)
                    verts += [p, p + across * fold * half - Vector((0, 0, half * 0.35))]
                    uvs += [(u, 0.5), (u, 0.5 + 0.5 * fold)]
                for k in (0, 2):
                    quad = [n + k, n + k + 2, n + k + 3, n + k + 1]
                    faces.append(quad if fold < 0 else quad[::-1])
    mesh = bpy.data.meshes.new("spruce_needles")
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name="UVMap")
    for loop in mesh.loops:
        layer.data[loop.index].uv = uvs[loop.vertex_index]
    material = bpy.data.materials.new("Needles")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = branch_image()
    shader = nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.85
    links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    links.new(texture.outputs["Alpha"], shader.inputs["Alpha"])
    mesh.materials.append(material)
    needles = bpy.data.objects.new("needles", mesh)
    bpy.context.scene.collection.objects.link(needles)
    bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=0.2, radius2=0.02, depth=height, location=(0, 0, height / 2 - 0.4))
    trunk = bpy.context.object
    trunk.data.materials.append(bark)
    trunk.data.transform(trunk.matrix_world)
    trunk.matrix_world = Matrix.Identity(4)
    return join([trunk, needles], "spruce")


def billboard(obj, path):
    scene = bpy.context.scene
    for o in scene.objects:
        o.hide_render = o is not obj
    p = points(obj)
    size = max(p[:, 2].max(), 2 * abs(p[:, :2]).max())
    data = bpy.data.cameras.new("cam")
    data.type, data.ortho_scale = "ORTHO", size
    cam = bpy.data.objects.new("cam", data)
    scene.collection.objects.link(cam)
    cam.location, cam.rotation_euler = (0, -60, size / 2), (math.pi / 2, 0, 0)
    scene.camera = cam
    world = scene.world or bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.eevee.taa_render_samples = 24
    scene.view_settings.view_transform = "Standard"
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 512
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("BILLBOARD", obj.name, round(size, 2))


def main():
    source, out, folder = args()
    load(source)
    get = bpy.data.objects.get
    made = {}
    for name, bark, leaves, ratio in (("tree_a", "Object_5340", "Object_5342", 0.3), ("tree_b", "Object_5344", "Object_5346", 1)):
        trunk, crown = bake(get(bark)), bake(get(leaves))
        if ratio < 1:
            decimate(trunk, ratio)
        foot = base(trunk)
        made[name] = join([trunk, crown], name)
        made[name].data.transform(Matrix.Translation(-foot))
    for name, source_name in (("grass_a", "Object_8"), ("grass_b", "Object_6")):
        made[name] = bake(get(source_name))
        c = centre(made[name])
        made[name].data.transform(Matrix.Translation((-c.x, -c.y, -points(made[name])[:, 2].min())))
    made["spruce"] = spruce(bpy.data.materials["Bark"])
    for name, obj in made.items():
        obj.name = obj.data.name = name
        p = points(obj)
        print("PLANT", name, len(obj.data.polygons), (p.max(0) - p.min(0)).round(2))
    for name in ("tree_a", "tree_b", "spruce"):
        billboard(made[name], os.path.join(folder, name + ".webp"))
    shrink_images(512)
    export(out, list(made.values()))


main()
