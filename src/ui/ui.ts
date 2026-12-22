// The interface during play: top bar, navigation, panels, cards, messages.
import { app, cancelTool, confirmPending, currentHint, doUndo, exitToMenu, finishTutorial, rotateTool, setTool, shareData, SPEEDS, tutorialCheck, tutorialNext } from "../app";
import { audio } from "../audio";
import { getLang, hhmm, money, num, setLang, t, type Lang } from "../i18n";
import { flyTo } from "../render/camera";
import { daylight } from "../render/renderer";
import { AIRLINES, AIRPORT, BDEF, BUILDINGS, CITIES, CITIES_EN, DIFFS, MEDAL_BONUS, MEDAL_REWARD, PLANES, TIERS, WEEK_REWARD, type BDef, type Goal } from "../sim/defs";
import { bulldozeAt, unlocked, upgrade, upgradeCost } from "../sim/build";
import { runwayFits } from "../sim/flights";
import { servers } from "../sim/pax";
import { problems, type Warn } from "../sim/warn";
import { acceptContract, blockers, cancelContract, dayLoad, dayNumbers, declineOffer, decide, goalProgress, goalValue, medalProgress, nightOk, perDay, repayLoan, scoreBase, season, takeLoan, weekRating, type Band, type Progress } from "../sim/sim";
import { HOUR, type Building, type Contract, type Flight, type PlaneClass } from "../sim/types";
import { clock, infra, type World } from "../sim/world";
import { saveStore, saveWorld, store, weekNow } from "../store";
import { errCode, toki } from "../toki";
import { icon, pic, tail } from "./icons";
import { showMenu } from "./menu";

type Panel = "" | "build" | "flights" | "airlines" | "money" | "goals" | "view" | "settings";
const st = {
  panel: "" as Panel, cat: "air" as BDef["cat"], flTab: "dep" as "dep" | "arr" | "table",
  bands: new Map<number, Band>(), cancelAsk: 0, noticeT: 0, tick: 0,
  html: new Map<string, string>(), modal: "" as "" | "tier" | "over" | "medal" | "share", tierShown: 0, dismissedOver: false,
  /** sharing: the name typed, and how publishing went ("", "busy", "done" or an error code) */
  shareName: "", shareMsg: "",
};
let root: HTMLElement;
const el = (id: string) => document.getElementById(id)!;
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const city = (i: number) => { const n = CITIES[i % CITIES.length][0]; return getLang() === "en" ? CITIES_EN[n] ?? n : n; };
export const tierName = (tier: number) => t("tier." + TIERS[Math.max(0, Math.min(TIERS.length - 1, tier - 1))].id);
export const apName = (id: string) => t("ap." + id);
/** Bronze, silver and gold as three small coins; the ones won are filled. */
export const medalCoins = (n: number) => `<span class="coins" aria-label="${n}/3">${[1, 2, 3].map((k) => `<i class="coin m${k} ${n >= k ? "won" : ""}"></i>`).join("")}</span>`;

function put(id: string, html: string): boolean {
  if (st.html.get(id) === html) return false;
  st.html.set(id, html);
  const e = el(id), sc = e.querySelector(".scroll")?.scrollTop ?? 0;
  e.innerHTML = html;
  const s2 = e.querySelector(".scroll"); if (s2 && sc) s2.scrollTop = sc;
  return true;
}

export function initUI(r: HTMLElement) {
  root = r;
  root.innerHTML = `<div id="top"></div><div id="stack"><div id="tutorial"></div><div id="event"></div><div id="toasts"></div></div><div id="card"></div><div id="toolbar"></div><div id="sheet"></div><nav id="nav"></nav><div id="modal"></div><div id="fps"></div>`;
  root.addEventListener("click", onClick);
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointerup", onPointerUp);
  root.addEventListener("pointercancel", () => { downBtn = null; });
  // the click that follows a tap we already acted on (here or on the map) must not land on whatever is under the finger now
  document.addEventListener("click", (e) => { if (performance.now() - app.tapT < 600) { e.stopPropagation(); e.preventDefault(); } }, true);
  root.addEventListener("input", onInput);
  document.addEventListener("hub-escape", () => { if (st.panel) openPanel(""); });
  app.ui.changed = () => { st.tick = 99; };
  app.ui.toolChanged = () => { renderTool(); };
  app.ui.select = () => { if (app.sel || app.selPlane) { if (st.panel && narrow()) openPanel(""); } renderCard(); };
  app.ui.toast = toast;
  app.ui.tierUp = (tier) => { st.modal = "tier"; st.tierShown = tier; renderModal(); };
  app.ui.medal = (n) => { st.modal = "medal"; st.tierShown = n; renderModal(); };
  app.ui.over = () => { st.modal = "over"; st.dismissedOver = false; renderModal(); };
  app.ui.daySummary = () => {
    const w = app.w; if (!w || !w.history.length) return;
    const h = w.history[w.history.length - 1], n = dayNumbers(h);
    const res = n.income - n.cost;
    toast(`${t("hud.day", { n: h.day })}: ${num(n.pax)} ${t("go.pax")} · ${Math.round(n.ontime)} % ${t("go.ontime")} · ${res >= 0 ? "+" : ""}${money(res)}`, res >= 0 ? "good" : "bad", 7000);
  };
  app.ui.frame = frame;
}
const narrow = () => window.innerWidth < 760;

// ---------- actions ----------
// A finger tap acts when the finger lifts: some phones swallow the click that should follow
// (a tap right after a quick drag on the map counts as "stopping the scroll").
let downBtn: HTMLElement | null = null, downX = 0, downY = 0;
function onPointerDown(e: PointerEvent) {
  if (e.pointerType === "mouse") { downBtn = null; return; }
  downBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-a]"); downX = e.clientX; downY = e.clientY;
}
function onPointerUp(e: PointerEvent) {
  const b = downBtn; downBtn = null;
  if (!b || e.pointerType === "mouse" || !b.isConnected) return;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 12) return;
  if ((e.target as HTMLElement).closest<HTMLElement>("[data-a]") !== b) return;
  app.tapT = performance.now();
  act(b);
}
function onClick(e: MouseEvent) {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-a]");
  if (b) act(b);
}
function act(b: HTMLElement) {
  audio.unlock();
  const a = b.dataset.a!, v = b.dataset.v ?? "";
  const w = app.w;
  if (b.classList.contains("off")) { audio.play("ui_error", 0.5); return; }
  let click = true;
  switch (a) {
    case "panel": openPanel(st.panel === v ? "" : (v as Panel)); click = false; break;
    case "close": openPanel(""); break;
    case "cat": st.cat = v as BDef["cat"]; break;
    case "pick": if (w) { setTool("build", v); if (app.tool.kind === "build") openPanel(""); } break;
    case "bulldoze": setTool("bulldoze"); openPanel(""); break;
    case "land": setTool("land"); openPanel(""); break;
    case "undo": doUndo(); click = false; break;
    case "rotate": rotateTool(); click = false; break;
    case "cancel": cancelTool(); break;
    case "confirm": confirmPending(); click = false; break;
    case "pause": app.paused = !app.paused; break;
    case "speed": app.speed = Number(v); app.paused = false; store.settings.speed = app.speed; break;
    case "cycle": if (app.paused) app.paused = false; else app.speed = (app.speed % SPEEDS.length) + 1; break;
    case "fltab": st.flTab = v as typeof st.flTab; break;
    case "band": st.bands.set(Number(b.dataset.id), v as Band); break;
    case "accept": if (w) { if (acceptContract(w, Number(v), st.bands.get(Number(v)) ?? "any")) { click = false; tutorialCheck(w); } else audio.play("ui_error"); } break;
    case "decline": if (w) declineOffer(w, Number(v)); break;
    case "endc": if (w) { if (st.cancelAsk === Number(v)) { cancelContract(w, Number(v)); st.cancelAsk = 0; } else st.cancelAsk = Number(v); } break;
    case "loan": if (w) { if (takeLoan(w, Number(v))) { audio.play("cash"); click = false; } else audio.play("ui_error"); } break;
    case "repay": if (w) { if (repayLoan(w, Number(v))) { audio.play("cash"); click = false; } else audio.play("ui_error"); } break;
    case "inside": store.settings.inside = v as "auto" | "on" | "off"; saveStore(); break;
    case "overlay": app.overlay = v as typeof app.overlay; break;
    case "lang": setLang(v as Lang); store.settings.lang = v as Lang; saveStore(); st.html.clear(); break;
    case "quality": store.settings.quality = Number(v); saveStore(); window.dispatchEvent(new Event("resize")); break;
    case "mute": if (v === "music") store.settings.muteMusic = !store.settings.muteMusic; else store.settings.muteSfx = !store.settings.muteSfx; audio.settings(store.settings); saveStore(); break;
    case "fps": store.settings.fps = !store.settings.fps; saveStore(); break;
    case "tutagain": if (w && w.mode === "career") { w.tut = 0; openPanel(""); } break;
    case "exit": openPanel(""); exitToMenu(); showMenu(); break;
    case "tnext": tutorialNext(); break;
    case "tskip": finishTutorial(); break;
    case "ev": if (w) decide(w, Number(b.dataset.i), Number(v)); break;
    case "upgrade": if (w) { if (upgrade(w, app.sel)) { audio.play("build_place"); click = false; } else audio.play("ui_error"); } break;
    case "remove": if (w) { const bb = w.b.get(app.sel); if (bb) { const r = bulldozeAt(w, bb.x, bb.y); if (r >= 0) { audio.play("bulldoze"); click = false; if (r > 0) toast(t("refund", { n: money(r) })); app.sel = 0; } else { audio.play("ui_error"); toast(t("why.busy"), "bad"); } } } break;
    case "unsel": app.sel = app.selPlane = 0; break;
    case "goto": flyTo(app.cam, Number(b.dataset.x), Number(b.dataset.y)); if (b.closest(".probs") && window.innerWidth < 700) openPanel(""); break;
    case "modalok": st.modal = ""; renderModal(); break;
    case "overmenu": st.modal = ""; renderModal(); exitToMenu(); showMenu(); break;
    case "overkeep": st.modal = ""; st.dismissedOver = true; renderModal(); break;
    case "toast": b.remove(); click = false; break;
    case "share": openPanel(""); st.modal = "share"; st.shareMsg = ""; if (!st.shareName && w) st.shareName = w.title || t(w.mode === "airport" ? "ap." + w.ap : "menu.career"); renderModal(); break;
    case "publish": publish(); break;
    case "shareclose": st.modal = ""; renderModal(); break;
    default: click = false;
  }
  if (click) audio.play("ui_click", 0.6);
  st.tick = 99;
  renderAll();
}
function onInput(e: Event) {
  const i = e.target as HTMLInputElement;
  if (i.dataset.in === "shname") { st.shareName = i.value.slice(0, 40); return; }
  if (i.dataset.a === "vol") {
    if (i.dataset.v === "music") store.settings.music = Number(i.value); else store.settings.sfx = Number(i.value);
    audio.settings(store.settings); saveStore();
  }
}
function publish() {
  const d = shareData();
  const name = st.shareName.replace(/\s+/g, " ").trim();
  if (!d || st.shareMsg === "busy") return;
  if (!name) { st.shareMsg = "name"; renderModal(); return; }
  st.shareMsg = "busy"; renderModal();
  toki.share({ name, ...d }).then(() => { st.shareMsg = "done"; toki.event("creation-shared"); audio.play("contract_signed", 0.7); }, (e) => { st.shareMsg = errCode(e); })
    .finally(() => { if (st.modal === "share") { st.html.delete("modal"); renderModal(); } });
}
function openPanel(p: Panel) {
  if (p && p !== st.panel) audio.play("ui_open", 0.5);
  st.panel = p; st.cancelAsk = 0;
  if (p) { app.sel = app.selPlane = 0; }
  root.classList.toggle("has-sheet", !!p);
  renderAll();
}

// ---------- messages ----------
export function toast(text: string, kind: "info" | "good" | "bad" = "info", ms = 5200, x?: number, y?: number) {
  const box = el("toasts");
  while (box.children.length >= 3) box.firstElementChild!.remove();
  const d = document.createElement("button");
  d.className = "toast " + kind; d.dataset.a = x !== undefined ? "goto" : "toast";
  if (x !== undefined) { d.dataset.x = String(x); d.dataset.y = String(y); }
  d.textContent = text;
  box.appendChild(d);
  window.setTimeout(() => d.classList.add("out"), ms - 300);
  window.setTimeout(() => d.remove(), ms);
}
function noticeText(w: World, n: { key: string; args?: Record<string, string | number> }): string {
  const a = { ...(n.args ?? {}) };
  if (typeof a.airline === "number") a.airline = AIRLINES[a.airline].name;
  if (n.key === "n.tierUp" && typeof a.tier === "number") a.tier = tierName(a.tier);
  if (typeof a.money === "number") a.money = money(a.money);
  void w;
  return t(n.key, a);
}

// ---------- pieces ----------
function renderTop(w: World) {
  const h = (w.time / HOUR) % 24;
  const wi = w.weather === "clear" && daylight(h) < 0.4 ? "night" : w.weather;
  const sp = app.paused ? 0 : app.speed;
  const speedBtns = `<button class="tb sq ${app.paused ? "on" : ""}" data-a="pause" aria-label="${t("hud.pause")}">${icon("pause")}</button>` +
    `<span class="speeds">${[1, 2, 3].map((k) => `<button class="tb sq ${sp === k ? "on" : ""}" data-a="speed" data-v="${k}" aria-label="${t("hud.speed")} ${k}">${icon(k === 1 ? "play" : k === 2 ? "ff" : "fff")}</button>`).join("")}</span>` +
    `<button class="tb sq cycle ${app.paused ? "" : "on"}" data-a="cycle" aria-label="${t("hud.speed")}">${icon(app.paused ? "play" : app.speed === 1 ? "play" : app.speed === 2 ? "ff" : "fff")}</button>`;
  put("top", `<button class="tb sq" data-a="panel" data-v="settings" aria-label="${t("hud.menu")}">${icon("menu")}</button>
    <button class="tb money ${w.money < 0 ? "neg" : ""}" data-a="panel" data-v="money">${money(w.money)}</button>
    <div class="tb clock"><span class="day">${t("hud.day", { n: w.day })}</span><b>${hhmm(w.time)}</b>${icon(wi, "wx")}</div>
    <button class="tb rating" data-a="panel" data-v="goals" aria-label="${t("hud.rating")}">${icon("star", "st")}<b>${Math.round(w.rep)}</b><span class="tname">${esc(tierName(w.tier))}</span></button>
    <span class="grow"></span>${speedBtns}`);
  el("top").classList.toggle("rich", Math.abs(w.money) >= 1e6);
}
function renderNav(w: World) {
  const offers = w.contracts.filter((c) => !c.active).length;
  const hi = w.tut >= 1 && w.tut <= 5 ? "build" : w.tut === 6 ? "airlines" : "";
  const items: [Panel, string, string, number][] = [["build", "build", "nav.build", 0], ["flights", "flights", "nav.flights", 0], ["airlines", "airlines", "nav.airlines", offers], ["money", "money", "nav.money", 0], ["goals", "goals", "nav.goals", 0], ["view", "view", "nav.view", 0]];
  put("nav", items.map(([p, ic, key, badge]) => `<button class="nb ${st.panel === p ? "on" : ""} ${hi === p && st.panel !== p && app.tool.kind === "none" ? "pulse" : ""}" data-a="panel" data-v="${p}">${icon(ic)}<span>${t(key)}</span>${badge ? `<i class="badge">${badge}</i>` : ""}</button>`).join(""));
}
function renderTool() {
  const w = app.w, tool = app.tool;
  if (!w || tool.kind === "none") { put("toolbar", ""); root.classList.remove("has-tool"); return; }
  root.classList.add("has-tool");
  const p = app.pending ?? app.hover;
  let name = "", img = "";
  if (tool.kind === "build") { name = t("b." + tool.type); img = `<img src="${pic(tool.type)}" alt="">`; }
  else if (tool.kind === "bulldoze") { name = t("tool.bulldoze"); img = `<span class="timg red">${icon("bulldoze")}</span>`; }
  else { name = t("tool.land"); img = `<span class="timg">${icon("land")}</span>`; }
  const d = tool.kind === "build" ? BDEF[tool.type] : null;
  let line = currentHint(), cls = "";
  if (p && !p.ok && p.why) { line = t("why." + p.why); cls = "bad"; }
  // a warning gets its own line above the bar, so it is never cut short on a phone
  const warn = p && p.ok && p.warn ? `<p class="pwarn" role="status">${esc(warnText(p.warn))}</p>` : "";
  const cost = p && p.cost > 0 ? money(p.cost) : d ? money(d.cost) + (d.tool !== "place" ? " " + t("tool.perTile") : "") : "";
  const label = app.pending ? t(app.pending.label === "remove" ? "tool.remove" : app.pending.label === "buy" ? "tool.buy" : "tool.done") : "";
  put("toolbar", `${warn}<div class="pill">${img}<div class="ptext"><b>${esc(name)}${cost ? ` <em>${cost}</em>` : ""}</b><span class="${cls}">${esc(line)}</span></div>
    ${d?.rot ? `<button class="pb" data-a="rotate" aria-label="${t("tool.rotate")}">${icon("rotate")}<span>${t("tool.rotate")}</span></button>` : ""}
    ${app.pending ? `<button class="pb go ${app.pending.ok ? "" : "off"}" data-a="confirm">${icon("check")}<span>${label}</span></button>` : ""}
    <button class="pb" data-a="cancel" aria-label="${t("tool.cancel")}">${icon("x")}</button></div>`);
}

function standNo(w: World, id: number): number { return [...infra(w).stands.keys()].sort((a, b) => a - b).indexOf(id) + 1; }

function renderCard() {
  const w = app.w;
  if (!w || (!app.sel && !app.selPlane)) { put("card", ""); return; }
  const bar = (label: string, v: number) => `<div class="pbar"><span>${label}</span><i><u style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></u></i></div>`;
  if (app.selPlane) {
    const p = w.planes.find((x) => x.id === app.selPlane && x.state !== "gone");
    const f = p && w.flights.find((x) => x.id === p.flight);
    if (!p || !f) { app.selPlane = 0; put("card", ""); return; }
    const al = AIRLINES[p.airline], pd = PLANES[p.cls];
    const parked = p.state === "parked";
    put("card", `<div class="cardbox"><div class="chead">${tail(al.col)}<div><b>${esc(al.name)} ${esc(f.no)}</b><span>${esc(pd.name)} · ${parked || p.state === "pushback" || p.state === "taxiOut" || p.state === "lineup" || p.state === "takeoff" || p.state === "climb" ? t("plane.to", { city: city(f.city) }) : t("plane.from", { city: city(f.city) })}</span></div><button class="x" data-a="unsel" aria-label="${t("tool.cancel")}">${icon("x")}</button></div>
      <div class="cbody"><p class="state">${t("state." + p.state)}${f.stand ? ` · ${t("fl.stand")} ${standNo(w, f.stand)}` : ""}</p>
      ${parked ? bar(t("plane.deboard"), p.svc.deboard) + bar(t("plane.fuel"), p.svc.fuel) + bar(t("plane.bags"), p.svc.bags) + bar(t("plane.clean"), p.svc.clean) + bar(t("plane.board"), p.svc.board) : ""}
      ${!p.cargo && parked ? `<p>${t("plane.pax", { a: Math.min(f.paxOut, f.boarded * pd.group), b: f.paxOut })}</p>` : ""}</div></div>`);
    return;
  }
  const b = w.b.get(app.sel);
  if (!b) { app.sel = 0; put("card", ""); return; }
  const d = BDEF[b.type], inf = infra(w);
  const lines: string[] = [];
  const sv = servers(b);
  if (d.checkin && b.type !== "hut") lines.push(t("card.desks", { n: sv }));
  if (d.security && b.type !== "hut") lines.push(t("card.lanes", { n: sv }));
  if (d.customs) lines.push(t("card.booths", { n: sv }));
  if (d.claim && b.type === "baggage") lines.push(t("card.belts", { n: d.claim * b.level }));
  if (sv) lines.push(t("card.queue", { n: (b.q?.length ?? 0) + (b.serving?.length ?? 0) }));
  if (d.seats) lines.push(t("card.seats", { a: Math.min(b.inside ?? 0, d.seats * b.level), b: d.seats * b.level }));
  if (b.used) lines.push(t("card.today", { n: b.used }));
  let warn = "";
  if (d.stand !== undefined) {
    const s = inf.stands.get(b.id);
    const pl = b.plane ? w.planes.find((p) => p.id === b.plane) : undefined;
    const f = pl && w.flights.find((x) => x.id === pl.flight);
    lines.push(`${t("fl.stand")} ${standNo(w, b.id)} · ${f ? t("card.standBusy", { no: f.no }) : t("card.standFree")}`);
    if (s) { if (s.entry < 0) warn = t("card.noTaxi"); else if (s.gate < 0 && s.near < 0 && !s.cargo) warn = t("card.noGate"); else lines.push(s.bridge ? t("card.bridge") : t("card.walk")); }
  }
  if (d.tool === "runway") {
    const rw = inf.runways.find((r) => r.id === b.id);
    if (rw) { lines.push(t("card.runwayLen", { n: rw.len })); let best = -1; for (let c = 0; c < 6; c++) if (runwayFits(rw, c as PlaneClass)) best = c; if (best >= 0) lines.push(t("card.fits", { plane: PLANES[best].name })); }
  }
  let up = "";
  if (d.maxLevel) {
    if (b.level >= d.maxLevel) up = `<span class="maxed">${t("card.maxed")}</span>`;
    else {
      const cost = upgradeCost(b), need = b.type === "tower" ? (b.level === 1 ? 4 : 6) : 0;
      const locked = need > w.tier && w.mode !== "sandbox";
      up = locked ? `<span class="maxed">${icon("lock")} ${t("card.needTier", { tier: tierName(need) })}</span>` : `<button class="btn pri ${w.money < cost ? "off" : ""}" data-a="upgrade">${icon("up")} ${t("card.upgrade", { n: money(cost) })}</button>`;
    }
  }
  put("card", `<div class="cardbox"><div class="chead"><img src="${pic(b.type)}" alt=""><div><b>${t("b." + b.type)}</b><span>${d.maxLevel ? t("card.level", { n: b.level }) + " · " : ""}${t("upkeep")} ${money(d.upkeep * (d.tool === "runway" ? b.w * b.h : 1) * (1 + (b.level - 1) * 0.5))} ${t("perDay")}</span></div><button class="x" data-a="unsel" aria-label="${t("tool.cancel")}">${icon("x")}</button></div>
    <div class="cbody">${warn ? `<p class="warn">${esc(warn)}</p>` : ""}${lines.map((l) => `<p>${esc(l)}</p>`).join("")}<p class="dim">${t("b." + b.type + ".d")}</p>
    <div class="row">${up}<button class="btn" data-a="remove">${icon("bulldoze")} ${t("card.remove")}</button></div></div></div>`);
}

function renderTutorial(w: World) {
  if (w.tut > 8 || st.modal) { put("tutorial", ""); return; }
  const btn = w.tut === 0 ? `<button class="btn pri" data-a="tnext">${t("tu.next")}</button>` : w.tut === 7 ? "" : w.tut === 8 ? `<button class="btn pri" data-a="tnext">${t("tu.done")}</button>` : "";
  const busy = app.tool.kind !== "none" || !!app.pending;
  const row = busy && !btn ? "" : `<div class="row">${btn}${w.tut < 8 ? `<button class="btn ghost" data-a="tskip">${t("tu.skip")}</button>` : ""}</div>`;
  put("tutorial", `<div class="tut${busy ? " mini" : ""}"><span class="step">${Math.min(w.tut + 1, 9)}/9</span><p>${esc(t("tu." + w.tut))}</p>${row}</div>`);
}

function renderEvent(w: World) {
  const i = w.events.findIndex((e) => !e.data.done && !e.data.seen);
  if (i < 0 || st.modal) { put("event", ""); return; }
  const e = w.events[i], id = e.id;
  const plane = PLANES[e.data.cls ?? 0].name, airline = AIRLINES[e.data.airline ?? (w.contracts.find((c) => c.id === e.data.contract)?.airline ?? 0)].name;
  const n = money((e.data.reward ?? 0) * DIFFS[w.diff].income);
  const text = id === "request" ? t("ev.request.d" + e.data.kind, { n }) : t(`ev.${id}.d`, { airline, plane, n });
  const left = Math.max(0, Math.ceil(e.until - clock(w)));
  const single = id === "request" || id === "inspection";
  put("event", `<div class="evt"><b>${t(`ev.${id}.t`)}</b><p>${esc(text)}</p>${single ? "" : `<span class="left">${t("ev.time", { n: left })}</span>`}
    <div class="row">${single ? `<button class="btn pri" data-a="ev" data-i="${i}" data-v="0">${t("ev.ok")}</button>` : `<button class="btn pri" data-a="ev" data-i="${i}" data-v="0">${t(id === "divert" ? "ev.yes" : `ev.${id}.yes`)}</button><button class="btn" data-a="ev" data-i="${i}" data-v="1">${t(id === "fuel" ? "ev.fuel.no" : "ev.no")}</button>`}</div></div>`);
}

// ---------- panels ----------
function sheet(title: string, body: string, tabs = ""): string {
  return `<div class="sheet"><div class="shead${tabs ? " tabbed" : ""}"><b>${title}</b>${tabs}<button class="x" data-a="close" aria-label="${t("tool.cancel")}">${icon("x")}</button></div><div class="scroll">${body}</div></div>`;
}
const seg = (a: string, cur: string, opts: [string, string][], extra = "") => `<div class="seg">${opts.map(([v, label]) => `<button class="${cur === v ? "on" : ""}" data-a="${a}" data-v="${v}" ${extra}>${label}</button>`).join("")}</div>`;

function buildPanel(w: World): string {
  const cats: BDef["cat"][] = ["air", "term", "land", "svc"];
  const tabs = `<div class="tabs">${cats.map((c) => `<button class="${st.cat === c ? "on" : ""}" data-a="cat" data-v="${c}">${t("cat." + c)}</button>`).join("")}</div>`;
  const items = BUILDINGS.filter((b) => b.cat === st.cat).map((b) => {
    const ok = unlocked(w, b);
    const count = b.max ? [...w.b.values()].filter((x) => x.type === b.id).length : 0;
    const full = !!b.max && count >= b.max;
    return `<button class="item ${ok && !full ? "" : "locked"} ${app.tool.type === b.id ? "on" : ""}" data-a="${ok && !full ? "pick" : ""}" data-v="${b.id}"><img src="${pic(b.id)}" alt=""><b>${t("b." + b.id)}</b>
      <em>${ok ? (full ? t("why.max") : money(b.cost) + (b.tool !== "place" ? " " + t("tool.perTile") : "")) : icon("lock") + " " + esc(tierName(b.tier))}</em><span>${t("b." + b.id + ".d")}</span></button>`;
  }).join("");
  const tools = `<div class="tools"><button class="btn" data-a="bulldoze">${icon("bulldoze")} ${t("tool.bulldoze")}</button>${w.mode !== "sandbox" ? `<button class="btn" data-a="land">${icon("land")} ${t("tool.land")}</button>` : ""}<button class="btn ${w.undo.length ? "" : "off"}" data-a="undo">${icon("undo")} ${t("tool.undo")}</button></div>`;
  return sheet(t("nav.build"), tools + `<div class="items">${items}</div>`, tabs);
}

function statusOf(f: Flight, arrivals: boolean): [string, string] {
  if (f.status === "cancelled" || f.status === "diverted") return [t("st." + f.status), "bad"];
  if (arrivals) {
    if (f.status === "holding") return [t("st.holding"), "warn"];
    if (f.status === "approach") return [t("st.approach"), "good"];
    if (f.status === "scheduled") return [t("st.scheduled"), ""];
    return [t("st.landed"), "good"];
  }
  if (f.status === "departed") return [t("st.departed"), "dim"];
  if (f.status === "boarding") return [t("st.boarding"), "good"];
  if (f.status === "departing") return [t("st.departing"), "good"];
  return [t("st.scheduled"), ""];
}
function flightsPanel(w: World): string {
  const tabs = `<div class="tabs">${(["dep", "arr", "table"] as const).map((k) => `<button class="${st.flTab === k ? "on" : ""}" data-a="fltab" data-v="${k}">${t("fl." + k)}</button>`).join("")}</div>`;
  const now = clock(w);
  if (st.flTab === "table") {
    const inf = infra(w);
    const per = new Array(24).fill(0);
    for (const c of w.contracts) if (c.active) for (const h of c.slots) per[h]++;
    let cap = 0;
    for (const s of inf.stands.values()) cap += HOUR / ([19, 30, 46, 58][s.size] + 22);
    cap = Math.max(1, Math.min(cap, inf.runways.length * 3.2));
    const mx = Math.max(4, ...per);
    const bars = per.map((n, h) => `<div class="hb ${n > cap + 0.5 ? "over" : ""} ${Math.floor(w.time / HOUR) === h ? "now" : ""}"><i style="height:${Math.round((n / mx) * 100)}%"></i><span>${h % 3 === 0 ? h : ""}</span></div>`).join("");
    const rows = w.contracts.filter((c) => c.active).map((c) => `<div class="trow">${tail(AIRLINES[c.airline].col)}<b>${esc(AIRLINES[c.airline].name)}</b><span>${esc(PLANES[c.cls].name)}</span><em>${c.slots.map((h) => String(h).padStart(2, "0")).join(" ")}</em></div>`).join("");
    return sheet(t("nav.flights"), `<p class="dim">${t("fl.tableHint")}</p><div class="hours">${bars}</div>${rows || `<p class="dim">${t("fl.none")}</p>`}`, tabs);
  }
  const arr = st.flTab === "arr";
  const list = w.flights.filter((f) => {
    const tm = arr ? f.arr : f.dep;
    if (tm < now - 60 && (f.status === "departed" || f.status === "cancelled" || f.status === "diverted")) return false;
    if (arr && tm < now - 40 && f.status !== "scheduled" && f.status !== "approach" && f.status !== "holding") return false;
    return tm < now + 300;
  }).sort((a, b) => (arr ? a.arr - b.arr : a.dep - b.dep)).slice(0, 16);
  const rows = list.map((f) => {
    const [s, cls] = statusOf(f, arr);
    const tm = arr ? f.arr : f.dep;
    const late = !arr && f.status !== "departed" && now > f.dep + 12 ? Math.round(((now - f.dep) / HOUR) * 60) : arr && (f.status === "scheduled" || f.status === "holding") && now > f.arr + 12 ? Math.round(((now - f.arr) / HOUR) * 60) : 0;
    return `<tr class="${cls}"><td>${hhmm(tm)}</td><td>${esc(f.no)}</td><td class="city">${esc(city(f.city).toUpperCase())}</td><td>${f.stand ? standNo(w, f.stand) : ""}</td><td class="s">${late > 5 && cls !== "bad" ? `<span class="warn">${t("st.delayed", { n: late })}</span>` : s}</td></tr>`;
  }).join("");
  const body = list.length ? `<table class="board"><thead><tr><th>${t("fl.time")}</th><th>${t("fl.flight")}</th><th>${t(arr ? "fl.from" : "fl.to")}</th><th>${t("fl.stand")}</th><th>${t("fl.status")}</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="dim">${t("fl.none")}</p>`;
  return sheet(t("nav.flights"), body, tabs);
}

function payPerDay(w: World, c: Contract): number {
  const d = PLANES[c.cls], D = DIFFS[w.diff];
  const per = c.cargo ? d.fee * c.pay * 1.5 + d.fee * 0.9 + d.fuel : d.fee * c.pay + d.pax * 0.72 * 2 * 5.2 * (c.intl ? 1.35 : 1) + (infra(w).fuel ? d.fuel : 0);
  return per * c.slots.length * D.income;
}
function airlinesPanel(w: World): string {
  const offers = w.contracts.filter((c) => !c.active), active = w.contracts.filter((c) => c.active);
  const head = (c: Contract) => { const al = AIRLINES[c.airline], d = PLANES[c.cls]; return `<div class="chead">${tail(al.col)}<div><b>${esc(al.name)}${c.intl ? ` <em class="tag">${t("al.intl")}</em>` : ""}</b><span>${t("kind." + al.kind)} · ${c.cargo ? t("al.cargoPlane", { plane: d.name }) : t("al.plane", { plane: d.name, pax: d.pax })}</span></div></div>`; };
  const bands: [string, string][] = [["any", t("band.any")], ["morning", t("band.morning")], ["midday", t("band.midday")], ["evening", t("band.evening")]];
  if (nightOk(w)) bands.push(["night", t("band.night")]);
  const load = dayLoad(w), tight = load.cap > 0 && load.flights >= load.cap * 0.6;
  const o = offers.map((c) => {
    const bl = blockers(w, c);
    const need = bl.map((b) => `<li>${t("miss." + b, { n: b === "runway" ? PLANES[c.cls].runway : c.minRating })}</li>`).join("");
    const band = st.bands.get(c.id) ?? "any";
    const over = !bl.length && load.cap > 0 && load.flights + c.slots.length > load.cap ? `<p class="warn">${t("al.loadOver", { n: load.flights + c.slots.length, cap: load.cap })}</p>` : "";
    return `<div class="offer ${bl.length ? "blocked" : ""}">${head(c)}<p><b>${t("al.flights", { n: c.slots.length })}</b> · ${t("al.pays", { n: money(payPerDay(w, c)) })}</p>${over}
      ${bl.length ? `<p class="warn">${t("al.need")}</p><ul class="need">${need}</ul>` : `<p class="dim">${t("al.slots")}${tight ? " " + t("al.quiet") : ""}</p>${seg("band", band, bands, `data-id="${c.id}"`)}${band === "night" ? `<p class="dim">${t("al.night")}</p>` : ""}`}
      <div class="row"><button class="btn pri ${bl.length ? "off" : ""}" data-a="accept" data-v="${c.id}">${icon("check")} ${t("al.accept")}</button><button class="btn" data-a="decline" data-v="${c.id}">${t("al.decline")}</button><span class="dim grow r nw">${t("al.expires", { n: Math.max(1, Math.round((c.expires - w.day) * 24 - w.time / HOUR)) })}</span></div></div>`;
  }).join("");
  const a = active.map((c) => `<div class="offer">${head(c)}<p><b>${t("al.flights", { n: c.slots.length })}</b> · ${c.slots.map((h) => String(h).padStart(2, "0") + ":00").join(" ")}</p>
    <div class="pbar mood"><span>${t("al.mood")}</span><i><u class="${c.mood < 35 ? "low" : c.mood < 60 ? "mid" : ""}" style="width:${Math.round(c.mood)}%"></u></i></div>
    <div class="row"><button class="btn small ${st.cancelAsk === c.id ? "danger" : "ghost"}" data-a="endc" data-v="${c.id}">${st.cancelAsk === c.id ? t("al.cancelSure") : t("al.cancel")}</button></div></div>`).join("");
  const meter = tight ? `<p class="${load.flights > load.cap ? "warn" : "dim"}">${t("al.load", { n: load.flights, cap: load.cap })}${load.peak > 1 ? " " + t("al.peak", { h: String(load.peakHour).padStart(2, "0") + ":00", n: load.peak }) : ""}</p>` : "";
  return sheet(t("nav.airlines"), `${meter}<h3>${t("al.offers")}</h3>${o || `<p class="dim">${t("al.noOffers")}</p>`}<h3>${t("al.active")}</h3>${a || `<p class="dim">${t("al.noActive")}</p>`}`);
}

function moneyPanel(w: World): string {
  const D = DIFFS[w.diff];
  const s = w.stats, last = w.history[w.history.length - 1];
  const table = (st2: typeof s, title: string) => {
    const inc = Object.entries(st2.income).filter(([, v]) => v > 0.5), co = Object.entries(st2.cost).filter(([, v]) => v > 0.5);
    const ti = inc.reduce((a, [, v]) => a + v, 0), tc = co.reduce((a, [, v]) => a + v, 0);
    return `<h3>${title}</h3><div class="ledger">${inc.map(([k, v]) => `<div><span>${t("in." + k)}</span><b class="pos">${money(v)}</b></div>`).join("")}${co.map(([k, v]) => `<div><span>${t("co." + k)}</span><b class="neg">${money(-v)}</b></div>`).join("")}<div class="sum"><span>${t("mo.profit")}</span><b class="${ti - tc >= 0 ? "pos" : "neg"}">${money(ti - tc)}</b></div></div>`;
  };
  const hist = w.history.slice(-14).map((h) => { const n = dayNumbers(h); return { d: h.day, v: n.income - n.cost }; });
  let chart = "";
  if (hist.length) {
    const mx = Math.max(1, ...hist.map((h) => Math.abs(h.v)));
    const bw = 300 / Math.max(7, hist.length);
    chart = `<h3>${t("mo.chart")}</h3><svg class="chart" viewBox="0 0 300 110" preserveAspectRatio="none"><line x1="0" y1="55" x2="300" y2="55" stroke="currentColor" opacity="0.3"/>${hist.map((h, i) => { const hh = (Math.abs(h.v) / mx) * 48; return `<rect x="${(i * bw + bw * 0.15).toFixed(1)}" y="${(h.v >= 0 ? 55 - hh : 55).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(1, hh).toFixed(1)}" rx="2" fill="${h.v >= 0 ? "#57c785" : "#ef6a5b"}"/><text x="${(i * bw + bw / 2).toFixed(1)}" y="108" font-size="8" text-anchor="middle" fill="currentColor" opacity="0.6">${h.d}</text>`; }).join("")}</svg>`;
  }
  const room = D.loanMax - w.loan;
  const loan = w.mode === "sandbox" ? "" : `<h3>${t("mo.loan")}</h3><p>${w.loan > 0 ? t("mo.loanText", { n: money(w.loan), r: money(w.loan * D.loanRate) }) : t("mo.noLoan")} <span class="dim">${t("mo.loanMax", { n: money(D.loanMax) })}</span></p>
    <div class="row"><button class="btn ${room >= 10000 ? "" : "off"}" data-a="loan" data-v="10000">${t("mo.take", { n: money(10000) })}</button>${w.loan > 0 ? `<button class="btn ${w.money >= Math.min(10000, w.loan) ? "" : "off"}" data-a="repay" data-v="${Math.min(10000, w.loan)}">${t("mo.repay", { n: money(Math.min(10000, w.loan)) })}</button>` : ""}</div>`;
  return sheet(t("nav.money"), `<div class="big ${w.money < 0 ? "neg" : ""}"><span>${t("mo.balance")}</span><b>${money(w.money)}</b></div>${table(s, t("mo.today"))}${last ? table(last, t("mo.yesterday")) : ""}${chart}${loan}`);
}

export function goalText(g: Goal): string {
  const text = t("goal." + g.kind, { n: g.kind === "shops" ? money(g.n) : num(g.n), plane: PLANES[Math.min(5, g.n)].name });
  return g.min ? `${text} (${t(g.kind === "sat" ? "goal.minPax" : "goal.minFlights", { n: num(g.min) })})` : text;
}
/** Goals as rows with a bar; done overrides (goals of the week stay done once reached). */
function goalRows(list: Progress[], done?: (k: number) => boolean, label?: (k: number) => string): string {
  return list.map((g, k) => {
    const ok = done ? done(k) : g.done;
    const val = g.goal.kind === "shops" ? `${money(g.value)}` : num(g.value);
    const inDay = perDay(g.goal) && g.goal.kind !== "ontime" && g.goal.kind !== "sat";
    return `<div class="goal ${ok ? "done" : ""}"><span class="tick">${ok ? icon("check") : ""}</span><div>${label ? `<small>${label(k)}</small>` : ""}<b>${goalText(g.goal)}${inDay ? ` <em>${t("go.inDay")}</em>` : ""}</b><i><u style="width:${Math.round(Math.min(1, ok ? 1 : g.value / g.goal.n) * 100)}%"></u></i></div><em>${ok && done ? icon("check") : `${val}/${g.goal.kind === "shops" ? money(g.goal.n) : num(g.goal.n)}`}</em></div>`;
  }).join("");
}
function goalsPanel(w: World): string {
  const n = dayNumbers(w.stats);
  const next = w.tier < TIERS.length ? TIERS[w.tier] : null;
  const gp = goalProgress(w);
  let goals = w.mode === "career" && next ? `<h3>${t("go.next", { tier: tierName(w.tier + 1) })}</h3>${goalRows(gp)}<p class="dim">${t("go.reward", { n: money(TIERS[w.tier - 1].reward * DIFFS[w.diff].income) })}</p>` : w.mode === "career" ? `<p>${t("go.top")}</p>` : "";
  if (w.mode === "airport") {
    const mp = medalProgress(w);
    goals = `<h3>${t("go.medals")} ${medalCoins(w.medal)}</h3>${mp.length ? `<p><b>${t("go.medalNext", { medal: t("medal." + (w.medal + 1)) })}</b></p>${goalRows(mp)}<p class="dim">${t("go.reward", { n: money(MEDAL_REWARD[w.medal]) })}</p>` : `<p>${t("go.medalsAll")}</p>`}`;
  }
  let week = "", rating = "";
  if (w.mode === "career" || w.mode === "airport") {
    const wk = w.rt.week, left = weekNow().left;
    // today's numbers: a goal of the week counts at the end of a day that reached it
    const today = wk?.goals.map((goal) => { const value = goalValue(w, goal, w.stats); return { goal, value, done: false }; }) ?? [];
    const live = (k: number) => !!wk && (!!(wk.done & (1 << k)) || (wk.goals[k].kind !== "ontime" && wk.goals[k].kind !== "sat" && today[k].value >= wk.goals[k].n));
    if (wk) week = `<h3>${t("wk.title")}</h3>${goalRows(today, live, (k) => `${t(["wk.easy", "wk.medium", "wk.hard"][k])} · ${t("wk.reward", { n: money(WEEK_REWARD[k]) })}`)}<p class="dim">${left <= 1 ? t("wk.left1") : t("wk.left", { n: left })}</p>`;
    const r = weekRating(w);
    rating = `<h3>${t("rt.title")}</h3>${w.history.length < 7 ? `<p class="dim">${t("rt.wait", { n: 7 - w.history.length })}</p>` : `<div class="stats3 two"><div><b>${num(r)}</b><span>${t("rt.now")}</span></div><div><b>${num(w.best.rating)}</b><span>${t("rt.best")}</span></div></div><p class="dim">${t("rt.text")}</p>`}`;
  }
  const today = `<h3>${t("go.todaySoFar")}</h3><div class="stats3"><div><b>${num(n.pax)}</b><span>${t("go.pax")}</span></div><div><b>${Math.round(n.sat)} %</b><span>${t("go.sat")}</span></div><div><b>${Math.round(n.ontime)} %</b><span>${t("go.ontime")}</span></div></div>`;
  const score = w.mode === "career" || w.mode === "airport" ? `<h3>${t("go.score")}</h3><div class="big"><span>${t(w.mode === "airport" ? "go.scoreTextAp" : "go.scoreText", { a: num(scoreBase(w)), b: num(w.best.points) })}</span><b>${num(Math.max(w.best.score, scoreBase(w) + w.best.points))}</b></div><p class="dim">${t("go.dayPoints")}</p>` : w.from !== undefined ? `<p class="dim">${t("sh.copy")}</p>` : w.mode === "daily" ? `<h3>${t("daily.title")}</h3><p>${t("daily.text")}</p><p class="dim">${t("hud.day", { n: w.day })}/3 · ${t("go.dayPoints")}</p>` : `<p class="dim">${t("sandbox.text")}</p>`;
  const rec = `<h3>${t("go.records")}</h3><div class="ledger"><div><span>${t("go.recPax")}</span><b>${num(w.best.paxDay)}</b></div><div><span>${t("go.recFlights")}</span><b>${num(w.best.flightsDay)}</b></div></div>`;
  const head = w.mode === "airport" ? `<div class="big"><span>${esc(tierName(w.tier))}</span><b>${esc(apName(w.ap))}</b></div>` : w.from !== undefined ? `<div class="big"><span>${t("menu.shared")}</span><b>${esc(w.title ?? "")}</b></div>` : `<div class="big"><span>${t("go.class")}</span><b>${esc(tierName(w.tier))}</b></div>`;
  return sheet(t("nav.goals"), `${head}${goals}${today}${week}${rating}${score}${rec}`);
}

/** A warning or problem as text: tier numbers become tier names, `what` a text of its own. */
export function warnText(x: Warn): string {
  const a: Record<string, string | number> = { ...(x.args ?? {}) };
  if (typeof a.tier === "number") a.tier = tierName(a.tier);
  if (typeof a.what === "string") a.what = t(a.what, { n: a.n ?? "" });
  return t(x.key, a);
}
function viewPanel(w: World): string {
  const pr = problems(w).slice(0, 6);
  const probs = pr.length ? `<ul class="probs">${pr.map((x) => `<li><span>${esc(warnText(x))}</span>${x.x !== undefined ? `<button class="btn small" data-a="goto" data-x="${x.x}" data-y="${x.y}">${t("vw.show")}</button>` : ""}</li>`).join("")}</ul>` : `<p class="dim">${t("vw.noProblems")}</p>`;
  const legend = app.overlay ? `<p class="dim">${t("vw.legend" + app.overlay[0].toUpperCase() + app.overlay.slice(1))}</p>` : "";
  const log = w.notices.slice(-10).reverse().map((n) => `<p class="log ${n.kind}">${esc(noticeText(w, n))}</p>`).join("");
  return sheet(t("nav.view"), `<h3>${t("vw.problems")}</h3>${probs}<h3>${t("vw.overlay")}</h3>${seg("overlay", app.overlay, [["", t("vw.none")], ["queue", t("vw.queue")], ["paths", t("vw.paths")], ["mood", t("vw.mood")]])}${legend}
    <h3>${t("vw.inside")}</h3>${seg("inside", store.settings.inside, [["auto", t("vw.auto")], ["on", t("vw.always")], ["off", t("vw.never")]])}
    <h3>${t("vw.log")}</h3>${log || `<p class="dim">${t("vw.noLog")}</p>`}`);
}

export function settingsBody(inGame: boolean): string {
  const s = store.settings;
  return `<h3>${t("set.lang")}</h3>${seg("lang", getLang(), [["en", "English"], ["de", "Deutsch"]])}
    <h3>${t("set.music")}</h3><div class="vol"><button class="btn sq ${s.muteMusic ? "danger" : ""}" data-a="mute" data-v="music" aria-label="${t("set.mute")}">${icon(s.muteMusic ? "mute" : "sound")}</button><input type="range" min="0" max="1" step="0.05" value="${s.music}" data-a="vol" data-v="music" aria-label="${t("set.music")}"></div>
    <h3>${t("set.sfx")}</h3><div class="vol"><button class="btn sq ${s.muteSfx ? "danger" : ""}" data-a="mute" data-v="sfx" aria-label="${t("set.mute")}">${icon(s.muteSfx ? "mute" : "sound")}</button><input type="range" min="0" max="1" step="0.05" value="${s.sfx}" data-a="vol" data-v="sfx" aria-label="${t("set.sfx")}"></div>
    <h3>${t("set.quality")}</h3>${seg("quality", String(s.quality), [["0", t("set.q0")], ["1", t("set.q1")], ["2", t("set.q2")]])}
    <div class="row col"><button class="btn ${s.fps ? "on" : ""}" data-a="fps">${t("set.fps")}</button>
    ${inGame && app.w?.mode === "career" && app.w.tut > 8 ? `<button class="btn" data-a="tutagain">${t("set.tutorial")}</button>` : ""}
    ${inGame && app.w && app.w.mode !== "daily" && toki.shareState() === "ready" ? `<button class="btn" data-a="share">${icon("share")} ${t("set.share")}</button>` : ""}
    ${inGame ? `<button class="btn pri" data-a="exit">${t("set.exit")}</button>` : ""}</div>`;
}

function renderSheet(w: World) {
  const p = st.panel;
  const html = p === "build" ? buildPanel(w) : p === "flights" ? flightsPanel(w) : p === "airlines" ? airlinesPanel(w) : p === "money" ? moneyPanel(w) : p === "goals" ? goalsPanel(w) : p === "view" ? viewPanel(w) : p === "settings" ? sheet(t("set.title"), settingsBody(true)) : "";
  put("sheet", html);
}

function renderModal() {
  const w = app.w;
  if (!w || !st.modal) { put("modal", ""); return; }
  if (st.modal === "tier") {
    const tier = st.tierShown;
    const list = BUILDINGS.filter((b) => b.tier === tier).map((b) => `<div class="unl"><img src="${pic(b.id)}" alt=""><span>${t("b." + b.id)}</span></div>`).join("");
    put("modal", `<div class="dim-bg"></div><div class="dialog"><span class="kicker">${t("tierup.title")}</span><h2>${esc(tierName(tier))}</h2><p>${t("go.reward", { n: money(TIERS[tier - 2].reward * DIFFS[w.diff].income) })}</p>${list ? `<h3>${t("tierup.new")}</h3><div class="unls">${list}</div>` : ""}${tier >= TIERS.length ? `<p>${t("tierup.endless")}</p>` : ""}<div class="row"><button class="btn pri" data-a="modalok">${t("tu.done")}</button></div></div>`);
  } else if (st.modal === "medal") {
    const k = st.tierShown;
    put("modal", `<div class="dim-bg"></div><div class="dialog"><span class="kicker">${t("medal.title")} · ${esc(apName(w.ap))}</span><h2>${medalCoins(k)} ${t("medal." + k)}</h2><p>${t("go.reward", { n: money(MEDAL_REWARD[k - 1]) })}</p><p class="dim">${k < 3 ? t("medal.next", { medal: t("medal." + (k + 1)) }) : t("medal.last") + " " + t("go.medalsAll")}</p><div class="row"><button class="btn pri" data-a="modalok">${t("tu.done")}</button></div></div>`);
  } else if (st.modal === "share") {
    const m = st.shareMsg, busy = m === "busy", done = m === "done";
    const msg = !m ? "" : busy ? `<p class="dim">${t("sh.busy")}</p>` : done ? `<p class="good">${t("sh.done")}</p>` : `<p class="warn">${t("sh.e." + m)}</p>`;
    put("modal", `<div class="dim-bg"></div><div class="dialog"><h2>${t("sh.title")}</h2><p class="dim">${t("sh.text")}</p>${done ? "" : `<label class="field"><span>${t("sh.name")}</span><input type="text" maxlength="40" data-in="shname" value="${esc(st.shareName)}"></label>`}${msg}
      <div class="row">${done ? "" : `<button class="btn pri ${busy ? "off" : ""}" data-a="publish">${icon("share")} ${t("sh.publish")}</button>`}<button class="btn" data-a="shareclose">${t("sh.cancel")}</button></div></div>`);
  } else if (st.modal === "over") {
    if (w.over === "daily") {
      const r = w.dailyResult ?? { pax: 0, ontime: 0, sat: 0, score: 0 };
      const best = r.score >= store.daily.best && r.score > 0;
      if (store.daily.key !== w.dailyKey) store.daily = { key: w.dailyKey, best: 0, save: null };
      if (r.score > store.daily.best) { store.daily.best = r.score; saveStore(); }
      put("modal", `<div class="dim-bg"></div><div class="dialog"><span class="kicker">${t("daily.date", { date: w.dailyKey })}</span><h2>${t("over.daily")}</h2><div class="big"><span>${t("over.dailyScore")}</span><b>${num(r.score)}</b></div>${best ? `<p class="good">${t("over.dailyBest")}</p>` : ""}
        <div class="stats3"><div><b>${num(r.pax)}</b><span>${t("go.pax")}</span></div><div><b>${Math.round(r.sat)} %</b><span>${t("go.sat")}</span></div><div><b>${Math.round(r.ontime)} %</b><span>${t("go.ontime")}</span></div></div><p class="dim">${t("go.dayPoints")}</p>
        <div class="row"><button class="btn pri" data-a="overmenu">${t("over.menu")}</button><button class="btn" data-a="overkeep">${t("over.keep")}</button></div></div>`);
    } else {
      put("modal", `<div class="dim-bg"></div><div class="dialog"><h2>${t("over.bankrupt")}</h2><p>${t("over.bankruptText", { tier: tierName(w.tier), n: num(w.best.score) })}</p><div class="row"><button class="btn pri" data-a="overmenu">${t("over.menu")}</button><button class="btn" data-a="overkeep">${t("over.keep")}</button></div></div>`);
    }
  }
}

function renderAll() {
  const w = app.w;
  root.classList.toggle("playing", !!w);
  if (!w) { for (const id of ["top", "nav", "toolbar", "card", "sheet", "tutorial", "event", "modal"]) put(id, ""); el("toasts").innerHTML = ""; st.panel = ""; st.modal = ""; root.classList.remove("has-sheet", "has-tool"); return; }
  renderTop(w); renderNav(w); renderTool(); renderCard(); renderSheet(w); renderTutorial(w); renderEvent(w);
}

let fpsT = 0;
function frame(dt: number) {
  const w = app.w;
  st.tick += dt * 4;
  if (st.tick >= 1) {
    st.tick = 0;
    renderAll();
    if (w) {
      // new messages from the simulation
      for (const n of w.notices) if (n.t > st.noticeT) { st.noticeT = n.t; if (n.key !== "n.tierUp") { toast(noticeText(w, n), n.kind, 5200, n.x, n.y); if (n.kind === "bad") audio.play("warning", 0.45, 1, 4000); } }
      if (w.notices.length === 0) st.noticeT = 0;
      if (w.over && !st.modal && !st.dismissedOver) { st.modal = "over"; renderModal(); }
    }
  }
  if (store.settings.fps) { fpsT += dt; if (fpsT > 0.5) { fpsT = 0; el("fps").textContent = t("fps", { n: Math.round(app.fps) }); } } else if (el("fps").textContent) el("fps").textContent = "";
}
export function resetUI() { st.noticeT = app.w ? Math.max(0, ...app.w.notices.map((n) => n.t)) : 0; st.panel = ""; st.modal = ""; st.dismissedOver = false; st.html.clear(); st.tick = 99; root.classList.remove("has-sheet"); }
export { season, saveWorld };
