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

function light(hex) {
  const [r, g, b] = channels(hex).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
}
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const readable = back => contrast(back, "000000") > contrast(back, "ffffff") ? "000000" : "ffffff";

function show() {
  const { look, scheme, radio, page } = now, [name, colors] = look.themes[scheme];
  const theme = Object.fromEntries(KEYS.map((key, i) => [key, colors[i]]));
  // Some themes have soft text, fine for big digits but not for reading.
  const ink = contrast(theme.text, theme.bg) >= 4.5 ? theme.text : readable(theme.bg);
  const set = { bg: theme.bg, line: theme.line, text: ink, accent: theme.accent, on: readable(theme.accent) };
  for (const [key, color] of Object.entries(set)) $("stage").style.setProperty(`--s-${key}`, `#${color}`);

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

const still = new Image();
still.onload = () => { if (!shots.ar5rm) { const c = $("screen"); c.getContext("2d").drawImage(still, 0, 0, c.width, c.height); } };
still.src = "first-look.png";
useRadio("ar5rm").then(() => { $("controls").hidden = $("wall-block").hidden = false; }).catch(console.error);

if (!("serial" in navigator)) $("cable").firstChild.data = "This browser can't reach a programming cable. You can look around, but use Chrome or Edge on a computer to connect a radio. New here? ";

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
