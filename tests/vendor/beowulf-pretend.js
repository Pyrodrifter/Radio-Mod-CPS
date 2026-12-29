// A pretend radio, for trying the page without one and for its tests. It looks like a serial port of the browser, and answers like a radio from the shop, like
// the bootloader and like Beowulf, as far as radio.js asks. What a real one does is tested elsewhere: test_install.py has the real bootloader's code and the
// real firmware at the other end.
//
// This file is part of Beowulf, GPL-3.0.
import {crc16, crc32, join, scrambled} from "./radio.js";

const CHIP = 0x20_0000, SECTOR = 4096;
const be = (b, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
const words = b => new TextDecoder("latin1").decode(Uint8Array.from(b));
const pause = ms => new Promise(r => setTimeout(r, ms));

/** The memory chip of a radio from the shop, roughly: channels, settings, a calibration, a font and voices. */
function chip(which) {
  const m = new Uint8Array(CHIP).fill(255);
  const fill = (at, n, seed) => { for (let i = 0; i < n; i++) m[at + i] = 1 + (i * seed >>> 7) % 253; };
  fill(0, 22 * 32, 7919);
  fill(0x8000, 64, 104729);
  fill(0xF000, 0x140, 12997 + which);
  fill(0x1_0000, 0x1_2000, 15485);
  fill(0xC_0000, 0x1_0000, 32452);
  return m;
}

export class Pretend {
  /** `program`: a Beowulf that's on it already. `pace`: how much time it takes for its answers; 0 is none. `which`: every radio has another calibration. `lists`,
      `words`, `languages`: what Beowulf has in the memory chip. `inside`: what its radio chip says it is. */
  constructor({program = null, lists = null, words = null, languages = null, pace = 1, which = 0, inside = 0x4819} = {}) {
    Object.assign(this, {pace, program, inside, block: null, memory: chip(which), runs: "off", half: null, coming: [], greeted: false, talk: Promise.resolve(), wrote: new Set()});
    this.letters = this.memory.slice(0x1_0000, 0x2_2000);
    if (lists) this.memory.set(lists, 0x1_0000);
    if (words) this.memory.set(words, 0xB_0000);
    if (languages) this.memory.set(languages, 0x16_0000);
    this.turnOn();
  }

  /** Files like Baofeng's for this radio: a firmware that isn't Beowulf, with a block of data, and the letters it came with. */
  baofengs() {
    const some = (n, seed) => Uint8Array.from({length: n}, (_, i) => 1 + (i * seed >>> 9) % 251), size = n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
    return {firmware: join([2], size(61_440), size(4096), new Uint8Array(7), some(61_440, 40503), some(4096, 9973)), letters: this.letters};
  }

  // The browser's end of the cable.

  async open() {
    if (this.lost) throw new DOMException("Failed to open serial port.", "NetworkError");
    if (this.readable) throw new DOMException("The port is already open.", "InvalidStateError");
    this.readable = new ReadableStream({start: c => { this.out = c; }});
    this.writable = new WritableStream({write: b => this.hear(b)});
  }
  async close() {
    if (!this.readable) throw new DOMException("The port is already closed.", "InvalidStateError");
    if (this.readable.locked || this.writable.locked) throw new TypeError("Cannot cancel a locked stream");
    this.readable = this.writable = this.out = null;
  }
  getInfo() { return {usbVendorId: 0x1A86, usbProductId: 0x7523}; }

  unplug() {
    const {out} = this;
    this.lost = true;
    this.readable = this.writable = this.out = null;
    try { out?.error(new DOMException("The device has been lost.", "NetworkError")); } catch { /* it was closed */ }
  }
  plugIn() { this.lost = false; }

  // The person's hands. `runs`: off, starting, flash, factory, beowulf, or nothing if only half a program is there.

  becomes(what) { Object.assign(this, {runs: what, coming: [], greeted: false}); this.changed?.(); }
  turnOff() { this.becomes("off"); }
  turnOn(buttons = false) { buttons ? this.becomes("flash") : this.start(); }
  start() { this.becomes(this.half ? "nothing" : this.program ? "beowulf" : "factory"); }

  /** The first moments after the power comes on belong to the bootloader. */
  async restart() {
    this.becomes("starting");
    await pause(150 * this.pace + 20);
    if (this.runs === "starting") this.start();
  }

  // What it says.

  say(b, ms) {
    const from = this.runs;
    this.talk = this.talk.then(async () => {
      if (this.pace) await pause(ms * this.pace);
      if (from === this.runs) try { this.out?.enqueue(b); } catch { /* the cable is out */ }
    });
  }

  hear(b) {
    // The factory firmware starts anew when the computer has said nothing for two seconds.
    const now = performance.now();
    if (this.greeted && now - this.heard > (this.pace ? 2000 * this.pace : 100)) Object.assign(this, {greeted: false, coming: []});
    this.heard = now;
    this.coming.push(...b);
    if (this.runs === "factory") this.asFactory();
    else if (this.runs === "flash" || this.runs === "starting") this.asBootloader();
    else if (this.runs === "beowulf") this.asBeowulf();
    else this.coming = [];
  }

  asFactory() {
    if (!this.greeted) {
      const at = words(this.coming).indexOf("PROGRAMBFNORMALU");
      if (at < 0) return;
      this.greeted = true;
      this.coming.splice(0, at + 16);
      this.say(Uint8Array.of(6), 20);
    }
    while (this.coming.length) {
      const n = {F: 1, M: 1, S: 25, R: 4}[String.fromCharCode(this.coming[0])];
      if (!n) { this.coming.shift(); continue; }
      if (this.coming.length < n) return;
      const q = this.coming.splice(0, n);
      if (n === 25) this.say(Uint8Array.of(6), 5);
      else if (n === 1) this.say(q[0] === 0x46 ? Uint8Array.of(1, 0x36, 1, 0x74, 4, 0, 5, 0x20, 2, 0x20, 2, 0x60, 1, 3, 0x50, 3) : join("5RH     +L00000"), 5);
      else this.say(join(q, this.memory.slice(be(q, 1, 2), be(q, 1, 2) + 64)), 3);
    }
  }

  /** Whole frames of what has come: `head` first, the length of the data after `before` more bytes, `after` bytes behind the data. */
  *frames(head, before, after) {
    while (this.coming.length > before + 2) {
      if (this.coming[0] !== head) { this.coming.shift(); continue; }
      const n = 1 + before + 2 + be(this.coming, 1 + before, 2) + after;
      if (this.coming.length < n) return;
      yield Uint8Array.from(this.coming.splice(0, n));
    }
  }

  asBootloader() {
    for (const f of this.frames(0xAA, 2, 3)) {
      const command = f[1], number = f[2], data = f.subarray(5, -3);
      let how = 6;
      if (crc16(f.subarray(1, -3), 0) !== be(f, f.length - 3, 2)) how = 0xE1;
      else if (this.runs === "starting") { this.runs = "flash"; continue; }
      else if (command === 0x42) continue;
      else if (command === 4) this.half = {blocks: data[0], next: 0, data: new Uint8Array(data[0] * 1024)};
      else if (command === 5) this.half = {blocks: data[0], next: 0, data: new Uint8Array(data[0] * 1024), main: this.half.data};
      else if (command === 3 && number !== this.half?.next) how = 0xE2;
      else if (command === 3) { this.half.data.set(data, number * 1024); this.half.next++; }
      const answer = [command, how, 0, 0], c = crc16(answer, 0);
      this.say(join([0xAA], answer, [c >> 8, c & 255, 0xEF]), command === 3 ? 80 : 20);
      if (command === 0x45 && how === 6) {
        if (this.half?.next === this.half?.blocks) {
          if (this.half) {
            const main = scrambled(this.half.main ?? this.half.data);  // the veil comes off the same way it went on
            this.block = this.half.main ? this.half.data : this.block;
            this.program = words(main).includes("BEOWULF") ? main : null;
          }
          this.half = null;
        }
        this.talk = this.talk.then(() => this.start());
      }
    }
  }

  asBeowulf() {
    const m = this.memory;
    for (const f of this.frames(0xA6, 3, 2)) {
      const what = String.fromCharCode(f[1]), number = be(f, 2, 2), data = f.subarray(6, -2), at = number * 64;
      const answer = (b, ms, w = what) => {
        const body = join(w, f.subarray(2, 4), [b.length >> 8, b.length & 255], b), c = crc16(body, 0xFFFF);
        this.say(join([0xA6], body, [c >> 8, c & 255]), ms);
      };
      if (crc16(f.subarray(1, -2), 0xFFFF) !== be(f, f.length - 2, 2)) answer([1], 1, "!");
      else if (what === "H") answer([0, ...this.version, ...Array(12).fill(0x42), 0xEF, 0x40, 0x15, 3], 20);
      else if (what === "G") answer(number ? [0, 0] : [this.inside >> 8, this.inside & 255], 5);
      else if (what === "F") answer(sum(this.program.subarray(0, number * 1024)), 60);
      else if (what === "R") answer(m.slice(at, at + be(data, 0, 2)), 28);
      else if (what === "C") answer(join(...Array.from({length: be(data, 0, 2)}, (_, i) => sum(m.subarray(at + i * SECTOR, at + (i + 1) * SECTOR)))), 40);
      else if (what === "W" && (at >= 0x1_0000 && at + data.length <= 0xC_0000 || at >= 0x16_0000 && at + data.length <= 0x1A_0000)) { m.set(data, at); this.wrote.add(at >> 12); answer([], 16); }
      else if (what === "P") { this.percent = number; this.changed?.(); answer([], 2); }
      else if (what === "E") { answer([], 5); this.talk = this.talk.then(() => void this.restart()); }
      else answer([2], 1, "!");
    }
  }

  /** The program has its own number as text in it. */
  get version() { return words(this.program).match(/\d\.\d\.\d/)[0].split(".").map(Number); }
}

const sum = b => { const c = crc32(b); return [c >>> 24, c >>> 16 & 255, c >>> 8 & 255, c & 255]; };
