// Draws the whole airport: ground, buildings, people, vehicles, planes, light and weather.
import { AIRLINES, BDEF, PLANES } from "../sim/defs";
import { H, ROAD_Y, S_APRON, S_FLOOR, S_HIGHWAY, S_NONE, S_ROAD, S_RUNWAY, S_STAND, S_TAXI, T_TOWN, W, BLOCK, BW, BH, type Building, type Plane } from "../sim/types";
import { infra, type World } from "../sim/world";
import { canBuyLand, landPrice } from "../sim/build";
import { servers } from "../sim/pax";
import { buildingSprite, floorTile, roofTile, SPRITE_MARGIN } from "./buildings";
import type { Cam } from "./camera";
import { CH, endFrame, getChunk, hash2 } from "./ground";
import { glow, planeSprite } from "./sprites";

export type Overlay = "" | "queue" | "paths" | "mood";
export interface Ghost {
  kind: "place" | "tiles" | "box";
  type?: string; x?: number; y?: number; w?: number; h?: number; rot?: number;
  tiles?: number[]; ok: boolean; red?: boolean;
}
export interface RenderOpts {
  t: number; dt: number;
  inside: "auto" | "on" | "off";
  overlay: Overlay;
  ghost: Ghost | null;
  land: boolean;
  sel: number;
  selPlane: number;
  /** fixed hour of day for pictures, or -1 */
  hour: number;
  quality: number;
  money: (n: number) => string;
}

const RES = [4, 8, 16, 32, 64];
const TAU = Math.PI * 2;

// ---------- things worked out once per change of the airport ----------
interface Light { x: number; y: number; k: number }
interface Derived {
  rev: number;
  lights: Light[];        // k: 0 white runway, 1 green, 2 red, 3 blue taxi, 4 warm lamp, 5 amber, 6 white small
  floods: { x: number; y: number; r: number }[];
  routes: number[][];     // road routes from the highway to car parks, bus stops and doors (tile indexes)
  corridors: number[];
  town: Light[];
}
let der: Derived | null = null;

function derive(w: World): Derived {
  if (der && der.rev === w.rev) return der;
  const inf = infra(w);
  const lights: Light[] = [], floods: Derived["floods"] = [], corridors: number[] = [];
  for (const rw of inf.runways) {
    const L = rw.len;
    const put = (s: number, off: number, k: number) => { if (rw.horiz) lights.push({ x: rw.x + s, y: rw.y + 1 + off, k }); else lights.push({ x: rw.x + 1 + off, y: rw.y + s, k }); };
    if (rw.grass) { for (let s = 0; s <= L; s += 4) { put(s, -1.05, 6); put(s, 1.05, 6); } continue; }
    for (let s = 0; s <= L; s += 2) { const k = s < 6 || s > L - 6 ? 5 : 0; put(s, -1.05, k); put(s, 1.05, k); }
    for (let s = 3; s < L - 2; s += 3) put(s, 0, 6);
    for (let o = -0.9; o <= 0.91; o += 0.3) { put(0.05, o, 1); put(L - 0.05, o, 2); put(-0.15, o, 2); put(L + 0.15, o, 1); }
    for (let k = 1; k <= 5; k++) for (const o of k === 3 ? [-0.8, -0.4, 0, 0.4, 0.8] : [-0.15, 0.15]) { put(-k * 1.6, o, 0); put(L + k * 1.6, o, 0); }
    for (let k = 0; k < 4; k++) { put(5, -1.5 - k * 0.22, k < 2 ? 2 : 0); put(L - 5, 1.5 + k * 0.22, k < 2 ? 2 : 0); }
  }
  const paved = (x: number, y: number) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const s = w.surf[y * W + x]; return s === S_TAXI || s === S_APRON || s === S_RUNWAY || s === S_STAND; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = w.surf[y * W + x];
    if (s === S_TAXI) {
      if (!paved(x, y - 1)) lights.push({ x: x + 0.5, y: y + 0.04, k: 3 });
      if (!paved(x, y + 1)) lights.push({ x: x + 0.5, y: y + 0.96, k: 3 });
      if (!paved(x - 1, y)) lights.push({ x: x + 0.04, y: y + 0.5, k: 3 });
      if (!paved(x + 1, y)) lights.push({ x: x + 0.96, y: y + 0.5, k: 3 });
    } else if (s === S_ROAD && (x + y * 3) % 4 === 0) lights.push({ x: x + 0.12, y: y + 0.12, k: 4 });
    else if (s === S_HIGHWAY && y === ROAD_Y && x % 5 === 0) lights.push({ x: x + 0.5, y: y - 0.1, k: 4 });
    else if (s === S_FLOOR && w.obj[y * W + x] === 0) corridors.push(y * W + x);
  }
  for (const [id, st] of inf.stands) { const b = w.b.get(id)!; floods.push({ x: st.cx, y: st.cy, r: b.w * 1.25 }); }
  // road routes: flood from the highway, then walk back from each place people drive to
  const prev = new Int32Array(W * H).fill(-2);
  const q: number[] = [];
  for (let x = 0; x < W; x++) { const i = ROAD_Y * W + x; if (w.surf[i] === S_HIGHWAY) { prev[i] = -1; q.push(i); } }
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (prev[n] !== -2 || w.surf[n] !== S_ROAD) continue;
      prev[n] = i; q.push(n);
    }
  }
  const routes: number[][] = [];
  const ends = new Set<number>();
  const nearRoad = (b: Building) => {
    for (let y = b.y - 1; y <= b.y + b.h; y++) for (let x = b.x - 1; x <= b.x + b.w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if ((x < b.x || x >= b.x + b.w) === (y < b.y || y >= b.y + b.h)) continue;
      if (w.surf[y * W + x] === S_ROAD && prev[y * W + x] !== -2) return y * W + x;
    }
    return -1;
  };
  for (const b of w.b.values()) if (b.type === "carpark" || b.type === "busstop" || b.type === "cargo" || b.type === "fuel") { const e = nearRoad(b); if (e >= 0) ends.add(e); }
  for (const d of inf.doors) if (prev[d.road] !== -2) ends.add(d.road);
  for (const e of ends) { const r: number[] = []; for (let i = e; i >= 0 && r.length < 400; i = prev[i]) r.push(i); if (r.length > 1) routes.push(r.reverse()); }
  const town: Light[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (w.terrain[y * W + x] === T_TOWN && hash2(x, y, 77) < 0.5) town.push({ x: x + 0.2 + hash2(x, y, 78) * 0.6, y: y + 0.2 + hash2(x, y, 79) * 0.6, k: 4 });
  der = { rev: w.rev, lights, floods, routes, corridors, town };
  return der;
}

/** Which of the ground's resolutions (RES) suits `pz` device pixels per tile. */
function groundRes(pz: number, quality: number): number {
  let ri = 0; while (ri < RES.length - 1 && RES[ri] < pz * 0.8) ri++;
  return quality < 1 && ri > 3 ? 3 : ri;
}
let probe: HTMLCanvasElement | null = null;
const NO_BUDGET = { n: 0 };
/** Paints one more chunk of the ground the camera sees, nearest the middle first, so the first frame only has to
 *  copy it (the menu does this while its airport gets ready). False once all of them are there. */
export function prepareView(w: World, cam: Cam, dpr: number, quality: number): boolean {
  const res = RES[groundRes(cam.z * dpr, quality)];
  const hw = cam.vw / 2 / cam.z, hh = cam.vh / 2 / cam.z;
  const c0x = Math.max(0, Math.floor((cam.x - hw) / CH)), c1x = Math.min(W / CH - 1, Math.floor((cam.x + hw) / CH));
  const c0y = Math.max(0, Math.floor((cam.y - hh) / CH)), c1y = Math.min(H / CH - 1, Math.floor((cam.y + hh) / CH));
  let bx = -1, by = -1, bd = Infinity;
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    if (getChunk(w, cx, cy, res, w.rev, NO_BUDGET)) continue;
    const d = Math.hypot((cx + 0.5) * CH - cam.x, (cy + 0.5) * CH - cam.y);
    if (d < bd) { bd = d; bx = cx; by = cy; }
  }
  if (bx < 0) return false;
  const c = getChunk(w, bx, by, res, w.rev);
  // copying it once makes the browser paint the chunk now, not in the first frame
  if (c) { if (!probe) probe = document.createElement("canvas"); probe.width = 1; probe.height = 1; probe.getContext("2d")!.drawImage(c, 0, 0, 1, 1); }
  return true;
}

// ---------- light of day ----------
const sidestep = new Map<number, number>();
export function hourOf(w: World, o: RenderOpts) { return o.hour >= 0 ? o.hour : (w.time / 20) % 24; }
/** 0 at night, 1 by day */
export function daylight(h: number): number {
  const up = Math.max(0, Math.min(1, (h - 5.2) / 1.8)), down = Math.max(0, Math.min(1, (21 - h) / 1.8));
  const d = Math.min(up, down);
  return d * d * (3 - 2 * d);
}
function sunVec(h: number): [number, number, number] {
  const a = Math.max(0, Math.min(1, (h - 5.2) / 15.8)) * Math.PI;
  const el = Math.sin(a);
  const L = Math.min(2.8, 0.42 / (el + 0.13));
  return [-Math.cos(a) * L, 0.1 + L * 0.42, L];
}

// ---------- small moving things kept by the renderer ----------
interface Puff { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number; c: string }
const puffs: Puff[] = [];
const smoked = new Set<number>();
const bridgeExt = new Map<number, number>();
let heat: Float32Array | null = null;
let flash = 0;
/** recording mode only: calm = a gentler lightning flash */
export const fx = { thunder: 0, calm: false };
let blob: HTMLCanvasElement | null = null;
function softBlob(): HTMLCanvasElement {
  if (blob) return blob;
  blob = document.createElement("canvas"); blob.width = blob.height = 128;
  const g = blob.getContext("2d")!;
  for (let k = 0; k < 7; k++) {
    const x = 64 + (hash2(k, 1, 5) - 0.5) * 50, y = 64 + (hash2(k, 2, 5) - 0.5) * 36, r = 22 + hash2(k, 3, 5) * 20;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  return blob;
}
/** Cloud shadows and fog are soft and large: when there are many, they are drawn into a canvas a quarter of the
 *  screen's size and laid over the picture in one go, instead of a dozen blends of the whole screen (the same
 *  picture, less work). */
const cloudAt = new Float64Array(12 * 3);
const SOFT = 4;
const layers: Record<"cloud" | "fog", { c: HTMLCanvasElement; g: CanvasRenderingContext2D } | null> = { cloud: null, fog: null };
function softLayer(k: "cloud" | "fog", vw: number, vh: number) {
  let l = layers[k];
  if (!l) { const c = document.createElement("canvas"); l = layers[k] = { c, g: c.getContext("2d")! }; }
  const lw = Math.ceil(vw / SOFT) + 1, lh = Math.ceil(vh / SOFT) + 1;
  if (l.c.width !== lw || l.c.height !== lh) { l.c.width = lw; l.c.height = lh; }
  const g = l.g;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  g.clearRect(0, 0, lw, lh);
  g.imageSmoothingEnabled = true;
  return l;
}
let fogBlob: HTMLCanvasElement | null = null;
function fogSprite(): HTMLCanvasElement {
  if (fogBlob) return fogBlob;
  fogBlob = document.createElement("canvas"); fogBlob.width = fogBlob.height = 128;
  const g = fogBlob.getContext("2d")!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(232,236,240,0.6)"); gr.addColorStop(1, "rgba(232,236,240,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return fogBlob;
}

const PAX_COL = ["#2f6fc4", "#c0392b", "#27915f", "#d98324", "#7a4bb5", "#1f2a36", "#c2478f", "#3aa6c9", "#8a5a34", "#e8e3d5", "#5d6b78", "#b8962e"];
const CAR_COL = ["#d8dce0", "#2a2d33", "#9a1f1f", "#1f4a8f", "#f1f1ec", "#5c6168", "#b9a27a", "#2d6b4a", "#c8a21a"];
const NOSE: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function vehicle(g: CanvasRenderingContext2D, x: number, y: number, ang: number, kind: number, night: number) {
  g.save(); g.translate(x, y); g.rotate(ang);
  const sh = "rgba(0,0,0,0.3)";
  if (kind === 0) { // fuel truck
    g.fillStyle = sh; g.fillRect(-0.4, -0.1, 0.86, 0.3);
    g.fillStyle = "#e9ebee"; g.beginPath(); g.roundRect(-0.44, -0.15, 0.6, 0.3, 0.12); g.fill();
    g.fillStyle = "#c73a2e"; g.fillRect(-0.3, -0.15, 0.06, 0.3);
    g.fillStyle = "#f0b21a"; g.fillRect(0.18, -0.14, 0.22, 0.28);
    g.fillStyle = "#1d2630"; g.fillRect(0.3, -0.11, 0.07, 0.22);
  } else if (kind === 1) { // baggage tug with carts
    g.fillStyle = sh; g.fillRect(-0.95, -0.06, 1.25, 0.22);
    g.fillStyle = "#f0b21a"; g.fillRect(0.08, -0.1, 0.24, 0.2);
    g.fillStyle = "#1d2630"; g.fillRect(0.14, -0.07, 0.08, 0.14);
    const cols = ["#3b5f8f", "#8f3b3b", "#4a4f57", "#3d7a55"];
    for (let k = 0; k < 3; k++) { g.fillStyle = "#6f757b"; g.fillRect(-0.28 - k * 0.3, -0.1, 0.26, 0.2); g.fillStyle = cols[k]; g.fillRect(-0.26 - k * 0.3, -0.08, 0.1, 0.16); g.fillStyle = cols[(k + 2) % 4]; g.fillRect(-0.15 - k * 0.3, -0.08, 0.1, 0.16); }
  } else if (kind === 2) { // pushback tug
    g.fillStyle = sh; g.fillRect(-0.22, -0.1, 0.5, 0.3);
    g.fillStyle = "#f4c21f"; g.beginPath(); g.roundRect(-0.26, -0.16, 0.5, 0.32, 0.05); g.fill();
    g.fillStyle = "#1d2630"; g.fillRect(-0.02, -0.1, 0.1, 0.2);
    g.fillStyle = "#333"; g.fillRect(-0.22, -0.19, 0.12, 0.04); g.fillRect(-0.22, 0.15, 0.12, 0.04); g.fillRect(0.08, -0.19, 0.12, 0.04); g.fillRect(0.08, 0.15, 0.12, 0.04);
  } else if (kind === 3) { // service van
    g.fillStyle = sh; g.fillRect(-0.22, -0.07, 0.5, 0.24);
    g.fillStyle = "#f3f4f1"; g.beginPath(); g.roundRect(-0.26, -0.12, 0.5, 0.24, 0.04); g.fill();
    g.fillStyle = "#2f8f6a"; g.fillRect(-0.26, -0.02, 0.36, 0.05);
    g.fillStyle = "#1d2630"; g.fillRect(0.12, -0.1, 0.08, 0.2);
  } else if (kind === 4) { // stairs
    g.fillStyle = sh; g.fillRect(-0.3, -0.06, 0.66, 0.2);
    g.fillStyle = "#8ea0b2"; g.fillRect(-0.34, -0.1, 0.66, 0.2);
    g.strokeStyle = "#5d6b78"; g.lineWidth = 0.02; g.beginPath(); for (let s = -0.3; s < 0.3; s += 0.07) { g.moveTo(s, -0.1); g.lineTo(s, 0.1); } g.stroke();
  } else { // apron bus
    g.fillStyle = sh; g.fillRect(-0.5, -0.1, 1.1, 0.32);
    g.fillStyle = "#f1f2ee"; g.beginPath(); g.roundRect(-0.55, -0.16, 1.1, 0.32, 0.06); g.fill();
    g.fillStyle = "#28435e"; g.fillRect(-0.5, -0.13, 1.0, 0.06); g.fillRect(-0.5, 0.07, 1.0, 0.06);
    g.fillStyle = "#2f6fc4"; g.fillRect(-0.55, -0.02, 1.1, 0.04);
  }
  if (night > 0.3 && kind !== 4) { g.globalAlpha = night; g.fillStyle = "#fff6c8"; g.fillRect(kind === 5 ? 0.52 : kind === 0 ? 0.38 : 0.24, -0.1, 0.03, 0.05); g.fillRect(kind === 5 ? 0.52 : kind === 0 ? 0.38 : 0.24, 0.05, 0.03, 0.05); g.globalAlpha = 1; }
  g.restore();
}

const HAIR = ["#2a2018", "#4a3424", "#6b4a2b", "#a8843f", "#1c1c1f", "#7d7d80", "#8a3f24"];
function person(g: CanvasRenderingContext2D, x: number, y: number, col: string, z: number, bob: number, seed: number) {
  if (z < 10) { g.fillStyle = col; g.fillRect(x - 0.08, y - 0.08, 0.16, 0.16); return; }
  g.fillStyle = "rgba(0,0,0,0.22)"; g.beginPath(); g.ellipse(x + 0.03, y + 0.045, 0.12, 0.085, 0, 0, TAU); g.fill();
  // shoulders, then the head on top
  g.fillStyle = col; g.beginPath(); g.ellipse(x, y, 0.125, 0.082 + bob * 0.012, 0, 0, TAU); g.fill();
  if (z >= 18) { g.fillStyle = "rgba(0,0,0,0.18)"; g.beginPath(); g.ellipse(x, y + 0.02, 0.125, 0.07, 0, 0, Math.PI); g.fill(); }
  g.fillStyle = HAIR[seed % HAIR.length]; g.beginPath(); g.arc(x, y - 0.005, 0.062, 0, TAU); g.fill();
  if (z >= 30) { g.fillStyle = "#e3bf9c"; g.beginPath(); g.ellipse(x, y - 0.05, 0.035, 0.018, 0, 0, TAU); g.fill(); }
}

export function render(g: CanvasRenderingContext2D, w: World, cam: Cam, dpr: number, o: RenderOpts) {
  const vw = cam.vw, vh = cam.vh, z = cam.z;
  const inf = infra(w), D = derive(w);
  const hour = hourOf(w, o), day = daylight(hour), night = 1 - day;
  const [sx, sy] = sunVec(hour);
  const dim = w.weather === "clear" ? 1 : w.weather === "cloudy" ? 0.55 : 0.3;
  const shA = 0.36 * day * dim;
  const wx0 = cam.x - vw / 2 / z, wy0 = cam.y - vh / 2 / z, wx1 = cam.x + vw / 2 / z, wy1 = cam.y + vh / 2 / z;
  const vis = (x: number, y: number, m: number) => x > wx0 - m && x < wx1 + m && y > wy0 - m && y < wy1 + m;
  const inside = o.overlay !== "" ? z >= 6 : o.inside === "on" ? z >= 7 : o.inside === "off" ? false : z >= 15;
  const pz = z * dpr;

  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
  // the ground covers the map: plain colour only beside it (and under a chunk not drawn yet)
  g.fillStyle = "#3d5a34";
  {
    const mx0 = (0 - cam.x) * z + vw / 2, my0 = (0 - cam.y) * z + vh / 2, mx1 = (W - cam.x) * z + vw / 2, my1 = (H - cam.y) * z + vh / 2;
    if (mx0 > 0) g.fillRect(0, 0, mx0 + 1, vh);
    if (mx1 < vw) g.fillRect(mx1 - 1, 0, vw - mx1 + 1, vh);
    if (my0 > 0) g.fillRect(0, 0, vw, my0 + 1);
    if (my1 < vh) g.fillRect(0, my1 - 1, vw, vh - my1 + 1);
  }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "low";

  // --- ground ---
  const ri = groundRes(pz, o.quality);
  const budget = { n: o.quality >= 2 ? 99 : 1.4 };
  const c0x = Math.max(0, Math.floor(wx0 / CH)), c1x = Math.min(W / CH - 1, Math.floor(wx1 / CH)), c0y = Math.max(0, Math.floor(wy0 / CH)), c1y = Math.min(H / CH - 1, Math.floor(wy1 / CH));
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    let c = getChunk(w, cx, cy, RES[ri], w.rev, budget);
    for (let k = ri - 1; !c && k >= 0; k--) c = getChunk(w, cx, cy, RES[k], w.rev, k === 0 ? undefined : budget);
    const px = Math.round(((cx * CH - cam.x) * z + vw / 2) * dpr) / dpr, py = Math.round(((cy * CH - cam.y) * z + vh / 2) * dpr) / dpr;
    const px1 = Math.round((((cx + 1) * CH - cam.x) * z + vw / 2) * dpr) / dpr, py1 = Math.round((((cy + 1) * CH - cam.y) * z + vh / 2) * dpr) / dpr;
    if (!c) { g.fillRect(px, py, px1 - px, py1 - py); continue; }
    g.drawImage(c, px, py, px1 - px, py1 - py);
  }
  endFrame();

  // world space from here on
  g.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - cam.x * z) * dpr, (vh / 2 - cam.y * z) * dpr);

  // --- cars on the roads ---
  if (z >= 3.2) {
    const nH = 26;
    for (let k = 0; k < nH; k++) {
      const dir = k % 2 ? 1 : -1, sp = 5 + hash2(k, 3, 9) * 3;
      const quiet = hour < 5 || hour > 22 ? 0.35 : 1;
      if (hash2(k, 8, 9) > quiet) continue;
      const span = W + 12;
      let x = (hash2(k, 4, 9) * span + o.t * sp * dir) % span; if (x < 0) x += span; x -= 6;
      const y = ROAD_Y + (dir > 0 ? 1.5 : 0.5) + (hash2(k, 5, 9) - 0.5) * 0.3;
      if (!vis(x, y, 2)) continue;
      const truck = hash2(k, 6, 9) < 0.18;
      g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x - (truck ? 0.5 : 0.24) + 0.04, y - 0.1 + 0.05, truck ? 1 : 0.48, 0.22);
      g.fillStyle = CAR_COL[Math.floor(hash2(k, 7, 9) * CAR_COL.length)]; g.fillRect(x - (truck ? 0.5 : 0.24), y - 0.11, truck ? 1 : 0.48, 0.22);
      g.fillStyle = "rgba(20,30,40,0.7)"; g.fillRect(x + (dir > 0 ? (truck ? 0.3 : 0.02) : truck ? -0.44 : -0.14), y - 0.09, truck ? 0.14 : 0.12, 0.18);
      if (night > 0.3) { g.fillStyle = "#fff6c8"; g.fillRect(x + dir * (truck ? 0.5 : 0.24) - 0.02, y - 0.1, 0.04, 0.2); g.fillStyle = "#e33"; g.fillRect(x - dir * (truck ? 0.5 : 0.24) - 0.02, y - 0.1, 0.04, 0.2); }
    }
    // cars and buses driving in to the airport and back
    const busy = Math.min(1, 0.25 + w.pax.length / 120) * (hour < 5 ? 0.3 : 1);
    D.routes.forEach((r, ri2) => {
      const len = r.length, n = Math.max(1, Math.round((len / 9) * busy));
      for (let k = 0; k < n; k++) {
        const back = k % 2 === 1, sp = 3.2;
        const total = len + 3;
        let s = (o.t * sp + hash2(ri2, k, 12) * total * 4) % total;
        if (s > len - 1) continue; // parked for a moment
        if (back) s = len - 1 - s;
        const i = Math.floor(s), f = s - i, a = r[i], b = r[Math.min(len - 1, i + 1)];
        const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
        let dx = bx - ax, dy = by - ay; if (back) { dx = -dx; dy = -dy; }
        const x = ax + (bx - ax) * f + 0.5 + -dy * 0.2 * (back ? -1 : 1) * 1, y = ay + (by - ay) * f + 0.5 + dx * 0.2 * (back ? -1 : 1) * 1;
        if (!vis(x, y, 1)) continue;
        const bus = hash2(ri2, k, 13) < 0.12;
        const horiz = dx !== 0 || (dx === 0 && dy === 0);
        const lw = bus ? 0.7 : 0.4, lh = 0.2;
        g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x - (horiz ? lw : lh) / 2 + 0.03, y - (horiz ? lh : lw) / 2 + 0.04, horiz ? lw : lh, horiz ? lh : lw);
        g.fillStyle = bus ? "#e6a21a" : CAR_COL[Math.floor(hash2(ri2, k, 14) * CAR_COL.length)];
        g.fillRect(x - (horiz ? lw : lh) / 2, y - (horiz ? lh : lw) / 2, horiz ? lw : lh, horiz ? lh : lw);
        g.fillStyle = "rgba(20,30,40,0.65)";
        if (horiz) g.fillRect(x - 0.05 + (dx >= 0 ? 0.05 : -0.1), y - 0.08, 0.1, 0.16); else g.fillRect(x - 0.08, y - 0.05 + (dy >= 0 ? 0.05 : -0.1), 0.16, 0.1);
      }
    });
  }

  // --- shadows of buildings ---
  if (shA > 0.02 && z >= 3) {
    g.fillStyle = `rgba(8,14,24,${shA})`;
    g.beginPath();
    const quad = (x: number, y: number, bw: number, bh: number, hgt: number) => {
      const dx = sx * hgt, dy = sy * hgt;
      const x1 = x + bw, y1 = y + bh;
      if (dx >= 0) { g.moveTo(x, y); g.lineTo(x1, y); g.lineTo(x1 + dx, y + dy); g.lineTo(x1 + dx, y1 + dy); g.lineTo(x + dx, y1 + dy); g.lineTo(x, y1); }
      else { g.moveTo(x1, y); g.lineTo(x, y); g.lineTo(x + dx, y + dy); g.lineTo(x + dx, y1 + dy); g.lineTo(x1 + dx, y1 + dy); g.lineTo(x1, y1); }
      g.closePath();
    };
    for (const b of w.b.values()) { const d = BDEF[b.type]; if (d.height > 0 && vis(b.x + b.w / 2, b.y + b.h / 2, 12)) quad(b.x, b.y, b.w, b.h, inside && d.floor ? 0.12 : d.height); }
    if (!inside) for (const i of D.corridors) { const x = i % W, y = (i / W) | 0; if (vis(x, y, 3)) quad(x, y, 1, 1, 0.7); }
    g.fill("nonzero");
  }

  // --- corridors ---
  if (z >= 2.5) for (const i of D.corridors) {
    const x = i % W, y = (i / W) | 0;
    if (!vis(x, y, 1)) continue;
    if (inside) floorTile(g, x, y);
    else {
      const f = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < W && yy < H && w.surf[yy * W + xx] === S_FLOOR;
      roofTile(g, x, y, f(x, y - 1), f(x + 1, y), f(x, y + 1), f(x - 1, y));
    }
  }
  if (inside) { // walls around the terminal floor
    g.strokeStyle = "#5d6670"; g.lineWidth = 0.09; g.lineCap = "butt"; g.beginPath();
    const X0 = Math.max(0, Math.floor(wx0)), X1 = Math.min(W - 1, Math.ceil(wx1)), Y0 = Math.max(0, Math.floor(wy0)), Y1 = Math.min(H - 1, Math.ceil(wy1));
    const doors = new Set<number>(); for (const d of inf.doors) doors.add(d.floor);
    const gates = new Set<number>(); for (const st of inf.stands.values()) if (st.gate >= 0) gates.add(st.gate);
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      const i = y * W + x;
      if (w.surf[i] !== S_FLOOR) continue;
      const open = doors.has(i) || gates.has(i);
      const f = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < W && yy < H && w.surf[yy * W + xx] === S_FLOOR;
      const seg = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
        const s = w.surf[Math.max(0, Math.min(H - 1, ny)) * W + Math.max(0, Math.min(W - 1, nx))];
        if (open && (s === S_ROAD || s === S_STAND || s === S_APRON || s === S_TAXI)) { // a doorway
          g.moveTo(ax, ay); g.lineTo(ax + (bx - ax) * 0.2, ay + (by - ay) * 0.2); g.moveTo(bx, by); g.lineTo(bx + (ax - bx) * 0.2, by + (ay - by) * 0.2);
        } else { g.moveTo(ax, ay); g.lineTo(bx, by); }
      };
      if (!f(x, y - 1)) seg(x, y, x + 1, y, x, y - 1);
      if (!f(x, y + 1)) seg(x, y + 1, x + 1, y + 1, x, y + 1);
      if (!f(x - 1, y)) seg(x, y, x, y + 1, x - 1, y);
      if (!f(x + 1, y)) seg(x + 1, y, x + 1, y + 1, x + 1, y);
    }
    g.stroke();
  }

  // --- buildings ---
  let bres = 8; for (const r of [16, 32, 64]) if (pz * 0.75 > bres) bres = r;
  for (const b of w.b.values()) {
    const d = BDEF[b.type];
    if (d.tool === "runway" || d.stand !== undefined) continue;
    if (!vis(b.x + b.w / 2, b.y + b.h / 2, Math.max(b.w, b.h))) continue;
    const spr = buildingSprite(b, bres, inside);
    g.drawImage(spr, b.x - SPRITE_MARGIN, b.y - SPRITE_MARGIN, b.w + SPRITE_MARGIN * 2, b.h + SPRITE_MARGIN * 2);
    if (b.type === "tower") { // the cab stands tall: lean it away from the sun a little
      const a = o.t * 1.6;
      g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 0.04; g.beginPath(); g.moveTo(b.x + 1, b.y + 1); g.lineTo(b.x + 1 + Math.cos(a) * 0.32, b.y + 1 + Math.sin(a) * 0.32); g.stroke();
    }
    if (b.type === "ils") { const a = o.t * 0.9; g.save(); g.translate(b.x + 1, b.y + 1); g.rotate(a); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(-0.62, -0.02, 1.3, 0.16); g.fillStyle = "#f2f3f4"; g.fillRect(-0.65, -0.08, 1.3, 0.16); g.fillStyle = "#c33"; g.fillRect(-0.65, -0.08, 0.16, 0.16); g.fillRect(0.49, -0.08, 0.16, 0.16); g.restore(); }
  }

  // --- overlays that colour buildings ---
  if (o.overlay === "queue" || o.overlay === "mood") {
    g.fillStyle = "rgba(10,16,26,0.35)"; g.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
  }
  if (o.overlay === "queue") {
    for (const b of w.b.values()) {
      const d = BDEF[b.type]; if (!d.floor) continue;
      const sv = servers(b);
      let r = -1, n = 0;
      if (sv > 0) { n = (b.q?.length ?? 0) + (b.serving?.length ?? 0); r = n / (sv * 5); }
      else if (d.seats) { n = b.inside ?? 0; r = n / Math.max(1, d.seats * b.level * 0.25); }
      if (r < 0) continue;
      const k = Math.min(1, r);
      g.fillStyle = `hsla(${120 - k * 120},85%,48%,0.55)`; g.fillRect(b.x, b.y, b.w, b.h);
      g.fillStyle = "#fff"; g.font = "700 0.7px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), b.x + b.w / 2, b.y + b.h / 2);
    }
  }
  if (o.overlay === "paths") {
    if (!heat) heat = new Float32Array(W * H);
    for (const p of w.pax) { const i = Math.floor(p.y) * W + Math.floor(p.x); if (i >= 0 && i < W * H) heat[i] += o.dt * 2 * (w.pax.length > 300 ? 0.5 : 1); }
    g.fillStyle = "rgba(10,16,26,0.45)"; g.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
    const X0 = Math.max(0, Math.floor(wx0)), X1 = Math.min(W - 1, Math.ceil(wx1)), Y0 = Math.max(0, Math.floor(wy0)), Y1 = Math.min(H - 1, Math.ceil(wy1));
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      const i = y * W + x; let v = heat[i]; if (v <= 0.02) continue;
      v *= 1 - o.dt * 0.08; heat[i] = v;
      const k = Math.min(1, v / 6);
      g.fillStyle = `hsla(${210 - k * 210},90%,${45 + k * 10}%,${0.35 + k * 0.45})`; g.fillRect(x, y, 1.02, 1.02);
    }
  }

  // --- jet bridges and things around parked planes ---
  const parkedAt = new Map<number, Plane>();
  for (const p of w.planes) if (p.stand && (p.state === "parked" || p.state === "pushback")) parkedAt.set(p.stand, p);
  if (z >= 4) for (const [id, st] of inf.stands) {
    const b = w.b.get(id); if (!b || !vis(st.cx, st.cy, 8)) continue;
    const [nx, ny] = NOSE[b.rot & 3], lx = ny, ly = -nx; // nose direction and the plane's left side
    const p = parkedAt.get(id);
    const docked = !!p && p.state === "parked";
    if (st.bridge) {
      let e = bridgeExt.get(id) ?? 0;
      e += ((docked ? 1 : 0) - e) * Math.min(1, o.dt * 1.8); bridgeExt.set(id, e);
      const gx = (st.gate % W) + 0.5 - nx * 0.5, gy = ((st.gate / W) | 0) + 0.5 - ny * 0.5;
      const pd = PLANES[p ? p.cls : Math.min(5, st.size + 2)];
      const fw = pd.len * 0.1;
      const doorX = st.cx + nx * pd.len * 0.3 + lx * (fw / 2 + 0.1), doorY = st.cy + ny * pd.len * 0.3 + ly * (fw / 2 + 0.1);
      const restX = gx - nx * 1.3 + lx * 0.9, restY = gy - ny * 1.3 + ly * 0.9;
      const ex = restX + (doorX - restX) * e, ey = restY + (doorY - restY) * e;
      if (shA > 0.02) { g.strokeStyle = `rgba(8,14,24,${shA})`; g.lineWidth = 0.34; g.beginPath(); g.moveTo(gx + sx * 0.4, gy + sy * 0.4); g.lineTo(ex + sx * 0.4, ey + sy * 0.4); g.stroke(); }
      g.lineCap = "butt";
      g.strokeStyle = "#6f757b"; g.lineWidth = 0.4; g.beginPath(); g.moveTo(gx, gy); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = "#e4e7ea"; g.lineWidth = 0.3; g.beginPath(); g.moveTo(gx, gy); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = "rgba(110,160,190,0.9)"; g.lineWidth = 0.08; g.setLineDash([0.22, 0.12]); g.beginPath(); g.moveTo(gx, gy); g.lineTo(ex, ey); g.stroke(); g.setLineDash([]);
      g.fillStyle = "#8d9399"; g.beginPath(); g.arc(gx, gy, 0.27, 0, TAU); g.fill(); g.fillStyle = "#dfe2e5"; g.beginPath(); g.arc(gx, gy, 0.2, 0, TAU); g.fill();
      g.fillStyle = "#565c63"; g.beginPath(); g.arc(ex, ey, 0.24, 0, TAU); g.fill(); g.fillStyle = "#c9cdd1"; g.beginPath(); g.arc(ex, ey, 0.17, 0, TAU); g.fill();
    }
    if (p && z >= 6) {
      const pd = PLANES[p.cls], fw = pd.len * 0.1, rx = -lx, ry = -ly, size = b.w;
      const homeX = st.cx + rx * (size / 2 - 0.5) - nx * (size / 2 - 0.4), homeY = st.cy + ry * (size / 2 - 0.5) - ny * (size / 2 - 0.4);
      const go = (prog: number, tx: number, ty: number, kind: number, face: number) => {
        if (prog <= 0 || prog >= 1) return;
        const k = Math.min(1, prog * 7, (1 - prog) * 9), s = k * k * (3 - 2 * k);
        const x = homeX + (tx - homeX) * s, y = homeY + (ty - homeY) * s;
        vehicle(g, x, y, s >= 0.999 ? face : Math.atan2(ty - homeY, tx - homeX) + (prog > 0.5 ? Math.PI : 0), kind, night);
      };
      const hd = Math.atan2(ny, nx);
      if (docked) {
        go(p.svc.fuel, st.cx + rx * pd.span * 0.3 + nx * pd.len * 0.12, st.cy + ry * pd.span * 0.3 + ny * pd.len * 0.12, 0, hd);
        go(p.svc.bags, st.cx + rx * (fw + 0.5) - nx * pd.len * 0.22, st.cy + ry * (fw + 0.5) - ny * pd.len * 0.22, 1, hd);
        if (p.cls >= 2) go(p.svc.clean, st.cx + lx * (fw + 0.45) - nx * pd.len * 0.3, st.cy + ly * (fw + 0.45) - ny * pd.len * 0.3, 3, hd + Math.PI / 2);
        if (!st.bridge && p.cls >= 1 && !p.cargo) vehicle(g, st.cx + nx * pd.len * 0.28 + lx * (fw / 2 + 0.36), st.cy + ny * pd.len * 0.28 + ly * (fw / 2 + 0.36), hd + Math.PI / 2, 4, 0);
        if (p.cls >= 2 && p.svc.board > 0.35) vehicle(g, st.cx + nx * (pd.len / 2 + 0.42), st.cy + ny * (pd.len / 2 + 0.42), hd + Math.PI, 2, night);
      }
    }
  }
  // planes that slip past each other step to their right, so they are not drawn on top of each other
  const moved: [Plane, number, number][] = [];
  for (const p of w.planes) {
    let v = sidestep.get(p.id) ?? 0;
    const want = p.ghost > 0 && p.alt <= 0 && (p.state === "taxiIn" || p.state === "taxiOut") ? 1 : 0;
    if (!v && !want) continue;
    v += (want - v) * Math.min(1, o.dt * 2.6);
    if (v < 0.01 && !want) { sidestep.delete(p.id); continue; }
    sidestep.set(p.id, v);
    const d = v * Math.min(1.5, PLANES[p.cls].span * 0.36);
    moved.push([p, p.x, p.y]);
    p.x += -Math.sin(p.hdg) * d; p.y += Math.cos(p.hdg) * d;
  }
  if (sidestep.size > 300) sidestep.clear();
  // a tug pushes the plane back
  if (z >= 6) for (const p of w.planes) if (p.state === "pushback" && p.cls >= 2 && vis(p.x, p.y, 4)) {
    const pd = PLANES[p.cls]; vehicle(g, p.x + Math.cos(p.hdg) * (pd.len / 2 + 0.42), p.y + Math.sin(p.hdg) * (pd.len / 2 + 0.42), p.hdg + Math.PI, 2, night);
  }

  // --- people ---
  if (z >= 5.5) {
    const moodCol = o.overlay === "mood";
    for (const p of w.pax) {
      if (!vis(p.x, p.y, 1)) continue;
      const ti = Math.floor(p.y) * W + Math.floor(p.x);
      const onFloor = w.surf[ti] === S_FLOOR;
      if (onFloor && !inside) continue;
      const col = moodCol ? `hsl(${Math.max(0, Math.min(120, p.mood * 1.2))},80%,50%)` : PAX_COL[p.col % PAX_COL.length];
      const n = z >= 11 ? Math.min(3, p.n) : 1;
      const walking = p.stage.startsWith("to") || p.stage === "board" || p.stage === "deplane" || p.stage === "enter" || p.stage === "leave";
      const bob = walking ? Math.sin(o.t * 9 + p.id) : 0;
      for (let k = 0; k < n; k++) person(g, p.x + (k ? (hash2(p.id, k, 3) - 0.5) * 0.4 : 0), p.y + (k ? (hash2(p.id, k, 4) - 0.5) * 0.4 : 0), col, moodCol ? Math.max(z, 11) : z, bob, p.id * 3 + k);
    }
  }

  // --- planes ---
  const planes = w.planes.filter((p) => p.state !== "gone").sort((a, b) => a.alt - b.alt);
  const drawPlane = (p: Plane) => {
    const pd = PLANES[p.cls];
    if (!vis(p.x, p.y, pd.len + p.alt * 3 + 3)) return;
    const s = planeSprite(p.cls, p.airline, p.cargo);
    const sz = (s.size / s.ppt) * (1 + p.alt * 0.03);
    const banking = p.state === "hold" || p.state === "goaround";
    if (shA > 0.02) {
      const k = 0.18 + p.alt * 0.85;
      g.save(); g.translate(p.x + sx * k, p.y + sy * k); g.rotate(p.hdg);
      g.globalAlpha = Math.max(0.15, (shA / 0.36) * (1 - p.alt * 0.045));
      const ss = sz * (1 + p.alt * 0.012);
      g.drawImage(s.sh, -ss / 2, -ss / 2, ss, ss); g.restore(); g.globalAlpha = 1;
    } else if (p.alt < 0.5) {
      g.save(); g.translate(p.x + 0.05, p.y + 0.08); g.rotate(p.hdg); g.globalAlpha = 0.35; g.drawImage(s.sh, -sz / 2, -sz / 2, sz, sz); g.restore(); g.globalAlpha = 1;
    }
    g.save(); g.translate(p.x, p.y); g.rotate(p.hdg);
    if (banking) g.scale(1, 0.9);
    g.drawImage(s.c, -sz / 2, -sz / 2, sz, sz);
    // propellers
    if (!pd.jet && p.state !== "parked") {
      g.fillStyle = "rgba(230,235,240,0.35)";
      for (const [ex, ey] of s.engines) { const fx2 = p.cls === 0 ? ex : ex + pd.len * 0.16 * 0.98; g.beginPath(); g.ellipse(fx2, ey, 0.05, p.cls === 0 ? 0.36 : 0.42, 0, 0, TAU); g.fill(); }
    }
    g.restore();
    if (p.id === o.selPlane) { g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = 2.2 / z; g.setLineDash([6 / z, 4 / z]); g.beginPath(); g.arc(p.x, p.y, pd.len * 0.62 + 0.3, 0, TAU); g.stroke(); g.setLineDash([]); }
  };
  for (const p of planes) if (p.alt < 0.3) drawPlane(p);
  // touchdown smoke and spray
  for (const p of planes) {
    if (p.vis && p.vis.smoke > 0.9 && !smoked.has(p.id)) {
      smoked.add(p.id);
      for (let k = 0; k < 14; k++) puffs.push({ x: p.x - Math.cos(p.hdg) * 0.3 + (Math.random() - 0.5) * 0.4, y: p.y - Math.sin(p.hdg) * 0.3 + (Math.random() - 0.5) * 0.8, vx: Math.cos(p.hdg) * (1 + Math.random() * 2), vy: Math.sin(p.hdg) * (1 + Math.random() * 2) + (Math.random() - 0.5), life: 0, max: 0.9 + Math.random() * 0.9, r: 0.25 + Math.random() * 0.3, c: "225,228,232" });
    }
    if (w.wet > 0.3 && (p.state === "landing" || p.state === "takeoff") && p.alt < 0.1 && p.speed > 5 && Math.random() < o.dt * 30) puffs.push({ x: p.x - Math.cos(p.hdg) * 0.8, y: p.y - Math.sin(p.hdg) * 0.8 + (Math.random() - 0.5) * 0.6, vx: Math.cos(p.hdg) * 2, vy: Math.sin(p.hdg) * 2, life: 0, max: 0.7, r: 0.35, c: "200,215,230" });
  }
  if (smoked.size > 200) smoked.clear();
  for (let i = puffs.length - 1; i >= 0; i--) {
    const q = puffs[i]; q.life += o.dt; if (q.life > q.max) { puffs.splice(i, 1); continue; }
    q.x += q.vx * o.dt; q.y += q.vy * o.dt; q.vx *= 1 - o.dt * 2; q.vy *= 1 - o.dt * 2;
    const k = q.life / q.max;
    g.fillStyle = `rgba(${q.c},${0.5 * (1 - k)})`; g.beginPath(); g.arc(q.x, q.y, q.r * (0.6 + k * 1.6), 0, TAU); g.fill();
  }
  if (puffs.length > 300) puffs.splice(0, puffs.length - 300);

  // --- shadows of clouds ---
  const clouds = w.weather === "clear" ? 4 : w.weather === "cloudy" ? 9 : w.weather === "fog" ? 0 : 12;
  if (day > 0.15 && clouds && o.quality > 0) {
    const sb = softBlob(), alpha = (w.weather === "clear" ? 0.2 : 0.34) * day;
    // the clouds in view, and how many screens of blending they would take one by one
    let n = 0, cover = 0;
    for (let k = 0; k < clouds; k++) {
      const span = W + 120, sp = 1.1 + hash2(k, 1, 21) * 0.8;
      let x = (hash2(k, 2, 21) * span + o.t * sp * (w.wind >= 0 ? 1 : -1)) % span; if (x < 0) x += span; x -= 60;
      const y = hash2(k, 3, 21) * (H + 20) - 10, s = 34 + hash2(k, 4, 21) * 36;
      if (x + s < wx0 || x - s > wx1 || y + s * 0.7 < wy0 || y - s * 0.7 > wy1) continue;
      cloudAt[n * 3] = x; cloudAt[n * 3 + 1] = y; cloudAt[n * 3 + 2] = s; n++;
      cover += (Math.min(wx1, x + s) - Math.max(wx0, x - s)) * (Math.min(wy1, y + s * 0.7) - Math.max(wy0, y - s * 0.7));
    }
    if (cover > 1.5 * (wx1 - wx0) * (wy1 - wy0)) { // many: through the small layer, laid over the screen once
      const l = softLayer("cloud", vw, vh);
      l.g.setTransform(z / SOFT, 0, 0, z / SOFT, (vw / 2 - cam.x * z) / SOFT, (vh / 2 - cam.y * z) / SOFT);
      l.g.globalAlpha = alpha;
      for (let i = 0; i < n; i++) { const x = cloudAt[i * 3], y = cloudAt[i * 3 + 1], s = cloudAt[i * 3 + 2]; l.g.drawImage(sb, x - s, y - s * 0.7, s * 2, s * 1.4); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.drawImage(l.c, 0, 0, l.c.width * SOFT, l.c.height * SOFT);
      g.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - cam.x * z) * dpr, (vh / 2 - cam.y * z) * dpr);
    } else if (n) { // a few: straight onto the picture
      g.globalAlpha = alpha;
      for (let i = 0; i < n; i++) { const x = cloudAt[i * 3], y = cloudAt[i * 3 + 1], s = cloudAt[i * 3 + 2]; g.drawImage(sb, x - s, y - s * 0.7, s * 2, s * 1.4); }
      g.globalAlpha = 1;
    }
  }

  // planes in the air fly above the clouds' shadows
  for (const p of planes) if (p.alt >= 0.3) drawPlane(p);

  // --- wet ground, then the colour of the hour ---
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  // wet ground and a grey sky: one fill that blends both colours, as the two fills one over the other would
  {
    const a1 = w.wet > 0.02 ? 0.2 * w.wet : 0;
    const a2 = w.weather !== "clear" ? (w.weather === "cloudy" ? 0.1 : w.weather === "fog" ? 0.12 : 0.22) * day : 0;
    const A = 1 - (1 - a1) * (1 - a2);
    if (A > 0.001) {
      const k1 = (a1 * (1 - a2)) / A, k2 = a2 / A;
      g.fillStyle = `rgba(${Math.round(22 * k1 + 60 * k2)},${Math.round(34 * k1 + 70 * k2)},${Math.round(52 * k1 + 84 * k2)},${A})`; g.fillRect(0, 0, vw, vh);
    }
  }
  // golden hour and the colour of the night: one multiply with both colours
  {
    let mr = 255, mg = 255, mb = 255;
    const golden = day * Math.max(Math.max(0, Math.min(1, (hour - 16.4) / 2.4)), Math.max(0, Math.min(1, (8.4 - hour) / 2.2)) * 0.55);
    if (golden > 0.02 && w.weather !== "fog") { mg = Math.round(255 - 24 * golden); mb = Math.round(255 - 66 * golden); }
    if (night > 0.01 || day < 0.999) {
      const warm = Math.sin(Math.PI * day) ** 1.5; // strongest at dawn and dusk
      const r = Math.round(46 + 209 * day + 38 * warm * (1 - day)), gg = Math.round(58 + 197 * day - 22 * warm * day), bl = Math.round(112 + 143 * day - 62 * warm * day);
      mr = (mr * Math.min(255, r)) / 255; mg = (mg * Math.min(255, gg)) / 255; mb = (mb * Math.min(255, bl)) / 255;
    }
    if (mr < 254.5 || mg < 254.5 || mb < 254.5) {
      g.globalCompositeOperation = "multiply";
      g.fillStyle = `rgb(${Math.round(mr)},${Math.round(mg)},${Math.round(mb)})`; g.fillRect(0, 0, vw, vh);
      g.globalCompositeOperation = "source-over";
    }
  }

  // --- lights ---
  g.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - cam.x * z) * dpr, (vh / 2 - cam.y * z) * dpr);
  const lit = Math.max(night, w.weather === "fog" || w.weather === "storm" ? 0.75 : w.weather === "rain" || w.weather === "snow" ? 0.45 : 0);
  if (lit > 0.03) {
    g.globalCompositeOperation = "lighter";
    const wetK = 1 + w.wet * 0.5;
    const GL = [glow("rgba(255,250,235,1)"), glow("rgba(90,255,140,1)"), glow("rgba(255,70,60,1)"), glow("rgba(70,130,255,1)"), glow("rgba(255,205,130,1)"), glow("rgba(255,190,70,1)"), glow("rgba(255,250,235,1)")];
    const SZ = [0.75, 0.6, 0.6, 0.42, 1.5, 0.7, 0.42];
    // big soft pools of light first
    g.globalAlpha = 0.5 * lit;
    const warmG = GL[4];
    for (const f of D.floods) if (vis(f.x, f.y, f.r * 2)) g.drawImage(warmG, f.x - f.r * 1.5, f.y - f.r * 1.5, f.r * 3, f.r * 3);
    for (const b of w.b.values()) {
      const d = BDEF[b.type];
      if (!(d.floor || b.type === "hangar" || b.type === "cargo" || b.type === "fire" || b.type === "carpark" || b.type === "fuel" || b.type === "rail" || b.type === "busstop")) continue;
      if (!vis(b.x + b.w / 2, b.y + b.h / 2, 8)) continue;
      const r = Math.max(b.w, b.h) * 0.95;
      g.globalAlpha = (d.floor ? 0.55 : 0.4) * lit;
      g.drawImage(warmG, b.x + b.w / 2 - r, b.y + b.h / 2 - r, r * 2, r * 2);
      if (d.floor && z >= 5 && !inside) { // lit windows along the walls
        g.globalAlpha = 0.9 * lit;
        for (let x = b.x + 0.5; x < b.x + b.w; x += 1) { g.drawImage(warmG, x - 0.3, b.y - 0.3, 0.6, 0.6); g.drawImage(warmG, x - 0.3, b.y + b.h - 0.3, 0.6, 0.6); }
        for (let y = b.y + 0.5; y < b.y + b.h; y += 1) { g.drawImage(warmG, b.x - 0.3, y - 0.3, 0.6, 0.6); g.drawImage(warmG, b.x + b.w - 0.3, y - 0.3, 0.6, 0.6); }
      }
    }
    if (z >= 4) { g.globalAlpha = 0.5 * lit; for (const i of D.corridors) { const x = i % W, y = (i / W) | 0; if (vis(x, y, 1) && (x + y) % 2 === 0) g.drawImage(warmG, x - 0.4, y - 0.4, 1.8, 1.8); } }
    g.globalAlpha = lit;
    const small = z < 4.5;
    for (const l of D.lights) {
      if (l.k === 3 && small) continue;
      if (!vis(l.x, l.y, 1)) continue;
      const s = SZ[l.k] * wetK * (z < 6 ? 1.6 : 1);
      g.drawImage(GL[l.k], l.x - s / 2, l.y - s / 2, s, s);
    }
    g.globalAlpha = 0.75 * lit;
    for (const l of D.town) if (vis(l.x, l.y, 1)) g.drawImage(warmG, l.x - 0.45, l.y - 0.45, 0.9, 0.9);
    // the tower's beacon sweeps round
    for (const b of w.b.values()) if (b.type === "tower" && vis(b.x, b.y, 14)) {
      const a = o.t * 1.6, cx = b.x + 1, cy = b.y + 1;
      for (const [off, col] of [[0, "rgba(255,255,240,"], [Math.PI, "rgba(120,255,160,"]] as [number, string][]) {
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 11);
        gr.addColorStop(0, col + 0.5 * lit + ")"); gr.addColorStop(1, col + "0)");
        g.fillStyle = gr; g.globalAlpha = 1; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 11, a + off - 0.09, a + off + 0.09); g.closePath(); g.fill();
      }
      g.globalAlpha = lit; g.drawImage(GL[0], cx - 0.6, cy - 0.6, 1.2, 1.2);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }
  // aircraft lights show by day too, only fainter
  g.globalCompositeOperation = "lighter";
  {
    const red = glow("rgba(255,60,50,1)"), green = glow("rgba(70,255,120,1)"), white = glow("rgba(255,255,255,1)");
    const base = 0.35 + 0.65 * Math.max(night, lit);
    for (const p of planes) {
      const pd = PLANES[p.cls];
      if (!vis(p.x, p.y, pd.len + 6)) continue;
      const s = planeSprite(p.cls, p.airline, p.cargo);
      const cs = Math.cos(p.hdg), sn = Math.sin(p.hdg), k = 1 + p.alt * 0.03;
      const at = (lx2: number, ly2: number): [number, number] => [p.x + (lx2 * cs - ly2 * sn) * k, p.y + (lx2 * sn + ly2 * cs) * k];
      const moving = p.state !== "parked";
      const ls = Math.max(0.5, 5 / z) * (0.8 + base * 0.6);
      g.globalAlpha = base;
      for (const tp of s.tips) { const [x, y] = at(tp[0], tp[1]); g.drawImage(tp[1] < 0 ? red : green, x - ls / 2, y - ls / 2, ls, ls); }
      if (moving) {
        const ph = (o.t * 1.1 + p.id * 0.37) % 1;
        if (ph < 0.07 || (ph > 0.14 && ph < 0.2)) for (const tp of s.tips) { const [x, y] = at(tp[0], tp[1]); g.drawImage(white, x - ls, y - ls, ls * 2, ls * 2); }
        if ((o.t * 0.9 + p.id * 0.21) % 1 < 0.12) { const [x, y] = at(0, 0); g.drawImage(red, x - ls, y - ls, ls * 2, ls * 2); }
      }
      const beam = p.state === "approach" || p.state === "landing" || p.state === "takeoff" || p.state === "lineup" || p.state === "climb" || p.state === "goaround" || p.state === "hold";
      if (beam || p.state === "taxiIn" || p.state === "taxiOut") {
        const [x, y] = at(pd.len * 0.42, 0);
        g.globalAlpha = base; g.drawImage(white, x - ls * 0.9, y - ls * 0.9, ls * 1.8, ls * 1.8);
        if (lit > 0.2) {
          const reach = beam ? 9 : 3.5;
          const gr = g.createRadialGradient(x, y, 0, x, y, reach);
          gr.addColorStop(0, `rgba(255,250,225,${0.5 * lit})`); gr.addColorStop(1, "rgba(255,250,225,0)");
          g.fillStyle = gr; g.globalAlpha = 1; g.beginPath(); g.moveTo(x, y); g.arc(x, y, reach, p.hdg - 0.2, p.hdg + 0.2); g.closePath(); g.fill();
        }
      }
    }
    g.globalAlpha = 1;
  }
  g.globalCompositeOperation = "source-over";

  // --- weather in front of the lens ---
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const wt = w.weather;
  if (wt === "fog") {
    const l = softLayer("fog", vw, vh), lg = l.g;
    lg.fillStyle = "rgba(214,220,226,0.42)"; lg.fillRect(0, 0, l.c.width, l.c.height);
    lg.setTransform(1 / SOFT, 0, 0, 1 / SOFT, 0, 0);
    const fs = fogSprite();
    for (let k = 0; k < 10; k++) {
      const s = Math.max(vw, vh) * (0.5 + hash2(k, 1, 31) * 0.5);
      const x = (hash2(k, 2, 31) * (vw + s) + o.t * (8 + hash2(k, 3, 31) * 10)) % (vw + s) - s / 2;
      const y = hash2(k, 4, 31) * vh;
      lg.drawImage(fs, x - s / 2, y - s / 3, s, s * 0.66);
    }
    g.drawImage(l.c, 0, 0, l.c.width * SOFT, l.c.height * SOFT);
  }
  if ((wt === "rain" || wt === "storm") && o.quality >= 0) {
    const n = Math.round(((vw * vh) / 5200) * (wt === "storm" ? 1.7 : 1) * (o.quality < 1 ? 0.5 : 1));
    g.strokeStyle = "rgba(200,215,235,0.42)"; g.lineWidth = 1; g.beginPath();
    const slant = (w.wind >= 0 ? 1 : -1) * (wt === "storm" ? 0.45 : 0.22);
    for (let k = 0; k < n; k++) {
      const sp = 900 + hash2(k, 1, 41) * 500, len = 10 + hash2(k, 2, 41) * 12;
      const y = ((hash2(k, 3, 41) * (vh + 40) + o.t * sp) % (vh + 40)) - 20;
      let x = (hash2(k, 4, 41) * (vw + 200) + y * slant) % (vw + 200); if (x < 0) x += vw + 200; x -= 100;
      g.moveTo(x, y); g.lineTo(x - slant * len, y - len);
    }
    g.stroke();
    if (wt === "storm") {
      if (flash <= 0 && Math.random() < o.dt / 7) { flash = 1; fx.thunder++; }
      if (flash > 0) { const a = flash > 0.8 ? 0.55 : flash > 0.6 ? 0.1 : flash > 0.45 ? 0.4 : 0.15 * flash; g.fillStyle = `rgba(235,240,255,${fx.calm ? Math.min(a, 0.08) : a})`; g.fillRect(0, 0, vw, vh); flash -= o.dt * 2.2; }
    }
  } else flash = 0;
  if (wt === "snow") {
    const n = Math.round(((vw * vh) / 4200) * (o.quality < 1 ? 0.5 : 1));
    g.fillStyle = "rgba(255,255,255,0.85)";
    for (let k = 0; k < n; k++) {
      const sp = 60 + hash2(k, 1, 51) * 70;
      const y = ((hash2(k, 3, 51) * (vh + 20) + o.t * sp) % (vh + 20)) - 10;
      let x = (hash2(k, 4, 51) * vw + Math.sin(o.t * 0.8 + k) * 14 + o.t * 14 * (w.wind >= 0 ? 1 : -1)) % vw; if (x < 0) x += vw;
      const r = 1 + hash2(k, 5, 51) * 1.6;
      g.fillRect(x, y, r, r);
    }
  }

  for (const [p, x, y] of moved) { p.x = x; p.y = y; }

  // --- land for sale, ghosts, selection ---
  g.setTransform(z * dpr, 0, 0, z * dpr, (vw / 2 - cam.x * z) * dpr, (vh / 2 - cam.y * z) * dpr);
  if (o.land) {
    const price = o.money(landPrice(w));
    for (let by = 0; by < BH; by++) for (let bx = 0; bx < BW; bx++) {
      const bi = by * BW + bx, x = bx * BLOCK, y = by * BLOCK;
      if (w.owned[bi]) { g.strokeStyle = "rgba(255,255,255,0.25)"; g.lineWidth = 1.5 / z; g.strokeRect(x, y, BLOCK, BLOCK); continue; }
      if (y >= ROAD_Y - 2) continue;
      const can = canBuyLand(w, bi);
      const hgt = Math.min(BLOCK, ROAD_Y - y);
      g.fillStyle = can ? "rgba(255,255,255,0.16)" : "rgba(10,14,20,0.4)"; g.fillRect(x + 0.15, y + 0.15, BLOCK - 0.3, hgt - 0.3);
      if (can) {
        g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = 2 / z; g.setLineDash([8 / z, 6 / z]); g.strokeRect(x + 0.15, y + 0.15, BLOCK - 0.3, hgt - 0.3); g.setLineDash([]);
        const fs = Math.max(13 / z, Math.min(2.2, 26 / z));
        g.font = `700 ${fs}px Inter, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillStyle = "rgba(0,0,0,0.6)"; g.fillText(price, x + BLOCK / 2 + 0.08, y + hgt / 2 + 0.08);
        g.fillStyle = w.money >= landPrice(w) ? "#fff" : "#ffb4a8"; g.fillText(price, x + BLOCK / 2, y + hgt / 2);
      }
    }
  }
  if (o.sel) {
    const b = w.b.get(o.sel);
    if (b) { const pu = 0.5 + 0.5 * Math.sin(o.t * 5); g.strokeStyle = `rgba(255,255,255,${0.6 + pu * 0.4})`; g.lineWidth = 2.5 / z; g.strokeRect(b.x - 0.08, b.y - 0.08, b.w + 0.16, b.h + 0.16); }
  }
  const gh = o.ghost;
  if (gh) {
    const col = gh.red ? "255,90,70" : gh.ok ? "110,235,140" : "255,90,70";
    if (gh.kind === "tiles" && gh.tiles) {
      g.fillStyle = `rgba(${col},0.42)`;
      for (const i of gh.tiles) g.fillRect(i % W, (i / W) | 0, 1, 1);
    } else if (gh.kind === "box") {
      g.fillStyle = `rgba(${col},0.38)`; g.fillRect(gh.x!, gh.y!, gh.w!, gh.h!);
      g.strokeStyle = `rgba(${col},0.95)`; g.lineWidth = 2 / z; g.strokeRect(gh.x!, gh.y!, gh.w!, gh.h!);
    } else if (gh.kind === "place" && gh.type) {
      const d = BDEF[gh.type];
      const fake: Building = { id: 0, type: gh.type, x: gh.x!, y: gh.y!, w: gh.w!, h: gh.h!, rot: gh.rot ?? 0, level: 1, built: 0 };
      if (d.stand === undefined) { g.globalAlpha = 0.72; g.drawImage(buildingSprite(fake, bres, false), fake.x - SPRITE_MARGIN, fake.y - SPRITE_MARGIN, fake.w + SPRITE_MARGIN * 2, fake.h + SPRITE_MARGIN * 2); g.globalAlpha = 1; }
      g.fillStyle = `rgba(${col},${d.stand === undefined ? 0.2 : 0.34})`; g.fillRect(fake.x, fake.y, fake.w, fake.h);
      g.strokeStyle = `rgba(${col},0.95)`; g.lineWidth = 2 / z; g.strokeRect(fake.x, fake.y, fake.w, fake.h);
      const cx = fake.x + fake.w / 2, cy = fake.y + fake.h / 2;
      if (d.stand !== undefined) {
        // show where the nose points (to the terminal) and where the tail needs a taxiway
        const [nx, ny] = NOSE[fake.rot & 3];
        g.save(); g.translate(cx, cy); g.rotate(Math.atan2(ny, nx));
        const L = fake.w * 0.36;
        g.fillStyle = "rgba(255,255,255,0.92)";
        g.beginPath(); g.moveTo(L, 0); g.lineTo(L * 0.3, -L * 0.42); g.lineTo(L * 0.3, -L * 0.14); g.lineTo(-L, -L * 0.14); g.lineTo(-L, L * 0.14); g.lineTo(L * 0.3, L * 0.14); g.lineTo(L * 0.3, L * 0.42); g.closePath(); g.fill();
        g.restore();
        g.fillStyle = "rgba(255,214,60,0.9)"; g.fillRect(cx - nx * (fake.w / 2 + 0.5) - 0.5, cy - ny * (fake.h / 2 + 0.5) - 0.5, 1, 1);
      } else if (d.rot && d.floor) {
        // the desk side of a hall
        const [nx, ny] = NOSE[fake.rot & 3];
        g.fillStyle = "rgba(255,255,255,0.85)"; g.fillRect(cx + nx * (fake.w / 2 - 0.2) - (ny ? fake.w / 2 - 0.3 : 0.1), cy + ny * (fake.h / 2 - 0.2) - (nx ? fake.h / 2 - 0.3 : 0.1), ny ? fake.w - 0.6 : 0.2, nx ? fake.h - 0.6 : 0.2);
      }
    }
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Which plane is under a map point, if any. */
export function planeAt(w: World, x: number, y: number): Plane | null {
  let best: Plane | null = null, bd = 1e9;
  for (const p of w.planes) { const d = Math.hypot(p.x - x, p.y - y); const r = PLANES[p.cls].len * 0.6 + 0.4; if (d < r && d < bd) { bd = d; best = p; } }
  return best;
}
export const airlineOf = (p: Plane) => AIRLINES[p.airline];
export { S_NONE };
