// Run with node --test flash_mini_tests.js after build.py. CPS_PAGE picks another page.
// Tests flashing a UV-5R Mini, played by a simulated radio that asks for the bytes it wants, and making the file that puts
// its factory firmware back. The expected container files come from the project's own Python script, see mini_fixture.json.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "mini_fixture.json"), "utf8"));

/* The page waits as long before it changes speed as Open UV-5R Mini's flasher, which has run on real radios.
   rate: the radio's own speed. What the page sends at another speed is noise to it, and the reverse. */
const RADIO = `
  const T = { listen: 60, ping: 40, find: 600, settle: 20, hello: 400, quiet: 300, restart: 200, idle: 1500, reply: 1 };
  class FakeMini {
    constructor(image, { needsSignals = false, start = "app", result = 0, deaf = 0, mute = false, badRead = null, dieAt = -1 } = {}) {
      Object.assign(this, { image, needsSignals, stage: start, result, deaf, mute, badRead, dieAt });
      this.rate = 9600; this.rx = []; this.log = []; this.opens = []; this.signals = false; this.got = new Map(); this.refused = 0;
      if (start === "loader") setTimeout(() => this.say(1, [0x80, 0x25, 0, 0]), 25);
    }
    async open({ baudRate }) {
      this.baud = baudRate; this.opens.push(baudRate); this.isOpen = true; this.rx = [];
      const self = this;
      this.readable = new ReadableStream({ start(c) { self.ctrl = c; } });
      this.writable = new WritableStream({ write(c) { self.hear(c); } });
    }
    async setSignals(s) { assert.equal(s.dataTerminalReady, s.requestToSend); this.signals = s.dataTerminalReady; }
    async close() { this.isOpen = false; this.readable = this.writable = null; }
    say(cmd, data = []) {
      if (!this.isOpen || this.mute || this.needsSignals && !this.signals) return;
      const n = data.length + 1, f = [0xAA, 0x55, n & 255, n >> 8, cmd, ...data], c = crc16(f);
      this.ctrl.enqueue(this.baud === this.rate ? Uint8Array.from([...f, c & 255, c >> 8]) : Uint8Array.from(f, b => b ^ 0x5A));
    }
    hear(chunk) {
      if (this.baud !== this.rate) return;
      this.rx.push(...chunk);
      while (this.rx.length >= 7) {
        assert.deepEqual(this.rx.slice(0, 2), [0xAA, 0x55], "only whole frames are sent");
        const n = this.rx[2] | this.rx[3] << 8;
        if (this.rx.length < n + 6) return;
        const f = this.rx.splice(0, n + 6);
        assert.equal(f.at(-2) | f.at(-1) << 8, crc16(f.slice(0, -2)));
        this.take(f[4], f.slice(5, -2));
      }
    }
    ask(off, n) { this.want = [off, n]; this.say(2, [off, n].flatMap(v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24])); }
    take(cmd, data) {
      this.log.push(this.stage + cmd);
      const number = (a, at) => a[at] | a[at + 1] << 8 | a[at + 2] << 16 | a[at + 3] << 24;
      if (this.stage === "app") {
        if (cmd === 6) return this.say(1);
        if (cmd === 1) { assert.equal(number(data, 0), 9600); this.plan = this.badRead ? [this.badRead] : [[0, 0x40], [0x40, 0x190]]; return this.ask(...this.plan.shift()); }
        if (cmd === 2) {
          this.keep(data);
          if (this.plan.length) return this.ask(...this.plan.shift());
          if (this.result === 0x8A) { this.stage = "refused"; return this.say(3, [0x8A]); }
          this.stage = "loader";
          return setTimeout(() => this.say(1, [0x80, 0x25, 0, 0]), 15);
        }
      }
      if (this.stage === "loader") {
        if (cmd === 1) {
          const rate = number(data, 0);
          if (this.rate !== rate) {                                        // it changes speed, then greets again
            if (this.deaf-- > 0) return setTimeout(() => this.say(1, [0x80, 0x25, 0, 0]), T.hello + 40);
            this.rate = rate;
            return setTimeout(() => this.say(1, [0, 0x96, 0, 0]), 150);     // the page needs its port open again by then
          }
          this.plan = [[0, 0x200]];
          return this.ask(...this.plan.shift());
        }
        if (cmd === 2) {
          this.keep(data);
          if (!this.erased) { this.erased = true; return this.say(4, [0, 0xB0, 7, 0]); }
          if (this.next === this.dieAt) { this.dieAt = -1; this.rate = 9600; this.erased = false; this.next = undefined; return setTimeout(() => this.say(1, [0x80, 0x25, 0, 0]), T.quiet + 60); }
          return this.more();
        }
        if (cmd === 4) { assert.deepEqual(data, [0, 0xB0, 7, 0], "the length is echoed as it came"); this.next = 0; return this.more(); }
        if (cmd === 3) { this.stage = "over"; assert.deepEqual(data, [this.result]); }
      }
    }
    more() {
      const at = this.next;
      if (at >= this.image.length) return this.say(3, [this.result]);
      this.next = Math.min(at + 0x1000, this.image.length);
      this.ask(at, this.next - at);
    }
    keep(data) {
      const [off, n] = this.want, sent = data.slice(8);
      assert.equal(sent.length, n);
      for (let i = 0; i < n; i++) this.got.set(off + i, sent[i]);
    }
    whole() { return Uint8Array.from({ length: this.image.length }, (_, i) => this.got.get(i)); }
  }
  const image = Uint8Array.from({ length: 30000 }, (_, i) => i * 11 + (i >> 8) & 255);
`;

function run(body, more = {}) {
  const controls = new Map();
  const document = { getElementById(id) {
    if (!controls.has(id)) controls.set(id, { value: "", textContent: "", hidden: false, checked: false, dataset: {},
      classList: { toggle() {}, add() {}, remove() {} }, showModal() {}, append() {}, click() {},
      getContext: () => ({ clearRect() {}, putImageData() {}, fillRect() {}, fillText() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }) });
    return controls.get(id);
  }, createElement: undefined };
  const ctx = vm.createContext({ assert, document, navigator: { serial: {} }, performance, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    ReadableStream, WritableStream, DecompressionStream, Blob, Response, atob, btoa, crypto: globalThis.crypto, fixture, ...more });
  return vm.runInContext(`${script}
    ${RADIO}
    (async () => { ${body} })()`, ctx);
}

test("a Mini gets every byte it asks for, first slowly and then at the loader's speed", () => run(`
  const radio = new FakeMini(image), seen = [];
  await flashMini(radio, image, f => seen.push(f), { times: T });
  assert.ok(sameBytes(radio.whole(), image));
  assert.deepEqual(radio.opens, [9600, 38400]);
  assert.equal(radio.stage, "over", "its result was confirmed");
  assert.equal(radio.signals, false, "the signal lines stay low for a cable that answers");
  assert.equal(seen.at(-1), 1); assert.ok(seen.every((f, i) => !i || f >= seen[i - 1]));
  assert.equal(radio.isOpen, false);
`));

test("a cable that needs its signal lines on gets them on, and keeps them at the new speed", () => run(`
  const radio = new FakeMini(image, { needsSignals: true });
  await flashMini(radio, image, undefined, { times: T });
  assert.ok(sameBytes(radio.whole(), image)); assert.equal(radio.signals, true);
`));

test("a radio left in the middle of an update is continued slowly, without a ping", () => run(`
  const radio = new FakeMini(image, { start: "loader" });
  await flashMini(radio, image, undefined, { times: T });
  assert.ok(sameBytes(radio.whole(), image));
  assert.deepEqual(radio.opens, [9600]);
  assert.ok(!radio.log.includes("loader6"));
`));

test("a loader that misses the change of speed, or starts over in the middle, is met again", () => run(`
  let radio = new FakeMini(image, { deaf: 1 });
  await flashMini(radio, image, undefined, { times: T });
  assert.ok(sameBytes(radio.whole(), image));
  radio = new FakeMini(image, { dieAt: 0x3000 });
  await flashMini(radio, image, undefined, { times: T });
  assert.ok(sameBytes(radio.whole(), image)); assert.equal(radio.stage, "over");
`));

test("bytes outside the image are never sent", () => run(`
  for (const bad of [[29000, 0x1000], [0, 0x1001], [0, 0], [0xFFFFFF00, 0x100]]) {
    const radio = new FakeMini(image, { badRead: bad });
    await assert.rejects(() => flashMini(radio, image, undefined, { times: T }), /asked for something that isn't in the file/);
    assert.equal(radio.got.size, 0); assert.equal(radio.isOpen, false);
  }
`));

test("a silent radio, a refusal and a failed check each say what to do", () => run(`
  let radio = new FakeMini(image, { mute: true });
  await assert.rejects(() => flashMini(radio, image, undefined, { times: T, keys: "Hold the keys." }), /didn't answer, so nothing was written. Hold the keys./);
  radio = new FakeMini(image, { result: 0x8A });
  await assert.rejects(() => flashMini(radio, image, undefined, { times: T }), /another factory version.*Nothing was written/s);
  assert.deepEqual(radio.opens, [9600]);
  radio = new FakeMini(image, { result: 0x88 });
  await assert.rejects(() => flashMini(radio, image, undefined, { times: T }), /final check.*without holding any button.*flash again/s);
`));

test("the back-to-factory file is the one the project's own script makes", () => run(`
  const at = fixture.flash_offset, make = seed => Uint8Array.from({ length: fixture.flash_size }, (_, i) => i * seed + (i >> 9) & 255);
  const container = (head, seed) => { const b = new Uint8Array(at + fixture.flash_size + fixture.tail); b.set(fromBase64(head)); b.set(make(seed), at); return b; };
  const custom = container(fixture.custom_head, fixture.custom_seed), stock = container(fixture.stock_head, fixture.stock_seed);
  assert.equal(await sha256Hex(custom), fixture.custom_sha, "the fixture is rebuilt right");
  const made = miniBackToStock(custom, stock);
  assert.equal(await sha256Hex(made), fixture.made_sha);
  assert.ok(sameBytes(miniBackToStock(custom, custom), custom), "putting its own contents back changes nothing");
  const hurt = stock.slice(); hurt[at + 5] ^= 1;
  assert.throws(() => miniBackToStock(custom, hurt), /damaged/);
  assert.throws(() => miniBackToStock(custom, stock.subarray(0, 5000)), /isn't firmware for a UV-5R Mini/);
  assert.throws(() => miniBackToStock(custom, new Uint8Array(600000)), /isn't firmware for a UV-5R Mini/);
`));

test("only the two files known to work go on a Mini", () => run(`
  chooseRadio("mini");
  await assert.rejects(() => chooseFirmware(new Uint8Array(520704).fill(7), "mini-native-n99.ufw"), /only sends a UV-5R Mini files it knows/);
  assert.equal(firmwareChoice, null);
  const mine = firmwareChoices();
  assert.deepEqual(mine.mine.map(f => f.sha), ["c24e9bf5dde808b7ddb27acab115605c1b29d9047b0bff31f2b94ee7217bb661"]);
  assert.equal(mine.pages.length, 1); assert.ok(mine.pages[0].factory);
`));

test("the factory V0.05 file is rebuilt into the one that works before it is kept", () => run(`
  chooseRadio("mini");
  const item = FIRMWARE_FILES.find(f => f.id === "mini"), stock = new Uint8Array(1000).fill(1), mod = new Uint8Array(1000).fill(2), made = new Uint8Array(1000).fill(3);
  KNOWN_FIRMWARE[await sha256Hex(stock)] = ["mini", "Baofeng's factory firmware V0.05", { factory: true, rebuild: true }];
  getFirmwareFile = async wanted => { assert.equal(wanted, item); return mod; };
  let calls = 0;
  miniBackToStock = (a, b) => { calls++; assert.ok(sameBytes(a, mod) && sameBytes(b, stock)); return made; };
  await assert.rejects(() => openFirmware(stock, "stock.ufw"), /isn't the one that is known to work/);
  assert.equal(firmwareChoice, null);
  KNOWN_FIRMWARE[await sha256Hex(made)] = ["mini", "Baofeng's factory firmware V0.05, ready for the cable", { factory: true }];
  await openFirmware(stock, "stock.ufw");
  assert.equal(calls, 2); assert.ok(sameBytes(firmwareChoice.bytes, made)); assert.equal(firmwareChoice.factory, true);
`));

test("the Flash button sends a Mini the whole file", () => run(`
  Object.assign(MINI_TIMES, T); chooseRadio("mini"); KNOWN_FIRMWARE[await sha256Hex(image)] = ["mini", "a made-up file"];
  await chooseFirmware(image, "own.ufw");
  const radio = new FakeMini(image); getPort = async () => radio;
  await runAppsAction("flash");
  assert.match($("appsStatus").textContent, /Firmware written/);
  assert.ok(sameBytes(radio.whole(), image)); assert.equal(radio.stage, "over");
`));
