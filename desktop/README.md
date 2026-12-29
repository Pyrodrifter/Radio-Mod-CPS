# BaoForge for Windows

One Windows app for the AR-5RM, the UV-21R and the [other radios](../README.md#radios). It's the same program as `BaoForge.html`, runs locally, and includes its own Electron runtime.

> **The app to download is version 0.3.4.** The three flashing steps, factory firmware, Beowulf and the UV-25 with 30 UIs are newer. Until the next release, use [BaoForge on its website](https://pyrodrifter.github.io/Radio-Mod-CPS/app/) for those.

## Open the app

Download the Windows x64 ZIP from the [newest release](https://github.com/Pyrodrifter/Radio-Mod-CPS/releases/latest), extract all of it and run `BaoForge.exe` from the extracted folder. Connect the programming cable with the radio on its normal screen. Choose your radio at the top, then **Read radio**, select the programming cable, then choose **Connect**. Use **Change port** when swapping cables.

The app saves radio backups under **Documents → BaoForge → Backups** before writing. If you used it when it was called AR-5RM CPS, it keeps your settings and your **Documents → AR-5RM CPS → Backups** folder. **File → Open backup folder** opens that location. **Save CSV**, theme and animation exports open the Windows save dialog.

The app only goes online when you download firmware on the **Firmware** page, check for updates on the **Updates** page, or switch on automatic updates or checking there. Everything comes from GitHub. For two radios the factory firmware is on its maker's website, and the app opens that page in your browser.

**Automatic updates:** with **Update automatically** on, the app downloads a new version of BaoForge, checks it against its published checksum and uses it from the next start. If a new version doesn't start twice in a row, the app goes back to the one it came with. The Windows program around it changes only when you install a newer one.

## Run from source on Windows

With Node.js 24 and npm installed, double-click `Start CPS.cmd` in this folder. The launcher installs missing dependencies and opens the CPS from the repository. The first launch may download the Electron runtime.

To launch or package it from a terminal, run these commands in this directory.

```powershell
npm ci
npm start
npm run package:win
```

The packaged app is in `out/BaoForge-win32-x64`. Distribute the entire folder with the executable and its runtime files.

The desktop app bundles the repository's `BaoForge.html`. After editing the shared CPS template, run `python build.py` in the folder above before packaging.
