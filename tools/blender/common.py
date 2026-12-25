"""Helpers shared by the asset scripts. Blender frame: -Y forward, +Z up, +X left."""
import sys

import bmesh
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


def islands(mesh, co):
    """Number of the loose piece that each vertex belongs to. Vertices at the same place count as joined."""
    _, same = np.unique(np.round(co, 4), axis=0, return_inverse=True)
    same = same.ravel()
    edges = np.empty(len(mesh.edges) * 2, np.int64)
    mesh.edges.foreach_get("vertices", edges)
    edges = same[edges.reshape(-1, 2)]
    root = np.arange(same.max() + 1)
    while True:
        low = root[edges].min(1)
        nearer = root.copy()
        np.minimum.at(nearer, root[edges[:, 0]], low)
        np.minimum.at(nearer, root[edges[:, 1]], low)
        nearer = nearer[nearer]
        if (nearer == root).all():
            break
        root = nearer
    return root[same]


def by_island(obj, rule):
    """Divides an object into parts. `rule` gets each loose piece's low and high corner and returns a name or None."""
    mesh = obj.data
    co = points(obj)
    label = islands(mesh, co)
    part = {i: rule(co[label == i].min(0), co[label == i].max(0)) for i in np.unique(label)}
    faces = [part[label[f.vertices[0]]] for f in mesh.polygons]
    out = {}
    for name in sorted({f for f in faces if f}):
        out[name] = bpy.data.objects.new("piece", mesh.copy())
        bpy.context.scene.collection.objects.link(out[name])
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.delete(bm, geom=[f for f, n in zip(bm.faces, faces) if n != name], context="FACES")
        bm.to_mesh(out[name].data)
        bm.free()
    return out


def fill_boxes(name, boxes):
    """Paints over parts of an image. Boxes are left, right, top, bottom as parts of the image."""
    image = next(i for i in bpy.data.images if i.name.startswith(name))
    w, h = image.size
    data = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(data)
    data = data.reshape(h, w, 4)
    for left, right, top, bottom in boxes:
        rows, columns = slice(int(h * (1 - bottom)), int(h * (1 - top))), slice(int(w * left), int(w * right))
        data[rows, columns] = np.median(data[rows, columns].reshape(-1, 4), axis=0)
    image.pixels.foreach_set(data.ravel())
    image.pack()


def erase_sponsor():
    """Removes a drinks brand from the Lancia."""
    fill_boxes("Paint_base", ((0.425, 0.72, 0.322, 0.362), (0.832, 0.862, 0.37, 0.585)))


def erase_rings():
    """Removes the maker's badge from the Audi: painted on the wings, modelled on the grille and the tailgate."""
    fill_boxes("a3MI_1443010001_008_base", ((0.48, 0.645, 0.032, 0.145),))
    for word in ("SM_Bumper_F_101_MI_Exhaust_012", "Trunk_101_MI_1443010001_016"):
        obj = next(o for o in bpy.data.objects if o.type == "MESH" and word in o.name)
        co = points(obj) @ np.array(obj.matrix_world)[:3, :3].T * 100 + np.array(obj.matrix_world)[:3, 3] * 100
        label = islands(obj.data, co)
        gone = set()
        for i in np.unique(label):
            lo, hi = co[label == i].min(0), co[label == i].max(0)
            if abs(lo[0] + hi[0]) < 0.02 and 0.15 < hi[0] - lo[0] < 0.3 and 0.04 < hi[2] - lo[2] < 0.12 and lo[2] > 0.5 and (label == i).sum() > 500:
                gone |= set(np.nonzero(label == i)[0].tolist())
        print("RINGS", word, len(gone))
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index in gone], context="VERTS")
        bm.to_mesh(obj.data)
        bm.free()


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
