"""Keeps a few clips of a downloaded animal and shrinks its textures. Clips then run on the spot.

blender -b --factory-startup --python slim_animals.py -- <folder with unpacked models> <out folder>

Works on the glTF data itself, because a round trip through Blender mixes up the clips.
"""
import json
import struct
import sys
from pathlib import Path

import bpy
import numpy as np

ANIMALS = {
    "stag": ("realistic_animated_elk_3d_model", {"Stand_Eating_01": "graze", "Run": "run"}, 1024),
    "doe": ("realistic_animated_doe_3d_model", {"Stand_Eating_01": "graze", "Run": "run"}, 1024),
    "boar": ("boar_-_realistic_3d_model_demo_free", {"Boar_Idle": "graze", "Boar_WalkFast_F": "run"}, 1024),
    "camel": ("camel", {"Idle_01": "graze", "WalkCycle": "run"}, 1024),
}
SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
KIND = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}


def shrink(path, limit, folder):
    image = bpy.data.images.load(str(path))
    scale = limit / max(image.size)
    if scale < 1:
        image.scale(int(image.size[0] * scale), int(image.size[1] * scale))
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 82
    scene.view_settings.view_transform = "Standard"
    out = folder / (path.stem + ".webp")
    image.save_render(str(out))
    return out.read_bytes()


def slim(source, clips, limit, out):
    folder = source.parent
    g = json.loads(source.read_text(encoding="utf8"))
    raw = (folder / g["buffers"][0]["uri"]).read_bytes()

    def read(i):
        a = g["accessors"][i]
        view = g["bufferViews"][a["bufferView"]]
        kind, n = KIND[a["componentType"]], SIZE[a["type"]]
        start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        step = view.get("byteStride", 0) or n * kind().nbytes
        data = np.ndarray((a["count"], n), kind, raw, start, (step, kind().nbytes))
        return data.copy()

    blob = bytearray()
    views, accessors, known = [], [], {}

    def store(data):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)})
        blob.extend(data)
        return len(views) - 1

    def keep(i, change=None):
        if i in known and change is None:
            return known[i]
        a = dict(g["accessors"][i])
        data = read(i)
        if change is not None:
            data = change(data)
        a["bufferView"] = store(data.tobytes())
        a.pop("byteOffset", None)
        if "min" in a:
            a["min"], a["max"] = data.min(0).tolist(), data.max(0).tolist()
        accessors.append(a)
        if change is None:
            known[i] = len(accessors) - 1
        return len(accessors) - 1

    animations = []
    for a in g["animations"]:
        name = next((new for old, new in clips.items() if a["name"].split("|")[-1] == old), None)
        if not name:
            continue
        samplers = []
        for c in a["channels"]:
            s = a["samplers"][c["sampler"]]
            walk = None
            if c["target"]["path"] == "translation" and name == "run":
                moved = read(s["output"])
                drift = moved[-1] - moved[0]
                if np.abs(drift).max() > 1e-3 * max(1, np.abs(moved).max()):
                    times = read(s["input"])[:, :1]
                    share = (times - times[0]) / (times[-1] - times[0])
                    walk = lambda data, share=share, drift=drift: (data - share * drift).astype(np.float32)
                    print("DRIFT", out.stem, g["nodes"][c["target"]["node"]].get("name"), drift.round(2).tolist())
            samplers.append({**s, "input": keep(s["input"]), "output": keep(s["output"], walk)})
        channels = [{**c, "sampler": i} for i, c in enumerate(a["channels"])]
        animations.append({"name": name, "channels": channels, "samplers": samplers})
    animations = list({a["name"]: a for a in animations}.values())
    for mesh in g["meshes"]:
        for p in mesh["primitives"]:
            p["attributes"] = {k: keep(v) for k, v in p["attributes"].items() if k in ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0")}
            p["indices"] = keep(p["indices"])
    for skin in g["skins"]:
        skin["inverseBindMatrices"] = keep(skin["inverseBindMatrices"])

    # Only colour maps. The game sets the rest.
    images, textures = [], []
    for m in g["materials"]:
        old = m.get("pbrMetallicRoughness", {}).get("baseColorTexture") or m.get("extensions", {}).get("KHR_materials_pbrSpecularGlossiness", {}).get("diffuseTexture")
        slimmer = {"name": m.get("name", ""), "doubleSided": m.get("doubleSided", False), "alphaMode": m.get("alphaMode", "OPAQUE"),
                   "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.85}}
        if slimmer["alphaMode"] != "OPAQUE":
            slimmer.update(alphaMode="MASK", alphaCutoff=0.4)
        if old:
            path = folder / g["images"][g["textures"][old["index"]]["source"]]["uri"]
            images.append({"bufferView": store(shrink(path, limit, Path(bpy.app.tempdir))), "mimeType": "image/webp"})
            textures.append({"extensions": {"EXT_texture_webp": {"source": len(images) - 1}}, "sampler": 0})
            slimmer["pbrMetallicRoughness"]["baseColorTexture"] = {"index": len(textures) - 1}
        m.clear()
        m.update(slimmer)
    g.update(animations=animations, accessors=accessors, bufferViews=views, images=images, textures=textures, samplers=[{}], buffers=[{"byteLength": len(blob)}])
    g["extensionsUsed"] = g["extensionsRequired"] = ["EXT_texture_webp"]
    text = json.dumps(g, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob.extend(b"\0" * (-len(blob) % 4))
    out.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
    print("ANIMAL", out.stem, out.stat().st_size, [a["name"] for a in animations])


folder, target = (Path(p) for p in sys.argv[sys.argv.index("--") + 1:])
for name, (model, clips, limit) in ANIMALS.items():
    slim(folder / model / "scene.gltf", clips, limit, target / f"{name}.glb")
