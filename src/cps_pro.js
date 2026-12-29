/* ---------- a UV-5RH PRO, from Baofeng's firmware to the Radio Mod ---------- */
/* build.py puts this file into the CPS page. The steps, addresses and checks are those of the UV-5RH PRO Radio Mod's own
   scripts (stock_backup.py and commission_new_radio.py, GPL-3.0). Baofeng's data, with this radio's own calibration, is
   below PRO_OWN and from PRO_TAIL on. It is only read. The setup firmware itself refuses writes there. */
const PRO_CONFIG = 0xC000, PRO_FLASH = 0x200000, PRO_OWN = 0x190000, PRO_TAIL = 0x1FE000;
const PRO_MARK = 0x19B000, PRO_SLOTS = 0x1A0000, PRO_LOGO = 0x1E8000, PRO_LOGO_BYTES = 40960, PRO_BLOCK = 512;
const PRO_CHANNELS = 1016, PRO_OLD_CHANNELS = 640, PRO_OLD_RECORD = 48;
const PRO_STATUS = 0x49, PRO_READ = 0x64, PRO_START = 0x58, PRO_COMMIT = 0x59, PRO_LOGO_WRITE = 0x6C;
/* The project's starting settings: its own look and keys, transmit bands unlocked, no saved position, the ID UV-5RH. */
const PRO_SETTINGS = "030100000000000108010500020100000202000005e909050209000600090201ffffff7fffffff7f4944010655562d3552480000000000000000000000000000000000545a31e000";
const PRO_TUNE = [41, 34, 34, 41, 34, 34, 41, 34, 42, 34];

/* ---------- reading Baofeng's firmware ---------- */
async function readProStock(serialPort, onProgress = () => {}, { answer = 1000, pause = 1000 } = {}) {
  for (const rate of [115200, 19200]) {
    const link = new SteadyLink(serialPort);
    await link.open(rate);
    try {
      const ask = async (bytes, n, ms = 6000) => {
        link.buf.length = 0;
        await link.writer.write(Uint8Array.from(bytes));
        return link.take(n, performance.now() + ms);
      };
      const stopped = () => new Error("The radio stopped answering. Nothing on it was changed. Turn it off and on, and try again.");
      const accepted = async bytes => { if ((await ask(bytes, 1))?.[0] !== V2_ACK) throw stopped(); };
      if ((await ask([...Array(12).fill(0), 0xFF, 0xFF, 0xFF, 0xFF], 1, answer))?.[0] !== V2_ACK) { await new Promise(res => setTimeout(res, pause)); continue; }
      await accepted([...latin("PROGRAM"), 0]);
      await accepted(Array(8).fill(0xFF));
      if (!await ask(latin("INFORMATION"), 16)) throw stopped();
      await accepted(latin("R"));
      const image = new Uint8Array(PRO_CONFIG);
      for (let at = 0; at < PRO_CONFIG; at += 4096) {
        const got = await ask([0x52, at >> 8, at & 255, 0], 4100);
        if (!got || (got[0] !== 0x52 && got[0] !== 0x57) || got[1] !== at >> 8 || got[2] !== (at & 255) || got[3]) throw stopped();
        image.set(got.slice(4), at);
        onProgress((at + 4096) / PRO_CONFIG);
      }
      await ask([...latin("END"), 0], 1);
      return image;
    } finally { await link.close(); }
  }
  throw new Error("The radio didn't answer. It has to be on, at its normal screen, with Baofeng's own firmware. A radio that runs the Radio Mod already doesn't need this step.");
}
const proVersion = (image, at) => String.fromCharCode(...image.subarray(at, at + 8)).split(/[\xff\0]/)[0];
/* There is no way back, so the one kind of PRO this has worked on is checked before anything is flashed. */
function checkProStock(image) {
  const [firmware, hardware] = [proVersion(image, 0x50), proVersion(image, 0x58)];
  if (image.length !== PRO_CONFIG || !/^v\d/.test(firmware)) throw new Error("That isn't a copy of a UV-5RH PRO with Baofeng's firmware.");
  if (firmware !== "v1_0_09" || hardware !== "v1_0_0") {
    throw new Error(`This PRO has firmware ${firmware} and hardware ${hardware || "unknown"}. The Radio Mod is only proven on v1_0_09 with v1_0_0. On another one the transmitter stays off, and there is no way back, so don't flash it.`);
  }
}

/* ---------- what gets written ---------- */
/* A factory tone is four digits, or 8 and a DCS code, or C and an inverted one. null: not a tone this knows. */
function proTone(high, low) {
  const value = high << 8 | low, dcs = value & 0x8000, digits = (value & 0x3FFF).toString(16).padStart(dcs ? 3 : 4, "0");
  if (!value || value === 0xFFFF) return 0;
  if (dcs) return DCS_CODES.includes(digits) ? dcsCode(digits, value & 0x4000 ? "R" : "N") : null;
  return /^\d+$/.test(digits) && value < 0x4000 && +digits >= 600 && +digits <= 2600 ? +digits : null;
}
/* One channel in the Radio Mod's layout, or the reason it can't be moved. */
function proChannel(raw, scan) {
  const digits = part => part.every(b => b >> 4 < 10 && (b & 15) < 10), rx = raw.subarray(0, 4), tx = raw.subarray(4, 8);
  if (!digits(rx) || !rx.some(Boolean)) return { problem: "was left out: its receive frequency can't be read" };
  if (!tx.every(b => b === 0xFF) && !digits(tx)) return { problem: "was left out: its transmit frequency can't be read" };
  const [rxTone, txTone] = [proTone(raw[8], raw[9]), proTone(raw[10], raw[11])];
  if (rxTone === null || txTone === null) return { problem: "was left out: its tone isn't a standard one" };
  const record = new Uint8Array(REC), nameEnd = raw.subarray(32).findIndex(b => !b || b === 0xFF);
  const name = raw.subarray(32, nameEnd < 0 ? PRO_OLD_RECORD : 32 + nameEnd), plain = name.filter(b => b < 128);
  record.set(rx);
  record.set(raw[19] & 0x20 ? [0xFF, 0xFF, 0xFF, 0xFF] : tx.some(Boolean) ? tx : rx, 4);
  record.set([rxTone & 255, rxTone >> 8, txTone & 255, txTone >> 8, 0x1F], 8);
  record[14] = [1, 2, 0, 0][raw[16] & 3];
  record[15] = (raw[16] & 4 ? 0 : 0x40) | (scan ? 4 : 0);
  record.set(plain.subarray(0, 12), 20);
  return { record, problem: plain.length < name.length ? "lost part of its name: the Radio Mod only has plain letters" : "" };
}
function proPlan(memory) {
  const channels = new Uint8Array(PRO_CHANNELS * REC).fill(0xFF), active = [], notes = [];
  for (let n = 0; n < PRO_OLD_CHANNELS; n++) {
    const marked = table => !(memory[table + (n >> 3)] & 1 << n % 8), at = 0x80 + n * PRO_OLD_RECORD;
    if (!marked(0x7A20)) continue;
    const { record, problem } = proChannel(memory.subarray(at, at + PRO_OLD_RECORD), marked(0x81A0));
    if (problem) notes.push(`Channel ${n + 1} ${problem}.`);
    if (record) { channels.set(record, n * REC); active.push(n); }
  }
  const desired = new Uint8Array(SETTINGS_BYTES);
  desired.set(PRO_SETTINGS.match(/../g).map(h => parseInt(h, 16)));
  desired[3] = 0;                                  // 1 blocks transmitting
  desired.set(PRO_TUNE.flatMap(note => [note, 8]), TUNE_OFFSET);
  const inhibited = desired.slice();
  inhibited[3] = 1;
  const token = Uint8Array.from([...latin("PRO3-INITIALIZE"), ...le32(crc32(memory.subarray(0, 0x10000)))]);
  return { channels, active, notes, desired, inhibited, token };
}

/* ---------- moving it over ---------- */
class ProLink extends SteadyLink {
  /* For the two steps that mustn't be sent twice. False: no answer came. */
  async once(cmd, data, ms) {
    this.buf.length = 0;
    await this.writer.write(makeFrame(cmd, 0, data));
    const reply = await this.recvFrame(performance.now() + ms);
    if (reply?.cmd === CMD_ERROR) throw new Error("The radio refused to be set up. Turn it off and on, and try again.");
    return reply?.cmd === cmd;
  }
  async read(at, size, tick = () => {}) {
    const out = new Uint8Array(size);
    for (let done = 0; done < size; done += PRO_BLOCK) {
      const { data } = await this.send(PRO_READ, (at + done) / PRO_BLOCK);
      if (data.length !== PRO_BLOCK) throw new Error("The radio sent an unexpected reply.");
      out.set(data, done);
      tick(PRO_BLOCK);
    }
    return out;
  }
}
/* It has to be the proven kind, on the setup firmware, and not moved over before. */
async function checkProReady(link) {
  const { data } = await link.send(PRO_STATUS, 0);
  if (data.length !== 32 || String.fromCharCode(...data.subarray(0, 4)) !== "PRO2") throw new Error("This radio isn't running the setup firmware. Do step B first.");
  const chip = data[20] | data[21] << 8;
  if (!(data[24] & 2)) throw new Error("This radio has already been moved over. Go on with step D. If it doesn't transmit afterwards, turn off TX INHIBIT in its SETTINGS app.");
  if (data[26] !== 3 || !(data[24] & 1)) throw new Error("This radio isn't running the setup firmware. Do step B first.");
  if (data[4] !== 0xC4 || data[5] !== 0x60 || data[6] !== 0x15 || !data[7] || readLe32(data, 8) !== 0x412FC230 || chip !== 0x4829) {
    throw new Error(`This radio isn't the kind the Radio Mod is proven on (its radio chip says ${chip.toString(16)}). Nothing was written. Its transmitter stays off.`);
  }
}
/* stock: the copy from step A, or null. files: { apps: [{ slot, title, bytes }], logo }. keep saves the full copy, and
   throws if it can't. The radio ends a session by itself after two quiet seconds, so saving comes between two. */
async function movePro(serialPort, { stock, files, keep, onStatus = () => {}, onProgress = () => {}, times: { step } = { step: 60000 } }) {
  const total = PRO_FLASH + PRO_OWN + files.apps.length * SLOT_BYTES;
  let done = 0;
  const tick = n => onProgress(Math.min(0.99, (done += n) / total));
  const session = async run => {
    const link = new ProLink(serialPort);
    await link.open();
    try {
      await link.handshake();
      try { return await run(link); } finally { await link.end(); }
    } finally { await link.close(); }
  };
  onStatus("Reading the whole radio. This takes about 4 minutes. Don't touch the radio or the cable.");
  const memory = await session(async link => {
    await checkProReady(link);
    const first = await link.read(0, PRO_CONFIG);
    checkProStock(first);
    if (stock && !sameBytes(first, stock)) throw new Error("What this radio holds isn't what was saved in step A. It may be another radio. Nothing was written.");
    const all = await link.read(0, PRO_FLASH, tick);
    if (!sameBytes(all.subarray(0, PRO_CONFIG), first)) throw new Error("The radio didn't read the same twice, so nothing was written. Check the cable and try again.");
    return all;
  });
  await keep(memory);
  const plan = proPlan(memory);
  const wrong = what => new Error(`${what} didn't read back as written. The transmitter stays off. Do this step again.`);
  await session(async link => {
    await checkProReady(link);
    if (!sameBytes(await link.read(0, 0x10000), memory.subarray(0, 0x10000)) || !sameBytes(await link.read(PRO_TAIL, PRO_FLASH - PRO_TAIL), memory.subarray(PRO_TAIL))) {
      throw new Error("This isn't the radio that was just read. Nothing was written.");
    }
    onStatus(`Writing ${plan.active.length} channels, the apps and the settings…`);
    if (!await link.once(PRO_START, plan.token, step)) throw new Error("The radio didn't confirm the start. Turn it off and on, and do this step again.");
    for (const n of plan.active) await link.send(CMD_WRITE, n * REC, plan.channels.subarray(n * REC, (n + 1) * REC), 5000);
    await link.send(CMD_WRITE, SETTINGS_ADDR, plan.inhibited, 5000);
    if (!sameBytes((await link.read(PRO_OWN, 0x8000)).subarray(0, plan.channels.length), plan.channels)) throw wrong("The channels");
    if (!sameBytes((await link.send(CMD_READ, SETTINGS_ADDR)).data, plan.inhibited)) throw wrong("The settings");
    for (const { slot, title, bytes } of files.apps) {
      onStatus(`Writing ${title}…`);
      const whole = new Uint8Array(SLOT_BYTES).fill(0xFF);
      whole.set(bytes);
      await link.send(APP_ERASE, slot, undefined, 15000);
      for (let at = 0; at < bytes.length; at += PRO_BLOCK) await link.send(APP_WRITE, at, whole.subarray(at, at + PRO_BLOCK), 5000);
      if (!sameBytes(await link.read(PRO_SLOTS + slot * SLOT_BYTES, SLOT_BYTES, tick), whole)) throw wrong(title);
    }
    onStatus("Writing the startup picture…");
    for (let at = 0; at < PRO_LOGO_BYTES; at += PRO_BLOCK) await link.send(PRO_LOGO_WRITE, at, files.logo.subarray(at, at + PRO_BLOCK), 5000);
    if (!sameBytes(await link.read(PRO_LOGO, PRO_LOGO_BYTES), files.logo)) throw wrong("The startup picture");
    onStatus("Checking that the factory data is untouched. This takes about 3 minutes.");
    if (!sameBytes(await link.read(0, PRO_OWN, tick), memory.subarray(0, PRO_OWN)) || !sameBytes(await link.read(PRO_TAIL, PRO_FLASH - PRO_TAIL), memory.subarray(PRO_TAIL))) {
      throw new Error("The factory data isn't what it was, so the move wasn't finished. The transmitter stays off. Keep the saved copy.");
    }
    await link.once(PRO_COMMIT, Uint8Array.from(latin("PRO3-COMMIT")), step);       // the mark it leaves says whether it was done
    if (String.fromCharCode(...(await link.read(PRO_MARK, PRO_BLOCK)).subarray(0, 16)) !== "PRO3-STORAGE-v1!") throw wrong("The finished mark");
    await link.send(CMD_WRITE, SETTINGS_ADDR, plan.desired, 5000);
    if (!sameBytes((await link.send(CMD_READ, SETTINGS_ADDR)).data, plan.desired)) throw new Error("The last setting didn't stick. Go on with step D, then turn off TX INHIBIT in the radio's SETTINGS app.");
  });
  onProgress(1);
  return { channels: plan.active.length, notes: plan.notes };
}

/* ---------- its part of the Firmware page ---------- */
const PRO_SETUP = { id: "rhpro", name: "the setup firmware", file: "UV-5RH_PRO_0.14.2_FRESH_UNIT.dat", size: 98384, sha: "a3fe0c66ff2baab3d3371a58ec55d2dfebc5bd7f7852c758c195d3a9fd985fec",
  repo: PRO_REPO, commit: PRO_AT, path: "artifacts/radio-0.14.2/UV-5RH_PRO_0.14.2_FRESH_UNIT.dat" };
/* The apps for the nine slots, in order, and the startup picture. */
const PRO_APPS = [["SETTINGS", "settings", 22504, "9c6465189cd2e89cbf6a7ed107b216168c091a07afb29cae1ec08e1dfbc9601b"],
  ["CHAN MGR", "chanmgr", 7792, "0b32a8f2373e9dd84e0269e89d137b9dff0db07625da8797b3f447191f5dbb92"],
  ["SEARCH/QT SCAN", "searchqt", 3680, "7d08053981057f86aab1a57438c30c5e64e4f5bbbacb6949475fcdd9ef6b004b"],
  ["SPECTRUM", "spectrum", 6176, "0dc7fe5cea04132e6e3eece2d9285c82998439f9a3a5ac5956f0e0ab06a72f4d"],
  ["BAND SWEEP", "bandsweep", 6744, "40a689e33810b23dd1069e39f64270bb6b2145718388bea670e384fbbf9297a6"],
  ["FOX HUNT", "foxhunt", 4964, "d3e5edc1de1a9a76e9a8a5ee13e42e8f0971148435667e17d31090dd143e8bcc"],
  ["RPT FINDER", "rptfinder", 5460, "2d3d59357179ae07e1cc722f4fe0878415741c26fbe67501f8e3cf5296163d07"],
  ["TEXT", "text", 7777, "5864ae7cf0ca28824924d1920f08effd121147635bd36e7d6ff486e78528b19d"],
  ["FM", "fm", 3800, "cd9eafc05c18ef96022e0922d0d8c4a3f39079c7df6e621e7b4fedd46c94f7de"],
].map(([name, file, size, sha], slot) => ({ slot, name, size, sha, repo: PRO_REPO, commit: PRO_AT, path: `artifacts/radio-0.14.2-apps/${file}.app` }));
const PRO_PICTURE = { name: "the startup picture", size: PRO_LOGO_BYTES, sha: "48a6ac230196738f6eaeb82536720207856ad27c10259a4b89c8775bc734ef10", repo: PRO_REPO, commit: PRO_AT, path: "artifacts/radio-0.11/reaper.rgb565" };
let proStock = null;              // what step A read, or an earlier file of it

function refreshPro() {
  const off = busy || !("serial" in navigator);
  for (const id of ["proCheck", "proMoveOver", "proFinish"]) $(id).disabled = off;
  $("proFile").disabled = busy;
  $("proSetup").disabled = off || !proStock;
  $("proSetup").title = proStock ? "" : "Do step A first";
}
async function proAction(run) {
  if (busy) return;
  setBusy(true);
  try { needCertain(); await run(); } catch (error) { appsStatus(describeError(error), "err"); } finally { setBusy(false); }
}
const proCheck = () => proAction(async () => {
  appsStatus("Reading the radio. This doesn't change anything on it.");
  const image = await readProStock(await getPort(), progress);
  checkProStock(image);
  const name = `uv-5rh-pro-factory-${stamp()}.bin`;
  if (await saveFile(name, image, "application/octet-stream") === false) { appsStatus("The file wasn't saved, so step A isn't done.", "warn"); return; }
  proStock = image;
  appsStatus(`This PRO is the right kind. Its channels and settings are in ${name}. Go on with step B.`, "ok");
});
const proFlash = (item, then) => proAction(async () => {
  const bytes = await getFirmwareFile(item, appsStatus);
  await flashV2(await getPort(), parseDat(bytes).region, progress, { keys: RADIOS.rhpro.boot, onStatus: text => appsStatus(text) });
  appsStatus(then, "ok");
});
async function proSetup() {
  if (!proStock || !await ask("Flash the setup firmware?", "From here there is no way back to Baofeng's firmware. The radio only receives until step C is done.", "Flash it")) return;
  await proFlash(PRO_SETUP, "The setup firmware is on the radio. Turn it off and on normally, and go on with step C.");
}
const proMoveOver = () => proAction(async () => {
  const files = { apps: [], logo: null };
  for (const app of PRO_APPS) files.apps.push({ slot: app.slot, title: app.name, bytes: await getFirmwareFile(app, appsStatus) });
  files.logo = await getFirmwareFile(PRO_PICTURE, appsStatus);
  const name = `uv-5rh-pro-full-copy-${stamp()}.bin`;
  const { channels, notes } = await movePro(await getPort(), { stock: proStock, files, onProgress: progress, onStatus: text => appsStatus(text),
    keep: async memory => { if (await saveFile(name, memory, "application/octet-stream") === false) throw new Error("The full copy wasn't saved, so nothing was written."); } });
  appsStatus(`Moved ${channels} channels over. ${notes.join(" ")} Keep ${name}: it is the only copy of this radio's own calibration. Go on with step D.`, notes.length ? "warn" : "ok");
});
function wirePro() {
  $("proCheck").addEventListener("click", proCheck);
  $("proSetup").addEventListener("click", proSetup);
  $("proMoveOver").addEventListener("click", proMoveOver);
  $("proFinish").addEventListener("click", () => proFlash(FIRMWARE_FILES.find(f => f.id === "rhpro"), "The Radio Mod is on the radio. It restarts by itself. Check the transmit bands in its SETTINGS app before you transmit."));
  onFile("proFile", appsStatus, async file => {
    const image = new Uint8Array(await file.arrayBuffer());
    checkProStock(image);
    proStock = image;
    refreshPro();
    appsStatus(`${file.name} is from the right kind of PRO. Go on with step B.`, "ok");
  });
}
