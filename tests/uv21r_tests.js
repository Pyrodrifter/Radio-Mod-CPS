// Run with: node --test uv21r_tests.js after build.py. Checks the UV-21R's page. No radio needed.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), test = require("node:test");
const root = path.resolve(__dirname, "..");
const page = fs.readFileSync(path.join(root, "UV-21R_CPS.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];
const own = path.join(root, "radios", "uv-21r");
const file = name => new Uint8Array(fs.readFileSync(path.join(own, name)));
function run(body) {
  const controls = new Map(), stored = {};
  const document = { getElementById: id => { if (!controls.has(id)) controls.set(id, { classList: { toggle() {}, add() {}, remove() {} } }); return controls.get(id); } };
  const localStorage = { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } };
  return vm.runInContext(`${script}\n(async () => { ${body} })()`, vm.createContext({ assert, document, localStorage, file, fs, navigator: {}, performance, setTimeout, clearTimeout,
    TextEncoder, TextDecoder, atob, btoa, crypto: globalThis.crypto }));
}
test("starts set to the UV-21R and remembers another choice", () => run(`
  assert.equal(savedRadio(), "uv21r"); savedRadio("ar5rm"); assert.equal(savedRadio(), "ar5rm");
`));
test("carries exactly the apps in apps/, all for this firmware", () => run(`
  radioChoice = "uv21r";
  const names = ["settings", "text", "chan mgr", "search qt scan", "radio watch", "satellite rx", "arcade", "puzzles", "fm"];
  assert.equal(appCatalog().length, 9);
  appCatalog().forEach((app, i) => { assert.ok(sameBytes(app.bytes, file("apps/" + names[i] + ".app")), names[i]); assert.equal(app.hash, profile().abi); assert.ok(app.size + app.tail <= SLOT_BYTES); });
  assert.equal(appCatalog()[4].tail, 512); assert.ok(!profile().pages.includes("picture"));
`));
test("the nine-app button plans nine slots and keeps an installed app in its slot", () => run(`
  radioChoice = "uv21r";
  const names = uv21rBundle().map(a => a.name), state = Array(9).fill(null).map(() => ({ name: "", empty: true }));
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
  radioChoice = "uv21r"; assert.throws(() => addAppFile(bundledApps()[0].bytes, "x.app"), /made for the AR-5RM/);
`));
test("offers the startup pictures in art/pictures, for this radio only", () => {
  const gallery = page.match(/<div data-has="readyArt">\s*<p[^>]*id="readyTitle"[\s\S]*?<div id="readyPictures"[\s\S]*?<\/div>/)[0];
  const offered = [...gallery.matchAll(/data-ready="([^"]+)"><img src="data:image\/png;base64,([^"]+)"/g)];
  const files = fs.readdirSync(path.join(own, "art", "pictures")).sort();
  assert.deepEqual(offered.map(m => m[1] + ".png").sort(), files);
  for (const [, name, data] of offered) {
    const png = Buffer.from(data, "base64");
    assert.ok(png.equals(fs.readFileSync(path.join(own, "art", "pictures", name + ".png"))), name);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [128, 160], name);
  }
  return run(`radioChoice = "uv21r"; assert.ok(has("readyArt")); assert.equal(artSize().width, 128); assert.equal(artSize().height, 160); radioChoice = "ar5rm"; assert.ok(!has("readyArt"));`);
});
const animations = [...page.matchAll(/data-ready="([^"]+)"><img src="data:image\/gif;base64,([^"]+)"/g)];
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
  const art = [...page.matchAll(/data-ready="([^"]+)"/g)].map(m => m[1]).sort();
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
    assert.deepEqual(choices.map(ui => ui.id), ["current", "clean", "rounded", "original", "yetifeng", "kestrel"]);
    for (const ui of choices) {
      assert.ok(sameBytes(fromBase64(ui.b64), file("firmware/UV-21R_UI_" + ui.id.toUpperCase() + ".BF")), ui.name);
      await chooseUi(ui.id);
      assert.equal(firmwareChoice.sha, ui.sha256); assert.equal(firmwareChoice.madeFor, "uv21r", ui.name + " is in the list of known firmware");
      assert.equal($("fwReady").checked, false);
    }
    assert.equal(new Set(choices.map(ui => ui.sha256)).size, 6);
    for (const id of ["ar5rm", "uv5rm", "plus", "uv25"]) {
      radioChoice = id; assert.ok(!has("uiChoices")); await assert.rejects(chooseUi("clean"), /UV-21R/);
      await assert.rejects(chooseFirmware(fromBase64(choices[1].b64), "x.BF"), /made for the UV-21R/);
    }
  `);
  await run(`
    radioChoice = "uv21r";
    sha256Hex = async () => "0".repeat(64);
    await assert.rejects(chooseUi("original"), /damaged/); assert.equal(firmwareChoice, null);
  `);
});
test("a UI is shown in any theme, and its colors go to theme place 1", () => run(`
  radioChoice = "uv21r";
  const word = (record, key) => { const i = THEME_KEYS.indexOf(key) * 2; return record[i] | record[i + 1] << 8; };
  for (const ui of uiChoices()) for (const { name, colors } of THEME_LIBRARY) {
    const record = themeRecord({ name, colors });
    for (const page of Object.keys(UI_PAGES)) {
      const pixels = uiPixels(ui.shots, page, record), shown = key => pixels.includes(word(record, key)), where = ui.name + " " + page + " in " + name;
      assert.equal(ui.shots.pages[page] && pixels.length, 128 * 160, where);
      // Yetifeng's menu rows are a mix of two of the theme's colors and its large digits all accent, and Original's selected row has no accent.
      assert.ok(page === "menu" ? shown("text") || shown("accent") : shown("accent") && (page === "vfo" || shown("text")), where);
    }
  }
  renderAppearance = () => {}; $("bootSound").value = "";
  const own = uiChoices().find(ui => ui.id === "kestrel");
  useUiColors(own);
  assert.equal(themeName(themePicks[0]), "KESTREL");
  assert.deepEqual(pendingAppearance(), ["Themes", "Theme in use"]);
  appearance = { themes: null }; assert.throws(() => useUiColors(own), /Flash the UI first/);
`));
test("only the AR-5RM's page offers the page in a release as an update of itself", () => {
  const line = page.split("\n").find(l => l.includes('key: "cps"'));
  assert.ok(line.includes('EDITION === "ar5rm"') && page.includes('const EDITION = "uv21r"'));
});
