// The radio's side of the install page: what goes over the cable, and in which order. It does the same as loader/beowulf.py, step by step, and passes the
// same tests (test_install.py). When something changes there, it has to change here.
//
// Nothing in here knows about the page:
//   port    the cable: write(bytes), read(n, seconds) gives what has come by then, clear(), wait(seconds), clock() in seconds
//   person  tell(what, data), ask(what, data), progress(what, done from 0 to 1)
//   store   keeps the copies: any(), of(radio): those of one as {name, bytes}, chip(radio): is there a whole copy of its memory chip?, keep(radio, name, bytes)
//   files   {program, lists, words, languages}
//
// This file is part of Beowulf, GPL-3.0. How the bootloader is spoken to comes from bf-5rh-firmware-open and UV-5RM-Kestrel (GPL-3.0).

// MARKS: from there to 0x1_0000 is what tells one radio from another.
const CHIP = 0x20_0000, SECTOR = 4096, MARKS = 0xE000, CALIBRATION = 0xF000, LISTS = 0x1_0000, LISTS_ROOM = 640 * 1024, WORDS = 0xB_0000, WORDS_ROOM = 64 * 1024, LANGUAGES = 0x16_0000, LANGUAGES_ROOM = 256 * 1024, LISTS_END = 0xC_0000, PROGRAM_ROOM = 61_440;
/** What the radio chip says on boards without a B. */
const FD6818 = 0x4819;
const ACK = 6, NOTHING = new Uint8Array(0);

/** Something the owner has to know, in words for them. `kind` lets the page add a picture. */
export class Trouble extends Error {
  constructor(kind, text) { super(text); this.kind = kind; }
}
/** The owner said no. */
export class Stopped extends Trouble {}
/** The cable isn't there any more. */
export class Gone extends Trouble {
  constructor(why = "") { super("gone", "The cable is gone." + (why ? ` (${why})` : "")); }
}
class HalfPlugged extends Trouble {
  constructor() { super("plug", "The computer hears only itself. Push the cable's plug all the way into the radio, it takes some force, and try again."); }
}

// --- bytes ---

const letters = s => Uint8Array.from(s, c => c.charCodeAt(0));
const be16 = n => [n >> 8 & 255, n & 255];
const get = (b, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
const get32le = (b, at) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const begins = (b, s) => same(b.subarray(0, s.length), letters(s));

export function join(...parts) {
  parts = parts.map(p => typeof p === "string" ? letters(p) : p);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function padded(b, step, filling) {
  const out = new Uint8Array(Math.ceil(b.length / step) * step).fill(filling);
  out.set(b);
  return out;
}

export function crc16(b, crc) {
  for (const x of b) {
    crc ^= x << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1 ^ 0x1021) & 0xFFFF : crc << 1;
  }
  return crc;
}

const TABLE = Uint32Array.from({length: 256}, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n; });
export function crc32(b) {
  let crc = ~0;
  for (let i = 0; i < b.length; i++) crc = TABLE[(crc ^ b[i]) & 255] ^ crc >>> 8;
  return ~crc >>> 0;
}

const sectors = b => Array.from({length: Math.ceil(b.length / SECTOR)}, (_, i) => b.subarray(i * SECTOR, (i + 1) * SECTOR));

// --- which radio is it? ---

/** The factory firmware's cable language veils everything below the calibration. */
function unveiled(b) {
  const key = letters("CO 7");
  return b.map((x, i) => { const k = key[i % 4]; return k === 32 || x === 0 || x === 255 || x === k || x === (k ^ 255) ? x : x ^ k; });
}

/** The factory firmware writes down the channel it's on whenever it starts: 16 bytes, twice, always behind the older ones, until the sector is full and it
    begins anew. The first 32 bytes say which lines are over. */
function lines(marks) {
  let n = SECTOR - 32;
  while (n && marks.subarray(16 + n, 32 + n).every(x => x === 255)) n -= 16;
  return marks.subarray(32, 32 + n);
}

/** Can these be the marks of one radio, once earlier and once later? The calibration has to be the same. That isn't enough: Kara's two radios have the same
    one, byte for byte. So one list has to go on where the other one stops, too. No firmware but the factory's writes there. */
function oneRadio(a, b) {
  const [x, y] = [lines(a), lines(b)].sort((p, q) => p.length - q.length);
  return same(a.subarray(SECTOR), b.subarray(SECTOR)) && same(y.subarray(0, x.length), x) && !x.length === !y.length;
}

/** The marks in a copy, if it has any. What came over the factory's cable wears its veil, all but the calibration. */
function marksIn({name, bytes}) {
  if (!/^(factory|memory-chip)-.*\.bin$/.test(name) || bytes.length < 0x1_0000) return [];
  const b = bytes.subarray(MARKS, 0x1_0000);
  return [bytes.length === CHIP ? b : join(unveiled(b.subarray(0, SECTOR)), b.subarray(SECTOR))];
}

// --- talking to Beowulf ---

/** The radio while Beowulf runs on it. The frames are described in firmware/core/src/cable.rs. */
export class Radio {
  static WHY = {2: "The radio refused that.", 3: "The radio's memory chip doesn't take what is written to it. It may be worn out."};

  constructor(port) { this.port = port; }

  /** The next whole frame. null: nothing came, or it was damaged. */
  async hear(seconds, said) {
    const end = this.port.clock() + seconds;
    for (let left; (left = end - this.port.clock()) > 0;) {
      if ((await this.port.read(1, left))[0] !== 0xA6) continue;
      const head = await this.port.read(5, 0.3);
      if (head.length < 5) return null;
      const n = get(head, 3, 2), rest = await this.port.read(n + 2, 0.3 + n / 8000);
      if (rest.length < n + 2 || crc16(join(head, rest.subarray(0, n)), 0xFFFF) !== get(rest, n, 2)) return null;
      if (said && same(join(head, rest), said)) continue;
      return {what: String.fromCharCode(head[0]), number: get(head, 1, 2), data: rest.slice(0, n)};
    }
    return null;
  }

  /** `times`: how often it's asked while no answer comes. When the radio says that the question arrived damaged, it's always asked again.
      After four seconds without a word the radio starts anew, and then it takes nothing long, such as a block to write. That's good: what it hadn't written yet may be lost, for example if the
      power was gone. So the work begins again, and compares what's there. */
  async ask(what, number = 0, data = NOTHING, seconds = 1, times = 12) {
    const body = join(what, be16(number), be16(data.length), data), frame = join([0xA6], body, be16(crc16(body, 0xFFFF)));
    for (let i = 0; i < 12; i++) {
      await this.port.clear();
      await this.port.write(frame);
      // The answers to these never look like the question. If one does, the plug has slipped half out, and the computer hears itself.
      const got = await this.hear(seconds, "RWCFG".includes(what) && frame.subarray(1));
      if (!got) {
        if (--times === 0) break;
        continue;
      }
      if (got.what === "!" && got.data.length === 1 && got.data[0] === 1) continue;
      if (got.what === "!") throw new Trouble("refused", Radio.WHY[got.data[0]] ?? `The radio says no (${got.data}).`);
      if (got.what === what && got.number === number) return got.data;
    }
    throw new Trouble("silent", "The radio doesn't answer any more. Is it still on, and the plug all the way in? Nothing is lost: just start again.");
  }

  /** What the radio says about itself, or null if it isn't Beowulf that's running. */
  async hello(times = 2) {
    let b;
    try {
      b = await this.ask("H", 0, NOTHING, 0.4, times);
    } catch (e) {
      if (e instanceof Gone || !(e instanceof Trouble)) throw e;
      return null;
    }
    if (!b.length) throw new HalfPlugged();  // that's what we asked, not an answer
    return {language: b[0], version: `${b[1]}.${b[2]}.${b[3]}`, battery: b[19]};
  }

  read(at, n) { return this.ask("R", at / 64, Uint8Array.from(be16(n))); }

  /** CRC-32 of each sector from `at` on. */
  async sums(at, n, moves = () => {}) {
    const out = [];
    while (out.length < n) {
      const some = Math.min(64, n - out.length), got = await this.ask("C", (at + out.length * SECTOR) / 64, Uint8Array.from(be16(some)), 2);
      for (let i = 0; i < some; i++) out.push(get(got, i * 4, 4));
      await moves(out.length / n);
    }
    return out;
  }

  write(at, data) { return this.ask("W", at / 64, data, 2); }
  percent(n) { return this.ask("P", Math.floor(n)); }

  /** CRC-32 of the first so many KB of the program. */
  async program(kb) { return get(await this.ask("F", kb), 0, 4); }

  /** What the radio chip says it is. While the radio saves its battery the chip sleeps and says nothing, but it wakes up twice a second. */
  async inside() {
    for (let i = 0; i < 40; i++) {
      const n = get(await this.ask("G", 0), 0, 2);
      if (n) return n;
      await this.port.wait(0.05);
    }
    return 0;
  }

  async restart() {
    try {
      await this.ask("E", 0, NOTHING, 2, 2);
    } catch (e) {
      if (!(e instanceof Trouble)) throw e;  // it has restarted already
    }
  }
}

// --- talking to the bootloader ---

function packet(command, argument = 0, data = NOTHING) {
  const body = join([command, argument], be16(data.length), data);
  return join([0xAA], body, be16(crc16(body, 0)), [0xEF]);
}

/** Sent in the first moments after the power comes on, it keeps the radio in flash mode. */
const STAY = packet(0x42);

/** The bootloader takes the file in blocks of 1 KB. The first two and last two are plain, of the others two in three have a simple veil. */
export function scrambled(image) {
  const n = Math.ceil(image.length / 1024), out = padded(image, 1024, 0);
  for (let i = 2; i < n - 2; i++) {
    if (i % 3 === 0) continue;
    const key = letters(i % 3 === 1 ? "KDHT" : "RBGI");
    for (let j = 0; j < 1024; j++) {
      const b = out[i * 1024 + j], k = key[j % 4];
      if (b !== 0 && b !== 255 && b !== k && b !== (k ^ 255)) out[i * 1024 + j] = b ^ k;
    }
  }
  return out;
}

export class Bootloader {
  // Its answer has the command again, and then how it went. This is how the published bootloader's own code does it; E3 was never seen.
  static DONE = 6; static DAMAGED = 0xE1; static ORDER = 0xE2; static FAILED = 0xE3; static UNEXPECTED = 0xE5;
  static ERRORS = {0xE2: "a block was out of order", 0xE3: "the processor's memory didn't take a block", 0xE5: "it didn't expect that"};

  constructor(port) { this.port = port; }

  /** true: done. false: no answer, `times` times. As long as the radio says that something arrived damaged, it gets it again. */
  async ask(command, argument = 0, data = NOTHING, seconds = 2, times = 5) {
    const {DONE, DAMAGED, ORDER, UNEXPECTED, ERRORS} = Bootloader;
    let heard = false, lost = false;
    const said = packet(command, argument, data);
    for (let i = 0; i < 30; i++) {
      await this.port.clear();
      await this.port.write(said);
      const end = this.port.clock() + seconds;
      let answer = null;
      for (let left; answer === null && (left = end - this.port.clock()) > 0;) {
        if ((await this.port.read(1, left))[0] !== 0xAA) continue;
        const got = await this.port.read(7, 0.3);
        if (same(got, said.subarray(1, 8))) {
          await this.port.read(said.length - 8, 0.3);  // the plug has slipped half out, and the computer hears itself
          continue;
        }
        if (got.length < 7 || crc16(got.subarray(0, 4), 0) !== get(got, 4, 2)) break;
        if (got[0] === command) answer = got[1];
      }
      // When an answer got lost, the same thing once more is out of order: it has been done already.
      if (answer === DONE || lost && (answer === ORDER || answer === UNEXPECTED)) return true;
      heard ||= answer !== null;
      lost ||= answer === null;
      if (answer !== null && answer !== DAMAGED) throw new Trouble("refused", `The radio's bootloader says no: ${ERRORS[answer] ?? answer}.`);
      if (answer === null && --times === 0) break;
    }
    if (heard) throw new Trouble("plug", "What I send arrives damaged at the radio, again and again. Is the plug all the way in?");
    return false;
  }

  async there(seconds = 0.4, times = 1) {
    try {
      return await this.ask(1, 0, letters("BOOTLOADER"), seconds, times);
    } catch (e) {
      if (e instanceof Gone || !(e instanceof Trouble)) throw e;
      return false;
    }
  }
}

// --- talking to the factory firmware, and to Kestrel ---

const STOPPED = "The radio stopped answering in the middle. Turn it off and on, push the plug all the way in, and try again.";

/** The factory firmware's own language, the way CHIRP speaks it. */
export class Factory {
  static THEN = [["F", 16], ["M", 15], ["SEND!\x05\x0D\x01\x01\x01\x04\x11\x08\x05\x0D\x0D\x01\x11\x0F\x09\x12\x09\x10\x04\x00", 1]];

  constructor(port) { this.port = port; this.about = []; }

  /** Does somebody answer the greeting, and the first question behind it? */
  async there() {
    await this.port.clear();
    await this.port.write(letters("PROGRAMBFNORMALU"));
    const got = await this.port.read(1, 0.6);
    if (got[0] === 0x50) throw new HalfPlugged();
    if (got[0] !== ACK) return false;
    const [words, n] = Factory.THEN[0];
    await this.port.write(letters(words));
    this.about = [await this.port.read(n, 0.6)];
    return this.about[0].length === n;
  }

  /** Beowulf speaks this language, too, for CHIRP. Its answer to the first question is its name. */
  isBeowulf() { return begins(this.about[0], "Beowulf"); }

  async open() {
    for (const [words, n] of Factory.THEN.slice(1)) {
      await this.port.write(letters(words));
      const got = await this.port.read(n, 0.6);
      if (got.length < n) throw new Trouble("silent", STOPPED);
      this.about.push(got);
    }
  }

  /** 64 bytes as they come over the cable. Channels and settings wear a veil, the calibration doesn't. */
  async read(at) {
    for (let i = 0; i < 4; i++) {
      await this.port.clear();
      await this.port.write(join("R", be16(at), [64]));
      const got = await this.port.read(68, 1);
      if (got.length === 68 && same(got.subarray(1, 4), join(be16(at), [64]))) return got.slice(4);
    }
    throw new Trouble("silent", STOPPED);
  }
}

/** Kestrel and Radio-Mod can read their memory chip out in pieces of 64 bytes. */
export class Kestrel {
  constructor(port) { this.port = port; }

  /** Does it answer, and really as Kestrel does? It could be a late answer to somebody else's greeting. `heard`: whether anybody has said anything. */
  async there() {
    await this.port.clear();
    await this.port.write(letters("PROGRAMBF-5RH"));
    const got = await this.port.read(1, 0.6);
    this.heard = got.length > 0;
    if (got[0] !== ACK) return false;
    try {
      return !!await this.read(0, 2);
    } catch (e) {
      if (e instanceof Gone || !(e instanceof Trouble)) throw e;
      return false;
    }
  }

  async read(at, times = 5) {
    const body = join("D", be16(at / 64), [0, 0]);
    for (let i = 0; i < times; i++) {
      await this.port.clear();
      await this.port.write(join([0xA6], body, be16(crc16(body, 0))));
      const got = await this.port.read(72, 1);
      if (got.length === 72 && crc16(got.subarray(1, 70), 0) === get(got, 70, 2)) return got.slice(6, 70);
    }
    throw new Trouble("silent", STOPPED);
  }
}

// --- the files that go on the radio ---

/** The files, filled up to whole blocks and sectors. Trouble if one isn't what it should be. */
export function checked({program, lists, words, languages}) {
  const word = at => get32le(program, at), damaged = what => new Trouble("files", `${what} on this page is damaged. Nothing was changed. Load the page again.`);
  const name = letters("BEOWULF");
  const named = program.some((b, i) => b === name[0] && same(program.subarray(i, i + name.length), name));
  if (!(named && program.length <= PROGRAM_ROOM && word(0) > 0x2000_0000 && word(0) <= 0x2000_4000 && word(4) > 0x0800_1000 && word(4) < 0x0801_0000 && word(4) & 1)) throw damaged("The firmware");
  if (!begins(lists, "BEOL\x03") || lists.length > LISTS_ROOM || get32le(lists, 28) !== lists.length || get32le(lists, 32) !== crc32(lists.subarray(64))) throw damaged("The list of repeaters");
  // Both have a checksum at the end.
  if (words.length !== WORDS_ROOM || crc16(words, 0xFFFF)) throw damaged("The file of letters");
  if (!begins(languages, "BEOT") || languages.length % SECTOR || languages.length > LANGUAGES_ROOM || crc16(languages, 0xFFFF)) throw damaged("The file of languages");
  return {program: padded(program, 1024, 0), lists: padded(lists, SECTOR, 255), words, languages};
}

/** The two parts of one of Baofeng's own files, as they go over the wire: the firmware, and the block of data that belongs to it. The bootloader wants whole
    kilobytes, so they're filled up with what blank memory holds. */
export function regions(raw) {
  const [n, a, b] = raw.length > 16 ? [raw[0], get(raw, 1, 4), get(raw, 5, 4)] : [0, 0, 0];
  if (n !== 2 || raw.length !== 16 + a + b || a <= 56 * 1024 || a > PROGRAM_ROOM || !b || b > SECTOR) throw new Trouble("damaged", "That isn't a complete factory firmware. Nothing was changed.");
  return [raw.subarray(16, 16 + a), raw.subarray(16 + a)].map(part => padded(part, 1024, 255));
}

// --- the work ---

const bare = said => said.toUpperCase().replace(/[\s_.–—]/g, "");
/** Is it a radio that Beowulf is for? `said`: the first line of its own test screen, the way somebody types it. */
export const fits = said => /^5RHNRF(B|V|$)/.test(bare(said));

export class Loader {
  constructor(port, person, files, store, today = () => new Date().toLocaleDateString("sv")) {
    Object.assign(this, {port, person, files, store, today, radio: new Radio(port), boot: new Bootloader(port), hello: null});
  }

  // What's there?

  /** beowulf, flash (the bootloader), kestrel, factory or nobody. */
  async who() {
    for (const first of [true, false]) {
      this.hello = await this.radio.hello();
      if (this.hello) return "beowulf";
      if (await this.boot.there()) return "flash";
      // The factory firmware goes into its computer mode at the letters PR and then wants the rest of its own greeting, or two seconds of silence. So
      // Kestrel, whose greeting begins the same way, comes last. Kestrel doesn't mind.
      this.factory = new Factory(this.port);
      if (await this.factory.there()) {
        if (!this.factory.isBeowulf()) return "factory";
        // It was still starting when it was asked for Beowulf. Now it speaks CHIRP's language until it has heard nothing for four seconds, and then it starts anew.
        await this.port.wait(4.5);
        this.hello = await this.radio.hello(12);
        return this.hello ? "beowulf" : "nobody";
      }
      if (first) {
        await this.port.wait(0.1);
        const kestrel = new Kestrel(this.port);
        if (await kestrel.there()) return "kestrel";
        // It may have been starting, or have heard something else just before. After the silence it listens again. Whoever has said something is Beowulf, still in CHIRP's language because it was slow to
        // answer: that takes more silence.
        await this.port.wait(kestrel.heard ? 4.5 : 2.3);
      }
    }
    return "nobody";
  }

  nobody() {
    return new Trouble("nobody", "The radio doesn't answer. Is it on, with its normal screen? Is the plug all the way in, without a gap? It takes some force.");
  }

  // Copies.

  /** A name for each radio, after what the factory measured on it. Of radios with the same calibration, the second one's name ends in -2. A radio whose list
      has begun anew gets another name, too. That does no harm; taking two radios for one could. */
  async name(marks) {
    const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", marks.slice(SECTOR))), plain = Array.from(sum.subarray(0, 4), b => b.toString(16).padStart(2, "0")).join("");
    for (let n = 1; ; n++) {
      const radio = n > 1 ? `${plain}-${n}` : plain, known = this.store.of(radio).flatMap(marksIn);
      if (!known.length || known.some(k => oneRadio(marks, k))) return radio;
    }
  }

  async keep(marks, name, bytes) {
    const radio = await this.name(marks);
    await this.store.keep(radio, name, bytes);
    await this.person.tell("kept", {radio, name, bytes});
  }

  checkCalibration(b) {
    // How much current the transmitter may draw: three tables, high, medium and low, each with a byte for every part of 400 to 520 and 136 to 174 MHz.
    const used = [0, 0x40, 0x80].flatMap(table => [0, 0x12].flatMap(from => Array.from(b.subarray(table + from, table + from + 12))));
    if (used.filter(x => x === 0 || x === 255).length > Math.floor(used.length / 4)) {
      throw new Trouble("calibration", "What the factory measured on this radio, its calibration, doesn't look right in the copy. Without it the radio couldn't transmit. " +
        "Try once more. If it says so again, please report it with the copy.");
    }
  }

  /** Everything the factory firmware gives away: channels, settings and the calibration, 64 KB. */
  async copyFactory() {
    const f = this.factory, wire = new Uint8Array(0x1_0000);  // `who` has greeted it just now
    await f.open();
    for (let at = 0; at < wire.length; at += 64) {
      wire.set(await f.read(at), at);
      await this.person.progress("copy", (at + 64) / wire.length);
    }
    const marks = join(unveiled(wire.subarray(MARKS, CALIBRATION)), wire.subarray(CALIBRATION));
    this.checkCalibration(marks.subarray(SECTOR));
    const about = {date: this.today(), answers: f.about.map(a => Array.from(a, b => b.toString(16).padStart(2, "0")).join("")),
      texts: f.about.map(a => Array.from(a, c => c >= 32 && c < 127 ? String.fromCharCode(c) : ".").join("")),
      note: "As it came over the cable: addresses below 0xF000 wear the factory's veil, see unveiled() in beowulf.py"};
    await this.keep(marks, `factory-${this.today()}.bin`, wire);
    await this.keep(marks, `factory-${this.today()}.json`, letters(JSON.stringify(about, null, 1)));
    return marks;
  }

  /** Kestrel gives away the whole memory chip. It takes some minutes. */
  async copyKestrel() {
    const k = new Kestrel(this.port), b = new Uint8Array(CHIP);
    for (let at = 0; at < CHIP; at += 64) {
      b.set(await k.read(at), at);
      await this.person.progress("chip", (at + 64) / CHIP);
    }
    const marks = b.slice(MARKS, 0x1_0000);
    this.checkCalibration(marks.subarray(SECTOR));
    await this.keep(marks, `memory-chip-${this.today()}.bin`, b);
    return marks;
  }

  /** The whole memory chip. The radio's own sum of each sector says which are blank, and whether the others have arrived well. */
  async copyChip() {
    await this.radio.percent(0);
    const b = new Uint8Array(CHIP).fill(255), blank = crc32(new Uint8Array(SECTOR).fill(255));
    // The radio takes some ten seconds to add it all up. That's a tenth of the whole.
    const sums = await this.radio.sums(0, CHIP / SECTOR, done => this.person.progress("chip", done / 10));
    const full = sums.flatMap((s, i) => s === blank ? [] : [i]);
    for (const [n, i] of full.entries()) {
      for (let tries = 3; ; tries--) {
        for (let k = 0; k < SECTOR; k += 1024) b.set(await this.radio.read(i * SECTOR + k, 1024), i * SECTOR + k);
        if (crc32(b.subarray(i * SECTOR, (i + 1) * SECTOR)) === sums[i]) break;
        if (tries === 1) throw new Trouble("plug", "The copy of the memory chip doesn't match the radio. Is the plug all the way in?");
      }
      await this.person.progress("chip", 0.1 + 0.9 * ((n + 1) / full.length));
      if (n % 4 === 0) await this.radio.percent((n + 1) * 100 / full.length);
    }
    return b;
  }

  async marks() {
    const parts = [];
    for (let at = MARKS; at < 0x1_0000; at += 1024) parts.push(await this.radio.read(at, 1024));
    return join(...parts);
  }

  /** Is there a whole copy of this radio's memory chip from before the lists? If not, it's made now. */
  async haveCopy() {
    const marks = await this.marks();
    if (await this.store.chip(await this.name(marks))) return;
    await this.person.tell("chip");
    const b = await this.copyChip();
    this.checkCalibration(b.subarray(CALIBRATION));
    await this.keep(marks, `memory-chip-${this.today()}.bin`, b);
  }

  // The firmware.

  async askBoard() {
    const said = await this.person.ask("board");
    if (!fits(said)) {
      throw new Stopped("board", `${said.trim() || "That"} is another radio inside. Beowulf would start on it, but neither hear nor talk, and there's no way back. Nothing was changed. ` +
        "It has to be 5RHNRF, or 5RHNRFB, sometimes with a space before the B or with -YP07 after it.");
    }
    return !bare(said).startsWith("5RHNRFB");
  }

  async flashMode(fromBeowulf) {
    if (fromBeowulf) {
      // It restarts, and in the first moments the bootloader listens. A message has to stand alone, so there's a pause after each.
      await this.radio.restart();
      const end = this.port.clock() + 1.5;
      while (this.port.clock() < end) {
        await this.port.write(STAY);
        await this.port.wait(0.015);
      }
      if (await this.boot.there(0.4, 3)) return;
    } else if (await this.boot.there()) {
      return;  // it's there already, so nobody has to touch it
    }
    await this.person.tell("hold");
    const end = this.port.clock() + 300;
    while (this.port.clock() < end) {
      if (await this.boot.there()) return;
      await this.port.wait(0.3);
    }
    throw new Trouble("flash mode", "The radio didn't come up in flash mode. Its firmware is what it was: turn it off and on, and start again.");
  }

  /** The bootloader is there. It gets the firmware, and the block of data that belongs to it if there's one, both as they go over the wire. Then it starts them. */
  async send(what, ...parts) {
    const lost = "The radio stopped answering while its firmware was being replaced. That's no harm: the part that takes a new one is untouched. Just start again.";
    const all = parts.reduce((n, p) => n + p.length, 0);
    let sent = 0;
    await this.person.tell("flashing");
    for (const [k, part] of parts.entries()) {
      if (!await this.boot.ask(4 + k, 0, Uint8Array.of(part.length / 1024))) throw new Trouble("flashing", lost);
      for (let i = 0; i < part.length; i += 1024) {
        if (!await this.boot.ask(3, i / 1024, part.subarray(i, i + 1024))) throw new Trouble("flashing", lost);
        await this.person.progress(what, (sent += 1024) / all);
      }
    }
    await this.boot.ask(0x45, 0, NOTHING, 2, 2);
  }

  /** The bootloader is there. Sends the program and waits until it runs. */
  async flash(program) {
    await this.send("firmware", scrambled(program));
    this.hello = null;
    for (let i = 0; i < 20 && !this.hello; i++) {
      await this.port.wait(0.3);
      this.hello = await this.radio.hello(1);
    }
    if (!this.hello) throw new Trouble("starting", "The firmware is on the radio, but it doesn't say hello. Turn the radio off and on, and start again.");
    if (await this.radio.program(program.length / 1024) !== crc32(program)) throw new Trouble("flashing", "The firmware on the radio isn't what I sent. Please start again.");
  }

  // The memory chip.

  /** Writes the sectors that differ and checks them. `firstLast`: the first one says that the rest is good, so it goes away first and comes last. */
  async fill(what, at, data, firstLast = false) {
    const now = sectors(data), sums = now.map(crc32), old = await this.radio.sums(at, now.length);
    let todo = sums.flatMap((s, i) => s === old[i] ? [] : [i]);
    if (!todo.length) return false;
    if (firstLast) {
      if (todo.length > 1 || todo[0]) await this.radio.write(at, new Uint8Array(64).fill(255));
      todo = [...todo.filter(i => i), 0];
    }
    for (const [n, i] of todo.entries()) {
      for (let k = 0; k < SECTOR; k += 1024) await this.radio.write(at + i * SECTOR + k, now[i].subarray(k, k + 1024));
      await this.person.progress(what, (n + 1) / todo.length);
      if (n % 4 === 0) await this.radio.percent((n + 1) * 100 / todo.length);
    }
    if (!same(await this.radio.sums(at, now.length), sums)) throw new Trouble("writing", "What I wrote isn't what the radio has now. Please start again.");
    return true;
  }

  // What the owner can ask for.

  /** The firmware, the lists, the languages and the letters. Before anything changes, everything that can be copied is copied. */
  async install() {
    const {program, lists, words, languages} = checked(this.files), {person} = this;
    const who = await this.who();
    if (who === "nobody") throw this.nobody();
    if (who === "beowulf" && await this.radio.program(program.length / 1024) === crc32(program)) {
      await person.tell("same", {version: this.hello.version});
    } else {
      let before = null;
      await person.tell("found", {who, version: this.hello?.version});
      if (who === "beowulf") {
        if (this.hello.battery === 0) throw new Trouble("battery", "The radio's battery is too low for this. Charge it first.");
        before = await this.marks();
      } else if (who === "flash") {
        if (!await this.store.any() && !await person.ask("no copy")) throw new Stopped("no copy", "Nothing was changed.");
      } else {
        before = who === "kestrel" ? await this.copyKestrel() : await this.copyFactory();
        if (who === "factory") {
          const plain = await this.askBoard();
          if (!await person.ask("no way back", {plain})) throw new Stopped("no way back", "Nothing was changed.");
        }
      }
      if (who !== "flash") await this.flashMode(who === "beowulf");
      await this.flash(program);
      await person.tell("installed", {version: this.hello.version});
      if (before && !same((await this.marks()).subarray(SECTOR), before.subarray(SECTOR))) {
        throw new Trouble("calibration", "The radio's calibration isn't what it was. Please don't transmit with it, and report this with the copies.");
      }
    }
    await this.haveCopy();
    await this.radio.percent(0);
    const news = [await this.fill("lists", LISTS, lists, true), await this.fill("words", WORDS, words), await this.fill("languages", LANGUAGES, languages)];
    if (!news.some(Boolean)) await person.tell("up to date");
    await this.radio.restart();
    await person.tell("done", {version: this.hello.version});
  }

  /** Back to the factory firmware. First its letters, because only Beowulf can write there, then the firmware and its block of data. */
  async stock({firmware, letters}) {
    const {person} = this, parts = regions(firmware), room = new Uint8Array(LISTS_END - LISTS).fill(255);
    if (!letters.length || letters.length > room.length) throw new Trouble("damaged", "The factory's letters aren't what they should be. Nothing was changed.");
    room.set(letters);
    const who = await this.who();
    let inside = FD6818, before = null;
    if (who === "nobody") throw this.nobody();
    if (who === "factory") throw new Trouble("stock already", "This radio has its factory firmware already. Nothing was changed.");
    if (who === "beowulf") {
      // Before anything else: once a computer reads the memory chip, the radio chip is off.
      inside = await this.radio.inside();
      if (this.hello.battery === 0) throw new Trouble("battery", "The radio's battery is too low for this. Charge it first.");
    }
    if (who === "kestrel" || inside !== FD6818) {
      throw new Trouble("no stock", "This is the board with a B, 5RHNRFB. Nobody has a factory firmware for it, and this one doesn't fit. Nothing was changed.");
    }
    await person.tell("back found", {who, version: this.hello?.version});
    if (who === "beowulf") {
      if (!await person.ask("back")) throw new Stopped("back", "Nothing was changed.");
      before = await this.marks();
      await this.radio.percent(0);
      await this.fill("letters", LISTS, room, true);
    } else if (!await person.ask("halfway")) {
      throw new Stopped("back", "Nothing was changed.");
    }
    await this.flashMode(who === "beowulf");
    await this.send("stock", ...parts);
    await person.tell("starts");
    await this.port.wait(3);
    for (let i = 0; await this.who() !== "factory"; i++) {
      if (i === 5) throw new Trouble("starting", "The factory firmware is on the radio, but it doesn't answer. Turn the radio off and on. If its screen stays dark, start again.");
    }
    if (before && !same((await this.copyFactory()).subarray(SECTOR), before.subarray(SECTOR))) {
      throw new Trouble("calibration", "The radio's calibration isn't what it was. Please don't transmit with it, and report this with the copies.");
    }
    await person.tell("stocked");
  }

  /** Copies everything the radio's firmware gives away, whichever it is, and changes nothing. */
  async backup() {
    const who = await this.who();
    if (who === "nobody") throw this.nobody();
    if (who === "flash") throw new Trouble("flash", "The radio is in flash mode, where nothing can be copied from it. Turn it off and on normally.");
    await this.person.tell("found", {who, version: this.hello?.version});
    if (who === "factory") return void await this.copyFactory();
    if (who === "kestrel") return void await this.copyKestrel();
    const b = await this.copyChip();
    await this.keep(b.slice(MARKS, 0x1_0000), `memory-chip-${this.today()}.bin`, b);
    await this.radio.restart();
  }
}
