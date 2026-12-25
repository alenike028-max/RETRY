"""Writes src/music/stationData.ts from albums on the Internet Archive.

Only public domain (CC0) and attribution (CC BY) music may go here. The script stops if
an album has another licence or a track does not stream. Run: python tools/radio/build_stations.py
"""

import concurrent.futures
import json
import pathlib
import re
import urllib.parse
import urllib.request

KM = "KevinMacLeod_2019-04_Discography"
ROLLER = "LoyaltyFreakMusic-ROLLERDISCODANCEDANCE"
ROBOT = "ROBOTDANCE"
LOFI = "loyalty-freak-music-lofi-ambient-songs"
LAYERS = "BrokeForFreeLayers"
EP = "Directionless_EP-8295"
ROLE = "rolemusic_singles"
ASHES = "JoshWoodward-Ashes"
SHADE = "JoshWoodward-TheShadeFromOurTrees"
STREET = "Crawford_Street-17897"
NOVI_SAD = "unfound88"
HOY_MONK = "miniatura031SvenLaux-HoyMonkEp"
VIEWS = "BistDomino-PointsOfViewEpnoisybeat026"
ZOMBIES = "onmp226"
RIJP = "onmp196"
NUIT = "onmp230"
TRAMRAIL = "onmp149"

# The first station plays by default. Its tracks were measured at 122 to 128 beats per minute.
STATIONS = {
    "techHouse": [
        (VIEWS, ["A Clown With The Trumpet"]),
        (HOY_MONK, ["Hoy & Monk (Crek & Sirous Remix)", "Hoy & Monk (Keinzweiter Remix)"]),
        (TRAMRAIL, ["Houtje touwtje", "Come on"]),
        (VIEWS, ["The Sleep of Reason (laze version)", "White Light", "The Sleep of Reason"]),
        (ZOMBIES, ["Angry meat", "Robots"]),
        (NUIT, ["Don't ya wanna boogie in Wonderland", "Feel the pressure", "It's showtime!"]),
        (RIJP, ["Vunzvuzela", "Get down"]),
        (NOVI_SAD, ["salutem"]),
    ],
    "rock": [(KM, ["Metalmania", "Ready Aim Fire", "Exhilarate", "Summon the Rawk", "Professor Umlaut", "Hot Pursuit", "Nonstop", "Blown Away", "Latin Industries"])],
    "electronic": [
        (KM, ["Voltaic", "Ouroboros", "Club Diver", "Cyborg Ninja", "Furious Freak", "Laserpack", "Rhinoceros", "Exit the Premises"]),
        (ROLE, ["A ninja among oscillators", "Neoishiki", "pl4y1ng", "Yokushun"]),
        (ROBOT, ["Everyone is so alive", "High Technologic Beat Explosion"]),
    ],
    "songs": [
        (ASHES, ["Let It In", "Cherubs", "Infinite Horizon", "Anchor", "Already There", "Pompeii"]),
        (SHADE, ["Here Lies", "Half-Life", "Bully", "Same Boat", "The Maze"]),
        (STREET, ["Cherry", "Big Disco Ball", "The Spirit World", "Sundown"]),
    ],
    "groove": [
        (ROLLER, ["Roller Fever", "Dance Robot ACTIVATE", "I'M ON FIRE", "Can't Stop My Feet !", "Grab A Partner", "Last Energy For The Day"]),
        (LAYERS, ["As Colourful As Ever", "Knock Knock", "Only Knows", "Note Drop"]),
        (EP, ["Night Owl", "My Always Mood", "Day Bird"]),
        (LOFI, ["Dancing in the street", "Aeroplane"]),
    ],
}
ARTISTS = {"rolemusic": "Rolemusic", "loyalty freak music": "Loyalty Freak Music"}
# Albums that do not name their artist, or gather several. Only this artist's tracks are used.
ALBUM_ARTISTS = {HOY_MONK: "Sven Laux", NOVI_SAD: "klaus pp & sloxxx"}


def get(url, **headers):
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=40)


def seconds(length):
    total = 0.0
    for part in str(length).split(":"):
        total = total * 60 + float(part)
    return round(total)


def clean(title, artist):
    """Drops numbering, the artist, and catalogue notes from a file's title."""
    title = re.sub(r"^\d+[-. ]+(?=" + re.escape(artist) + ")", "", title.strip())
    title = title.removeprefix(f"{artist} - ").replace("Lack of Color - ", "")
    return re.sub(r" nyb \d+$", "", title).replace(" (original version)", "").strip()


def streams(url):
    with get(url, Range="bytes=0-1023") as r:
        return r.status == 206 and r.headers.get("Content-Type", "").startswith("audio/") and len(r.read()) == 1024


def album(name):
    data = json.load(get(f"https://archive.org/metadata/{name}"))
    meta = data["metadata"]
    licence = meta["licenseurl"]
    found = re.search(r"/licenses/(by)/([\d.]+)/|/publicdomain/(zero)/", licence)
    assert found, f"{name}: {licence} is not allowed"
    artist = ALBUM_ARTISTS.get(name) or meta["creator"]
    artist = artist if isinstance(artist, str) else artist[0]
    artist = ARTISTS.get(artist.strip().lower(), artist.strip())
    files = {}
    for f in data["files"]:
        if f["name"].endswith(".mp3") and f.get("title") and f.get("length"):
            files.setdefault(clean(f["title"], artist).lower(), f)
    return {"artist": artist, "licence": "CC0" if found[3] else f"CC BY {found[2]}", "terms": licence.replace("http:", "https:"), "files": files}


names = {a for parts in STATIONS.values() for a, _ in parts}
with concurrent.futures.ThreadPoolExecutor(6) as pool:
    albums = dict(zip(names, pool.map(album, names)))
    rows = []
    for station, parts in STATIONS.items():
        for a, titles in parts:
            for title in titles:
                f = albums[a]["files"][title.lower()]
                rows.append((station, a, clean(f["title"], albums[a]["artist"]), seconds(f["length"]), f["name"]))
    link = lambda r: f"https://archive.org/download/{r[1]}/{urllib.parse.quote(r[4])}"
    bad = [r for r, ok in zip(rows, pool.map(lambda r: streams(link(r)), rows)) if not ok]
assert not bad, bad

q = lambda s: "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"
out = ["// Written by tools/radio/build_stations.py. Do not edit by hand.", "", "export const ALBUMS = {"]
for a in sorted(names):
    d = albums[a]
    out.append(f"  {q(a)}: {{ artist: {q(d['artist'])}, licence: {q(d['licence'])}, terms: {q(d['terms'])} }},")
out += ["} as const;", "", "/** Album, title, seconds, and file of every track, by station. */", "export const STATION_TRACKS = {"]
for station in STATIONS:
    out.append(f"  {station}: [")
    out += [f"    [{q(a)}, {q(t)}, {n}, {q(name)}]," for s, a, t, n, name in rows if s == station]
    out.append("  ],")
out += ["} as const satisfies Record<string, readonly (readonly [keyof typeof ALBUMS, string, number, string])[]>;", ""]
pathlib.Path(__file__).parents[2].joinpath("src/music/stationData.ts").write_text("\n".join(out), encoding="utf8", newline="\n")
print(len(rows), "tracks")
