"use strict";
const $ = id => document.getElementById(id);
const press = (buttons, chosen) => buttons.forEach(button => button.setAttribute("aria-pressed", String(button === chosen)));

/* ---------- the looks ----------
   The screens are the ones BaoForge itself shows: runs of [length, index], where an index is a theme color, a mix of two,
   or a fixed color of the startup picture. Same as uiPixels in src/cps_apps.js. */
const KEYS = ["bg", "card", "card_hi", "line", "text", "dim", "accent", "ok", "warn", "alert"];
const MIXES = [["text", "dim", 8], ["card", "card_hi", 8], ["dim", "accent", 8]];
const SIZE = { ar5rm: [160, 128], uv21r: [128, 160] }, RADIO_NAME = { ar5rm: "AR-5RM", uv21r: "UV-21R" };
const PAGE_NAME = { home: "home screen", dual: "home screen with dual watch", menu: "menu" };
const { first, looks } = JSON.parse($("looks").textContent);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const shots = {};
const now = { look: looks.find(look => look.id === first), scheme: 0, radio: "ar5rm", page: "home" };
now.scheme = now.look.own;

const channels = hex => [0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16));
const pack = ([r, g, b]) => (r >> 3) << 11 | (g >> 2) << 5 | b >> 3;
const unpack = word => [Math.round((word >> 11) * 255 / 31), Math.round((word >> 5 & 63) * 255 / 63), Math.round((word & 31) * 255 / 31), 255];

function draw(canvas, radio, look, scheme, page) {
  const shot = shots[radio][look.id], theme = look.themes[scheme][1].map(hex => pack(channels(hex)));
  const mix = ([a, b, k]) => {
    const [x, y] = [a, b].map(key => theme[KEYS.indexOf(key)]);
    return [[11, 31], [5, 63], [0, 31]].reduce((all, [at, bits]) => all | ((x >> at & bits) * (16 - k) + (y >> at & bits) * k >> 4) << at, 0);
  };
  const colors = [...theme, ...(shot.mixes ?? MIXES).map(mix), ...shot.fixed.map(color => theme[0] >> 15 ? theme[0] : color)].map(unpack);
  const runs = atob(shot.pages[page]);
  [canvas.width, canvas.height] = SIZE[radio];
  const ctx = canvas.getContext("2d"), image = ctx.createImageData(canvas.width, canvas.height);
  for (let i = 0, at = 0; i < runs.length; i += 2)
    for (let n = runs.charCodeAt(i); n > 0; n--, at += 4) image.data.set(colors[runs.charCodeAt(i + 1)], at);
  ctx.putImageData(image, 0, 0);
}

function show() {
  endBoot();
  const { look, scheme, radio, page } = now, [name] = look.themes[scheme];
  if (shots[radio]) draw($("screen"), radio, look, scheme, page);
  $("screen").setAttribute("aria-label", `The ${look.name} look on ${radio === "ar5rm" ? "an" : "a"} ${RADIO_NAME[radio]}: ${PAGE_NAME[page]}, in ${name}`);
  const title = document.createElement("strong");
  title.textContent = look.name;
  $("about").replaceChildren(title, " " + look.about[radio] + (look.by.startsWith("this project") ? "" : ` By ${look.by}.`));

  $("swatches").replaceChildren(...look.themes.map(([label, set], i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(i === scheme));
    button.append(...[0, 4, 6].map(at => { const bar = document.createElement("i"); bar.style.background = `#${set[at]}`; return bar; }));
    button.onclick = () => { now.scheme = i; show(); $("swatches").children[i].focus(); };
    return button;
  }));
}

/* The brackets around the big screen snap onto the new look. */
function lock() {
  if (!calm) document.querySelector(".glass").animate([{ inset: "-30px", opacity: .2 }, {}], { duration: 260, easing: "cubic-bezier(.2, .8, .2, 1)", pseudoElement: "::after" });
}

function drawWall() {
  const buttons = looks.map(look => {
    const button = document.createElement("button"), canvas = document.createElement("canvas");
    button.type = "button";
    canvas.setAttribute("aria-hidden", "true");
    button.append(canvas, look.name);
    draw(canvas, now.radio, look, look.own, "home");
    button.setAttribute("aria-pressed", String(look === now.look));
    button.onclick = () => {
      now.look = look;
      now.scheme = look.own;
      press(buttons, button);
      show();
      lock();
      // On a small window the screen can be far above the list.
      if ($("screen").getBoundingClientRect().bottom < 120) document.querySelector(".viewer").scrollIntoView({ block: "start" });
    };
    return button;
  });
  $("wall").replaceChildren(...buttons);
}

async function useRadio(radio) {
  if (!shots[radio]) {
    const answer = await fetch(`looks-${radio}.json`);
    if (!answer.ok) throw new Error(`looks-${radio}.json: ${answer.status}`);
    shots[radio] = await answer.json();
  }
  now.radio = radio;
  drawWall();
  show();
}

for (const kind of ["radio", "page"]) {
  const buttons = [...document.querySelectorAll(`#controls [data-${kind}]`)];
  for (const button of buttons) button.onclick = async () => {
    if (kind === "radio") { try { await useRadio(button.dataset.radio); } catch { return; } }
    else { now.page = button.dataset.page; show(); }
    press(buttons, button);
  };
}

/* The big screen starts up like a radio does, once. Picking anything ends it. */
const BOOT_MS = 3800;                                          // the length of power-on.gif
let booting = null;
function endBoot() {
  if (booting === null) return;
  clearTimeout(booting);
  booting = null;
  $("boot").hidden = true;
}
function boot() {
  if (calm || scrollY > 400) return;
  $("boot").onload = () => { if (booting === 0) { $("boot").hidden = false; booting = setTimeout(endBoot, BOOT_MS); } };
  booting = 0;
  $("boot").src = "art/power-on.gif";
}

const still = new Image();
still.onload = () => { if (!shots.ar5rm) { const c = $("screen"); c.getContext("2d").drawImage(still, 0, 0, c.width, c.height); } };
still.src = "first-look.png";
useRadio("ar5rm").then(() => { $("controls").hidden = $("wall-block").hidden = false; boot(); }).catch(console.error);

if (!("serial" in navigator)) $("cable").firstChild.data = "This browser can't reach a programming cable. You can look around, but use Chrome or Edge on a computer to connect a radio. New here? ";

/* ---------- the spectrum behind the top of the page ----------
   Made up, not received: the calling channel, a repeater and a few others somewhere between 144 and 148 MHz.
   New rows come in at the top. It dims where there is text in front of it. */
const FROM = 144, TO = 148, CELL = 4, TRACE = 17, ROW_MS = 95;
const SIGNALS = [   // MHz, half width in MHz, strength, chance per row to start and to stop
  [144.2, .018, .55, .03, .05], [144.39, .016, .86, .09, .3], [144.64, .02, .6, .02, .03], [144.92, .024, .72, .02, .025], [145.23, .018, .5, .03, .04],
  [145.45, .02, .8, .02, .022], [145.8, .022, .62, .012, .01], [146.16, .02, .74, .025, .03], [146.34, .018, .55, .03, .05], [146.52, .022, .97, .02, .018],
  [146.76, .018, .6, .03, .04], [146.94, .024, 1, .08, .006], [147.21, .02, .7, .02, .03], [147.36, .02, .84, .02, .022], [147.6, .03, .5, .03, .04], [147.84, .02, .76, .02, .025],
].map(([mhz, wide, strength, start, stop]) => ({ mhz, wide, strength, start, stop, on: Math.random() < start / (start + stop) }));
const SHADES = ["0e0f10", "111513", "14201a", "193023", "24502f", "3c8a48", "5cc860", "ffb020"].map(channels);
const field = $("field"), fall = $("waterfall"), fallCtx = fall.getContext("2d");
let columns = 0, rows = 0, levels = [], veil = null, peaks = null, playing = !calm, seen = true, lastRow = 0;

function newRow() {
  const row = new Float32Array(columns);
  for (const s of SIGNALS) {
    if (Math.random() < (s.on ? s.stop : s.start)) s.on = !s.on;
    s.now = s.on ? s.strength * (.82 + Math.random() * .18) : 0;
  }
  for (let x = 0; x < columns; x++) {
    const mhz = FROM + (x + .5) / columns * (TO - FROM);
    let level = Math.random() ** 3 * .27;
    for (const s of SIGNALS) if (s.now) level = Math.max(level, s.now * Math.exp(-(((mhz - s.mhz) / Math.max(s.wide, 4 / columns)) ** 2)) * (.8 + Math.random() * .2));
    row[x] = level;
  }
  return row;
}
function paint() {
  const image = fallCtx.createImageData(columns, rows), data = image.data;
  const put = (x, y, [r, g, b]) => { const at = (y * columns + x) * 4; data[at] = r; data[at + 1] = g; data[at + 2] = b; data[at + 3] = 255; };
  const shade = level => SHADES[Math.min(SHADES.length - 1, Math.floor(level * SHADES.length))];
  const top = 6 + TRACE;                                      // under the frequencies
  for (let x = 0; x < columns; x++) {
    peaks[x] += (levels[0][x] - peaks[x]) * (levels[0][x] > peaks[x] ? .7 : .22);
    const high = Math.round(peaks[x] * TRACE);
    for (let y = 0; y < top; y++) put(x, y, top - y <= high ? (top - y === high ? SHADES[peaks[x] > .87 ? 7 : 6] : SHADES[3]) : SHADES[0]);
    for (let y = top; y < rows; y++) {
      const clear = Math.max(0, 1 - (y - top) / 10);          // full strength just below the trace
      put(x, y, shade(levels[y - top][x] * Math.max(veil[x], clear)));
    }
  }
  fallCtx.putImageData(image, 0, 0);
}
function sizeFall() {
  const box = field.getBoundingClientRect(), text = document.querySelector(".hero").getBoundingClientRect();
  const wide = Math.ceil(box.width / CELL), high = Math.ceil(box.height / CELL);
  if (wide === columns && high === rows) return;
  if (wide !== columns) { levels = []; peaks = new Float32Array(wide); }
  [columns, rows] = [fall.width, fall.height] = [wide, high];
  veil = Float32Array.from({ length: columns }, (_, x) => {
    const px = x * CELL, out = Math.max(text.left - px, px - text.right);   // how far beside the text
    return Math.min(1, Math.max(.62, .62 + (out - 16) / 90));
  });
  while (levels.length < rows) levels.push(newRow());
  paint();
}
function tick(time) {
  if (!playing || !seen) return;
  if (time - lastRow >= ROW_MS) { lastRow = time; levels.unshift(newRow()); levels.length = rows; paint(); }
  requestAnimationFrame(tick);
}
const at = mhz => `${(mhz - FROM) / (TO - FROM) * 100}%`;
for (let mhz = FROM + .5; mhz < TO; mhz += .5) {
  const mark = document.createElement("span");
  mark.style.left = at(mhz);
  mark.textContent = mhz.toFixed(1);
  $("scale").append(mark);
}
function sayHold() { $("hold").textContent = playing ? "Pause" : "Play"; $("hold").setAttribute("aria-label", `${playing ? "Pause" : "Play"} the moving background`); }
$("hold").hidden = false;
$("hold").onclick = () => { playing = !playing; sayHold(); requestAnimationFrame(tick); };
sayHold();
new ResizeObserver(sizeFall).observe(field);
new IntersectionObserver(([entry]) => { const was = seen; seen = entry.isIntersecting; if (seen && !was) requestAnimationFrame(tick); }).observe(field);
sizeFall();
requestAnimationFrame(tick);

/* ---------- the menu: a button opens it on a small window ---------- */
const links = [...document.querySelectorAll('#nav a[href^="#"]')], parts = links.map(link => document.querySelector(link.hash));
function openNav(open) {
  $("open-nav").setAttribute("aria-expanded", String(open));
  $("nav").classList.toggle("open", open);
}
$("open-nav").hidden = false;
document.documentElement.classList.add("has-menu");
$("open-nav").onclick = () => openNav(!$("nav").classList.contains("open"));
$("nav").addEventListener("click", event => { if (event.target.closest("a")) openNav(false); });
document.addEventListener("click", event => { if (!event.target.closest(".bar")) openNav(false); });
document.querySelector(".bar").addEventListener("keydown", event => {
  if (event.key !== "Escape" || !$("nav").classList.contains("open")) return;
  openNav(false);
  $("open-nav").focus();
});

/* ---------- the signal meter: how far down the page you are, and the menu marks the part you are in ---------- */
const bars = Array.from({ length: 13 }, () => $("meter").appendChild(document.createElement("i")));
function measure() {
  const root = document.documentElement, far = scrollY / Math.max(1, root.scrollHeight - innerHeight);
  bars.forEach((bar, i) => bar.classList.toggle("on", i <= Math.round(far * (bars.length - 1))));
  const line = innerHeight * .35, end = scrollY > 0 && far > .998;
  const here = end ? parts.length - 1 : parts.findLastIndex(part => !part.hidden && part.getBoundingClientRect().top <= line);
  links.forEach((link, i) => { if (i === here) link.setAttribute("aria-current", "true"); else link.removeAttribute("aria-current"); });
}
addEventListener("scroll", measure, { passive: true });
addEventListener("resize", measure);
measure();

/* ---------- the pages of BaoForge ---------- */
const tabs = [...document.querySelectorAll("[role=tab]")];
function openTab(tab) {
  for (const other of tabs) { other.setAttribute("aria-selected", String(other === tab)); other.tabIndex = other === tab ? 0 : -1; }
  $("shot").setAttribute("aria-labelledby", tab.id);
  $("shot-image").src = `screenshots/${tab.id.slice(2)}.png`;
  $("shot-image").alt = tab.dataset.alt;
}
tabs.forEach((tab, i) => {
  tab.onclick = () => openTab(tab);
  tab.onkeydown = event => {
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    openTab(next);
    next.focus();
  };
});

/* ---------- startup animations: one plays at a time ---------- */
const art = [...document.querySelectorAll("[data-art]")];
function play(chosen) {
  for (const button of art) {
    const on = button === chosen && button.getAttribute("aria-pressed") !== "true";
    if (!on && button.getAttribute("aria-pressed") !== "true") continue;
    button.setAttribute("aria-pressed", String(on));
    button.querySelector("img").src = `art/${button.dataset.art}.${on ? "gif" : "webp"}`;
  }
}
for (const button of art) button.onclick = () => play(button);
/* The first rows are enough to get the idea; the button brings the rest. */
$("art").classList.add("few");
$("more-art").hidden = false;
$("more-art").onclick = () => {
  const few = $("art").classList.toggle("few");
  $("more-art").textContent = few ? `Show all ${art.length}` : "Show fewer";
  $("more-art").setAttribute("aria-expanded", String(!few));
  if (few) $("startup").scrollIntoView({ block: "start" });
};

/* ---------- apps: one kind at a time. Find in page still reaches the others, and opens them ---------- */
const kinds = [...$("app-list").children], kindButtons = kinds.map(kind => {
  const button = document.createElement("button"), count = document.createElement("span");
  button.type = "button";
  count.textContent = kind.querySelectorAll("dt").length;
  button.append(kind.querySelector("h3").textContent + " ", count);
  button.onclick = () => showKind(kind);
  kind.addEventListener("beforematch", () => showKind(kind));
  return button;
});
function showKind(chosen) {
  press(kindButtons, kindButtons[kinds.indexOf(chosen)]);
  for (const kind of kinds) if (kind === chosen) kind.removeAttribute("hidden"); else kind.setAttribute("hidden", "until-found");
}
$("app-groups").append(...kindButtons);
$("app-groups").hidden = false;
$("app-list").classList.add("by-kind");
showKind(kinds[0]);

/* ---------- setup: show only what is for the radio they have ---------- */
const answers = [...document.querySelectorAll("#setup [data-for]")], ids = [...document.querySelectorAll("#ask button")];
$("ask").hidden = false;
$("answers").hidden = true;
for (const button of ids) button.onclick = () => {
  press(ids, button);
  $("answers").hidden = false;
  const setup = document.querySelector(".setup");
  setup.classList.add("asked");
  setup.classList.toggle("stop", button.dataset.id === "other");
  for (const answer of answers) answer.hidden = !answer.dataset.for.split(" ").includes(button.dataset.id);
};
