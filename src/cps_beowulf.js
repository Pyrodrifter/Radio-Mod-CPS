/* ---------- Beowulf ---------- */
/* Kara Zajac's firmware keeps its repeaters, letters and languages in the radio's memory chip, where Baofeng's firmware has
   its own letters. So it takes more than the bootloader: the project's own install code does the work, unchanged, and this
   file gives it BaoForge's cable, questions and saved files. It is GPL-3.0, like BaoForge. */
const BEOWULF = (() => {
/* __BEOWULF_RADIO__ */
})();

const BEOWULF_REPO = "KaraZajac/Beowulf", BAOFENG_STOCK = "KaraZajac/baofeng-5rhnrf-stock";
const BEOWULF_KEYS = "hold both small side buttons next to PTT, not PTT itself, and turn it on again. Keep holding until";
/* What is known about it on each radio. */
const BEOWULF_TRIED = {
  uv5rmnrf: "It runs on three real radios with this ID, but BaoForge hasn't put it on a real one yet.",
  ar5rm: "It has only run on simulated AR-5RMs so far, so it's at your own risk.",
  plus: "Nobody has tried it on a UV-5RM PLUS yet, so it's at your own risk.",
};
const beowulfTried = id => BEOWULF_TRIED[id] ?? "It has only run on simulated radios with this board so far, so it's at your own risk.";
const hasWayBack = () => firmwareChoices().mine.some(f => f.factory);
/* This project's AR-5RM firmware keeps its channels where Beowulf keeps messages. Other firmware shares the channels with it. */
const ownChannels = () => setOf() === "ar5rm";

/* The project publishes a release as one page that installs it, with the files packed inside. */
async function unpackBeowulf(bytes) {
  const page = new TextDecoder().decode(bytes), files = {};
  for (const [name, id] of Object.entries({ program: "program", lists: "pack", words: "words", languages: "languages" })) {
    const packed = page.match(new RegExp(`id="${id}">([A-Za-z0-9+/=]+)<`))?.[1];
    if (!packed) throw new Error("That file has no Beowulf in it.");
    files[name] = new Uint8Array(await new Response(new Blob([fromBase64(packed)]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }
  BEOWULF.checked(files);          // throws if a part is damaged
  return files;
}
/* Files that aren't flashed the usual way, by their kind in KNOWN_FIRMWARE. */
async function specialFirmware(kind, bytes) {
  if (kind === "beowulf") return unpackBeowulf(bytes);
  const stock = FIRMWARE_FILES.find(f => f.path === "Baofeng_UV-5RM_5RHNRF_V0.22.BF");
  return { letters: bytes, firmware: await getFirmwareFile(stock, appsStatus) };
}

/* What step 3 says for them. */
function beowulfSteps(kind) {
  const now = profile(), id = now.board === "UV-5RM" ? "5RHNRFB or 5RHNRF B" : "5RHNRF, without a B after it";
  const on = "Charge the battery. Turn the radio on normally and push the cable fully in.";
  if (kind === "back") return {
    fwCheck: "Use this only if Beowulf is on the radio. It puts back Baofeng's letters first, then its firmware. Nobody has tried it on a real radio yet, so it's at your own risk.",
    fwOff: on, bootStep: "Tick the box and press Put it back. BaoForge writes the letters and then restarts the radio by itself. If it asks for the two side buttons, hold them.",
    fwGo: "Leave the radio and the cable alone until it says it's done. It takes about 2 minutes. Your channels stay as they are.",
    fwReadyText: "Beowulf is on the radio, it's on, and its battery is charged",
  };
  return {
    fwCheck: `Check the radio: hold 8 while turning it on. The ID must read ${id}. ${beowulfTried(radioId())}`,
    fwOff: `${on} Leave it on its normal screen, not in flash mode.`,
    bootStep: "Tick the box and press Install Beowulf. BaoForge first reads the radio and saves what is on it. Keep those files.",
    fwGo: `When BaoForge says so, turn the radio off, ${BEOWULF_KEYS} BaoForge starts writing. The whole job takes 3 to 10 minutes.`,
    fwReadyText: "It's the right radio, it's on, and its battery is charged",
  };
}
function beowulfBack(kind) {
  if (kind === "back") return "Your channels and the radio's calibration stay as they are.";
  const apps = profile().pages.includes("apps") ? ` Beowulf replaces the apps on the radio.${ownChannels() ? " It doesn't see the channels of this project's firmware, and it can write over them." : ""} To come back to the firmware you have now, flash it as usual, then restore the ${ownChannels() ? "channels and " : ""}apps from the files saved here.` : "";
  return (hasWayBack() ? "To go back to Baofeng's firmware later, choose Factory firmware V0.22, from Beowulf in step 2." : "There is no way back to Baofeng's firmware: nobody has published it for this radio.") + apps;
}

/* ---------- the cable, the questions and the copies, the way the install code wants them ---------- */
class BeowulfPort {
  constructor(link) { this.link = link; }
  async write(bytes) {
    if (this.link.closed) throw new BEOWULF.Gone();
    try { await this.link.writer.write(bytes); } catch (e) { throw new BEOWULF.Gone(e.message); }
  }
  async read(n, seconds) {
    const got = await this.link.take(n, performance.now() + seconds * 1000);
    if (!got && this.link.closed) throw new BEOWULF.Gone();
    return Uint8Array.from(got ?? this.link.buf.splice(0));
  }
  clear() { this.link.buf.length = 0; }
  wait(seconds) { return new Promise(res => setTimeout(res, seconds * 1000)); }
  clock() { return performance.now() / 1000; }
}
/* What was copied since the page was opened. The files themselves are saved right away. */
const beowulfCopies = [];
class BeowulfCopies {
  constructor(save) { this.save = save; }
  any() { return beowulfCopies.length > 0; }
  of(radio) { return beowulfCopies.filter(copy => copy.radio === radio); }
  chip(radio) { return this.of(radio).some(copy => copy.name.startsWith("memory-chip-")); }
  async keep(radio, name, bytes) {
    await this.save(`radio-${radio}-${name}`, bytes);
    beowulfCopies.push({ radio, name, bytes: Uint8Array.from(bytes) });
  }
}
/* From a copy of a radio that ran this project's firmware or a Radio Mod: the files that bring its channels and apps back. */
function backupsFrom(chip) {
  const files = [], slots = {};
  if (String.fromCharCode(...chip.subarray(0x1AB000, 0x1AB008)) === "NRF1OKAY") files.push([`radio-backup-${stamp()}.bin`, chip.slice(0x1A0000, 0x1A0000 + TABLE_BYTES)]);
  for (let slot = 0; slot < slotCount(); slot++) {
    const image = chip.slice(slotAddress(slot), slotAddress(slot) + SLOT_BYTES);
    if (parsePackage(image)) slots[slot] = image;
  }
  if (Object.keys(slots).length) files.push([`app-slots-backup-${stamp()}.bin`, packSlotBackup(slots)]);
  return files;
}

const BEOWULF_WORK = {
  copy: "Reading the radio's channels, settings and calibration…", chip: "Reading the radio's whole memory. This takes a few minutes…",
  firmware: "Writing Beowulf. Don't touch the radio or the cable.", lists: "Writing its repeaters, airports and stations. This takes about a minute…",
  words: "Writing its letters…", languages: "Writing its languages…", letters: "Putting Baofeng's letters back. This takes about a minute…",
  stock: "Writing Baofeng's firmware. Don't touch the radio or the cable.",
};
/* Its own words are for its own page, so some of its messages are said differently here. */
const BEOWULF_TROUBLE = {
  gone: "The cable came out, or its port is gone.", plug: "The cable's plug isn't all the way in. It takes some force.",
  nobody: "The radio doesn't answer. Is it on, at its normal screen, with the cable pushed fully in?",
  silent: "The radio stopped answering. Is it still on, with the cable pushed fully in?",
  "no stock": "This radio has the board with a B. Baofeng's firmware V0.22 doesn't fit it, so nothing was changed.",
};
/* files: from specialFirmware. save(name, bytes) keeps a file or throws. ask(title, text, yes): a question for the user.
   hold(on): the keys are wanted, or not any more. Returns the names of the files it saved. */
async function runBeowulf(serialPort, { kind, files, wayBack, save, ask, hold = () => {}, onStatus = () => {}, onProgress = () => {} }) {
  const link = new SteadyLink(serialPort), saved = [];
  let was = "", doing = "", at = "before";
  const keep = async (name, bytes) => { await save(name, bytes); saved.push(name); };
  const person = {
    async tell(what, { who, name, bytes } = {}) {
      if (what === "found") was = who;
      if (what === "hold") { at = "hold"; hold(true); onStatus(`Now turn the radio off, ${BEOWULF_KEYS} this text changes.`); }
      if (what === "flashing") { at = "flashing"; hold(false); }
      if (what === "installed" || what === "same") at = "lists";
      if (what === "starts") onStatus("Baofeng's firmware is starting…");
      if (what === "kept" && was === "kestrel" && name.startsWith("memory-chip-") && at === "before") for (const file of backupsFrom(bytes)) await keep(...file);
    },
    async ask(what) {
      if (what === "board") return profile().board === "UV-5RM" ? "5RHNRFB" : "5RHNRF";
      if (what === "no way back") return wayBack || ask("Replace Baofeng's firmware?", "Nobody has published it for this radio, so there is no way back to it.", "Replace it");
      if (what === "no copy") return ask("Go on without a copy?", "The radio is in flash mode, where nothing can be read from it. If it still starts normally, press Cancel, turn it off and on, and start again.", "Go on");
      if (what === "halfway") return ask("Is only the firmware missing?", "The radio is in flash mode. Go on only if this was interrupted before, and the letters were back already. If Beowulf still starts, press Cancel, turn the radio off and on, and start again.", "Go on");
      return true;
    },
    progress(what, share) {
      if (what !== doing) { doing = what; if (BEOWULF_WORK[what]) onStatus(BEOWULF_WORK[what]); }
      onProgress(share);
    },
  };
  await link.open(115200, undefined, { bufferSize: 16384 });
  try {
    const loader = new BEOWULF.Loader(new BeowulfPort(link), person, files, new BeowulfCopies(keep), stamp);
    if (kind === "back") await loader.stock(files); else await loader.install();
    return { saved, was };
  } catch (error) {
    if (!(error instanceof BEOWULF.Trouble)) throw Object.assign(error, { saved });
    if (error instanceof BEOWULF.Stopped) throw Object.assign(new Error("Nothing was changed."), { saved });
    const lost = ["gone", "silent", "nobody", "plug", "flashing"].includes(error.kind);
    const next = !lost ? "" : at === "flashing" ? " The radio has no whole firmware now, so its screen stays dark. Nothing is broken: press the button again, and hold both side buttons when BaoForge says so."
      : at === "lists" ? " Beowulf is on the radio, but its lists aren't complete. Turn it on and press the button again."
      : kind === "back" ? " Turn the radio off and on, and press the button again. It goes on where it stopped." : " Nothing was changed. Press the button again.";
    throw Object.assign(new Error((BEOWULF_TROUBLE[error.kind] ?? error.message) + next), { saved });
  } finally {
    hold(false);
    await link.close();
  }
}
const savedNote = saved => saved?.length ? ` Saved: ${saved.join(", ")}.` : "";

/* The flash button, for these two. */
async function flashSpecial() {
  if (busy) return;
  setBusy(true);
  $("flashedNext").hidden = true;
  try {
    needCertain();
    const { kind, image: files, label } = firmwareChoice;
    appsStatus("Looking for the radio…");
    const { saved, was } = await runBeowulf(await getPort(), { kind, files, wayBack: hasWayBack(), ask, onProgress: progress, onStatus: text => appsStatus(text),
      hold: on => { $("fwGo").className = on ? "now" : ""; },
      save: async (name, bytes) => { if (await saveFile(name, bytes, "application/octet-stream") === false) throw new Error(`${name} wasn't saved, so this stopped here.`); } });
    $("fwReady").checked = false;
    if (kind === "back") appsStatus(`Baofeng's factory firmware is back, and it runs.${savedNote(saved)}`, "ok");
    else appsStatus(`${label} is on the radio, and it's starting. It asks for your language first. Set its channels on the radio, or with CHIRP as Baofeng 5RM.`
      + (was === "kestrel" ? " The channels and apps you had are in the saved files." : "") + savedNote(saved), "ok");
  } catch (error) {
    appsStatus(describeError(error) + savedNote(error?.saved), "err");
  } finally { setBusy(false); }
}

/* When a radio doesn't answer as one of the firmwares this CPS can set up. */
const BEOWULF_ANSWERS = "This radio runs Beowulf. BaoForge can flash it, but Beowulf's channels are set on the radio itself, or with CHIRP as Baofeng 5RM. Nothing was changed.";
async function runsBeowulf(link) {
  try { return Boolean(await new BEOWULF.Radio(new BeowulfPort(link)).hello()); } catch { return false; }
}
