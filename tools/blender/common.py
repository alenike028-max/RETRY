"""Helpers shared by the asset scripts. Blender frame: -Y forward, +Z up, +X left."""
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector


def args():
    return sys.argv[sys.argv.index("--") + 1:]


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)


def bake(obj):
    """Applies modifiers, parents, and transforms, leaving a plain mesh in world space."""
    graph = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(graph)
    mesh = bpy.data.meshes.new_from_object(evaluated, depsgraph=graph)
    mesh.transform(obj.matrix_world)
    if obj.matrix_world.determinant() < 0:
        mesh.flip_normals()
    out = bpy.data.objects.new(obj.name + "_baked", mesh)
    bpy.context.scene.collection.objects.link(out)
    return out


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    objects[0].name = objects[0].data.name = name
    return objects[0]


def points(obj):
    co = np.empty(len(obj.data.vertices) * 3)
    obj.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def centre(obj):
    p = points(obj)
    return Vector((p.min(0) + p.max(0)) / 2)


def set_frame(obj, matrix):
    """Moves the object's origin and axes without moving its geometry."""
    obj.data.transform(matrix.inverted())
    obj.matrix_world = matrix


def flat_axis(obj):
    """Direction in which the shape is thinnest."""
    p = points(obj)
    _, _, axes = np.linalg.svd(p - p.mean(0), full_matrices=False)
    return Vector(axes[2]).normalized()


def frame_with_z(origin, z):
    return Matrix.Translation(origin) @ z.to_track_quat("Z", "Y").to_matrix().to_4x4()


def shrink_images(limit, large=(), large_limit=2048):
    for image in bpy.data.images:
        if not image.size[0]:
            continue
        cap = large_limit if any(k in image.name for k in large) else limit
        scale = cap / max(image.size)
        if scale < 1:
            image.scale(max(1, int(image.size[0] * scale)), max(1, int(image.size[1] * scale)))


def colour_copies():
    """WebP cannot store greyscale images, so gives those three channels."""
    for material in bpy.data.materials:
        for node in material.node_tree.nodes if material.use_nodes else ():
            if node.type != "TEX_IMAGE" or not node.image or node.image.depth >= 24:
                continue
            old = node.image
            new = bpy.data.images.new(old.name + "_rgb", *old.size, alpha=True)
            new.colorspace_settings.name = old.colorspace_settings.name
            data = np.empty(len(old.pixels), np.float32)
            old.pixels.foreach_get(data)
            new.pixels.foreach_set(data)
            new.pack()
            node.image = new


def simplify_materials():
    """Keeps colour, normal, and alpha maps. The game sets the other properties itself."""
    for material in bpy.data.materials:
        if not material.use_nodes:
            continue
        for node in list(material.node_tree.nodes):
            if node.type == "GROUP":
                material.node_tree.nodes.remove(node)
                continue
            if node.type != "BSDF_PRINCIPLED":
                continue
            for socket in node.inputs:
                keep = socket.name in ("Base Color", "Alpha", "Normal")
                source = socket.links[0].from_node if socket.links else None
                tiny = source and source.type == "TEX_IMAGE" and max(source.image.size) < 64
                if socket.links and (not keep or tiny):
                    material.node_tree.links.remove(socket.links[0])


def export(path, objects, **extra):
    simplify_materials()
    colour_copies()
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_image_format="WEBP",
        export_image_quality=82, export_yup=True, **extra,
    )
