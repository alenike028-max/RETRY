"""Cuts the filmed shots into the trailer, on the beats of the music.

blender -b --factory-startup --python tools/trailer/edit.py -- <working folder> <titles folder> <music.wav> <out folder> [preview | loop]

With `loop`: eight silent seconds without captions, small enough to play inside a page.
"""
import sys
from pathlib import Path

import bpy

args = sys.argv[sys.argv.index('--') + 1:]
shots, titles, music, out = (Path(a).resolve() for a in args[:4])
FPS = 60
# From second, to second, shot, its first picture, its caption. Every cut falls on a beat (half a second).
CUTS = [
    (0, 4.5, 'start', 165, None),
    (4.5, 8, 'forest', 60, 'stages'),
    (8, 11, 'jump', 110, None),
    (11, 14, 'dunes', 60, None),
    (14, 16, 'heli', 60, None),
    (16, 18, 'storm', 60, 'weather'),
    (18, 20, 'rain', 90, None),
    (20, 23, 'snow', 60, None),
    (23, 25.5, 'night', 60, None),
    (25.5, 30, 'duel', 90, 'rivals'),
    (30, 33, 'crash', 90, 'damage'),
]
MENUS = [(33, 34, 'cars'), (34, 35, 'stages'), (35, 36, 'career')]
END = (36, 40)

scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 1280, 720, 100
scene.render.fps = FPS
scene.frame_start, scene.frame_end = 1, END[1] * FPS
scene.view_settings.view_transform = 'Standard'
scene.sequencer_colorspace_settings.name = 'sRGB'
strips = scene.sequence_editor_create().strips


def at(second):
    return 1 + round(second * FPS)


def still(path, channel, start, end, layer=False):
    strip = strips.new_image(path.stem, str(path), channel, at(start), fit_method='FIT')
    strip.frame_final_duration = at(end) - at(start)
    if layer:
        strip.blend_type = 'ALPHA_OVER'
    return strip


def fade(strip, start, end, length=0.25, leave=True):
    keys = [(start, 0), (start + length, 1)] + ([(end - length, 1), (end, 0)] if leave else [])
    for second, value in keys:
        strip.blend_alpha = value
        strip.keyframe_insert('blend_alpha', frame=at(second))


for start, end, shot, first, caption in CUTS:
    pictures = sorted((shots / shot).glob('*.jpg'))[first:first + round((end - start) * FPS)]
    assert len(pictures) == round((end - start) * FPS), f'{shot}: only {len(pictures)} pictures'
    strip = strips.new_image(shot, str(pictures[0]), 1, at(start), fit_method='FIT')
    for picture in pictures[1:]:
        strip.elements.append(picture.name)
    strip.frame_final_duration = len(pictures)
    sound = strips.new_sound(shot, str(shots / f'{shot}.wav'), 4 + CUTS.index((start, end, shot, first, caption)) % 2, at(start) - first)
    sound.frame_offset_start = first
    sound.frame_final_duration = len(pictures)
    for second, volume in [(start, 0), (start + 0.08, 0.55), (end - 0.08, 0.55), (end, 0)]:
        sound.volume = volume
        sound.keyframe_insert('volume', frame=at(second))
    if caption:
        fade(still(titles / f'{caption}.png', 3, start + 0.25, end - 0.1, True), start + 0.25, end - 0.1)

for start, end, menu in MENUS:
    strip = still(shots / f'{menu}.png', 1, start, end)
    base = strip.transform.scale_x
    for second, zoom in [(start, 1), (end, 1.05)]:
        strip.transform.scale_x = strip.transform.scale_y = base * zoom
        strip.transform.keyframe_insert('scale_x', frame=at(second))
        strip.transform.keyframe_insert('scale_y', frame=at(second))
start, end = MENUS[0][0], MENUS[-1][1]
fade(still(titles / 'menus.png', 3, start + 0.1, end, True), start + 0.1, end)
fade(still(titles / 'end.png', 2, *END, True), *END, length=0.4, leave=False)
strips.new_sound('music', str(music), 6, 1).volume = 0.85

out.mkdir(parents=True, exist_ok=True)
if 'preview' in args:
    scene.render.image_settings.file_format = 'JPEG'
    for second in [1, 4, 6, 9, 12, 15, 17, 19, 21.5, 24.5, 28, 32.5, 33.5, 34.5, 35.5, 38]:
        scene.frame_set(at(second))
        scene.render.filepath = str(out / f'{second:04.1f}.jpg')
        bpy.ops.render.render(write_still=True)
else:
    scene.render.image_settings.file_format = 'FFMPEG'
    video = scene.render.ffmpeg
    video.format, video.codec, video.audio_codec = 'MPEG4', 'H264', 'AAC'
    video.constant_rate_factor, video.ffmpeg_preset, video.gopsize = 'NONE', 'GOOD', 120
    video.video_bitrate, video.maxrate, video.minrate, video.buffersize = 3000, 5000, 0, 8000
    video.audio_bitrate, video.audio_mixrate, video.audio_channels = 160, 48000, 'STEREO'
    name = 'retry.mp4'
    if 'loop' in args:
        name = 'retry-loop.mp4'
        scene.frame_start, scene.frame_end = at(8), at(16) - 1
        scene.render.resolution_percentage = 50
        video.audio_codec, video.video_bitrate, video.maxrate = 'NONE', 1000, 1300
    scene.render.filepath = str(out / name)
    scene.render.use_file_extension = False
    bpy.ops.render.render(animation=True)
