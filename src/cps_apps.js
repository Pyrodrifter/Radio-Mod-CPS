/* ---------- Apps and Firmware pages: bootloader flashing, slot map and app picker ---------- */
/* build.py puts this file into the CPS page, and the bundled packages and baseline firmware into it. */
/* What this CPS carries for each radio that has its own set, as JSON that is read when it is needed. */
const BUNDLED_APPS = { /* __APP_CATALOG__ */ };
const BUNDLED_FIRMWARE = { /* __BUNDLED_FIRMWARE__ */ };
/* The same firmware with other UIs, and every UI's screenshots (build_uis.py in each radio's project). */
const BUNDLED_UIS = { /* __UI_CHOICES__ */ };
const UI_KEYS = { /* __UI_KEYS__ */ };
const APP_HEADER_BYTES = 108, APP_SEGMENT_BYTES = 20, APP_MAX_SEGMENTS = 4;
/* Data an app keeps at the end of its own slot. A same-app update keeps it. */
const APP_DATA_TAIL = { "TEXT": 512, "RADIO WATCH": 512, "SATELLITE RX": 4096, "ARCADE": 4096, "PUZZLES": 4096, "ARCADE 2": 4096,
  "BOARD GAMES": 4096, "BRAIN GAMES": 4096, "MORSE": 4096, "GAMES": 4096, "SSTV": 24576 };
/* An app too big for one slot. Its other half can be in any slot, but both have to be there and from the same build. */
const APP_PARTNER = { "GAMES": "GAMES DATA", "GAMES DATA": "GAMES" };
const withPartners = names => [...new Set(names.flatMap(name => APP_PARTNER[name] ? [name, APP_PARTNER[name]].sort() : [name]))];
/* App folders: one app that holds several, in the order of pack_folders.py in the AR-5RM project. */
const APP_HOLDS = { "RX TOOLS": ["SPECTRUM", "BAND SWEEP", "FOX HUNT", "RPT FINDER", "WEATHER", "SIGNAL GRAPH", "ACTIVITY LOG"] };
const APP_ABOUT = {
  "SETTINGS": "Radio, audio, display, keys and system menus",
  "TEXT": "Texts between radios, with delivery check and CPS drafts",
  "CHAN MGR": "Edit, move and sort channels on the radio",
  "SEARCH/QT SCAN": "Find a signal's frequency or a channel's tone",
  "SPECTRUM": "Live band spectrum",
  "BAND SWEEP": "Sweep a whole band for activity",
  "FOX HUNT": "Signal meter for finding a transmitter",
  "RPT FINDER": "Work out a repeater's input and tone",
  "FM": "Broadcast FM with presets and auto-scan",
  "RADIO WATCH": "Scan named channel lists made in the CPS",
  "SATELLITE RX": "Doppler-tracked FM satellite downlinks",
  "ARCADE": "Snake II, Space Impact and Rapid Roll",
  "PUZZLES": "Blocks, Minesweeper and 2048",
  "ARCADE 2": "Breakout, Invaders and Road Hopper",
  "BOARD GAMES": "Four in a Row, Reversi and Checkers against the radio",
  "BRAIN GAMES": "Solitaire, Sudoku and Code Breaker",
  "GAMES": "All 15 games in one app. Takes two slots, this one and GAMES DATA",
  "GAMES DATA": "The other half of GAMES. Open GAMES to play",
  "RX TOOLS": "Nine apps in one slot: Spectrum, Band Sweep, Fox Hunt, Rpt Finder, Weather, Signal Graph, Activity Log, Scanner and Noise Check",
  "FIELD KIT": "Ten apps in one slot: Grid, Sun and Moon, Light, Radio Talk, Ham Quiz, Resistor, Counter, Dice, Units and Coax",
  "FUN BOX": "Ten games and toys in one slot: Echo, Reaction, Tic Tac Toe, Chess, Maze, Life, Secret Word, Lander, Blackjack and Show",
  "RADIO LAB": "Ten apps in one slot: Touch Tones, Sound Scope, Signal Shape, Clear Channel, Key Fob, Tone Codes, Call Signs, Horizon, QR Code and Calculator",
  "GAME ROOM": "Ten games in one slot: Pong, Cactus Run, Flap, Rocks, Battleship, Fifteen, Box Push, Light Trails, Dungeon and Caverns",
  "TRAIL KIT": "Ten apps in one slot: Check In, Pace Count, Cross Fix, Storm, Search Plan, Feels Like, Air Signals, Sea Flags, CPR Pace and Big Sign",
  "GAME VAULT": "Ten games in one slot: Muncher, Sky Shield, Mini Golf, Cannons, Night Drive, Five Dice, Gems, Video Poker, Switches and Stacker",
  "TOOLBOX": "Timers, antenna and power calculator, band guide",
  "ACTIVITY LOG": "When a channel was busy, for how long and how strong",
  "MORSE": "Silent keying practice, and a fox-hunt beacon (transmits)",
  "WEATHER": "Finds and plays the strongest NOAA weather channel",
  "SIGNAL GRAPH": "Signal strength over time, with A/B antenna comparison",
  "SSTV": "Sends a picture from the CPS over the air (transmits)",
  "SIGNAL": "Tone, hiss filters, airband gain, mic and power trim (PTT transmits). Needs firmware from December 24 or newer. New, not yet tried on a radio",
  "DIGITAL": "FT8, WSPR, RTTY, waterfall text and APRS, sent as FM audio (transmits). New, not yet tried on a radio",
  "SERIAL": "Control from a computer or an ESP32 with Hamlib, and a GPS on the cable (transmits). Needs firmware from December 24 or newer. New, not yet tried on a radio",
  "APRS RX": "Show APRS packets on 144.390 MHz (experimental)",
  "SCRAMBLE LAB": "Bench test for the voice scrambler",
  "TX LAB": "Bench test for transmit audio (transmits)",
  "SEARCH": "Signal search on its own",
  "SCANQT": "Tone scan on its own",
};
const UV21R_STANDARD_APPS = ["SETTINGS", "TEXT", "CHAN MGR", "SEARCH/QT SCAN", "RADIO WATCH", "SATELLITE RX", "ARCADE", "PUZZLES", "FM"];
const STANDARD_APPS = ["SETTINGS", "TEXT", "CHAN MGR", "SEARCH/QT SCAN", "SPECTRUM", "BAND SWEEP", "FOX HUNT", "RPT FINDER", "FM"];
/* The app that is always installed. Its slot can be kept or updated, never emptied or given to another app. */
const PERMANENT_APP = "SETTINGS";
const SLOT_BACKUP_MAGIC = "SLOTBAK1";

let slotState = null;          // what the radio held at the last read: [{ name, size, hash, empty, unknown }]
let slotPlan = Array(SLOT_COUNT).fill("keep");   // "keep" | "empty" | "app:NAME" | "backup"
let slotBackups = {};          // slot -> 32 KB image loaded from a backup file
let firmwareChoice = null;     // { label, bytes, sha, image, madeFor, known, factory, then, kind }
let stagedApps = [];           // downloaded apps waiting for a slot read to know where they go

const fromBase64 = text => Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
const kb = bytes => (bytes / 1024).toFixed(bytes && bytes < 10240 ? 1 : 0) + " KB";

/* An overlay package: its name, build hash and how far its segments reach. */
function parsePackage(bytes) {
  if (bytes.length < APP_HEADER_BYTES || String.fromCharCode(...bytes.subarray(0, 4)) !== "OVL1") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const segments = bytes[8];
  const name = String.fromCharCode(...bytes.subarray(12, 28)).split("\0", 1)[0];
  if (!name || segments < 1 || segments > APP_MAX_SEGMENTS) return null;
  let end = APP_HEADER_BYTES;
  for (let i = 0; i < segments; i++) {
    const at = 28 + i * APP_SEGMENT_BYTES;
    const offset = view.getUint32(at, true), length = view.getUint32(at + 4, true);
    if (offset < APP_HEADER_BYTES || !length || offset + length > SLOT_BYTES) return null;
    end = Math.max(end, offset + length);
  }
  return { name, hash: view.getUint32(4, true), segments, size: end };
}

/* The packages in this build for a radio. One made for another radio can drive the wrong pins, so they never mix. */
const bundledCache = {};
function bundledApps(id = radioId()) {
  if (bundledCache[id]) return bundledCache[id];
  const list = [], without = RADIOS[id]?.without ?? [];
  // A radio that uses another's set can have its own version of some of the apps.
  const own = new Map(setOf(id) === id ? [] : JSON.parse(BUNDLED_APPS[id] ?? "[]").map(b64 => [parsePackage(fromBase64(b64))?.name, b64]));
  for (const b64 of JSON.parse(BUNDLED_APPS[setOf(id)] ?? "[]")) {
    let bytes = fromBase64(b64);
    let info = parsePackage(bytes);
    if (own.has(info?.name)) info = parsePackage(bytes = fromBase64(own.get(info.name)));
    if (!info || info.size !== bytes.length || list.some(a => a.name === info.name) || without.includes(info.name)) continue;
    const tail = APP_DATA_TAIL[info.name] || 0;
    if (bytes.length > SLOT_BYTES - tail) continue;
    list.push({ ...info, bytes, tail, about: APP_ABOUT[info.name] || "" });
  }
  return (bundledCache[id] = list);
}
/* The package the CPS installs by itself, for the pages that write an app's data. */
function bundledPackage(name) {
  const app = bundledApps().find(a => a.name === name);
  if (!app) throw new Error(`This CPS has no ${name} for the ${profile().name}. Nothing was written.`);
  return app.bytes;
}
/* What the slot menus offer on this radio: the packages for it, and files opened for it. */
const catalogs = {};
const appCatalog = () => catalogs[radioId()] ??= [...bundledApps()];
const standardApps = () => radioId() === "uv21r" ? UV21R_STANDARD_APPS : STANDARD_APPS;
const catalogApp = name => appCatalog().find(a => a.name === name);

/* Adds a downloaded package to the ones the slot menus offer, in place of the bundled one of that name. */
function addToCatalog(bytes, source) {
  const info = parsePackage(bytes), tail = info ? APP_DATA_TAIL[info.name] || 0 : 0;
  if (!info || info.size !== bytes.length) return null;
  if (bytes.length > SLOT_BYTES - tail) throw new Error(`${info.name} doesn't fit in an app slot.`);
  const app = { ...info, bytes, tail, source, about: APP_ABOUT[info.name] || "" };
  const list = appCatalog(), at = list.findIndex(a => a.name === app.name);
  if (at < 0) list.push(app); else list[at] = app;
  return app;
}

/* An app from a file. The package says which firmware it was built against, but not for which radio. */
function addAppFile(bytes, filename) {
  const info = parsePackage(bytes);
  if (!info || info.size !== bytes.length) throw new Error(`${filename} isn't an app package.`);
  if (profile().without?.includes(info.name)) throw new Error(`${info.name} needs the AR-5RM's radio chip, so it doesn't work on a ${profile().name}.`);
  const mine = bundledApps().some(app => sameBytes(app.bytes, bytes));
  const madeFor = mine ? undefined : Object.keys(RADIOS).find(id => id !== radioId() && bundledApps(id).some(app => sameBytes(app.bytes, bytes)));
  if (madeFor) {
    throw new Error(`${filename} is made for the ${RADIOS[madeFor].name}. Use the ${info.name} ${has("bundled") ? "in the list" : `from the ${profile().name}'s own project`}.`);
  }
  const app = addToCatalog(bytes, filename);
  return { app, warning: app.hash === profile().abi ? "" : `${app.name} was built for different firmware, so this radio may not open it.` };
}

/* What a slot will hold after the plan: name, code bytes, data bytes. */
function plannedSlot(slot, plan = slotPlan, state = slotState) {
  const choice = plan[slot];
  if (choice === "empty") return { name: "", code: 0, data: 0 };
  if (choice === "backup") {
    const info = parsePackage(slotBackups[slot]);
    return info ? { name: info.name, code: info.size, data: APP_DATA_TAIL[info.name] || 0 } : { name: "", code: 0, data: 0, unknown: true };
  }
  if (choice.startsWith("app:")) {
    const app = catalogApp(choice.slice(4));
    return { name: app.name, code: app.size, data: app.tail };
  }
  const now = state && state[slot];
  if (!now) return { name: "", code: 0, data: 0, unread: true };
  if (now.unknown) return { name: "", code: 0, data: 0, unknown: true };
  return { name: now.name, code: now.size, data: now.name ? APP_DATA_TAIL[now.name] || 0 : 0 };
}

const permanentSlot = (state = slotState) => state ? state.findIndex(now => now.name === PERMANENT_APP) : -1;

/* The plan with the permanent app put right: left in the slot it has, or added to the first free one. */
function lockSettings(plan, state = slotState) {
  if (!state) return plan;
  const next = [...plan], home = permanentSlot(state);
  const planned = slot => plannedSlot(slot, next, state).name;
  if (home >= 0) {
    return next.map((choice, slot) => (planned(slot) === PERMANENT_APP) === (slot === home) ? choice : "keep");
  }
  if (!catalogApp(PERMANENT_APP) || next.some((_, slot) => planned(slot) === PERMANENT_APP)) return next;
  const free = next.findIndex((choice, slot) => choice === "empty" || (choice === "keep" && state[slot].empty));
  if (free >= 0) next[free] = `app:${PERMANENT_APP}`;
  return next;
}

/* The plan after a choice in one slot's menu. An app with a second half brings it along to its own slot or a free
   one, and takes it away again when it leaves. */
function chooseApp(plan, slot, choice, state = slotState) {
  const next = [...plan];
  const planned = i => plannedSlot(i, next, state).name;
  const slotOf = name => next.findIndex((_, i) => planned(i) === name);
  const before = planned(slot);
  next[slot] = choice;
  const lost = APP_PARTNER[before], other = APP_PARTNER[planned(slot)];
  if (lost && planned(slot) !== before && planned(slot) !== lost && slotOf(before) < 0) {
    const at = slotOf(lost);
    if (at >= 0) next[at] = state && state[at].name === lost ? "empty" : "keep";
  }
  if (other && choice === "keep") {
    const home = state ? state.findIndex(now => now.name === other) : -1;
    if (home >= 0) next[home] = "keep";
  } else if (other && choice.startsWith("app:") && catalogApp(other)) {
    let at = slotOf(other);
    if (at < 0 && state) at = next.findIndex((c, i) => i !== slot && (c === "empty" || (c === "keep" && state[i].empty)));
    if (at >= 0) next[at] = `app:${other}`;
  }
  return next;
}

/* What the menu for one slot offers. */
function slotOffers(slot) {
  const home = permanentSlot(), locked = slot === home;
  return { locked, empty: !locked, apps: appCatalog().filter(app => home < 0 || (app.name === PERMANENT_APP) === locked) };
}

/* Problems that stop a write, and notes that don't. */
function checkSlotPlan(plan = slotPlan, state = slotState) {
  const errors = [], notes = [];
  const seen = new Map();
  for (let slot = 0; slot < slotCount(); slot++) {
    const p = plannedSlot(slot, plan, state);
    if (!p.name) continue;
    if (seen.has(p.name)) errors.push(`${p.name} would be in slots ${seen.get(p.name) + 1} and ${slot + 1}. Keep one.`);
    else seen.set(p.name, slot);
  }
  for (const [name, other] of Object.entries(APP_PARTNER)) {
    const slot = seen.get(name), at = seen.get(other);
    if (slot === undefined) continue;
    if (at === undefined) {
      // A radio that already has only half can still have its other slots changed.
      const already = state && plan[slot] === "keep" && !state.some(now => now.name === other);
      (already ? notes : errors).push(`${name} also needs a slot for ${other}. Choose one for it, or take ${name} out.`);
    } else if (plan[slot].startsWith("app:") && !plan[at].startsWith("app:")) {
      errors.push(`${name} and ${other} have to be updated together. Choose ${other} in slot ${at + 1} too.`);
    }
  }
  const list = words => new Intl.ListFormat("en-GB", { type: "conjunction" }).format(words);
  for (const [folder, holds] of Object.entries(APP_HOLDS)) {
    const twice = holds.filter(name => seen.has(name)).sort((a, b) => seen.get(a) - seen.get(b));
    if (!seen.has(folder) || !twice.length) continue;
    const slots = list(twice.map(name => String(seen.get(name) + 1)));
    notes.push(`${folder} already has ${list(twice)}, so ${twice.length > 1 ? `slots ${slots} could hold other apps` : `slot ${slots} could hold another app`}.`);
  }
  const { abi } = profile();
  if (state) {
    for (let slot = 0; slot < slotCount(); slot++) {
      const now = state[slot];
      if (plan[slot] === "keep" && now && now.name && now.hash !== abi) {
        notes.push(`${now.name} in slot ${slot + 1} was built for different firmware, so ${has("bundled") ? "the baseline firmware won't open it. Reinstall it from the list" : "this radio may not open it. Install the one from its firmware's project"}.`);
      }
    }
  }
  const home = permanentSlot(state);
  if (home >= 0 && plannedSlot(home, plan, state).name !== PERMANENT_APP) {
    errors.unshift(`${PERMANENT_APP} is permanent, so slot ${home + 1} can't hold anything else. Set it back to Keep.`);
  } else if (state && !seen.has(PERMANENT_APP)) {
    if (catalogApp(PERMANENT_APP)) errors.push(`${PERMANENT_APP} is permanent and this radio doesn't have it. Choose a slot for it.`);
    else notes.push(`Without ${PERMANENT_APP}, radio settings can only be changed from the CPS.`);
  }
  return { errors, notes };
}

/* The bytes a changed slot should hold, from the full current slot image. */
function nextSlotImage(slot, current, plan = slotPlan) {
  const choice = plan[slot];
  if (choice === "keep") return null;
  if (choice === "empty") return new Uint8Array(SLOT_BYTES).fill(255);
  if (choice === "backup") return slotBackups[slot].slice();
  const app = catalogApp(choice.slice(4));
  const next = new Uint8Array(SLOT_BYTES).fill(255);
  next.set(app.bytes);
  const before = parsePackage(current);
  if (app.tail && before && before.name === app.name && before.size <= SLOT_BYTES - app.tail) {
    next.set(current.subarray(SLOT_BYTES - app.tail), SLOT_BYTES - app.tail);
  }
  return next;
}

async function readSlotState(link, onProgress) {
  const state = [];
  for (let slot = 0; slot < slotCount(); slot++) {
    const head = await readFlash(link, slotAddress(slot), 2 * FLASH_BLOCK);
    const info = parsePackage(head);
    const empty = head.every(b => b === 255);
    state.push(info ? { ...info, empty: false, unknown: false } : { name: "", size: 0, hash: 0, empty, unknown: !empty });
    if (onProgress) onProgress((slot + 1) / slotCount());
  }
  return state;
}

function packSlotBackup(images) {
  const slots = Object.keys(images).map(Number).sort((a, b) => a - b);
  const out = new Uint8Array(9 + slots.length * (1 + SLOT_BYTES));
  out.set(new TextEncoder().encode(SLOT_BACKUP_MAGIC));
  out[8] = slots.length;
  slots.forEach((slot, i) => {
    const at = 9 + i * (1 + SLOT_BYTES);
    out[at] = slot;
    out.set(images[slot], at + 1);
  });
  return out;
}

function unpackSlotBackup(bytes) {
  if (String.fromCharCode(...bytes.subarray(0, 8)) !== SLOT_BACKUP_MAGIC || bytes.length !== 9 + bytes[8] * (1 + SLOT_BYTES)) {
    throw new Error("That file isn't an app slot backup from this CPS.");
  }
  const images = {};
  for (let i = 0; i < bytes[8]; i++) {
    const at = 9 + i * (1 + SLOT_BYTES), slot = bytes[at];
    if (slot >= slotCount()) throw new Error("The backup names a slot this radio doesn't have.");
    images[slot] = bytes.slice(at + 1, at + 1 + SLOT_BYTES);
  }
  return images;
}

/* Erase, write the body, then the header last so a cut-off write never launches; read back. */
async function writeSlotImage(link, slot, next, status) {
  await link.send(APP_ERASE, slot, undefined, 20000);
  for (let at = APP_BLOCK; at < SLOT_BYTES; at += APP_BLOCK) {
    const block = next.subarray(at, at + APP_BLOCK);
    if (block.some(byte => byte !== 255)) await link.send(APP_WRITE, at, block);
  }
  const head = next.subarray(0, APP_BLOCK);
  if (head.some(byte => byte !== 255)) await link.send(APP_WRITE, 0, head);
  status(`Checking slot ${slot + 1}…`);
  if (!sameBytes(next, await readFlash(link, slotAddress(slot), SLOT_BYTES))) {
    throw new Error(`Slot ${slot + 1} didn't read back as written.`);
  }
}

/* Reads the slots again, backs up every slot it will change into one file, then writes them. */
async function applySlotPlan(link, status, onProgress = () => {}) {
  status("Reading the app slots…");
  const state = await readSlotState(link);
  const { errors } = checkSlotPlan(slotPlan, state);
  if (errors.length) throw new Error(errors[0]);
  const current = {}, next = {};
  const touched = [];
  for (let slot = 0; slot < slotCount(); slot++) {
    if (slotPlan[slot] === "keep") continue;
    if (slotPlan[slot] === "empty" && state[slot].empty) continue;
    status(`Reading slot ${slot + 1} for the backup…`);
    current[slot] = await readFlash(link, slotAddress(slot), SLOT_BYTES);
    next[slot] = nextSlotImage(slot, current[slot]);
    if (!sameBytes(current[slot], next[slot])) touched.push(slot);
  }
  if (!touched.length) return { state, written: [] };
  const backup = {};
  for (const slot of touched) backup[slot] = current[slot];
  const name = `app-slots-backup-${stamp()}.bin`;
  if (await saveFile(name, packSlotBackup(backup), "application/octet-stream") === false) {
    throw new Error("The backup wasn't saved, so nothing was written.");
  }
  for (const [i, slot] of touched.entries()) {
    const label = plannedSlot(slot, slotPlan, state).name || "empty";
    status(`Writing slot ${slot + 1} (${label}). Leave the cable connected.`);
    try {
      await writeSlotImage(link, slot, next[slot], status);
    } catch (error) {
      throw new Error(`${describeError(error)} The slots as they were are in ${name}; use Restore backup to put them back.`);
    }
    onProgress((i + 1) / touched.length);
  }
  return { state: await readSlotState(link), written: touched, backup: name };
}

/* ---------- Apps page and Firmware page ---------- */
function appsStatus(message, kind) { say("appsStatus", message, kind); }

function renderSlots() {
  const map = $("slotMap");
  if (!map.replaceChildren || !document.createElement || !globalThis.Option) return;   // test harness stand-in
  const focused = map.contains(document.activeElement) ? document.activeElement.id : "";
  const { errors, notes } = checkSlotPlan();
  const names = Array.from({ length: slotCount() }, (_, slot) => plannedSlot(slot).name);
  const rows = [], tiles = [];
  let code = 0, data = 0, used = 0;
  for (let slot = 0; slot < slotCount(); slot++) {
    const now = slotState && slotState[slot];
    const p = plannedSlot(slot);
    code += p.code; data += p.data; if (p.name) used++;
    const changed = slotPlan[slot] !== "keep";
    const title = p.unread ? "Not read yet" : p.unknown ? "Unknown data" : p.name || "Empty";
    const free = SLOT_BYTES - p.code - p.data;
    let detail = p.unread ? "" : p.unknown ? "Not an app. Choose Empty to clear it."
      : p.name ? `${kb(p.code)} code${p.data ? `, ${kb(p.data)} saved data` : ""}, ${kb(free)} free` : "32 KB free";
    if (changed && now) detail += p.name && p.name === now.name ? ". Updates the one there now." : `. Holds ${now.unknown ? "unknown data" : now.name || "nothing"} now.`;

    const update = slotPlan[slot].startsWith("app:") ? catalogApp(slotPlan[slot].slice(4)) : null;
    const offers = slotOffers(slot);
    if (offers.locked) detail += `${detail.endsWith(".") ? "" : "."} Permanent, so it can be updated but not removed.`;
    if (update?.source) detail += ` From ${update.source}.`;

    const select = make("select", { id: "slotPick" + slot });
    select.setAttribute("aria-label", `Slot ${slot + 1}`);
    select.append(new Option(now ? `Keep ${now.unknown ? "unknown data" : now.name || "it empty"}` : "Keep what's there", "keep"));
    if (offers.empty) select.append(new Option("Empty", "empty"));
    if (slotBackups[slot]) {
      const info = parsePackage(slotBackups[slot]);
      select.append(new Option(`From backup: ${info ? info.name : "raw data"}`, "backup"));
    }
    const group = make("optgroup", { label: offers.apps.length ? (offers.locked ? "Update" : "Install") : "Open app files to install them" });
    for (const app of offers.apps) group.append(Object.assign(new Option(`${app.name}, ${kb(app.size)}`, `app:${app.name}`), { title: app.about }));
    select.append(group);
    select.value = slotPlan[slot];
    select.disabled = busy;
    select.addEventListener("change", () => { slotPlan = chooseApp(slotPlan, slot, select.value); renderSlots(); renderPending(); });
    const about = p.name && APP_ABOUT[p.name] ? `${APP_ABOUT[p.name]}. ` : "";
    rows.push(make("div", { className: "slot-row" + (changed ? " changed" : "") },
      make("span", { className: "slot-num", textContent: slot + 1 }),
      make("div", { className: "slot-label" }, make("strong", { textContent: title }), make("small", { textContent: about + detail })), select));

    const codeBar = make("i", { className: "code" }), dataBar = make("i", { className: "data" });
    codeBar.style.width = `${(p.code / SLOT_BYTES) * 100}%`;
    dataBar.style.width = `${(p.data / SLOT_BYTES) * 100}%`;
    const twice = p.name && names.indexOf(p.name) !== names.lastIndexOf(p.name);
    const tile = make("button", { type: "button", className: (changed ? "changed" : "") + (twice ? " bad" : ""), title: `Slot ${slot + 1}: ${title}` },
      codeBar, dataBar, make("b", { textContent: p.unread ? slot + 1 : p.name || (p.unknown ? "Unknown" : "Empty") }),
      make("span", { textContent: p.unread ? "" : p.unknown ? "" : `${kb(free)} free` }));
    tile.setAttribute("aria-label", `Slot ${slot + 1}: ${title}. ${detail}`);
    tile.addEventListener("click", () => $("slotPick" + slot).focus());
    tiles.push(tile);
  }
  map.replaceChildren(...rows);
  $("flashMap").replaceChildren(...tiles);
  if (focused) $(focused)?.focus();
  const total = slotCount() * SLOT_BYTES, planned = slotPlan.some(choice => choice !== "keep");
  $("slotSummary").textContent = !slotState && !planned ? "Read the slots to see what's on the radio, then choose what each one should hold."
    : `${planned ? "After writing: " : ""}${used} of ${slotCount()} slots used, ${kb(total - code - data)} of ${kb(total)} free.${slotState ? "" : " Slots that haven't been read aren't counted."}`;
  $("slotNotes").textContent = [...errors, ...(slotState || planned ? notes : [])].join(" ");
  $("slotNotes").classList.toggle("error", errors.length > 0);
  refreshAppsControls();
}

function refreshAppsControls() {
  const serial = "serial" in navigator;
  const changes = slotPlan.some(choice => choice !== "keep");
  const { errors } = checkSlotPlan();
  $("slotsRead").disabled = busy || !serial;
  $("slotsWrite").disabled = busy || !serial || !changes || errors.length > 0;
  $("slotsWriteAbout").textContent = errors.length ? errors[0] : changes ? `${pendingFor("apps")}. The slots it changes are backed up to a file first.`
    : slotState ? "Nothing to write yet. Choose an app for a slot above." : "Read the slots first, then choose the apps.";
  $("factoryBackup").disabled = busy || !serial;
  $("fwFlash").disabled = busy || !serial || !firmwareChoice || !$("fwReady").checked;
  renderFirmwareList();
  renderUiChoices();
  for (const id of ["slotsAdd", "slotsNone", "slotsStandard", "slotsReset", "slotsRestore", "fwPick", "fwReady"]) $(id).disabled = busy;
  refreshPro();
}

function firmwareFacts(facts) {
  const list = $("fwInfo");
  if (!list.replaceChildren || !document.createElement || !globalThis.Option) return;   // test harness stand-in
  list.replaceChildren(...Object.entries(facts).flatMap(([name, value]) => [
    Object.assign(document.createElement("dt"), { textContent: name }),
    Object.assign(document.createElement("dd"), { textContent: value, className: name === "SHA-256" ? "mono" : "" })]));
}

/* The kind of file the radio takes, by what its files end in. */
const imageKind = () => profile().image ?? "bf";
/* Where one project publishes a file for each board, its name says which one. */
const namedFor = name => Object.keys(RADIOS).find(id => RADIOS[id].fileName?.test(name));

/* A download may be a ZIP: finds the one file in it that is for this radio. */
async function openFirmwareFile(bytes, name) {
  if (!isZip(bytes)) return { bytes, name };
  const short = path => path.split(/[\\/]/).at(-1), { ext } = IMAGES[imageKind()], own = profile().fileName;
  const inside = zipEntries(bytes).filter(e => e.size <= 1 << 20 && e.name.toLowerCase().endsWith("." + ext.toLowerCase()) && !/^__MACOSX/.test(e.name));
  const files = [];
  for (const entry of inside) files.push({ name: short(entry.name), bytes: await entry.read() });
  for (const file of files) file.madeFor = madeForRadio(await sha256Hex(file.bytes));
  const known = files.filter(file => file.madeFor && fitsRadio(file.madeFor));
  const fit = known.length ? known : files.filter(file => !file.madeFor && (!own || own.test(file.name)));
  if (!fit.length) throw new Error(`There is no firmware for the ${profile().name} in ${name}.`);
  if (fit.length > 1) throw new Error(`${name} holds more than one file for this radio: ${fit.map(file => file.name).join(", ")}. Unpack it and open the one you want.`);
  return fit[0];
}

async function chooseFirmware(bytes, label) {
  const sha = await sha256Hex(bytes), [, name, more = {}] = KNOWN_FIRMWARE[sha] ?? [], { knownOnly } = profile();
  let image = more.kind ? null : knownOnly ? { region: bytes, system: null } : imageKind() === "dat" ? parseDat(bytes) : parseFirmware(bytes, imageKind());
  const madeFor = madeForRadio(sha), named = name ? undefined : namedFor(label);
  if (madeFor && !fitsRadio(madeFor)) {
    throw new Error(`${label} is ${name}, made for the ${RADIOS[madeFor].name}. The CPS is set to ${profile().name}. The wrong firmware can stop a radio from working, so it wasn't kept.`);
  }
  if (named && named !== radioId()) {
    throw new Error(`By its name, ${label} is for the ${RADIOS[named].name}. The CPS is set to ${profile().name}. The wrong firmware can stop a radio from working, so it wasn't kept.`);
  }
  if (knownOnly && !name) throw new Error(`BaoForge only sends a ${profile().name} files it knows, and ${label} isn't one of them. The wrong one can leave this radio dead.`);
  image ??= await specialFirmware(more.kind, bytes);
  firmwareChoice = { label, bytes, sha, image, madeFor, known: Boolean(name), factory: Boolean(more.factory), then: more.then ?? "", kind: more.kind };
  $("fwReady").checked = false;          // the check is for this file, not the one before it
  renderFirmwareList();
  firmwareFacts({ "Ready to flash": label, ...(name ? { Recognized: `${name[0].toUpperCase()}${name.slice(1)}` } : {}), Size: `${bytes.length.toLocaleString()} bytes${more.kind ? "" : ` in ${firmwareBlocks(image)} packets`}`, "SHA-256": sha });
  refreshAppsControls();
}
/* A file the user chose, on its own or in a ZIP. */
async function openFirmware(bytes, name) {
  const file = await openFirmwareFile(bytes, name);
  if (KNOWN_FIRMWARE[await sha256Hex(file.bytes)]?.[2]?.rebuild && radioId() === "mini") {
    const item = FIRMWARE_FILES.find(f => f.id === "mini");
    file.bytes = miniBackToStock(await getFirmwareFile(item, appsStatus), file.bytes);
    if (!KNOWN_FIRMWARE[await sha256Hex(file.bytes)]) throw new Error("The file made from it isn't the one that is known to work, so it wasn't kept.");
  }
  await chooseFirmware(file.bytes, file.name);
  const { known } = firmwareChoice;
  appsStatus(known ? `${file.name} is ready to flash.`
    : `BaoForge doesn't know this file, so it can't tell which radio it's for. Flash ${file.name} only if its project says it's for the ${profile().name}.`, known ? "ok" : "warn");
}

const bundledFirmware = () => BUNDLED_FIRMWARE[radioId()] ? JSON.parse(BUNDLED_FIRMWARE[radioId()]) : null;
function bundledBaseline() {
  const bundled = bundledFirmware();
  return bundled && { name: bundled.name, sha256: bundled.sha256, version: bundled.version };
}

async function loadBundledFirmware() {
  const id = radioId(), bundled = bundledFirmware();
  if (!bundled) {
    firmwareFacts({ Firmware: "None in this build. Open a file." });
    return;
  }
  const bytes = fromBase64(bundled.b64);
  if (await sha256Hex(bytes) !== bundled.sha256) throw new Error("The bundled firmware is damaged. Open a file.");
  if (radioId() !== id) return;           // another radio was chosen meanwhile
  await chooseFirmware(bytes, bundled.name);
  firmwareChoice.included = true;         // nobody picked it
}

/* ---------- choosing a UI ---------- */
const UI_PAGES = { home: "Home screen", vfo: "Home screen on a frequency", dual: "Home screen with dual watch", menu: "Menu" };
const uiCache = {};
/* A radio that uses another's set has only its own firmware files, by the UI's id. */
const uiChoices = () => uiCache[radioId()] ??= (() => {
  const id = radioId(), all = JSON.parse(BUNDLED_UIS[setOf()] ?? "[]");
  if (setOf() === id) return all;
  const own = JSON.parse(BUNDLED_UIS[id]);
  return all.filter(ui => own[ui.id]).map(ui => ({ ...ui, ...own[ui.id] }));
})();
let uiColors = "";                // the key of the theme the UIs are shown in, or "" for each one's own
const uiShown = {};               // which of its four color schemes a UI is shown in, if not its first choice
const uiSet = ui => UI_THEMES[ui.id].map(name => themeRecord(themeLibrary().find(theme => theme.name === name)));
const uiOwn = ui => UI_THEMES[ui.id].indexOf(ui.theme);

/* A screenshot in a theme's colors. Its pixels are runs of [length, index]: a theme color, a mix of two
   (the screenshot's own list, or the same ones as MIXES in build_uis.py), or a fixed color of the startup picture,
   which light themes hide. */
const UI_MIXES = [["text", "dim", 8], ["card", "card_hi", 8], ["dim", "accent", 8]];
function uiPixels(shots, page, record) {
  const theme = THEME_KEYS.map((_, i) => record[i * 2] | record[i * 2 + 1] << 8);
  // k sixteenths of the way from a to b, as the firmware's blend does it.
  const mix = ([a, b, k]) => {
    const [x, y] = [a, b].map(key => theme[THEME_KEYS.indexOf(key)]);
    return [[11, 31], [5, 63], [0, 31]].reduce((all, [at, bits]) => all | (x >> at & bits) * (16 - k) + (y >> at & bits) * k >> 4 << at, 0);
  };
  const look = [...theme, ...(shots.mixes ?? UI_MIXES).map(mix)];
  look.push(...shots.fixed.map(color => theme[0] >> 15 ? theme[0] : color));
  const { width, height } = artSize(), runs = fromBase64(shots.pages[page]), pixels = new Uint16Array(width * height);
  for (let i = 0, at = 0; i < runs.length; at += runs[i], i += 2) pixels.fill(look[runs[i + 1]], at, at + runs[i]);
  return pixels;
}
function drawUi(canvas, shots, page, record) {
  const { width, height } = artSize(), ctx = canvas.getContext("2d"), image = ctx.createImageData(width, height);
  uiPixels(shots, page, record).forEach((word, i) => {
    image.data.set([Math.round((word >> 11) * 255 / 31), Math.round((word >> 5 & 63) * 255 / 63), Math.round((word & 31) * 255 / 31), 255], i * 4);
  });
  ctx.putImageData(image, 0, 0);
}
const uiTheme = ui => themeRecords().find(record => themeKey(record) === uiColors)
  ?? uiSet(ui)[uiShown[ui.id] ?? uiOwn(ui)];

/* Only chooses the file. It is flashed with the button below, like any other firmware. */
async function chooseUi(id) {
  if (!has("uiChoices")) throw new Error(`This CPS has no UIs for the ${profile().name}.`);
  const ui = uiChoices().find(choice => choice.id === id);
  const bytes = fromBase64(ui.b64);
  if (await sha256Hex(bytes) !== ui.sha256) throw new Error(`The ${ui.name} UI in this CPS is damaged, so it wasn't chosen.`);
  await chooseFirmware(bytes, `${ui.name} UI`);
  appsStatus(`${ui.name} UI chosen. Go on with step 3. Your channels, settings and apps stay as they are.`, "ok");
}
/* Puts a UI's four color schemes in the radio's four theme places and makes the one shown the theme in use.
   Any other theme the UIs are shown in goes in the first place alone. */
function useUiColors(ui) {
  if (appearance && !appearance.themes) throw new Error("The firmware on this radio can't load colors. Flash the UI first, then read Appearance and pick the colors.");
  const record = uiTheme(ui);
  if (uiColors) { chooseTheme(0, themeKey(record)); $("radioTheme").value = "0"; }
  else chooseThemeSet(uiSet(ui), uiShown[ui.id] ?? uiOwn(ui));
  renderAppearance();
  appsStatus(`${uiColors ? `${themeLabel(record)} is ready for theme place 1` : `${ui.name}'s four color schemes are ready to replace the radio's four themes, with ${themeLabel(record)} in use`}. Flash the UI first, then open Appearance and choose Write and verify.`, "ok");
}
function renderUiChoices() {
  const list = $("uiList"), choices = has("uiChoices") ? uiChoices() : [];
  if (!choices.length) $("uiPanel").hidden = true;
  if (!choices.length || !list.replaceChildren || !document.createElement || !globalThis.Option) return;   // test harness stand-in
  const colors = $("uiColors"), focused = document.activeElement?.dataset?.ui;
  colors.innerHTML = `<option value="">Each UI's own colors</option>${themeOptions()}`;
  colors.value = uiColors;
  if (colors.selectedIndex < 0) colors.value = uiColors = "";
  colors.disabled = busy;
  const button = (ui, kind, text, run, off) => {
    const b = make("button", { type: "button", textContent: text, disabled: busy || off });
    b.dataset.ui = `${kind} ${ui.id}`;
    b.setAttribute("aria-label", `${text}: ${ui.name}`);
    b.addEventListener("click", async () => { try { await run(); } catch (error) { appsStatus(describeError(error), "err"); } });
    return b;
  };
  const tall = artSize().height > artSize().width;       // four upright screens, or a wide one above two smaller
  list.replaceChildren(...choices.map(ui => {
    const chosen = firmwareChoice?.sha === ui.sha256, record = uiTheme(ui);
    const shots = Object.entries(UI_PAGES).filter(([page]) => tall || page !== "vfo").map(([page, label]) => {
      const canvas = make("canvas", artSize());
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `${label} of the ${ui.name} UI in ${themeLabel(record)}`);
      drawUi(canvas, ui.shots, page, record);
      return canvas;
    });
    const schemes = uiSet(ui).map((scheme, i) => {
      const css = key => { const at = THEME_KEYS.indexOf(key) * 2, [r, g, b] = from565(scheme[at] | scheme[at + 1] << 8); return `rgb(${r} ${g} ${b})`; };
      const b = button(ui, `scheme${i}`, "", () => { uiShown[ui.id] = i; $("uiColors").value = uiColors = ""; renderUiChoices(); }, false);
      b.title = themeLabel(scheme) + (i === 3 ? ", for daylight" : "");
      b.setAttribute("aria-label", `Show ${ui.name} in ${b.title}`);
      b.setAttribute("aria-pressed", String(themeKey(scheme) === themeKey(record)));
      b.style.background = `linear-gradient(90deg, ${css("bg")} 40%, ${css("card")} 40% 55%, ${css("text")} 55% 70%, ${css("accent")} 70% 88%, ${css("ok")} 88%)`;
      return b;
    });
    return make("li", { className: chosen ? "chosen" : "" },
      make("div", { className: "ui-shots" + (tall ? " tall" : "") }, ...shots),
      make("div", {}, make("div", { className: "ui-schemes", role: "group" }, ...schemes), make("p", { className: "muted", textContent: `Shown in ${themeLabel(record)}` })),
      make("div", {}, make("h3", {}, ui.name, make("small", { textContent: ui.by })), make("p", { className: "muted", textContent: ui.about })),
      make("div", { className: "actions" }, button(ui, "use", chosen ? "Chosen" : "Use this UI", () => chooseUi(ui.id), chosen),
        button(ui, "colors", uiColors ? `Use ${themeLabel(record)}` : "Use its four colors", () => useUiColors(ui), false)));
  }));
  if (focused) [...list.querySelectorAll("button")].find(b => b.dataset.ui === focused)?.focus();
}

function showBundledFirmware() {
  if (has("bundled")) loadBundledFirmware().catch(error => { if (has("bundled")) firmwareFacts({ Firmware: describeError(error) }); });
  else firmwareFacts({ Firmware: "Nothing chosen yet. Choose it in step 2." });
}

/* ---------- firmware to download ---------- */
async function getFirmwareFile(item, status) {
  status(`Downloading ${item.name} from GitHub…`);
  const bytes = await upFetch(firmwareUrl(item), { limit: item.size, onProgress: size => progress(size / item.size) });
  if (bytes.length !== item.size || await sha256Hex(bytes) !== item.sha) throw new Error(`${item.name} doesn't match the file this CPS knows, so it wasn't kept.`);
  return bytes;
}
/* Neither of these touches the radio. */
async function firmwareDownload(item, then) {
  if (busy) return;
  setBusy(true);
  try { await then(await getFirmwareFile(item, appsStatus)); } catch (error) {
    appsStatus(error.upMissing ? `${item.name} is no longer at that address. Open its project to find it.` : describeError(error), "err");
  } finally { setBusy(false); }
}
const hasOwnApps = id => RADIOS[id].has.includes("bundled");
const useFirmware = item => firmwareDownload(item, async bytes => {
  await chooseFirmware(bytes, item.kind ? item.name : item.file);
  appsStatus(`${item.name} is downloaded, checked and ready to flash. Go on with step 3.${item.kind ? "" : item.id === radioId() ? "" : hasOwnApps(item.id) ? " Afterwards the CPS switches to it and has its apps." : ` Afterwards, install the apps from the ${item.name} project.`}`, "ok");
});
const saveFirmware = item => firmwareDownload(item, async bytes => {
  const saved = await saveFile(item.file, bytes, "application/octet-stream");
  appsStatus(saved === false ? "The file wasn't saved." : item.kind ? `Saved ${item.file}. Open it in Chrome or Edge to install ${item.name} without BaoForge, or open it here.` : `Saved ${item.file}. It's for the ${item.id === "yeti" || item.id === "kestrel" ? "UV-5RM" : RADIOS[item.id].name} only.`, saved === false ? "" : "ok");
});

/* ---------- the three steps of the Firmware page ---------- */
const FW_VIEWS = { looks: ["fwViewLooks", "uiPanel"], other: ["fwViewOther", "fwPane"], factory: ["fwViewFactory", "fwFactoryPane"] };
let fwView = "";                  // the kind of firmware shown in step 2, or "" for the first there is
/* What step 3 says for this radio. */
function firmwareSteps() {
  const now = profile(), id = radioId();
  if (firmwareChoice?.kind) return beowulfSteps(firmwareChoice.kind);
  const check = now.check ?? (id === "uv21r" ? "Check that this is the UV-21R with the NRF board. Other UV-21R boards need different firmware."
    : `Check the radio: hold 8 while turning it on. For ${now.board ?? now.name.replace(" (test)", "")} firmware the ID must read ${now.flash}.`);
  return {
    fwCheck: check + (has("comesWithCps") ? ` This is a test version that ${now.triedOn ? `has only run on ${now.triedOn}` : "nobody has run on a real radio yet"}, so flash it at your own risk.` : now.untried ? " Nobody has flashed this radio with BaoForge yet, so it's at your own risk." : ""),
    fwOff: now.off ?? "Turn the radio off.", bootStep: now.boot ?? "",
    fwGo: now.go ?? `Tick the box and flash.${has("bundled") && firmwareChoice?.known && !firmwareChoice.factory ? " Channels, settings and apps stay as they are." : ""}`,
    fwReadyText: now.ready ?? "It's the right radio, it's on and its screen is dark",
  };
}
function renderFirmwareList() {
  const list = $("fwList");
  if (!list.replaceChildren || !document.createElement || !globalThis.Option) return;   // test harness stand-in
  const button = (text, name, run, off = false) => {
    const b = make("button", { type: "button", textContent: text, disabled: busy || off });
    b.setAttribute("aria-label", `${text}: ${name}`);
    b.addEventListener("click", run);
    return b;
  };
  const row = (item, fits) => {
    const chosen = firmwareChoice !== null && firmwareChoice?.sha === item.sha, by = make("small", { textContent: `by ${item.by}${item.date ? `, ${item.date}` : ""}` });
    const about = item.about + (item.page ? ` Download ${item.file} there, then open it here.` : "") + (fits ? "" : ` ${RADIOS[item.id].flash ? `Hardware ID ${RADIOS[item.id].flash}.` : `For the ${RADIOS[item.id].name}.`}`);
    const address = item.page ?? (item.repo && `https://github.com/${item.repo}`);
    const actions = item.page ? [webLink(item.page, "Go to the download", "button"), button("Open the file", item.name, () => $("fwFile").click())]
      : [...(fits ? [button(chosen ? "Chosen" : "Use", item.name, item.use ?? (() => useFirmware(item)), chosen)] : []), ...(item.repo && item.kind !== "back" ? [button("Save file", item.name, () => saveFirmware(item))] : [])];
    return make("li", { className: chosen ? "chosen" : "" },
      make("div", {}, make("h3", {}, address ? webLink(address, item.name) : item.name, by), make("p", { className: "muted", textContent: about })),
      make("div", { className: "actions" }, ...actions));
  };
  const { mine, others, pages } = firmwareChoices(), own = bundledFirmware(), now = profile(), certain = radioCertain();
  const included = own ? [{ id: radioId(), name: own.title, by: "this project", about: `${has("comesWithCps") ? `Included in this CPS. ${now.triedOn ? `So far it has run on ${now.triedOn}.` : "Not tried on a real radio yet."}` : "The newest, included in this CPS."} Comes without apps.`, sha: own.sha256, use: showBundledFirmware }] : [];
  const all = [...included, ...mine.filter(item => item.sha !== own?.sha256), ...pages];
  const rows = all.filter(item => !item.factory).map(item => row(item, true)), factory = all.filter(item => item.factory).map(item => row(item, true));
  list.replaceChildren(...rows);
  $("fwFactory").replaceChildren(...factory);
  $("fwOthers").replaceChildren(...others.map(item => row(item, false)));
  $("fwListNote").textContent = rows.length ? "Each file is checked before it can be used." : `Nobody has published other firmware for the ${now.name} yet. You can open a file yourself.`;

  /* Step 1 */
  $("fwRadioName").textContent = certain ? now.name : "Not chosen yet";
  $("fwRadioAbout").textContent = !certain ? "Different radios need different firmware. The wrong one can stop a radio from working."
    : now.untried ? `BaoForge can flash this radio, but nobody has tried it on a real one yet.${now.flashOnly ? " For its channels, use CHIRP or its firmware's own project." : ""}` : `Its firmware is for radios with the ID ${now.flash}.`;
  $("fwRadioChange").textContent = certain ? "Change radio" : "Find my radio";
  $("fwRadioChange").className = certain ? "" : "primary";
  $("fwBackup").hidden = !certain || !has("factoryBackup");
  $("proMove").hidden = !certain || radioId() !== "rhpro";
  for (const id of ["fwChoose", "fwPut"]) $(id).hidden = !certain;

  /* Step 2 */
  const there = { looks: has("uiChoices"), other: rows.length > 0 || !factory.length, factory: factory.length > 0 };
  const view = there[fwView] ? fwView : Object.keys(there).find(name => there[name]);
  for (const [name, [tab, pane]] of Object.entries(FW_VIEWS)) {
    $(tab).hidden = !there[name];
    $(tab).setAttribute("aria-pressed", String(name === view));
    $(pane).hidden = name !== view;
  }
  $("fwViews").hidden = Object.values(there).filter(Boolean).length < 2;
  $("fwChosen").hidden = !firmwareChoice;
  $("fwChosenName").textContent = firmwareChoice ? `Chosen: ${firmwareChoice.label}` : "";

  /* Step 3 */
  for (const [id, text] of Object.entries(firmwareSteps())) $(id).textContent = text;
  $("fwUnknown").hidden = !firmwareChoice || firmwareChoice.known;
  $("fwUnknown").textContent = firmwareChoice && !firmwareChoice.known ? `BaoForge doesn't know ${firmwareChoice.label}. Only flash it if you're sure it was made for the ${now.name}. The wrong firmware can stop a radio from working.` : "";
  $("fwFlash").textContent = { beowulf: "Install Beowulf", back: "Put it back" }[firmwareChoice?.kind] ?? "Flash firmware";
  $("fwBack").textContent = firmwareChoice?.kind ? beowulfBack(firmwareChoice.kind) : factory.length ? "To go back to the factory firmware later, choose it in step 2." : "Nobody has published the factory firmware for this radio, so there is no way back to it.";
}

async function runAppsAction(kind) {
  if (kind === "flash") {
    // The bootloader speaks its own protocol, so this doesn't go through withLink.
    if (firmwareChoice?.kind) return flashSpecial();
    if (busy) return;
    let started = false;
    setBusy(true);
    $("flashedNext").hidden = true;
    try {
      needCertain();
      const { image, then, factory } = firmwareChoice, now = profile(), apps = now.pages.includes("apps") && !factory;
      appsStatus(now.wakes ? "Looking for the radio…" : `Flashing ${firmwareChoice.label}. Don't touch the radio or the cable.`);
      const send = { ufw: (port, { region }, ...more) => flashMini(port, region, ...more), dat: (port, { region }, ...more) => flashV2(port, region, ...more) }[imageKind()] ?? flashFirmware;
      await send(await getPort(), image, f => { started = true; progress(f); },
        { keys: now.wakes ? now.go : now.boot, wake: now.wakes ? { look: 8000, find: 150000, every: 30 } : null, onStatus: text => appsStatus(text) });
      $("fwReady").checked = false;
      firmwareChoice.note = "";
      const { madeFor } = firmwareChoice, other = madeFor && madeFor !== radioId();
      if (other) { chooseRadio(madeFor); savedRadio(madeFor); }
      appsStatus(`Firmware written, and the radio is restarting. ${other ? `The CPS is now set to ${profile().name}. ` : ""}${then || (apps ? "When it shows its normal screen, open the Apps page and read the slots." : "Wait for its normal screen.")}`, "ok");
      $("flashedNext").hidden = !apps;
      if (apps) $("flashedNext").scrollIntoView?.({ block: "center" });
    } catch (error) {
      appsStatus(describeError(error) + (started ? " The firmware is incomplete, so the radio won't start normally yet. It can still be flashed: do the steps again." : ""), "err");
    } finally { setBusy(false); }
    return;
  }
  return radioAction("appsStatus", "Reading the app slots…", async link => {
    if (kind === "read") {
      slotState = await readSlotState(link, progress);
      const missing = permanentSlot() < 0;
      slotPlan = lockSettings(slotPlan);
      const added = missing && slotPlan.includes(`app:${PERMANENT_APP}`);
      if (stagedApps.length) placeStaged();
      else appsStatus(`Slots read. The radio is restarting. ${added ? `${PERMANENT_APP} is always installed and wasn't on this radio, so it's in the plan. ` : ""}Choose what each slot should hold, then write.`, "ok");
      return;
    }
    needCertain();
    const result = await applySlotPlan(link, appsStatus, progress);
    slotState = result.state;
    slotPlan = Array(slotCount()).fill("keep");
    slotBackups = {};
    stagedApps = [];
    appsStatus(result.written.length
      ? `Wrote and checked slot${result.written.length > 1 ? "s" : ""} ${result.written.map(s => s + 1).join(", ")}. Backup: ${result.backup}. The radio is restarting.`
      : "The radio already matches this plan. Nothing was written.", "ok");
  });
}

/* Install the named apps, and always SETTINGS, and empty every other slot. An app the radio already has stays in
   its slot (an update there keeps its saved data); the rest fill the remaining slots in order. */
function presetPlan(names, state = slotState) {
  const wanted = [...new Set([PERMANENT_APP, ...withPartners(names)])].filter(name => catalogApp(name));
  const plan = Array(slotCount()).fill(null), home = permanentSlot(state);
  if (home >= 0 && !wanted.includes(PERMANENT_APP)) plan[home] = "keep";
  if (state) {
    for (let slot = 0; slot < slotCount(); slot++) {
      const name = state[slot] && state[slot].name;
      if (wanted.includes(name) && !plan.includes(`app:${name}`)) plan[slot] = `app:${name}`;
    }
  }
  const placed = new Set(plan.filter(Boolean));
  const rest = wanted.filter(name => !placed.has(`app:${name}`));
  for (let slot = 0; slot < slotCount(); slot++) {
    if (!plan[slot]) plan[slot] = rest.length ? `app:${rest.shift()}` : "empty";
  }
  return plan;
}

function presetSlots(names) {
  slotPlan = presetPlan(names);
  renderSlots();
  renderPending();
}

/* Downloaded apps: an app the radio has is updated in its slot, a new one goes in an empty slot,
   and nothing already there is replaced. What finds no room is returned in left, both halves of an app that has two. */
function placeApps(names, plan, state) {
  let next = [...plan];
  const left = [];
  const place = (name, into) => {
    let slot = into.indexOf(`app:${name}`);
    if (slot < 0) slot = state.findIndex((now, i) => now.name === name && into[i] === "keep");
    if (slot < 0) slot = state.findIndex((now, i) => (now.empty && into[i] === "keep") || into[i] === "empty");
    if (slot >= 0) into[slot] = `app:${name}`;
    return slot >= 0;
  };
  for (const name of new Set(names)) {
    const halves = withPartners([name]).filter(half => half === name || catalogApp(half));
    if (left.includes(name)) continue;
    const tried = [...next];
    if (halves.every(half => place(half, tried))) next = tried; else left.push(...halves);
  }
  return { plan: next, left };
}
/* Firmware chosen along with apps still needs its own instruction. It comes first: flash, then the apps. */
const firmwareNote = () => firmwareChoice?.note ? firmwareChoice.note + " " : "";

function placeStaged() {
  const { plan, left } = placeApps(stagedApps, slotPlan, slotState);
  const placed = stagedApps.filter(name => !left.includes(name)).length;
  slotPlan = plan;
  stagedApps = [];
  appsStatus(firmwareNote() + (placed ? `${placed} downloaded app${placed > 1 ? "s are" : " is"} in the plan. Check the slots, then write.` : "")
    + (left.length ? ` No free slot for ${left.join(", ")}. Choose a slot for ${left.length > 1 ? "them" : "it"} below.` : ""), left.length ? "warn" : "ok");
}

function needBundled() {
  if (!has("bundled")) throw new Error(`These downloads are for another radio, and the CPS is set to ${profile().name}. Nothing was kept.`);
}
/* Both only choose. Nothing reaches the radio until its button on this page is pressed. */
function stageApps(apps, source) {
  needBundled();
  needOwnReleases();
  const checked = apps.map(({ name, bytes }) => {
    const info = parsePackage(bytes);
    if (!info || info.size !== bytes.length) throw new Error(`${name} isn't an app package for this radio.`);
    return bytes;
  });
  const names = checked.map(bytes => addToCatalog(bytes, source).name);
  stagedApps = [...new Set([...stagedApps, ...names])];
  showPage(firmwareChoice?.note ? "firmware" : "apps");       // firmware that came along is flashed first
  if (slotState) placeStaged();
  else appsStatus(`${firmwareNote()}${names.join(", ")} from ${source} ${names.length > 1 ? "are" : "is"} ready. Read the slots to see where ${names.length > 1 ? "they go" : "it goes"}.`);
  renderSlots();
  renderPending();
}
/* The releases on the Updates page are another radio's. */
function needOwnReleases() {
  if (has("comesWithCps")) throw new Error(`Those files are made for another radio. New ${profile().name} firmware comes with new versions of the CPS.`);
}
async function stageFirmware({ name, bytes, sha256, source }) {
  needBundled();
  needOwnReleases();
  if (await sha256Hex(bytes) !== String(sha256).toLowerCase()) throw new Error(`${name} doesn't match its published SHA-256, so it wasn't kept.`);
  await chooseFirmware(bytes, `${name} (${source})`);
  $("fwReady").checked = false;
  showPage("firmware");
  firmwareChoice.note = `${name} from ${source} is ready. Put the radio in its bootloader, then flash it on the Firmware page.`;
  appsStatus(firmwareChoice.note);
  refreshAppsControls();
}

/* Called once by the page's wiring. */
function wireApps() {
  slotPlan = Array(slotCount()).fill("keep");
  $("slotsRead").addEventListener("click", () => runAppsAction("read"));
  $("slotsWrite").addEventListener("click", () => runAppsAction("write"));
  $("fwFlash").addEventListener("click", () => runAppsAction("flash"));
  $("fwReady").addEventListener("change", refreshAppsControls);
  $("factoryBackup").addEventListener("click", backUpFactoryRadio);
  $("fwContinue").addEventListener("click", () => $("fwPut").scrollIntoView({ block: "start", behavior: "smooth" }));
  $("flashedApps").addEventListener("click", () => { $("flashedNext").hidden = true; showPage("apps"); $("appsTitle").focus?.(); });
  for (const [name, [tab]] of Object.entries(FW_VIEWS)) $(tab).addEventListener("click", () => { fwView = name; renderFirmwareList(); });
  wirePro();
  $("uiColors").addEventListener("change", e => { uiColors = e.target.value; renderUiChoices(); });
  $("fwPick").addEventListener("click", () => $("fwFile").click());
  onFile("fwFile", appsStatus, async file => {
    await openFirmware(new Uint8Array(await file.arrayBuffer()), file.name);
  });
  $("slotsNone").addEventListener("click", () => presetSlots([]));
  $("slotsStandard").addEventListener("click", () => presetSlots(standardApps()));
  $("slotsReset").addEventListener("click", () => { slotPlan = Array(slotCount()).fill("keep"); renderSlots(); renderPending(); });
  $("slotsAdd").addEventListener("click", () => $("slotsAddFile").click());
  $("slotsAddFile").addEventListener("change", async e => {
    const files = [...e.target.files], names = [], problems = [];
    e.target.value = "";
    for (const file of files) {
      try {
        const { app, warning } = addAppFile(new Uint8Array(await file.arrayBuffer()), file.name);
        names.push(app.name);
        if (warning) problems.push(warning);
      } catch (error) { problems.push(describeError(error)); }
    }
    if (!files.length) return;
    appsStatus([names.length ? `Opened ${names.join(", ")}. Choose a slot for ${names.length > 1 ? "each" : "it"}, and only use apps made for the ${profile().name}.` : "", ...problems].filter(Boolean).join(" "), problems.length ? "warn" : "ok");
    renderSlots();
  });
  $("slotsRestore").addEventListener("click", () => $("slotsRestoreFile").click());
  onFile("slotsRestoreFile", appsStatus, async file => {
    slotBackups = unpackSlotBackup(new Uint8Array(await file.arrayBuffer()));
    const slots = Object.keys(slotBackups);
    for (const slot of slots) slotPlan[slot] = "backup";
    slotPlan = lockSettings(slotPlan);
    const held = slots.filter(slot => slotPlan[slot] !== "backup").length;
    appsStatus(`Loaded ${slots.length} slot${slots.length === 1 ? "" : "s"} from ${file.name}. ${held ? `${PERMANENT_APP} is permanent and stays in slot ${permanentSlot() + 1}, so ${held} of them won't be restored. ` : ""}Write apps to put ${slots.length === 1 ? "it" : "them"} back.`);
  });
  if (!firmwareChoice) showBundledFirmware();
}
