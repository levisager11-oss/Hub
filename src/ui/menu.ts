// The start menu, over a living airport.
import { app, exitToMenu, openLayout, resumeAirport, resumeGame, resumeShared, startGame } from "../app";
import { audio } from "../audio";
import { money, num, setLang, t, type Lang } from "../i18n";
import { AIRPORTS, WEEK_REWARD, weekGoals } from "../sim/defs";
import type { Diff } from "../sim/types";
import { airportOpen, medalCount, peek, saveStore, store, todayKey, weekNow } from "../store";
import { errCode, toki, type CreationItem } from "../toki";
import { icon } from "./icons";
import { apName, esc, goalText, medalCoins, resetUI, settingsBody, tierName } from "./ui";

type Screen = "main" | "career" | "sandbox" | "daily" | "how" | "settings" | "airports" | "week" | "shared";
type List = "new" | "friends" | "mine";
const m = {
  screen: "main" as Screen, diff: "normal" as Diff, map: "meadow" as "meadow" | "lakes" | "forest", events: true, again: "",
  /** shared airports: the list shown, what came, the next page, and a line about the last action */
  list: "new" as List, items: [] as CreationItem[], next: null as string | null, loading: false, msg: "", downAsk: "", seq: 0,
};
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
/** Redraw when Toki says whether sharing works. */
export function refreshMenu() { if (!box.hidden) draw(); }

function load(more = false) {
  const seq = ++m.seq;
  m.loading = true; m.msg = "";
  if (!more) { m.items = []; m.next = null; }
  toki.creations(m.list, more ? m.next : null).then((r) => {
    if (seq !== m.seq) return;
    m.items = more ? m.items.concat(r.items) : r.items; m.next = r.next;
  }, (e) => { if (seq === m.seq) m.msg = "sh.e." + errCode(e); }).finally(() => { if (seq === m.seq) { m.loading = false; draw(); } });
  draw();
}
/** Opens a shared airport (from the list, or when Toki opened the game to show one). */
export function openCreation(id: string) {
  if (app.w) { exitToMenu(); showMenu(); }
  m.screen = "shared"; m.msg = "sh.loading"; box.hidden = false; draw();
  toki.creation(id).then((c) => {
    if (typeof c?.data === "string" && openLayout(c.id ?? id, String(c.name ?? ""), c.data)) { hide(); return; }
    m.msg = "sh.e.bad"; draw();
  }, (e) => { m.msg = "sh.e." + errCode(e); draw(); });
}
function hide() { box.hidden = true; box.innerHTML = ""; resetUI(); }

function onClick(e: MouseEvent) {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-a]");
  if (!b) return;
  audio.unlock();
  const a = b.dataset.a!, v = b.dataset.v ?? "";
  audio.play(a === "go" ? "ui_open" : "ui_click", 0.6);
  switch (a) {
    case "go": m.screen = v as Screen; m.again = ""; m.msg = ""; if (v === "shared") load(); break;
    case "airport": if (resumeAirport(v)) { hide(); return; } startGame("airport", "normal", { airport: v }); hide(); return;
    case "apagain": if (m.again !== v) { m.again = v; break; } m.again = ""; startGame("airport", "normal", { airport: v }); hide(); return;
    case "list": m.list = v as List; load(); return;
    case "more": load(true); return;
    case "copen": openCreation(v); return;
    case "resumeShared": if (resumeShared()) { hide(); return; } break;
    case "report": toki.report(v).then((ok) => { if (ok) { m.msg = "sh.reported"; draw(); } }, (e) => { m.msg = "sh.e." + errCode(e); draw(); }); break;
    case "down":
      if (m.downAsk !== v) { m.downAsk = v; break; }
      m.downAsk = "";
      toki.unshare(v).then(() => { m.items = m.items.filter((x) => x.id !== v); m.msg = "sh.removed"; draw(); }, (e) => { m.msg = "sh.e." + errCode(e); draw(); });
      break;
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
  const week = weekNow(), done = [0, 1, 2].filter((k) => week.done & (1 << k)).length;
  const sharing = toki.shareState() !== "off";
  let html = "";
  if (m.screen === "main") {
    html = `<div class="logo"><div class="sign"><span class="plane">${icon("plane")}</span><b>HUB</b></div><p>${t("app.tag")}</p></div>
      <div class="mbtns">
        ${career ? `<button class="mb pri" data-a="continue">${icon("play")}<div><b>${t("menu.continue")}</b><span>${t("menu.contInfo", { day: career.day, tier: tierName(career.tier) })} · ${t("diff." + career.diff)}</span></div></button>` : ""}
        <button class="mb ${career ? "" : "pri"}" data-a="go" data-v="career">${icon("build")}<div><b>${t("menu.career")}</b></div></button>
        <button class="mb" data-a="go" data-v="airports">${icon("globe")}<div><b>${t("menu.airports")}</b><span>${t("menu.airportsInfo", { n: medalCount() })}</span></div></button>
        <button class="mb" data-a="go" data-v="daily">${icon("calendar")}<div><b>${t("menu.daily")}</b>${dailySame && store.daily.best ? `<span>${t("daily.best", { n: num(store.daily.best) })}</span>` : ""}</div></button>
        <button class="mb" data-a="go" data-v="sandbox">${icon("land")}<div><b>${t("menu.sandbox")}</b></div></button>
        <div class="mrow"><button class="mb small" data-a="go" data-v="week">${icon("goals")}<div><b>${t("menu.week")}</b><span>${t("menu.weekInfo", { n: done })}</span></div></button>${sharing ? `<button class="mb small" data-a="go" data-v="shared">${icon("share")}<div><b>${t("menu.shared")}</b></div></button>` : ""}</div>
        <div class="mrow"><button class="mb small" data-a="go" data-v="how">${icon("info")}<div><b>${t("menu.how")}</b></div></button><button class="mb small" data-a="go" data-v="settings">${icon("gear")}<div><b>${t("menu.settings")}</b></div></button></div>
      </div>`;
  } else if (m.screen === "airports") {
    const cards = AIRPORTS.map((a, i) => {
      const open = airportOpen(i), saved = !!store.airports[a.id], medals = store.medals[a.id] ?? 0, best = store.apBest[a.id] ?? 0;
      const lock = i > 0 ? t("ap.opensOr", { tier: tierName(a.opens), prev: apName(AIRPORTS[i - 1].id) }) : t("ap.opens", { tier: tierName(a.opens) });
      const btns = !open ? `<p class="dim">${icon("lock")} ${esc(lock)}</p>` : saved
        ? `<div class="row"><button class="btn pri" data-a="airport" data-v="${a.id}">${icon("play")} ${t("menu.continue")}</button><button class="btn ${m.again === a.id ? "danger" : ""}" data-a="apagain" data-v="${a.id}">${m.again === a.id ? t("ap.againSure") : t("ap.again")}</button></div>`
        : `<div class="row"><button class="btn pri" data-a="airport" data-v="${a.id}">${icon("play")} ${t("menu.start")}</button></div>`;
      return `<div class="apcard ${open ? "" : "locked"}"><div class="aphead"><b>${esc(apName(a.id))}</b>${medalCoins(medals)}</div><p>${t("ap." + a.id + ".d")}</p><p class="dim">${t("ap.class", { tier: tierName(a.tier) })}${best ? " · " + t("ap.best", { n: num(best) }) : ""}</p>${btns}</div>`;
    }).join("");
    html = `<div class="mpanel"><h2>${t("menu.airports")}</h2><p class="dim">${t("ap.text")}</p><div class="aplist">${cards}</div><div class="row">${back()}</div></div>`;
  } else if (m.screen === "week") {
    const goals = weekGoals(week.key);
    const rows = goals.map((g, k) => { const ok = !!(week.done & (1 << k)); return `<div class="goal ${ok ? "done" : ""}"><span class="tick">${ok ? icon("check") : ""}</span><div><small>${t(["wk.easy", "wk.medium", "wk.hard"][k])} · ${t("wk.reward", { n: money(WEEK_REWARD[k]) })}</small><b>${esc(goalText(g))}</b></div></div>`; }).join("");
    html = `<div class="mpanel"><h2>${t("wk.title")}</h2><p class="dim">${t("wk.text")}</p>${rows}<p class="dim">${week.left <= 1 ? t("wk.left1") : t("wk.left", { n: week.left })}</p><div class="row">${back()}</div></div>`;
  } else if (m.screen === "shared") {
    const tabs = `<div class="seg">${(["new", "friends", "mine"] as List[]).map((k) => `<button class="${m.list === k ? "on" : ""}" data-a="list" data-v="${k}">${t("sh." + k)}</button>`).join("")}</div>`;
    const items = m.items.map((c) => {
      const own = !!c.mine;
      const pic = typeof c.picture === "string" && /^(https?:|data:image\/)/.test(c.picture) ? `<img src="${esc(c.picture)}" alt="" loading="lazy">` : `<span class="nopic">${icon("plane")}</span>`;
      return `<div class="ccard">${pic}<div class="cinfo"><b>${esc(String(c.name ?? ""))}</b><span>${esc(t("sh.by", { name: String(c.by ?? "") }))}</span></div><div class="row"><button class="btn pri small" data-a="copen" data-v="${esc(c.id)}">${t("sh.open")}</button>${own ? `<button class="btn small ${m.downAsk === c.id ? "danger" : "ghost"}" data-a="down" data-v="${esc(c.id)}">${m.downAsk === c.id ? t("sh.downSure") : t("sh.down")}</button>` : `<button class="btn small ghost" data-a="report" data-v="${esc(c.id)}">${icon("flag")} ${t("sh.report")}</button>`}</div></div>`;
    }).join("");
    const cont = store.shared?.save ? `<button class="btn" data-a="resumeShared">${icon("play")} ${esc(t("sh.continue", { name: store.shared.name }))}</button>` : "";
    const state = toki.shareState();
    const info = m.loading && !m.items.length ? `<p class="dim">${t("sh.loading")}</p>` : !m.items.length && !m.msg ? `<p class="dim">${t("sh.empty")}</p>` : "";
    html = `<div class="mpanel wide"><h2>${t("menu.shared")}</h2><p class="dim">${t("sh.text2")} ${t("sh.copy")}</p>${state === "login" ? `<p class="warn">${t("sh.loginHint")}</p>` : ""}${cont ? `<div class="row">${cont}</div>` : ""}${tabs}
      ${m.msg ? `<p class="${m.msg.startsWith("sh.e.") ? "warn" : "good"}">${t(m.msg)}</p>` : ""}${info}<div class="clist">${items}</div>
      <div class="row">${m.next && !m.loading ? `<button class="btn" data-a="more">${t("sh.more")}</button>` : ""}${back()}</div></div>`;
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
    html = `<div class="mpanel"><h2>${t("how.title")}</h2><ol class="how">${[1, 2, 7, 3, 4, 5, 6, 8].map((k) => `<li>${t("how." + k)}</li>`).join("")}</ol><div class="row">${back()}</div></div>`;
  } else {
    html = `<div class="mpanel"><h2>${t("set.title")}</h2>${settingsBody(false)}<div class="row">${back()}</div></div>`;
  }
  box.innerHTML = `<div class="menu ${m.screen}">${html}</div>`;
}
