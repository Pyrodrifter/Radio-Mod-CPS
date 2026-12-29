<div align="center">

<img src="docs/screenshots/banner.gif" alt="BaoForge: one CPS, every radio. Channels, looks, apps and flashing, with radio screens changing style">

**One program for Baofeng radios with custom firmware. Free, open source and works offline.**

[![Open BaoForge](https://img.shields.io/badge/OPEN_BAOFORGE-46dcc4?style=for-the-badge)](https://pyrodrifter.github.io/Radio-Mod-CPS/app/) [![Download](https://img.shields.io/badge/DOWNLOAD-20262b?style=for-the-badge)](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest/download/BaoForge.html) [![Windows app](https://img.shields.io/badge/WINDOWS_APP-20262b?style=for-the-badge)](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest) [![Set up your radio](https://img.shields.io/badge/SET_UP_YOUR_RADIO-20262b?style=for-the-badge)](#set-up-your-radio) [![Radios](https://img.shields.io/badge/RADIOS-20262b?style=for-the-badge)](#radios) [![Guide](https://img.shields.io/badge/GUIDE-20262b?style=for-the-badge)](docs/GUIDE.md)

<table>
<tr>
<td align="center" width="25%"><h3>Program</h3><sub>Channels, settings, side keys, startup tones and CHIRP CSV files</sub></td>
<td align="center" width="25%"><h3>Style</h3><sub>30 UIs with four color schemes each, startup pictures and animations</sub></td>
<td align="center" width="25%"><h3>Flash</h3><sub>Custom firmware, factory firmware, apps and games</sub></td>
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
| **On the website** | [Open BaoForge](https://pyrodrifter.github.io/Radio-Mod-CPS/app/) in **Chrome** or **Edge**. Nothing to install, and always the newest version |
| **As a file** | [Download BaoForge.html](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest/download/BaoForge.html) and open it in **Chrome** or **Edge**. Works without internet |
| **Windows app** | Download the ZIP from the [newest release](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest), extract all of it and start `BaoForge.exe`. It isn't signed, so Windows may warn you the first time |

Other browsers can't reach the cable. All three include this project's firmware, apps and startup art. You also need a Baofeng
programming cable.

> [!NOTE]
> **For now, use the website to flash.** The steps below, factory firmware, Beowulf and the UV-25 with 30 UIs are newer than the
> download and the Windows app, which are still version 0.3.4. The next release brings them there too.

## Set up your radio

> [!WARNING]
> **Flash at your own risk.** The wrong firmware can stop a radio from working. For some radios the factory firmware has been
> published, so BaoForge can put it back. For the others there is no way back. The [table of radios](#radios) says which is which.

### 1. Check which radio you have

Radios that look the same can have different chips. Turn the radio off, then hold **8** while turning it on, and read the
screen. Turn it off again without pressing anything else.

BaoForge asks **Which radio do you have?** Choose the name on the radio and what the screen shows. It then offers only firmware
that fits, or says why your radio can't be flashed. These are the ones it can flash:

| The screen says | Choose this in BaoForge |
|---|---|
| `5RHNRF`, on an AR-5RM | **AR-5RM** |
| `5RHNRF`, on a UV-5RM PLUS | **UV-5RM PLUS** |
| `5RHNRF`, on a UV-5RM or UV-5RH | **UV-5RM NRF (test)**, for Beowulf or the factory firmware |
| `5RHNRFB-YP07` | **UV-5RM**, or **AR-5RM YP07 (test)** to be one of the first to try that version |
| `UV21NRF`, on a board marked `BF_UV21_HD_V1.1` | **UV-21R NRF** |
| `UV25NRF` | **UV-25**, or **UV-25 with 30 UIs (test)** to be one of the first to try that version |
| `5RHBK`, on a UV-5RM or UV-5RH | **UV-5RM or UV-5RH BK (test)** |
| `5RHL`, on a GM-5RH | **GM-5RH (test)** |
| `NRF` or `NRFB`, on a BF-F8HP Pro | **BF-F8HP Pro NRF (test)** or **NRFB (test)** |
| `5RMINI NRFB` or `5MINI NRFB` | **UV-5R Mini**, if its menu also says firmware V0.05 and hardware V1.7 |
| Not needed: check the label | **UV-25 Plus (test)**, **UV-32 (test)** or **UV-5RH PRO** |
| Anything else | Don't flash it |

The classic UV-5R and UV-82 can't be flashed at all. Their chip was written once, in the factory.

<details>
<summary><b>More about each one</b></summary>
<br>

- **AR-5RM:** v0.21 and v0.22 have been tested. A user reports that v0.17 works too.
- **AR-5RM YP07 (test):** the AR-5RM firmware for the other radio chip. It has only run in a simulator, so **nobody has tried it
  on a real radio yet**. Coming from Kestrel? Empty its app slots 10 to 16 first. [Read more](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/YP07%20Firmware).
- **UV-25 with 30 UIs (test):** the AR-5RM firmware for the UV-25. So far it has run on **one real UV-25**. [Read more](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/UV-25%20Firmware).
- **UV-21R:** this name is sold with different boards inside. Only the one marked `BF_UV21_HD_V1.1` fits, with factory
  firmware `UV21NRF`. It has been tested on one radio, with `v0.07`.
- **UV-5RM, PLUS and UV-25:** their firmware comes from [jakegarrett13-afk](https://github.com/jakegarrett13-afk). Yetifeng5RM
  and Kestrel also run on a UV-5RM.
- **The other radios:** BaoForge flashes them, but it has only been tested against simulated ones. **Nobody has flashed a real
  one with it yet.** For their channels, use CHIRP or the firmware's own project.
- **UV-5RH PRO with Baofeng's firmware:** BaoForge moves it to the Radio Mod in four steps, and checks first that it is the
  kind that works: firmware `v1_0_09` with hardware `v1_0_0`. There is no way back.

</details>

### 2. Back it up

1. Plug in the cable and turn the radio on normally.
2. Open BaoForge, choose your radio and open **Firmware**.
3. In step 1 there, select **Back up factory radio**. It saves the channels, settings and calibration to a file,
   and changes nothing on the radio.

Does it already run custom firmware? Use **Read radio** and **Save CSV** on the **Channels** page instead. The factory backup
isn't offered for every radio.

<div align="center">
<img src="docs/screenshots/setup.png" width="760" alt="The Firmware page with your radio in step 1 and the firmware in step 2">
</div>

### 3. Choose the firmware

Step 2 shows what fits your radio:

- **Looks:** on the AR-5RM, YP07, UV-21R and UV-25 with 30 UIs. Select **Use this UI** under the one you like. You can change it later.
- **Other firmware:** from other projects. Select **Use**. Some can't be downloaded by BaoForge: get those with **Go to the download**,
  then select **Open the file**. A ZIP doesn't need to be unpacked. [Beowulf](docs/GUIDE.md#beowulf) is here too, and is installed a little differently.
- **Factory firmware:** puts back what the radio came with, where that has been published.

<div align="center">
<img src="docs/screenshots/factory.png" width="760" alt="Step 2 of the Firmware page with Looks, Other firmware and Factory firmware, showing Baofeng's own V0.22">
</div>

Then select **Continue to step 3**.

### 4. Put the radio in flash mode

Keep the cable plugged in. Step 3 on the page shows how for your radio. The most common ones:

| Radio | How |
|---|---|
| **AR-5RM, YP07, UV-5RM, PLUS** | Turn it off. Hold **both small side buttons next to PTT**, not PTT itself, and turn it on. Keep holding until the screen is black |
| **UV-21R** | Take the battery out for 10 seconds and put it back. Hold **both side keys below PTT** and turn it on. The screen stays dark and the light comes on |
| **UV-25** | Turn it off. Hold **both side buttons below PTT** and turn it on. Keep holding until the screen is black |
| **UV-32** | No keys. Turn it off, select **Flash firmware**, and then turn it on |

### 5. Flash it

Tick the box, select **Flash firmware** and choose the cable's port. It takes about a minute, or four on a UV-5R Mini. **Don't touch the radio or the
cable until it's done.** If it stops partway, repeat steps 4 and 5.

<div align="center">
<img src="docs/screenshots/flash.png" width="760" alt="The Firmware page with a file chosen and the flashing steps">
</div>

### 6. Add the apps

Flashing doesn't put any apps on the radio. When it shows its normal screen, open **Apps** and select **Read slots**. Choose an app for each slot, or **Standard nine** on an AR-5RM,
YP07, UV-21R or UV-25 with 30 UIs, then select **Write apps**. For other radios, open the `.app` files from their own project.

<div align="center">
<img src="docs/screenshots/apps.png" width="760" alt="Choosing an app for each of the nine slots">
</div>

### 7. Before you transmit

- **Fit an antenna or a dummy load.** On a UV-21R, also unplug the cable first.
- **Transmit is on from the first start** on the AR-5RM, YP07, UV-21R and UV-25 with 30 UIs. If PTT shows `TX PROHIBITED`, set `TXINH` to `OFF`
  in the **SETTINGS** app. It can still be on from an AR-5RM version before v0.2.2 or a UV-21R version before v1.0.3.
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
| [UV-25 with 30 UIs](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/UV-25%20Firmware) | Everything, with 39 apps. **Test version, has run on one real UV-25** |
| [UV-5RM](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod), [PLUS](https://github.com/jakegarrett13-afk/UV-5RM-PLUS-Radio-Mod), [UV-25](https://github.com/jakegarrett13-afk/UV-25-Radio-Mod) | Channels, bands, settings, keys, startup picture and tone, messages, apps, firmware |
| [Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM), [Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) | Most of the same |
| [UV-5RH PRO](https://github.com/jakegarrett13-afk/UV-5RH-PRO-RADIO-MOD), [UV-5R Mini](https://github.com/jakegarrett13-afk/UV-5R_MINI_RADIO_MOD) | Channels, bands, messages, and firmware (**not tried on a real radio yet**) |
| [UV-32](https://github.com/uv32-wavex/wavex-uv32), [UV-25 Plus](https://github.com/dekiller82/baofeng-uv25-plus-custom-firmware), [GM-5RH](https://github.com/Donbow2007/gm5rh-at1846s-firmware), [UV-5RM and UV-5RH with 5RHBK](https://github.com/Remus322/CYBER-5RH), UV-5RM and UV-5RH with 5RHNRF ([Beowulf](https://github.com/KaraZajac/Beowulf)), BF-F8HP Pro | Firmware only (**not tried on a real radio yet**) |

**BaoForge can put the factory firmware back on:** AR-5RM, UV-5RM and UV-5RH with `5RHNRF` or `5RHBK`, UV-32, UV-25 Plus,
BF-F8HP Pro, and UV-5R Mini. It doesn't contain those files. It downloads them from where they have been published, or you open a
file you downloaded yourself.

**Tried on real radios:** reading and installing apps on an AR-5RM, and flashing and programming a UV-21R that already
ran custom firmware. The UV-25 version with 30 UIs has run on one real UV-25. Everything else, the factory backup included,
has only been tested against simulated radios. Read the radio and save a backup first.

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
node --test tests/cps_tests.js tests/cps_modules_tests.js tests/cps_radios_tests.js tests/cps_factory_tests.js tests/uv21r_tests.js tests/self_tests.js tests/flash_tests.js tests/flash_radio_tests.js tests/flash_mini_tests.js tests/flash_pro_tests.js tests/flash_page_tests.js tests/beowulf_tests.js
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
Beowulf is installed by its own project's code, by [KaraZajac](https://github.com/KaraZajac/Beowulf) (GPL-3.0).

Provided as is, with no warranty. Not affiliated with Baofeng.
