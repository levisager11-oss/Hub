// The start menu, over a living airport.
import { app, resumeGame, startGame } from "../app";
import { audio } from "../audio";
import { num, setLang, t, type Lang } from "../i18n";
import type { Diff } from "../sim/types";
import { peek, saveStore, store, todayKey } from "../store";
import { icon } from "./icons";
import { resetUI, settingsBody, tierName } from "./ui";

type Screen = "main" | "career" | "sandbox" | "daily" | "how" | "settings";
const m = { screen: "main" as Screen, diff: "normal" as Diff, map: "meadow" as "meadow" | "lakes" | "forest", events: true };
let box: HTMLElement;

export function initMenu(el: HTMLElement) {
  box = el;
  box.addEventListener("click", onClick);
  box.addEventListener("input", (e) => {
    const i = e.target as HTMLInputElement;
    if (i.dataset.a === "vol") { if (i.dataset.v === "music") store.settings.music = Number(i.value); else store.settings.sfx = Number(i.value); audio.settings(store.settings); saveStore(); }
  });
}
export function showMenu() { m.screen = "main"; box.hidden = false; draw(); }
function hide() { box.hidden = true; box.innerHTML = ""; resetUI(); }

function onClick(e: MouseEvent) {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-a]");
  if (!b) return;
  audio.unlock();
  const a = b.dataset.a!, v = b.dataset.v ?? "";
  audio.play(a === "go" ? "ui_open" : "ui_click", 0.6);
  switch (a) {
    case "go": m.screen = v as Screen; break;
    case "continue": if (resumeGame("career")) { hide(); return; } break;
    case "diff": m.diff = v as Diff; break;
    case "map": m.map = v as typeof m.map; break;
    case "events": m.events = v === "1"; break;
    case "startCareer": startGame("career", m.diff, { map: m.map, events: true }); hide(); return;
    case "startSandbox": startGame("sandbox", "relaxed", { map: m.map, events: m.events }); hide(); return;
    case "resumeSandbox": if (resumeGame("sandbox")) { hide(); return; } break;
    case "startDaily": startGame("daily", "normal"); hide(); return;
    case "resumeDaily": if (resumeGame("daily")) { hide(); return; } break;
    case "lang": setLang(v as Lang); store.settings.lang = v as Lang; saveStore(); break;
    case "quality": store.settings.quality = Number(v); saveStore(); window.dispatchEvent(new Event("resize")); break;
    case "mute": if (v === "music") store.settings.muteMusic = !store.settings.muteMusic; else store.settings.muteSfx = !store.settings.muteSfx; audio.settings(store.settings); saveStore(); break;
    case "fps": store.settings.fps = !store.settings.fps; saveStore(); break;
  }
  draw();
}

const seg = (a: string, cur: string, opts: [string, string][]) => `<div class="seg">${opts.map(([v, label]) => `<button class="${cur === v ? "on" : ""}" data-a="${a}" data-v="${v}">${label}</button>`).join("")}</div>`;
const back = () => `<button class="btn ghost back" data-a="go" data-v="main">${icon("x")} ${t("menu.back")}</button>`;
const maps = () => `<h3>${t("menu.map")}</h3>${seg("map", m.map, [["meadow", t("map.meadow")], ["lakes", t("map.lakes")], ["forest", t("map.forest")]])}`;

function draw() {
  if (app.w) return;
  const career = peek(store.career), today = todayKey();
  const dailySame = store.daily.key === today;
  let html = "";
  if (m.screen === "main") {
    html = `<div class="logo"><div class="sign"><span class="plane">${icon("plane")}</span><b>HUB</b></div><p>${t("app.tag")}</p></div>
      <div class="mbtns">
        ${career ? `<button class="mb pri" data-a="continue">${icon("play")}<div><b>${t("menu.continue")}</b><span>${t("menu.contInfo", { day: career.day, tier: tierName(career.tier) })} · ${t("diff." + career.diff)}</span></div></button>` : ""}
        <button class="mb ${career ? "" : "pri"}" data-a="go" data-v="career">${icon("build")}<div><b>${t("menu.career")}</b></div></button>
        <button class="mb" data-a="go" data-v="daily">${icon("calendar")}<div><b>${t("menu.daily")}</b>${dailySame && store.daily.best ? `<span>${t("daily.best", { n: num(store.daily.best) })}</span>` : ""}</div></button>
        <button class="mb" data-a="go" data-v="sandbox">${icon("land")}<div><b>${t("menu.sandbox")}</b></div></button>
        <div class="mrow"><button class="mb small" data-a="go" data-v="how">${icon("info")}<div><b>${t("menu.how")}</b></div></button><button class="mb small" data-a="go" data-v="settings">${icon("gear")}<div><b>${t("menu.settings")}</b></div></button></div>
      </div>`;
  } else if (m.screen === "career") {
    html = `<div class="mpanel"><h2>${t("menu.career")}</h2><h3>${t("menu.diff")}</h3><div class="diffs">${(["relaxed", "normal", "hard"] as Diff[]).map((d) => `<button class="dcard ${m.diff === d ? "on" : ""}" data-a="diff" data-v="${d}"><b>${t("diff." + d)}</b><span>${t(`diff.${d}.d`)}</span></button>`).join("")}</div>
      ${maps()}${career ? `<p class="warn">${t("menu.overwrite")}</p>` : ""}<div class="row"><button class="btn pri big" data-a="startCareer">${icon("play")} ${t("menu.start")}</button>${back()}</div></div>`;
  } else if (m.screen === "sandbox") {
    html = `<div class="mpanel"><h2>${t("menu.sandbox")}</h2><p>${t("sandbox.text")}</p>${maps()}<h3>${t("menu.events")}</h3>${seg("events", m.events ? "1" : "0", [["1", t("menu.on")], ["0", t("menu.off")]])}
      <div class="row">${store.sandbox ? `<button class="btn pri big" data-a="resumeSandbox">${icon("play")} ${t("menu.continue")}</button><button class="btn" data-a="startSandbox">${t("daily.again")}</button>` : `<button class="btn pri big" data-a="startSandbox">${icon("play")} ${t("menu.start")}</button>`}${back()}</div></div>`;
  } else if (m.screen === "daily") {
    const running = dailySame && !!store.daily.save;
    html = `<div class="mpanel"><span class="kicker">${t("daily.date", { date: today })}</span><h2>${t("menu.daily")}</h2><p>${t("daily.text")}</p><p class="dim">${t("daily.how")}</p>${dailySame && store.daily.best ? `<p class="good">${t("daily.best", { n: num(store.daily.best) })}</p>` : ""}
      <div class="row">${running ? `<button class="btn pri big" data-a="resumeDaily">${icon("play")} ${t("daily.resume")}</button><button class="btn" data-a="startDaily">${t("daily.again")}</button>` : `<button class="btn pri big" data-a="startDaily">${icon("play")} ${t("menu.start")}</button>`}${back()}</div></div>`;
  } else if (m.screen === "how") {
    html = `<div class="mpanel"><h2>${t("how.title")}</h2><ol class="how">${[1, 2, 7, 3, 4, 5, 6].map((k) => `<li>${t("how." + k)}</li>`).join("")}</ol><div class="row">${back()}</div></div>`;
  } else {
    html = `<div class="mpanel"><h2>${t("set.title")}</h2>${settingsBody(false)}<div class="row">${back()}</div></div>`;
  }
  box.innerHTML = `<div class="menu ${m.screen}">${html}</div>`;
}
