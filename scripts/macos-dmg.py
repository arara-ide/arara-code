import sys
from pathlib import Path

from dmgbuild import build_dmg
from ds_store import DSStore
from mac_alias import Alias

BACKGROUND = Path(__file__).resolve().parents[1] / "branding" / "dmg.png"
APP = "Arara Code.app"
DESTINATION = "Applications"
WINDOW = ((160, 140), (640, 340))
ICONS = {APP: (168, 142), DESTINATION: (472, 142)}
ICON_SIZE = 128


def build(app, output):
    for image in (BACKGROUND, BACKGROUND.with_name("dmg@2x.png")):
        if not image.is_file():
            raise FileNotFoundError(image)
    build_dmg(output, "Arara Code", settings={
        "format": "UDZO",
        "compression_level": 9,
        "filesystem": "HFS+",
        "files": [(app, APP)],
        "symlinks": {DESTINATION: "/Applications"},
        "background": str(BACKGROUND),
        "window_rect": WINDOW,
        "icon_locations": ICONS,
        "icon_size": ICON_SIZE,
        "text_size": 14,
        "default_view": "icon-view",
    })


def check(mount):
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
        for name, position in ICONS.items():
            if store[name]["Iloc"] != position:
                raise ValueError(f"Incorrect position for {name}")
        alias = Alias.from_bytes(view["backgroundImageAlias"])
        background = mount / ".background.tiff"
        if (view["backgroundType"] != 2 or alias.target.filename != background.name
                or alias.target.cnid != background.stat().st_ino):
            raise ValueError("Invalid Finder background reference")
    print("PASS: Finder window, icons and background")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "build":
        build(*sys.argv[2:])
    elif len(sys.argv) == 3 and sys.argv[1] == "check":
        check(Path(sys.argv[2]))
    else:
        sys.exit("Usage: macos-dmg.py build APP DMG | check MOUNT")
