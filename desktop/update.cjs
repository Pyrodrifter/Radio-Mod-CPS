// Keeps a newer BaoForge page next to the settings, and decides which page to start.
// The page in the app is always there to go back to.
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const RAW = "https://raw.githubusercontent.com/Pyrodrifter/Radio-Mod-CPS/";
const MAX_PAGE = 24 << 20;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const versionOf = html => /const CPS_VERSION = "(\d+\.\d+\.\d+)";/.exec(html)?.[1];

function newer(a, b) {
  const [x, y] = [a, b].map(v => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/* folder: where to keep the page. fetch: replaced in the tests. */
function pageStore({ folder, fetch, appVersion }) {
  let downloaded = false;                  // is the page now shown the downloaded one?
  const pageFile = path.join(folder, "BaoForge.html"), infoFile = path.join(folder, "page.json");
  const readInfo = async () => {
    try { return JSON.parse(await fs.readFile(infoFile, "utf8")); } catch { return {}; }
  };
  // Written beside the old file and then moved, so a crash can't leave half of one.
  async function write(file, data) {
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(file + ".new", data, { flush: true });
    await fs.rename(file + ".new", file);
  }

  /* The page to show: the downloaded one if it is newer than the app's own, intact, and has started before
     or hasn't failed twice. starts counts the starts it hasn't confirmed. */
  async function choose(bundled) {
    downloaded = false;
    const info = await readInfo();
    if (!info.version || !VERSION.test(info.version) || !newer(info.version, versionOf(bundled) ?? "0.0.0")) return bundled;
    if (info.starts >= 2) return bundled;
    let bytes;
    try { bytes = await fs.readFile(pageFile); } catch { return bundled; }
    if (sha256(bytes) !== info.sha256) return bundled;
    try { await write(infoFile, JSON.stringify({ ...info, starts: (info.starts ?? 0) + 1 })); } catch { return bundled; }
    downloaded = true;
    return bytes.toString("utf8");
  }

  async function started() {
    if (!downloaded) return;
    const info = await readInfo();
    if (info.starts) await write(infoFile, JSON.stringify({ ...info, starts: 0 }));
  }

  async function get(url, limit) {
    const response = await fetch(url, { cache: "no-store", credentials: "omit", redirect: "error" });
    if (!response.ok) throw new Error(`GitHub answered with an error (${response.status}). Try again later.`);
    const parts = [];
    let size = 0;
    for await (const part of response.body) {
      size += part.length;
      if (size > limit) throw new Error("The file on GitHub has the wrong size.");
      parts.push(part);
    }
    return Buffer.concat(parts);
  }

  /* Fetches the newest version itself, so nothing the page says decides what gets installed. */
  async function install(running) {
    let latest;
    try { latest = JSON.parse((await get(RAW + "main/latest.json", 16 << 10)).toString("utf8")); } catch (error) {
      throw error instanceof SyntaxError ? new Error("The list of BaoForge versions on GitHub isn't valid.") : error;
    }
    if (latest?.format !== "baoforge-latest-v1" || !VERSION.test(latest.version) || !Number.isInteger(latest.size)
        || latest.size <= 0 || latest.size > MAX_PAGE || !/^[0-9a-f]{64}$/.test(latest.sha256)) throw new Error("The list of BaoForge versions on GitHub isn't valid.");
    if (!newer(latest.version, running)) throw new Error("This is already the newest version.");
    if (VERSION.test(latest.app) && newer(latest.app, appVersion)) throw new Error(`Version ${latest.version} needs a newer Windows app. Download it from the project on GitHub.`);
    const info = await readInfo();
    if (info.sha256 === latest.sha256 && info.starts >= 2) throw new Error(`Version ${latest.version} didn't start on this computer, so the earlier one stays.`);
    if (info.sha256 === latest.sha256 && await fs.readFile(pageFile).then(b => sha256(b) === info.sha256, () => false)) return latest.version;
    const bytes = await get(`${RAW}v${latest.version}/BaoForge.html`, latest.size);
    if (bytes.length !== latest.size || sha256(bytes) !== latest.sha256) throw new Error("The download doesn't match the published version. Nothing was changed.");
    const html = bytes.toString("utf8");
    if (versionOf(html) !== latest.version || !/<script>[\s\S]*<\/script>/.test(html)) throw new Error("The download isn't that version of BaoForge. Nothing was changed.");
    await write(pageFile, bytes);
    await write(infoFile, JSON.stringify({ version: latest.version, sha256: latest.sha256, starts: 0 }));
    return latest.version;
  }
  return { choose, started, install };
}

module.exports = { pageStore, versionOf };
