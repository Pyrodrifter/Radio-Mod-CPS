// Run with node --test flash_tests.js after build.py. CPS_PAGE picks another page.
// Tests cps_flash.js: firmware files and the loaders of radios nobody here owns, each played by a simulated radio.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const page = fs.readFileSync(process.env.CPS_PAGE || path.resolve(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];

function run(body, more = {}) {
  const controls = new Map();
  const document = { getElementById(id) {
    if (!controls.has(id)) controls.set(id, { value: "", textContent: "", hidden: false, checked: false, dataset: {},
      classList: { toggle() {}, add() {}, remove() {} }, showModal() {}, append() {}, click() {} });
    return controls.get(id);
  }, createElement: undefined };
  const ctx = vm.createContext({ assert, document, navigator: { serial: {} }, performance, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    ReadableStream, WritableStream, DecompressionStream, Blob, Response, atob, btoa, crypto: globalThis.crypto, ...more });
  return vm.runInContext(`${script}
    ${RADIO}
    (async () => { ${body} })()`, ctx);
}

/* A serial port with a radio behind it. feed() gets what the page sends; send() answers. */
const RADIO = `
  class FakePort {
    constructor() { this.opens = []; this.signals = []; this.rx = []; }
    async open(options) {
      this.opens.push(options.baudRate); this.isOpen = true;
      const self = this;
      this.readable = new ReadableStream({ start(c) { self.ctrl = c; } });
      this.writable = new WritableStream({ write(c) { self.rx.push(...c); self.feed(); } });
    }
    async setSignals(s) { this.signals.push(s); }
    async close() { this.isOpen = false; this.readable = this.writable = null; }
    send(bytes) { if (this.isOpen) this.ctrl.enqueue(Uint8Array.from(bytes)); }
    feed() {}
  }
  /* The KDH loader, after the reference readings of it: states, limits, and storing what it unscrambled. */
  class FakeKdh extends FakePort {
    constructor({ limit = 0xF000, echo = false, awake = true, lose = -1, fail = -1 } = {}) {
      super(); Object.assign(this, { limit, echo, awake, lose, fail });
      this.state = 0; this.cmds = []; this.regions = [null, null]; this.count = 0; this.sector = 0; this.wakes = 0; this.restarted = false;
    }
    answer(cmd, status = 6) { const h = [cmd, status, 0, 0], c = crc16(h); this.send([0xAA, ...h, c >> 8, c & 255, 0xEF]); }
    feed() {
      while (this.rx.length >= 8) {
        if (this.rx[0] !== 0xAA) { this.rx.shift(); continue; }
        const n = this.rx[3] << 8 | this.rx[4];
        if (this.rx.length < 8 + n) return;
        const f = this.rx.splice(0, 8 + n);
        if (this.echo) this.send(f);
        assert.equal(f[5 + n] << 8 | f[6 + n], crc16(f.slice(1, 5 + n)));
        this.take(f[1], f[2], f.slice(5, 5 + n));
      }
    }
    take(cmd, arg, data) {
      if (cmd === 0x42) { this.wakes++; if (this.awake) this.answer(cmd, 0xE5); else if (this.wakes === this.wakeAt) { this.awake = true; this.answer(cmd); } return; }
      if (!this.awake) return;
      this.cmds.push(cmd);
      if (cmd === 1) { this.state = String.fromCharCode(...data) === "BOOTLOADER" ? 1 : 0; return this.answer(cmd, this.state ? 6 : 0xE1); }
      if (cmd === 4 || cmd === 5) {
        if (this.state !== (cmd === 4 ? 1 : 2)) return this.answer(cmd, 0xE5);
        this.sector = cmd - 4; this.state = 2; this.count = data[0]; this.regions[this.sector] = [];
        return this.answer(cmd);
      }
      if (cmd === 3) {
        const done = this.regions[this.sector], limit = this.sector ? 0x1000 : this.limit;
        if (this.state !== 2) return this.answer(cmd, 0xE5);
        if (data.length !== 1024) return this.answer(cmd, 0xE1);
        if (done.length === this.fail) return this.answer(cmd, 0xE3);
        if (arg !== done.length || arg * 1024 >= limit) return this.answer(cmd, 0xE2);
        const key = arg >= 2 && arg < this.count - 2 ? [null, "KDHT", "RBGI"][arg % 3] : null;
        done.push(data.map((b, i) => { const k = key?.charCodeAt(i & 3); return !key || [0, 255, k, k ^ 255].includes(b) ? b : b ^ k; }));
        if (done.length - 1 === this.lose) return;
        return this.answer(cmd);
      }
      if (cmd === 0x45) { this.restarted = true; return this.answer(cmd); }
      this.answer(cmd, 0xE5);
    }
    stored(sector = 0) { return Uint8Array.from(this.regions[sector].flat()); }
  }
  /* A program that starts like a real one: a stack in RAM and a start address in the image. */
  const program = (size, seed = 7, stack = 0x20003DF0) => {
    const b = Uint8Array.from({ length: size }, (_, i) => i * seed + (i >> 8) & 255);
    new DataView(b.buffer).setUint32(0, stack, true); new DataView(b.buffer).setUint32(4, 0x080010E1, true);
    return b;
  };
  const bf = (region, system = new Uint8Array(0)) => {
    const head = new Uint8Array(16).fill(0xFF), v = new DataView(head.buffer);
    head[0] = system.length ? 2 : 1; v.setUint32(1, region.length); v.setUint32(5, system.length);
    return Uint8Array.from([...head, ...region, ...system]);
  };
  const padded = (b, fill) => { const p = new Uint8Array(Math.ceil(b.length / 1024) * 1024).fill(fill); p.set(b); return p; };
`;

test("a factory .BF splits into its two parts exactly as its header says", () => run(`
  const app = program(5000), system = program(1500, 3);
  const image = parseFirmware(bf(app, system));
  assert.ok(sameBytes(image.region, app)); assert.ok(sameBytes(image.system, system));
  assert.equal(parseFirmware(bf(app)).system, null);
  const whole = bf(app, system), swap = (at, value) => { const b = whole.slice(); b[at] = value; return b; };
  for (const [bad, why] of [[whole.subarray(0, -1), /single application/], [Uint8Array.from([...whole, 0]), /single application/], [swap(0, 1), /single application/],
    [swap(0, 3), /single application/], [bf(app, program(4097)), /single application/], [bf(program(0xF001), system), /single application/], [swap(23, 0x20), /start address/], [swap(19, 0x10), /stack/]])
    assert.throws(() => parseFirmware(bad), why);
  assert.equal(parseFirmware(bf(program(0xF000), program(4096))).region.length, 0xF000, "the largest that fits");
`));

test("scrambling undoes itself, and leaves the first two and last two blocks alone", () => run(`
  const plain = program(9 * 1024 + 100), made = scrambleKdh(plain);
  assert.ok(sameBytes(scrambleKdh(made), plain));
  const same = i => sameBytes(made.subarray(i * 1024, (i + 1) * 1024), plain.subarray(i * 1024, (i + 1) * 1024));
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => same(i)), [true, true, false, true, false, false, true, false, true, true]);
`));

test("both parts reach the radio, each counted and numbered from 0, before it restarts", () => run(`
  const app = program(9000), system = program(1500, 3), radio = new FakeKdh({ echo: true }), seen = [];
  assert.equal(await flashFirmware(radio, parseFirmware(bf(app, system)), f => seen.push(f)), 11);
  assert.deepEqual(radio.cmds, [1, 4, ...Array(9).fill(3), 5, 3, 3, 0x45]);
  assert.ok(sameBytes(radio.stored(0), padded(scrambleKdh(app), 0)));
  assert.ok(sameBytes(radio.stored(1), padded(system, 0)));
  assert.equal(seen.at(-1), 1); assert.ok(seen.every((f, i) => !i || f > seen[i - 1]));
`));

test("a one-part file sends the same frames as before", () => run(`
  const app = program(9000), radio = new FakeKdh();
  assert.equal(await flashFirmware(radio, app), 9);
  assert.deepEqual(radio.cmds, [1, 4, ...Array(9).fill(3), 0x45]);
  assert.deepEqual(radio.opens, [115200]);
  assert.equal(radio.wakes, 0, "only a UV-32 is asked to wake");
`));

test("a .kdhx goes out as stored, and a UV-32 .bin is scrambled so it lands as it is", () => run(`
  const big = program(100 * 1024 + 50, 5, 0x200059A8);
  assert.throws(() => parseFirmware(big), /single application/);
  const vendor = parseFirmware(big, "kdhx"); assert.ok(sameBytes(vendor.region, big));
  let radio = new FakeKdh({ limit: 255 * 1024 });
  assert.equal(await flashFirmware(radio, vendor), 101);
  assert.ok(sameBytes(radio.stored(), scrambleKdh(padded(big, 0))));
  radio = new FakeKdh({ limit: 0x1E000 });
  await flashFirmware(radio, parseFirmware(big, "bin"));
  assert.ok(sameBytes(radio.stored(), padded(big, 0xFF)), "the radio ends up with the file itself");
  assert.throws(() => parseFirmware(program(0x1E001, 5, 0x200059A8), "bin"), /too big/);
  assert.throws(() => parseFirmware(program(3000, 5, 0x10000000), "bin"), /stack/);
  assert.throws(() => parseFirmware(bf(program(3000)), "kdhx"), /stack/, "a .BF isn't a .kdhx");
`));

test("a UV-32 is caught as it starts, or found already waiting", () => run(`
  const image = parseFirmware(program(6000, 5, 0x200059A8), "bin"), said = [];
  let radio = new FakeKdh({ limit: 0x1E000, awake: false }); radio.wakeAt = 5;
  await flashFirmware(radio, image, undefined, { wake: { look: 60, find: 3000, every: 10 }, onStatus: s => said.push(s) });
  assert.ok(radio.restarted); assert.equal(radio.wakes, 5);
  radio = new FakeKdh({ limit: 0x1E000 });
  await flashFirmware(radio, image, undefined, { wake: { look: 60, find: 3000, every: 10 } });
  assert.ok(radio.restarted); assert.equal(radio.wakes, 1);
  radio = new FakeKdh({ awake: false }); radio.wakeAt = -1;
  await assert.rejects(() => flashFirmware(radio, image, undefined, { wake: { look: 40, find: 60, every: 10 }, onStatus: s => said.push(s) }), /didn't answer/);
  assert.match(said.at(-1), /Turn the radio off/);
  assert.deepEqual(radio.cmds, [], "nothing was written");
`));

test("the line glitch of a radio being switched on doesn't end the wait", () => run(`
  const radio = new FakeKdh({ limit: 0x1E000, awake: false }); radio.wakeAt = 6;
  const take = radio.take.bind(radio);
  radio.take = (...a) => {
    if (radio.wakes === 2 && !radio.glitched) {
      radio.glitched = true;
      const old = radio.ctrl;
      radio.readable = new ReadableStream({ start(c) { radio.ctrl = c; } });
      old.error(Object.assign(new Error("break"), { name: "BreakError" }));
    }
    take(...a);
  };
  await flashFirmware(radio, parseFirmware(program(6000, 5, 0x200059A8), "bin"), undefined, { wake: { look: 2000, find: 2000, every: 10 } });
  assert.ok(radio.restarted && radio.glitched);
`));

test("a failed or unanswered block stops before the restart, and silence names the radio's own keys", () => run(`
  let radio = new FakeKdh({ fail: 2 });
  await assert.rejects(() => flashFirmware(radio, program(9000)), /couldn't write its flash/);
  assert.ok(!radio.restarted);
  radio = new FakeKdh({ awake: false });
  radio.wakeAt = -1;
  const Real = BootLink.prototype.bootReply; BootLink.prototype.bootReply = async () => false;
  await assert.rejects(() => flashFirmware(radio, program(9000), undefined, { keys: "Hold the two keys of this radio." }), /didn't answer.*Hold the two keys of this radio/s);
  BootLink.prototype.bootReply = Real;
`));
