"""Build the CPS: one offline HTML file for every radio.

  python build.py
  python build.py --release "What's new, in a sentence"      also write latest.json, which tells people's copies about it

src/ is the CPS itself. radios/<radio>/ holds what comes from that radio's own project (firmware, apps and pictures of
its screens; see sync.py) and its startup art. radios/yp07/ and radios/uv25/ have only firmware, and the UV-25 four apps: the rest is the AR-5RM's. The page carries all sets and shows the one for the chosen radio.
"""
import base64
import datetime
import hashlib
import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC, RADIOS = ROOT / "src", ROOT / "radios"
PAGE = ROOT / "BaoForge.html"
MODULES = {"__CPS_RADIOS__": "cps_radios.js", "__CPS_FLASH__": "cps_flash.js", "__CPS_PRO__": "cps_pro.js", "__CPS_BEOWULF__": "cps_beowulf.js", "__CPS_APPS__": "cps_apps.js", "__CPS_FACTORY__": "cps_factory.js",
           "__CPS_UPDATES__": "cps_updates.js", "__CPS_SELF__": "cps_self.js", "__CPS_ANIM__": "cps_anim.js"}
# Radios that run the AR-5RM's firmware in their own build: the folder, the name, and what the lists say about it.
BUILDS = {"yp07": ("yp07", "AR-5RM Radio Mod for YP07 (test)", "the YP07 test firmware", "for radios that show 5RHNRFB-YP07"),
          "uv25mod": ("uv25", "AR-5RM Radio Mod for UV-25 (test)", "the UV-25 test firmware", "for the UV-25")}
TRIED = {"uv25mod": "So far it has run on one real UV-25"}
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


def scoped(code):
    """A JavaScript module as the inside of a function that returns what the module exports."""
    gives = re.findall(r"^export (?:async )?(?:class|const|function) (\w+)", code, re.M)
    return re.sub(r"^export ", "", code, flags=re.M) + f"return {{ {', '.join(gives)} }};"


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


def build():
    folders = {"ar5rm": RADIOS / "ar-5rm", "uv21r": RADIOS / "uv-21r"}
    radios = {name: json.loads(text(folder / "radio.json")) for name, folder in folders.items()}
    builds = {name: json.loads(text(RADIOS / folder / "radio.json")) for name, (folder, *_) in BUILDS.items()}
    page = text(SRC / "page.html")

    def put(marker, value, count=1):
        nonlocal page
        assert page.count(marker) == count, (marker, page.count(marker))
        page = page.replace(marker, value)

    def for_each(marker, value, **more):
        """{ ar5rm: value, uv21r: value }, each as JSON in a string unless it is a string already."""
        made = {name: value(name) for name in folders} | more
        put(f"/* {marker} */", ", ".join(f"{name}: {json.dumps(v) if isinstance(v, str) else js_string(v)}" for name, v in made.items()))

    for marker, name in MODULES.items():
        code = text(SRC / name)
        # The page is one <script>, and the tests cut it at the wiring line.
        for reserved in ("</script", "<!--", "/* ---------- wiring"):
            assert reserved not in code.lower(), f"{name} must not contain {reserved}"
        put(f"/* {marker} */", code)

    put("/* __BEOWULF_RADIO__ */", scoped(text(SRC / "vendor/beowulf-radio.js")))

    version = json.loads(text(ROOT / "desktop/package.json"))["version"]
    put("__CPS_VERSION__", version)

    page = page.replace('url("__SKULL__")', "none").replace("__CSV__", '""').replace("__SECTIONS__", "[]")
    page = page.replace("__DCS__", json.dumps(json.loads(text(SRC / "dcs.json"))))

    # Apps: every package of each radio, its standard nine first.
    def packages(name):
        order = radios[name]["apps"]
        return sorted((folders[name] / "apps").glob("*.app"), key=lambda f: (order.index(f.stem) if f.stem in order else len(order), f.stem))

    for_each("__APP_CATALOG__", lambda name: [b64(f) for f in packages(name)], uv25mod=[b64(f) for f in sorted((RADIOS / "uv25/apps").glob("*.app"))])

    # Firmware: each radio's newest, and its UIs. The UV-21R's can also be downloaded, to save as a file.
    baseline, release = radios["ar5rm"]["baseline"], radios["uv21r"]["release"]
    mod = f"UV-21R Radio Mod {release['version']}"
    newest = {"ar5rm": (folders["ar5rm"] / "firmware" / baseline["file"], baseline["name"], "AR-5RM baseline"),
              "uv21r": (folders["uv21r"] / "firmware" / release["file"], mod, mod)}
    # The AR-5RM's UIs in the other builds. Reticle is the one called "current".
    build_files, build_newest = {}, {}
    for name, info in builds.items():
        folder = RADIOS / BUILDS[name][0] / "firmware"
        files = build_files[name] = {ui["id"]: folder / info["ui_firmware"].format({"current": "reticle"}.get(ui["id"], ui["id"]).upper()) for ui in radios["ar5rm"]["uis"]}
        build_newest[name] = folder / info["release"]["file"]
        assert build_newest[name] == files["current"] and len({sha(f) for f in files.values()}) == len(files)
    versions = {"ar5rm": baseline["version"], "uv21r": release["version"].removeprefix("v")}
    for_each("__BUNDLED_FIRMWARE__", lambda name: {"name": newest[name][1], "title": newest[name][2], "version": versions[name], "sha256": sha(newest[name][0]), "b64": b64(newest[name][0])},
             **{name: {"name": BUILDS[name][1], "title": BUILDS[name][1], "version": info["release"]["version"], "sha256": sha(build_newest[name]), "b64": b64(build_newest[name])}
                for name, info in builds.items()})

    def ui_file(name, ui):
        return folders[name] / "firmware" / radios[name]["ui_firmware"].format(ui["id"].upper())

    def ui_choices(name):
        shots = json.loads(text(folders[name] / "ui_shots.json"))
        return [{**ui, "shots": shots[ui["id"]], "sha256": sha(ui_file(name, ui)), "b64": b64(ui_file(name, ui))} for ui in radios[name]["uis"]]

    for_each("__UI_CHOICES__", ui_choices, **{name: {ui: {"sha256": sha(f), "b64": b64(f)} for ui, f in files.items()} for name, files in build_files.items()})
    for_each("__UI_KEYS__", lambda name: radios[name]["ui_keys"])
    released = newest["uv21r"][0]
    known = {sha(released): mod} | {sha(ui_file("uv21r", ui)): f"{mod} with the {ui['name']} UI" for ui in radios["uv21r"]["uis"]}
    put("  /* __UV21R_KNOWN__ */\n", "".join(f'  "{key}": ["uv21r", {json.dumps(name)}],\n' for key, name in (known | radios["uv21r"]["old_firmware"]).items()))
    known = {sha(ui_file("ar5rm", ui)): f"the AR-5RM NRF baseline with the {ui['name']} UI" for ui in radios["ar5rm"]["uis"]}
    put("  /* __AR5RM_UIS__ */\n", "".join(f'  "{key}": ["ar5rm", {json.dumps(name)}],\n' for key, name in (known | radios["ar5rm"]["old_firmware"]).items()))
    for name, info in builds.items():
        folder, title, short, fits = BUILDS[name]
        release_, newest_ = info["release"], build_newest[name]
        put(f"  /* __{folder.upper()}_KNOWN__ */\n", "".join(f'  "{sha(build_files[name][ui["id"]])}": ["{name}", {json.dumps(f"{short} with the {ui['name']} UI")}],\n' for ui in radios["ar5rm"]["uis"])
            + "".join(f'  "{key}": ["{name}", {json.dumps(label)}],\n' for key, label in info.get("old_firmware", {}).items()))
        put(f"  /* __{folder.upper()}_FIRMWARE__ */\n", "  " + json.dumps({
            "id": name, "name": title, "by": "Pyrodrifter", "date": release_["date"],
            "about": f"The AR-5RM firmware with its 30 UIs, {fits}. {TRIED.get(name, 'Not tried on a real radio yet')}.", "file": release_["file"],
            "size": newest_.stat().st_size, "sha": sha(newest_), "repo": release_["repo"], "commit": release_["commit"],
            "path": f"{release_['folder']}/{release_['file']}"}) + ",\n")
    put("  /* __UV21R_FIRMWARE__ */\n", "  " + json.dumps({
        "id": "uv21r", "name": mod, "by": "Pyrodrifter", "date": release["date"],
        "about": "For the NRF board only. Its apps are included in this CPS.", "file": release["file"], "size": released.stat().st_size,
        "sha": sha(released), "repo": release["repo"], "commit": release["commit"], "path": f"firmware/{release['file']}"}) + ",\n")
    put("/* __ORBIT_LIBRARY__ */", f"/*\n{text(SRC / 'vendor/satellite-LICENSE.md')}\n*/\n{text(SRC / 'vendor/satellite-5.0.0.min.js')}")

    # Startup pictures and animations made for each radio, and the tones that go with them.
    titles = json.loads(text(SRC / "startup_art.json"))
    for_each("__READY_ART__", lambda name: {group: [[item, title, b64(folders[name] / "art" / group / f"{item}.{kind}")] for item, title in titles[group].items()]
                                            for group, kind in (("pictures", "png"), ("animations", "gif"))})
    tones = {name: startup_tones(folder / "art")[0] for name, folder in folders.items()}
    for made in tones.values():
        assert sorted(made) == sorted([*titles["pictures"], *titles["animations"]])
    put("<!-- __ART_TUNE_OPTIONS__ -->", "".join(f'        <optgroup label="Made for the startup {group}">' + "".join(
        f'<option value="{name}">{title}</option>' for name, title in titles[group].items()) + "</optgroup>\n" for group in ("animations", "pictures")))
    put("/* __ART_TUNES__ */", ", ".join(f'"{name}": "{tune}"' for name, tune in tones["ar5rm"].items()))
    put("/* __UV21R_ART_TUNES__ */", ", ".join(f'"{name}": "{tune}"' for name, tune in tones["uv21r"].items() if tune != tones["ar5rm"][name]))

    PAGE.write_text(page, encoding="utf-8", newline="\n")
    print(f"{PAGE.name}: {PAGE.stat().st_size:,} bytes, " + ", ".join(f"{len(packages(name))} {radio['name']} apps and {len(radio['uis'])} UIs" for name, radio in radios.items()))


def release(notes):
    """Say in latest.json that the page just built is the newest version. It counts once its tag, like v0.3.0, is on GitHub."""
    version = json.loads(text(ROOT / "desktop/package.json"))["version"]
    assert len(notes) <= 400, "The notes can have 400 characters"
    # "app": the oldest Windows app that can run this page. Raise it when desktop/ has to change with the page.
    latest = {"format": "baoforge-latest-v1", "version": version, "date": datetime.date.today().isoformat(), "notes": notes,
              "size": PAGE.stat().st_size, "sha256": sha(PAGE), "app": "0.3.0"}
    (ROOT / "latest.json").write_text(json.dumps(latest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(f"latest.json: {version}. Commit it with BaoForge.html, tag that commit v{version}, and push the tag first.")


if __name__ == "__main__":
    build()
    if sys.argv[1:2] == ["--release"]:
        release(sys.argv[2])
