// Run with node --test beowulf_tests.js after build.py. CPS_PAGE picks another page.
// Installs Beowulf on simulated radios and puts Baofeng's firmware back. The simulated radio is the Beowulf project's own
// (vendor/beowulf-pretend.js, GPL-3.0, unchanged); the programs are made up. BEOWULF_PAGE can name the project's real
// install page, and STOCK_FOLDER a folder with Baofeng's two files, to use those instead.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");
const test = require("node:test");

const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];
const pretend = fs.readFileSync(path.join(__dirname, "vendor/beowulf-pretend.js"), "utf8").replace(/^import .*$/m, "const { crc16, crc32, join, scrambled } = BEOWULF;").replace(/^export /gm, "");

/* A page like the project's, with parts that pass its checks. */
const crc16 = (b, crc = 0xFFFF) => { for (const x of b) { crc ^= x << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1 ^ 0x1021) & 0xFFFF : crc << 1; } return crc; };
const some = (n, seed) => Buffer.from(Uint8Array.from({ length: n }, (_, i) => 1 + (i * seed >>> 7) % 251));
function madeUp() {
  const program = some(9000, 40503), lists = some(20000, 7919), words = some(65536, 104729), languages = some(8192, 15485);
  program.writeUInt32LE(0x20003000, 0); program.writeUInt32LE(0x08001101, 4); program.write("BEOWULF 0.4.0", 200);
  lists.write("BEOL\x03"); lists.writeUInt32LE(lists.length, 28); lists.writeUInt32LE(zlib.crc32(lists.subarray(64)), 32);
  languages.write("BEOT");
  for (const b of [words, languages]) b.writeUInt16BE(crc16(b.subarray(0, -2)), b.length - 2);
  return { program, pack: lists, words, languages };
}
const packed = files => Buffer.from(`<!doctype html>${Object.entries(files).map(([id, b]) => `<script type="text/plain" id="${id}">${zlib.deflateRawSync(b).toString("base64")}</script>`).join("\n")}`);
const beowulfPage = new Uint8Array(process.env.BEOWULF_PAGE ? fs.readFileSync(process.env.BEOWULF_PAGE) : packed(madeUp()));
const stockFile = name => process.env.STOCK_FOLDER ? new Uint8Array(fs.readFileSync(path.join(process.env.STOCK_FOLDER, name))) : null;

function run(body, more = {}) {
  const controls = new Map();
  const control = () => ({ value: "", textContent: "", className: "", hidden: false, checked: false, dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, removeAttribute() {} });
  const document = { getElementById(id) { if (!controls.has(id)) controls.set(id, control()); return controls.get(id); }, createElement: undefined };
  const ctx = vm.createContext({ assert, document, navigator: { serial: {} }, performance, setTimeout, clearTimeout, TextEncoder, TextDecoder, ReadableStream, WritableStream,
    DecompressionStream, Blob, Response, atob, btoa, DOMException, crypto: globalThis.crypto, beowulfPage, packed, madeUp, Buffer,
    stockFiles: { firmware: stockFile("Baofeng_UV-5RM_5RHNRF_V0.22.BF"), letters: stockFile("Baofeng_UV-5RM_5RHNRF_V0.22_letters.bin") }, ...more });
  return vm.runInContext(`${script}
    const { Pretend } = (() => { ${pretend}
      return { Pretend }; })();
    ${RADIO}
    (async () => { ${body} })()`, ctx);
}
/* This project's firmware on the same radio: it answers its greeting and reads its memory chip out. */
const RADIO = `
  const text = (b, from, to) => String.fromCharCode(...b.subarray(from, to));
  class OwnRadio extends Pretend {
    constructor(options) { super(options); this.own = true; this.turnOn(); }
    start() { this.becomes(this.half ? "nothing" : this.program ? "beowulf" : this.own ? "own" : "factory"); }
    hear(b) {
      if (this.runs !== "own") return super.hear(b);
      this.coming.push(...b);
      const heard = String.fromCharCode(...this.coming), at = heard.indexOf("PROGRAMBF-5RH");
      if (at >= 0) { this.greeted = true; this.coming.splice(0, at + 13); this.say(Uint8Array.of(6), 5); }
      if (!this.greeted) return;
      for (const f of this.frames(0xA6, 3, 2)) if (f[1] === FLASH_READ) {
        const at = (f[2] << 8 | f[3]) * 64;
        this.say(makeFrame(FLASH_READ, f[2] << 8 | f[3], this.memory.slice(at, at + 64)), 1);
      }
    }
  }
  /* Somebody who does what BaoForge says. */
  const helper = (radio, more = {}) => {
    const said = [], files = new Map(), asked = [], shares = [];
    return { said, files, asked, shares, wayBack: true, kind: "beowulf",
      save: async (name, bytes) => { if (files.has(name)) throw new Error("saved twice: " + name); files.set(name, Uint8Array.from(bytes)); },
      ask: async title => { asked.push(title); return true; },
      hold: on => { if (on) { said.push("KEYS"); setTimeout(() => { radio.turnOff(); radio.turnOn(true); }, 30); } },
      onStatus: s => said.push(s), onProgress: f => { assert.ok(f >= 0 && f <= 1); shares.push(f); }, ...more };
  };
  const installed = (radio, files, before) => {
    const want = BEOWULF.checked(files), m = radio.memory;
    assert.ok(sameBytes(radio.program, want.program), "the program");
    for (const [at, b] of [[0x10000, want.lists], [0xB0000, want.words], [0x160000, want.languages]]) assert.ok(sameBytes(m.subarray(at, at + b.length), b), "at " + at.toString(16));
    for (const [a, b] of [[0, 0x10000], [0xC0000, 0x160000], [0x1A0000, 0x200000]]) assert.ok(sameBytes(m.subarray(a, b), before.subarray(a, b)), "untouched from " + a.toString(16));
  };
  const save = (map, name) => [...map.keys()].filter(k => name.test(k));
`;

test("the project's page is unpacked, and a damaged one is refused", () => run(`
  const files = await unpackBeowulf(beowulfPage);
  assert.ok(text(files.lists, 0, 4) === "BEOL" && files.words.length === 65536);
  await assert.rejects(unpackBeowulf(new TextEncoder().encode("<html>something else</html>")), /no Beowulf in it/);
  const broken = madeUp(); broken.words[77] ^= 1;
  await assert.rejects(unpackBeowulf(new Uint8Array(packed(broken))), /damaged/);
`));

test("a radio with Baofeng's firmware: everything is saved, then Beowulf goes on", () => run(`
  radioChoice = "uv5rmnrf";
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0 }), before = radio.memory.slice(), me = helper(radio);
  const { saved, was } = await runBeowulf(radio, { ...me, files });
  installed(radio, files, before);
  assert.equal(was, "factory"); assert.equal(me.asked.length, 0, "there is a way back, so nothing is asked");
  assert.equal(me.said.filter(s => s === "KEYS").length, 1);
  assert.equal(save(me.files, /^radio-[0-9a-f]{8}-factory-\\d{8}-\\d{6}\\.(bin|json)$/).length, 2);
  const [chip] = save(me.files, /^radio-[0-9a-f]{8}-memory-chip-\\d{8}-\\d{6}\\.bin$/);
  assert.ok(sameBytes(me.files.get(chip).subarray(0, 0x10000), before.subarray(0, 0x10000)), "with the channels and the calibration");
  assert.equal(saved.length, 3); assert.equal(radio.readable, null, "the port is closed");
  assert.ok(me.shares.length > 20);
  const again = helper(radio); await runBeowulf(radio, { ...again, files });
  assert.ok(!again.said.includes("KEYS")); assert.equal(again.files.size, 0, "it has been copied already");
`));

test("a radio with this project's firmware: its channels and apps are saved as files BaoForge can open", () => run(`
  radioChoice = "ar5rm";
  const files = await unpackBeowulf(beowulfPage), radio = new OwnRadio({ pace: 0 }), app = bundledApps()[0], m = radio.memory;
  m.set(new TextEncoder().encode("NRF1OKAY"), 0x1AB000);
  const channel = Uint8Array.from([0, 0, 0x52, 0x14, 0, 0, 0x52, 0x14, 0, 0, 0, 0, 0, 0, 2, 4, 0, 0, 0, 0, ...new TextEncoder().encode("CALLING"), 255, 255, 255, 255, 255]);
  m.set(channel, 0x1A0000 + 5 * 32);
  const slot = new Uint8Array(SLOT_BYTES).fill(255); slot.set(app.bytes); m.set(slot, slotAddress(0)); m.set(slot, slotAddress(8));
  m[slotAddress(8) + SLOT_BYTES - 3] = 77;                       // what an app keeps in its slot comes along
  const before = m.slice(), me = helper(radio), { was, saved } = await runBeowulf(radio, { ...me, files });
  installed(radio, files, before); assert.equal(was, "kestrel"); assert.equal(saved.length, 3);
  const [table] = save(me.files, /^radio-backup-/), [slots] = save(me.files, /^app-slots-backup-/), [chip] = save(me.files, /memory-chip/);
  assert.equal(me.files.get(table).length, TABLE_BYTES);
  assert.equal(decode(me.files.get(table), 5).name, "CALLING");
  const images = unpackSlotBackup(me.files.get(slots));
  assert.deepEqual(Object.keys(images), ["0", "8"]); assert.equal(images[8][SLOT_BYTES - 3], 77); assert.ok(sameBytes(images[0], slot));
  assert.ok(sameBytes(me.files.get(chip), before));
`));

test("without a way back it asks first, and a no changes nothing", () => run(`
  radioChoice = "yp07"; assert.equal(hasWayBack(), false);
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0, inside: 0x4829 }), before = radio.memory.slice();
  const no = helper(radio, { wayBack: false }); no.ask = async title => { no.asked.push(title); return false; };
  await assert.rejects(runBeowulf(radio, { ...no, files }), /Nothing was changed/);
  assert.match(no.asked[0], /Replace Baofeng/); assert.equal(radio.program, null); assert.ok(sameBytes(radio.memory, before)); assert.ok(!no.said.includes("KEYS"));
`));
test("on a board with a B, a yes goes on", () => run(`
  radioChoice = "uv5rm";
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0, inside: 0x4829, which: 1 }), before = radio.memory.slice(), me = helper(radio, { wayBack: false });
  await runBeowulf(radio, { ...me, files }); installed(radio, files, before); assert.equal(me.asked.length, 1);
`));

test("the cable comes out while the firmware is written: it says what to do, and the next try finishes", () => run(`
  radioChoice = "ar5rm";
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0, which: 2 }), before = radio.memory.slice(), me = helper(radio);
  let pulled = false;
  const out = { ...me, files, onStatus(s) { me.said.push(s); }, onProgress(f) { if (!pulled && radio.half?.next > 3) { pulled = true; radio.unplug(); } } };
  const error = await runBeowulf(radio, out).then(() => null, e => e);
  assert.match(error.message, /cable came out.*no whole firmware.*hold both side buttons/); assert.equal(error.saved.length, 2);
  radio.plugIn(); radio.turnOff(); radio.turnOn();                  // the screen stays dark
  const again = helper(radio);
  setTimeout(() => { radio.turnOff(); radio.turnOn(true); }, 3500);
  await runBeowulf(radio, { ...again, files }); installed(radio, files, before); assert.equal(again.asked.length, 0);
`, {}));

test("a file that isn't saved stops it before anything is written", () => run(`
  radioChoice = "ar5rm";
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0, which: 3 }), before = radio.memory.slice(), me = helper(radio);
  await assert.rejects(runBeowulf(radio, { ...me, files, save: async name => { throw new Error(name + " wasn't saved"); } }), /wasn't saved/);
  assert.equal(radio.program, null); assert.ok(sameBytes(radio.memory, before)); assert.equal(radio.readable, null);
`));

test("from Beowulf back to Baofeng's firmware, letters first", () => run(`
  radioChoice = "ar5rm"; assert.equal(hasWayBack(), true);
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0, which: 4 }), before = radio.memory.slice(), made = radio.baofengs();
  await runBeowulf(radio, { ...helper(radio), files });
  const back = stockFiles.letters ? stockFiles : made, me = helper(radio, { kind: "back" });
  await runBeowulf(radio, { ...me, files: back });
  assert.equal(radio.program, null); assert.equal(radio.runs, "factory");
  assert.ok(sameBytes(radio.memory.subarray(0x10000, 0x10000 + back.letters.length), back.letters));
  assert.ok(radio.memory.subarray(0x10000 + back.letters.length, 0xC0000).every(b => b === 255), "nothing of Beowulf's lists is left");
  assert.ok(sameBytes(radio.memory.subarray(0, 0x10000), before.subarray(0, 0x10000)), "channels, settings and calibration");
  await assert.rejects(runBeowulf(radio, { ...helper(radio, { kind: "back" }), files: back }), /has its factory firmware already/);
`));
test("Baofeng's firmware isn't put on a board with a B", () => run(`
  radioChoice = "ar5rm";
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0, inside: 0x4829, which: 5 }), made = radio.baofengs();
  await runBeowulf(radio, { ...helper(radio), files }); const now = radio.memory.slice();
  await assert.rejects(runBeowulf(radio, { ...helper(radio, { kind: "back" }), files: made }), /board with a B/);
  assert.ok(sameBytes(radio.memory, now)); assert.ok(radio.program);
`));

test("a radio that runs Beowulf is recognized on the other pages, and nobody asks a factory radio for a backup of it", () => run(`
  radioChoice = "ar5rm";
  const files = await unpackBeowulf(beowulfPage), radio = new Pretend({ pace: 0, which: 6 });
  await runBeowulf(radio, { ...helper(radio), files }); await radio.talk; await new Promise(r => setTimeout(r, 60));
  assert.equal(radio.runs, "beowulf");
  const link = new Link(radio); await link.open();
  await assert.rejects(link.handshake(1), /runs Beowulf.*CHIRP/); await link.close();
  class Chirp extends FakeSilence { feed(b) { const s = String.fromCharCode(...b); if (s === "PROGRAMBFNORMALU") this.send([6]); else if (s === "F") this.send([..."Beowulf         "].map(c => c.charCodeAt(0))); } }
  await assert.rejects(readFactoryRadio(new Chirp()), /runs Beowulf/);
  const silent = new Link(new FakeSilence()); await silent.open(); await assert.rejects(silent.handshake(1), /didn't answer/); await silent.close();
`.replace("class Chirp", `class FakeSilence {
    async open() { const self = this; this.readable = new ReadableStream({ start(c) { self.ctrl = c; } }); this.writable = new WritableStream({ write(c) { self.feed([...c]); } }); }
    async close() {} feed() {} send(b) { this.ctrl.enqueue(Uint8Array.from(b)); }
  }
  class Chirp`)));

test("the button does it all: saved files, the keys, the words at the end", () => run(`
  radioChoice = "ar5rm";
  const radio = new OwnRadio({ pace: 0, which: 7 }), names = [], files = await unpackBeowulf(beowulfPage);
  radio.memory.set(new TextEncoder().encode("NRF1OKAY"), 0x1AB000);
  port = radio; saveFile = name => { names.push(name); return true; }; setBusy = v => { busy = v; }; needCertain = () => {};
  const said = []; appsStatus = (text, kind = "") => { said.push([text, kind]); if (/^Now turn the radio off/.test(text)) { assert.equal($("fwGo").className, "now"); setTimeout(() => { radio.turnOff(); radio.turnOn(true); }, 30); } };
  firmwareChoice = { kind: "beowulf", image: files, label: "Beowulf 0.4.0" }; $("fwReady").checked = true;
  await runAppsAction("flash");
  assert.equal(said.at(-1)[1], "ok"); assert.match(said.at(-1)[0], /^Beowulf 0.4.0 is on the radio.*language.*CHIRP.*saved files.*Saved: radio-[0-9a-f]{8}-memory-chip/);
  assert.equal($("fwGo").className, ""); assert.equal($("fwReady").checked, false); assert.equal(busy, false); assert.equal(names.length, 2);
  saveFile = () => false; beowulfCopies.length = 0; const second = new OwnRadio({ pace: 0, which: 8 }); port = second;
  await runAppsAction("flash"); assert.equal(said.at(-1)[1], "err"); assert.match(said.at(-1)[0], /wasn't saved, so this stopped/); assert.equal(second.program, null); assert.equal(busy, false);
`));
