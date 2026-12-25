"""Blender's exporter stores each driver pose under the name of the one before it. Puts the names right.

python rename_poses.py <driver.glb>    (once per export)
"""
import json
import struct
import sys

EXPORTED = ["stand", "stop", "raise", "go", "drive", "drive_left", "drive_right", "codrive"]


def rename_poses(path, exported=EXPORTED):
    with open(path, "rb") as f:
        data = f.read()
    size = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20:20 + size])
    clips = gltf["animations"]
    if [c["name"] for c in clips] != exported:
        raise SystemExit("Unexpected poses: the file may already be fixed")
    # The last clip repeats the one before it. Standing is the rest pose, so it needs no clip.
    clips.pop()
    for clip, name in zip(clips, exported[1:]):
        clip["name"] = name
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    rest = data[20 + size:]
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 20 + len(text) + len(rest)) + struct.pack("<I4s", len(text), b"JSON") + text + rest)


if __name__ == "__main__":
    rename_poses(sys.argv[1])
