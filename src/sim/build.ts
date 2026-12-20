import { AIRPORT, BDEF, LAND_PRICE, TREE_COST, type BDef } from "./defs";
import { W, H, BW, BH, ROAD_Y, S_BUILDING, S_FLOOR, S_NONE, S_RUNWAY, S_STAND, S_TAXI, S_APRON, S_ROAD, T_GRASS, T_TOWN, T_TREES, T_WATER, type Building } from "./types";
import { footprint, idx, inMap, note, ownedAt, pay, solid, type World } from "./world";

export type Why = "" | "land" | "water" | "occupied" | "money" | "locked" | "short" | "max" | "busy" | "rock" | "town" | "dry";
export interface Check { ok: boolean; why: Why; cost: number; tiles: number[]; trees: number[] }

export const unlocked = (w: World, d: BDef) => w.mode === "sandbox" || d.tier <= w.tier;
const canPay = (w: World, cost: number) => w.mode === "sandbox" || w.money >= cost;

function tileFree(w: World, x: number, y: number): Why {
  if (!inMap(x, y) || y >= ROAD_Y || !ownedAt(w, x, y)) return "land";
  const i = idx(x, y);
  if (w.terrain[i] === T_WATER) return "water";
  if (solid(w.terrain[i])) return w.terrain[i] === T_TOWN ? "town" : "rock";
  if (w.surf[i] !== S_NONE || w.obj[i]) return "occupied";
  return "";
}

function countOf(w: World, type: string) { let n = 0; for (const b of w.b.values()) if (b.type === type) n++; return n; }

export function checkPlace(w: World, type: string, x: number, y: number, rot: number): Check {
  const d = BDEF[type];
  const [fw, fh] = footprint(type, rot);
  const out: Check = { ok: false, why: "", cost: d.cost, tiles: [], trees: [] };
  if (!unlocked(w, d)) { out.why = "locked"; return out; }
  if (d.max && countOf(w, type) >= d.max) { out.why = "max"; return out; }
  for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) {
    const why = tileFree(w, xx, yy);
    if (why && !out.why) out.why = why;
    if (inMap(xx, yy)) { out.tiles.push(idx(xx, yy)); if (w.terrain[idx(xx, yy)] === T_TREES) out.trees.push(idx(xx, yy)); }
  }
  out.cost += out.trees.length * TREE_COST;
  if (!out.why && !canPay(w, out.cost)) out.why = "money";
  out.ok = !out.why;
  return out;
}

function addBuilding(w: World, type: string, x: number, y: number, bw: number, bh: number, rot: number, surf: number): Building {
  const b: Building = { id: w.nextId++, type, x, y, w: bw, h: bh, rot, level: 1, built: w.day };
  w.b.set(b.id, b);
  for (let yy = y; yy < y + bh; yy++) for (let xx = x; xx < x + bw; xx++) { const i = idx(xx, yy); w.obj[i] = b.id; w.surf[i] = surf; w.terrain[i] = w.terrain[i] === T_TREES ? T_GRASS : w.terrain[i]; }
  w.rev++;
  return b;
}

export function place(w: World, type: string, x: number, y: number, rot: number): Building | null {
  const c = checkPlace(w, type, x, y, rot);
  if (!c.ok) return null;
  const d = BDEF[type];
  const [fw, fh] = footprint(type, rot);
  const b = addBuilding(w, type, x, y, fw, fh, rot, d.floor ? S_FLOOR : d.stand !== undefined ? S_STAND : S_BUILDING);
  pay(w, "build", c.cost, false);
  w.undo.push({ ids: [b.id], tiles: [], trees: c.trees, cost: c.cost, day: w.day });
  if (w.undo.length > 30) w.undo.shift();
  w.flags["built_" + type] = (w.flags["built_" + type] ?? 0) + 1;
  return b;
}

export interface RunwayCheck extends Check { x: number; y: number; w: number; h: number; horiz: boolean; len: number }
export function checkRunway(w: World, type: string, x0: number, y0: number, x1: number, y1: number): RunwayCheck {
  const d = BDEF[type];
  const horiz = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
  const len = (horiz ? Math.abs(x1 - x0) : Math.abs(y1 - y0)) + 1;
  const x = horiz ? Math.min(x0, x1) : x0, y = horiz ? y0 : Math.min(y0, y1);
  const bw = horiz ? len : 2, bh = horiz ? 2 : len;
  const out: RunwayCheck = { ok: false, why: "", cost: d.cost * len, tiles: [], trees: [], x, y, w: bw, h: bh, horiz, len };
  if (!unlocked(w, d)) out.why = "locked";
  for (let yy = y; yy < y + bh; yy++) for (let xx = x; xx < x + bw; xx++) {
    const why = tileFree(w, xx, yy);
    if (why && !out.why) out.why = why;
    if (inMap(xx, yy)) { out.tiles.push(idx(xx, yy)); if (w.terrain[idx(xx, yy)] === T_TREES) out.trees.push(idx(xx, yy)); }
  }
  out.cost += out.trees.length * TREE_COST;
  if (!out.why && len < 18) out.why = "short";
  if (!out.why && !canPay(w, out.cost)) out.why = "money";
  out.ok = !out.why;
  return out;
}
export function placeRunway(w: World, type: string, x0: number, y0: number, x1: number, y1: number): Building | null {
  const c = checkRunway(w, type, x0, y0, x1, y1);
  if (!c.ok) return null;
  const b = addBuilding(w, type, c.x, c.y, c.w, c.h, c.horiz ? 0 : 1, S_RUNWAY);
  pay(w, "build", c.cost, false);
  w.undo.push({ ids: [b.id], tiles: [], trees: c.trees, cost: c.cost, day: w.day });
  w.flags["built_" + type] = (w.flags["built_" + type] ?? 0) + 1;
  // the tower decides how many runways are in use: say so when this one is one too many
  let runways = 0, tower = 0;
  for (const o of w.b.values()) { if (o.type.startsWith("runway")) runways++; else if (o.type === "tower") tower = Math.max(tower, o.level); }
  const inUse = tower >= 3 ? 6 : tower === 2 ? 2 : 1;
  if (runways > inUse) note(w, tower >= 2 ? "n.rwtower2" : "n.rwtower1", "bad");
  return b;
}

/** An L-shaped line of tiles from a to b: along the longer side first. */
export function lineTiles(x0: number, y0: number, x1: number, y1: number): number[] {
  const out: number[] = [];
  const push = (x: number, y: number) => { if (inMap(x, y)) { const i = idx(x, y); if (!out.includes(i)) out.push(i); } };
  const sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
  if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
    for (let x = x0; x !== x1 + sx && sx !== 0; x += sx) push(x, y0);
    if (sx === 0) push(x0, y0);
    for (let y = y0; y !== y1 + sy && sy !== 0; y += sy) push(x1, y);
  } else {
    for (let y = y0; y !== y1 + sy && sy !== 0; y += sy) push(x0, y);
    if (sy === 0) push(x0, y0);
    for (let x = x0; x !== x1 + sx && sx !== 0; x += sx) push(x, y1);
  }
  return out;
}
export function rectTiles(x0: number, y0: number, x1: number, y1: number): number[] {
  const out: number[] = [];
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) if (inMap(x, y)) out.push(idx(x, y));
  return out;
}

/** Landfill: water on your own land becomes grass. */
function checkFill(w: World, tiles: number[]): Check {
  const d = BDEF.landfill;
  const out: Check = { ok: false, why: "", cost: 0, tiles: [], trees: [] };
  let firstWhy: Why = "";
  for (const i of tiles) {
    const x = i % W, y = (i - x) / W;
    if (!inMap(x, y) || y >= ROAD_Y || !ownedAt(w, x, y)) { firstWhy = firstWhy || "land"; continue; }
    if (w.terrain[i] !== T_WATER || w.surf[i] !== S_NONE || w.obj[i]) { firstWhy = firstWhy || "dry"; continue; }
    out.tiles.push(i);
  }
  out.cost = out.tiles.length * d.cost;
  if (!out.tiles.length) out.why = firstWhy || "dry";
  else if (!canPay(w, out.cost)) out.why = "money";
  out.ok = !out.why;
  return out;
}

export function checkPaint(w: World, type: string, tiles: number[]): Check {
  const d = BDEF[type];
  const out: Check = { ok: false, why: "", cost: 0, tiles: [], trees: [] };
  if (!unlocked(w, d)) { out.why = "locked"; return out; }
  if (type === "landfill") return checkFill(w, tiles);
  let firstWhy: Why = "";
  for (const i of tiles) {
    const x = i % W, y = (i - x) / W;
    if (w.surf[i] === d.surf && !w.obj[i]) continue; // already there
    const why = tileFree(w, x, y);
    if (why) { firstWhy = firstWhy || why; continue; }
    out.tiles.push(i);
    if (w.terrain[i] === T_TREES) out.trees.push(i);
  }
  out.cost = out.tiles.length * d.cost + out.trees.length * TREE_COST;
  if (!out.tiles.length) out.why = firstWhy || "occupied";
  else if (!canPay(w, out.cost)) out.why = "money";
  out.ok = !out.why;
  return out;
}
export function paint(w: World, type: string, tiles: number[]): number {
  const c = checkPaint(w, type, tiles);
  if (!c.ok) return 0;
  const d = BDEF[type];
  if (type === "landfill") {
    for (const i of c.tiles) w.terrain[i] = T_GRASS;
    pay(w, "build", c.cost, false);
    w.undo.push({ ids: [], tiles: [], trees: [], water: c.tiles, cost: c.cost, day: w.day });
    if (w.undo.length > 30) w.undo.shift();
    w.rev++;
    w.flags.built_landfill = (w.flags.built_landfill ?? 0) + c.tiles.length;
    return c.tiles.length;
  }
  for (const i of c.tiles) { w.surf[i] = d.surf!; if (w.terrain[i] === T_TREES) w.terrain[i] = T_GRASS; }
  pay(w, "build", c.cost, false);
  w.undo.push({ ids: [], tiles: c.tiles, trees: c.trees, cost: c.cost, day: w.day });
  if (w.undo.length > 30) w.undo.shift();
  w.rev++;
  w.flags["built_" + type] = (w.flags["built_" + type] ?? 0) + c.tiles.length;
  return c.tiles.length;
}

function busy(w: World, b: Building): boolean {
  if (b.plane) return true;
  if (BDEF[b.type].tool === "runway") {
    if (w.rwLock.get(b.id)) return true;
    for (const p of w.planes) if (p.runway === b.id && p.state !== "parked" && p.state !== "gone") return true;
  }
  return false;
}

function removeBuilding(w: World, b: Building) {
  for (let yy = b.y; yy < b.y + b.h; yy++) for (let xx = b.x; xx < b.x + b.w; xx++) { const i = idx(xx, yy); w.obj[i] = 0; w.surf[i] = S_NONE; }
  w.b.delete(b.id);
  w.rev++;
}

/** Removes what is on a tile. Returns the money given back, or -1 when nothing could be removed. */
export function bulldozeAt(w: World, x: number, y: number): number {
  if (!inMap(x, y) || y >= ROAD_Y) return -1;
  const i = idx(x, y);
  const id = w.obj[i];
  if (id) {
    const b = w.b.get(id)!;
    if (busy(w, b)) return -2;
    const d = BDEF[b.type];
    const base = d.tool === "runway" ? d.cost * Math.max(b.w, b.h) : d.cost * (1 + 0.7 * (b.level - 1));
    const back = Math.round(base * (b.built === w.day ? 0.9 : 0.3));
    removeBuilding(w, b);
    if (w.mode !== "sandbox") w.money += back;
    w.undo = w.undo.filter((u) => !u.ids.includes(id));
    return back;
  }
  const s = w.surf[i];
  if (s === S_TAXI || s === S_APRON || s === S_ROAD || s === S_FLOOR) {
    if (w.occ[i]) return -2;
    const d = s === S_TAXI ? BDEF.taxiway : s === S_APRON ? BDEF.apron : s === S_ROAD ? BDEF.road : BDEF.corridor;
    w.surf[i] = S_NONE;
    const back = Math.round(d.cost * 0.3);
    if (w.mode !== "sandbox") w.money += back;
    w.rev++;
    return back;
  }
  if (w.terrain[i] === T_TREES && ownedAt(w, x, y)) {
    if (!canPay(w, TREE_COST)) return -1;
    w.terrain[i] = T_GRASS; pay(w, "build", TREE_COST, false); w.rev++;
    return 0;
  }
  return -1;
}

/** Takes back the last thing built, for the full price. */
export function undo(w: World): boolean {
  const u = w.undo.pop();
  if (!u) return false;
  for (const id of u.ids) {
    const b = w.b.get(id);
    if (!b) continue;
    if (busy(w, b)) { w.undo.push(u); return false; }
  }
  for (const t of u.tiles) if (w.occ[t]) { w.undo.push(u); return false; }
  // filled water comes back only where nothing stands on it now
  if (u.water?.some((t) => w.surf[t] !== S_NONE || w.obj[t])) { w.undo.push(u); return false; }
  for (const t of u.water ?? []) w.terrain[t] = T_WATER;
  for (const id of u.ids) { const b = w.b.get(id); if (b) removeBuilding(w, b); }
  for (const t of u.tiles) w.surf[t] = S_NONE;
  for (const t of u.trees) w.terrain[t] = T_TREES;
  if (w.mode !== "sandbox") w.money += u.cost;
  w.stats.cost.build = (w.stats.cost.build ?? 0) - u.cost;
  w.rev++;
  return true;
}

export function upgradeCost(b: Building): number { return Math.round(BDEF[b.type].cost * 0.7 * b.level); }
export function upgrade(w: World, id: number): boolean {
  const b = w.b.get(id);
  if (!b) return false;
  const d = BDEF[b.type];
  if (!d.maxLevel || b.level >= d.maxLevel) return false;
  if (b.type === "tower" && w.mode !== "sandbox" && w.tier < (b.level === 1 ? 4 : 6)) return false;
  const c = upgradeCost(b);
  if (!canPay(w, c)) return false;
  pay(w, "build", c, false);
  b.level++;
  w.rev++;
  return true;
}

export function landPrice(w: World): number {
  let n = 0;
  for (let i = 0; i < w.owned.length; i++) n += w.owned[i];
  const base = w.mode === "airport" ? AIRPORT[w.ap]?.land.length ?? 9 : 9;
  return Math.round(LAND_PRICE * (1 + Math.max(0, n - base) * 0.12) * (AIRPORT[w.ap]?.landPrice ?? 1));
}
export function canBuyLand(w: World, block: number): boolean {
  if (block < 0 || block >= BW * BH || w.owned[block]) return false;
  const bx = block % BW, by = (block - bx) / BW;
  // must touch land you own
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = bx + dx, ny = by + dy;
    if (nx >= 0 && ny >= 0 && nx < BW && ny < BH && w.owned[ny * BW + nx]) return true;
  }
  return false;
}
export function buyLand(w: World, block: number): boolean {
  if (!canBuyLand(w, block)) return false;
  const c = landPrice(w);
  if (!canPay(w, c)) return false;
  pay(w, "land", c, false);
  w.owned[block] = 1;
  w.rev++;
  return true;
}
export { H };
