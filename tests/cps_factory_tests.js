// Run with node --test cps_factory_tests.js after build.py. No radio needed.
// FACTORY_DUMPS can name folders with a real stock-settings.img and stock-calibration-wire.img to replay as well. Don't publish those.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), test = require("node:test");
const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];

function run(body, extra = {}) {
  const controls = new Map();
  const document = { getElementById: id => { if (!controls.has(id)) controls.set(id, { classList: { toggle() {}, add() {}, remove() {} } }); return controls.get(id); },
    querySelectorAll: () => [], querySelector: () => null };
  return vm.runInContext(`${script}\n(async () => { ${body} })()`, vm.createContext({ assert, document, localStorage: { getItem: () => null, setItem() {} }, navigator: {}, performance,
    setTimeout, clearTimeout, TextEncoder, TextDecoder, atob, btoa, crypto: globalThis.crypto, ReadableStream, WritableStream, FakeStock, sent: [], ...extra }));
}

/* Answers like the factory firmware: it holds coded bytes, and knows nothing but the hellos and reads. */
class FakeStock {
  constructor({ model = "5RH ", settings, calibration, silent = false, flip = false, stopAt = -1 }) {
    Object.assign(this, { model, silent, flip, stopAt, rx: [], log: [], reads: 0, state: "off", memory: new Map() });
    const key = [0x43, 0x4F, 0x20, 0x37];
    const code = block => block.map((b, i) => { const k = key[i % 4]; return k !== 0x20 && b !== 0 && b !== 255 && b !== k && b !== (k ^ 255) ? b ^ k : b; });
    let at = 0;
    for (const [start, size] of [[0, 0x8040], [0x9000, 0x40], [0xA000, 0x2C0], [0xD000, 0x40]]) for (let a = start; a < start + size; a += 64, at += 64) this.memory.set(a, code([...settings.subarray(at, at + 64)]));
    [0xF000, 0xF040, 0xF080, 0xF0C0, 0xF100, 0xF200, 0xF240].forEach((a, i) => this.memory.set(a, [...calibration.subarray(i * 64, i * 64 + 64)]));
  }
  get writable() { const self = this; return this._w ||= new WritableStream({ write(c) { self.feed([...c]); } }); }
  get readable() { const self = this; return this._r ||= new ReadableStream({ start(c) { self.ctrl = c; } }); }
  async open(options) { assert.equal(options.baudRate, 115200); void this.readable; this.isOpen = true; }
  async close() { this.isOpen = false; }
  feed(bytes) {
    this.log.push(bytes);
    if (this.silent) return;
    const say = out => this.ctrl.enqueue(Uint8Array.from(out)), text = String.fromCharCode(...bytes);
    if (text === "PROGRAMBFNORMALU") { this.state = "on"; return say([6]); }
    assert.equal(this.state, "on");
    if (text === "F") return say(Array(16).fill(1));
    if (text === "M") return say([...Buffer.from(this.model.padEnd(15, "\0"))]);
    if (text.startsWith("SEND!")) { assert.equal(bytes.length, 25); return say([6]); }
    assert.equal(bytes[0], 0x52, "only reads may be sent"); assert.equal(bytes.length, 4); assert.equal(bytes[3], 64);
    if (this.reads++ === this.stopAt) return;
    const block = [...this.memory.get(bytes[1] << 8 | bytes[2])];
    if (this.flip && this.reads === 700) block[5] ^= 1;
    const out = [...bytes, ...block];
    say(out.slice(0, 30)); say(out.slice(30));                    // a cable delivers it in pieces
  }
}
const settings = Uint8Array.from({ length: 33664 }, (_, i) => i % 11 ? i * 31 + (i >> 8) & 255 : i % 2 ? 0 : 255), calibration = Uint8Array.from({ length: 448 }, (_, i) => 200 + i % 20);
const whole = Buffer.concat([settings, calibration]);

for (const [id, model] of [["ar5rm", "5RH V0.22"], ["uv21r", "UV21 V0.07"], ["uv25mod", "UV25 V0.08"]]) {
  test(`reads a factory ${id} byte for byte, and sends only reads`, () => run(`
    radioChoice = "${id}"; assert.ok(has("factoryBackup"));
    const progress = [], { bytes, calibrated } = await readFactoryRadio(radio, f => progress.push(f));
    assert.ok(sameBytes(bytes, whole)); assert.ok(calibrated); assert.equal(radio.isOpen, false); assert.ok(progress.at(-1) > .9 && progress.at(-1) <= 1);
  `, { radio: new FakeStock({ model, settings, calibration }), whole }));
}
test("the wrong radio, a silent radio, a lost reply, a changed reading and blank calibration save nothing", () => run(`
  const fails = async (id, radio, why) => { radioChoice = id; await assert.rejects(readFactoryRadio(radio), why); assert.equal(radio.isOpen, false); };
  const make = options => new FakeStock({ settings, calibration, ...options });
  await fails("ar5rm", make({ model: "UV21 V0.07" }), /set to AR-5RM.*Don't flash/);
  await fails("uv21r", make({ model: "5RH V0.22" }), /Choose the right radio/);
  await fails("ar5rm", make({ model: "UV25 V0.08" }), /set to AR-5RM.*Don't flash/);
  await fails("uv21r", make({ model: "UV25 V0.08" }), /Choose the right radio/);
  await fails("uv25mod", make({ model: "5RH V0.22" }), /set to UV-25/);
  await fails("uv25mod", make({ model: "UV21 V0.07" }), /set to UV-25/);
  await fails("ar5rm", make({ flip: true }), /Two readings/);
  await fails("ar5rm", make({ calibration: new Uint8Array(448) }), /calibration came back blank/);
  await Promise.all([fails("ar5rm", make({ silent: true }), /didn't answer as one with factory firmware/), fails("ar5rm", make({ stopAt: 40 }), /stopped answering/)]);
`, { settings, calibration }));
test("a model without known calibration blocks still gets its channels and settings", () => run(`
  radioChoice = "uv5rm"; const { bytes, calibrated } = await readFactoryRadio(radio); assert.equal(calibrated, false); assert.equal(bytes.length, 33664);
`, { radio: new FakeStock({ model: "BF5RM", settings, calibration }) }));
test("the button saves one file and says what to do next", () => run(`
  radioChoice = "ar5rm"; port = radio; let saved; saveFile = (name, data) => { saved = { name, data }; return true; };
  setBusy = v => { busy = v; };
  await backUpFactoryRadio();
  assert.match(saved.name, /^factory-backup-ar-5rm-[0-9-]+\\.bin$/); assert.ok(sameBytes(saved.data, whole));
  assert.match($("appsStatus").textContent, /Turn the radio off/); assert.equal(busy, false);
`, { radio: new FakeStock({ settings, calibration }), whole }));
for (const folder of (process.env.FACTORY_DUMPS || "").split(path.delimiter).filter(Boolean)) {
  const read = name => fs.readFileSync(path.join(folder, name)), uv21 = /uv21/i.test(folder);
  test(`replays the real radio in ${path.basename(folder)}`, () => run(`
    radioChoice = "${uv21 ? "uv21r" : "ar5rm"}"; const { bytes } = await readFactoryRadio(radio); assert.ok(sameBytes(bytes, both));
  `, { radio: new FakeStock({ model: uv21 ? "UV21 " : "5RH ", settings: read("stock-settings.img"), calibration: read("stock-calibration-wire.img") }), both: Buffer.concat([read("stock-settings.img"), read("stock-calibration-wire.img")]) }));
}
