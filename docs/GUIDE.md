# BaoForge, page by page

[Back to the README](../README.md) · [Set up your radio](../README.md#set-up-your-radio)

![The channel list, set to an AR-5RM](screenshots/channels.png)

## Read, change, write

1. Connect the programming cable and turn the radio on to its normal screen.
2. Choose your radio at the top, or leave it on **Automatic**.
3. Select **Read radio** and choose the cable's port. To use another cable, select **Change port**.
4. Make your changes, then write them. BaoForge saves a backup before it writes, and reads back what it wrote. Firmware is the
   exception: it can't be backed up or read back.

On every connection BaoForge first reads enough to recognize the firmware, and it won't write if that doesn't match the radio
you chose. Some radios answer alike, so **Automatic** can't tell them apart: the AR-5RM, YP07 and UV-21R are one such group,
and the UV-5RM, PLUS and UV-25 another. Choose those yourself before writing apps or firmware.

## The pages

BaoForge shows only the pages the chosen radio has.

| Page | What it does |
|---|---|
| **Channels** | Edit channels, change many at once, choose which are scanned, and import or export a CHIRP CSV. On firmware with bands, also edit the bands and which channels are in each |
| **Radio settings** | Everything the radio's own settings menu changes, except battery calibration and the device ID. **Transmit bands** is the band lock |
| **Side keys** | Choose what the side keys and the BAND key do |
| **Appearance** | Startup picture, menu background, themes and startup animation. 22 pictures and 44 animations are built in, or use your own. Themes can be edited, saved and shared as files |
| **Startup tone** | Load a built-in tune, import MIDI or RTTTL, or type notes, and hear it first. Up to 48 single notes and rests |
| **Text messages** | Up to eight drafts for the TEXT app, or the ten quick messages on firmware that has them. Up to 50 plain characters each |
| **Scan lists** | Up to six named lists of up to 32 channels for RADIO WATCH, for example `Local: 1, 3, 5-9` |
| **Satellite passes** | Works out passes for the next 48 hours from a location and current orbital elements (TLE), for SATELLITE RX |
| **SSTV picture** | Fit any image to 160 by 120, add your call sign, and write it to the SSTV app. Install SSTV first |
| **Apps** | Read the slots, choose an app for each one, open `.app` files, and write them to the radio |
| **Firmware** | Three steps: your radio (with a backup of a factory one), the firmware, and putting it on. It doesn't add or remove apps |
| **Updates** | Keeps BaoForge up to date. Also checks the AR-5RM and UV-21R projects for new firmware, apps and themes |

**On an AR-5RM or YP07:** the first write of scan lists replaces SPECTRUM with RADIO WATCH, and the first write of satellite
passes replaces BAND SWEEP with SATELLITE RX. BaoForge backs up the old app first. On a UV-21R, install those apps yourself.

<table>
<tr>
<td align="center" width="50%"><img src="screenshots/themes.png" alt="Choosing the four themes"><br><sub>Themes</sub></td>
<td align="center" width="50%"><img src="screenshots/art.png" alt="The built-in startup pictures"><br><sub>Startup pictures</sub></td>
</tr>
<tr>
<td align="center" width="50%"><img src="screenshots/keys.png" alt="Choosing what the side keys do"><br><sub>Side keys</sub></td>
<td align="center" width="50%"><img src="screenshots/tone.png" alt="The Startup tone page with a tune loaded"><br><sub>Startup tone</sub></td>
</tr>
</table>

### On the radio

- **RADIO WATCH:** choose a list and press **Menu** to start scanning. Press **#** for recent activity, and **Menu** on a hit to
  listen.
- **SATELLITE RX:** press **\*** to set the radio's UTC clock, then select a pass and press **Menu** to track it.

## App slots

The radio holds up to nine apps, each in its own 32 KB slot. Kestrel has 16. An app folder counts as one app and can hold up to
ten.

- **SETTINGS stays:** on the AR-5RM, YP07 and UV-21R, its slot can be updated but not emptied or given to another app.
- **Backups:** BaoForge saves a backup of every slot it changes. **Restore backup** puts one back.
- **Never mix apps between radios.** An app made for another radio can drive the wrong pins. The apps in BaoForge are for the
  AR-5RM, YP07 and UV-21R. For another radio, open the `.app` files from its own project.

## Supported radios and firmware

> [!IMPORTANT]
> On a real AR-5RM, BaoForge has read the radio and installed apps correctly. A UV-21R has been flashed and programmed with it for
> real, except for its messages, scan lists, passes and SSTV pictures. Everything else has only been tested against simulated
> radios, written from each project's published source code. **Start by reading the radio and saving a backup.**

| Choose in BaoForge | Firmware | Hardware ID | What it can do |
|---|---|---|---|
| **AR-5RM** | [AR-5RM Radio Mod](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod) | `5RHNRF` | Everything above |
| **UV-21R NRF** | [UV-21R Radio Mod](https://github.com/Pyrodrifter/UV-21R-Radio-Mod) | `UV21NRF` | Everything above, with its own 21 apps |
| **AR-5RM YP07 (test)** | [YP07 test version](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/YP07%20Firmware), not tried on a real radio yet | `5RHNRFB-YP07` | Same as the AR-5RM, without the SIGNAL and APRS RX apps |
| **UV-25 with 30 UIs (test)** | [UV-25 test version](https://github.com/Pyrodrifter/AR-5RM-Radio-Mod/tree/ar-5rm-nrf/UV-25%20Firmware), has run on one real UV-25 | `UV25NRF` | Same as the AR-5RM |
| **UV-5RM** | [UV-5RM Radio Mod](https://github.com/jakegarrett13-afk/UV-5RM-Radio-Mod) | `5RHNRFB-YP07` | Channels and bands, settings, side keys, startup picture and tone, quick messages, apps and firmware |
| **UV-5RM PLUS** | [UV-5RM PLUS Radio Mod](https://github.com/jakegarrett13-afk/UV-5RM-PLUS-Radio-Mod) | `5RHNRF` | Same as UV-5RM |
| **UV-25** | [UV-25 Radio Mod](https://github.com/jakegarrett13-afk/UV-25-Radio-Mod) | `UV25NRF` | Same as UV-5RM |
| **Yetifeng5RM** | [Yetifeng5RM](https://github.com/bryceroyal/Yetifeng5RM) by bryceroyal | `5RHNRFB-YP07` | Same as UV-5RM without the startup tone, plus its 13 themes and extra settings |
| **Kestrel** | [Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel) by polystirenman | `5RHNRF B` or `5RHNRFB-YP07` | Channels and bands, settings, side keys, firmware and all 16 app slots |
| **UV-5RH PRO** | [UV-5RH PRO Radio Mod](https://github.com/jakegarrett13-afk/UV-5RH-PRO-RADIO-MOD) | Checked by BaoForge | Channels and bands, quick messages, firmware. Moves a PRO over from Baofeng's firmware, if that is `v1_0_09` on hardware `v1_0_0` |
| **UV-5R Mini** | [UV-5R Mini Radio Mod](https://github.com/jakegarrett13-afk/UV-5R_MINI_RADIO_MOD) | `5RMINI NRFB` or `5MINI NRFB` | Channels and bands, quick messages, firmware. Only the files BaoForge knows |
| **UV-5RM NRF (test)** | [Beowulf](https://github.com/KaraZajac/Beowulf) by KaraZajac, and Baofeng's own | `5RHNRF` | Firmware |
| **UV-5RM or UV-5RH BK (test)** | [CYBER-5RH](https://github.com/Remus322/CYBER-5RH) by Remus322 | `5RHBK` | Firmware |
| **GM-5RH (test)** | [GM-5RH firmware](https://github.com/Donbow2007/gm5rh-at1846s-firmware) by Donbow2007 | `5RHL` | Firmware |
| **BF-F8HP Pro NRF (test)** and **NRFB (test)** | BTECH's own only | `NRF` or `NRFB` | Firmware |
| **UV-25 Plus (test)** | [UV-25 Plus firmware](https://github.com/dekiller82/baofeng-uv25-plus-custom-firmware) by dekiller82 | Check that it has GPS | Firmware |
| **UV-32 (test)** | [WaveX](https://github.com/uv32-wavex/wavex-uv32) by uv32-wavex | Check the label | Firmware |

<table>
<tr>
<td align="center" width="50%"><img src="screenshots/uv25.png" alt="UV-25 channels with a Bands column"><br><sub>Set to a UV-25, with its bands</sub></td>
<td align="center" width="50%"><img src="screenshots/yetifeng.png" alt="Choosing from Yetifeng5RM's 13 themes"><br><sub>Set to Yetifeng5RM, with its themes</sub></td>
</tr>
</table>

**Firmware** alone means that BaoForge flashes the radio and does nothing else with it. Use CHIRP or the firmware's own project
for its channels.

### Firmware from the other projects

Step 2 on the **Firmware** page lists what fits the radio you chose, with the factory firmware on its own tab:

- **Use** gets a file ready to flash. If it isn't included, BaoForge downloads it from its project on GitHub and checks that it's
  the exact file it knows.
- **Save file** keeps a copy. Firmware for other radios can be saved but not flashed.
- **Go to the download** is for files that BaoForge can't download itself. Get the file there, then select **Open the file**.
- **Open a file** takes a file of your own, or a ZIP with one in it. BaoForge refuses one it knows is for a different radio, and
  warns you about one it doesn't know.

The list holds the version current when BaoForge was built, so check the project for a newer one. With factory firmware in the
radio, BaoForge can only back it up and flash over it.

The factory firmware belongs to its maker, so BaoForge doesn't contain it. It takes each file from where it has been published and
checks it.

### Beowulf

[Beowulf](https://github.com/KaraZajac/Beowulf) is another firmware, by KaraZajac, with US repeaters, airports, weather and FM
stations built in. Its radio part is built on [Kestrel](https://github.com/polystirenman/UV-5RM-Kestrel). BaoForge offers version 0.4.0 under **Other firmware**:

| Radio | Has it run there? |
|---|---|
| UV-5RM and UV-5RH with `5RHNRF` | On three real radios, with its own installer |
| AR-5RM with `5RHNRF` | Only on simulated radios |
| UV-5RM with `5RHNRF B`, `5RHNRFB` or `5RHNRFB-YP07` | Only on simulated radios. There is no way back to Baofeng's firmware |
| UV-5RM PLUS | Nobody has tried it, but the parts it uses are connected the same way. There is no way back to Baofeng's firmware |
| UV-25, UV-21R and all others | No. They are built differently, so BaoForge refuses it |

- **Before:** charge the battery and leave the radio on its normal screen, not in flash mode. BaoForge copies what is on it, saves the
  files, and then tells you when to hold the two side buttons.
- **It replaces the apps**, and its channels are set on the radio or with CHIRP as Baofeng 5RM. On an AR-5RM it doesn't see the
  channels of the AR-5RM Radio Mod, and it can write over them.
- **It transmits** only where the licenses you choose on the radio allow it, and never on marine or MURS channels.
- **Back to a Radio Mod:** flash it as usual. Then open the saved `radio-backup` file on the **Channels** page and write it, and use
  **Restore backup** on the **Apps** page with the saved `app-slots-backup` file. If a file wasn't saved, there was nothing to save.
- **Back to Baofeng's firmware:** choose **Factory firmware V0.22, from Beowulf**. It also puts back Baofeng's letters, which Beowulf
  has replaced and Baofeng's firmware needs. The plain V0.22 doesn't. BaoForge offers it for an AR-5RM, UV-5RM or UV-5RH that shows
  `5RHNRF` without a B, and nobody has tried it on a real radio yet.
