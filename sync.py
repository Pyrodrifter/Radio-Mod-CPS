"""Keep the CPS and the radio projects in step.

  python sync.py pull AR5RM_REPO UV21R_REPO     bring in their newest firmware, apps and screenshots, then run build.py
  python sync.py push AR5RM_REPO UV21R_REPO     put the built CPS in each project, for people who download it there
  python sync.py check AR5RM_REPO UV21R_REPO    say what differs, and change nothing

The two folders are checkouts of AR-5RM-Radio-Mod and UV-21R-Radio-Mod. This only copies files. It commits nothing.
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TOOLS = "UV-5RM Custom Firmware/source-changes"
SOURCE = ("src/ui/theme.rs", "src/app/keyfn.rs", "src/app/mod.rs", "apps/settings/common.rs", "src/device/radio.rs", "src/device/tx_bands.rs")


def pairs(ar5rm, uv21r):
    """(file in a radio project, file here) for everything the CPS takes from them."""
    here = ROOT / "radios"
    yield from ((f, here / "ar-5rm/apps" / f.name) for f in sorted((ar5rm / "UV-5RM Custom Firmware/apps").glob("*.app")))
    yield from ((f, here / "ar-5rm/firmware" / f.name) for f in sorted((ar5rm / "AR-5RM Firmware").glob("AR-5RM_*.BF")) if "UI_" in f.name or "BASELINE" in f.name)
    yield from ((f, here / "uv-21r/apps" / f.name) for f in sorted((uv21r / "apps").glob("*.app")))
    yield from ((f, here / "uv-21r/firmware" / f.name) for f in sorted((uv21r / "firmware").glob("*.BF")))
    yield ar5rm / TOOLS / "ui_shots.json", here / "ar-5rm/ui_shots.json"
    yield uv21r / "cps/ui_shots.json", here / "uv-21r/ui_shots.json"
    # The tests compare the CPS with these parts of the firmware.
    yield from ((ar5rm / "UV-5RM Custom Firmware/firmware-source" / name, ROOT / "tests/firmware-source" / name) for name in SOURCE)


def pages(ar5rm, uv21r):
    # The same file under the name each project has always used. The UV-21R's makes it start set to that radio.
    yield ROOT / "BaoForge.html", ar5rm / "AR-5RM_CPS.html"
    yield ROOT / "BaoForge.html", uv21r / "UV-21R_CPS.html"


def same(a, b):
    if not (a.is_file() and b.is_file()):
        return False
    one, two = a.read_bytes(), b.read_bytes()
    return one == two or (a.suffix in (".rs", ".json", ".html") and one.replace(b"\r\n", b"\n") == two.replace(b"\r\n", b"\n"))


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("pull", "push", "check"):
        sys.exit(__doc__)
    action, repos = sys.argv[1], [Path(p).resolve() for p in sys.argv[2:]]
    for repo, page in zip(repos, ("AR-5RM Firmware", "firmware")):
        if not (repo / page).is_dir():
            sys.exit(f"{repo} isn't the radio project expected here.")
    copies = {"pull": list(pairs(*repos)), "push": list(pages(*repos)), "check": [*pairs(*repos), *pages(*repos)]}[action]
    missing = [str(a) for a, _ in copies if not a.is_file()]
    if missing:
        sys.exit("Missing: " + ", ".join(missing))
    different = [(a, b) for a, b in copies if not same(a, b)]
    for a, b in different:
        print("differs:" if action == "check" else "copied:", b)
        if action != "check":
            b.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(a, b)
    print(f"{len(copies)} files compared, {len(different)} different.")
    sys.exit(1 if action == "check" and different else 0)


if __name__ == "__main__":
    main()
