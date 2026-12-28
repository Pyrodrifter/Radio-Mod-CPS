// Run with: node --test uv21r_tests.js after build.py. Checks what the CPS does for the UV-21R. No radio needed.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), test = require("node:test");
const root = path.resolve(__dirname, "..");
const page = fs.readFileSync(path.join(root, "BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];
const own = path.join(root, "radios", "uv-21r");
const file = name => new Uint8Array(fs.readFileSync(path.join(own, name)));
function run(body, name = "UV-21R_CPS.html") {
  const controls = new Map(), stored = {};
  const document = { getElementById: id => { if (!controls.has(id)) controls.set(id, { classList: { toggle() {}, add() {}, remove() {} } }); return controls.get(id); } };
  const localStorage = { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } };
  return vm.runInContext(`${script}\n(async () => { ${body} })()`, vm.createContext({ assert, document, localStorage, location: { pathname: "/C:/radio/" + name }, file, fs, navigator: {}, performance, setTimeout, clearTimeout,
    TextEncoder, TextDecoder, atob, btoa, crypto: globalThis.crypto }));
}
test("the file name decides the radio it starts with, until another is chosen", async () => {
  for (const [name, radio] of [["UV-21R_CPS.html", "uv21r"], ["UV-21R_CPS%20(1).html", "uv21r"], ["BaoForge.html", "auto"], ["AR-5RM_CPS.html", "auto"], ["UV-21R/BaoForge.html", "auto"]]) {
    await run(`assert.equal(savedRadio(), "${radio}", "${name}"); savedRadio("ar5rm"); assert.equal(savedRadio(), "ar5rm");`, name);
  }
});
test("carries exactly the apps in apps/, all for this firmware", () => run(`
  radioChoice = "uv21r";
  const names = ["settings", "text", "chan mgr", "search qt scan", "radio watch", "satellite rx", "arcade", "puzzles", "fm"];
  assert.equal(appCatalog().length, fs.readdirSync(folder).length); assert.equal(standardApps().length, 9);
  for (const app of appCatalog()) assert.ok(fs.readdirSync(folder).some(name => sameBytes(app.bytes, file("apps/" + name))), app.name);
  appCatalog().forEach((app, i) => { if (names[i]) { assert.ok(sameBytes(app.bytes, file("apps/" + names[i] + ".app")), names[i]); assert.equal(app.name, standardApps()[i]); } assert.equal(app.hash, profile().abi); assert.ok(app.size + app.tail <= SLOT_BYTES); });
  assert.equal(appCatalog()[4].tail, 512); assert.deepEqual(profile().pages, EVERY_PAGE);
`.replaceAll("folder", JSON.stringify(path.join(own, "apps")))));
test("no app or firmware is offered to both radios", () => run(`
  const mine = bundledApps("uv21r"), theirs = bundledApps("ar5rm");
  assert.equal(mine.length, 21); assert.equal(theirs.length, 39);
  assert.ok(!mine.some(a => theirs.some(b => sameBytes(a.bytes, b.bytes))));
  // The RF chip is on port B here. The AR-5RM's pins include this radio's storage chip select.
  const has32 = (bytes, value) => { const v = new DataView(bytes.buffer, bytes.byteOffset); for (let i = 108; i + 4 <= bytes.length; i += 2) if (v.getUint32(i, true) === value) return true; return false; };
  for (const name of ["TEXT", "SSTV", "MORSE"]) {
    assert.ok(has32(mine.find(a => a.name === name).bytes, 0x48000418), name + " drives port B");
    assert.ok(!has32(mine.find(a => a.name === name).bytes, 0x48000018), name + " leaves port A alone");
    assert.ok(has32(theirs.find(a => a.name === name).bytes, 0x48000018), name);
  }
`));
const slotRadio = `
  radioChoice = "uv21r"; const saved = [];
  saveFile = async (name, data) => { saved.push([name, data.slice()]); return true; };
  const slots = Array.from({ length: SLOT_COUNT }, () => new Uint8Array(SLOT_BYTES).fill(255));
  const put = (slot, name) => slots[slot].set(bundledPackage(name));
  const link = { async send(cmd, at, data) {
    if (cmd === CMD_READ) return { data: new Uint8Array(REC).fill(1) };
    if (cmd === FLASH_READ) { const o = at * FLASH_BLOCK - SLOT_BASE; return { data: slots[Math.floor(o / SLOT_BYTES)].slice(o % SLOT_BYTES, o % SLOT_BYTES + FLASH_BLOCK) }; }
    if (cmd === APP_ERASE) { assert.ok(saved.length, "a backup comes first"); link.slot = at; slots[at].fill(255); }
    else { assert.equal(cmd, APP_WRITE); slots[link.slot].set(data, at); }
    return { data: new Uint8Array() };
  } };`;
test("messages, scan lists, passes and pictures go behind this radio's own apps", () => run(slotRadio + `
  put(1, "TEXT"); put(2, "RADIO WATCH"); put(3, "SATELLITE RX"); put(4, "SSTV");
  // TEXT is reinstalled the first time, and must not become the AR-5RM's.
  assert.ok(await writeDrafts(link, encodeDrafts("ON MY WAY"), () => {}));
  assert.ok(sameBytes(slots[1].subarray(0, bundledPackage("TEXT").length), file("apps/text.app")));
  assert.equal(decodeDrafts(slots[1].subarray(DRAFTS_OFFSET)).join(), "ON MY WAY");
  assert.ok(await writeWatch(link, encodeWatch("Marine: 1, 3-5"), () => {}));
  assert.ok(sameBytes(slots[2].subarray(0, bundledPackage("RADIO WATCH").length), file("apps/radio watch.app")));
  assert.equal(decodeWatch(slots[2].subarray(DRAFTS_OFFSET))[0].channels.join(), "1,3,4,5");
  const plan = new Uint8Array(SAT_PLAN_BYTES).fill(7);
  assert.ok(await writeSatPlan(link, plan, () => {}));
  assert.ok(sameBytes(slots[3].subarray(0, bundledPackage("SATELLITE RX").length), file("apps/satellite rx.app"))); assert.ok(sameBytes(slots[3].subarray(SAT_OFFSET), plan));
  const picture = encodePicture(new Uint8ClampedArray(SSTV_LUMA * 4).fill(128), "test.png");
  assert.ok(await writePicture(link, picture, () => {}));
  assert.ok(sameBytes(slots[4].subarray(0, bundledPackage("SSTV").length), file("apps/sstv.app"))); assert.equal(decodePicture(slots[4].subarray(SSTV_OFFSET)).name, "TEST");
  assert.equal(saved.length, 4);
`));
test("nothing is replaced to make room for scan lists or passes", () => run(slotRadio + `
  for (const [slot, name] of [[1, "SPECTRUM"], [2, "BAND SWEEP"]]) slots[slot].set(bundledApps("ar5rm").find(a => a.name === name).bytes);
  const before = slots.map(s => s.slice());
  await assert.rejects(writeWatch(link, encodeWatch("Marine: 1"), () => {}), /RADIO WATCH isn't on this radio yet/);
  await assert.rejects(writeSatPlan(link, new Uint8Array(SAT_PLAN_BYTES), () => {}), /SATELLITE RX isn't on this radio yet/);
  assert.ok(slots.every((s, i) => sameBytes(s, before[i]))); assert.equal(saved.length, 0);
`));
test("the nine-app button plans nine slots and keeps an installed app in its slot", () => run(`
  radioChoice = "uv21r";
  const names = standardApps(), state = Array(9).fill(null).map(() => ({ name: "", empty: true }));
  state[4] = { name: "SETTINGS" };
  const plan = presetPlan(names, state);
  assert.equal(plan[4], "app:SETTINGS"); assert.deepEqual([...plan].sort(), names.map(n => "app:" + n).sort());
`));
test("offers this project's firmware for this radio only", () => run(`
  radioChoice = "uv21r";
  const { mine } = firmwareChoices(); assert.equal(mine.length, 1);
  const f = mine[0], bytes = file(f.path);
  assert.equal(bytes.length, f.size); assert.equal(await sha256Hex(bytes), f.sha);
  await chooseFirmware(bytes, f.file); assert.equal(firmwareChoice.madeFor, "uv21r");
  for (const id of ["ar5rm", "uv5rm", "plus", "uv25"]) {
    radioChoice = id; assert.ok(firmwareChoices().others.some(o => o.id === "uv21r"));
    await assert.rejects(chooseFirmware(bytes, f.file), /made for the UV-21R/);
    assert.throws(() => addAppFile(file("apps/arcade.app"), "arcade.app"), /made for the UV-21R/);
  }
`));
test("the AR-5RM keeps its own apps", () => run(`
  radioChoice = "ar5rm"; assert.ok(appCatalog().some(a => a.name === "SPECTRUM"));
  radioChoice = "uv21r"; assert.throws(() => addAppFile(bundledApps("ar5rm")[0].bytes, "x.app"), /made for the AR-5RM/);
`));
const READY = JSON.parse(vm.runInNewContext("({" + page.match(/const READY_ART = \{ (.*) \};/)[1] + "})").uv21r);
const animations = READY.animations.map(([name, , data]) => [null, name, data]);
test("offers the animations in art/animations, which fit the radio's format pixel for pixel", () => {
  assert.deepEqual(animations.map(m => m[1] + ".gif").sort(), fs.readdirSync(path.join(own, "art", "animations")).sort());
  for (const [, name, data] of animations) assert.ok(Buffer.from(data, "base64").equals(fs.readFileSync(path.join(own, "art", "animations", name + ".gif"))), name);
  return run(`
    radioChoice = "uv21r"; animFit(); assert.equal(ANIM_W, 128); assert.equal(ANIM_H, 160); assert.ok(has("animation"));
    for (const name of ${JSON.stringify(animations.map(m => m[1]))}) {
      const gif = animGif(file("art/animations/" + name + ".gif")), plan = animPlan({ durations: gif.durations, start: 0, end: 3840, max: 64 });
      assert.equal(gif.width + "x" + gif.height, "64x80"); assert.equal(plan.count, 64); assert.equal(plan.units, 6);
      const frames = [], want = [];
      gif.play(rgba => {
        frames.push(animQuantize(animResample(rgba, 64, 80, 64, 80, "fit"), 64, 80, { dither: true, previous: frames.at(-1) }));
        want.push(Uint16Array.from({ length: 5120 }, (_, p) => (rgba[p * 4] >> 3) << 11 | (rgba[p * 4 + 1] >> 2) << 5 | rgba[p * 4 + 2] >> 3));
      });
      const region = animEncode({ frames, units: 6, repeats: 1, scale: 2 }), doc = animDecode(region);
      assert.ok(region.length <= ANIM_CLAIM_AT);
      for (const f of [0, 20, 63]) { const screen = animScreen(doc, f); for (let y = 0; y < 160; y++) for (let x = 0; x < 128; x++) if (screen[y * 128 + x] !== want[f][(y >> 1) * 64 + (x >> 1)]) throw new Error(name + " frame " + f); }
      assert.ok(sameBytes(animUnpack(animPack(region)), region));
      if (name === "liftoff") {
        const packed = animPack(region); radioChoice = "ar5rm"; assert.ok(animFit()); assert.equal(ANIM_W, 160);
        assert.throws(() => animUnpack(packed), /for the AR-5RM/); radioChoice = "uv21r"; animFit();
      }
    }
  `);
});
test("every ready-made picture and animation has a startup tone the radio can play", () => {
  const art = [...READY.pictures, ...READY.animations].map(a => a[0]).sort();
  const listed = page.match(/<select id="tunePreset">([\s\S]*?)<\/select>/)[1];
  const offered = [...listed.matchAll(/<optgroup[^>]*>([\s\S]*?)<\/optgroup>/g)].flatMap(g => [...g[1].matchAll(/value="([^"]+)"/g)].map(m => m[1]));
  assert.equal(art.length, 66);
  assert.deepEqual(offered.sort(), art);
  return run(`
    assert.equal(Object.keys(ART_TUNES).sort().join(), "${art.join()}");
    for (const name of Object.keys(ART_TUNES)) {
      assert.ok(!TUNE_PRESETS[name], name);
      const text = artTune(name), bytes = parseBootTune(text), notes = tuneNotes(text);
      assert.equal(formatBootTune(bytes), text, name);
      assert.equal(notes.length, ART_TUNES[name].split(" ").length, name);
      assert.ok(notes.length <= 48 && notes.some(n => n.note), name);
      assert.ok(notes.reduce((t, n) => t + n.length, 0) <= 128, name + " is longer than an animation");
    }
  `);
});
test("themes can be picked and edited before the radio is read", () => {
  for (const id of ["themeEdit0", "themeEdit1", "themeEdit2", "themeEdit3"]) assert.ok(page.includes(`id="${id}"`), id);
  assert.ok(!/<select id="themeSlot\d" disabled>/.test(page));
  return run(`
    radioChoice = "uv21r"; assert.equal(appearance, null);
    chooseTheme(1, themeKey(themeRecord(THEME_LIBRARY[3]))); assert.ok(havePicks());
    assert.deepEqual(withPicks(defaultThemes()).map(themeName), ["NIGHT OPS", "NIGHT RED", "NAVAL", "LIGHT"]);
    chooseTheme(1, ""); assert.ok(!havePicks());
  `);
});
test("the band lock can be set, and unlocked is every calibrated band but airband", () => run(`
  radioChoice = "uv21r";
  const on = freq => txAllowed({ freq, duplex: "", offset: "0" });
  assert.ok(["137.000", "156.800", "223.500", "446.100", "519.900"].every(on));
  assert.ok(!["121.500", "136.000", "136.975", "225.000", "243.000"].some(on));
  settingEdits.bandlock = 5; assert.ok(on("446.100") && !on("146.520"));
  assert.equal(applySettingEdits(new Uint8Array(168), { bandlock: 9 })[29], 9);
`));
test("the UI choices are this radio's firmware files, and a damaged one is refused", async () => {
  await run(`
    radioChoice = "uv21r";
    const choices = uiChoices();
    assert.deepEqual(choices.map(ui => ui.id), ["current", "clean", "rounded", "original", "yetifeng", "kestrel",
      "whisper", "beacon", "cockpit", "halo", "rescue", "starship", "dotboard", "mochi",
      "nixie", "stencil", "topo", "duplex", "terminal", "poster", "metro", "blueprint",
      "quartz", "carousel", "quest", "boarding", "outrun", "comic", "cassette", "dusk"]);
    for (const ui of choices) {
      assert.ok(sameBytes(fromBase64(ui.b64), file("firmware/UV-21R_UI_" + ui.id.toUpperCase() + ".BF")), ui.name);
      await chooseUi(ui.id);
      assert.equal(firmwareChoice.sha, ui.sha256); assert.equal(firmwareChoice.madeFor, "uv21r", ui.name + " is in the list of known firmware");
      assert.equal($("fwReady").checked, false);
    }
    assert.equal(new Set(choices.map(ui => ui.sha256)).size, 30);
    for (const id of ["ar5rm", "uv5rm", "plus", "uv25"]) {
      radioChoice = id; if (id !== "ar5rm") { assert.ok(!has("uiChoices")); await assert.rejects(chooseUi("clean"), /no UIs/); }
      await assert.rejects(chooseFirmware(fromBase64(choices[1].b64), "x.BF"), /made for the UV-21R/);
    }
  `);
  await run(`
    radioChoice = "uv21r";
    sha256Hex = async () => "0".repeat(64);
    await assert.rejects(chooseUi("original"), /damaged/); assert.equal(firmwareChoice, null);
  `);
});
test("smooth edges are mixed as the firmware mixes them", () => run(`
  radioChoice = "uv21r";
  const record = themeRecord({ name: "X", colors: { ...THEME_LIBRARY[0].colors, text: [255, 255, 255], bg: [0, 0, 0] } });
  const shots = { fixed: [], mixes: [["bg", "text", 4], ["bg", "text", 8]], pages: { home: btoa(String.fromCharCode(1, 0, 1, 10, 1, 11, 1, 4)) } };
  // A quarter, half and all of 31, 63 and 31, rounded down.
  assert.deepEqual([...uiPixels(shots, "home", record)].slice(0, 4), [0, 7 << 11 | 15 << 5 | 7, 15 << 11 | 31 << 5 | 15, 0xFFFF]);
`));
test("a UI is shown in any theme, and its four color schemes go to the radio's four places", () => run(`
  radioChoice = "uv21r";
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
  for (const ui of uiChoices()) for (const { name, colors } of [...THEME_LIBRARY, ...UI_SCHEMES]) {
    const record = themeRecord({ name, colors });
    for (const page of Object.keys(UI_PAGES)) {
      const pixels = uiPixels(ui.shots, page, record), shown = key => pixels.includes(word(record, key)), where = ui.name + " " + page + " in " + name;
      assert.equal(ui.shots.pages[page] && pixels.length, 128 * 160, where);
      assert.ok(exact(ui.shots, page, pixels, record), where);
      assert.ok(colored(ui, page, shown), where);
    }
  }
  renderAppearance = () => {}; $("bootSound").value = "";
  const own = uiChoices().find(ui => ui.id === "kestrel");
  useUiColors(own);
  assert.deepEqual(themePicks.map(themeName), ["KESTREL", "KESTREL GOLD", "KESTREL PINE", "KESTREL DAY"]);
  assert.deepEqual(pendingAppearance(), ["Themes", "Theme in use"]);
  appearance = { themes: null }; assert.throws(() => useUiColors(own), /Flash the UI first/);
`));
