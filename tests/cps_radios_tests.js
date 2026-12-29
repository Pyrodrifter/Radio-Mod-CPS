// Run with node --test cps_radios_tests.js after build.py. CPS_PAGE picks another page.
// Tests cps_radios.js: telling radios apart, what each firmware can do, bands, quick messages and other forks' themes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];
const fakeRadio = fs.readFileSync(path.join(__dirname, "uploader_tests.js"), "utf8").split("(async function")[0];

function run(body) {
  const controls = new Map();
  const document = { getElementById(id) {
    if (!controls.has(id)) controls.set(id, {
      value: "", textContent: "", hidden: false, checked: false, classList: { toggle() {}, add() {}, remove() {} }, showModal() { this.open = true; }, append() {},
      getContext: () => ({ clearRect() {}, putImageData() {}, fillRect() {}, fillText() {},
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }),
    });
    return controls.get(id);
  }, createElement: undefined };
  const ctx = vm.createContext({
    assert, document, navigator: { serial: {} }, performance, setTimeout, clearTimeout,
    TextEncoder, TextDecoder, ReadableStream, WritableStream, atob, btoa, crypto: globalThis.crypto,
  });
  return vm.runInContext(`
    ${script}
    ${fakeRadio}
    /* Answers the way each firmware's cps/mod.rs (or mini_app.c) does. */
    class AnyRadio extends FakeRadio {
      constructor(kind) {
        super(new Uint8Array());
        this.kind = kind;
        this.slots = ["themes", "background", "old"].includes(kind) ? 1000 : 1016;
        this.settings = new Uint8Array(SETTINGS_BYTES);
        if (kind === "yeti") this.settings[30] = 0x4C;
        this.nor = new Map();                 // 64-byte block number -> bytes, blank when missing
        this.changes = [];                    // every command that alters the radio
        this.seen = [];
        this.appSlot = null;
        this.logo = new Uint8Array(ART_BYTES).fill(0x11);
      }
      raw(block) { return this.nor.get(block) ?? new Uint8Array(64).fill(0xFF); }
      put(at, bytes) {
        for (let i = 0; i < bytes.length; i += 64) this.nor.set((at + i) / 64, Uint8Array.from(bytes.slice(i, i + 64)));
      }
      wipe(at, size) { for (let i = 0; i < size; i += 64) this.nor.delete((at + i) / 64); }
      handle(cmd, addr, data, crc, body) {
        assert.equal(crc, crc16(body));
        const ok = (bytes = []) => this.reply(this.frame(cmd, addr, [...bytes])), no = code => this.reply(this.frame(0xEE, addr, [code]));
        const k = this.kind;
        this.seen.push(cmd);
        if (![0x52, 0x4C, 0x42, 0x44, 0x4B, 0x45].includes(cmd)) this.changes.push(cmd);
        if (cmd === 0x45) return super.handle(cmd, addr, data, crc, body);
        if (cmd === 0x52 || cmd === 0x57) {
          if (addr === 0x9000 && k !== "mini") {
            if (cmd === 0x57) this.settings.set(data);
            return ok(cmd === 0x52 ? this.settings : []);
          }
          if (addr === 0xF000 && k === "themes" && cmd === 0x52) return ok(packThemeSet(defaultThemes()));
          if (addr % 32 || addr / 32 >= this.slots) return no(2);
          if (cmd === 0x52) return ok(this.flash.subarray(addr, addr + 32));
          const sector = addr >> 12;
          if (!(this.mask & 1 << sector)) { this.mask |= 1 << sector; this.flash.fill(0xFF, sector << 12, (sector + 1) << 12); this.erases.push(sector); }
          this.flash.set(data, addr);
          return ok();
        }
        if (cmd === 0x44) return ok(this.raw(addr));
        if (cmd === 0x4B && k === "pro") return ok([0]);
        if (cmd === 0x4C && !["kestrel", "mini"].includes(k)) return ok(this.logo.subarray(addr, addr + 512));
        if (cmd === 0x6C && !["kestrel", "mini"].includes(k)) { this.logo.set(data, addr); return ok(); }
        if (cmd === 0x42 && ["themes", "background"].includes(k)) return ok(addr === 0xFFFF ? [0] : new Uint8Array(512));
        if (cmd === 0x53 && !["themes", "background"].includes(k)) {
          if (addr === 0) this.wipe(0x194000, 0x1000);
          this.put(0x194000 + addr, data);
          return ok();
        }
        if (cmd === 0x54 && k === "yeti") {
          if (addr === 0) this.wipe(0x1E0000, 0x1000);
          this.put(0x1E0000 + addr, data);
          return ok();
        }
        if (cmd === 0x41 && k !== "mini") {
          if (addr >= (k === "kestrel" ? 16 : 9)) return no(2);
          this.appSlot = addr < 9 ? 0x14C000 + addr * 0x8000 : 0x1B0000 + (addr - 9) * 0x8000;
          this.wipe(this.appSlot, 0x8000);
          return ok();
        }
        if (cmd === 0x61 && k !== "mini") { this.put(this.appSlot + addr, data); return ok(); }
        return no(3);
      }
    }
    const downloads = [];
    saveFile = (name, data) => { downloads.push({ name, data }); };
    /* Channel pages draw a table, which these stand-in controls can't. */
    const noDrawing = () => { render = () => {}; document.createElement = () => ({ append() {} }); };
    const meet = async (kind, choice = "auto") => {
      port = new AnyRadio(kind);
      radioChoice = choice;
      await withLink(async link => { await link.end(); });
      return port;
    };
    const channel = (num, freq, extra = {}) => ({ num, name: "CH" + num, freq, duplex: "", offset: "0", tone: "", rtone: "88.5", ctone: "88.5", dcs: "023",
      rxdcs: "023", pol: "NN", mode: "FM", skip: "", powerRaw: 2, powerText: "", note: "", extra: null, csvRow: null, ...extra });
    const packageFor = (name, hash) => {
      const bytes = new Uint8Array(200).fill(7), view = new DataView(bytes.buffer);
      bytes.set(new TextEncoder().encode("OVL1")); view.setUint32(4, hash, true);
      bytes.fill(0, 8, 108); bytes[8] = 1; bytes.set(new TextEncoder().encode(name), 12);
      view.setUint32(28, 108, true); view.setUint32(32, 92, true);
      return bytes;
    };
    (async () => { ${body} })();
  `, ctx);
}

/* ---------- telling radios apart ---------- */
test("each firmware is recognized from its answers, with reads only", () => run(`
  const expect = { themes: "ar5rm", background: "ar5rm", plain: "uv5rm", yeti: "yeti", kestrel: "kestrel", pro: "rhpro", mini: "mini" };
  for (const [kind, id] of Object.entries(expect)) {
    radioAnswer = null;
    const radio = await meet(kind);
    assert.equal(radioAnswer, kind);
    assert.equal(radioId(), id, kind);
    assert.deepEqual(radio.changes, [], kind + " was only read");
    assert.equal(radio.ends, 1);
  }
`));

test("radios that answer alike must be chosen before apps or firmware go on them", () => run(`
  await meet("themes");
  assert.equal(radioCertain(), false, "an AR-5RM and a UV-21R answer the same");
  radioAnswer = null;
  await meet("plain");
  assert.equal(radioCertain(), false);
  radioAnswer = null;
  await meet("yeti");
  assert.equal(radioCertain(), true);
  chooseRadio("uv25");
  assert.equal(radioCertain(), true);
  await meet("plain", "uv25");
  assert.equal(radioId(), "uv25");
`));

test("a radio that isn't the chosen one is refused before anything else happens", () => run(`
  for (const [choice, kind] of [["ar5rm", "yeti"], ["uv25", "themes"], ["yeti", "plain"], ["kestrel", "plain"], ["uv21r", "background"], ["mini", "pro"]]) {
    chooseRadio(choice);
    port = new AnyRadio(kind);
    let ran = false;
    await assert.rejects(() => withLink(async () => { ran = true; }), /set to .*Nothing was written/);
    assert.equal(ran, false);
    assert.deepEqual(port.changes, []);
    assert.equal(port.ends, 1, "the radio is let go");
  }
`));

test("swapping radios clears what was read and stops the first action", () => run(`
  await meet("themes");
  await readSettings();
  editSetting("sql", 5);
  port = new AnyRadio("yeti");
  await writeSettings();
  assert.match($("settingsStatus").textContent, /different radio/);
  assert.deepEqual(port.changes, []);
  assert.equal(settingsRecord, null);
  assert.equal(Object.keys(settingEdits).length, 0);
  assert.equal(radioId(), "yeti");
  await readSettings();
  assert.ok(settingsRecord);
`));

test("a lost or garbled reply is never taken for an answer", () => run(`
  const link = { send: async () => { const e = new Error("bad crc"); e.radioCode = 1; throw e; } };
  await assert.rejects(() => identifyRadio(link), /bad crc/);
  await assert.rejects(() => identifyRadio({ send: async () => { throw new Error("Lost contact"); } }), /Lost contact/);
`));

/* ---------- what each one can do ---------- */
test("each radio offers only the pages its firmware has", () => run(`
  const pages = Object.fromEntries(Object.entries(RADIOS).map(([id, r]) => [id, r.pages]));
  for (const id in pages) { assert.ok(pages[id].includes(RADIOS[id].flashOnly ? "firmware" : "channels") && pages[id].includes("updates")); for (const p of pages[id]) assert.ok(PAGES[p], p); }
  assert.equal(pages.ar5rm.length, Object.keys(PAGES).length);
  for (const id of ["uv5rm", "plus", "uv25"]) {
    for (const p of ["settings", "keys", "appearance", "tone", "drafts", "apps"]) assert.ok(pages[id].includes(p), id + " " + p);
    for (const p of ["watch", "satellite", "picture"]) assert.ok(!pages[id].includes(p));
  }
  assert.ok(pages.uv21r.includes("picture") && pages.uv21r.join() === pages.ar5rm.join() && !pages.yeti.includes("picture"));
  assert.ok(!pages.yeti.includes("tone") && pages.yeti.includes("appearance"));
  assert.ok(!pages.kestrel.includes("appearance") && !pages.kestrel.includes("tone"));
  for (const id of ["rhpro", "mini"]) assert.equal(pages[id].join(), "channels,drafts,firmware,updates");
  chooseRadio("mini");
  port = new AnyRadio("mini");
  await readSettings();
  assert.match($("settingsStatus").textContent, /UV-5R Mini/);
  assert.deepEqual(port.changes, []);
`));

test("apps and firmware have a page each, on the same radios", () => run(`
  for (const [id, r] of Object.entries(RADIOS)) if (!r.flashOnly && !["rhpro", "mini"].includes(id)) assert.equal(r.pages.includes("apps"), r.pages.includes("firmware"), id);
  showPage("apps");
  assert.equal($("page-apps").hidden, false); assert.equal($("page-firmware").hidden, true);
  showPage("firmware");
  assert.equal($("page-apps").hidden, true); assert.equal($("page-firmware").hidden, false);
`));

test("the Apps page says why Write apps is off, and what it will write", () => run(`
  chooseRadio("ar5rm");
  refreshAppsControls();
  assert.match($("slotsWriteAbout").textContent, /Read the slots first/);
  slotPlan[1] = "app:TEXT";
  refreshAppsControls();
  assert.match($("slotsWriteAbout").textContent, /Will change slot 2.*backed up/);
  slotPlan[4] = "app:TEXT";
  refreshAppsControls();
  assert.equal($("slotsWrite").disabled, true);
  assert.match($("slotsWriteAbout").textContent, /TEXT would be in slots 2 and 5/);
`));

test("settings use each firmware's own bytes and ranges", () => run(`
  const record = new Uint8Array(SETTINGS_BYTES);
  chooseRadio("yeti");
  assert.equal(settingField("sql").max, 10);
  assert.equal(settingField("backlight").options.length, 9);
  assert.equal(settingField("save").options.length, 7);
  for (const key of ["bootscreen", "lat", "lon"]) assert.equal(settingField(key), undefined);
  assert.equal(settingValue("bright", record), 8, "an unset brightness is full");
  assert.equal(settingValue("deemph", record), 1);
  assert.equal(applySettingEdits(record, { deemph: 0 })[67], 1);
  assert.equal(applySettingEdits(record, { bright: 3 })[69], 3);
  record[30] = 0x4C;
  assert.equal(applySettingEdits(record, { sql: 10 })[30], 0x4C);
  chooseRadio("kestrel");
  assert.equal(settingField("bright").at, 55);
  assert.equal(settingValue("bright", new Uint8Array(SETTINGS_BYTES).fill(255)), 0);
  assert.equal(applySettingEdits(record, { tz: -7 })[71], 249);
  assert.equal(settingValue("tz", applySettingEdits(record, { tz: -7 })), -7);
  assert.equal(applySettingEdits(record, { colors: 4 })[70], 4);
  assert.equal(settingField("bootscreen"), undefined);
  chooseRadio("uv5rm");
  assert.equal(settingField("bright"), undefined);
  assert.equal(settingField("bootscreen").max, 2);
  for (const id in RADIOS) {
    chooseRadio(id);
    const taken = new Map();
    for (const f of settingFields()) for (let i = 0; i < (f.kind === "location" ? 4 : 1); i++) {
      assert.ok(!taken.has(f.at + i), id + ": " + f.key + " and " + taken.get(f.at + i) + " share a byte");
      taken.set(f.at + i, f.key);
      if (f.options) assert.equal(f.options.length, f.max - f.min + 1, id + " " + f.key);
    }
  }
`));

test("the page redraws after a read on every radio, whatever settings it lacks", () => run(`
  globalThis.Option = class {};
  document.createElement = () => ({ append() {}, classList: { toggle() {} } });
  Object.assign($("tuneStrip"), { replaceChildren() {}, setAttribute() {}, removeAttribute() {}, children: [] });
  for (const id in RADIOS) {
    chooseRadio(id);
    settingsRecord = new Uint8Array(SETTINGS_BYTES);
    assert.doesNotThrow(renderTune, id);
  }
`));

test("side keys list the codes each firmware runs", () => run(`
  const codes = id => { chooseRadio(id); return keyChoices("short").map(f => f.code).sort((a, b) => a - b).join(); };
  assert.equal(codes("ar5rm"), "0,1,2,3,4,5,6,7,8,10,11,12");
  assert.equal(codes("uv21r"), "0,1,2,3,4,5,6,7,8,10,11");
  for (const id of ["uv5rm", "plus", "uv25", "kestrel"]) assert.equal(codes(id), "0,1,2,3,4,5,6,7,8,10");
  assert.equal(codes("yeti"), "0,1,2,3,4,5,6,7,8,9,10");
  const five = id => { chooseRadio(id); return keyChoices("short").find(f => f.code === 5).name; };
  assert.equal(five("ar5rm"), "Broadcast FM");
  assert.equal(five("uv25"), "Text messages");
  assert.equal(five("kestrel"), "Scanner");
  assert.throws(() => applySettingEdits(new Uint8Array(SETTINGS_BYTES), { s1short: 11 }), /can't be/);
`));

test("a settings backup only goes back to the same kind of firmware", () => run(`
  await meet("yeti");
  await readSettings();
  const backup = layout => ({ format: SETTINGS_BACKUP, layout, record: btoa(String.fromCharCode(...new Uint8Array(SETTINGS_BYTES).fill(1))) });
  assert.throws(() => stageSettingsBackup(backup(undefined)), /different firmware/);
  assert.throws(() => stageSettingsBackup(backup("uv5rm")), /different firmware/);
  assert.ok(stageSettingsBackup(backup("yeti")) > 0);
  settingEdits = { sql: 4 };
  await writeSettings();
  assert.equal(JSON.parse(downloads.at(-1).data).layout, "yeti");
  assert.equal(port.settings[0], 4);
  assert.equal(port.settings[30], 0x4C);
`));

test("the UV-21R's upright screen gets upright pictures", () => run(`
  assert.deepEqual([artSize().width, artSize().height], [160, 128]);
  pendingArt = { startup: { name: "wide", bytes: new Uint8Array(ART_BYTES) } };
  chooseRadio("uv21r");
  assert.deepEqual([artSize().width, artSize().height], [128, 160]);
  assert.equal(Object.keys(pendingArt).length, 0, "a picture made for the other shape is dropped");
`));

/* ---------- apps and firmware ---------- */
test("the bundled AR-5RM apps are offered to no other radio", () => run(`
  assert.ok(appCatalog().length > 9);
  const text = catalogApp("TEXT").bytes;
  for (const id in RADIOS) {
    chooseRadio(id);
    assert.equal(appCatalog().length, { ar5rm: 39, uv21r: 21, yp07: 37, uv25mod: 39 }[id] ?? 0, id);
    if (setOf(id) !== "ar5rm") assert.throws(() => addAppFile(text, "text.app"), /AR-5RM/);
  }
  chooseRadio("uv25");
  assert.throws(() => stageApps([{ name: "text.app", bytes: text }], "release"), /another radio/);
  await assert.rejects(() => stageFirmware({ name: "x.BF", bytes: text, sha256: "", source: "release" }), /another radio/);
`));

test("SETTINGS is permanent on the UV-21R too, with its own build of it", () => run(`
  chooseRadio("ar5rm");
  const ar5rm = catalogApp("SETTINGS").bytes;
  chooseRadio("uv21r");
  const own = catalogApp("SETTINGS");
  assert.equal(own.hash, RADIOS.uv21r.abi);
  assert.ok(!sameBytes(own.bytes, ar5rm), "the AR-5RM's SETTINGS drives other hardware");
  addAppFile(packageFor("LOCATOR", RADIOS.uv21r.abi), "locator.app");
  port = new AnyRadio("themes");
  slotPlan[4] = "app:LOCATOR";
  await runAppsAction("write");
  assert.match($("appsStatus").textContent, /SETTINGS is permanent.*Choose a slot/);
  assert.deepEqual(port.changes, []);
  await runAppsAction("read");
  assert.match($("appsStatus").textContent, /SETTINGS is always installed/);
  assert.deepEqual(slotPlan.slice(0, 5), ["app:SETTINGS", "keep", "keep", "keep", "app:LOCATOR"]);
  await runAppsAction("write");
  assert.match($("appsStatus").textContent, /Wrote and checked slots 1, 5/);
  assert.ok(sameBytes(port.raw(0x14C000 / 64), own.bytes.subarray(0, 64)));
  const changes = port.changes.length;
  for (const choice of ["empty", "app:LOCATOR"]) {
    slotPlan = Array(slotCount()).fill("keep"); slotPlan[0] = choice; slotPlan[4] = "empty";
    await runAppsAction("write");
    assert.match($("appsStatus").textContent, /SETTINGS is permanent, so slot 1/);
  }
  assert.equal(port.changes.length, changes);
  // Neither radio takes the other's build of it.
  assert.throws(() => addAppFile(ar5rm, "settings.app"), /made for the AR-5RM/);
  chooseRadio("ar5rm");
  assert.throws(() => addAppFile(own.bytes, "settings.app"), /made for the UV-21R/);
  assert.ok(sameBytes(catalogApp("SETTINGS").bytes, ar5rm));
`));

test("app files from other projects can be opened and installed, Kestrel in all sixteen slots", () => run(`
  chooseRadio("kestrel");
  assert.equal(slotCount(), 16);
  assert.equal(slotAddress(8), 0x18C000);
  assert.equal(slotAddress(9), 0x1B0000);
  assert.equal(slotPlan.length, 16);
  const app = packageFor("LOCATOR", RADIOS.kestrel.abi);
  assert.equal(addAppFile(app, "locator.app").warning, "");
  slotPlan[12] = "app:LOCATOR";
  port = new AnyRadio("kestrel");
  await runAppsAction("write");
  assert.match($("appsStatus").textContent, /Wrote and checked slot 13/);
  assert.equal(slotState[12].name, "LOCATOR");
  assert.ok(sameBytes(port.raw(0x1B0000 / 64 + 3 * 512), app.subarray(0, 64)));
  chooseRadio("yeti");
  assert.equal(slotPlan.length, 9);
  assert.match(addAppFile(packageFor("PAGER", 1), "pager.app").warning, /different firmware/);
`));

test("apps aren't written while it's unsure which radio this is", () => run(`
  await meet("themes");
  slotPlan[0] = "app:TEXT";
  port = new AnyRadio("themes");
  await runAppsAction("write");
  assert.match($("appsStatus").textContent, /Choose your radio/);
  assert.deepEqual(port.changes, []);
  // Chosen before connecting, then found to be something else: the AR-5RM plan is dropped.
  radioAnswer = null; radioChoice = "auto";
  slotPlan[0] = "app:TEXT";
  port = new AnyRadio("kestrel");
  await runAppsAction("write");
  assert.deepEqual(port.changes, []);
  assert.equal(slotPlan.length, 16);
`));

test("known firmware files are held to their radio, and flashing needs a chosen one", () => run(`
  const bundled = bundledFirmware(), bytes = fromBase64(bundled.b64);
  assert.equal(KNOWN_FIRMWARE[bundled.sha256][0], "ar5rm", "the bundled baseline is in the list");
  for (const [sha, [id, name]] of Object.entries(KNOWN_FIRMWARE)) assert.ok(/^[0-9a-f]{64}$/.test(sha) && (RADIOS[id].flash || RADIOS[id].check) && name);
  chooseRadio("uv25");
  await assert.rejects(() => chooseFirmware(bytes, "baseline.BF"), /AR-5RM.*UV-25/s);
  assert.equal(firmwareChoice, null);
  chooseRadio("ar5rm");
  await chooseFirmware(bytes, "baseline.BF");
  assert.ok(firmwareChoice);
  let opened = 0;
  port = { open() { opened++; throw new Error("opened"); } };
  chooseRadio("auto");
  await chooseFirmware(bytes, "baseline.BF");
  await runAppsAction("flash");
  assert.match($("appsStatus").textContent, /Choose your radio/);
  assert.equal(opened, 0);
`));

test("the UI choices are known AR-5RM firmware, and a damaged one is refused", async () => {
  await run(`
    const choices = uiChoices();
    assert.deepEqual(choices.map(ui => ui.id), ["current", "clean", "rounded", "original", "yetifeng", "kestrel",
      "whisper", "beacon", "cockpit", "halo", "rescue", "starship", "dotboard", "mochi",
      "nixie", "stencil", "topo", "duplex", "terminal", "poster", "metro", "blueprint",
      "quartz", "carousel", "quest", "boarding", "outrun", "comic", "cassette", "dusk"]);
    chooseRadio("ar5rm");
    for (const ui of choices) {
      await chooseUi(ui.id);
      assert.equal(firmwareChoice.sha, ui.sha256);
      assert.equal(firmwareChoice.madeFor, "ar5rm", ui.name + " is in the list of known firmware");
      assert.equal($("fwReady").checked, false);
    }
    assert.equal(new Set(choices.map(ui => ui.sha256)).size, 30);
    chooseRadio("uv21r");
    assert.equal(firmwareChoice, null, "an AR-5RM file is not kept for a UV-21R");
    assert.match($("appsStatus").textContent, /Dusk UI is no longer chosen/);
    assert.ok(!uiChoices().some(ui => choices.some(other => other.sha256 === ui.sha256)), "the UV-21R has its own");
    chooseRadio("uv25");
    await assert.rejects(() => chooseUi("clean"), /no UIs for the UV-25/);
    renderUiChoices();
    assert.equal($("uiPanel").hidden, true);
  `);
  // An image that doesn't hash to what was published.
  await run(`
    chooseRadio("ar5rm");
    const before = firmwareChoice?.sha;
    sha256Hex = async () => "0".repeat(64);
    await assert.rejects(() => chooseUi("original"), /damaged/);
    assert.equal(firmwareChoice?.sha, before);
  `);
});

test("the YP07 has the AR-5RM's apps, screens and art, but its own firmware", () => run(`
  chooseRadio("ar5rm");
  const theirs = uiChoices(), apps = appCatalog(), signal = catalogApp("SIGNAL").bytes, baseline = bundledFirmware();
  chooseRadio("yp07");
  const mine = uiChoices();
  assert.deepEqual(mine.map(ui => [ui.id, ui.name]), theirs.map(ui => [ui.id, ui.name]));
  assert.deepEqual(mine[5].shots, theirs[5].shots);
  assert.equal(new Set([...mine, ...theirs].map(ui => ui.sha256)).size, 60, "no firmware file is shared");
  for (const ui of mine) {
    await chooseUi(ui.id);
    assert.equal(firmwareChoice.madeFor, "yp07", ui.name);
  }
  assert.deepEqual(apps.map(a => a.name).filter(name => !catalogApp(name)), ["APRS RX", "SIGNAL"].filter(name => apps.some(a => a.name === name)));
  assert.equal(apps.length - appCatalog().length, 2);
  assert.throws(() => addAppFile(signal, "signal.app"), /SIGNAL needs the AR-5RM's radio chip/);
  assert.throws(() => addAppFile(bundledApps("uv21r")[0].bytes, "x.app"), /made for the UV-21R/);
  assert.ok(sameBytes(addAppFile(catalogApp("TEXT").bytes, "text.app").app.bytes, bundledApps("ar5rm").find(a => a.name === "TEXT").bytes));
  assert.deepEqual(readyArt("yp07"), readyArt("ar5rm"));
  assert.equal(firmwareChoices().mine[0].sha, bundledFirmware().sha256, "the file to download is the included one");
  assert.notEqual(bundledFirmware().sha256, baseline.sha256);
  assert.throws(() => stageApps([{ name: "text.app", bytes: signal }], "release"), /another radio/);
  await assert.rejects(() => stageFirmware({ name: "x.BF", bytes: signal, sha256: "", source: "release" }), /another radio/);
`));

test("YP07 firmware never goes on an AR-5RM with the other chip, nor the reverse", () => run(`
  const all = {};
  for (const id of ["ar5rm", "uv21r", "yp07"]) { chooseRadio(id); all[id] = [bundledFirmware(), ...uiChoices()].map(f => fromBase64(f.b64)); }
  // The radio's own firmware may load by itself meanwhile, but another's is never kept.
  const kept = () => firmwareChoice?.madeFor ?? null;
  for (const id of ["ar5rm", "uv21r", "plus", "uv25"]) {
    chooseRadio(id);
    for (const bytes of all.yp07) await assert.rejects(() => chooseFirmware(bytes, "x.BF"), /made for the AR-5RM YP07/);
    assert.ok([null, id].includes(kept()), id + " keeps " + kept());
  }
  for (const id of ["yp07", "uv5rm", "yeti", "kestrel"]) {
    chooseRadio(id);
    for (const bytes of [...all.ar5rm, ...all.uv21r]) await assert.rejects(() => chooseFirmware(bytes, "x.BF"), /made for the/);
    assert.ok([null, id].includes(kept()), id + " keeps " + kept());
    await chooseFirmware(all.yp07[0], "x.BF");
    assert.equal(kept(), "yp07", "the same hardware");
  }
`));

test("the YP07 files published before are still known as YP07 files", () => {
  const old = Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, "../radios/yp07/radio.json"), "utf8")).old_firmware);
  assert.equal(old.length, 30);
  return run(`for (const sha of ${JSON.stringify(old)}) assert.equal(KNOWN_FIRMWARE[sha]?.[0], "yp07", sha);`);
});

test("a YP07 radio is read and written like an AR-5RM, once it is chosen", () => run(`
  await meet("themes");
  assert.equal(radioCertain(), false);
  assert.ok(RADIO_ANSWERS.themes.includes("yp07"));
  chooseRadio("yp07");
  port = new AnyRadio("themes");
  slotPlan[2] = "app:SPECTRUM";
  await runAppsAction("read");
  await runAppsAction("write");
  assert.match($("appsStatus").textContent, /Wrote and checked slots 1, 3/);
  port = new AnyRadio("plain");
  await assert.rejects(() => withLink(async () => {}), /still runs other firmware.*Nothing was written/s);
  assert.deepEqual(port.changes, []);
`));

test("the UV-25 has the AR-5RM's apps, but its own firmware and its own version of the ones that send by themselves", () => run(`
  const OWN = ["DIGITAL", "MORSE", "SERIAL", "SSTV"], all = {};
  for (const id of ["ar5rm", "uv21r", "yp07", "uv25mod"]) { chooseRadio(id); all[id] = [bundledFirmware(), ...uiChoices()].map(f => fromBase64(f.b64)); }
  const theirs = bundledApps("ar5rm"), mine = bundledApps("uv25mod");
  assert.deepEqual(mine.map(a => a.name), theirs.map(a => a.name), "in the same order");
  assert.deepEqual(mine.filter((a, i) => !sameBytes(a.bytes, theirs[i].bytes)).map(a => a.name).sort(), OWN);
  chooseRadio("uv25mod");
  assert.equal(uiChoices().length, 30);
  for (const ui of uiChoices()) { await chooseUi(ui.id); assert.equal(firmwareChoice.madeFor, "uv25mod", ui.name); }
  assert.equal(firmwareChoices().mine[0].sha, bundledFirmware().sha256);
  assert.equal(profile().flash, "UV25NRF"); assert.match(profile().boot, /below PTT/); assert.ok(has("comesWithCps"));
  for (const id of ["ar5rm", "uv21r", "yp07"]) for (const bytes of all[id]) await assert.rejects(() => chooseFirmware(bytes, "x.BF"), /made for the/);
  for (const name of OWN) {
    const [ours, other] = [mine, theirs].map(list => list.find(a => a.name === name).bytes);
    chooseRadio("uv25mod"); assert.throws(() => addAppFile(other, name), /made for the AR-5RM/); addAppFile(ours, name);
    for (const id of ["ar5rm", "yp07"]) { chooseRadio(id); assert.throws(() => addAppFile(ours, name), /made for the UV-25/); addAppFile(other, name); }
  }
  for (const id of ["ar5rm", "uv21r", "yp07", "uv5rm", "plus", "kestrel"]) { chooseRadio(id); for (const bytes of all.uv25mod) await assert.rejects(() => chooseFirmware(bytes, "x.BF"), /made for the UV-25/); }
  chooseRadio("uv25"); await chooseFirmware(all.uv25mod[0], "x.BF"); assert.equal(firmwareChoice.madeFor, "uv25mod", "the same hardware");
`));

test("a UV-25 is read and written like an AR-5RM, once it is chosen", () => run(`
  await meet("themes");
  assert.equal(radioCertain(), false);
  chooseRadio("uv25mod");
  port = new AnyRadio("themes");
  slotPlan[2] = "app:SSTV";
  await runAppsAction("read");
  await runAppsAction("write");
  assert.match($("appsStatus").textContent, /Wrote and checked slots 1, 3/);
  port = new AnyRadio("plain");
  await assert.rejects(() => withLink(async () => {}), /it still runs other firmware.*Nothing was written/s);
  assert.deepEqual(port.changes, []);
`));

test("a UI is shown in any theme, and its four color schemes go to the radio's four places", () => run(`
  chooseRadio("ar5rm");
  const word = (record, key) => { const i = THEME_KEYS.indexOf(key) * 2; return record[i] | record[i + 1] << 8; };
  const decoded = {};
  // Each run of a picture that is one of the ten theme colors, not a mix, has to come out as exactly that color.
  const exact = (shots, page, pixels, record) => {
    const runs = decoded[shots.pages[page]] ??= fromBase64(shots.pages[page]), want = THEME_KEYS.map(key => word(record, key));
    for (let i = 0, at = 0; i < runs.length; at += runs[i], i += 2) if (runs[i + 1] < 10 && pixels[at] !== want[runs[i + 1]]) return false;
    return true;
  };
  // While somebody is heard, many UIs use the signal color where the accent was. Beacon and Pebble put dark letters on it, and Yetifeng's
  // menu rows are a mix of two of the theme's colors.
  const colored = (ui, page, has) => ["home", "dual"].includes(page) ? (has("ok") || has("accent")) && (has("text") || ui.id === "beacon" && has("bg")) : has("text") || has("accent");
  for (const ui of uiChoices()) {
    assert.ok(THEME_LIBRARY.some(theme => theme.name === ui.theme));
    for (const { name, colors } of [...THEME_LIBRARY, ...UI_SCHEMES]) {
      const record = themeRecord({ name, colors });
      for (const page of ["home", "dual", "menu"]) {
        const pixels = uiPixels(ui.shots, page, record);
        assert.equal(pixels.length, 160 * 128);
        const has = key => pixels.includes(word(record, key)), where = ui.name + " " + page + " in " + name;
        assert.ok(exact(ui.shots, page, pixels, record), where);
        assert.ok(colored(ui, page, has), where);
      }
    }
  }
  const own = uiChoices().find(ui => ui.id === "original");
  useUiColors(own);
  assert.deepEqual(themePicks.map(themeName), ["ORIGINAL RED", "ORIG BLUE", "ORIG GREEN", "ORIG DAY"]);
  assert.equal($("radioTheme").value, "0");
  assert.deepEqual(pendingAppearance(), ["Themes", "Theme in use"]);
  assert.ok(onlyThemes());
  uiColors = themeKey(themeRecord(THEME_LIBRARY.find(theme => theme.name === "PURPLE")));
  useUiColors(own);
  assert.deepEqual(themePicks.map(themeName), ["PURPLE", "ORIG BLUE", "ORIG GREEN", "ORIG DAY"]);
  uiColors = "";
  // One whose own colors are light has them in the day place, unless another one is shown.
  const quartz = uiChoices().find(ui => ui.id === "quartz");
  useUiColors(quartz);
  assert.equal(themeName(themePicks[3]), "QUARTZ"); assert.equal($("radioTheme").value, "3");
  uiShown.quartz = 1; useUiColors(quartz);
  assert.equal($("radioTheme").value, "1"); assert.equal(themeName(uiTheme(quartz)), "QUARTZ BLUE");
  appearance = { themes: null };
  assert.throws(() => useUiColors(own), /Flash the UI first/);
`));

test("firmware moves between projects on the same radio, never to another radio", () => run(`
  const firmware = parseBf(fromBase64(bundledFirmware().b64)) && fromBase64(bundledFirmware().b64), sha = await sha256Hex(firmware);
  const tryOn = async (madeFor, id) => {
    KNOWN_FIRMWARE[sha] = [madeFor, "a test build"];
    chooseRadio(id);
    try { await chooseFirmware(firmware, "x.BF"); return true; } catch (e) { assert.match(e.message, /made for/); return false; }
  };
  assert.equal(await tryOn("kestrel", "uv5rm"), true);
  assert.equal(await tryOn("uv5rm", "yeti"), true);
  assert.equal(await tryOn("plus", "ar5rm"), false, "both show 5RHNRF, but they are different radios");
  assert.equal(await tryOn("uv25", "uv5rm"), false);
  assert.equal(await tryOn("ar5rm", "uv21r"), false);
`));

test("pictures from a backup only go back on a screen of the same shape", () => run(`
  const bytes = new Uint8Array(ART_BYTES), wide = JSON.parse(packAppearanceBackup({ startup: bytes }));
  assert.equal(wide.screen, undefined, "AR-5RM backups stay as they were");
  chooseRadio("uv21r");
  assert.throws(() => loadAppearanceBackup(wide), /another shape/);
  const upright = JSON.parse(packAppearanceBackup({ startup: bytes }));
  assert.ok(loadAppearanceBackup(upright).images.startup);
  chooseRadio("ar5rm");
  assert.throws(() => loadAppearanceBackup(upright), /another shape/);
`));

/* ---------- channels with bands ---------- */
test("uploading keeps the bands a radio already has", () => run(`
  noDrawing();
  const radio = await meet("plain", "uv25");
  radio.flash.set(encodeBand({ name: "HAM 2M", short: "2M" }), 1000 * REC);
  const kept = { ...channel(1000, "146.520000"), bands: 1 };
  radio.flash.set(encode(kept), 999 * REC);
  chans = [channel(1000, "146.520000"), channel(990, "147.000000")];   // from a file that says nothing about bands
  sourceName = "file";
  await startUpload();
  assert.ok(pendingTarget, $("notice").textContent);
  assert.equal(pendingTarget.length, 1016 * REC);
  await finishUpload();
  assert.match($("notice").textContent, /verified/);
  assert.deepEqual(decodeBands(radio.flash.subarray(0, 1016 * REC)), [{ name: "HAM 2M", short: "2M" }]);
  assert.equal(decode(radio.flash, 999).bands, 1, "still in its band");
  assert.equal(decode(radio.flash, 989).bands, 0, "a new channel is in no band");
  assert.equal(downloads[0].data.length, 1016 * REC, "the backup has the bands too");
`));

test("an AR-5RM keeps its 1000 plain channels", () => run(`
  noDrawing();
  const radio = await meet("themes", "ar5rm");
  chans = [channel(1000, "146.520000")]; sourceName = "file";
  await startUpload();
  assert.equal(pendingTarget.length, 1000 * REC);
  await finishUpload();
  assert.match($("notice").textContent, /verified/);
  assert.equal(radio.flash[999 * REC + 17], 0xFF);
`));

test("bands can be renamed, added and removed without mixing up channels", () => run(`
  await meet("plain", "uv5rm");
  chans = [channel(1, "146.520000", { bands: 0b101 }), channel(2, "147.000000", { bands: 0xFFFF })];
  bands = [{ name: "HAM", short: "HAM" }, { name: "GMRS", short: "GMRS" }, { name: "AIR", short: "AIR" }];
  setBands([{ name: "AIRBAND", short: "AIR", was: 2 }, { name: "HAM", short: "HAM", was: 0 }, { name: "MARINE", short: "SEA" }]);
  assert.equal(chans[0].bands, 0b011);
  assert.equal(chans[1].bands, 0b011, "nothing starts in the new band");
  assert.deepEqual(bands.map(b => b.name), ["AIRBAND", "HAM", "MARINE"]);
  assert.throws(() => setBands([{ name: "A", short: "A" }, { name: "A", short: "B" }]), /twice/);
  assert.throws(() => setBands([{ name: "", short: "A" }]), /name/);
  assert.throws(() => setBands(Array.from({ length: 17 }, (_, i) => ({ name: "B" + i, short: "B" }))), /16/);
  assert.equal(bands.length, 3);
`));

test("a CSV carries bands in the columns the other channel pages use", () => run(`
  await meet("plain", "uv5rm");
  chans = [channel(1, "146.520000", { bands: 0b10 }), channel(2, "147.000000", { bands: 0b11 })];
  bands = [{ name: "HAM", short: "HAM" }, { name: "GMRS/FRS", short: "GMRS" }];
  const text = exportCsv();
  assert.match(text.split("\\r\\n")[0], /,Bands,BandList$/);
  assert.match(text, /HAM=HAM\\|GMRS\\/FRS=GMRS/);
  const back = channelsFromCsv(text);
  assert.deepEqual(back.chans.map(c => c.bands), [2, 3]);
  assert.deepEqual(back.bands, bands);
  noDrawing();
  loadCsvText(text, "x.csv");
  assert.equal(exportCsv(), text, "unedited rows come back byte for byte");
  bands = null; for (const c of chans) c.bands = undefined;
  csvBase = null;
  assert.doesNotMatch(exportCsv(), /Bands/);
`));

test("bulk edit adds channels to a band and takes them out, and leaves the rest alone", () => run(`
  await meet("plain", "uv5rm");
  bands = [{ name: "HAM", short: "HAM" }, { name: "GMRS", short: "GMRS" }];
  const list = [channel(1, "146.520000", { bands: 1 }), channel(2, "147.000000")];
  assert.deepEqual(applyBulk(list, { band: { on: true, index: 1 } }), []);
  assert.deepEqual(list.map(c => c.bands), [3, 2]);
  applyBulk(list, { band: { on: false, index: 0 } });
  assert.deepEqual(list.map(c => c.bands), [2, 2]);
  assert.equal(list[0].freq, "146.520000");
`));

test("renaming a band reaches the rows of a file nobody edited", () => run(`
  noDrawing();
  await meet("plain", "uv5rm");
  chans = [channel(1, "146.520000", { bands: 1 })]; bands = [{ name: "HAM", short: "HAM" }];
  loadCsvText(exportCsv(), "x.csv");
  setBands([{ name: "HAM 2M", short: "2M", was: 0 }]);
  assert.match(exportCsv(), /,HAM 2M,HAM 2M=2M/);
`));

/* ---------- quick messages ---------- */
test("quick messages are backed up, written and read back in the radio's own form", () => run(`
  const radio = await meet("mini", "mini");
  assert.equal(quickMessages(), true);
  await runDraftAction(false);
  assert.match($("draftsStatus").textContent, /built-in/);
  $("textDrafts").value = "On my way\\nCALL ME";
  await runDraftAction(true);
  assert.match($("draftsStatus").textContent, /written and verified/, $("draftsStatus").textContent);
  const first = radio.raw(0x194000 / 64);
  assert.equal(first[0], 0x51); assert.equal(first[1], 9);
  assert.equal(String.fromCharCode(...first.subarray(2, 11)), "ON MY WAY");
  assert.equal(radio.raw(0x194000 / 64 + 2)[0], 0xFF, "the rest stay built in");
  assert.ok(downloads.length);
  await runDraftAction(false);
  assert.equal($("textDrafts").value, "ON MY WAY\\nCALL ME");
  assert.throws(() => encodeQuick(Array(11).fill("A").join("\\n")), /ten/);
  assert.throws(() => encodeQuick("A".repeat(51)), /50/);
`));

/* ---------- themes from other projects ---------- */
test("Yetifeng's themes convert to readable AR-5RM themes", () => run(`
  assert.equal(YETI_THEMES.length, 13);
  const names = new Set(themeLibrary().map(t => t.name));
  assert.equal(names.size, themeLibrary().length, "no two themes share a name");
  for (const theme of YETI_AS_AR5RM) {
    assert.deepEqual(themeWarnings(checkTheme(theme).colors), [], theme.name);
    assert.ok(names.has(theme.name));
  }
`));

test("Yetifeng's own themes are packed as its installer packs them", () => run(`
  const blob = packYetiThemes(YETI_THEMES.map(yetiRecord));
  assert.equal(blob.length, 4096);
  assert.equal(await sha256Hex(blob), "9e0d85610a0f25de8b24f39286a6854ae0a6ccf15a640c658cc3d6038957ab91");
  const back = unpackYetiThemes(blob);
  assert.deepEqual(back.map(yetiName), YETI_THEMES.map(t => t.name));
  assert.equal(unpackYetiThemes(new Uint8Array(4096).fill(255)), null);
  assert.throws(() => packYetiThemes([]), /at least one/);
`));

test("Yetifeng radios get the chosen themes, with a backup and a read-back", () => run(`
  const radio = await meet("yeti");
  radio.put(0x1E0000, packYetiThemes(YETI_THEMES.slice(0, 2).map(yetiRecord)));
  await readAppearance();
  assert.match($("appearanceStatus").textContent, /Read complete/);
  assert.deepEqual(yetiOnRadio.map(yetiName), ["COLORBLIND", "CYBERPUNK"]);
  toggleYetiTheme("COLORBLIND"); toggleYetiTheme("LCARS");
  assert.ok(pendingAppearance().includes("Themes"));
  const settings = radio.settings.slice(), logo = radio.logo.slice();
  await writeAppearance();
  assert.match($("appearanceStatus").textContent, /verified/);
  assert.deepEqual(yetiOnRadio.map(yetiName), ["CYBERPUNK", "LCARS"]);
  assert.ok(downloads.some(d => /themes/.test(d.name)));
  assert.ok(sameBytes(radio.settings, settings) && sameBytes(radio.logo, logo));
  assert.deepEqual(pendingAppearance(), []);
`));

test("the firmware list names a project, what it fits and where it lives", () => run(`
  assert.ok(OTHER_FIRMWARE.length >= 8);
  for (const f of OTHER_FIRMWARE) {
    assert.ok(f.name && f.by && f.about && f.fits);
    assert.match(f.url, /^https:\\/\\/github\\.com\\/[\\w.-]+\\/[\\w.-]+$/);
  }
`));
