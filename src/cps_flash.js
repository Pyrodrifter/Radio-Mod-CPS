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
  async open(baudRate = 115200, signals = { dataTerminalReady: true, requestToSend: true }) {
    await this.port.open({ baudRate });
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
