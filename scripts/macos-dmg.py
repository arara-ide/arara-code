import sys
from pathlib import Path

from dmgbuild import build_dmg
from ds_store import DSStore
from mac_alias import Alias

BACKGROUND = Path(__file__).resolve().parents[1] / "branding" / "dmg.png"
DESTINATION = "Applications"
WINDOW = ((160, 140), (640, 340))
APP_POSITION = (168, 142)
DESTINATION_POSITION = (472, 142)
ICON_SIZE = 128


def icons(app):
    return {app: APP_POSITION, DESTINATION: DESTINATION_POSITION}


def build(app, output):
    for image in (BACKGROUND, BACKGROUND.with_name("dmg@2x.png")):
        if not image.is_file():
            raise FileNotFoundError(image)
    bundle = Path(app)
    if bundle.suffix != ".app":
        raise ValueError("The installer needs an application bundle")
    build_dmg(output, bundle.stem, settings={
        "format": "UDZO",
        "compression_level": 9,
        "filesystem": "HFS+",
        "files": [(app, bundle.name)],
        "symlinks": {DESTINATION: "/Applications"},
        "background": str(BACKGROUND),
        "window_rect": WINDOW,
        "icon_locations": icons(bundle.name),
        "icon_size": ICON_SIZE,
        "text_size": 14,
        "default_view": "icon-view",
    })


def check(mount):
    apps = [entry.name for entry in mount.iterdir() if entry.suffix == ".app"]
    if len(apps) != 1:
        raise ValueError("The disk image must contain exactly one application")
    (x, y), (width, height) = WINDOW
    bounds = "{{%d, %d}, {%d, %d}}" % (x, y, width, height)
    with DSStore.open(str(mount / ".DS_Store"), "r") as store:
        root = store["."]
        window = root["bwsp"]
        view = root["icvp"]
        if root["icvl"] != (b"type", b"icnv") or view["arrangeBy"] != "none":
            raise ValueError("Finder must keep the custom icon layout")
        if window["WindowBounds"] != bounds or window["ShowToolbar"] or window["ShowSidebar"]:
            raise ValueError("Unexpected Finder window geometry")
        if view["iconSize"] != ICON_SIZE or not view["labelOnBottom"]:
            raise ValueError("Unexpected Finder icon size or labels")
        for name, position in icons(apps[0]).items():
            if store[name]["Iloc"] != position:
                raise ValueError(f"Incorrect position for {name}")
        alias = Alias.from_bytes(view["backgroundImageAlias"])
        background = mount / ".background.tiff"
        if (view["backgroundType"] != 2 or alias.target.filename != background.name
                or alias.target.cnid != background.stat().st_ino):
            raise ValueError("Invalid Finder background reference")
    print(f"PASS: Finder window, icons and background for {apps[0]}")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "build":
        build(*sys.argv[2:])
    elif len(sys.argv) == 3 and sys.argv[1] == "check":
        check(Path(sys.argv[2]))
    else:
        sys.exit("Usage: macos-dmg.py build APP DMG | check MOUNT")
