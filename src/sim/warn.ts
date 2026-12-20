// Before money is spent: would the thing be usable yet? And what holds the airport back right now?
import { AIRLINES, BDEF, PLANES } from "./defs";
import { missingFor } from "./flights";
import { maxClass } from "./sim";
import { S_APRON, S_FLOOR, S_ROAD, S_RUNWAY, S_STAND, S_TAXI, S_HIGHWAY, W, H, type PlaneClass } from "./types";
import { fieldToDoors, footprint, idx, inMap, infra, tilesOf, type World } from "./world";

/** A text key and its values; a value named `tier` is a tier number the interface turns into its name. */
export interface Warn { key: string; args?: Record<string, number | string>; x?: number; y?: number }

const CLS_BY_TIER = [0, 1, 3, 3, 4, 5, 5, 5];
/** The first tier from which planes of this class come. */
export const tierForClass = (c: number) => CLS_BY_TIER.findIndex((m) => m >= c) + 1;
/** How many runways the tower runs at a level. */
export const towerRunways = (level: number) => (level >= 3 ? 6 : level === 2 ? 2 : 1);
const drivable = (s: number) => s === S_TAXI || s === S_APRON || s === S_RUNWAY || s === S_STAND;

/** Tiles around a rectangle (not the corners). */
function ring(x: number, y: number, w: number, h: number): number[] {
  const out: number[] = [];
  for (let i = x; i < x + w; i++) { if (inMap(i, y - 1)) out.push(idx(i, y - 1)); if (inMap(i, y + h)) out.push(idx(i, y + h)); }
  for (let j = y; j < y + h; j++) { if (inMap(x - 1, j)) out.push(idx(x - 1, j)); if (inMap(x + w, j)) out.push(idx(x + w, j)); }
  return out;
}

export function warnRunway(w: World, type: string, len: number): Warn | null {
  const inf = infra(w), grass = type === "runway_grass";
  const max = towerRunways(inf.tower);
  if (inf.runways.length >= max) {
    return { key: inf.tower >= 2 ? "warn.rwTower2" : "warn.rwTower1", args: { n: max, tier: inf.tower >= 2 ? 6 : 4 } };
  }
  const top = maxClass(w);
  if (grass && top >= 1) return { key: "warn.rwGrass" };
  let fits = -1;
  for (let c = 0; c <= top; c++) if (len >= PLANES[c].runway && (!grass || PLANES[c].grassOk)) fits = c;
  if (fits < top) {
    const next = PLANES[(fits + 1) as PlaneClass];
    return { key: fits < 0 ? "warn.rwNone" : "warn.rwShort", args: { plane: next.name, n: next.runway } };
  }
  if (!grass && inf.tower < 1 && top >= 2) return { key: "warn.rwNoTower" };
  return null;
}

export function warnPlace(w: World, type: string, x: number, y: number, rot: number): Warn | null {
  const d = BDEF[type], inf = infra(w);
  const [fw, fh] = footprint(type, rot);
  if (d.stand !== undefined) {
    const cls = PLANES.findIndex((p) => p.stand === d.stand);
    if (w.mode !== "sandbox" && cls > maxClass(w)) return { key: "warn.standCls", args: { tier: tierForClass(cls) } };
    // planes roll onto a stand from its back edge (the side opposite the nose)
    const tail = (rot + 2) & 3;
    const edge: number[] = [];
    if (tail === 0) for (let i = x; i < x + fw; i++) edge.push(inMap(i, y - 1) ? idx(i, y - 1) : -1);
    if (tail === 2) for (let i = x; i < x + fw; i++) edge.push(inMap(i, y + fh) ? idx(i, y + fh) : -1);
    if (tail === 3) for (let j = y; j < y + fh; j++) edge.push(inMap(x - 1, j) ? idx(x - 1, j) : -1);
    if (tail === 1) for (let j = y; j < y + fh; j++) edge.push(inMap(x + fw, j) ? idx(x + fw, j) : -1);
    if (!edge.some((t) => t >= 0 && (w.surf[t] === S_TAXI || w.surf[t] === S_APRON))) return { key: "warn.standTaxi" };
    return null;
  }
  if (type === "cargo" && w.mode !== "sandbox") {
    const first = Math.min(...AIRLINES.filter((a) => a.kind === "cargo").map((a) => a.tier));
    if (w.tier < first) return { key: "warn.cargo", args: { tier: first } };
  }
  if (type === "tower" || type === "fuel" || type === "fire" || type === "ils" || type === "deice" || type === "hangar") return null;
  const around = ring(x, y, fw, fh);
  if (d.floor) {
    // passengers walk in from a road and from module to module over floor
    if (!around.some((t) => w.surf[t] === S_FLOOR || inf.roadConn[t])) return { key: "warn.termAlone" };
    return null;
  }
  if (d.cat === "land" && !around.some((t) => inf.roadConn[t])) return { key: "warn.road" };
  return null;
}

export function warnPaint(w: World, type: string, tiles: number[]): Warn | null {
  if (!tiles.length) return null;
  const set = new Set(tiles), inf = infra(w);
  const touches = (ok: (t: number) => boolean) => {
    for (const t of tiles) {
      const x = t % W, y = (t - x) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = idx(nx, ny);
        if (!set.has(n) && ok(n)) return true;
      }
    }
    return false;
  };
  if (type === "taxiway" || type === "apron") return touches((n) => drivable(w.surf[n])) ? null : { key: "warn.taxiAlone" };
  if (type === "road") return touches((n) => !!inf.roadConn[n] || w.surf[n] === S_HIGHWAY) ? null : { key: "warn.roadAlone" };
  if (type === "corridor") return touches((n) => w.surf[n] === S_FLOOR || !!inf.roadConn[n] || w.surf[n] === S_ROAD) ? null : { key: "warn.termAlone" };
  return null;
}

/** What holds the airport back right now, most important first; each says what to do. */
export function problems(w: World): Warn[] {
  const inf = infra(w), out: Warn[] = [];
  const at = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  const tower = [...w.b.values()].find((b) => b.type === "tower");
  const max = towerRunways(inf.tower);
  if (inf.runways.length > max) {
    const rw = inf.runways.slice().sort((a, b) => a.len - b.len)[0];
    out.push({ key: inf.tower >= 2 ? "pr.tower2" : "pr.tower1", args: { n: inf.runways.length - max, tier: inf.tower >= 2 ? 6 : 4 }, ...(tower ? at(tower) : { x: rw.x + 1, y: rw.y + 1 }) });
  }
  // contracts that cannot fly now
  for (const c of w.contracts) {
    if (!c.active) continue;
    const miss = missingFor(w, c.cls, c.cargo);
    if (!miss.length) continue;
    out.push({ key: "pr.contract", args: { airline: AIRLINES[c.airline].name, what: "miss." + miss[0], n: PLANES[c.cls].runway } });
    if (out.length > 6) break;
  }
  const lone = [...inf.stands.entries()].filter(([, s]) => s.entry < 0);
  if (lone.length) { const b = w.b.get(lone[0][0])!; out.push({ key: "pr.standTaxi", args: { n: lone.length }, ...at(b) }); }
  // terminal parts passengers cannot reach from the road
  if (inf.doors.length) {
    const f = fieldToDoors(w);
    const cut = [...w.b.values()].filter((b) => BDEF[b.type].floor && BDEF[b.type].tool === "place" && !tilesOf(b).some((t) => f[t] >= 0));
    if (cut.length) out.push({ key: "pr.termAlone", args: { n: cut.length }, ...at(cut[0]) });
  }
  // causes of today's diverted flights and of jams on the taxiways
  const why = w.rt.divWhy ?? {};
  for (const k of Object.keys(why).sort((a, b) => why[b] - why[a])) if (why[k] > 0) out.push({ key: "pr.div." + k, args: { n: why[k] }, ...(w.rt.divAt?.[k] ?? {}) });
  const jam = w.rt.jamSpot;
  // where planes had to slip past each other: the spot that needs a second taxiway most
  const meet = w.rt.meetSpot;
  if (meet && meet.n >= 3) out.push({ key: "pr.meet", args: { n: meet.n }, x: (meet.t % W) + 0.5, y: Math.floor(meet.t / W) + 0.5 });
  if (jam && jam.s >= 40) out.push({ key: "pr.jam", args: { n: Math.round(jam.s) }, x: (jam.t % W) + 0.5, y: Math.floor(jam.t / W) + 0.5 });
  if (inf.runways.length && inf.runways.every((r) => r.grass) && w.contracts.some((c) => c.active && c.slots.some((h) => h >= 21 || h < 6))) {
    const rw = inf.runways[0];
    out.push({ key: "pr.dark", x: rw.x + rw.len / 2, y: rw.y + 1 });
  }
  return out;
}
