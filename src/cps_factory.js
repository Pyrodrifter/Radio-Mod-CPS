/* ---------- backup of a radio that still has factory firmware ---------- */
/* The factory firmware speaks another protocol than this project's (the one radio_read.py uses). Only the handshake and
   read commands below are ever sent, so nothing here can write to the radio. */
const STOCK_IDENT = new TextEncoder().encode("PROGRAMBFNORMALU");
const STOCK_HELLOS = [[[0x46], 16], [[0x4D], 15],
  [[0x53, 0x45, 0x4E, 0x44, 0x21, 0x05, 0x0D, 0x01, 0x01, 0x01, 0x04, 0x11, 0x08, 0x05, 0x0D, 0x0D, 0x01, 0x11, 0x0F, 0x09, 0x12, 0x09, 0x10, 0x04, 0x00], 1]];
const STOCK_BLOCK = 0x40, STOCK_READ = 0x52, STOCK_KEY = [0x43, 0x4F, 0x20, 0x37];
const STOCK_AREAS = [[0x0000, 0x8040], [0x9000, 0x0040], [0xA000, 0x02C0], [0xD000, 0x0040]];   // channels and settings
const STOCK_CALIBRATION = [0xF000, 0xF040, 0xF080, 0xF0C0, 0xF100, 0xF200, 0xF240];

function stockDecode(block) {
  return block.map((b, i) => {
    const k = STOCK_KEY[i % 4];
    return k !== 0x20 && b !== 0 && b !== 0xFF && b !== k && b !== (k ^ 0xFF) ? b ^ k : b;
  });
}

class StockLink extends Link {
  async ask(bytes, length, timeoutMs = 1500) {
    this.buf.length = 0;
    await this.writer.write(Uint8Array.from(bytes));
    return this.take(length, performance.now() + timeoutMs);
  }

  /* Returns the model the radio gives. */
  async hello() {
    let answer = null;
    for (let i = 0; i < 5 && answer?.[0] !== 0x06; i++) answer = await this.ask(STOCK_IDENT, 1, 1000);
    if (answer?.[0] !== 0x06) {
      throw new Error("The radio didn't answer as one with factory firmware. Turn it on normally and push the cable fully in. If it already has custom firmware, you don't need this.");
    }
    let model = "";
    for (const [bytes, length] of STOCK_HELLOS) {
      const reply = await this.ask(bytes, length);
      if (!reply) throw new Error("The radio stopped answering. Turn it off and on, and try again.");
      if (bytes[0] === 0x46 && String.fromCharCode(...reply).startsWith("Beowulf")) throw new Error(BEOWULF_ANSWERS);   // it speaks this for CHIRP
      if (bytes[0] === 0x4D) model = String.fromCharCode(...reply.filter(b => b >= 32 && b < 127)).trim();
    }
    return model;
  }

  async block(addr) {
    const reply = await this.ask([STOCK_READ, addr >> 8, addr & 255, STOCK_BLOCK], STOCK_BLOCK + 4);
    if (!reply) throw new Error("The radio stopped answering, so no backup was saved. Turn it off and on, and try again.");
    if (reply[1] !== addr >> 8 || reply[2] !== (addr & 255) || reply[3] !== STOCK_BLOCK) throw new Error("The radio sent an unexpected reply, so no backup was saved. Turn it off and on, and try again.");
    return reply.slice(4);
  }
}

/* The channels and settings, exactly as radio_read.py saves them, and after them the calibration as the radio sent it.
   Everything is read twice and has to match. */
async function readFactoryRadio(serialPort, onProgress = () => {}) {
  const link = new StockLink(serialPort);
  await link.open();
  try {
    const model = await link.hello();
    // The UV-21R and UV-25 give their own names. The others can't all be told apart.
    const named = ["UV21", "UV25"].find(name => model.startsWith(name));
    if (named !== (radioId() === "uv21r" ? "UV21" : profile().stock)) {
      throw new Error(`The radio says it is "${model || "unknown"}", and the CPS is set to ${profile().name}. Choose the right radio at the top first. Don't flash it until they match.`);
    }
    const calibrated = named !== undefined || model.startsWith("5RH");
    const blocks = STOCK_AREAS.flatMap(([start, size]) => Array.from({ length: size / STOCK_BLOCK }, (_, i) => [start + i * STOCK_BLOCK, true]));
    if (calibrated) blocks.push(...STOCK_CALIBRATION.map(addr => [addr, false]));
    const bytes = new Uint8Array(blocks.length * STOCK_BLOCK);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < blocks.length; i++) {
        const [addr, coded] = blocks[i], raw = await link.block(addr), data = Uint8Array.from(coded ? stockDecode(raw) : raw);
        if (!pass) bytes.set(data, i * STOCK_BLOCK);
        else if (!sameBytes(data, bytes.subarray(i * STOCK_BLOCK, (i + 1) * STOCK_BLOCK))) throw new Error("Two readings of the radio were different, so no backup was saved. Check the cable and try again.");
        if (i % 8 === 0) onProgress((pass + i / blocks.length) / 2);
      }
    }
    if (calibrated && bytes.subarray(-STOCK_CALIBRATION.length * STOCK_BLOCK).every(b => b === 0 || b === 0xFF)) throw new Error("The radio's calibration came back blank, so no backup was saved.");
    return { bytes, model, calibrated };
  } finally {
    await link.close();
  }
}

async function backUpFactoryRadio() {
  if (busy) return;
  setBusy(true);
  try {
    appsStatus("Reading the factory radio. This doesn't change anything on it.");
    const { bytes, calibrated } = await readFactoryRadio(await getPort(), progress);
    const name = `factory-backup-${profile().name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${stamp()}.bin`;
    if (await saveFile(name, bytes, "application/octet-stream") === false) { appsStatus("The backup wasn't saved.", "warn"); return; }
    appsStatus(`Saved ${name}, with the channels, settings${calibrated ? " and calibration" : ""}. Turn the radio off. You can flash it now.`, "ok");
  } catch (error) {
    appsStatus(describeError(error), "err");
  } finally { setBusy(false); }
}
