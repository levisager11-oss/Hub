// The ground: grass, trees, water, town, concrete, runways with their markings, taxi lines and stands.
// Drawn once per chunk into an offscreen canvas and redrawn only when something in it changed.
import { BDEF } from "../sim/defs";
import { W, H, ROAD_Y, S_APRON, S_FLOOR, S_HIGHWAY, S_NONE, S_ROAD, S_RUNWAY, S_STAND, S_TAXI, T_FIELD, T_ROCK, T_TOWN, T_TREES, T_WATER, type Building } from "../sim/types";
import { infra, ownedAt, type World } from "../sim/world";

export const CH = 16;
export const CW = W / CH, CHN = H / CH;

export function hash2(x: number, y: number, s = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

let grassTex: HTMLCanvasElement | null = null, concreteTex: HTMLCanvasElement | null = null, asphaltTex: HTMLCanvasElement | null = null, wildTex: HTMLCanvasElement | null = null;
function noiseTex(size: number, base: [number, number, number], amp: number, speck: number, seed: number, blotch = 0): HTMLCanvasElement {
  const c = makeCanvas(size, size), g = c.getContext("2d")!;
  const img = g.createImageData(size, size);
  // two octaves of tiling value noise plus fine grain
  const grid = (n: number, s: number) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = hash2(i % n, Math.floor(i / n), s); return a; };
  const g1 = grid(8, seed), g2 = grid(32, seed + 1);
  const samp = (a: Float32Array, n: number, x: number, y: number) => {
    const fx = (x / size) * n, fy = (y / size) * n, xi = Math.floor(fx), yi = Math.floor(fy), tx = fx - xi, ty = fy - yi;
    const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
    const p = (i: number, j: number) => a[((j + n) % n) * n + ((i + n) % n)];
    return p(xi, yi) * (1 - u) * (1 - v) + p(xi + 1, yi) * u * (1 - v) + p(xi, yi + 1) * (1 - u) * v + p(xi + 1, yi + 1) * u * v;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = (samp(g1, 8, x, y) - 0.5) * blotch + (samp(g2, 32, x, y) - 0.5) * amp + (hash2(x, y, seed + 2) - 0.5) * speck;
    const i = (y * size + x) * 4;
    img.data[i] = Math.max(0, Math.min(255, base[0] + n * 255));
    img.data[i + 1] = Math.max(0, Math.min(255, base[1] + n * 255));
    img.data[i + 2] = Math.max(0, Math.min(255, base[2] + n * 255 * 0.7));
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
/** Makes the next of the ground's four textures; false once all are there. Start-up calls it between other work. */
export function prepareGround(): boolean {
  if (!grassTex) grassTex = noiseTex(256, [104, 142, 70], 0.1, 0.07, 11, 0.12);
  else if (!wildTex) wildTex = noiseTex(256, [96, 128, 66], 0.14, 0.09, 31, 0.2);
  else if (!concreteTex) concreteTex = noiseTex(256, [176, 176, 170], 0.035, 0.03, 51, 0.05);
  else if (!asphaltTex) asphaltTex = noiseTex(256, [70, 72, 78], 0.045, 0.05, 71, 0.05);
  else return false;
  return true;
}
function textures() {
  if (!asphaltTex) while (prepareGround());
}

interface Chunk { c: HTMLCanvasElement; key: number; res: number; used: number }
const cache = new Map<string, Chunk>();
let frame = 0;

function chunkKey(w: World, cx: number, cy: number, snow: number): number {
  let h = 2166136261 ^ snow;
  const x0 = Math.max(0, cx * CH - 3), y0 = Math.max(0, cy * CH - 3), x1 = Math.min(W, cx * CH + CH + 3), y1 = Math.min(H, cy * CH + CH + 3);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * W + x;
    h = Math.imul(h ^ (w.surf[i] | (w.terrain[i] << 4) | (w.obj[i] << 8)), 16777619);
  }
  for (let by = 0; by < 3; by++) for (let bx = 0; bx < 3; bx++) {
    const x = cx * CH + (bx - 1) * CH, y = cy * CH + (by - 1) * CH;
    h = Math.imul(h ^ (x >= 0 && y >= 0 && x < W && y < H && ownedAt(w, x, y) ? 7 : 3), 16777619);
  }
  // stand numbers and gate lines depend on what is next to them
  const inf = infra(w);
  for (const [id, st] of inf.stands) {
    const b = w.b.get(id)!;
    if (b.x + b.w < cx * CH - 2 || b.y + b.h < cy * CH - 2 || b.x > cx * CH + CH + 2 || b.y > cy * CH + CH + 2) continue;
    h = Math.imul(h ^ (st.entry + 1) ^ ((st.gate + 1) << 3), 16777619);
  }
  return h >>> 0;
}

/** The chunk's picture at about `res` pixels per tile. With a budget, at most that many chunks are painted per frame:
 *  when it is used up, an older picture (or nothing) comes back and the caller tries a coarser one. */
export function getChunk(w: World, cx: number, cy: number, res: number, rev: number, budget?: { n: number }): HTMLCanvasElement | null {
  textures();
  const id = cx + "," + cy + "," + res;
  let ch = cache.get(id) as (Chunk & { rev?: number; snow?: number; w?: World }) | undefined;
  const snow = w.snow > 0.5 ? 1 : 0;
  // the same world unchanged: as it was (another world with the same count of changes is checked by its tiles)
  if (ch && ch.w === w && ch.rev === rev && ch.snow === snow) { ch.used = frame; return ch.c; }
  const key = chunkKey(w, cx, cy, snow);
  if (ch && ch.key === key) { ch.w = w; ch.rev = rev; ch.snow = snow; ch.used = frame; return ch.c; }
  if (budget && budget.n <= 0) { if (ch) { ch.used = frame; return ch.c; } return null; }
  if (budget) budget.n -= res >= 32 ? 1 : 0.34;
  if (!ch) { ch = { c: makeCanvas(CH * res, CH * res), key: -1, res, used: frame }; cache.set(id, ch); pixels += CH * res * CH * res; }
  ch.w = w; ch.rev = rev; ch.snow = snow; ch.used = frame;
  ch.key = key; drawChunk(w, ch.c, cx, cy, res, snow === 1);
  return ch.c;
}
let pixels = 0;
const PIXEL_BUDGET = 22e6;
export function endFrame() {
  frame++;
  if (pixels > PIXEL_BUDGET) {
    const old = [...cache.entries()].filter((e) => e[1].used < frame - 1).sort((a, b) => a[1].used - b[1].used);
    for (const [k, v] of old) { if (pixels <= PIXEL_BUDGET * 0.8) break; pixels -= v.c.width * v.c.height; v.c.width = 0; cache.delete(k); }
  }
}
export function clearGroundCache() { for (const v of cache.values()) v.c.width = 0; cache.clear(); pixels = 0; }

/** Height step of mountain rock, 0..4, from smooth noise. */
const rockStep = (x: number, y: number) => Math.floor(rockShade(x, y) * 5);
function rockShade(x: number, y: number): number {
  const S = 7, gx = Math.floor(x / S), gy = Math.floor(y / S), fx = x / S - gx, fy = y / S - gy;
  const a = hash2(gx, gy, 41), b = hash2(gx + 1, gy, 41), c = hash2(gx, gy + 1, 41), d = hash2(gx + 1, gy + 1, 41);
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const isTaxi = (w: World, x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && w.surf[y * W + x] === S_TAXI;
const surfAt = (w: World, x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? w.surf[y * W + x] : S_NONE);

function drawChunk(w: World, c: HTMLCanvasElement, cx: number, cy: number, res: number, snow: boolean) {
  const g = c.getContext("2d")!;
  const X0 = cx * CH, Y0 = cy * CH;
  g.setTransform(res, 0, 0, res, -X0 * res, -Y0 * res);
  g.imageSmoothingEnabled = true;
  const detail = res >= 14;
  const x0 = Math.max(0, X0 - 3), y0 = Math.max(0, Y0 - 3), x1 = Math.min(W, X0 + CH + 3), y1 = Math.min(H, Y0 + CH + 3);
  const pat = (tex: HTMLCanvasElement, scale: number) => {
    const p = g.createPattern(tex, "repeat")!;
    p.setTransform(new DOMMatrix().scale(scale / 256));
    return p;
  };

  // --- grass ---
  g.fillStyle = pat(wildTex!, 9);
  g.fillRect(X0, Y0, CH, CH);
  // owned land: kept grass with mowing stripes
  for (let by = 0; by < 3; by++) for (let bx = 0; bx < 3; bx++) {
    const ox = X0 + (bx - 1) * CH, oy = Y0 + (by - 1) * CH;
    if (ox < 0 || oy < 0 || ox >= W || oy >= H || !ownedAt(w, ox, oy)) continue;
    g.fillStyle = pat(grassTex!, 8);
    g.fillRect(ox, oy, CH, Math.min(CH, ROAD_Y - oy));
    if (detail) {
      g.fillStyle = "rgba(255,255,220,0.045)";
      for (let s = 0; s < CH; s += 2) g.fillRect(ox, oy + s, CH, Math.min(1, ROAD_Y - oy - s));
    }
  }
  // soft colour variation
  for (let y = Math.floor(Y0 / 4) * 4 - 4; y < Y0 + CH + 4; y += 4) for (let x = Math.floor(X0 / 4) * 4 - 4; x < X0 + CH + 4; x += 4) {
    const r = hash2(x, y, 5);
    const gr = g.createRadialGradient(x + 2, y + 2, 0, x + 2, y + 2, 4.5);
    const col = r < 0.33 ? "190,200,90" : r < 0.66 ? "40,80,30" : "120,160,70";
    gr.addColorStop(0, `rgba(${col},${0.05 + hash2(x, y, 6) * 0.09})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(x - 3, y - 3, 10, 10);
  }
  // land border of the airport: a thin fence line
  if (detail) {
    g.strokeStyle = "rgba(60,60,50,0.35)"; g.lineWidth = 0.06; g.setLineDash([0.25, 0.2]);
    for (let by = 0; by < 3; by++) for (let bx = 0; bx < 3; bx++) {
      const ox = X0 + (bx - 1) * CH, oy = Y0 + (by - 1) * CH;
      if (ox < 0 || oy < 0 || ox >= W || oy >= H || !ownedAt(w, ox, oy)) continue;
      const edge = (dx: number, dy: number) => { const nx = ox + dx * CH, ny = oy + dy * CH; return nx < 0 || ny < 0 || nx >= W || ny >= H || !ownedAt(w, nx, ny); };
      g.beginPath();
      if (edge(-1, 0)) { g.moveTo(ox + 0.1, oy); g.lineTo(ox + 0.1, Math.min(oy + CH, ROAD_Y - 0.3)); }
      if (edge(1, 0)) { g.moveTo(ox + CH - 0.1, oy); g.lineTo(ox + CH - 0.1, Math.min(oy + CH, ROAD_Y - 0.3)); }
      if (edge(0, -1)) { g.moveTo(ox, oy + 0.1); g.lineTo(ox + CH, oy + 0.1); }
      g.stroke();
    }
    g.setLineDash([]);
  }

  // --- fields and town below the highway ---
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const t = w.terrain[y * W + x];
    if (t === T_FIELD) {
      const fx = Math.floor(x / 7), k = hash2(fx, 3, w.seed);
      g.fillStyle = k < 0.3 ? "#b9a55a" : k < 0.55 ? "#8fa850" : k < 0.8 ? "#a3824e" : "#6f9a4c";
      g.fillRect(x, y, 1.02, 1.02);
      if (detail) { g.fillStyle = "rgba(0,0,0,0.07)"; for (let s = 0.1; s < 1; s += 0.25) g.fillRect(x + s, y, 0.07, 1); }
    } else if (t === T_TOWN) {
      g.fillStyle = "#8a9a6a"; g.fillRect(x, y, 1.02, 1.02);
    } else if (t === T_ROCK) {
      // bare rock in terraces: each step lit on its upper left, with a shadow below and to the right
      const L = rockStep(x, y), k = hash2(x, y, 31) * 9;
      const c = 104 + L * 13 + k;
      g.fillStyle = `rgb(${c},${c - 3},${c - 9})`;
      g.fillRect(x, y, 1.02, 1.02);
      if (rockStep(x, y + 1) < L) { g.fillStyle = "rgba(25,25,30,0.32)"; g.fillRect(x, y + 0.62, 1.02, 0.4); }
      if (rockStep(x + 1, y) < L) { g.fillStyle = "rgba(25,25,30,0.24)"; g.fillRect(x + 0.7, y, 0.32, 1.02); }
      if (rockStep(x, y - 1) < L) { g.fillStyle = "rgba(255,255,245,0.16)"; g.fillRect(x, y, 1.02, 0.14); }
      if (rockStep(x - 1, y) < L) { g.fillStyle = "rgba(255,255,245,0.12)"; g.fillRect(x, y, 0.12, 1.02); }
      if (detail && hash2(x, y, 33) < 0.25) { g.fillStyle = "rgba(30,30,35,0.22)"; g.fillRect(x + hash2(x, y, 34) * 0.6, y + hash2(x, y, 35) * 0.8, 0.35, 0.06); }
    }
  }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (w.terrain[y * W + x] !== T_TOWN) continue;
    const r = hash2(x, y, 9);
    if (r < 0.72) {
      const hw = 0.3 + hash2(x, y, 10) * 0.12, hh = 0.24 + hash2(x, y, 11) * 0.1, hx = x + 0.5, hy = y + 0.5;
      g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(hx - hw + 0.1, hy - hh + 0.12, hw * 2, hh * 2);
      const roof = ["#a85a44", "#8f4a3a", "#b0aba0", "#6b6f77", "#b77a54"][Math.floor(hash2(x, y, 12) * 5)];
      g.fillStyle = roof; g.fillRect(hx - hw, hy - hh, hw * 2, hh * 2);
      g.fillStyle = "rgba(255,255,255,0.16)"; g.fillRect(hx - hw, hy - hh, hw * 2, hh);
    } else if (r < 0.9) {
      g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.arc(x + 0.58, y + 0.6, 0.3, 0, 7); g.fill();
      g.fillStyle = "#4f7a3a"; g.beginPath(); g.arc(x + 0.5, y + 0.5, 0.3, 0, 7); g.fill();
    }
  }

  // --- water ---
  const water: [number, number][] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (w.terrain[y * W + x] === T_WATER) water.push([x, y]);
  if (water.length) {
    g.fillStyle = snow ? "#d8dccf" : "#c9bd8a";
    g.beginPath(); for (const [x, y] of water) { g.moveTo(x + 1.45, y + 0.5); g.arc(x + 0.5, y + 0.5, 0.95, 0, 7); } g.fill();
    g.fillStyle = "#3f6f8f";
    g.beginPath(); for (const [x, y] of water) { g.moveTo(x + 1.3, y + 0.5); g.arc(x + 0.5, y + 0.5, 0.8, 0, 7); } g.fill();
    g.fillStyle = "#356684";
    g.beginPath(); for (const [x, y] of water) { g.moveTo(x + 1.05, y + 0.5); g.arc(x + 0.5, y + 0.5, 0.55, 0, 7); } g.fill();
    if (detail) {
      g.strokeStyle = "rgba(255,255,255,0.16)"; g.lineWidth = 0.05;
      for (const [x, y] of water) if (hash2(x, y, 20) < 0.4) { g.beginPath(); g.moveTo(x + 0.2, y + 0.3 + hash2(x, y, 21) * 0.4); g.lineTo(x + 0.75, y + 0.3 + hash2(x, y, 21) * 0.4); g.stroke(); }
    }
  }

  // --- painted and built surfaces ---
  const concrete = pat(concreteTex!, 6), asphalt = pat(asphaltTex!, 6);
  // soft shoulders first, so edges are not razor sharp
  g.fillStyle = "rgba(96,104,74,0.55)";
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const s = w.surf[y * W + x];
    if (s === S_TAXI || s === S_APRON || s === S_RUNWAY || s === S_STAND || s === S_ROAD) g.fillRect(x - 0.14, y - 0.14, 1.28, 1.28);
  }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const s = w.surf[y * W + x];
    if (s === S_APRON || s === S_STAND || s === S_FLOOR) { g.fillStyle = concrete; g.fillRect(x - 0.01, y - 0.01, 1.02, 1.02); }
    else if (s === S_TAXI) { g.fillStyle = asphalt; g.fillRect(x - 0.01, y - 0.01, 1.02, 1.02); g.fillStyle = "rgba(120,122,126,0.28)"; g.fillRect(x - 0.01, y - 0.01, 1.02, 1.02); }
    else if (s === S_ROAD || s === S_HIGHWAY) { g.fillStyle = asphalt; g.fillRect(x - 0.01, y - 0.01, 1.02, 1.02); g.fillStyle = "rgba(20,20,26,0.25)"; g.fillRect(x - 0.01, y - 0.01, 1.02, 1.02); }
    else if (s !== S_NONE && s !== S_RUNWAY) { g.fillStyle = concrete; g.fillRect(x - 0.01, y - 0.01, 1.02, 1.02); g.fillStyle = "rgba(60,60,60,0.12)"; g.fillRect(x, y, 1, 1); }
  }
  if (detail) {
    // concrete panel joints and stains
    g.strokeStyle = "rgba(70,70,66,0.22)"; g.lineWidth = 0.025;
    g.beginPath();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const s = w.surf[y * W + x];
      if (s !== S_APRON && s !== S_STAND) continue;
      g.moveTo(x, y); g.lineTo(x + 1, y); g.moveTo(x, y); g.lineTo(x, y + 1); g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + 1); g.moveTo(x, y + 0.5); g.lineTo(x + 1, y + 0.5);
    }
    g.stroke();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const s = w.surf[y * W + x];
      if ((s === S_APRON || s === S_STAND || s === S_TAXI) && hash2(x, y, 30) < 0.22) {
        const sx = x + hash2(x, y, 31), sy = y + hash2(x, y, 32), r = 0.15 + hash2(x, y, 33) * 0.3;
        const gr = g.createRadialGradient(sx, sy, 0, sx, sy, r);
        gr.addColorStop(0, "rgba(30,30,30,0.22)"); gr.addColorStop(1, "rgba(30,30,30,0)");
        g.fillStyle = gr; g.fillRect(sx - r, sy - r, r * 2, r * 2);
      }
    }
  }

  // --- roads ---
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const s = w.surf[y * W + x];
    if (s !== S_ROAD) continue;
    const road = (dx: number, dy: number) => { const t = surfAt(w, x + dx, y + dy); return t === S_ROAD || t === S_HIGHWAY; };
    const n = road(0, -1), e = road(1, 0), so = road(0, 1), we = road(-1, 0);
    g.strokeStyle = "rgba(240,240,230,0.75)"; g.lineWidth = 0.05; g.setLineDash([0.22, 0.2]);
    g.beginPath();
    if (n || so) { g.moveTo(x + 0.5, n ? y : y + 0.5); g.lineTo(x + 0.5, so ? y + 1 : y + 0.5); }
    if (e || we) { g.moveTo(we ? x : x + 0.5, y + 0.5); g.lineTo(e ? x + 1 : x + 0.5, y + 0.5); }
    g.stroke(); g.setLineDash([]);
    // kerbs where there is no road next door
    g.fillStyle = "rgba(210,210,200,0.6)";
    if (!n) g.fillRect(x, y, 1, 0.06); if (!so) g.fillRect(x, y + 0.94, 1, 0.06); if (!we) g.fillRect(x, y, 0.06, 1); if (!e) g.fillRect(x + 0.94, y, 0.06, 1);
  }
  // the highway: two lanes with a dashed middle line
  if (Y0 + CH + 3 > ROAD_Y && Y0 - 3 < ROAD_Y + 2) {
    g.fillStyle = "rgba(235,235,225,0.85)";
    for (let x = x0; x < x1; x++) { g.fillRect(x + 0.1, ROAD_Y + 0.97, 0.5, 0.06); }
    g.fillStyle = "rgba(235,235,225,0.7)"; g.fillRect(x0, ROAD_Y + 0.05, x1 - x0, 0.05); g.fillRect(x0, ROAD_Y + 1.9, x1 - x0, 0.05);
  }

  // --- runways ---
  for (const b of w.b.values()) {
    if (BDEF[b.type].tool !== "runway") continue;
    if (b.x + b.w < x0 || b.y + b.h < y0 || b.x > x1 || b.y > y1) continue;
    drawRunway(g, b, detail, asphalt, snow);
  }

  // --- taxi lines ---
  g.lineCap = "butt";
  const inf = infra(w);
  const entries = new Set<number>();
  for (const st of inf.stands.values()) if (st.entry >= 0) entries.add(st.entry);
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass === 0 ? "rgba(20,20,20,0.55)" : "#e8c21c";
    g.lineWidth = pass === 0 ? 0.17 : 0.085;
    g.beginPath();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (w.surf[y * W + x] !== S_TAXI) continue;
      const link = (dx: number, dy: number) => {
        const t = surfAt(w, x + dx, y + dy);
        if (t === S_TAXI || t === S_RUNWAY) return true;
        if (t === S_STAND && entries.has(y * W + x)) {
          // only towards the stand this tile is the entry of
          const id = w.obj[(y + dy) * W + x + dx], st = inf.stands.get(id);
          return !!st && st.entry === y * W + x;
        }
        return false;
      };
      const n = link(0, -1), e = link(1, 0), s = link(0, 1), we = link(-1, 0);
      const cxm = x + 0.5, cym = y + 0.5;
      const count = +n + +e + +s + +we;
      if (n && s) { g.moveTo(cxm, y); g.lineTo(cxm, y + 1); }
      if (e && we) { g.moveTo(x, cym); g.lineTo(x + 1, cym); }
      if (n && e) { g.moveTo(cxm, y); g.arc(x + 1, y, 0.5, Math.PI, Math.PI / 2, true); }
      if (e && s) { g.moveTo(x + 1, cym); g.arc(x + 1, y + 1, 0.5, -Math.PI / 2, Math.PI, true); }
      if (s && we) { g.moveTo(cxm, y + 1); g.arc(x, y + 1, 0.5, 0, -Math.PI / 2, true); }
      if (we && n) { g.moveTo(x, cym); g.arc(x, y, 0.5, Math.PI / 2, 0, true); }
      if (count === 1) { g.moveTo(cxm, cym); g.lineTo(cxm + (e ? 0.5 : we ? -0.5 : 0), cym + (s ? 0.5 : n ? -0.5 : 0)); }
    }
    g.stroke();
  }
  // hold-short bars where a taxiway meets a runway
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (w.surf[y * W + x] !== S_TAXI) continue;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      if (surfAt(w, x + dx, y + dy) !== S_RUNWAY) continue;
      g.save(); g.translate(x + 0.5, y + 0.5); g.rotate(Math.atan2(dy, dx));
      g.fillStyle = "rgba(20,20,20,0.6)"; g.fillRect(0.02, -0.5, 0.34, 1);
      g.fillStyle = "#e8c21c"; g.fillRect(0.05, -0.5, 0.05, 1); g.fillRect(0.13, -0.5, 0.05, 1);
      for (let k = -0.5; k < 0.5; k += 0.2) { g.fillRect(0.22, k, 0.05, 0.11); g.fillRect(0.3, k, 0.05, 0.11); }
      g.restore();
    }
  }
  // taxiway edge: thin blue-grey line where the taxiway ends
  if (detail) {
    g.fillStyle = "rgba(232,194,28,0.5)";
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (w.surf[y * W + x] !== S_TAXI) continue;
      if (surfAt(w, x, y - 1) === S_NONE) g.fillRect(x, y + 0.06, 1, 0.03);
      if (surfAt(w, x, y + 1) === S_NONE) g.fillRect(x, y + 0.91, 1, 0.03);
      if (surfAt(w, x - 1, y) === S_NONE) g.fillRect(x + 0.06, y, 0.03, 1);
      if (surfAt(w, x + 1, y) === S_NONE) g.fillRect(x + 0.91, y, 0.03, 1);
    }
  }

  // --- stands ---
  let standNo = 0;
  const standIds = [...inf.stands.keys()].sort((a, b) => a - b);
  for (const id of standIds) {
    standNo++;
    const b = w.b.get(id)!;
    if (b.x + b.w < x0 || b.y + b.h < y0 || b.x > x1 || b.y > y1) continue;
    drawStand(g, b, standNo, inf.stands.get(id)!.entry, detail);
  }

  // --- trees ---
  const sx = 0.22, sy = 0.3;
  for (let pass = 0; pass < 2; pass++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (w.terrain[y * W + x] !== T_TREES || w.surf[y * W + x] !== S_NONE) continue;
    const n = 2 + Math.floor(hash2(x, y, 40) * 2);
    for (let k = 0; k < n; k++) {
      const tx = x + 0.15 + hash2(x, y, 41 + k) * 0.7, ty = y + 0.15 + hash2(x, y, 51 + k) * 0.7, r = 0.3 + hash2(x, y, 61 + k) * 0.24;
      if (pass === 0) { g.fillStyle = "rgba(10,25,10,0.32)"; g.beginPath(); g.ellipse(tx + sx, ty + sy, r, r * 0.92, 0, 0, 7); g.fill(); }
      else {
        const dark = hash2(x, y, 71 + k);
        const gr = g.createRadialGradient(tx - r * 0.3, ty - r * 0.35, r * 0.1, tx, ty, r);
        if (snow) { gr.addColorStop(0, "#f4f6f4"); gr.addColorStop(0.7, "#c9d2c8"); gr.addColorStop(1, "#5d7359"); }
        else { gr.addColorStop(0, dark < 0.5 ? "#6fa04a" : "#5d9340"); gr.addColorStop(0.65, dark < 0.5 ? "#3f7030" : "#356428"); gr.addColorStop(1, "#234a1e"); }
        g.fillStyle = gr; g.beginPath(); g.arc(tx, ty, r, 0, 7); g.fill();
      }
    }
  }

  // --- snow cover on what is not cleared ---
  if (snow) {
    g.fillStyle = "rgba(240,244,248,0.78)";
    for (let y = Math.max(0, Y0); y < Math.min(H, Y0 + CH); y++) for (let x = Math.max(0, X0); x < Math.min(W, X0 + CH); x++) {
      const i = y * W + x;
      if (w.surf[i] === S_NONE && w.terrain[i] !== T_WATER && w.terrain[i] !== T_TREES) g.fillRect(x, y, 1.02, 1.02);
    }
    g.fillStyle = "rgba(240,244,248,0.18)";
    for (let y = Math.max(0, Y0); y < Math.min(H, Y0 + CH); y++) for (let x = Math.max(0, X0); x < Math.min(W, X0 + CH); x++) if (w.surf[y * W + x] !== S_NONE) g.fillRect(x, y, 1.02, 1.02);
  }
  void isTaxi;
}

function drawRunway(g: CanvasRenderingContext2D, b: Building, detail: boolean, asphalt: CanvasPattern, snow: boolean) {
  const horiz = b.w > b.h, len = horiz ? b.w : b.h, grass = b.type === "runway_grass";
  g.save();
  // local frame: x along the runway, y across (0..2)
  if (horiz) g.translate(b.x, b.y); else { g.translate(b.x + 2, b.y); g.rotate(Math.PI / 2); }
  if (grass) {
    g.fillStyle = snow ? "#dfe6de" : "#86b060"; g.fillRect(0, 0.08, len, 1.84);
    g.fillStyle = "rgba(255,255,220,0.08)"; for (let s = 0; s < len; s += 2) g.fillRect(s, 0.08, 1, 1.84);
    // worn middle
    const gr = g.createLinearGradient(0, 0, 0, 2);
    gr.addColorStop(0.25, "rgba(150,130,80,0)"); gr.addColorStop(0.5, "rgba(150,130,80,0.42)"); gr.addColorStop(0.75, "rgba(150,130,80,0)");
    g.fillStyle = gr; g.fillRect(1.5, 0, len - 3, 2);
    for (let s = 2; s < len - 2; s += 0.7) { if (hash2(s * 10, b.id, 3) < 0.5) { g.fillStyle = "rgba(120,100,60,0.2)"; g.fillRect(s, 0.8 + hash2(s * 10, b.id, 4) * 0.3, 0.5, 0.12); } }
    // white corner and edge markers
    g.fillStyle = "#f2f2ee";
    for (let s = 0; s <= len; s += 4) { g.fillRect(Math.min(len - 0.4, s), 0.08, 0.4, 0.1); g.fillRect(Math.min(len - 0.4, s), 1.82, 0.4, 0.1); }
    g.fillRect(0, 0.08, 0.12, 1.84); g.fillRect(len - 0.12, 0.08, 0.12, 1.84);
    g.restore();
    return;
  }
  g.fillStyle = "rgba(150,150,140,0.9)"; g.fillRect(-0.3, -0.12, len + 0.6, 2.24);
  g.fillStyle = asphalt; g.fillRect(0, 0, len, 2);
  g.fillStyle = "rgba(18,18,24,0.42)"; g.fillRect(0, 0, len, 2);
  // lighter worn band in the middle
  const gr = g.createLinearGradient(0, 0, 0, 2);
  gr.addColorStop(0.2, "rgba(140,140,146,0)"); gr.addColorStop(0.5, "rgba(140,140,146,0.16)"); gr.addColorStop(0.8, "rgba(140,140,146,0)");
  g.fillStyle = gr; g.fillRect(0, 0, len, 2);
  // rubber where planes touch down
  for (const end of [0, 1]) {
    const dir = end ? -1 : 1, at = end ? len : 0;
    for (let k = 0; k < (detail ? 46 : 14); k++) {
      const s = at + dir * (3.5 + hash2(k, b.id, 7 + end) * Math.min(14, len * 0.3)), yy = 0.62 + hash2(k, b.id, 9 + end) * 0.76, l = 1 + hash2(k, b.id, 11 + end) * 3.5;
      g.fillStyle = `rgba(8,8,10,${0.1 + hash2(k, b.id, 13) * 0.14})`;
      g.fillRect(dir > 0 ? s : s - l, yy, l, 0.05);
    }
  }
  const white = snow ? "rgba(235,238,240,0.85)" : "rgba(244,244,238,0.94)";
  g.fillStyle = white;
  g.fillRect(0, 0.07, len, 0.055); g.fillRect(0, 1.875, len, 0.055);
  const numA = horiz ? "09" : "18", numB = horiz ? "27" : "36";
  for (const end of [0, 1]) {
    g.save();
    if (end) { g.translate(len, 2); g.rotate(Math.PI); }
    // piano keys
    for (let k = 0; k < 8; k++) g.fillRect(0.35, 0.22 + k * 0.2 + (k >= 4 ? 0.06 : 0), 1.5, 0.12);
    // number, read by the pilot coming in
    g.save(); g.translate(3.0, 1); g.rotate(Math.PI / 2);
    g.font = "700 0.92px Inter, Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(end ? numB : numA, 0, 0);
    g.restore();
    if (len >= 30) {
      // touchdown zone and aiming point
      g.fillRect(5.2, 0.38, 1.1, 0.1); g.fillRect(5.2, 0.52, 1.1, 0.1); g.fillRect(5.2, 0.66, 1.1, 0.1);
      g.fillRect(5.2, 1.24, 1.1, 0.1); g.fillRect(5.2, 1.38, 1.1, 0.1); g.fillRect(5.2, 1.52, 1.1, 0.1);
      g.fillRect(8.4, 0.34, 2.0, 0.34); g.fillRect(8.4, 1.32, 2.0, 0.34);
      g.fillRect(12.2, 0.45, 1.1, 0.1); g.fillRect(12.2, 0.6, 1.1, 0.1); g.fillRect(12.2, 1.3, 1.1, 0.1); g.fillRect(12.2, 1.45, 1.1, 0.1);
      if (len >= 44) { g.fillRect(15.4, 0.55, 1.1, 0.1); g.fillRect(15.4, 1.35, 1.1, 0.1); }
    }
    g.restore();
  }
  // centreline
  for (let s = 4.6; s < len - 5.6; s += 2) g.fillRect(s, 0.965, 1.15, 0.07);
  g.restore();
}

function drawStand(g: CanvasRenderingContext2D, b: Building, no: number, entry: number, detail: boolean) {
  const size = BDEF[b.type].stand!;
  g.save();
  g.translate(b.x + b.w / 2, b.y + b.h / 2);
  // local frame: nose towards -y
  g.rotate((b.rot * Math.PI) / 2);
  const s = b.w / 2;
  // darker working area with a red clearance line
  g.fillStyle = "rgba(90,92,96,0.16)"; g.fillRect(-s + 0.15, -s + 0.15, b.w - 0.3, b.w - 0.3);
  g.strokeStyle = "rgba(200,50,40,0.75)"; g.lineWidth = 0.05;
  g.strokeRect(-s + 0.18, -s + 0.18, b.w - 0.36, b.w - 0.36);
  // lead-in line and stop bar
  let off = 0;
  if (entry >= 0) {
    // the entry tile may sit off-centre: bend the line to it
    const ex = (entry % W) + 0.5 - (b.x + b.w / 2), ey = Math.floor(entry / W) + 0.5 - (b.y + b.h / 2);
    const c = Math.cos((-b.rot * Math.PI) / 2), sn = Math.sin((-b.rot * Math.PI) / 2);
    off = ex * c - ey * sn;
  }
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass ? "#e8c21c" : "rgba(20,20,20,0.5)"; g.lineWidth = pass ? 0.085 : 0.17;
    g.beginPath(); g.moveTo(off, s); g.bezierCurveTo(off, s * 0.5, 0, s * 0.5, 0, s * 0.1); g.lineTo(0, -s + 0.9);
    g.moveTo(-0.4, -s + 0.9); g.lineTo(0.4, -s + 0.9);
    g.stroke();
  }
  if (detail) {
    // equipment parking box and hatching
    g.strokeStyle = "rgba(245,245,240,0.8)"; g.lineWidth = 0.04;
    g.strokeRect(s - 0.95, -s + 0.3, 0.7, 0.9);
    g.beginPath(); for (let k = 0; k < 4; k++) { g.moveTo(s - 0.95, -s + 0.3 + k * 0.22); g.lineTo(s - 0.25, -s + 0.52 + k * 0.22); } g.stroke();
  }
  // number
  g.rotate((-b.rot * Math.PI) / 2);
  const c = Math.cos((b.rot * Math.PI) / 2), sn = Math.sin((b.rot * Math.PI) / 2);
  const lx = -(s - 0.75), ly = s - 0.6;
  const px = lx * c - ly * sn, py = lx * sn + ly * c;
  g.fillStyle = "#e8c21c"; g.font = `700 ${size >= 2 ? 0.8 : 0.6}px Inter, Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(String(no), px, py);
  g.restore();
}
