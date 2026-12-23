// Run with node --test tests/self_tests.js after build.py.
// New versions of BaoForge itself: what the page does (src/cps_self.js) and what the Windows app keeps (desktop/update.cjs).
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { pageStore, versionOf } = require("../desktop/update.cjs");

const page = fs.readFileSync(path.join(__dirname, "../BaoForge.html"), "utf8");
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1].split("/* ---------- wiring")[0];
const sha = data => createHash("sha256").update(data).digest("hex");
const RAW = "https://raw.githubusercontent.com/Pyrodrifter/Radio-Mod-CPS/";
const html = version => `<!doctype html><script>const CPS_VERSION = "${version}";</script>`;
const latest = (version, file = html(version), extra = {}) => JSON.stringify({ format: "baoforge-latest-v1", version, notes: "Better.", size: Buffer.byteLength(file), sha256: sha(file), app: "0.3.0", ...extra });

/* Runs code in the page's script. files: address after RAW -> contents. */
async function run(body, { files = {}, bridge, name = "BaoForge.html" } = {}) {
  const controls = new Map(), asked = [], saved = [];
  const $ = id => { if (!controls.has(id)) controls.set(id, { hidden: false, textContent: "", classList: { toggle() {}, add() {}, remove() {} } }); return controls.get(id); };
  const memory = new Map();
  const ctx = vm.createContext({ assert, asked, saved, document: { getElementById: $, querySelectorAll: () => [] }, navigator: {}, console, setTimeout, clearTimeout,
    location: { pathname: "/C:/radio/" + name }, localStorage: { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) },
    TextEncoder, TextDecoder, AbortController, crypto: globalThis.crypto, atob, btoa, desktopCps: bridge,
    fetch: async url => { asked.push(url); const f = files[url.replace(RAW, "")]; return f === undefined ? new Response("", { status: 404 }) : new Response(f); } });
  await vm.runInContext(script + `\nsaveFile = async (n, b) => { saved.push([n, new TextDecoder().decode(b)]); return true; };\n(async () => {${body}})()`, ctx);
}

test("the page has the version of the Windows app", () => {
  assert.equal(versionOf(page), JSON.parse(fs.readFileSync(path.join(__dirname, "../desktop/package.json"))).version);
});
test("versions are compared as numbers", () => run(`
  assert.ok(selfNewer("0.10.0", "0.9.9") && selfNewer("1.0.0", "0.99.99") && !selfNewer("0.3.0", "0.3.0") && !selfNewer("0.2.9", "0.3.0"));
`));
test("it is off until switched on, and remembers", () => run(`
  assert.equal(selfAuto(), false); selfAuto(true); assert.equal(selfAuto(), true); selfAuto(false); assert.equal(selfAuto(), false);
  renderSelf(); assert.equal($("selfStrip").hidden, true); assert.equal(asked.length, 0);
`));
test("in a browser a new version is offered, and saved only when asked", () => run(`
  await checkSelf(false);
  assert.equal($("selfStrip").hidden, false); assert.match($("selfNews").textContent, /9\\.0\\.0 is out\\. Better/);
  assert.equal(saved.length, 0);
  await updateSelf();
  assert.deepEqual(asked.at(-1), "${RAW}v9.0.0/BaoForge.html");
  assert.equal(saved[0][0], "UV-21R_CPS.html"); assert.match(saved[0][1], /9\\.0\\.0/);
`, { files: { "main/latest.json": latest("9.0.0"), "v9.0.0/BaoForge.html": html("9.0.0") }, name: "UV-21R_CPS.html" }));
test("an older, missing or damaged version changes nothing", async () => {
  await run(`await checkSelf(true); assert.equal($("selfStrip").hidden, true); assert.match($("selfStatus").textContent, /No newer/);`, { files: { "main/latest.json": latest("0.1.0") } });
  await run(`await checkSelf(true); assert.match($("selfStatus").textContent, /No newer/);`);
  await run(`await checkSelf(true); assert.match($("selfStatus").textContent, /isn't valid/);`, { files: { "main/latest.json": latest("9.0.0", undefined, { sha256: "x" }) } });
  await run(`await checkSelf(true); await updateSelf(); assert.equal(saved.length, 0); assert.match($("selfStatus").textContent, /doesn't match/);`,
    { files: { "main/latest.json": latest("9.0.0"), "v9.0.0/BaoForge.html": html("9.0.1") } });
});
test("the Windows app installs by itself, and restarts only when asked and the radio is idle", async () => {
  const did = [];
  await run(`
    await checkSelf(false);
    assert.equal(selfReady, true); assert.match($("selfNews").textContent, /ready/); assert.equal($("selfUpdate").textContent, "Restart BaoForge");
    busy = true; await updateSelf(); busy = false;
    assert.equal(desktopCps.did.join(), "install");
    await updateSelf(); assert.equal(desktopCps.did.join(), "install,use");
  `, { files: { "main/latest.json": latest("9.0.0") }, bridge: { did, installUpdate: async () => { did.push("install"); return { version: "9.0.0" }; }, usePage: async () => did.push("use") } });
  await run(`await checkSelf(false); assert.equal(selfReady, false); assert.match($("selfStatus").textContent, /newer Windows app/);`,
    { files: { "main/latest.json": latest("9.0.0") }, bridge: { installUpdate: async () => ({ error: "Version 9.0.0 needs a newer Windows app." }) } });
});

/* ---------- the Windows app ---------- */
function shop(files, appVersion = "0.3.0") {
  const folder = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "baoforge-")), "page"), asked = [];
  const make = () => pageStore({ folder, appVersion, fetch: async url => { asked.push(url.replace(RAW, "")); const f = files[url.replace(RAW, "")]; return f === undefined ? new Response("", { status: 404 }) : new Response(f); } });
  return { folder, asked, make };
}
const own = html("0.3.0");

test("a verified page is used from the next start", async () => {
  const { make, asked } = shop({ "main/latest.json": latest("0.4.0"), "v0.4.0/BaoForge.html": html("0.4.0") });
  assert.equal(await make().choose(own), own);
  assert.equal(await make().install("0.3.0"), "0.4.0");
  const store = make();
  assert.equal(versionOf(await store.choose(own)), "0.4.0");
  await store.started();
  for (let i = 0; i < 4; i++) { const next = make(); assert.equal(versionOf(await next.choose(own)), "0.4.0"); await next.started(); }
  // Already there: no second download. And a newer Windows app brings its own page back.
  asked.length = 0; await make().install("0.3.0"); assert.deepEqual(asked, ["main/latest.json"]);
  assert.equal(await make().choose(html("0.5.0")), html("0.5.0"));
});
test("a page that doesn't start twice is given up, and not installed again", async () => {
  const { make } = shop({ "main/latest.json": latest("0.4.0"), "v0.4.0/BaoForge.html": html("0.4.0") });
  await make().install("0.3.0");
  assert.equal(versionOf(await make().choose(own)), "0.4.0"); assert.equal(versionOf(await make().choose(own)), "0.4.0");
  for (let i = 0; i < 3; i++) { const store = make(); assert.equal(await store.choose(own), own); await store.started(); }
  await assert.rejects(make().install("0.3.0"), /didn't start/);
});
test("nothing wrong is installed or started", async () => {
  const refuse = async (files, why, app) => { const s = shop(files, app); await assert.rejects(s.make().install("0.3.0"), why); assert.ok(!fs.existsSync(path.join(s.folder, "page.json"))); };
  await refuse({}, /404/);
  await refuse({ "main/latest.json": "<html>" }, /isn't valid/);
  await refuse({ "main/latest.json": latest("0.3.0") }, /already the newest/);
  await refuse({ "main/latest.json": latest("../../x") }, /isn't valid/);
  await refuse({ "main/latest.json": latest("0.4.0"), "v0.4.0/BaoForge.html": html("0.4.1") }, /doesn't match/);
  await refuse({ "main/latest.json": latest("0.4.0"), "v0.4.0/BaoForge.html": html("0.4.0") + "more" }, /wrong size/);
  await refuse({ "main/latest.json": latest("0.4.0", html("0.4.1")), "v0.4.0/BaoForge.html": html("0.4.1") }, /isn't that version/);
  await refuse({ "main/latest.json": latest("0.4.0", undefined, { app: "0.4.0" }) }, /newer Windows app/);
  const s = shop({ "main/latest.json": latest("0.4.0"), "v0.4.0/BaoForge.html": html("0.4.0") });
  await s.make().install("0.3.0");
  fs.appendFileSync(path.join(s.folder, "BaoForge.html"), "changed on disk");
  assert.equal(await s.make().choose(own), own);
});
