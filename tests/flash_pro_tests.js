// Run with node --test flash_pro_tests.js after build.py. CPS_PAGE picks another page.
// Tests flashing a UV-5RH PRO and moving one from Baofeng's firmware to the Radio Mod, with simulated radios. What the move
// should write comes from that project's own Python scripts, run on the same made-up memory, see pro_fixture.json.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "pro_fixture.json"), "utf8"));

const RADIO = `
  const ascii = s => [...s].map(c => c.charCodeAt(0)), text = b => String.fromCharCode(...b);
  class FakePort {
    async open({ baudRate }) {
      this.baud = baudRate; this.isOpen = true; this.rx = [];
      const self = this;
      this.readable = new ReadableStream({ start(c) { self.ctrl = c; } });
      this.writable = new WritableStream({ write(c) { for (const b of c) self.rx.push(b); self.hear(); } });
    }
    async setSignals() {}
    async close() { this.isOpen = false; this.readable = this.writable = null; }
    say(bytes) { if (this.isOpen) this.ctrl.enqueue(Uint8Array.from(bytes)); }
    has(n) { return this.rx.length >= n; }
  }

  /* The loader. It never takes anything it doesn't expect. */
  class FakeV2 extends FakePort {
    constructor({ answer = "V2_00_00", nak = -1, endNaks = 0, mute = false } = {}) { super(); Object.assign(this, { answer, nak, endNaks, mute, state: "idle", erased: false, sum: 0, flash: new Map() }); }
    hear() {
      if (this.mute) { this.rx = []; return; }
      for (let more = true; more && this.rx.length;) more = this.step();
    }
    step() {
      if (this.state === "idle") { if (!this.has(8)) return false; assert.equal(text(this.rx.splice(0, 8)), "DOWNLOAD"); this.state = "greeted"; this.say(ascii(this.answer)); }
      else if (this.state === "greeted") { assert.equal(this.rx.shift(), 65); this.state = "ready"; this.say([65]); }
      else if (this.state === "ready") {
        if (!this.has(16)) return false;
        assert.deepEqual(this.rx.splice(0, 16), [...ascii("F-ERASE"), 255, 40, 6, 136, 25, 19, 3, 24, 32]);
        this.erased = true; this.state = "erased"; this.say([65]);
      } else if (this.state === "erased") { if (!this.has(8)) return false; assert.equal(text(this.rx.splice(0, 8)), "PROGRAM1"); this.state = "blocks"; this.say([65]); }
      else if (this.state === "blocks") {
        if (this.flash.size * 1024 >= this.size) {
          if (!this.has(9)) return false;
          const f = this.rx.splice(0, 9);
          assert.deepEqual(f.slice(0, 5), [69, 78, 68, 255, 255]);
          assert.equal((f[5] << 24 | f[6] << 16 | f[7] << 8 | f[8]) >>> 0, this.sum, "the checksum covers every byte once");
          if (this.endNaks-- > 0) this.say([78]); else { this.state = "done"; this.say([65]); }
          return true;
        }
        if (!this.has(5)) return false;
        const at = (this.rx[0] << 24 | this.rx[1] << 16 | this.rx[2] << 8 | this.rx[3]) >>> 0, n = Math.min(1024, this.size - at);
        assert.equal(this.rx[4], 0); assert.equal(at % 1024, 0);
        if (!this.has(5 + n)) return false;
        const data = this.rx.splice(0, 5 + n).slice(5);
        if (at === this.nak) { this.nak = -1; this.say([78]); return true; }
        this.flash.set(at, data); for (const b of data) this.sum += b;
        this.say([65]);
      } else assert.fail("nothing is sent after the end");
      return true;
    }
    whole() { return Uint8Array.from([...this.flash.keys()].sort((a, b) => a - b).flatMap(k => this.flash.get(k))); }
  }
  function dat(size = 5000) {
    const b = new Uint8Array(80 + size).map((_, i) => i * 13 + (i >> 8) & 255);
    b.fill(0, 0, 80); b.set(ascii("BaoFeng")); b.set(ascii("BF_5RH"), 16); b.set(ascii("V2.0.0.0"), 48); b.set([0, 0, size >> 8, size & 255], 64);
    return b;
  }

  /* The same bytes as memory() in the fixture's generator. */
  function proMemory() {
    const m = new Uint8Array(0x200000).map((_, i) => i * 7 + (i >> 11) & 255);
    const bcd = v => { const s = String(v).padStart(8, "0"); return [6, 4, 2, 0].map(i => parseInt(s.slice(i, i + 2), 16)); };
    m.set([...ascii("v1_0_09"), 255, ...ascii("v1_0_0"), 255, 255, ...ascii("2026-01-02"), 255, 255, 255, 255, 255, 255], 0x50);
    m.fill(255, 0x7A20, 0x7A20 + 80); m.fill(255, 0x81A0, 0x81A0 + 80);
    for (let i = 0; i < 640; i++) {
      const r = new Uint8Array(48);
      r.set(bcd(14400000 + i * 1250));
      r.set([[0, 0, 0, 0], bcd(14460000 + i * 1250), [255, 255, 255, 255], bcd(14400000 + i * 1250)][i % 4], 4);
      r[16] = i % 3 | (i & 1 ? 4 : 0); r[19] = i % 7 === 3 ? 0x20 : 0;
      r.set(ascii(("CHANNEL NAME " + i).slice(0, i % 5 ? 16 : 6)), 32);
      m.set(r, 0x80 + i * 48);
      if (i % 3 !== 1) m[0x7A20 + (i >> 3)] &= ~(1 << i % 8);
      if (i % 4) m[0x81A0 + (i >> 3)] &= ~(1 << i % 8);
    }
    return m;
  }

  /* A PRO with Baofeng's firmware: its copying protocol, of which only the reading part may be used. */
  class FakeStock extends FakePort {
    constructor(memory, rate = 115200) { super(); this.memory = memory; this.rate = rate; this.step = 0; this.reads = 0; }
    hear() {
      if (this.baud !== this.rate) { this.rx = []; return; }
      const steps = [[...Array(12).fill(0), 255, 255, 255, 255], [...ascii("PROGRAM"), 0], Array(8).fill(255), ascii("INFORMATION"), ascii("R")];
      while (this.step < steps.length) {
        const want = steps[this.step];
        if (!this.has(want.length)) return;
        assert.deepEqual(this.rx.splice(0, want.length), want);
        this.say(this.step++ === 3 ? [...ascii("BF-5RH PRO"), 0, 0, 0, 0, 0, 0] : [65]);
      }
      while (this.has(4)) {
        const f = this.rx.splice(0, 4);
        if (text(f.slice(0, 3)) === "END") { this.ended = true; this.say([65]); return; }
        assert.equal(f[0], 0x52, "only reads are ever sent"); assert.equal(f[3], 0);
        const at = f[1] << 8 | f[2]; this.reads++;
        this.say([0x57, f[1], f[2], 0, ...this.memory.subarray(at, at + 4096)]);
      }
    }
  }

  /* A PRO with the Radio Mod's setup firmware. Every write is noted in order. */
  class FakePro extends FakePort {
    constructor(memory, { status = {}, hurt = null, lose = null, committed = false } = {}) {
      super(); Object.assign(this, { memory: memory.slice(), hurt, lose, writes: [], open57: null, slot: -1, mapped: committed, committed });
      this.first = memory.slice(); this.settings = new Uint8Array(168).fill(255); this.logo = 0;
      this.status = { jedec: [0xC4, 0x60, 0x15], up: 1, cpu: 0x412FC230, chip: 0x4829, storage: 3, inhibited: 1, ...status };
    }
    reply(cmd, addr, data = []) {
      if (this.lose === cmd) { this.lose = null; return; }
      const f = makeFrame(cmd, addr, Uint8Array.from(data)); this.say(f);
    }
    refuse(addr, code) { this.say(makeFrame(0xEE, addr, Uint8Array.of(code))); }
    hear() {
      if (this.rx[0] === 80) { if (!this.has(13)) return; assert.equal(text(this.rx.splice(0, 13)), "PROGRAMBF-5RH"); this.say([6]); }
      while (this.has(8)) {
        assert.equal(this.rx[0], 0xA6);
        const n = this.rx[4] << 8 | this.rx[5];
        if (!this.has(n + 8)) return;
        const f = this.rx.splice(0, n + 8);
        assert.equal(f.at(-2) << 8 | f.at(-1), crc16(f.slice(1, -2)));
        this.take(f[1], f[2] << 8 | f[3], Uint8Array.from(f.slice(6, -2)));
      }
    }
    put(at, data) { assert.ok(at >= 0x190000 && at + data.length <= 0x1FE000, "factory data is never written"); this.memory.set(data, at); }
    take(cmd, addr, data) {
      const s = this.status;
      if (cmd === 0x49) {
        const b = new Uint8Array(32), v = new DataView(b.buffer);
        b.set(ascii("PRO2")); b.set(s.jedec, 4); b[7] = s.up; v.setUint32(8, s.cpu, true); v.setUint16(20, s.chip, true);
        b[24] = s.inhibited | (this.committed ? 0 : 2); b[26] = s.storage;
        return this.reply(cmd, addr, b);
      }
      if (cmd === 0x64) return this.reply(cmd, addr, this.memory.subarray(addr * 512, addr * 512 + 512));
      if (cmd === 0x52) { assert.equal(addr, 0x9000); return this.reply(cmd, addr, this.settings); }
      if (cmd === 0x45) { this.ended = true; return this.reply(cmd, addr); }
      this.writes.push(cmd);
      if (cmd === 0x58) {
        const crc = crc32(this.first.subarray(0, 65536));
        if (this.mapped || text(data) !== text([...ascii("PRO3-INITIALIZE"), crc & 255, crc >>> 8 & 255, crc >>> 16 & 255, crc >>> 24])) return this.refuse(addr, 5);
        this.token = data; this.mapped = true; this.memory.fill(255, 0x190000, 0x1A0000); return this.reply(cmd, addr);
      }
      if (!this.mapped) return this.refuse(addr, 4);
      if (cmd === 0x57 && addr === 0x9000) { assert.equal(data.length, 168); this.settings = data; if (!data[3]) { assert.ok(this.committed, "transmitting is allowed only after everything else"); this.live = true; } }
      else if (cmd === 0x57) { assert.equal(data.length, 32); this.put(0x190000 + addr, data); }
      else if (cmd === 0x41) { this.slot = addr; this.put(0x1A0000 + addr * 0x8000, new Uint8Array(0x8000).fill(255)); }
      else if (cmd === 0x61) { assert.equal(data.length, 512); this.put(0x1A0000 + this.slot * 0x8000 + addr, data); }
      else if (cmd === 0x6C) { this.put(0x1E8000 + addr, data); this.logo++; }
      else if (cmd === 0x59) { assert.equal(text(data), "PRO3-COMMIT"); this.committed = true; this.put(0x19B000, ascii("PRO3-STORAGE-v1!")); }
      else assert.fail("unknown command " + cmd);
      if (this.hurt === cmd) { this.hurt = null; this.memory[cmd === 0x6C ? 0x1E8003 : cmd === 0x41 ? 0x150000 : cmd === 0x61 ? 0x1A0000 + this.slot * 0x8000 + addr : 0x190000 + addr] ^= 1; }
      this.reply(cmd, addr);
    }
  }
  const files = { apps: Array.from({ length: 9 }, (_, slot) => ({ slot, title: "APP " + slot, bytes: new Uint8Array(3000 + slot * 700).map((_, i) => i * (slot + 3) & 255) })),
    logo: new Uint8Array(40960).map((_, i) => i * 5 + (i >> 7) & 255) };
`;

function run(body) {
  const controls = new Map();
  const document = { getElementById(id) {
    if (!controls.has(id)) controls.set(id, { value: "", textContent: "", hidden: false, checked: false, dataset: {},
      classList: { toggle() {}, add() {}, remove() {} }, showModal() {}, append() {}, click() {},
      getContext: () => ({ clearRect() {}, putImageData() {}, fillRect() {}, fillText() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }) });
    return controls.get(id);
  }, createElement: undefined };
  const ctx = vm.createContext({ assert, document, navigator: { serial: {} }, performance, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    ReadableStream, WritableStream, DecompressionStream, Blob, Response, atob, btoa, crypto: globalThis.crypto, fixture });
  return vm.runInContext(`${script}
    ${RADIO}
    (async () => { ${body} })()`, ctx);
}

test("a PRO gets the whole program at the right addresses, and a refused block again", () => run(`
  const image = dat();
  for (const more of [{}, { nak: 2048 }, { endNaks: 1 }]) {
    const radio = new FakeV2(more), seen = []; radio.size = 5000;
    await flashV2(radio, image, f => seen.push(f));
    assert.ok(sameBytes(radio.whole(), image.subarray(80))); assert.equal(radio.state, "done"); assert.equal(radio.isOpen, false);
    assert.equal(seen.at(-1), 1);
  }
`));

test("a PRO's loader of another version, or none at all, stops before anything is erased", () => run(`
  let radio = new FakeV2({ answer: "#UPDATE?" }); radio.size = 5000;
  await assert.rejects(() => flashV2(radio, dat()), /another loader.*Nothing was erased/s);
  assert.equal(radio.erased, false);
  radio = new FakeV2({ mute: true });
  await assert.rejects(() => flashV2(radio, dat(), undefined, { keys: "Hold the keys.", times: { find: 60, answer: 30 } }), /didn't answer, so nothing was erased. Hold the keys./);
`));

test("only a whole .dat for this radio is taken", () => run(`
  chooseRadio("rhpro");
  await chooseFirmware(dat(), "own.dat");
  assert.equal(firmwareChoice.known, false);
  for (const spoil of [b => b.subarray(0, 4000), b => { b[0] = 0; return b; }, b => { b[18] = 0; return b; }, b => { b[49] = 49; return b; }, () => new Uint8Array(20)]) {
    await assert.rejects(() => chooseFirmware(spoil(dat()), "own.dat"), /isn't firmware for a UV-5RH PRO|incomplete/);
  }
  const bf = new Uint8Array(5000); bf[0] = 1;
  await assert.rejects(() => chooseFirmware(bf, "other.BF"), /isn't firmware for a UV-5RH PRO/);
`));

test("a stock PRO is read without writing, at either speed, and its version is checked", () => run(`
  const memory = proMemory();
  for (const rate of [115200, 19200]) {
    const radio = new FakeStock(memory, rate);
    const image = await readProStock(radio, undefined, { answer: 60, pause: 5 });
    assert.ok(sameBytes(image, memory.subarray(0, 49152))); assert.equal(radio.ended, true); assert.equal(radio.isOpen, false);
    checkProStock(image);
  }
  const newer = memory.slice(0, 49152); newer.set(ascii("v1_0_4"), 0x58);
  assert.throws(() => checkProStock(newer), /v1_0_4.*no way back/s);
  const other = memory.slice(0, 49152); other.set(ascii("v2_0_09"), 0x50);
  assert.throws(() => checkProStock(other), /v2_0_09/);
  assert.throws(() => checkProStock(memory.slice(0, 40000)), /isn't a copy/);
`));

test("the plan is the one the project's own scripts make", () => run(`
  const memory = proMemory();
  assert.equal(await sha256Hex(memory), fixture.memory_sha, "the made-up memory is the same");
  const plan = proPlan(memory);
  assert.equal(plan.active.length, fixture.active);
  assert.equal(await sha256Hex(plan.channels), fixture.channels_sha);
  assert.equal(await sha256Hex(plan.inhibited), fixture.inhibited_sha);
  assert.equal(await sha256Hex(plan.desired), fixture.desired_sha);
  assert.equal([...plan.token].map(b => b.toString(16).padStart(2, "0")).join(""), fixture.token);
  assert.deepEqual([...plan.notes], []);
`));

test("tones are kept, and channels that can't be moved are named", () => run(`
  const memory = proMemory(), at = n => 0x80 + n * 48;
  const set = (n, from, bytes) => memory.set(bytes, at(n) + from);
  set(0, 8, [0, 0, 0x08, 0x85]);                       // sends 88.5
  set(2, 8, [0x12, 0x73, 0x12, 0x73]);                 // 127.3 both ways
  set(3, 8, [0x80, 0x23, 0xC0, 0x23]);                 // DCS 023, inverted when sending
  set(5, 0, [0xAA, 0, 0, 0]);                          // not a frequency
  set(6, 32, [0xB0, 0xA1, 0x41, 0x42, 0]);             // a Chinese name
  set(8, 8, [0x99, 0x99, 0, 0]);                       // no such tone
  const plan = proPlan(memory), of = n => decode(plan.channels, n);
  assert.equal(of(0).tone, "Tone"); assert.equal(of(0).rtone, "88.5");
  assert.equal(of(2).tone, "TSQL"); assert.equal(of(2).ctone, "127.3");
  assert.equal(of(3).tone, "DTCS"); assert.equal(of(3).dcs, "023"); assert.equal(of(3).pol, "RN");
  assert.ok(isBlank(plan.channels, 5)); assert.ok(!plan.active.includes(5));
  assert.equal(of(6).name, "AB");
  assert.ok(isBlank(plan.channels, 8));
  assert.equal(plan.notes.length, 3); assert.match(plan.notes[0], /^Channel 6 .*frequency/); assert.match(plan.notes[1], /^Channel 7 .*name/); assert.match(plan.notes[2], /^Channel 9 .*tone/);
`));

test("a PRO is moved over: everything written is read back, and transmitting comes last", () => run(`
  const memory = proMemory(), radio = new FakePro(memory), seen = [];
  let kept;
  const result = await movePro(radio, { stock: memory.slice(0, 49152), files, keep: async b => { assert.equal(radio.writes.length, 0, "the copy is saved before any write"); kept = b; }, onProgress: f => seen.push(f) });
  assert.ok(sameBytes(kept, memory)); assert.equal(result.channels, fixture.active);
  assert.equal(radio.live, true); assert.equal(radio.ended, true); assert.equal(radio.isOpen, false);
  assert.equal(radio.writes[0], 0x58); assert.deepEqual(radio.writes.slice(-2), [0x59, 0x57]);
  assert.equal(await sha256Hex(radio.memory.subarray(0x190000, 0x190000 + 1016 * 32)), fixture.channels_sha);
  assert.equal(await sha256Hex(radio.settings), fixture.desired_sha);
  for (const app of files.apps) {
    const slot = radio.memory.subarray(0x1A0000 + app.slot * 0x8000, 0x1A8000 + app.slot * 0x8000);
    assert.ok(sameBytes(slot.subarray(0, app.bytes.length), app.bytes)); assert.ok(slot.subarray(app.bytes.length).every(b => b === 255));
  }
  assert.ok(sameBytes(radio.memory.subarray(0x1E8000, 0x1E8000 + 40960), files.logo));
  assert.ok(sameBytes(radio.memory.subarray(0, 0x190000), memory.subarray(0, 0x190000))); assert.ok(sameBytes(radio.memory.subarray(0x1FE000), memory.subarray(0x1FE000)));
  assert.equal(seen.at(-1), 1); assert.ok(seen.every((f, i) => !i || f >= seen[i - 1]));
`));

test("a PRO that isn't the proven kind is never written", () => run(`
  const memory = proMemory(), stock = memory.slice(0, 49152), keep = async () => {};
  for (const status of [{ chip: 0x4819 }, { jedec: [0xEF, 0x40, 0x15] }, { cpu: 0x412FC231 }, { up: 0 }, { storage: 2 }, { inhibited: 0 }]) {
    const radio = new FakePro(memory, { status });
    await assert.rejects(() => movePro(radio, { stock, files, keep }), /isn't the kind|setup firmware/);
    assert.deepEqual(radio.writes, []); assert.equal(radio.ended, true);
  }
  const done = new FakePro(memory, { committed: true });
  await assert.rejects(() => movePro(done, { stock, files, keep }), /already been moved over/); assert.deepEqual(done.writes, []);
  const other = stock.slice(); other[0x2000] ^= 1;
  const swapped = new FakePro(memory);
  await assert.rejects(() => movePro(swapped, { stock: other, files, keep }), /another radio/); assert.deepEqual(swapped.writes, []);
  const odd = memory.slice(); odd.set(ascii("v2_0_09"), 0x50);
  const unchecked = new FakePro(odd);
  await assert.rejects(() => movePro(unchecked, { stock: null, files, keep }), /v2_0_09/); assert.deepEqual(unchecked.writes, []);
  const unsaved = new FakePro(memory);
  await assert.rejects(() => movePro(unsaved, { stock, files, keep: async () => { throw new Error("not saved"); } }), /not saved/); assert.deepEqual(unsaved.writes, []);
`));

test("a write that didn't stick, or changed factory data, leaves transmitting off", () => run(`
  const memory = proMemory(), keep = async () => {};
  for (const hurt of [0x57, 0x61, 0x6C, 0x41]) {
    const radio = new FakePro(memory, { hurt });
    await assert.rejects(() => movePro(radio, { stock: null, files, keep }), /didn't read back|factory data/);
    assert.ok(!radio.live && !radio.committed); assert.equal(radio.ended, true);
  }
  const lost = new FakePro(memory, { lose: 0x59 });      // the answer to the last step is lost, but the step was done
  await movePro(lost, { stock: null, files, keep, times: { step: 80 } });
  assert.equal(lost.live, true); assert.equal(lost.writes.filter(c => c === 0x59).length, 1);
`));

test("the Flash button sends a PRO the program without the file's header", () => run(`
  chooseRadio("rhpro"); await chooseFirmware(dat(), "own.dat");
  const radio = new FakeV2(); radio.size = 5000; getPort = async () => radio;
  await runAppsAction("flash");
  assert.match($("appsStatus").textContent, /Firmware written/);
  assert.ok(sameBytes(radio.whole(), dat().subarray(80))); assert.equal(radio.state, "done");
`));
