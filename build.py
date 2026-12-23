"""Build the CPS pages: one offline HTML file for each radio, from the same source.

  python build.py

src/ is the CPS itself. radios/<radio>/ holds what comes from that radio's own project (firmware, apps and pictures of
its screens; see sync.py) and its startup art. Both pages work with every radio and carry the apps for both. A page
starts set to its own radio, and has that radio's UIs and startup art.
"""
import base64
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC, RADIOS = ROOT / "src", ROOT / "radios"
MODULES = {"__CPS_RADIOS__": "cps_radios.js", "__CPS_APPS__": "cps_apps.js", "__CPS_FACTORY__": "cps_factory.js",
           "__CPS_UPDATES__": "cps_updates.js", "__CPS_ANIM__": "cps_anim.js"}
sys.dont_write_bytecode = True


def text(path):
    return path.read_text(encoding="utf-8")


def b64(path):
    return base64.b64encode(path.read_bytes()).decode("ascii")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def js_string(value):
    """JSON inside a JavaScript string, which the page parses only when it is needed."""
    return json.dumps(json.dumps(value))


def startup_tones(folder):
    sys.path.insert(0, str(folder))
    try:
        spec = importlib.util.spec_from_file_location(f"tones_{folder.parent.name.replace('-', '_')}", folder / "startup_tones.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module.tones(), module.MORSE_NAME
    finally:
        sys.path.remove(str(folder))
        for name in ("pixel", "make_animations", "make_pictures", "pixel_pictures"):
            sys.modules.pop(name, None)            # each radio's art folder has its own


def build(folder):
    radio, art = json.loads(text(folder / "radio.json")), folder / "art"
    ar5rm, uv21r = (json.loads(text(RADIOS / name / "radio.json")) for name in ("ar-5rm", "uv-21r"))
    page = text(SRC / "page.html")

    def put(marker, value, count=1):
        nonlocal page
        assert page.count(marker) == count, (marker, page.count(marker))
        page = page.replace(marker, value)

    for marker, name in MODULES.items():
        code = text(SRC / name)
        # The page is one <script>, and the tests cut it at the wiring line.
        for reserved in ("</script", "<!--", "/* ---------- wiring"):
            assert reserved not in code.lower(), f"{name} must not contain {reserved}"
        put(f"/* {marker} */", code)

    put('"__EDITION__"', json.dumps(radio["id"]))
    put("<title>Radio Mod CPS__EDITION_TITLE__</title>", f"<title>{radio['title']}</title>")
    put("__EDITION_NAME__", radio["name"], 2)
    put("__UI_KEYS__", radio["ui_keys"])
    page = page.replace('url("__SKULL__")', "none").replace("__CSV__", '""').replace("__SECTIONS__", "[]")
    page = page.replace("__DCS__", json.dumps(json.loads(text(SRC / "dcs.json"))))

    # Apps: every AR-5RM package, its standard nine first, and the UV-21R's nine.
    apps, order = RADIOS / "ar-5rm" / "apps", ar5rm["apps"]
    packages = sorted(apps.glob("*.app"), key=lambda f: (order.index(f.stem) if f.stem in order else len(order), f.stem))
    page = page.replace('"__APP_CATALOG__"', js_string([b64(f) for f in packages]))
    for marker, name in [("__TEXT_APP__", "text"), ("__WATCH_APP__", "radio watch"), ("__SAT_RX_APP__", "satellite rx")]:
        page = page.replace(marker, b64(apps / f"{name}.app"))
    page = page.replace('"__UV21R_APPS__"', js_string([b64(RADIOS / "uv-21r" / "apps" / f"{name}.app") for name in uv21r["apps"]]))

    # Firmware: the AR-5RM baseline is inside, the UV-21R release is downloaded, and this radio's UIs are inside.
    baseline = RADIOS / "ar-5rm" / "firmware" / ar5rm["baseline"]["file"]
    page = page.replace('"__BASELINE_FIRMWARE__"', js_string({"name": ar5rm["baseline"]["name"], "sha256": sha(baseline), "b64": b64(baseline)}))
    release, firmware = uv21r["release"], RADIOS / "uv-21r" / "firmware"
    released = firmware / release["file"]
    known = {sha(released): f"UV-21R Radio Mod {release['version']}"}
    known |= {sha(firmware / uv21r["ui_firmware"].format(ui["id"].upper())): f"UV-21R Radio Mod {release['version']} with the {ui['name']} UI" for ui in uv21r["uis"]}
    put("  /* __UV21R_KNOWN__ */\n", "".join(f'  "{key}": ["uv21r", {json.dumps(name)}],\n' for key, name in (known | uv21r["old_firmware"]).items()))
    put("  /* __UV21R_FIRMWARE__ */\n", "  " + json.dumps({
        "id": "uv21r", "name": f"UV-21R Radio Mod {release['version']}", "by": "Pyrodrifter", "date": release["date"],
        "about": "For the NRF board only. Its apps are included in this CPS.", "file": release["file"], "size": released.stat().st_size,
        "sha": sha(released), "repo": release["repo"], "commit": release["commit"], "path": f"firmware/{release['file']}"}) + ",\n")
    shots, choices = json.loads(text(folder / "ui_shots.json")), []
    for ui in radio["uis"]:
        file = folder / "firmware" / radio["ui_firmware"].format(ui["id"].upper())
        choices.append({**ui, "shots": shots[ui["id"]], "sha256": sha(file), "b64": b64(file)})
    page = page.replace('"__UI_CHOICES__"', js_string(choices))
    put("/* __ORBIT_LIBRARY__ */", f"/*\n{text(SRC / 'vendor/satellite-LICENSE.md')}\n*/\n{text(SRC / 'vendor/satellite-5.0.0.min.js')}")

    # Startup pictures and animations made for this radio, and the tones that go with them.
    titles, (width, height) = json.loads(text(SRC / "startup_art.json")), radio["art_size"]
    for group, kind in [("pictures", "png"), ("animations", "gif")]:
        put(f"<!-- __READY_{group.upper()}__ -->", "".join(f'''
                <button type="button" data-ready="{name}"><img src="data:image/{kind};base64,{b64(art / group / f"{name}.{kind}")}" width="{width}" height="{height}" alt=""><span>{title}</span></button>'''
                                                           for name, title in titles[group].items()) + "\n              ")
    tones, morse = startup_tones(art)
    assert sorted(tones) == sorted([*titles["pictures"], *titles["animations"]])
    put("<!-- __ART_TUNE_OPTIONS__ -->", "".join(f'        <optgroup label="Made for the startup {group}">' + "".join(
        f'<option value="{name}">{title}{f" ({morse} in Morse code)" if name == "beacon" else ""}</option>' for name, title in titles[group].items()) + "</optgroup>\n"
        for group in ("animations", "pictures")))
    put("/* __ART_TUNES__ */", ", ".join(f'"{name}": "{tune}"' for name, tune in tones.items()))

    out = ROOT / radio["page"]
    out.write_text(page, encoding="utf-8", newline="\n")
    print(f"{out.name}: {out.stat().st_size:,} bytes, {len(packages)} AR-5RM apps, {len(uv21r['apps'])} UV-21R apps, {len(choices)} UIs")


if __name__ == "__main__":
    for name in ("ar-5rm", "uv-21r"):
        build(RADIOS / name)
