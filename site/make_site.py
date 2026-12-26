"""Make the BaoForge website from what is in this repository, BaoForge itself included.

  pip install pillow
  python site/make_site.py [OUT]      OUT is _site if left out

GitHub runs this after every push to main (.github/workflows/pages.yml), so the site always has the newest BaoForge, looks,
startup art and apps. The texts are in index.html here.
"""
import datetime
import html
import json
import re
import shutil
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
RADIOS = {"ar5rm": ("ar-5rm", 160, 128), "uv21r": ("uv-21r", 128, 160)}
KEYS = "bg card card_hi line text dim accent ok warn alert".split()
PAGES = ("home", "dual", "menu")
FIRST_LOOK = "blueprint"
GROUPS = {
    "Listen and find": ["SPECTRUM", "BAND SWEEP", "SEARCH/QT SCAN", "FOX HUNT", "RPT FINDER", "RADIO WATCH", "SATELLITE RX", "WEATHER",
                        "SIGNAL GRAPH", "ACTIVITY LOG", "FM", "APRS RX", "RX TOOLS"],
    "Talk and send": ["TEXT", "SSTV", "MORSE", "DIGITAL", "SIGNAL", "SERIAL"],
    "Tools": ["SETTINGS", "CHAN MGR", "TOOLBOX", "FIELD KIT", "TRAIL KIT", "RADIO LAB"],
    "Games": ["GAMES", "ARCADE", "ARCADE 2", "PUZZLES", "BOARD GAMES", "BRAIN GAMES", "FUN BOX", "GAME ROOM", "GAME VAULT"],
}
# Parts of another app, or for the bench: BaoForge has them, the site leaves them out.
NOT_SHOWN = {"GAMES DATA", "SCRAMBLE LAB", "TX LAB", "SEARCH", "SCANQT"}


def text(path):
    return path.read_text(encoding="utf-8")


def between(source, start, end):
    return source.split(start, 1)[1].split(end, 1)[0]


def themes(page):
    """The color themes by name, each as ten hex colors in KEYS' order."""
    found = {}

    def colors(block):
        return {key: "%02x%02x%02x" % tuple(int(n) for n in value.split(",")) for key, value in re.findall(r"(\w+): \[([\d, ]+)\]", block)}

    signals = colors(re.search(r"const THEME_SIGNALS = \{(.*?)\};", page, re.S)[1])
    for name, block in re.findall(r'\{ name: "([A-Z ]+)", colors: \{(.*?)\} \}', between(page, "const THEME_LIBRARY = [", "\n];"), re.S):
        found[name] = [(signals | colors(block))[key] for key in KEYS]
    for name, block in re.findall(r'"([A-Z ]+)": "([0-9a-f ]+)"', between(page, "const UI_SCHEMES = Object.entries({", "\n}).map(")):
        found[name] = block.split()
    assert all(len(theme) == len(KEYS) for theme in found.values())
    return found


def looks(page):
    known = themes(page)
    sets = {name: re.findall(r'"([^"]+)"', block) for name, block in re.findall(r"(\w+): \[(.*?)\]", between(page, "const UI_THEMES = {", "\n};"))}
    uis = {radio: {ui["id"]: ui for ui in json.loads(text(ROOT / "radios" / folder / "radio.json"))["uis"]} for radio, (folder, _, _) in RADIOS.items()}
    assert list(uis["ar5rm"]) == list(uis["uv21r"])
    return [{"id": key, "name": ui["name"], "by": ui["by"], "about": {radio: uis[radio][key]["about"] for radio in RADIOS},
             "own": sets[key].index(ui["theme"]), "themes": [[name.title(), known[name]] for name in sets[key]]} for key, ui in uis["ar5rm"].items()]


def app_name(package):
    return package.read_bytes()[12:28].split(b"\0", 1)[0].decode("ascii")


def apps():
    about = dict(re.findall(r'^  "([^"]+)": "(.*)",$', between(text(ROOT / "src/cps_apps.js"), "const APP_ABOUT = {", "\n};"), re.M))
    have = {radio: {app_name(f) for f in (ROOT / "radios" / folder / "apps").glob("*.app")} for radio, (folder, _, _) in RADIOS.items()}
    shown = [name for names in GROUPS.values() for name in names]
    everything = have["ar5rm"] | have["uv21r"]
    assert sorted(shown) == sorted(everything - NOT_SHOWN), f"GROUPS is out of date: {sorted(set(shown) ^ (everything - NOT_SHOWN))}"
    parts = []
    for group, names in GROUPS.items():
        rows = []
        for name in names:
            only = "" if name in have["ar5rm"] & have["uv21r"] else f' <span class="only">{"AR-5RM" if name in have["ar5rm"] else "UV-21R"} only</span>'
            words = about[name].replace("the CPS", "BaoForge").replace("CPS", "BaoForge")
            rows.append(f"<dt>{html.escape(name)}{only}</dt><dd>{html.escape(words)}</dd>")
        parts.append(f"<section><h3>{group}</h3><dl>{''.join(rows)}</dl></section>")
    return "\n".join(parts), {radio: len(names) for radio, names in have.items()}


def art(out):
    """The animations, and the first good frame of each as a still that shows until someone plays it."""
    titles = json.loads(text(ROOT / "src/startup_art.json"))["animations"]
    (out / "art").mkdir()
    items = []
    for key, title in titles.items():
        source = ROOT / "radios/ar-5rm/art/animations" / f"{key}.gif"
        shutil.copy(source, out / "art" / source.name)
        with Image.open(source) as gif:
            gif.seek(gif.n_frames * 2 // 3)
            gif.convert("RGB").save(out / "art" / f"{key}.webp", quality=82)
        items.append(f'<li><button type="button" aria-pressed="false" data-art="{key}"><img src="art/{key}.webp" width="160" height="128" loading="lazy" alt=""><span>{html.escape(title)}</span></button></li>')
    return "\n".join(items), len(titles)


def picture(out, look, shots):
    """The first look's home screen as a file, for the moment before the script runs and for visitors without it."""
    import base64
    _, width, height = RADIOS["ar5rm"]
    words = [(r >> 3) << 11 | (g >> 2) << 5 | b >> 3 for r, g, b in (bytes.fromhex(c) for c in look["themes"][look["own"]][1])]
    mixes = shots.get("mixes", [["text", "dim", 8], ["card", "card_hi", 8], ["dim", "accent", 8]])
    colors = words + [sum(((words[KEYS.index(a)] >> at & bits) * (16 - k) + (words[KEYS.index(b)] >> at & bits) * k >> 4) << at
                          for at, bits in ((11, 31), (5, 63), (0, 31))) for a, b, k in mixes]
    colors += [words[0] if words[0] >> 15 else color for color in shots["fixed"]]
    runs = base64.b64decode(shots["pages"]["home"])
    pixels = [colors[index] for length, index in zip(runs[::2], runs[1::2]) for _ in range(length)]
    image = Image.new("RGB", (width, height))
    image.putdata([(round((w >> 11) * 255 / 31), round((w >> 5 & 63) * 255 / 63), round((w & 31) * 255 / 31)) for w in pixels])
    image.resize((width * 5, height * 5), Image.Resampling.NEAREST).save(out / "first-look.png", optimize=True)


def main(out):
    if out.exists():
        shutil.rmtree(out)
    (out / "app").mkdir(parents=True)
    shutil.copy(ROOT / "BaoForge.html", out / "app/index.html")
    for name in ("style.css", "site.js", "radio.woff"):
        shutil.copy(HERE / name, out / name)
    shutil.copytree(ROOT / "docs/screenshots", out / "screenshots", ignore=lambda _, names: [n for n in names if n.endswith(".gif")])

    all_looks = looks(text(ROOT / "src/page.html"))
    first = next(look for look in all_looks if look["id"] == FIRST_LOOK)
    for radio, (folder, _, _) in RADIOS.items():
        shots = json.loads(text(ROOT / "radios" / folder / "ui_shots.json"))
        small = {key: {**shot, "pages": {page: shot["pages"][page] for page in PAGES}} for key, shot in shots.items()}
        (out / f"looks-{radio}.json").write_text(json.dumps(small, separators=(",", ":")), encoding="utf-8")
        if radio == "ar5rm":
            picture(out, first, shots[FIRST_LOOK])

    app_list, app_count = apps()
    art_list, art_count = art(out)
    latest = json.loads(text(ROOT / "latest.json"))
    day = datetime.date.fromisoformat(latest["date"])
    fill = {
        "LOOKS": json.dumps({"first": FIRST_LOOK, "looks": all_looks}, separators=(",", ":")).replace("</", "<\\/"),
        "LOOK_COUNT": len(all_looks), "APPS": app_list, "AR5RM_APPS": app_count["ar5rm"], "UV21R_APPS": app_count["uv21r"],
        "ART": art_list, "ART_COUNT": art_count, "VERSION": latest["version"], "DATE": f"{day:%B} {day.day}, {day.year}",
        "SIZE": f"{latest['size'] / 1e6:.0f} MB",
    }
    page = text(HERE / "index.html")
    for name, value in fill.items():
        assert f"{{{{{name}}}}}" in page, name
        page = page.replace(f"{{{{{name}}}}}", str(value))
    assert "{{" not in page.split("<script")[0], "Something wasn't filled in"
    (out / "index.html").write_text(page, encoding="utf-8", newline="\n")
    print(f"{out}: {len(all_looks)} looks, {art_count} animations, BaoForge {latest['version']}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "_site")
