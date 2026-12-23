<div align="center">

# BaoForge

**The PC program for Baofeng radios with custom firmware: one file, no install, works offline**

[![Get BaoForge](https://img.shields.io/badge/GET_BAOFORGE-ffb020?style=for-the-badge)](BaoForge.html) [![Radios](https://img.shields.io/badge/RADIOS-20262b?style=for-the-badge)](#radios) [![Build it](https://img.shields.io/badge/BUILD_IT-20262b?style=for-the-badge)](#build-it)

<img src="docs/screenshots/both-radios.png" alt="BaoForge set to an AR-5RM and to a UV-21R, each with its own screens and startup pictures">

</div>

- **Program the radio:** channels, settings, side keys, startup tone, and CHIRP CSV files.
- **Make it yours:** 30 UIs with four color schemes each, startup pictures and animations.
- **Flash it:** firmware and apps, straight from the page.
- **Back it up first:** save the channels and calibration of a radio that still has factory firmware.

## Get it

1. Open [BaoForge.html](BaoForge.html).
2. Select **Download raw file** at the top right.
3. Open the file in Chrome or Edge. Other browsers can't reach the cable.

**One file for every radio.** Choose yours the first time, and BaoForge shows its pages, apps, UIs, startup pictures and
animations. There's also a [Windows app](desktop/README.md).

**It can keep itself up to date.** Switch it on under **Updates**. The Windows app then installs new versions by itself. A
browser can't replace the file you opened, so there BaoForge offers the new one to save. It's off until you switch it on.

The radio projects have a copy under the name they've always used, with the steps for flashing:
[AR-5RM](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod#install) ·
[UV-21R](https://github.com/Pyrodrifter/UV-21R-Radio-Mod#install). It's the same file. Named `UV-21R_CPS.html`, it
starts set to that radio.

> [!WARNING]
> **Flashing can't be undone.** No copy of the factory firmware has been published, and the backup doesn't include it.

## Radios

| Radio or firmware | What the CPS does |
|---|---|
| [AR-5RM](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod) | Everything |
| [UV-21R, NRF board](https://github.com/Pyrodrifter/UV-21R-Radio-Mod) | Everything, with its own 18 apps |
| [UV-5RM](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod), [PLUS](https://github.com/jakegarrett13-afk/UV-5RM-PLUS-Radio-Mod), [UV-25](https://github.com/jakegarrett13-afk/UV-25-Radio-Mod) | Channels, bands, settings, keys, startup picture and tone, messages, apps, firmware |
| [Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM), [Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) | Most of the same |
| [UV-5RH PRO](https://github.com/jakegarrett13-afk/UV-5RH-PRO-RADIO-MOD), [UV-5R Mini](https://github.com/jakegarrett13-afk/UV-5R_MINI_RADIO_MOD) | Channels, bands and messages |

**What has been tried on real radios:** reading and installing apps on an AR-5RM; and flashing and programming a
UV-21R that already ran custom firmware. Everything else, the factory backup and the UV-21R's messages, scan lists,
passes and pictures included, has only been tested against simulated radios. Read the radio and save a backup first.

## Build it

You need Python 3, and Node.js for the tests.

```
python build.py
node --test tests/cps_tests.js tests/cps_modules_tests.js tests/cps_radios_tests.js tests/cps_factory_tests.js tests/uv21r_tests.js tests/self_tests.js
```

`build.py` makes `BaoForge.html`.

**To release a version:** raise the version in `desktop/package.json` and its lock file, run
`python build.py --release "What's new"`, commit, tag the commit like `v0.3.0`, and push the tag before `main`. Copies with
automatic updates on find it through `latest.json`.

| Folder | What's in it |
|---|---|
| `src` | The CPS itself |
| `radios` | For each radio: its firmware, apps and screenshots, and its startup art with the scripts that draw it |
| `tests` | Tests with simulated radios |
| `desktop` | The Windows app |

`sync.py` keeps the three projects in step. `pull` brings in new firmware and apps from the radio projects, and `push`
puts the built file in them. A new UV-21R release also needs its version and commit in `radios/uv-21r/radio.json`.

The file format of the animations is in [STARTUP_ANIMATION.md](docs/STARTUP_ANIMATION.md).

## Credits and license

GPL-3.0, see [LICENSE](LICENSE). It started in the AR-5RM fork of
[UV-5RM Radio Mod](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod) by jakegarrett13-afk. 13 themes are adapted from
[Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM) by bryceroyal, and app slots and settings follow
[Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) by polystirenman. Pass prediction uses satellite.js
([MIT license](src/vendor/satellite-LICENSE.md)).
