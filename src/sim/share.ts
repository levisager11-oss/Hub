// Shared airports: the layout of an airport as text for Toki, and an airport built back from such a text.
// The text comes from other players, so everything in it is checked before it is used.
import { AIRLINES, BDEF, CITIES } from "./defs";
import { W, H, BW, BH, ROAD_Y, S_BUILDING, S_FLOOR, S_HIGHWAY, S_NONE, S_RUNWAY, S_STAND, S_APRON, S_ROAD, S_TAXI, T_FIELD, T_GRASS, T_ROCK, type Building, type Contract, type PlaneClass } from "./types";
import { createWorld, footprint, type World } from "./world";

export const LAYOUT_KIND = "hub-airport";

function rle(a: Uint8Array): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < a.length) { const v = a[i]; let n = 1; while (i + n < a.length && a[i + n] === v) n++; out.push(v, n); i += n; }
  return out;
}
function unrle(r: unknown, len: number, max: number): Uint8Array | null {
  if (!Array.isArray(r) || r.length % 2) return null;
  const a = new Uint8Array(len);
  let i = 0;
  for (let k = 0; k < r.length; k += 2) {
    const v = r[k], n = r[k + 1];
    if (!Number.isInteger(v) || !Number.isInteger(n) || v < 0 || v > max || n < 1 || i + n > len) return null;
    a.fill(v, i, i + n); i += n;
  }
  return i === len ? a : null;
}

/** The airport as it stands: ground, surfaces, land, buildings and the airlines under contract. */
export function layoutOf(w: World): string {
  const b: number[][] = [];
  const types = Object.keys(BDEF);
  for (const x of w.b.values()) b.push([types.indexOf(x.type), x.x, x.y, x.w, x.h, x.rot, x.level]);
  const c = w.contracts.filter((k) => k.active).slice(0, 60).map((k) => [k.airline, k.cls, k.cargo ? 1 : 0, k.slots, Math.round(k.pay * 100), k.cities, k.intl ? 1 : 0]);
  return JSON.stringify({ k: LAYOUT_KIND, v: 1, seed: w.seed, t: rle(w.terrain), s: rle(w.surf), o: Array.from(w.owned), types, b, c });
}

const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/** Builds a sandbox airport from a shared layout, or null when the text is not a sound layout. */
export function worldFromLayout(text: string, from: string, title: string): World | null {
  let d: { k?: unknown; v?: unknown; seed?: unknown; t?: unknown; s?: unknown; o?: unknown; types?: unknown; b?: unknown; c?: unknown };
  try { d = JSON.parse(text); } catch { return null; }
  if (!d || d.k !== LAYOUT_KIND || d.v !== 1 || !int(d.seed, -(2 ** 31), 2 ** 32)) return null;
  const terrain = unrle(d.t, W * H, T_ROCK), surf = unrle(d.s, W * H, S_STAND);
  if (!terrain || !surf || !Array.isArray(d.o) || d.o.length !== BW * BH || !Array.isArray(d.types) || !Array.isArray(d.b) || d.b.length > 4000) return null;
  const types = d.types as unknown[];
  const w = createWorld({ seed: d.seed as number, mode: "sandbox", diff: "relaxed", events: true });
  w.from = from; w.title = title.slice(0, 40);
  w.terrain = terrain;
  w.owned = new Uint8Array(BW * BH).fill(1);
  // the highway always stays where it is; surfaces that belong to buildings come back with them
  for (let i = 0; i < W * H; i++) {
    const y = Math.floor(i / W);
    if (y === ROAD_Y || y === ROAD_Y + 1) { surf[i] = S_HIGHWAY; continue; }
    if (y > ROAD_Y + 1) { surf[i] = S_NONE; continue; }
    const s = surf[i];
    surf[i] = s === S_TAXI || s === S_APRON || s === S_ROAD || s === S_FLOOR ? s : S_NONE;
  }
  w.surf = surf;
  w.b = new Map(); w.obj = new Uint16Array(W * H);
  let id = 1;
  for (const r of d.b as unknown[]) {
    if (!Array.isArray(r) || r.length < 7 || !int(r[0], 0, types.length - 1)) return null;
    const type = types[r[0]];
    if (typeof type !== "string" || !BDEF[type]) return null;
    const def = BDEF[type];
    const [x, y, bw, bh, rot, level] = r.slice(1, 7);
    if (!int(x, 0, W - 1) || !int(y, 0, ROAD_Y - 1) || !int(rot, 0, 3) || !int(level, 1, def.maxLevel ?? 1) || !int(bw, 1, W) || !int(bh, 1, H)) return null;
    if (x + bw > W || y + bh > ROAD_Y) return null;
    if (def.tool === "runway") { if (!((bw === 2 && bh >= 18) || (bh === 2 && bw >= 18))) return null; }
    else { const [fw, fh] = footprint(type, rot); if (fw !== bw || fh !== bh) return null; }
    const b: Building = { id: id++, type, x, y, w: bw, h: bh, rot: def.tool === "runway" ? (bw > bh ? 0 : 1) : rot, level, built: 0 };
    const s = def.tool === "runway" ? S_RUNWAY : def.floor ? S_FLOOR : def.stand !== undefined ? S_STAND : S_BUILDING;
    for (let yy = y; yy < y + bh; yy++) for (let xx = x; xx < x + bw; xx++) {
      const i = yy * W + xx;
      if (w.obj[i]) return null;
      w.obj[i] = b.id; w.surf[i] = s; if (w.terrain[i] !== T_GRASS && w.terrain[i] !== T_FIELD) w.terrain[i] = T_GRASS;
    }
    w.b.set(b.id, b);
  }
  w.nextId = id;
  // the airlines that fly there, so the airport comes alive at once
  if (Array.isArray(d.c)) for (const r of (d.c as unknown[]).slice(0, 60)) {
    if (!Array.isArray(r) || r.length < 7 || !int(r[0], 0, AIRLINES.length - 1) || !int(r[1], 0, 5) || !Array.isArray(r[3]) || !Array.isArray(r[5])) continue;
    const slots = (r[3] as unknown[]).filter((h) => int(h, 0, 23)).slice(0, 9) as number[];
    const cities = (r[5] as unknown[]).filter((c) => int(c, 0, CITIES.length - 1)).slice(0, 3) as number[];
    if (!slots.length || !cities.length) continue;
    const c: Contract = {
      id: w.ids.contract++, airline: r[0] as number, cls: r[1] as PlaneClass, cargo: r[2] === 1, slots: slots.sort((a, b) => a - b),
      pay: int(r[4], 50, 200) ? (r[4] as number) / 100 : 1, mood: 70, since: 1, active: true, expires: 0, minRating: 0, needsGate: false, cities,
    };
    if (r[6] === 1) c.intl = true;
    w.contracts.push(c);
  }
  w.rep = 75; w.tut = 99; w.time = 6.5 * 20;
  w.rev++;
  return w;
}
