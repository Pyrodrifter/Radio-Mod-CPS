// Run with node --test flash_page_tests.js after build.py. CPS_PAGE picks another page.
// Tests the Firmware page: the "Which radio do you have?" question, its three steps, and moving a UV-5RH PRO over.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];

class FakeElement {
  constructor(tag) {
    Object.assign(this, { tagName: tag.toUpperCase(), children: [], attrs: {}, listeners: {}, dataset: {}, style: {},
      value: "", textContent: "", className: "", hidden: false, disabled: false, checked: false });
    this.classList = { toggle() {}, add() {}, remove() {} };
  }
  get options() { return this.children.flatMap(c => c.tagName === "OPTGROUP" ? c.children : c.tagName === "OPTION" ? [c] : []); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; if (this.isSelect) this.value = nodes[0]?.value ?? ""; }
  remove() {} focus() {} scrollIntoView() {} showModal() {}
  querySelector() { return this.inside ??= new FakeElement("span"); } querySelectorAll() { return []; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  removeAttribute(name) { delete this.attrs[name]; }
  addEventListener(name, run) { (this.listeners[name] ||= []).push(run); }
  async fire(name) { for (const run of this.listeners[name] || []) await run({ target: this, preventDefault() {}, stopPropagation() {} }); }
  getContext() { return { fillRect() {}, clearRect() {}, drawImage() {}, putImageData() {}, strokeRect() {}, fillText() {},
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) }; }
  all() { return [this, ...this.children.flatMap(c => c instanceof FakeElement ? c.all() : [])]; }
  text() { return this.textContent + this.children.map(c => c instanceof FakeElement ? c.text() : String(c)).join(" "); }
  labels() { return this.all().filter(e => e.tagName === "BUTTON" || e.className === "button").map(e => e.textContent); }
}

/* The question and the Firmware page work as on the real page. The other pages have their own tests. */
function run(body, more = {}) {
  const controls = new Map();
  const document = { head: new FakeElement("head"), body: new FakeElement("body"),
    getElementById(id) {
      if (!controls.has(id)) controls.set(id, Object.assign(new FakeElement("div"), { id, isSelect: ["findModel", "findId"].includes(id) }));
      return controls.get(id);
    },
    createElement: tag => new FakeElement(tag), createTextNode: text => text, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} };
  class Option extends FakeElement { constructor(text = "", value = text) { super("option"); this.textContent = text; this.value = value; } }
  const ctx = vm.createContext({ assert, document, Option, FakeElement, navigator: { serial: {}, onLine: true }, performance, setTimeout, clearTimeout, requestAnimationFrame: () => 0,
    TextEncoder, TextDecoder, ReadableStream, WritableStream, Response, URL, Headers, AbortController, DOMException, atob, btoa, crypto: globalThis.crypto, console,
    fetch: () => { throw new Error("unexpected network call"); }, ...more });
  return vm.runInContext(`${script}
    renderAppearance = renderSettings = renderTune = renderReadyArt = renderUiChoices = () => {}; render = () => refreshControls();
    renderSlots = refreshAppsControls;
    showPage = name => { page = name; }; savedRadio = () => {};
    const opens = {}; globalThis.onFile = (id, status, read) => { opens[id] = read; };      // the real one is in the page's wiring
    const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };
    const choose = async (id, value) => { $(id).value = value; await $(id).fire("change"); };
    const shown = id => !$(id).hidden;
    (async () => { page = "firmware"; wireFinder(); wireApps(); refreshControls(); await settle(); ${body} })()`, ctx);
}

test("the question leads to a radio, and the steps after it stay away until then", () => run(`
  assert.ok(shown("firstRadio")); assert.ok(!shown("fwChoose")); assert.ok(!shown("fwPut")); assert.ok(!shown("findIdField")); assert.ok(!shown("findUse"));
  await choose("findModel", "AR-5RM");
  assert.ok(shown("findIdField")); assert.match($("findAbout").text(), /hold 8/); assert.ok(!shown("findUse"));
  await choose("findId", "5RHNRF");
  assert.ok(shown("findUse")); assert.match($("findAbout").text(), /can flash this one.*channels too/);
  await $("findUse").fire("click"); await settle();
  assert.equal(radioChoice, "ar5rm"); assert.ok(!shown("firstRadio")); assert.ok(shown("fwChoose")); assert.ok(shown("fwPut"));
  assert.equal($("fwRadioName").textContent, "AR-5RM"); assert.match($("fwChosenName").textContent, /^Chosen: AR-5RM/);
  await $("fwRadioChange").fire("click");
  assert.ok(shown("firstRadio")); assert.ok(!shown("fwRadioChange"));
  await $("findClose").fire("click");
  assert.ok(!shown("firstRadio")); assert.equal(radioChoice, "ar5rm");
`));

test("a radio that can't be flashed says why and can't be chosen", () => run(`
  for (const [name, id, says] of [["UV-5R", "", /can't be flashed/], ["UV-17 Pro GPS", "", /BTECH warns/], ["AR-5RM", "Something else", /Don't flash it/], ["Another one", "", /Don't flash it/], ["UV-21R", "Another board", /NRF board/]]) {
    await choose("findModel", name); if (id) await choose("findId", id);
    assert.match($("findAbout").text(), says); assert.equal($("findAbout").className, "warn"); assert.ok(!shown("findUse"), name);
  }
  await choose("findModel", "UV-5R Mini"); await choose("findId", "5RMINI NRF");
  assert.ok($("findAbout").all().some(e => e.href === "https://github.com/MegaTheLEGEND/Open-UV5R-Mini"));
  await choose("findModel", "UV-32");
  assert.ok(!shown("findUse"), "the answer for the radio before it doesn't count");
  await choose("findId", "The label says UV-32");
  assert.match($("findAbout").text(), /Nobody has tried that/); assert.doesNotMatch($("findAbout").text(), /channels/);
`));

test("changing the radio asks first when there are unwritten changes", () => run(`
  chooseRadio("ar5rm"); await settle();
  slotPlan[2] = "none";
  const asked = []; ask = async title => { asked.push(title); return false; };
  assert.equal(await switchRadio("uv21r"), false); assert.equal(radioChoice, "ar5rm"); assert.equal(slotPlan[2], "none");
  ask = async () => true;
  assert.equal(await switchRadio("uv21r"), true); assert.equal(radioChoice, "uv21r");
  assert.equal(asked.length, 1); assert.match(asked[0], /UV-21R/);
`));

test("step 2 keeps looks, other firmware and factory firmware apart", () => run(`
  chooseRadio("ar5rm"); await settle(); renderFirmwareList();
  assert.ok(shown("uiPanel")); assert.ok(!shown("fwPane")); assert.ok(!shown("fwFactoryPane"));
  await $("fwViewFactory").fire("click");
  assert.ok(shown("fwFactoryPane")); assert.ok(!shown("uiPanel"));
  assert.equal($("fwFactory").children.length, 2); assert.match($("fwFactory").text(), /V0.22, from Beowulf/); assert.match($("fwFactory").text(), /V0.22/); assert.doesNotMatch($("fwList").text(), /Factory/);
  assert.match($("fwBack").textContent, /To go back/);
  chooseRadio("uv21r"); await settle(); renderFirmwareList();
  assert.ok(shown("uiPanel"), "a new radio starts at its first kind"); assert.ok(!shown("fwViewFactory")); assert.match($("fwBack").textContent, /no way back/);
  chooseRadio("rhpro"); await settle(); renderFirmwareList();
  assert.ok(!shown("fwViews"), "one kind needs no tabs"); assert.ok(shown("fwPane"));
  chooseRadio("f8hp"); await settle(); renderFirmwareList();
  assert.ok(shown("fwFactoryPane")); assert.equal($("fwFactory").labels().join(), "Go to the download,Open the file");
  assert.match($("fwFactory").text(), /Download F8HPPRO.*\\.zip there, then open it here/);
`));

test("step 3 fits every radio, and says when nobody has tried it", () => run(`
  for (const id of Object.keys(RADIOS).filter(id => RADIOS[id].pages.includes("firmware"))) {
    chooseRadio(id); await settle(); renderFirmwareList();
    for (const step of ["fwCheck", "fwOff", "bootStep", "fwGo", "fwReadyText"]) { assert.ok($(step).textContent.length > 10, id + " " + step); assert.doesNotMatch($(step).textContent, /undefined|\\(test\\)/, id); }
    if (RADIOS[id].flashOnly || id === "mini" || id === "rhpro") assert.match($("fwCheck").textContent, /Nobody has flashed this radio/, id);
    assert.equal($("proMove").hidden, id !== "rhpro", id);
  }
  chooseRadio("uv32"); renderFirmwareList();
  assert.match($("fwReadyText").textContent, /it's off/); assert.match($("fwGo").textContent, /Turn the radio on normally/);
  chooseRadio("uv25mod"); renderFirmwareList();
  assert.match($("fwCheck").textContent, /only run on one real UV-25/);
  chooseRadio("yp07"); renderFirmwareList();
  assert.match($("fwCheck").textContent, /test version that nobody has run on a real radio yet/);
`));

test("an unknown file gets a warning next to the flash button, and a known one doesn't", () => run(`
  chooseRadio("ar5rm"); await settle(); renderFirmwareList();
  assert.ok(!shown("fwUnknown")); assert.match($("fwGo").textContent, /stay as they are/);
  const bytes = fromBase64(JSON.parse(BUNDLED_FIRMWARE.ar5rm).b64); bytes[5000] ^= 1;
  await openFirmware(bytes, "mine.bf");
  assert.ok(shown("fwUnknown")); assert.match($("fwUnknown").textContent, /doesn't know mine\\.bf.*AR-5RM/); assert.equal($("fwChosenName").textContent, "Chosen: mine.bf");
  assert.doesNotMatch($("fwGo").textContent, /stay as they are/, "nobody knows that of this file");
  chooseRadio("uv32"); renderFirmwareList();
  assert.match($("appsStatus").textContent, /mine\\.bf is no longer chosen/); assert.ok(!shown("fwUnknown")); assert.ok(!shown("fwChosen"));
  chooseRadio("ar5rm"); await settle(); $("appsStatus").textContent = ""; chooseRadio("uv21r");
  assert.equal($("appsStatus").textContent, "", "nobody chose the included one, so nothing is said about it");
`));

const PRO = `
  const did = [], stock = new Uint8Array(49152), saved = [];
  let keepFiles = true;
  getPort = async () => ({}); saveFile = async (name, bytes) => { saved.push(name); return keepFiles; };
  readProStock = async () => { did.push("read"); return stock; }; checkProStock = () => {};
  getFirmwareFile = async item => { did.push("get " + item.path.split("/").at(-1)); return item; };
  parseDat = item => ({ region: item.name }); flashV2 = async (port, region) => { did.push("flash " + region); };
  chooseRadio("rhpro"); refreshAppsControls();
`;
test("a PRO isn't flashed before its check is saved", () => run(PRO + `
  assert.equal($("proSetup").disabled, true); await proSetup(); assert.deepEqual(did, []);
  keepFiles = false; await proCheck();
  assert.equal($("proSetup").disabled, true); assert.match($("appsStatus").textContent, /step A isn't done/);
  keepFiles = true; await proCheck();
  assert.equal($("proSetup").disabled, false);
  ask = async () => false; await proSetup(); assert.ok(!did.some(what => what.startsWith("flash")));
  ask = async () => true; await proSetup(); assert.equal(did.at(-1), "flash the setup firmware"); assert.match($("appsStatus").textContent, /step C/);
  chooseRadio("ar5rm"); chooseRadio("rhpro"); refreshAppsControls();
  await opens.proFile({ name: "earlier.bin", arrayBuffer: async () => stock.buffer });
  assert.equal($("proSetup").disabled, false, "an earlier file will do");
  checkProStock = () => { throw new Error("not this kind"); };
  chooseRadio("ar5rm"); chooseRadio("rhpro"); refreshAppsControls();
  assert.equal($("proSetup").disabled, true, "another radio starts over");
  await proCheck(); assert.equal($("proSetup").disabled, true); assert.match($("appsStatus").textContent, /not this kind/);
`));

test("moving a PRO over brings nine apps, and nothing is written without the full copy", () => run(PRO + `
  let given;
  movePro = async (port, options) => { given = options; await options.keep(new Uint8Array(9)); did.push("wrote"); return { channels: 12, notes: ["Channel 3 was left out."] }; };
  await proCheck(); await proMoveOver();
  assert.equal(given.stock, stock); assert.deepEqual(Array.from(given.files.apps, a => a.slot), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(given.files.apps.every(a => a.title && a.bytes)); assert.ok(given.files.logo);
  assert.equal(did.at(-1), "wrote"); assert.match($("appsStatus").textContent, /12 channels.*Channel 3 was left out.*step D/); assert.match(saved.at(-1), /full-copy/);
  keepFiles = false; did.length = 0; await proMoveOver();
  assert.ok(!did.includes("wrote")); assert.match($("appsStatus").textContent, /wasn't saved, so nothing was written/);
`));

test("the PRO's files are fixed ones, with their size and checksum", () => run(`
  for (const f of [PRO_SETUP, PRO_PICTURE, ...PRO_APPS]) { assert.match(firmwareUrl(f), /\\/[0-9a-f]{40}\\/artifacts\\//); assert.match(f.sha, /^[0-9a-f]{64}$/); assert.ok(f.size > 3000); }
  assert.equal(new Set(PRO_APPS.map(f => f.sha)).size, 9);
`));

test("the Flash button uses each radio's own way in", () => run(`
  const did = []; getPort = async () => "port";
  flashMini = async (port, region, on, more) => did.push(["mini", port, region, more]);
  flashV2 = async (port, region, on, more) => did.push(["v2", port, region, more]);
  flashFirmware = async (port, image, on, more) => did.push(["loader", port, image.region, more]);
  const flash = async id => { chooseRadio(id); await settle(); firmwareChoice = { label: "x", sha: "", image: { region: "bytes" }, then: "", factory: false, known: true, madeFor: id }; await runAppsAction("flash"); return did.at(-1); };
  const ways = { mini: "mini", rhpro: "v2" };
  for (const id of Object.keys(RADIOS).filter(id => RADIOS[id].pages.includes("firmware"))) {
    const [way, port, region, { keys, wake }] = await flash(id);
    assert.equal(way, ways[id] ?? "loader", id); assert.equal(port, "port"); assert.equal(region, "bytes"); assert.equal(Boolean(wake), id === "uv32", id);
    assert.ok(keys.length > 20, id); assert.match($("appsStatus").textContent, /Firmware written/); assert.equal($("flashedNext").hidden, !RADIOS[id].pages.includes("apps"), id);
  }
  const before = did.length; radioChoice = "auto"; radioAnswer = null; await runAppsAction("flash");
  assert.equal(did.length, before, "never without a chosen radio");
  flashMini = async (port, region, on) => { on(0.4); throw new Error("Lost it."); };
  await flash("mini"); assert.match($("appsStatus").textContent, /Lost it\\. The firmware is incomplete.*do the steps again/); assert.equal(busy, false);
`));

test("the Windows app opens the download pages and saves every firmware file", () => {
  const main = fs.readFileSync(path.resolve(__dirname, "../desktop/main.cjs"), "utf8");
  const part = (from, to) => { const at = main.indexOf(from); assert.ok(at > 0, from); return main.slice(at, main.indexOf(to, at) + to.length); };
  const app = vm.runInNewContext(`${part("const externalLinks", "]);")} ${part("const repoPage", ";")} ${part("const userFiles", "\n];")}
    ({ opens: url => externalLinks.has(url) || url.startsWith(repoPage), kind: name => userFiles.find(k => k.name.test(name))?.title, takes: name => ${part("/^[a-z0-9]", "$/i")}.test(name) })`);
  // Every backup the page names after the time, in any of its files. Channels as CSV are the user's own file, with a save window.
  const src = path.resolve(__dirname, "../src");
  const names = fs.readdirSync(src).filter(f => /\.(js|html)$/.test(f)).flatMap(f => [...fs.readFileSync(path.join(src, f), "utf8").matchAll(/`([^`\n]*)-\$\{stamp\(\)\}(\.\w+)`/g)]);
  const backups = names.filter(([, , kind]) => kind !== ".csv").map(([, name, kind]) => name.replace(/\$\{.*\}/, "ar-5rm") + "-20261228-120000" + kind);
  return run(`
    const { opens, kind, takes } = windowsApp;
    for (const f of FIRMWARE_PAGES) assert.ok(opens(f.page), f.page);
    for (const f of FIRMWARE_FILES) { assert.ok(takes(f.file), f.file); assert.equal(kind(f.file), "Save firmware", f.file); }
    assert.ok(backups.length >= 8, backups.join());
    for (const name of backups) { assert.ok(takes(name), name); assert.equal(kind(name), undefined, name); }
  `, { windowsApp: app, backups });
});
