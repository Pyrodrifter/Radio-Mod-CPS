// Run with node --test flash_radio_tests.js after build.py. CPS_PAGE picks another page.
// Tests which firmware BaoForge offers for which radio, what it refuses, and the "Which radio do you have?" questions.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");
const test = require("node:test");

const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];

/* A ZIP the way common tools write them. deflate: false stores the files as they are. */
function zip(files, { deflate = true, comment = "" } = {}) {
  const parts = [], central = [];
  let at = 0;
  for (const [name, bytes] of Object.entries(files)) {
    const label = Buffer.from(name), data = deflate ? zlib.deflateRawSync(bytes) : Buffer.from(bytes);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034B50, 0); head.writeUInt16LE(deflate ? 8 : 0, 8); head.writeUInt32LE(zlib.crc32(bytes), 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(bytes.length, 22); head.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014B50, 0); entry.writeUInt16LE(deflate ? 8 : 0, 10); entry.writeUInt32LE(zlib.crc32(bytes), 16);
    entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(bytes.length, 24); entry.writeUInt16LE(label.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(head, label, data); central.push(entry, label);
    at += 30 + label.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22), note = Buffer.from(comment);
  end.writeUInt32LE(0x06054B50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(at, 16); end.writeUInt16LE(note.length, 20);
  return new Uint8Array(Buffer.concat([...parts, directory, end, note]));
}
const program = (size, seed = 7, stack = 0x20003DF0) => {
  const b = Buffer.from(Uint8Array.from({ length: size }, (_, i) => i * seed + (i >> 8) & 255));
  b.writeUInt32LE(stack, 0); b.writeUInt32LE(0x080010E1, 4);
  return new Uint8Array(b);
};
const bf = region => { const head = Buffer.alloc(16); head[0] = 1; head.writeUInt32BE(region.length, 1); return new Uint8Array(Buffer.concat([head, region])); };

function run(body, more = {}) {
  const controls = new Map();
  const document = { getElementById(id) {
    if (!controls.has(id)) controls.set(id, { value: "", textContent: "", hidden: false, checked: false, dataset: {},
      classList: { toggle() {}, add() {}, remove() {} }, showModal() {}, append() {}, click() {},
      getContext: () => ({ clearRect() {}, putImageData() {}, fillRect() {}, fillText() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }) });
    return controls.get(id);
  }, createElement: undefined };
  const ctx = vm.createContext({ assert, document, navigator: { serial: {} }, performance, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    ReadableStream, WritableStream, DecompressionStream, Blob, Response, atob, btoa, crypto: globalThis.crypto, zip, program, bf, ...more });
  return vm.runInContext(`${script}
    (async () => { ${body} })()`, ctx);
}

test("a ZIP gives the one file for the chosen radio, stored or packed", () => run(`
  const nrf = program(70000, 5), nrfb = program(70000, 9);
  const files = { "Guide/READ ME.pdf": program(300), "FW/NRF_ONLY_V053.kdhx": nrf, "FW/NRFB_ONLY_V053.kdhx": nrfb, "__MACOSX/FW/._NRF_ONLY_V053.kdhx": program(200) };
  for (const how of [{}, { deflate: false }, { comment: "made by a vendor" }]) {
    chooseRadio("f8hp");
    let got = await openFirmwareFile(zip(files, how), "bundle.zip");
    assert.equal(got.name, "NRF_ONLY_V053.kdhx"); assert.ok(sameBytes(got.bytes, nrf));
    chooseRadio("f8hpb");
    got = await openFirmwareFile(zip(files, how), "bundle.zip");
    assert.equal(got.name, "NRFB_ONLY_V053.kdhx"); assert.ok(sameBytes(got.bytes, nrfb));
  }
  const bare = await openFirmwareFile(nrf, "NRF_ONLY_V053.kdhx");
  assert.ok(sameBytes(bare.bytes, nrf), "a file that isn't a ZIP is itself");
`));

test("a ZIP without the right file, with several, or damaged says so", () => run(`
  const a = program(70000, 5), b = program(70000, 9);
  chooseRadio("f8hp");
  await assert.rejects(() => openFirmwareFile(zip({ "NRFB_ONLY.kdhx": b }), "x.zip"), /no firmware for the BF-F8HP Pro NRF/);
  await assert.rejects(() => openFirmwareFile(zip({ "readme.txt": a }), "x.zip"), /no firmware for/);
  await assert.rejects(() => openFirmwareFile(zip({ "NRF_ONLY_1.kdhx": a, "NRF_ONLY_2.kdhx": b }), "x.zip"), /NRF_ONLY_1.kdhx, NRF_ONLY_2.kdhx.*Unpack/s);
  const whole = zip({ "NRF_ONLY.kdhx": a }), hurt = whole.slice(); hurt[60] ^= 0x55; hurt[61] ^= 0x55;
  await assert.rejects(() => openFirmwareFile(hurt, "x.zip"), /damaged/);
  await assert.rejects(() => openFirmwareFile(whole.subarray(0, whole.length - 30), "x.zip"), /damaged/);
  const liar = whole.slice(); new DataView(liar.buffer).setUint32(liar.length - 22 - 46 - "NRF_ONLY.kdhx".length + 24, 0x7FFFFFFF, true);
  await assert.rejects(() => openFirmwareFile(liar, "x.zip"), /no firmware for|damaged/, "a claimed 2 GB file isn't unpacked");
`));

test("a known file inside a ZIP wins over its name", () => run(`
  const right = bf(program(9000, 5)), other = bf(program(9000, 9));
  KNOWN_FIRMWARE[await sha256Hex(right)] = ["gm5rh", "a GM-5RH build"];
  chooseRadio("gm5rh");
  const got = await openFirmwareFile(zip({ "a.BF": other, "b.BF": right }), "x.zip");
  assert.equal(got.name, "b.BF");
`));

test("a file named for the other board of the same radio is refused", () => run(`
  const file = program(70000, 5);
  chooseRadio("f8hp");
  await assert.rejects(() => chooseFirmware(file, "NRFB_ONLY_V053.kdhx"), /BF-F8HP Pro NRFB.*wasn't kept/s);
  await assert.rejects(() => chooseFirmware(file, "UV25Pro_NRF_401+_V0.23_250522.kdhx"), /UV-25 Plus/);
  assert.equal(firmwareChoice, null);
  await chooseFirmware(file, "NRF_ONLY_V053.kdhx");
  assert.ok(firmwareChoice);
  chooseRadio("f8hpb");
  assert.equal(firmwareChoice, null, "it was for the other board");
  chooseRadio("uv25plus");
  await assert.rejects(() => chooseFirmware(file, "NRF_ONLY_V053.kdhx"), /BF-F8HP Pro NRF/);
`));

test("each radio takes only its own kind of file", () => run(`
  const small = bf(program(9000)), big = program(100000, 5, 0x200059A8);
  const kinds = { f8hp: big, f8hpb: big, uv25plus: big, uv32: big, rhbk: small, gm5rh: small, uv5rmnrf: small, ar5rm: small };
  for (const [id, good] of Object.entries(kinds)) {
    chooseRadio(id);
    await chooseFirmware(good, "x.bin"); assert.ok(firmwareChoice, id);
    await assert.rejects(() => chooseFirmware(good === big ? small : big, "x.bin"), /stack|single application/, id);
  }
`));

test("factory firmware is offered where one is published, and says it is Baofeng's", () => run(`
  const factory = id => { chooseRadio(id); return firmwareChoices().mine.filter(f => f.factory).map(f => f.file); };
  const v022 = ["Baofeng_UV-5RM_5RHNRF_V0.22.BF", "Baofeng_UV-5RM_5RHNRF_V0.22_letters.bin"];     // the second is the way back from Beowulf
  assert.deepEqual(factory("ar5rm"), v022);
  assert.deepEqual(factory("uv5rmnrf"), v022);
  assert.deepEqual(factory("rhbk"), ["5RH_BK_V0.14_231123.BF"]);
  assert.deepEqual(factory("uv32"), ["Baofeng-UV-32-stock-Ver0.30.bin"]);
  for (const id of ["yp07", "uv5rm", "plus", "uv25", "uv25mod", "uv21r", "yeti", "kestrel"]) assert.deepEqual(factory(id), [], id);
  for (const f of FIRMWARE_FILES.filter(f => f.factory)) { assert.equal(f.by, "Baofeng"); assert.equal(KNOWN_FIRMWARE[f.sha][2].factory, true); }
`));

test("a factory file that fits two radios keeps the chosen one", () => run(`
  const bytes = bf(program(9000)), sha = await sha256Hex(bytes);
  KNOWN_FIRMWARE[sha] = ["ar5rm", "factory firmware", { factory: true, also: ["uv5rmnrf"] }];
  chooseRadio("uv5rmnrf");
  await chooseFirmware(bytes, "x.BF");
  assert.equal(firmwareChoice.madeFor, "uv5rmnrf");
  chooseRadio("plus");
  await assert.rejects(() => chooseFirmware(bytes, "x.BF"), /made for the AR-5RM/);
`));

test("firmware that can't be fetched by a page says where to get it", () => run(`
  assert.ok(FIRMWARE_PAGES.length >= 6);
  for (const f of FIRMWARE_PAGES) {
    assert.ok(f.name && f.by && f.about && RADIOS[f.id], f.name);
    assert.match(f.page, /^https:\\/\\/(github\\.com|baofengtech\\.com|www\\.baofengradio\\.com)\\//);
    assert.ok(!f.sha || KNOWN_FIRMWARE[f.sha], f.name);
  }
  const pages = id => { chooseRadio(id); return firmwareChoices().pages.length; };
  assert.deepEqual(["ar5rm", "rhbk", "gm5rh", "f8hp", "f8hpb", "uv25plus"].map(pages), [0, 1, 1, 1, 1, 2]);
`));

test("a file nobody knows is kept with a warning, and flashing still needs a chosen radio", () => run(`
  chooseRadio("rhbk");
  await openFirmware(bf(program(9000)), "mystery.BF");
  assert.ok(firmwareChoice && !firmwareChoice.known);
  assert.match($("appsStatus").textContent, /doesn't know this file/);
  radioChoice = "auto"; radioAnswer = null;
  let opened = 0; port = { open() { opened++; throw new Error("opened"); } };
  firmwareChoice = { label: "x", bytes: new Uint8Array(1), sha: "0", image: { region: new Uint8Array(1024), system: null } };
  await runAppsAction("flash");
  assert.match($("appsStatus").textContent, /Choose your radio/);
  assert.equal(opened, 0);
`));

test("every radio that can be flashed is reachable from the questions, and the rest say why not", () => run(`
  const reached = new Set();
  for (const model of MODELS) {
    assert.ok(model.name && (model.no || model.ids.length), model.name);
    for (const id of model.ids ?? []) {
      const found = findRadio(model.name, id.id);
      assert.ok(found.radio ? RADIOS[found.radio].pages.includes("firmware") : found.no.length > 20, model.name + " " + id.id);
      if (found.radio) reached.add(found.radio);
    }
  }
  const same = id => Object.keys(RADIOS).filter(other => reached.has(other) && (RADIOS[other].board ?? other) === (RADIOS[id].board ?? id));
  for (const id in RADIOS) if (RADIOS[id].pages.includes("firmware")) assert.ok(same(id).length, id + " can't be reached");
  for (const name of ["UV-5R", "UV-82", "UV-17 Pro", "UV-17 Pro GPS", "UV-21 Pro"]) { const { radio, no } = findRadio(name); assert.ok(!radio && no.length > 20, name); }
  assert.match(findRadio("UV-5R").no, /once/);
`));

test("the same ID means a different radio on a different model", () => run(`
  assert.equal(findRadio("AR-5RM", "5RHNRF").radio, "ar5rm");
  assert.equal(findRadio("UV-5RM PLUS", "5RHNRF").radio, "plus");
  assert.equal(findRadio("UV-5RM", "5RHNRF").radio, "uv5rmnrf");
  assert.equal(findRadio("AR-5RM", "5RHNRFB-YP07").radio, "yp07");
  assert.equal(findRadio("BF-F8HP Pro", "NRFB").radio, "f8hpb");
  assert.match(findRadio("AR-5RM", "something else").no, /Don't flash/);
  assert.match(findRadio("no such radio", "").no, /Don't flash/);
  assert.equal(findRadio("AR-5RM", "").radio, undefined, "the ID has to be chosen first");
  assert.match(findRadio("AR-5RM", "").ask, /hold 8/i);
`));

test("no vendor file is inside the page", () => run(`
  for (const f of [...FIRMWARE_FILES.filter(f => f.factory || !["ar5rm", "uv21r", "yp07", "uv25mod"].includes(f.id)), ...FIRMWARE_PAGES]) {
    const bundled = Object.values(BUNDLED_FIRMWARE).map(text => JSON.parse(text).sha256);
    assert.ok(!bundled.includes(f.sha), f.name);
  }
`));
