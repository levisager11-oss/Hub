// The running game: the world, the camera, tools, input and the frame loop. The interface (src/ui) hangs on to this.
import { audio } from "./audio";
import { getLang, money, t } from "./i18n";
import { newCam, panBy, stepCam, toWorld, zoomAt, flyTo, type Cam } from "./render/camera";
import { clearGroundCache, prepareGround } from "./render/ground";
import { fx, planeAt, prepareView, render, type Ghost, type Overlay, type RenderOpts } from "./render/renderer";
import { BDEF, PLANES } from "./sim/defs";
import { warnPaint, warnPlace, warnRunway, type Warn } from "./sim/warn";
import { bulldozeAt, buyLand, canBuyLand, checkPaint, checkPlace, checkRunway, landPrice, lineTiles, paint, place, placeRunway, rectTiles, undo, unlocked, type Why } from "./sim/build";
import { missingFor } from "./sim/flights";
import { blockers, makeOffer, step } from "./sim/sim";
import { BLOCK, BW, DT, H, ROAD_Y, W, type Mode, type Diff } from "./sim/types";
import { createWorld, footprint, infra, stat, type World } from "./sim/world";
import { demoBuild, demoWarm, type DemoJob } from "./sim/bot";
import { frameGap, Pacer } from "./pace";
import { weekGoals, type MapKind } from "./sim/defs";
import { layoutOf, worldFromLayout } from "./sim/share";
import { loadAirport, loadShared, loadWorld, saveStore, saveWorld, store, todayKey, weekNow } from "./store";
import { toki } from "./toki";
import { hashStr } from "./sim/rng";

export type ToolKind = "none" | "build" | "bulldoze" | "land";
export interface Pending { ghost: Ghost; cost: number; why: Why | ""; ok: boolean; label: "done" | "remove" | "buy"; apply: () => boolean; warn?: Warn | null }

export const SPEEDS = [1, 3, 8];

export const app = {
  w: null as World | null,
  demo: null as World | null,
  cam: newCam() as Cam,
  canvas: null as unknown as HTMLCanvasElement,
  ctx: null as unknown as CanvasRenderingContext2D,
  dpr: 1,
  speed: 1, paused: false,
  tool: { kind: "none" as ToolKind, type: "", rot: 0 },
  hover: null as Pending | null,
  pending: null as Pending | null,
  touch: false,
  sel: 0, selPlane: 0,
  /** When a finger tap was last acted on as it lifted (on the map or the interface): the click the browser
   *  sends after it must not press what came up under the finger meanwhile (ui.ts drops it). */
  tapT: -1e9,
  overlay: "" as Overlay,
  t: 0, fps: 60,
  hour: -1,
  /** set by the interface */
  ui: {
    changed: () => {}, frame: (_dt: number) => {}, tierUp: (_tier: number) => {}, medal: (_n: number) => {}, over: () => {}, daySummary: () => {}, toast: (_text: string, _kind?: "info" | "good" | "bad") => {}, select: () => {}, toolChanged: () => {},
  },
};

const opts: RenderOpts = { t: 0, dt: 0, inside: "auto", overlay: "", ghost: null, land: false, sel: 0, selPlane: 0, hour: -1, quality: 1, money };

// ---------- worlds ----------
export function startGame(mode: Mode, diff: Diff, o: { map?: MapKind; events?: boolean; airport?: string } = {}) {
  let w: World;
  if (mode === "daily") {
    const key = todayKey();
    w = createWorld({ seed: hashStr("hub-daily-" + key), mode, diff: "normal", dailyKey: key, events: true });
    w.tut = 99;
  } else if (mode === "airport") {
    w = createWorld({ seed: (Math.random() * 2 ** 31) | 0, mode, diff: "normal", airport: o.airport, events: true });
    w.tut = 99;
    toki.event("airport-start");
  } else {
    w = createWorld({ seed: (Math.random() * 2 ** 31) | 0, mode, diff, map: o.map, events: o.events });
    w.tut = mode === "career" && !store.settings.tutorialDone ? 0 : 99;
    toki.event(mode === "sandbox" ? "sandbox-start" : "career-start");
  }
  enter(w);
  saveWorld(w);
}
export function resumeAirport(id: string): boolean {
  const w = loadAirport(id);
  if (!w) return false;
  enter(w);
  return true;
}
export function resumeShared(): boolean {
  const w = loadShared();
  if (!w) return false;
  enter(w);
  return true;
}
/** Opens a shared airport as a sandbox copy of its own (it replaces the last one opened). */
export function openLayout(id: string, name: string, data: string): boolean {
  const w = worldFromLayout(data, id, name);
  if (!w) return false;
  store.shared = { id, name: name.slice(0, 40), save: null };
  toki.event("creation-opened");
  enter(w);
  saveWorld(w);
  return true;
}
/** The current airport for Toki: its layout and a small picture from above. */
export function shareData(): { data: string; picture: string; remixOf: string | null } | null {
  const w = app.w;
  if (!w) return null;
  return { data: layoutOf(w), picture: snapshot(w), remixOf: w.from ?? null };
}
function snapshot(w: World): string {
  const c = document.createElement("canvas");
  const cw = 480, ch = 320;
  c.width = cw; c.height = ch;
  const g = c.getContext("2d", { alpha: false })!;
  // frame everything built
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (const b of w.b.values()) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  if (x1 <= x0) { x0 = 60; x1 = 116; y0 = 60; y1 = 100; }
  const cam = newCam();
  cam.vw = cw; cam.vh = ch;
  cam.z = cam.tz = Math.max(2.5, Math.min(14, Math.min(cw / (x1 - x0 + 8), ch / (y1 - y0 + 8))));
  cam.x = (x0 + x1) / 2; cam.y = (y0 + y1) / 2;
  render(g, w, cam, 1, { ...opts, ghost: null, land: false, sel: 0, selPlane: 0, overlay: "", inside: "off", hour: 13, dt: 0 });
  let u = c.toDataURL("image/webp", 0.8);
  if (!u.startsWith("data:image/webp")) u = c.toDataURL("image/jpeg", 0.82);
  return u;
}
export function resumeGame(which: "career" | "sandbox" | "daily"): boolean {
  const w = loadWorld(which);
  if (!w) return false;
  enter(w);
  return true;
}
export function enterWorld(w: World) { enter(w); }
/** Hands this week's goals to the world (career and airports count them). */
function setWeek(w: World) {
  if (w.mode !== "career" && w.mode !== "airport") { w.rt.week = undefined; return; }
  const wk = weekNow();
  if (w.rt.week?.key === wk.key) return;
  w.rt.week = { key: wk.key, goals: weekGoals(wk.key), done: wk.done };
}
function enter(w: World) {
  app.w = w; app.demo = null;
  setWeek(w);
  clearGroundCache();
  app.tool = { kind: "none", type: "", rot: 0 }; app.pending = app.hover = null; app.sel = app.selPlane = 0; app.overlay = "";
  app.paused = false; app.speed = 1;
  // look at the owned land
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < w.owned.length; i++) if (w.owned[i]) { const bx = (i % BW) * BLOCK, by = Math.floor(i / BW) * BLOCK; x0 = Math.min(x0, bx); y0 = Math.min(y0, by); x1 = Math.max(x1, bx + BLOCK); y1 = Math.max(y1, by + BLOCK); }
  if (w.b.size) { x0 = W; y0 = H; x1 = 0; y1 = 0; for (const b of w.b.values()) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); } x0 -= 4; y0 -= 4; x1 += 4; y1 += 4; }
  if (w.mode === "sandbox" && !w.b.size) { x0 = 56; x1 = 120; y0 = 56; y1 = 106; }
  const z = Math.max(4, Math.min(16, Math.min(app.cam.vw / (x1 - x0 + 4), (app.cam.vh - 120) / (y1 - y0 + 4))));
  flyTo(app.cam, (x0 + x1) / 2, (y0 + y1) / 2 + 2, z);
  app.ui.changed();
}
export function exitToMenu() {
  if (app.w) saveWorld(app.w);
  app.w = null;
  app.tool = { kind: "none", type: "", rot: 0 }; app.pending = app.hover = null; app.sel = app.selPlane = 0;
  startDemo();
  app.ui.changed();
}
/** Game time the menu's airport runs before it is shown (six hours of its day): by then it is as busy as it gets. */
const DEMO_WARM = 120;
let demoGen = 0;
/** Builds the airport behind the menu. Its warm-up runs in short slices between frames and taps, so the
 *  menu answers at once; the airport shows when it is ready. Starting a game stops it. */
export function startDemo() {
  clearGroundCache();
  app.demo = null;
  const gen = ++demoGen;
  const fallback = () => { app.demo = createWorld({ seed: 4, mode: "sandbox", diff: "relaxed" }); };
  let job: DemoJob | null = null;
  try { job = demoBuild(3 + Math.floor(Math.random() * 3), 17.4, DEMO_WARM); } catch { fallback(); }
  flyTo(app.cam, 96, 76, Math.max(7, Math.min(13, app.cam.vw / 70)));
  if (!job) return;
  let warm = false;
  const slice = () => {
    // a game was started, the menu opened again, or something else put an airport behind the menu
    if (gen !== demoGen || app.w || app.demo) return;
    const t0 = performance.now();
    try {
      while (performance.now() - t0 < 10) {
        if (prepareGround()) continue;
        if (!warm) { warm = demoWarm(job!, 15); continue; }
        // then the ground the first frame will show, so the airport appears whole and without a stall
        menuCam();
        if (prepareView(job!.w, app.cam, app.dpr, store.settings.quality)) continue;
        app.demo = job!.w; return;
      }
    } catch { fallback(); return; }
    soon(slice);
  };
  soon(slice);
}
/** The menu's camera drifts slowly over its airport. */
function menuCam() { app.cam.x = 92 + Math.sin(app.t * 0.035) * 22; app.cam.y = 76 + Math.cos(app.t * 0.05) * 3; }
/** Runs fn as soon as the browser has handled what waits (input, a frame), without setTimeout's 4 ms floor. */
const soon = (() => {
  const q: (() => void)[] = [];
  if (typeof MessageChannel === "undefined") return (fn: () => void) => { setTimeout(fn, 0); };
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { const fn = q.shift(); if (fn) fn(); };
  return (fn: () => void) => { q.push(fn); ch.port2.postMessage(0); };
})();

// ---------- tools ----------
export function setTool(kind: ToolKind, type = "") {
  const w = app.w; if (!w) return;
  if (kind === "build" && !unlocked(w, BDEF[type])) return;
  app.tool = { kind, type, rot: kind === "build" && app.tool.type === type ? app.tool.rot : kind === "build" && BDEF[type].stand !== undefined ? 2 : 0 };
  app.pending = app.hover = null; app.sel = app.selPlane = 0;
  app.ui.toolChanged();
}
export function rotateTool() {
  if (app.tool.kind !== "build") return;
  const d = BDEF[app.tool.type]; if (!d.rot) return;
  app.tool.rot = (app.tool.rot + 1) & 3;
  if (app.pending && app.pending.ghost.kind === "place") { const g = app.pending.ghost; app.pending = placeAt(g.x! + g.w! / 2, g.y! + g.h! / 2); }
  if (app.hover && app.hover.ghost.kind === "place") { const g = app.hover.ghost; app.hover = placeAt(g.x! + g.w! / 2, g.y! + g.h! / 2); }
  audio.play("ui_click", 0.6);
  app.ui.toolChanged();
}
export function cancelTool() {
  if (app.pending) { app.pending = null; app.ui.toolChanged(); return; }
  app.tool = { kind: "none", type: "", rot: 0 }; app.hover = null;
  app.ui.toolChanged();
}
export function confirmPending() {
  const p = app.pending; if (!p) return;
  if (!p.ok) { audio.play("ui_error"); return; }
  if (p.apply()) { app.pending = null; afterBuild(); } else audio.play("ui_error");
  app.ui.toolChanged();
}
export function doUndo() {
  const w = app.w; if (!w) return;
  if (undo(w)) { audio.play("bulldoze", 0.6); afterBuild(true); } else audio.play("ui_error", 0.5);
}
function afterBuild(quiet = false) {
  const w = app.w!;
  if (!quiet) { const k = app.tool.kind; if (k === "bulldoze") audio.play("bulldoze", 0.8); else if (k === "land") audio.play("cash"); else if (k === "build" && BDEF[app.tool.type].tool !== "place") audio.play("build_paint"); else audio.play("build_place"); }
  tutorialCheck(w);
  app.ui.changed();
}

function placeAt(wx: number, wy: number): Pending {
  const w = app.w!, type = app.tool.type, rot = app.tool.rot;
  const [fw, fh] = footprint(type, rot);
  const x = Math.round(wx - fw / 2), y = Math.round(wy - fh / 2);
  const c = checkPlace(w, type, x, y, rot);
  return { ghost: { kind: "place", type, x, y, w: fw, h: fh, rot, ok: c.ok }, cost: c.cost, why: c.why, ok: c.ok, label: "done", apply: () => !!place(w, type, x, y, rot), warn: c.ok ? warnPlace(w, type, x, y, rot) : null };
}
function dragTo(x0: number, y0: number, x1: number, y1: number): Pending | null {
  const w = app.w!, tool = app.tool;
  const cl = (v: number, m: number) => Math.max(0, Math.min(m - 1, v));
  x0 = cl(x0, W); x1 = cl(x1, W); y0 = cl(y0, H); y1 = cl(y1, H);
  if (tool.kind === "bulldoze") {
    let bx0 = Math.min(x0, x1), by0 = Math.min(y0, y1), bx1 = Math.max(x0, x1), by1 = Math.max(y0, y1);
    if (bx0 === bx1 && by0 === by1) { const b = w.b.get(w.obj[by0 * W + bx0]); if (b) { bx0 = b.x; by0 = b.y; bx1 = b.x + b.w - 1; by1 = b.y + b.h - 1; } }
    return {
      ghost: { kind: "box", x: bx0, y: by0, w: bx1 - bx0 + 1, h: by1 - by0 + 1, ok: true, red: true }, cost: 0, why: "", ok: true, label: "remove",
      apply: () => {
        let n = 0, back = 0, busy = false;
        for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) { const r = bulldozeAt(w, x, y); if (r >= 0) { n++; back += r; } else if (r === -2) busy = true; }
        if (busy) app.ui.toast(t("why.busy"), "bad");
        if (n && back > 0) app.ui.toast(t("refund", { n: money(back) }), "info");
        return n > 0;
      },
    };
  }
  if (tool.kind !== "build") return null;
  const d = BDEF[tool.type];
  if (d.tool === "runway") {
    const c = checkRunway(w, tool.type, x0, y0, x1, y1);
    return { ghost: { kind: "box", x: c.x, y: c.y, w: c.w, h: c.h, ok: c.ok }, cost: c.cost, why: c.why, ok: c.ok, label: "done", apply: () => !!placeRunway(w, tool.type, x0, y0, x1, y1), warn: c.ok ? warnRunway(w, tool.type, c.len) : null };
  }
  const tiles = d.tool === "rect" ? rectTiles(x0, y0, x1, y1) : lineTiles(x0, y0, x1, y1);
  const c = checkPaint(w, tool.type, tiles);
  return { ghost: { kind: "tiles", tiles: c.ok ? c.tiles : tiles, ok: c.ok }, cost: c.cost, why: c.why, ok: c.ok && c.tiles.length > 0, label: "done", apply: () => paint(w, tool.type, tiles) > 0, warn: c.ok ? warnPaint(w, tool.type, c.tiles) : null };
}
const isDragTool = () => app.tool.kind === "bulldoze" || (app.tool.kind === "build" && BDEF[app.tool.type].tool !== "place");

// ---------- tutorial ----------
export function tutorialCheck(w: World) {
  if (w.tut >= 9) return;
  const inf = infra(w);
  const before = w.tut;
  if (w.tut === 1 && inf.runways.length) w.tut = 2;
  if (w.tut === 2 && (w.flags.built_taxiway ?? 0) >= 2) w.tut = 3;
  if (w.tut === 3 && [...inf.stands.values()].some((s) => s.entry >= 0)) w.tut = 4;
  if (w.tut === 4 && inf.checkin.length > 0) w.tut = 5;
  if (w.tut === 5 && !missingFor(w, 0, false).length) {
    w.tut = 6;
    // make sure there is an offer the airfield can take
    for (let k = 0; k < 12 && !w.contracts.some((c) => !c.active && !blockers(w, c).length); k++) { const c = makeOffer(w); if (!c) break; if (blockers(w, c).length) w.contracts = w.contracts.filter((x) => x !== c); }
  }
  if (w.tut === 6 && w.contracts.some((c) => c.active)) w.tut = 7;
  if (w.tut !== before) { audio.play("ui_open", 0.7); app.ui.changed(); }
}
export function tutorialNext() {
  const w = app.w; if (!w) return;
  if (w.tut === 0) w.tut = 1; else if (w.tut === 7) w.tut = 8; else if (w.tut === 8) finishTutorial();
  tutorialCheck(w);
  app.ui.changed();
}
export function finishTutorial() {
  const w = app.w; if (!w) return;
  w.tut = 99; store.settings.tutorialDone = true; saveStore();
  stat(w, "tutorial-done");
  app.ui.changed();
}

// ---------- input ----------
interface Pt { x: number; y: number; sx: number; sy: number; t: number; button: number; touch: boolean }
const pts = new Map<number, Pt>();
let mode: "none" | "pan" | "draw" | "pinch" = "none";
let moved = false, drawStart: [number, number] | null = null, pinchD = 0, pinchX = 0, pinchY = 0, lastMoveT = 0;
const keys = new Set<string>();

const tileAt = (sx: number, sy: number): [number, number] => { const [wx, wy] = toWorld(app.cam, sx, sy); return [Math.floor(wx), Math.floor(wy)]; };
const local = (e: PointerEvent | WheelEvent | MouseEvent): [number, number] => { const r = app.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

function onDown(e: PointerEvent) {
  audio.unlock();
  if (!app.w) return;
  const [x, y] = local(e);
  app.touch = e.pointerType === "touch";
  try { app.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  pts.set(e.pointerId, { x, y, sx: x, sy: y, t: performance.now(), button: e.button, touch: app.touch });
  app.cam.vx = app.cam.vy = 0;
  if (pts.size === 2) {
    const [a, b] = [...pts.values()];
    mode = "pinch"; pinchD = Math.hypot(a.x - b.x, a.y - b.y); pinchX = (a.x + b.x) / 2; pinchY = (a.y + b.y) / 2;
    app.hover = null; drawStart = null; moved = true;
    return;
  }
  moved = false;
  if (isDragTool() && e.button === 0) { mode = "draw"; drawStart = tileAt(x, y); app.pending = null; app.hover = dragTo(drawStart[0], drawStart[1], drawStart[0], drawStart[1]); app.ui.toolChanged(); }
  else mode = "pan";
}
function onMove(e: PointerEvent) {
  const [x, y] = local(e);
  const p = pts.get(e.pointerId);
  if (!app.w) return;
  if (!p) { // a mouse moving without a button: show what would be built
    if (e.pointerType === "mouse" && app.tool.kind !== "none") {
      app.touch = false;
      const [wx, wy] = toWorld(app.cam, x, y);
      if (app.tool.kind === "build" && BDEF[app.tool.type].tool === "place") app.hover = placeAt(wx, wy);
      else if (isDragTool()) { const [tx, ty] = [Math.floor(wx), Math.floor(wy)]; app.hover = dragTo(tx, ty, tx, ty); }
      else app.hover = null;
    }
    return;
  }
  const dx = x - p.x, dy = y - p.y;
  p.x = x; p.y = y;
  if (mode === "pinch" && pts.size >= 2) {
    const [a, b] = [...pts.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    if (pinchD > 0 && d > 0) zoomAt(app.cam, d / pinchD, cx, cy, false);
    panBy(app.cam, cx - pinchX, cy - pinchY);
    pinchD = d; pinchX = cx; pinchY = cy;
    return;
  }
  if (!moved && Math.hypot(x - p.sx, y - p.sy) > (p.touch ? 9 : 5)) moved = true;
  if (mode === "pan" && moved) {
    panBy(app.cam, dx, dy);
    const now = performance.now(), dt = Math.max(1, now - lastMoveT) / 1000; lastMoveT = now;
    app.cam.vx = app.cam.vx * 0.6 + (dx / dt) * 0.4; app.cam.vy = app.cam.vy * 0.6 + (dy / dt) * 0.4;
    if (!p.touch && app.hover) app.hover = null;
  } else if (mode === "draw" && drawStart) {
    const [tx, ty] = tileAt(x, y);
    app.hover = dragTo(drawStart[0], drawStart[1], tx, ty);
    // push the map along when drawing near the edge
    const m = 28, s = 9;
    if (x < m) panBy(app.cam, s, 0); else if (x > app.cam.vw - m) panBy(app.cam, -s, 0);
    if (y < m + 40) panBy(app.cam, 0, s); else if (y > app.cam.vh - m - 60) panBy(app.cam, 0, -s);
  }
}
function onUp(e: PointerEvent) {
  const p = pts.get(e.pointerId);
  pts.delete(e.pointerId);
  if (!p || !app.w) { if (!pts.size) mode = "none"; return; }
  if (mode === "pinch") { if (pts.size === 1) { mode = "pan"; moved = true; const r = [...pts.values()][0]; r.sx = r.x; r.sy = r.y; } else if (!pts.size) mode = "none"; return; }
  if (mode === "draw") {
    if (e.pointerType !== "mouse") app.tapT = performance.now();
    const h = app.hover; app.hover = null; drawStart = null; mode = "none";
    if (h) {
      // touch always confirms; with a mouse only when there is a warning to read first
      if (p.touch || (h.ok && h.warn)) { app.pending = h; audio.play("ui_click", 0.5); }
      else if (h.ok && h.apply()) afterBuild();
      else { audio.play("ui_error"); if (h.why) app.ui.toast(t("why." + h.why), "bad"); }
    }
    app.ui.toolChanged();
    return;
  }
  mode = "none";
  if (performance.now() - lastMoveT > 90) app.cam.vx = app.cam.vy = 0;
  if (!moved) {
    if (p.button === 2) { if (app.tool.kind !== "none") { cancelTool(); audio.play("ui_click", 0.5); } }
    else {
      // a tap on a building brings its card up right here: its Remove or Upgrade must not take this tap's click
      if (e.pointerType !== "mouse") app.tapT = performance.now();
      tap(p.x, p.y, p.touch);
    }
  }
}
function tap(sx: number, sy: number, touch: boolean) {
  const w = app.w!;
  const [wx, wy] = toWorld(app.cam, sx, sy);
  const tx = Math.floor(wx), ty = Math.floor(wy);
  if (tx < 0 || ty < 0 || tx >= W || ty >= H) return;
  const tool = app.tool;
  if (tool.kind === "build") {
    const pd = placeAt(wx, wy);
    if (touch || (pd.ok && pd.warn)) { app.pending = pd; audio.play("ui_click", 0.5); }
    else if (pd.ok && pd.apply()) { afterBuild(); app.hover = placeAt(wx, wy); }
    else { audio.play("ui_error"); if (pd.why) app.ui.toast(t("why." + pd.why), "bad"); }
    app.ui.toolChanged();
    return;
  }
  if (tool.kind === "land") {
    const bi = Math.floor(ty / BLOCK) * BW + Math.floor(tx / BLOCK);
    if (w.owned[bi] || ty >= ROAD_Y - 2 || !canBuyLand(w, bi)) return;
    const price = landPrice(w);
    const bx = (bi % BW) * BLOCK, by = Math.floor(bi / BW) * BLOCK;
    app.pending = { ghost: { kind: "box", x: bx, y: by, w: BLOCK, h: Math.min(BLOCK, ROAD_Y - by), ok: w.money >= price }, cost: price, why: w.money >= price ? "" : "money", ok: w.money >= price, label: "buy", apply: () => buyLand(w, bi) };
    audio.play("ui_click", 0.5);
    app.ui.toolChanged();
    return;
  }
  // nothing in hand: look at what was tapped
  const pl = planeAt(w, wx, wy);
  if (pl) { app.selPlane = pl.id; app.sel = 0; audio.play("ui_click", 0.5); app.ui.select(); return; }
  const b = w.b.get(w.obj[ty * W + tx]);
  app.selPlane = 0; app.sel = b ? b.id : 0;
  if (b) audio.play("ui_click", 0.5);
  app.ui.select();
}
function onWheel(e: WheelEvent) {
  e.preventDefault();
  if (!app.w) return;
  const [x, y] = local(e);
  const d = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
  zoomAt(app.cam, Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0016)), x, y, true);
}
function onKey(e: KeyboardEvent) {
  if (!app.w) return;
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
  audio.unlock();
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); doUndo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === "escape") { if (app.tool.kind !== "none" || app.pending) cancelTool(); else if (app.sel || app.selPlane) { app.sel = app.selPlane = 0; app.ui.select(); } else app.ui.changed(); document.dispatchEvent(new CustomEvent("hub-escape")); return; }
  if (k === " ") { e.preventDefault(); app.paused = !app.paused; app.ui.changed(); return; }
  if (k === "1" || k === "2" || k === "3") { app.speed = Number(k); app.paused = false; app.ui.changed(); return; }
  if (k === "r") { rotateTool(); return; }
  if (k === "b") { setTool(app.tool.kind === "bulldoze" ? "none" : "bulldoze"); return; }
  if (k === "enter" && app.pending) { confirmPending(); return; }
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "+", "-", "="].includes(k)) { keys.add(k); e.preventDefault(); }
}

export function initInput(canvas: HTMLCanvasElement) {
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", (e) => { pts.delete(e.pointerId); if (!pts.size) { mode = "none"; app.hover = null; drawStart = null; } });
  canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pts.size) app.hover = null; });
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());
  // iOS: no pinch-zoom of the whole page while playing
  document.addEventListener("gesturestart", (e) => e.preventDefault());
}

// ---------- the frame ----------
export function resize() {
  const c = app.canvas, r = c.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, store.settings.quality >= 2 ? 3 : store.settings.quality >= 1 ? 2 : 1.5);
  app.dpr = dpr;
  const wpx = Math.max(1, Math.round(r.width * dpr)), hpx = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== wpx || c.height !== hpx) { c.width = wpx; c.height = hpx; }
  app.cam.vw = r.width; app.cam.vh = r.height;
}

let last = 0, acc = 0, saveT = 0, slow = 0, lastThunder = 0;
/** phones and tablets: play at 60 frames a second, menu and pause at 30 (src/pace.ts) */
const pacer = new Pacer();
const coarse = typeof matchMedia === "function" ? matchMedia("(pointer: coarse)") : null;
const statusSeen = new Map<number, string>();

function drain(w: World) {
  if (!w.outbox.length) return;
  for (const o of w.outbox) {
    if (o.type === "ach") { if (!store.ach.includes(o.id)) { store.ach.push(o.id); saveStore(); } toki.achievement(o.id); }
    else if (o.type === "score") toki.score(o.n ?? 0, o.id);
    else if (o.id[0] !== "_") toki.event(o.id);
    else {
      const far = Math.max(0.25, Math.min(1, 14 / app.cam.z));
      if (o.id === "_landj") audio.play("jet_landing", 0.55 * far, 1, 1500);
      else if (o.id === "_landp") audio.play("prop_flyby", 0.4 * far, 1.1, 1500);
      else if (o.id === "_toj") audio.play("jet_takeoff", 0.55 * far, 1, 1500);
      else if (o.id === "_top") audio.play("prop_flyby", 0.5 * far, 1, 1500);
      else if (o.id === "_contract") audio.play("contract_signed", 0.8);
      else if (o.id === "_tier") { audio.play("tier_up", 0.9); app.ui.tierUp(w.tier); }
      else if (o.id === "_medal") { audio.play("tier_up", 0.9); saveWorld(w); app.ui.medal(w.medal); }
      else if (o.id === "_week") { audio.play("cash", 0.8); if (w.rt.week && store.week.key === w.rt.week.key) { store.week.done |= w.rt.week.done; saveStore(); } }
      else if (o.id === "_day") { saveWorld(w); setWeek(w); app.ui.daySummary(); }
    }
  }
  w.outbox.length = 0;
}

function frame(ts: number) {
  requestAnimationFrame(frame);
  if (!pacer.ready(ts, frameGap(!!coarse?.matches, !app.w || app.paused))) return;
  const dt = Math.min(0.1, (ts - last) / 1000 || 0.016);
  last = ts;
  app.t += dt;
  app.fps += (1 / Math.max(0.001, dt) - app.fps) * 0.05;
  const w = app.w ?? app.demo;
  if (!w) return;
  // keyboard panning and zooming
  if (keys.size && app.w) {
    const s = 620 * dt;
    if (keys.has("a") || keys.has("arrowleft")) panBy(app.cam, s, 0);
    if (keys.has("d") || keys.has("arrowright")) panBy(app.cam, -s, 0);
    if (keys.has("w") || keys.has("arrowup")) panBy(app.cam, 0, s);
    if (keys.has("s") || keys.has("arrowdown")) panBy(app.cam, 0, -s);
    if (keys.has("+") || keys.has("=")) zoomAt(app.cam, 1 + dt * 1.5, app.cam.vw / 2, app.cam.vh / 2, false);
    if (keys.has("-")) zoomAt(app.cam, 1 - dt * 1.5, app.cam.vw / 2, app.cam.vh / 2, false);
  }
  if (app.demo && !app.w) menuCam();
  stepCam(app.cam, dt, mode === "pan" || mode === "pinch");

  if (app.w && !app.paused && !document.hidden) {
    acc += dt * SPEEDS[app.speed - 1];
    let n = Math.floor(acc / DT);
    const cap = slow > 20 ? 6 : 14;
    if (n > cap) { n = cap; acc = 0; } else acc -= n * DT;
    const t0 = performance.now();
    for (let i = 0; i < n && !w.over; i++) step(w, DT);
    if (performance.now() - t0 > 12) slow++; else if (slow > 0) slow--;
    drain(w);
    // the PA chimes when a flight starts boarding
    if (w.flights.length) for (const f of w.flights) { const s = statusSeen.get(f.id); if (s !== f.status) { statusSeen.set(f.id, f.status); if (s && f.status === "boarding" && app.cam.z > 9) audio.play("pa_chime", 0.35, 1, 9000); } }
    if (statusSeen.size > 600) statusSeen.clear();
    if (w.tut < 9) { if (w.tut === 7 && (w.flags.landed ?? 0) > 0) { w.tut = 8; app.ui.changed(); } }
    if (w.over) { saveWorld(w); app.ui.over(); }
    saveT += dt;
    if (saveT > 20) { saveT = 0; saveWorld(w); }
  } else if (app.demo && !app.w && !document.hidden) {
    acc += dt; let n = Math.floor(acc / DT); if (n > 4) { n = 4; acc = 0; } else acc -= n * DT;
    for (let i = 0; i < n; i++) step(w, DT);
    w.outbox.length = 0;
    if (w.time > 19.5 * 20) w.time = 16.6 * 20; // the menu stays in the late afternoon and dusk
  }

  // sound follows the camera
  if (app.w) {
    const z = app.cam.z;
    const rain = w.weather === "rain" ? 0.5 : w.weather === "storm" ? 0.8 : 0;
    let near = 0;
    if (z > 11) { const x0 = app.cam.x - app.cam.vw / 2 / z, x1 = app.cam.x + app.cam.vw / 2 / z, y0 = app.cam.y - app.cam.vh / 2 / z, y1 = app.cam.y + app.cam.vh / 2 / z; for (const p of w.pax) if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1) { near += p.n; if (near > 60) break; } }
    audio.ambience({ rain_loop: rain, terminal_loop: Math.min(0.5, near / 110) * Math.min(1, (z - 11) / 8), airfield_loop: w.b.size ? Math.max(0.06, Math.min(0.3, 3 / z)) : 0.05 });
    if (fx.thunder !== lastThunder) { lastThunder = fx.thunder; audio.play("thunder", 0.7, 0.9 + Math.random() * 0.2, 2500); }
  }

  opts.t = app.t; opts.dt = dt; opts.inside = store.settings.inside; opts.overlay = app.w ? app.overlay : "";
  opts.ghost = app.pending?.ghost ?? app.hover?.ghost ?? null;
  opts.land = app.tool.kind === "land"; opts.sel = app.sel; opts.selPlane = app.selPlane; opts.hour = app.hour; opts.quality = store.settings.quality;
  if (app.demo && !app.w) { opts.inside = "off"; opts.ghost = null; opts.land = false; }
  render(app.ctx, w, app.cam, app.dpr, opts);
  app.ui.frame(dt);
}

export function startLoop() { requestAnimationFrame((ts) => { last = ts; requestAnimationFrame(frame); }); }
export function currentHint(): string {
  const tool = app.tool;
  if (tool.kind === "bulldoze") return t("tool.bulldoze.d");
  if (tool.kind === "land") return t("tool.land.d");
  if (tool.kind !== "build") return "";
  const d = BDEF[tool.type];
  if (app.pending) return t("hint.confirm");
  if (d.tool === "place") return t("hint.place");
  if (d.tool === "runway") return t("hint.dragRunway", { n: Math.max(18, PLANES[tool.type === "runway_grass" ? 0 : 1].runway) });
  return t("hint.drag");
}
export const lang = getLang;
