<div align="center">

<img src="docs/screenshots/banner.gif" alt="BaoForge: one CPS, every radio. Channels, looks, apps and flashing, with radio screens changing style">

**One program for Baofeng radios with custom firmware. Free, open source and works offline.**

[![Download BaoForge](https://img.shields.io/badge/DOWNLOAD_BAOFORGE-46dcc4?style=for-the-badge)](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest/download/BaoForge.html) [![Windows app](https://img.shields.io/badge/WINDOWS_APP-20262b?style=for-the-badge)](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest) [![Set up your radio](https://img.shields.io/badge/SET_UP_YOUR_RADIO-20262b?style=for-the-badge)](#set-up-your-radio) [![Radios](https://img.shields.io/badge/RADIOS-20262b?style=for-the-badge)](#radios) [![Guide](https://img.shields.io/badge/GUIDE-20262b?style=for-the-badge)](docs/GUIDE.md)

<table>
<tr>
<td align="center" width="25%"><h3>Program</h3><sub>Channels, settings, side keys, startup tones and CHIRP CSV files</sub></td>
<td align="center" width="25%"><h3>Style</h3><sub>30 UIs with four color schemes each, startup pictures and animations</sub></td>
<td align="center" width="25%"><h3>Flash</h3><sub>Firmware, apps and games, all included</sub></td>
<td align="center" width="25%"><h3>Back up</h3><sub>Channels and calibration, even from factory firmware</sub></td>
</tr>
</table>

<img src="docs/screenshots/both-radios.png" width="900" alt="BaoForge set to an AR-5RM and to a UV-21R, each with its own screens">

<sub>The same program set to an AR-5RM and to a UV-21R</sub>

</div>

## Get BaoForge

There is one BaoForge for every radio. Choose how you want to run it:

| | How to start it |
|---|---|
| **In a browser** | [Download BaoForge.html](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest/download/BaoForge.html) and open it in **Chrome** or **Edge**. Other browsers can't reach the cable |
| **Windows app** | Download the ZIP from the [newest release](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest), extract all of it and start `BaoForge.exe`. It isn't signed, so Windows may warn you the first time |

Both do the same things and include the firmware, apps and startup art. You also need a Baofeng programming cable.

## Set up your radio

> [!WARNING]
> **Flashing can't be undone.** There is no known way back to the factory firmware, and the backup doesn't include it. A bad
> flash can brick the radio.

### 1. Check which radio you have

Radios that look the same can have different chips. Turn the radio off, then hold **8** while turning it on, and read the
screen. Turn it off again without pressing anything else.

| The screen says | Choose this in BaoForge |
|---|---|
| `5RHNRF`, on an AR-5RM | **AR-5RM** |
| `5RHNRF`, on a UV-5RM PLUS | **UV-5RM PLUS** |
| `5RHNRFB-YP07` | **UV-5RM**, or **AR-5RM YP07 (test)** to be one of the first to try that version |
| `UV21NRF`, on a board marked `BF_UV21_HD_V1.1` | **UV-21R NRF** |
| `UV25NRF` | **UV-25**, or **UV-25 with 30 UIs (test)** to be one of the first to try that version |
| Anything else | Don't flash it |

<details>
<summary><b>More about each one</b></summary>
<br>

- **AR-5RM:** v0.21 and v0.22 have been tested. A user reports that v0.17 works too.
- **AR-5RM YP07 (test):** the AR-5RM firmware for the other radio chip. It has only run in a simulator, so **nobody has tried it
  on a real radio yet**. Coming from Kestrel? Empty its app slots 10 to 16 first. [Read more](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/YP07%20Firmware).
- **UV-25 with 30 UIs (test):** the AR-5RM firmware for the UV-25. It has only run in a simulator, so **nobody has tried it on
  a real radio yet**. [Read more](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/UV-25%20Firmware).
- **UV-21R:** this name is sold with different boards inside. Only the one marked `BF_UV21_HD_V1.1` fits, with factory
  firmware `UV21NRF`. It has been tested on one radio, with `v0.07`.
- **UV-5RM, PLUS and UV-25:** their firmware comes from [jakegarrett13-afk](https://github.com/jakegarrett13-afk). Yetifeng5RM
  and Kestrel also run on a UV-5RM.

</details>

### 2. Back it up

1. Plug in the cable and turn the radio on normally.
2. Open BaoForge and choose your radio at the top.
3. Open **Firmware** and select **Back up factory radio**. It saves the channels, settings and calibration to a file,
   and changes nothing on the radio.

Does it already run custom firmware? Use **Read radio** and **Save CSV** on the **Channels** page instead. The factory backup
isn't offered for every radio.

<div align="center">
<img src="docs/screenshots/setup.png" width="760" alt="The Firmware page with the four first-time steps">
</div>

### 3. Choose the firmware

On the AR-5RM, YP07 and UV-21R, select **Use this UI** under the look you like. You can change it later. On other radios, select
**Use** next to the firmware.

### 4. Put the radio in flash mode

Keep the cable plugged in.

| Radio | How |
|---|---|
| **AR-5RM, YP07, UV-5RM, PLUS** | Turn it off. Hold **both small side buttons next to PTT**, not PTT itself, and turn it on. Keep holding until the screen is black |
| **UV-21R** | Take the battery out for 10 seconds and put it back. Hold **both side keys below PTT** and turn it on. The screen stays dark and the light comes on |
| **UV-25** | Turn it off. Hold **both side buttons below PTT** and turn it on. Keep holding until the screen is black |

### 5. Flash it

Tick the box, select **Flash firmware** and choose the cable's port. It takes about a minute. **Don't touch the radio or the
cable until it's done.** If it stops partway, repeat steps 4 and 5.

<div align="center">
<img src="docs/screenshots/flash.png" width="760" alt="The Firmware page with a file chosen and the flashing steps">
</div>

### 6. Add the apps

Flashing doesn't put any apps on the radio. When it shows its normal screen, open **Apps** and select **Read slots**. Choose an app for each slot, or **Standard nine** on an AR-5RM,
YP07 or UV-21R, then select **Write apps**. For other radios, open the `.app` files from their own project.

<div align="center">
<img src="docs/screenshots/apps.png" width="760" alt="Choosing an app for each of the nine slots">
</div>

### 7. Before you transmit

- **Fit an antenna or a dummy load.** On a UV-21R, also unplug the cable first.
- **Turn transmit on:** on the AR-5RM, YP07 and UV-21R it starts switched off. Set `TXINH` to `OFF` in the **SETTINGS** app.
- **You're responsible for what you transmit.** Most frequencies need a license.

**Updating later:** repeat steps 3 to 5. Your channels, settings and apps stay on the radio.

## Everyday use

1. Turn the radio on to its normal screen and plug in the cable.
2. Choose your radio at the top, then select **Read radio** and the cable's port.
3. Make your changes and write them. BaoForge saves a backup first and checks what it wrote.

The **[guide](docs/GUIDE.md)** explains every page.

## If something goes wrong

| Problem | Try this |
|---|---|
| BaoForge finds no radio | Turn the radio on to its normal screen, push the plug in fully, and close other programs that use the port |
| No port is listed | Use Chrome, Edge or the Windows app, and check that the cable's driver is installed |
| Flashing doesn't start | The screen must be black. Repeat step 4, and hold both buttons before you turn the radio on |
| Flashing stopped partway | The radio is still in flash mode. Flash it again |
| The factory backup fails | Use the command-line tool for the [AR-5RM](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/blob/ar-5rm-nrf/docs/INSTALL.md#with-the-command-line) or [UV-21R](https://github.com/Pyrodrifter/UV-21R-Radio-Mod/blob/main/docs/INSTALL.md#back-up-a-factory-radio) |
| The screen stays blank after flashing | It may be the wrong firmware for that radio. Check the ID in step 1, then flash the right one |
| `TX PROHIBITED` when you press PTT | Set `TXINH` to `OFF` in SETTINGS. If it still says so, that frequency is receive only, the battery is low, or the radio has no factory power calibration for it |

## Radios

| Radio or firmware | What BaoForge does |
|---|---|
| [AR-5RM](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod) | Everything, with 39 apps |
| [UV-21R, NRF board](https://github.com/Pyrodrifter/UV-21R-Radio-Mod) | Everything, with its own 21 apps |
| [AR-5RM YP07](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/YP07%20Firmware) | Everything, with 37 apps. **Test version, not tried on a real radio yet** |
| [UV-25 with 30 UIs](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/UV-25%20Firmware) | Everything, with 39 apps. **Test version, not tried on a real radio yet** |
| [UV-5RM](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod), [PLUS](https://github.com/jakegarrett13-afk/UV-5RM-PLUS-Radio-Mod), [UV-25](https://github.com/jakegarrett13-afk/UV-25-Radio-Mod) | Channels, bands, settings, keys, startup picture and tone, messages, apps, firmware |
| [Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM), [Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) | Most of the same |
| [UV-5RH PRO](https://github.com/jakegarrett13-afk/UV-5RH-PRO-RADIO-MOD), [UV-5R Mini](https://github.com/jakegarrett13-afk/UV-5R_MINI_RADIO_MOD) | Channels, bands and messages |

**Tried on real radios:** reading and installing apps on an AR-5RM, and flashing and programming a UV-21R that already
ran custom firmware. Everything else, the factory backup included, has only been tested against simulated radios. Read
the radio and save a backup first.

## Updates

BaoForge can keep itself up to date. Switch that on under **Updates**. The [Windows app](desktop/README.md) then installs new
versions by itself, and a browser offers them to save.

**Still have `AR-5RM_CPS.html` or `UV-21R_CPS.html`?** They were copies of BaoForge under older names. Download BaoForge once and
use that for all your radios. Your channel files and backups work in it.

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
automatic updates on find it through `latest.json`. Attach `BaoForge.html` to the release under that exact name, because the
download links here use it.

| Folder | What's in it |
|---|---|
| `src` | The program itself |
| `radios` | For each radio: its firmware, apps and screenshots, and its startup art with the scripts that draw it |
| `tests` | Tests with simulated radios |
| `desktop` | The Windows app |
| `docs` | The guide and its pictures |
| `site` | The [website](https://pyrodrifter.github.io/Radio-Mod-CPS/). GitHub builds it with `site/make_site.py` after every push to `main` |

`sync.py` brings in new firmware and apps from the radio projects. A new UV-21R release also needs its version and commit in
`radios/uv-21r/radio.json`, and an AR-5RM release its version in `radios/ar-5rm/radio.json`.

The file format of the animations is in [STARTUP_ANIMATION.md](docs/STARTUP_ANIMATION.md).

</details>

## Credits and license

GPL-3.0, see [LICENSE](LICENSE). It started in the AR-5RM fork of
[UV-5RM Radio Mod](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod) by jakegarrett13-afk. 13 themes are adapted from
[Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM) by bryceroyal, and app slots and settings follow
[Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) by polystirenman. Pass prediction uses satellite.js
([MIT license](src/vendor/satellite-LICENSE.md)).

Provided as is, with no warranty. Not affiliated with Baofeng.
