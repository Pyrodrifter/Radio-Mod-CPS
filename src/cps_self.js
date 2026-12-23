/* ---------- new versions of BaoForge itself ----------
   latest.json on the main branch of its own project says which version is the newest:

   { "format": "baoforge-latest-v1", "version": "0.4.0", "date": "2026-12-24", "notes": "Short text",
     "size": 11917357, "sha256": "...", "app": "0.3.0" }

   build.py --release writes it. The file itself is BaoForge.html at the tag v0.4.0, and must match the size and
   SHA-256. "app" is the oldest Windows app that can run it. The Windows app installs the new page by itself
   (desktop/update.cjs). A browser can't replace the file someone opened, so there it is offered to save. */
const CPS_VERSION = "__CPS_VERSION__";
const SELF_REPO = "Pyrodrifter/Radio-Mod-CPS";
const SELF_WEB = `https://github.com/${SELF_REPO}`;
const SELF_RAW = `https://raw.githubusercontent.com/${SELF_REPO}/`;
const SELF_REMEMBER = "baoforge-auto-update";
const selfBridge = () => globalThis.desktopCps?.installUpdate ? globalThis.desktopCps : null;

/* Is version a newer than b? Both are like 1.20.3. */
function selfNewer(a, b) {
  const [x, y] = [a, b].map(v => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

function selfCheckLatest(doc) {
  const version = value => typeof value === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value);
  if (doc === null || typeof doc !== "object" || doc.format !== "baoforge-latest-v1" || !version(doc.version)
      || !Number.isInteger(doc.size) || doc.size <= 0 || doc.size > UP_MAX.cps
      || typeof doc.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(doc.sha256)
      || (doc.app !== undefined && !version(doc.app))) throw new Error("The list of BaoForge versions on GitHub isn't valid. Try again later.");
  return { version: doc.version, size: doc.size, sha256: doc.sha256, app: doc.app ?? "0.0.0",
    notes: typeof doc.notes === "string" ? doc.notes.slice(0, 400) : "" };
}

/* The newest version if it is newer than this one, or null. */
async function selfLatest() {
  let bytes;
  try { bytes = await upFetch(SELF_RAW + "main/latest.json", { limit: 16 << 10 }); } catch (error) {
    if (error.upMissing) return null;             // none published yet
    throw error;
  }
  const latest = selfCheckLatest(upJson(bytes, "The list of BaoForge versions on GitHub isn't valid. Try again later."));
  return selfNewer(latest.version, CPS_VERSION) ? latest : null;
}

async function selfDownload(latest, onProgress) {
  const bytes = await upFetch(`${SELF_RAW}v${latest.version}/BaoForge.html`, { limit: latest.size, onProgress });
  if (bytes.length !== latest.size || await upHash(bytes) !== latest.sha256) throw new Error("The download doesn't match the published version. Nothing was changed.");
  return bytes;
}

/* The name it was opened as, because UV-21R_CPS.html starts set to that radio. */
function selfFileName() {
  const name = decodeURIComponent((globalThis.location?.pathname ?? "").split("/").pop());
  return /^[a-z0-9][\w-]*\.html$/i.test(name) ? name : "BaoForge.html";
}

function selfAuto(value) {
  try {
    if (value === undefined) return localStorage.getItem(SELF_REMEMBER) === "1";
    if (value) localStorage.setItem(SELF_REMEMBER, "1"); else localStorage.removeItem(SELF_REMEMBER);
    return true;
  } catch { return false; }
}

let selfFound = null, selfReady = false, selfWorking = false;
const selfSay = (text, kind = "") => { $("selfStatus").textContent = text; $("selfStatus").className = "self-status " + kind; };

function renderSelf() {
  const bridge = selfBridge();
  $("selfVersion").textContent = "BaoForge " + CPS_VERSION;
  $("selfAuto").checked = selfAuto();
  $("selfAutoLabel").textContent = bridge ? "Update automatically" : "Look for new versions when it opens";
  $("selfHint").textContent = bridge
    ? "A new version is checked against its published checksum and used from the next start."
    : "A browser can't replace the file you opened. When there's a new version, save it and open that file instead.";
  $("selfCheck").disabled = selfWorking;
  $("selfUpdate").disabled = selfWorking;
  $("selfStrip").hidden = !selfFound;
  if (!selfFound) return;
  $("selfNews").textContent = `BaoForge ${selfFound.version} is ${selfReady ? "ready" : "out"}.${selfFound.notes ? " " + selfFound.notes : ""}`;
  $("selfUpdate").textContent = selfReady ? "Restart BaoForge" : bridge ? "Update" : "Save the new version";
}

/* asked: the user pressed the button, so say what came of it, errors included. */
async function checkSelf(asked) {
  if (selfWorking) return;
  selfWorking = true;
  renderSelf();
  if (asked) selfSay("Asking GitHub…");
  try {
    const latest = await selfLatest();
    if (latest) { selfFound = latest; selfReady = false; }
    if (asked) selfSay(latest ? `Version ${latest.version} is out.` : "No newer version has been published.", latest ? "" : "ok");
  } catch (error) {
    if (asked) selfSay(describeError(error), "err");
  }
  selfWorking = false;
  renderSelf();
  if (!asked && selfFound && !selfReady && selfBridge()) await updateSelf(true);
}

/* Windows app: download it, and restart when the user says so. Browser: save it as a file. */
async function updateSelf(quiet = false) {
  if (selfWorking || !selfFound) return;
  const bridge = selfBridge();
  if (selfReady) {
    if (busy) { setNotice("Wait until the radio is done, then restart.", "err"); return; }
    await bridge.usePage();
    return;
  }
  selfWorking = true;
  renderSelf();
  selfSay(`Downloading version ${selfFound.version}…`);
  try {
    if (bridge) {
      const result = await bridge.installUpdate();
      if (result.error) throw new Error(result.error);
      selfReady = true;
      selfSay(`Version ${selfFound.version} is ready. It's used from the next start.`, "ok");
    } else {
      const bytes = await selfDownload(selfFound), name = selfFileName();
      if (await saveFile(name, bytes)) selfSay(`Saved as ${name}. Close this page and open that file.`, "ok");
      else selfSay("Not saved.");
    }
  } catch (error) {
    selfSay(describeError(error), "err");
    if (!quiet) setNotice(describeError(error), "err");
  }
  selfWorking = false;
  renderSelf();
}
