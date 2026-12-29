/* ---------- firmware files, and the loaders that take them ---------- */
/* build.py puts this file into the CPS page. It knows files and serial protocols, not the page: cps_apps.js is the Firmware
   page and cps_radios.js says which radio uses what. flash_tests.js plays each radio's side. */

const BOOT_HEADER = 0xAA, BOOT_FOOTER = 0xEF, BOOT_ACK = 0x06, BOOT_CHUNK = 1024;
const BOOT_HANDSHAKE = 0x01, BOOT_UPDATE = 0x03, BOOT_PACKAGES = 0x04, BOOT_SYSTEM = 0x05, BOOT_WAKE = 0x42, BOOT_END = 0x45;
const BOOT_APP_START = 0x08001000, BOOT_SYSTEM_MOST = 0x1000;
const BOOT_ERRORS = {
  0xE1: "The bootloader reported a handshake, command or frame error.",
  0xE2: "The bootloader reported a sequence or length mismatch.",
  0xE3: "The bootloader couldn't write its flash.",
  0xE5: "The bootloader didn't recognise a command.",
};
/* The files a KDH loader takes. most: what fits above the loader. ram: the highest stack a program may start with.
   A .kdhx is for chips nobody has mapped here, so its limits are only those of the protocol. */
const IMAGES = {
  bf: { ext: "BF", most: 0xF000, ram: 0x20004000 },
  kdhx: { ext: "kdhx", most: 255 * BOOT_CHUNK, ram: 0x20100000 },
  bin: { ext: "bin", most: 0x1E000, ram: 0x20020000 },
  ufw: { ext: "ufw" },                      // the UV-5R Mini's container, which only known files are taken of
  dat: { ext: "dat" },                      // the UV-5RH PRO's, see parseDat
};

/* The loader unscrambles the blocks between the first two and the last two. Doing it twice undoes it. */
const KDH_KEYS = [null, [0x4B, 0x44, 0x48, 0x54], [0x52, 0x42, 0x47, 0x49]];
function scrambleKdh(bytes) {
  const out = bytes.slice(), blocks = Math.ceil(bytes.length / BOOT_CHUNK);
  for (let at = 2 * BOOT_CHUNK; at < Math.min(out.length, (blocks - 2) * BOOT_CHUNK); at++) {
    const key = KDH_KEYS[Math.floor(at / BOOT_CHUNK) % 3]?.[at & 3], b = out[at];
    if (key !== undefined && b !== 0 && b !== 0xFF && b !== key && b !== (key ^ 0xFF)) out[at] = b ^ key;
  }
  return out;
}

/* { region, system }, both as the loader wants them. system is the second part of a factory .BF, or null.
   Only the first two and last two blocks are plain in a file, and the program's start is in the first. */
function parseFirmware(bytes, kind = "bf") {
  const { most, ram } = IMAGES[kind];
  if (bytes.length < 24) throw new Error("That file is too short to be firmware.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), start = kind === "bf" ? 16 : 0;
  let length = bytes.length, system = null;
  if (kind === "bf") {
    const count = bytes[0], extra = view.getUint32(5);
    length = view.getUint32(1);
    if (count !== (extra ? 2 : 1) || bytes.length !== 16 + length + extra || length < 8 || length > most || extra > BOOT_SYSTEM_MOST) {
      throw new Error("That .BF isn't a single application image, or one with its system part, for this bootloader.");
    }
    if (extra) system = bytes.subarray(16 + length);
  } else if (length > most) throw new Error(`That file is too big for this radio. The most it takes is ${most / 1024} KB.`);
  const stack = view.getUint32(start, true), reset = view.getUint32(start + 4, true);
  if (!(stack > 0x20000000 && stack <= ram && stack % 4 === 0)) throw new Error("That isn't firmware for this radio: its stack pointer is outside the radio's RAM.");
  if (!(reset & 1) || (reset & ~1) >>> 0 < BOOT_APP_START || (reset & ~1) >>> 0 >= BOOT_APP_START + length) {
    throw new Error("That firmware's start address is outside the image.");
  }
  let region = bytes.subarray(start, start + length);
  if (kind === "bin") {                     // a plain program: the loader expects its blocks scrambled
    const whole = new Uint8Array(Math.ceil(length / BOOT_CHUNK) * BOOT_CHUNK).fill(0xFF);
    whole.set(region);
    region = scrambleKdh(whole);
  }
  return { region, system };
}
const parseBf = bytes => parseFirmware(bytes).region;
const firmwareBlocks = ({ region, system }) => Math.ceil(region.length / BOOT_CHUNK) + Math.ceil((system?.length ?? 0) / BOOT_CHUNK);

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- ZIP files ---------- */
/* What a ZIP's own list says is in it: [{ name, size, read }]. read() unpacks one file and checks it. */
const isZip = bytes => bytes.length > 22 && bytes[0] === 0x50 && bytes[1] === 0x4B && (bytes[2] === 3 || bytes[2] === 5);
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n >>> 0; });
const crc32 = bytes => { let c = 0xFFFFFFFF; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ c >>> 8; return ~c >>> 0; };
function zipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), hurt = () => new Error("That ZIP is damaged. Download it again.");
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 22 - 0xFFFF) && view.getUint32(end, true) !== 0x06054B50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054B50) throw hurt();
  const entries = [];
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014B50) throw hurt();
    const [flags, method] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)];
    const [crc, packed, size] = [16, 20, 24].map(o => view.getUint32(at + o, true));
    const [nameLength, extra, comment] = [28, 30, 32].map(o => view.getUint16(at + o, true)), local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, size, async read() {
      if (flags & 1) throw new Error(`${name} is locked with a password.`);
      if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034B50) throw hurt();
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true), data = bytes.subarray(from, from + packed);
      let out;
      if (method === 0) out = data.slice();
      else if (method === 8) {
        out = new Uint8Array(size);
        const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
        let filled = 0;
        try {
          for (let part; !(part = await reader.read()).done; filled += part.value.length) out.set(part.value, filled);
        } catch { throw hurt(); }                   // broken, or longer than the list says
        if (filled !== size) throw hurt();
      } else throw new Error(`${name} is packed in a way BaoForge can't open. Unpack the ZIP and open the file itself.`);
      if (out.length !== size || crc32(out) !== crc) throw hurt();
      return out;
    } });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

/* ---------- the KDH loader (same protocol as flash_bf.py) ---------- */
function bootFrame(cmd, args, data = new Uint8Array(0)) {
  const body = new Uint8Array(4 + data.length);
  body[0] = cmd; body[1] = args; body[2] = data.length >> 8; body[3] = data.length & 255;
  body.set(data, 4);
  const crc = crc16(body);
  const frame = new Uint8Array(body.length + 4);
  frame[0] = BOOT_HEADER; frame.set(body, 1);
  frame[frame.length - 3] = crc >> 8; frame[frame.length - 2] = crc & 255; frame[frame.length - 1] = BOOT_FOOTER;
  return frame;
}

/* A radio being switched on or off can upset the line. That ends the stream it came in on but not the port, which then
   offers a new one, so listening goes on. */
const LINE_GLITCH = /^(BreakError|FramingError|ParityError|BufferOverrunError)$/;
class SteadyLink extends Link {
  async open(baudRate = 115200, signals = { dataTerminalReady: true, requestToSend: true }, options = {}) {
    this.closed = false; this.buf.length = 0;
    await this.port.open({ baudRate, ...options });
    if (this.port.setSignals) await this.port.setSignals(signals).catch(() => {});
    this.writer = this.port.writable.getWriter();
    this.reader = this.port.readable.getReader();
    this.pump = (async () => {
      for (let glitches = 0; ;) {
        try {
          const { value, done } = await this.reader.read();
          if (done) break;
          for (const b of value) this.buf.push(b);
          this.waiter?.(); this.waiter = null;
        } catch (e) {
          if (!LINE_GLITCH.test(e?.name) || !this.port.readable || ++glitches > 2000) break;
          try { this.reader.releaseLock(); } catch { /* it was released with the stream */ }
          await new Promise(res => setTimeout(res, 20));
          try { this.reader = this.port.readable.getReader(); } catch { break; }
        }
      }
      this.closed = true;
      this.waiter?.(); this.waiter = null;
    })();
  }
}

class BootLink extends SteadyLink {
  patience = 2000;
  /* Replies carry no data; the bootloader also echoes what it was sent, which is skipped. */
  async bootReply(cmd, request, deadline) {
    while (true) {
      const h = await this.take(1, deadline);
      if (!h) return false;
      if (h[0] !== BOOT_HEADER) continue;
      const head = await this.take(4, deadline);
      if (!head) return false;
      const length = head[2] << 8 | head[3];
      if (length > BOOT_CHUNK) continue;
      const rest = await this.take(length + 3, deadline);
      if (!rest) return false;
      if (length || rest[2] !== BOOT_FOOTER) continue;
      const packet = [BOOT_HEADER, ...head, ...rest];
      if (packet.length === request.length && packet.every((b, i) => b === request[i])) continue;
      if ((rest[0] << 8 | rest[1]) !== crc16(head)) continue;
      const [replyCmd, status] = head;
      if (replyCmd === cmd) {
        if (status === BOOT_ACK) return true;
        throw new Error(BOOT_ERRORS[status] || `The bootloader answered with status ${status}.`);
      }
      if (BOOT_ERRORS[replyCmd]) throw new Error(BOOT_ERRORS[replyCmd]);
    }
  }

  async bootSend(cmd, args = 0, data = undefined, retries = 1) {
    const frame = bootFrame(cmd, args, data);
    for (let i = 0; i < retries; i++) {
      this.buf.length = 0;
      await this.writer.write(frame);
      if (await this.bootReply(cmd, frame, performance.now() + this.patience)) return;
    }
    throw new Error(cmd === BOOT_HANDSHAKE ? "The bootloader didn't answer." : `The bootloader stopped answering (command ${cmd}).`);
  }

  /* A loader without flash-mode keys listens only for a moment after the radio starts, so it is asked over and over.
     True once it answers: 06 as the radio starts, E5 when it was waiting in its loader already. */
  async wake(ms, every) {
    const frame = bootFrame(BOOT_WAKE, 0), until = performance.now() + ms;
    let heard = [];
    this.buf.length = 0;
    while (performance.now() < until && !this.closed) {
      await this.writer.write(frame);
      const next = performance.now() + every;
      for (let b; (b = await this.take(1, next));) {
        heard = [...heard.slice(-7), b[0]];
        const [start, cmd, status, high, low, crcHigh, crcLow, end] = heard;
        if (start !== BOOT_HEADER || cmd !== BOOT_WAKE || high || low || end !== BOOT_FOOTER || (crcHigh << 8 | crcLow) !== crc16(heard.slice(1, 5))) continue;
        if (status === BOOT_ACK || status === 0xE5) { await new Promise(res => setTimeout(res, 120)); return true; }
      }
    }
    return false;
  }
}

/* image: what parseFirmware made, or one bare region. keys: how this radio gets into flash mode, for when it is silent.
   wake: for a radio without such keys, how long to look for one that is on, then to wait for it to be turned on. */
async function flashFirmware(serialPort, image, onProgress = () => {}, { keys = "", wake = null, onStatus = () => {} } = {}) {
  const { region, system } = image.region ? image : { region: image, system: null };
  const link = new BootLink(serialPort), total = firmwareBlocks({ region, system });
  let done = 0;
  const send = async (bytes, count) => {
    const blocks = Math.ceil(bytes.length / BOOT_CHUNK);
    await link.bootSend(count, 0, Uint8Array.of(blocks));
    for (let seq = 0; seq < blocks; seq++) {
      const chunk = new Uint8Array(BOOT_CHUNK);
      chunk.set(bytes.subarray(seq * BOOT_CHUNK, (seq + 1) * BOOT_CHUNK));
      // A lost reply may mean this page was written already: stop, and start over from page 0.
      await link.bootSend(BOOT_UPDATE, seq, chunk);
      onProgress(++done / total);
    }
  };
  await link.open();
  try {
    if (wake) {
      link.patience = 6000;                  // it erases more at a time
      if (!await link.wake(wake.look, wake.every)) {
        onStatus("Turn the radio off, wait two seconds, then turn it on normally, without holding any button. Then wait.");
        if (!await link.wake(wake.find, wake.every)) throw new Error("The radio didn't answer as it started. Check that the cable is pushed fully in, then try again. Nothing was written.");
      }
      onStatus("Radio found. Don't touch it or the cable.");
    }
    try { await link.bootSend(BOOT_HANDSHAKE, 0, new TextEncoder().encode("BOOTLOADER"), 5); } catch (error) {
      throw /didn't answer/.test(error.message) ? new Error(`The bootloader didn't answer, so nothing was written. ${keys || "Turn the radio off, hold both small side buttons, turn it on, and keep the screen black."}`) : error;
    }
    await send(region, BOOT_PACKAGES);
    if (system) await send(system, BOOT_SYSTEM);
    await link.bootSend(BOOT_END);
    return total;
  } finally {
    await link.close();
  }
}

/* ---------- the UV-5RH PRO ---------- */
/* Its file is 80 bytes about the program and then the program. Its loader answers every step with an A. The facts are from
   fw_updater.py, which the UV-5RH PRO Radio Mod uses. */
const DAT_HEAD = 80, V2_ACK = 0x41, V2_ANSWER = "V2_00_00";
const V2_TIMES = { find: 30000, answer: 3000, step: 5000, erase: 15000, end: 15000 };
const V2_AGAIN = "Turn the radio off, get it back into its update mode and flash again.";
const latin = text => [...text].map(c => c.charCodeAt(0));
function parseDat(bytes) {
  const says = (at, text) => latin(text).every((c, i) => bytes[at + i] === c);
  if (bytes.length <= DAT_HEAD || !says(0, "BaoFeng") || !says(16, "BF_5RH") || !says(48, "V2")) throw new Error("That isn't firmware for a UV-5RH PRO.");
  if (new DataView(bytes.buffer, bytes.byteOffset).getUint32(64) !== bytes.length - DAT_HEAD) throw new Error("That firmware file is incomplete. Get it again.");
  return { region: bytes, system: null };
}

async function flashV2(serialPort, file, onProgress = () => {}, { keys = "", onStatus = () => {}, times } = {}) {
  const link = new SteadyLink(serialPort), wait = { ...V2_TIMES, ...times }, program = file.subarray(DAT_HEAD);
  /* Sends one step, and again if the radio didn't take it. */
  const step = async (bytes, ms, tries, problem) => {
    for (let i = 0; i < tries; i++) {
      if (i) await new Promise(res => setTimeout(res, Math.min(500, ms / 10)));
      link.buf.length = 0;
      await link.writer.write(Uint8Array.from(bytes));
      if ((await link.take(1, performance.now() + ms))?.[0] === V2_ACK) return;
    }
    throw new Error(problem);
  };
  await link.open();
  try {
    onStatus("Looking for the radio…");
    let heard = "";
    for (const until = performance.now() + wait.find; !heard.includes(V2_ANSWER);) {
      if (heard.includes("#UPDATE?")) throw new Error("This radio has another loader than the PRO this is made for. Nothing was erased. Turn it off and on.");
      if (performance.now() > until) throw new Error(`The radio didn't answer, so nothing was erased. ${keys}`.trim());
      heard = ""; link.buf.length = 0;
      await link.writer.write(Uint8Array.from(latin("DOWNLOAD")));
      for (const end = performance.now() + wait.answer; heard.length < 64 && !/V2_00_00|#UPDATE\?/.test(heard);) {
        const got = await link.take(1, end);
        if (!got) break;
        heard += String.fromCharCode(...got);
      }
    }
    await step([V2_ACK], wait.step, 1, "The radio stopped answering before anything was erased. Turn it off and start again.");
    onStatus("Radio found. Flashing. Don't touch the radio or the cable.");
    onProgress(0);
    await step([...latin("F-ERASE"), 0xFF, 40, 6, 136, 25, 19, 3, 24, 32], wait.erase, 3, `The radio didn't confirm the erase. ${V2_AGAIN}`);
    await step(latin("PROGRAM1"), wait.step, 2, `The radio stopped after the erase. ${V2_AGAIN}`);
    let sum = 0;
    for (let at = 0; at < program.length; at += BOOT_CHUNK) {
      const data = program.subarray(at, at + BOOT_CHUNK);
      for (const b of data) sum += b;
      await step([at >>> 24, at >>> 16 & 255, at >>> 8 & 255, at & 255, 0, ...data], wait.step, 3, `The radio stopped taking the program after ${Math.round(at / program.length * 100)}%. ${V2_AGAIN}`);
      onProgress(Math.min(0.99, (at + data.length) / program.length));
    }
    await step([...latin("END"), 0xFF, 0xFF, sum >>> 24, sum >>> 16 & 255, sum >>> 8 & 255, sum & 255], wait.end, 3, `The radio's final check failed. ${V2_AGAIN}`);
    onProgress(1);
  } finally {
    await link.close();
  }
}

/* ---------- the UV-5R Mini ---------- */
/* The radio drives: it asks for the bytes it wants and this only answers, first in its update mode and then, after it has
   restarted, in its loader. Frame: AA 55, length (command and data), command, data, CRC. The facts are from the UV-5R Mini
   Radio Mod's mini_fw_update.py. */
const MINI_SLOW = 9600, MINI_FAST = 38400, MINI_MOST = 0x1000;
const MINI_RATE = 1, MINI_DATA = 2, MINI_RESULT = 3, MINI_LENGTH = 4, MINI_PING = 6;
const MINI_TIMES = { listen: 2000, ping: 1000, find: 60000, settle: 300, hello: 1500, quiet: 4000, restart: 3000, idle: 60000, reply: 10 };
const MINI_AGAIN = "Leave the cable in, turn the radio off and on without holding any button (the screen stays dark), and flash again. It then goes on more slowly, for about 10 minutes.";
const MINI_ERRORS = {
  0x01: "The radio says this file isn't for it. Nothing was written. Turn it off and on.",
  0x83: "The radio refused the file: it is for other firmware. Nothing was written.",
  0x86: "The radio says it has this firmware already, or can't replace what it has with this file. Nothing was erased.",
  0x87: `The radio took nothing. ${MINI_AGAIN}`,
  0x88: `Everything was sent, but the radio's final check failed. ${MINI_AGAIN}`,
  0x8A: "This file is for another factory version than the one on the radio. Nothing was written. Turn it off and on.",
  0x8F: "The radio's memory is laid out for another file. Nothing was erased. Turn it off and on.",
  0x90: "The file is too long for this radio. Nothing was erased.",
};
const readLe32 = (bytes, at) => (bytes[at] | bytes[at + 1] << 8 | bytes[at + 2] << 16 | bytes[at + 3] << 24) >>> 0;
const le32 = value => [value & 255, value >>> 8 & 255, value >>> 16 & 255, value >>> 24];

class MiniLink extends SteadyLink {
  signals = false;
  start(rate) { this.rate = rate; return this.open(rate, { dataTerminalReady: this.signals, requestToSend: this.signals }); }
  async setSignals() {
    this.signals = true;
    if (this.port.setSignals) await this.port.setSignals({ dataTerminalReady: true, requestToSend: true }).catch(() => {});
  }
  /* A port only changes its speed by being opened again, and what was sent has to be out of the cable by then. */
  async setRate(rate) {
    if (rate === this.rate) return;
    await new Promise(res => setTimeout(res, Math.max(0, (this.busyUntil ?? 0) - performance.now())));
    await this.close();
    await this.start(rate);
  }
  async send(cmd, data = []) {
    const f = Uint8Array.from([0xAA, 0x55, data.length + 1 & 255, data.length + 1 >> 8, cmd, ...data, 0, 0]), crc = crc16(f.subarray(0, -2));
    f[f.length - 2] = crc & 255; f[f.length - 1] = crc >> 8;
    await this.writer.write(f);
    this.busyUntil = performance.now() + f.length * 10000 / this.rate + 40;       // ten bits a byte, and a margin
  }
  async peek(n, until) { const got = await this.take(n, until); if (got) this.buf.unshift(...got); return got; }
  /* The next whole frame, or null. The radio's own are short, so a long one is noise that looks like a start. */
  async frame(ms) {
    for (const until = performance.now() + ms; ;) {
      const head = await this.peek(7, until);
      if (!head) return null;
      const length = head[2] | head[3] << 8;
      if (head[0] === 0xAA && head[1] === 0x55 && length && length <= 256) {
        const f = await this.peek(length + 6, until);
        if (f && (f.at(-2) | f.at(-1) << 8) === crc16(f.slice(0, -2))) { this.buf.splice(0, f.length); return { cmd: f[4], data: f.slice(5, -2) }; }
      }
      this.buf.shift();
    }
  }
}

async function flashMini(serialPort, image, onProgress = () => {}, { keys = "", onStatus = () => {}, times = MINI_TIMES } = {}) {
  const link = new MiniLink(serialPort);
  let fast = MINI_FAST, inLoader = false, reads = 0, area = 0, furthest = 0, greeting = false, missed = 0;
  /* Names the loader's speed and changes to it. It then greets again at that speed. */
  const setLoaderRate = async () => {
    inLoader = true;
    await link.send(MINI_RATE, le32(fast));
    greeting = link.rate !== fast;
    await link.setRate(fast);
  };
  await link.start(MINI_SLOW);
  try {
    /* A radio that talks first was left in the middle of an update. It goes on at the slow, safe speed. */
    onStatus("Looking for the radio…");
    let first = null;
    for (const until = performance.now() + times.listen; !first && performance.now() < until;) {
      const f = await link.frame(until - performance.now());
      if (f?.cmd === MINI_RATE) first = f;
    }
    if (first) {
      onStatus("The radio is in the middle of an update. Going on slowly, which takes about 10 minutes. Don't touch the radio or the cable.");
      fast = MINI_SLOW;
      await setLoaderRate();
    } else {
      const from = performance.now();
      for (let pong = false; !pong;) {
        const spent = performance.now() - from;
        if (spent > times.find) throw new Error(`The radio didn't answer, so nothing was written. ${keys}`.trim());
        if (spent > times.find / 2 && !link.signals) await link.setSignals();      // some cables pass its answers only then
        await link.send(MINI_PING);
        for (let f = await link.frame(times.ping); f && !pong; f = pong ? null : await link.frame(times.settle)) pong = f.cmd === MINI_RATE && !f.data.length;
      }
      while (await link.frame(times.settle)) { /* answers to earlier pings */ }
      onStatus("Radio found. This takes about 4 minutes, and the screen may go dark. Don't touch the radio or the cable.");
      await link.send(MINI_RATE, le32(MINI_SLOW));
    }

    for (let heard = performance.now(); ;) {
      const fastLoader = inLoader && link.rate === MINI_FAST && area && !greeting;
      const f = await link.frame(greeting ? times.hello : fastLoader ? times.quiet : times.idle);
      if (!f) {
        if (greeting && missed++ < 5 || fastLoader && performance.now() - heard < times.idle) {
          /* It missed the change of speed or started over, and greets once at the slow speed. Offer the speed again either way. */
          await link.setRate(MINI_SLOW);
          await link.frame(times.restart);
          await setLoaderRate();
          continue;
        }
        throw new Error(`The radio stopped answering. ${inLoader ? MINI_AGAIN : "Nothing was written yet. Turn it off and start again."}`);
      }
      heard = performance.now(); greeting = false;
      const { cmd, data } = f;
      if (cmd === MINI_RATE) {
        if (inLoader || reads) await setLoaderRate();
      } else if (cmd === MINI_LENGTH && inLoader && data.length >= 4) {
        area = readLe32(data, 0);
        await link.send(MINI_LENGTH, data);
      } else if (cmd === MINI_RESULT && data.length) {
        if (inLoader) await link.send(MINI_RESULT, data);
        if (data[0] || !inLoader) throw new Error(MINI_ERRORS[data[0]] ?? `The radio ended the update with code ${data[0]}. ${inLoader ? MINI_AGAIN : "Nothing was written."}`);
        onProgress(1);
        await new Promise(res => setTimeout(res, times.settle));            // the answer has to leave the cable
        return image.length;
      } else if (cmd === MINI_DATA && data.length >= 8) {
        const from = readLe32(data, 0), length = readLe32(data, 4);
        if (!length || length > MINI_MOST || from + length > image.length) throw new Error("The radio asked for something that isn't in the file, so nothing more was sent. This file may be for another version of the radio.");
        reads++;
        if (inLoader) await new Promise(res => setTimeout(res, times.reply)); // it needs a moment to listen again
        await link.send(MINI_DATA, [...data.slice(0, 8), ...image.subarray(from, from + length)]);
        if (inLoader && area) onProgress(furthest = Math.max(furthest, Math.min(0.99, (from + length) / image.length)));
      }
    }
  } finally {
    await link.close();
  }
}

/* The Mini refuses Baofeng's own file as it is. Its contents go into the container of the Radio Mod's file, whose loader
   part takes them; only the three checksums over them change. After the project's make_back_to_stock.py, by lllSANTOSlll. */
const MINI_CONTENTS = 0x200, MINI_CONTENTS_SIZE = 0x7B000;
function miniContainer(bytes) {
  const wrong = () => new Error("That isn't firmware for a UV-5R Mini.");
  const cipher = part => { let key = 0xFFFF; return part.map(b => { const out = b ^ key & 255; key = (key << 1 ^ (key & 0x8000 ? 0x1021 : 0)) & 0xFFFF; return out; }); };
  if (bytes.length < MINI_CONTENTS + MINI_CONTENTS_SIZE) throw wrong();
  const head = cipher(bytes.slice(0, 0x40)), count = head[8] | head[9] << 8;
  if (count < 1 || count > 5) throw wrong();
  const entries = Array.from({ length: count }, (_, i) => cipher(bytes.slice(0x40 + i * 0x50, 0x90 + i * 0x50)));
  const entry = entries.find(e => String.fromCharCode(...e.subarray(0x40, 0x49)) === "flash.bin");
  if (!entry || readLe32(entry, 8) !== MINI_CONTENTS || readLe32(entry, 12) !== MINI_CONTENTS_SIZE) throw wrong();
  const contents = bytes.subarray(MINI_CONTENTS, MINI_CONTENTS + MINI_CONTENTS_SIZE);
  if ((entry[4] | entry[5] << 8) !== crc16(contents)) throw new Error("That firmware file is damaged. Get it again.");
  return { head, entries, entry, contents, cipher };
}
function miniBackToStock(custom, stock) {
  const { head, entries, entry, cipher } = miniContainer(custom), { contents } = miniContainer(stock), made = custom.slice();
  const put = (into, at, crc) => { into[at] = crc & 255; into[at + 1] = crc >> 8; };
  made.set(contents, MINI_CONTENTS);
  put(entry, 4, crc16(contents));
  entries.forEach((e, i) => made.set(cipher(e), 0x40 + i * 0x50));
  put(head, 2, crc16(made.subarray(0x40, 0x40 + entries.length * 0x50)));
  put(head, 0, crc16(head.subarray(2)));
  made.set(cipher(head));
  return made;
}
