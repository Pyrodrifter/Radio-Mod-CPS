<div align="center">

<img src="docs/screenshots/banner.gif" alt="BaoForge: one CPS, every radio. Channels, looks, apps and flashing, with radio screens changing style">

**The PC program for Baofeng radios with custom firmware: one file, no install, works offline**

[![Get BaoForge](https://img.shields.io/badge/GET_BAOFORGE-46dcc4?style=for-the-badge)](BaoForge.html) [![Radios](https://img.shields.io/badge/RADIOS-20262b?style=for-the-badge)](#radios) [![Windows app](https://img.shields.io/badge/WINDOWS_APP-20262b?style=for-the-badge)](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest) [![Build it](https://img.shields.io/badge/BUILD_IT-20262b?style=for-the-badge)](#build-it)

<table>
<tr>
<td align="center" width="25%"><h3>Program</h3><sub>Channels, settings, side keys, startup tones and CHIRP CSV files</sub></td>
<td align="center" width="25%"><h3>Style</h3><sub>30 UIs with four color schemes each, startup pictures and animations</sub></td>
<td align="center" width="25%"><h3>Flash</h3><sub>Firmware and apps, straight from the page</sub></td>
<td align="center" width="25%"><h3>Back up</h3><sub>Channels and calibration, even from factory firmware</sub></td>
</tr>
</table>

<img src="docs/screenshots/both-radios.png" width="860" alt="BaoForge set to an AR-5RM and to a UV-21R, each with its own screens and startup pictures">

</div>

## Get it

1. Open [BaoForge.html](BaoForge.html) and select **Download raw file** at the top right.
2. Open the file in Chrome or Edge. Other browsers can't reach the cable.
3. Choose your radio. BaoForge then shows its own pages, apps, UIs and startup art.

**Rather have a Windows app?** Download the ZIP from the [newest release](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest), extract all of it and start `BaoForge.exe`.

**New to this?** Follow the install steps for your radio: [AR-5RM](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod#install) ·
[UV-21R](https://github.com/Pyrodrifter/UV-21R-Radio-Mod#install).

**It can keep itself up to date.** Switch that on under **Updates**. The [Windows app](desktop/README.md) then installs new
versions by itself, and a browser offers them to save.

> [!WARNING]
> **Flashing can't be undone.** No copy of the factory firmware has been published, and the backup doesn't include it.

## Radios

| Radio or firmware | What the CPS does |
|---|---|
| [AR-5RM](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod) | Everything |
| [UV-21R, NRF board](https://github.com/Pyrodrifter/UV-21R-Radio-Mod) | Everything, with its own 21 apps |
| [AR-5RM and others that show `5RHNRFB-YP07`](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/yp07/YP07%20Firmware) | Everything but two apps. **Test version, not tried on a real radio yet** |
| [UV-5RM](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod), [PLUS](https://github.com/jakegarrett13-afk/UV-5RM-PLUS-Radio-Mod), [UV-25](https://github.com/jakegarrett13-afk/UV-25-Radio-Mod) | Channels, bands, settings, keys, startup picture and tone, messages, apps, firmware |
| [Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM), [Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) | Most of the same |
| [UV-5RH PRO](https://github.com/jakegarrett13-afk/UV-5RH-PRO-RADIO-MOD), [UV-5R Mini](https://github.com/jakegarrett13-afk/UV-5R_MINI_RADIO_MOD) | Channels, bands and messages |

**Tried on real radios:** reading and installing apps on an AR-5RM, and flashing and programming a UV-21R that already
ran custom firmware. Everything else, the factory backup included, has only been tested against simulated radios. Read
the radio and save a backup first.

## Build it

<details>
<summary><b>Building, testing and releasing</b></summary>
<br>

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
puts the built file in them. A new UV-21R release also needs its version and commit in `radios/uv-21r/radio.json`, and an AR-5RM release its version in `radios/ar-5rm/radio.json`.

The file format of the animations is in [STARTUP_ANIMATION.md](docs/STARTUP_ANIMATION.md).

The radio projects keep a copy under the names `AR-5RM_CPS.html` and `UV-21R_CPS.html`. It's the same file, and the name
decides which radio it starts on.

</details>

## Credits and license

GPL-3.0, see [LICENSE](LICENSE). It started in the AR-5RM fork of
[UV-5RM Radio Mod](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod) by jakegarrett13-afk. 13 themes are adapted from
[Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM) by bryceroyal, and app slots and settings follow
[Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) by polystirenman. Pass prediction uses satellite.js
([MIT license](src/vendor/satellite-LICENSE.md)).
