// Planes: approach, landing, taxiing on the taxiway graph, turnaround, take-off.
import { AIRLINES, DIFFS, PLANES } from "./defs";
import { DAY, HOUR, W, H, S_APRON, S_RUNWAY, S_TAXI, type Building, type Flight, type Plane, type PlaneClass } from "./types";
import { clock, earn, idx, infra, note, pay, stat, unlock, type Corridors, type RunwayInfo, type StandInfo, type World } from "./world";
import { spawnArrivals, flightGone } from "./pax";

const TAXI_SPEED = 3.4;
const EXP: Record<string, boolean> = Object.fromEntries(String((globalThis as any).process?.env?.EXP ?? "").split(",").filter(Boolean).map((k) => [k, true]));
const APPROACH_T = 7;
const APPROACH_V = 14;

// ---------- geometry ----------
export function runwayDir(w: World, _rw: RunwayInfo): number { return w.wind >= 0 ? 1 : -1; }
/** Position of a point s tiles down the runway from the threshold planes use. */
export function runwayPos(rw: RunwayInfo, dir: number, s: number): [number, number] {
  if (rw.horiz) return [dir > 0 ? rw.x + s : rw.x + rw.len - s, rw.y + 1];
  return [rw.x + 1, dir > 0 ? rw.y + s : rw.y + rw.len - s];
}
export function runwayHdg(rw: RunwayInfo, dir: number): number {
  return rw.horiz ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
}
function runwayOf(w: World, id: number): RunwayInfo | undefined { return infra(w).runways.find((r) => r.id === id); }
/** Where a plane stands when it is "on" a tile: runway tiles are pulled to the centreline. */
export function nodePos(w: World, t: number): [number, number] {
  const x = t % W, y = (t - x) / W;
  if (w.surf[t] === S_RUNWAY) {
    const b = w.b.get(w.obj[t]);
    if (b) return b.w > b.h ? [x + 0.5, b.y + 1] : [b.x + 1, y + 0.5];
  }
  return [x + 0.5, y + 0.5];
}
const startTile = (rw: RunwayInfo, dir: number): number => {
  if (rw.horiz) return idx(dir > 0 ? rw.x : rw.x + rw.len - 1, rw.y);
  return idx(rw.x, dir > 0 ? rw.y : rw.y + rw.len - 1);
};

/** Planes whose player was already told that they wait for daylight. */
const darkTold = new Set<number>();

// ---------- path search ----------
const heapN: number[] = [], heapC: number[] = [];
function hpush(n: number, c: number) {
  let i = heapN.length; heapN.push(n); heapC.push(c);
  while (i > 0) { const p = (i - 1) >> 1; if (heapC[p] <= c) break; heapN[i] = heapN[p]; heapC[i] = heapC[p]; i = p; }
  heapN[i] = n; heapC[i] = c;
}
function hpop(): number {
  const top = heapN[0], n = heapN.pop()!, c = heapC.pop()!;
  const len = heapN.length;
  if (len) {
    let i = 0;
    for (;;) { let k = i * 2 + 1; if (k >= len) break; if (k + 1 < len && heapC[k + 1] < heapC[k]) k++; if (heapC[k] >= c) break; heapN[i] = heapN[k]; heapC[i] = heapC[k]; i = k; }
    heapN[i] = n; heapC[i] = c;
  }
  return top;
}
const dist = new Float64Array(W * H), prev = new Int32Array(W * H);
const DX = [1, -1, 0, 0], DY = [0, 0, 1, -1];

// ---------- corridors: single-lane stretches of taxiway ----------
// A tile of taxiway with at most two neighbours to drive to belongs to a corridor; junctions, aprons and runways do not.
// Planes book the corridors on their route with the direction they drive. Two planes never drive one corridor
// in opposite directions at the same time, so they cannot meet nose to nose on a single taxiway.
const drivable = (s: number) => s === S_TAXI || s === S_APRON || s === S_RUNWAY;
const nbA: number[] = [], nbB: number[] = [];
function nbs(w: World, t: number, out: number[]): number[] {
  out.length = 0;
  const x = t % W, y = (t - x) / W;
  for (let k = 0; k < 4; k++) { const nx = x + DX[k], ny = y + DY[k]; if (nx >= 0 && ny >= 0 && nx < W && ny < H && drivable(w.surf[ny * W + nx])) out.push(ny * W + nx); }
  return out;
}
export function corridors(w: World): Corridors {
  const old = w.rt.cor;
  if (old && old.rev === w.rev) return old;
  const id = old ? old.id.fill(0) : new Int32Array(W * H), pos = old ? old.pos.fill(0) : new Int32Array(W * H);
  const size = [0];
  const isCor = (t: number) => w.surf[t] === S_TAXI && nbs(w, t, nbA).length <= 2;
  for (let t = 0; t < W * H; t++) {
    if (id[t] || w.surf[t] !== S_TAXI || !isCor(t)) continue;
    // walk to one end of the stretch, then number its tiles from there
    let a = t, from = -1;
    for (let n = 0; n < 4000; n++) {
      const next = nbs(w, a, nbB).find((m) => m !== from && isCor(m));
      if (next === undefined || next === t) break;
      from = a; a = next;
    }
    const c = size.length;
    let k = 0, cur = a; from = -1;
    while (cur >= 0 && !id[cur]) {
      id[cur] = c; pos[cur] = k++;
      const next = nbs(w, cur, nbB).find((m) => m !== from && !id[m] && isCor(m));
      from = cur; cur = next ?? -1;
    }
    size.push(k);
  }
  const entries = new Map<number, number[]>();
  for (const [sid, st] of infra(w).stands) if (st.entry >= 0) { const l = entries.get(st.entry); if (l) l.push(sid); else entries.set(st.entry, [sid]); }
  const c: Corridors = { rev: w.rev, id, pos, size, entries };
  w.rt.cor = c;
  for (const p of w.planes) if (p.res && p.res.length && p.path.length) p.res = runsOf(w, p.path, p.pi);
  return c;
}
export interface Run { c: number; d: number; from: number; until: number }
/** The corridors a path drives through from index `from` on, each with its direction (+1/-1) and last index. */
export function runsOf(w: World, path: number[], from = 0): Run[] {
  const C = corridors(w), out: Run[] = [];
  for (let i = Math.max(0, from); i < path.length; i++) {
    const c = C.id[path[i]];
    if (!c || C.size[c] < 2) continue;
    let j = i;
    while (j + 1 < path.length && C.id[path[j + 1]] === c) j++;
    const p0 = C.pos[path[i]], last = C.size[c] - 1;
    let d = 0;
    if (j > i) d = Math.sign(C.pos[path[j]] - p0);
    else if (i > 0) d = p0 === 0 ? 1 : p0 === last ? -1 : 0;
    else if (j + 1 < path.length) d = p0 === 0 ? -1 : p0 === last ? 1 : 0;
    if (d) out.push({ c, d, from: i, until: j });
    i = j;
  }
  return out;
}
/** When a plane will be in a booked corridor: [enter, leave] in seconds from now, generously estimated. */
function runWindow(o: Plane, r: Run, base: number, pi: number): [number, number] {
  const v = TAXI_SPEED / 1.3, len = 2 * reachOf(o) + 1;
  return [base + Math.max(0, r.from - pi - reachOf(o) - 1) / v, base + Math.max(0, r.until - pi + len) / v + 3 + o.wait];
}
/** Seconds until a plane starts to taxi along its path (0 when it already does). */
function taxiStart(o: Plane): number {
  switch (o.state) {
    case "approach": return Math.max(0, o.t) + PLANES[o.cls].roll / 7;
    case "landing": return 1.5;
    case "parked": return 1.5;
    case "pushback": return 0.8;
    default: return 0;
  }
}
/** A plane that has booked one of these corridors the other way round for the same time. */
function conflictWith(w: World, p: Plane, runs: Run[], pBase = taxiStart(p), pPi = 0): Plane | undefined {
  if (!runs.length || EXP.noRes) return;
  for (const o of w.planes) {
    if (o === p || !o.res || !o.res.length) continue;
    const oBase = taxiStart(o), oPi = o.state === "taxiIn" || o.state === "taxiOut" ? o.pi : 0;
    for (const r of o.res) for (const q of runs) {
      if (r.c !== q.c || r.d === q.d) continue;
      const [a0, a1] = runWindow(o, r, oBase, oPi), [b0, b1] = runWindow(p, q, pBase, pPi);
      if (a0 < b1 && b0 < a1) return o;
    }
  }
  return;
}
let resBuf = new Uint8Array(64);
const rwTiles = (w: World, path: number[]) => { let n = 0; for (const t of path) if (w.surf[t] === S_RUNWAY) n++; return n; };
/** A way around traffic, but never one that rolls a long way along a runway (that would block it) or is much longer. */
function wayAround(w: World, from: number, to: number, ownRw: number, self: number, mode: number): number[] | null {
  const p0 = findPath(w, from, to, ownRw, self, 0);
  if (!p0) return null;
  const p1 = findPath(w, from, to, ownRw, self, mode);
  if (p1 && rwTiles(w, p1) <= rwTiles(w, p0) + 2 && p1.length <= p0.length * 1.4 + 6) return p1;
  return p0;
}

/** Taxi route over taxiway, apron and runway tiles. ownRw: the runway this plane uses (cheap to roll on).
 *  avoid 0: shortest way; 1: keep clear of planes and of corridors booked the other way; 2: never through a tile another plane holds. */
export function findPath(w: World, from: number, to: number, ownRw: number, self: number, avoid: boolean | number): number[] | null {
  if (from === to) return [from];
  const av = avoid === true ? 1 : avoid === false ? 0 : avoid;
  const C = av ? corridors(w) : null;
  if (C) {
    if (resBuf.length < C.size.length) resBuf = new Uint8Array(C.size.length * 2);
    resBuf.fill(0, 0, C.size.length);
    for (const o of w.planes) if (o.id !== self && o.res) for (const r of o.res) resBuf[r.c] |= r.d > 0 ? 1 : 2;
  }
  dist.fill(Infinity); heapN.length = 0; heapC.length = 0;
  dist[from] = 0; prev[from] = -1; hpush(from, 0);
  while (heapN.length) {
    const c0 = heapC[0], n = hpop();
    if (c0 > dist[n]) continue;
    if (n === to) break;
    const x = n % W, y = (n - x) / W;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k], ny = y + DY[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const m = ny * W + nx, s = w.surf[m];
      let c: number;
      if (s === S_TAXI) c = 1;
      else if (s === S_APRON) c = 1.5;
      else if (s === S_RUNWAY) c = w.obj[m] === ownRw ? 2.6 : 9;
      else continue;
      if (C) {
        if (w.occ[m] && w.occ[m] !== self) { if (av === 2) continue; c += 30; }
        const cm = C.id[m];
        if (cm && resBuf[cm]) {
          const sz = C.size[cm];
          const d = C.id[n] === cm ? Math.sign(C.pos[m] - C.pos[n]) : C.pos[m] === 0 ? 1 : C.pos[m] === sz - 1 ? -1 : 0;
          if (d && (resBuf[cm] & (d > 0 ? 2 : 1))) c += 40;
        }
      }
      // a small price for turning keeps routes straight
      const p = prev[n];
      if (p >= 0 && (n - p) !== (m - n)) c += 0.35;
      const nd = dist[n] + c;
      if (nd < dist[m]) { dist[m] = nd; prev[m] = n; hpush(m, nd); }
    }
  }
  if (dist[to] === Infinity) return null;
  const out: number[] = [];
  for (let n = to; n >= 0; n = prev[n]) out.push(n);
  return out.reverse();
}

/** Runways another plane's taxi route rolls onto (crossings). */
function crossings(w: World, path: number[], own: number): number {
  let n = 0;
  for (let i = 1; i < path.length; i++) { const t = path[i]; if (w.surf[t] === S_RUNWAY && w.obj[t] !== own && w.obj[path[i - 1]] !== w.obj[t]) n++; }
  return n;
}
/** -1: no way from this runway to the stand; otherwise how many other runways the way crosses. */
function reachInfo(w: World, rw: RunwayInfo, st: StandInfo, standId: number): number {
  if (st.entry < 0) return -1;
  if (w.rt.reachRev !== w.rev) { w.rt.reach.clear(); w.rt.reachRev = w.rev; }
  const key = rw.id + ":" + standId;
  let r = w.rt.reach.get(key);
  if (r === undefined) {
    const path = findPath(w, idx(rw.x, rw.y), st.entry, rw.id, 0, false);
    r = path ? crossings(w, path, rw.id) : -1;
    w.rt.reach.set(key, r);
  }
  return r;
}
const reachable = (w: World, rw: RunwayInfo, st: StandInfo, standId: number) => reachInfo(w, rw, st, standId) >= 0;

// ---------- what the airport can handle ----------
export type Missing = "runway" | "asphalt" | "stand" | "tower" | "fire" | "terminal" | "road" | "taxi" | "cargo";
export function runwayFits(rw: RunwayInfo, cls: PlaneClass): boolean {
  const d = PLANES[cls];
  return rw.len >= d.runway && (!rw.grass || d.grassOk);
}
/** What is missing to serve a plane class. Empty = it can come. */
export function missingFor(w: World, cls: PlaneClass, cargo: boolean): Missing[] {
  const inf = infra(w), d = PLANES[cls], out: Missing[] = [];
  const rws = inf.runways.filter((r) => runwayFits(r, cls));
  if (!rws.length) out.push(inf.runways.some((r) => r.len >= d.runway) ? "asphalt" : "runway");
  const stands = [...inf.stands.entries()].filter(([, s]) => s.size >= d.stand);
  if (!stands.length) out.push("stand");
  else if (rws.length && !stands.some(([id, s]) => rws.some((r) => reachable(w, r, s, id)))) out.push("taxi");
  if (d.jet && inf.tower < 1) out.push("tower");
  if (cls >= 4 && !inf.fire) out.push("fire");
  if (cargo) { if (!inf.cargo) out.push("cargo"); }
  else {
    if (!inf.checkin.length || !inf.security.length || !inf.claim.length) out.push("terminal");
    else if (!inf.doors.length) out.push("road");
  }
  return out;
}

// ---------- flights of the day ----------
export function makeFlights(w: World, day: number, only?: { id: number }) {
  const base = (day - 1) * DAY;
  for (const c of w.contracts) {
    if (!c.active || (only && c.id !== only.id)) continue;
    for (const hour of c.slots) {
      const d = PLANES[c.cls];
      const arr = base + hour * HOUR + w.rng.range(0, HOUR * 0.9);
      const lf = Math.min(0.98, 0.52 + 0.42 * (w.rep / 100) + w.rng.range(-0.08, 0.08));
      const pax = c.cargo ? 0 : Math.max(4, Math.round(d.pax * lf));
      const paxOut = c.cargo ? 0 : Math.max(4, Math.round(d.pax * Math.min(0.98, lf + w.rng.range(-0.06, 0.06))));
      const al = AIRLINES[c.airline];
      // a game loaded in the afternoon, or a contract signed at noon: the morning's flights are over
      if (arr < clock(w) + 12) { w.rng.int(880); w.rng.pick(c.cities); continue; }
      const f: Flight = {
        id: w.ids.flight++, contract: c.id, airline: c.airline, cls: c.cls, cargo: c.cargo,
        no: al.code + (100 + w.rng.int(880)), city: w.rng.pick(c.cities), arr, dep: arr + d.turn + 14,
        status: "scheduled", stand: 0, paxIn: pax, paxOut, spawned: 0, boarded: 0, missed: 0, left: -1, plane: 0, toDeboard: 0, delayMin: 0,
      };
      w.flights.push(f);
    }
  }
  w.flights.sort((a, b) => a.arr - b.arr);
  if (!only) w.genDay = Math.max(w.genDay, day);
}

export function addSpecialFlight(w: World, cls: PlaneClass, airline: number, special: Flight["special"], inSeconds: number, cargo = false): Flight {
  const d = PLANES[cls], arr = clock(w) + inSeconds;
  const pax = cargo ? 0 : Math.round(d.pax * 0.85);
  const f: Flight = {
    id: w.ids.flight++, contract: 0, airline, cls, cargo, no: AIRLINES[airline].code + (100 + w.rng.int(880)), city: w.rng.int(30), arr, dep: arr + d.turn + 14,
    status: "scheduled", stand: 0, paxIn: pax, paxOut: special === "medical" ? 0 : pax, spawned: 0, boarded: 0, missed: 0, left: -1, plane: 0, toDeboard: 0, delayMin: 0, special,
  };
  w.flights.push(f);
  w.flights.sort((a, b) => a.arr - b.arr);
  return f;
}

/** Runway tile where a landing plane of this class slows to taxi speed. */
function landTile(rw: RunwayInfo, dir: number, roll: number): number {
  const [x, y] = runwayPos(rw, dir, roll);
  const tx = Math.min(W - 1, Math.max(0, Math.floor(x - (rw.horiz ? 0 : 0.5)))), ty = Math.min(H - 1, Math.max(0, Math.floor(y - (rw.horiz ? 0.5 : 0))));
  return idx(tx, ty);
}
type Pick = { stand: Building; rw: RunwayInfo; res?: Run[]; path?: number[] };
function pickStand(w: World, f: Flight, rws: RunwayInfo[], p?: Plane, all: RunwayInfo[] = rws): Pick | null {
  const inf = infra(w), need = PLANES[f.cls].stand;
  const cands: (Pick & { score: number })[] = [];
  for (const [id, st] of inf.stands) {
    const b = w.b.get(id)!;
    if (b.plane || st.size < need || st.entry < 0) continue;
    if (!f.cargo && st.gate < 0 && st.nearDist > 18) continue;
    let rw: RunwayInfo | undefined, rwScore = Infinity;
    // a runway from which the way crosses another one only when none without crossing is open (or after a long wait)
    let least = 99;
    if (p && p.t < 25) for (const r of all) { const x = reachInfo(w, r, st, id); if (x >= 0) least = Math.min(least, x); }
    for (const r of rws) {
      const x = reachInfo(w, r, st, id);
      if (x < 0 || x > least) continue;
      let busy = 0;
      for (const o of w.planes) if (o.runway === r.id && (o.state === "approach" || o.state === "landing" || o.state === "taxiOut")) busy++;
      const sc = x * 10 + busy;
      if (sc < rwScore) { rwScore = sc; rw = r; }
    }
    if (!rw) continue;
    let score = (st.size - need) * 10;
    if (f.cargo) score += st.cargo ? 0 : 6; else score += st.cargo ? 6 : 0;
    if (!f.cargo) score += st.gate >= 0 ? 0 : 4 + st.nearDist * 0.3;
    score += w.rng.next();
    cands.push({ stand: b, rw, score });
  }
  if (!cands.length) { if (p) w.flags._noStand = (w.flags._noStand ?? 0) + 1; return null; }
  cands.sort((a, b) => a.score - b.score);
  if (!p || EXP.lateRes) return cands[0];
  // the way from the runway to the stand must not meet a plane driving the other way
  const d = PLANES[f.cls];
  for (let k = 0; k < cands.length && k < 3; k++) {
    const c = cands[k], dir = runwayDir(w, c.rw);
    const path = wayAround(w, landTile(c.rw, dir, Math.min(c.rw.len - 1.5, 2 + d.roll)), inf.stands.get(c.stand.id)!.entry, c.rw.id, p.id, 1);
    if (!path) continue;
    const res = runsOf(w, path);
    if (!conflictWith(w, p, res, APPROACH_T + d.roll / 7)) { p.want = undefined; return { stand: c.stand, rw: c.rw, res, path }; }
    // remember the way we would like, so that departures let us through after a while
    if (k === 0) p.want = res;
  }
  if (p) w.flags._conflict = (w.flags._conflict ?? 0) + 1;
  return p.emergency ? cands[0] : null;
}

function usableRunways(w: World, cls: PlaneClass): RunwayInfo[] {
  const inf = infra(w);
  const hour = w.time / HOUR;
  const maxRw = inf.tower >= 3 ? 6 : inf.tower === 2 ? 2 : 1;
  const all = inf.runways.filter((r) => runwayFits(r, cls) && (!r.grass || (hour >= 5.5 && hour <= 21.5)));
  // without a bigger tower only the first runways are in use
  const allowed = new Set(inf.runways.slice().sort((a, b) => b.len - a.len).slice(0, maxRw).map((r) => r.id));
  return all.filter((r) => allowed.has(r.id));
}

/** Where along a runway taxiways or aprons touch it (tiles from its first end). */
const exitCache = new Map<number, { rev: number; at: number[] }>();
const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
function exitsOf(w: World, rw: RunwayInfo): number[] {
  const c = exitCache.get(rw.id);
  if (c && c.rev === w.rev) return c.at;
  const at: number[] = [];
  for (let k = 0; k < rw.len; k++) {
    const sides = rw.horiz ? [[rw.x + k, rw.y - 1], [rw.x + k, rw.y + 2]] : [[rw.x - 1, rw.y + k], [rw.x + 2, rw.y + k]];
    if (sides.some(([x, y]) => inMap(x, y) && (w.surf[idx(x, y)] === S_TAXI || w.surf[idx(x, y)] === S_APRON))) at.push(k);
  }
  if (rw.horiz) { for (const [x, y] of [[rw.x - 1, rw.y], [rw.x - 1, rw.y + 1]]) if (inMap(x, y) && (w.surf[idx(x, y)] === S_TAXI || w.surf[idx(x, y)] === S_APRON)) at.push(0); for (const [x, y] of [[rw.x + rw.len, rw.y], [rw.x + rw.len, rw.y + 1]]) if (inMap(x, y) && (w.surf[idx(x, y)] === S_TAXI || w.surf[idx(x, y)] === S_APRON)) at.push(rw.len - 1); }
  else { for (const [x, y] of [[rw.x, rw.y - 1], [rw.x + 1, rw.y - 1]]) if (inMap(x, y) && (w.surf[idx(x, y)] === S_TAXI || w.surf[idx(x, y)] === S_APRON)) at.push(0); for (const [x, y] of [[rw.x, rw.y + rw.len], [rw.x + 1, rw.y + rw.len]]) if (inMap(x, y) && (w.surf[idx(x, y)] === S_TAXI || w.surf[idx(x, y)] === S_APRON)) at.push(rw.len - 1); }
  exitCache.set(rw.id, { rev: w.rev, at });
  return at;
}
/** How long the plane that has the runway will still be on it, in seconds (a guess the tower works with). */
function runwayEta(w: World, h: Plane, rwId: number): number {
  const d = PLANES[h.cls];
  if ((h.state === "taxiIn" || h.state === "taxiOut") && h.runway !== rwId) {
    // just crossing
    let n = 0;
    for (let k = h.pi; k < h.path.length && k < h.pi + 12; k++) if (w.surf[h.path[k]] === S_RUNWAY && w.obj[h.path[k]] === rwId) n++;
    return (n + d.len) / TAXI_SPEED + 0.5 + h.wait;
  }
  const tt = 3.2 + h.cls * 0.28, acc = (2 * d.runway * 0.68) / (tt * tt);
  const onRw = () => { let n = 0; for (let k = h.pi + 1; k < h.path.length && w.surf[h.path[k]] === S_RUNWAY; k++) n++; return n; };
  switch (h.state) {
    case "takeoff": return tt - h.speed / acc + 0.5;
    case "lineup": return tt + 1.5 - h.t;
    case "taxiOut": return (h.path.length - 1 - h.pi) / TAXI_SPEED + tt + 1.6;
    case "landing": {
      const dec = (11 * 11 - TAXI_SPEED * TAXI_SPEED) / (2 * d.roll);
      const rw = runwayOf(w, h.runway);
      let taxi = 6;
      if (rw) {
        const stop = Math.min(rw.len - 1.5, h.roll + (h.speed * h.speed - TAXI_SPEED * TAXI_SPEED) / (2 * dec));
        const at = h.dir > 0 ? stop : rw.len - stop;
        let best = 99;
        for (const e of exitsOf(w, rw)) best = Math.min(best, Math.abs(e - at));
        taxi = best;
      }
      return (h.speed - TAXI_SPEED) / dec + taxi / TAXI_SPEED + 0.8;
    }
    case "taxiIn": return onRw() / TAXI_SPEED + 0.4 + h.wait;
    default: return 99;
  }
}
/** May another arrival start its approach to this runway now? The tower takes turns: after a landing, a waiting departure goes first. */
function approachGap(w: World, rw: RunwayInfo, apT: number): boolean {
  const now = clock(w);
  const last = w.rt.appr[rw.id] ?? -99;
  let sep = 4.5;
  if (w.weather === "fog" && !infra(w).ils) sep *= 2.2;
  else if (w.weather === "storm") sep *= 1.6;
  else if (w.weather === "snow") sep *= 1.3;
  if (now - last < sep) return false;
  // a departure is waiting at the runway and the last one in was an arrival: its turn
  if (w.rt.lastArr[rw.id] && now - (w.rt.depWait[rw.id] ?? -99) < 0.6) return false;
  if (now - (w.rt.xWait?.[rw.id] ?? -99) < 0.6) return false;
  // another one is still on final for this runway: wait until it is nearly down
  for (const o of w.planes) if (o.runway === rw.id && o.state === "approach" && o.t > 1.5) return false;
  const holder = w.rwLock.get(rw.id);
  if (holder) {
    const h = w.planes.find((p) => p.id === holder);
    if (h && runwayEta(w, h, rw.id) > apT - 2.5) return false;
  }
  return true;
}

function newPlane(w: World, f: Flight): Plane {
  const p: Plane = {
    id: w.ids.plane++, flight: f.id, cls: f.cls, cargo: f.cargo, airline: f.airline, state: "hold", x: -30, y: -30, hdg: 0, alt: 5, speed: APPROACH_V,
    path: [], pi: 0, wait: 0, ghost: 0, runway: 0, stand: 0, t: 0, held: [], svc: { deboard: 0, fuel: 0, bags: 0, clean: 0, board: 0 }, holdAngle: w.rng.range(0, 6.28),
    delay: 0, dir: 1, roll: 0, emergency: f.special === "medical",
  };
  // come in from the side the wind sets
  const inf = infra(w), rw = inf.runways[0];
  if (rw) { const dir = runwayDir(w, rw); const [hx, hy] = holdFix(rw, dir); p.x = hx - Math.cos(runwayHdg(rw, dir)) * 60; p.y = hy - Math.sin(runwayHdg(rw, dir)) * 60; p.hdg = runwayHdg(rw, dir); }
  w.planes.push(p);
  f.plane = p.id;
  return p;
}
function holdFix(rw: RunwayInfo, dir: number): [number, number] {
  const [tx, ty] = runwayPos(rw, dir, 0), h = runwayHdg(rw, dir);
  return [tx - Math.cos(h) * 62 - Math.sin(h) * 12, ty - Math.sin(h) * 62 + Math.cos(h) * 12];
}

function tryClear(w: World, f: Flight, p: Plane): boolean {
  const apT = p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > H + 20 ? APPROACH_T : 5;
  const all = usableRunways(w, f.cls), rws = all.filter((r) => approachGap(w, r, apT) || p.emergency);
  if (!rws.length) { w.flags._noGap = (w.flags._noGap ?? 0) + 1; return false; }
  const pick = pickStand(w, f, rws, p, all);
  if (!pick) return false;
  pick.stand.plane = p.id;
  p.res = pick.res ?? []; p.plan = pick.path;
  p.stand = pick.stand.id; p.runway = pick.rw.id; p.dir = runwayDir(w, pick.rw);
  f.stand = pick.stand.id;
  w.rt.appr[pick.rw.id] = clock(w); w.rt.lastArr[pick.rw.id] = true;
  p.state = "approach"; p.t = apT;
  if (p.t === APPROACH_T) {
    const [x, y] = glide(pick.rw, p.dir, APPROACH_T); p.x = x; p.y = y; p.hdg = runwayHdg(pick.rw, p.dir);
  }
  f.status = "approach";
  return true;
}
function glide(rw: RunwayInfo, dir: number, t: number): [number, number] {
  const [tx, ty] = runwayPos(rw, dir, 2), h = runwayHdg(rw, dir), d = Math.max(0, t) * APPROACH_V;
  return [tx - Math.cos(h) * d, ty - Math.sin(h) * d];
}

function chase(p: Plane, tx: number, ty: number, maxV: number, dt: number) {
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  if (d < 1e-4) return;
  const step = Math.min(d, maxV * dt);
  p.x += (dx / d) * step; p.y += (dy / d) * step;
  if (d > 0.3) turnTo(p, Math.atan2(dy, dx), dt * 4);
}
function turnTo(p: Plane, h: number, k: number) {
  let d = h - p.hdg;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  p.hdg += d * Math.min(1, k);
}

/** Does this plane have the runway (alone, or crossing it together with others)? */
function hasRw(w: World, rwId: number, p: Plane): boolean { return w.rwLock.get(rwId) === p.id || !!w.rt.xing?.[rwId]?.includes(p.id); }
function canLock(w: World, rwId: number, p: Plane, need: number, crossing = false): boolean {
  if (hasRw(w, rwId, p)) return true;
  const holder = w.rwLock.get(rwId);
  const xs = w.rt.xing?.[rwId] ?? [];
  // planes crossing at different places may cross together, for a few seconds (then the others get a turn)
  if (holder && !(crossing && xs.includes(holder) && clock(w) - (w.rt.xingT?.[rwId] ?? 0) < 5)) return false;
  for (const o of w.planes) if (o !== p && o.runway === rwId && o.state === "approach" && o.t < need) return false;
  return true;
}
function tryLock(w: World, rwId: number, p: Plane, need: number, crossing = false): boolean {
  if (hasRw(w, rwId, p)) return true;
  if (!canLock(w, rwId, p, need, crossing)) return false;
  if (!w.rwLock.get(rwId)) { w.rwLock.set(rwId, p.id); (w.rt.xingT ??= {})[rwId] = clock(w); }
  if (crossing) { const x = (w.rt.xing ??= {}); x[rwId] = [...(x[rwId] ?? []), p.id]; }
  if (need > 50) w.rt.lastArr[rwId] = false;
  return true;
}
function unlockRw(w: World, rwId: number, p: Plane) {
  const xs = w.rt.xing?.[rwId];
  if (xs && xs.includes(p.id)) w.rt.xing![rwId] = xs.filter((x) => x !== p.id);
  if (w.rwLock.get(rwId) !== p.id) return;
  const rest = w.rt.xing?.[rwId];
  if (rest && rest.length) w.rwLock.set(rwId, rest[0]); else w.rwLock.delete(rwId);
}

function release(w: World, p: Plane) {
  for (const t of p.held) if (w.occ[t] === p.id) w.occ[t] = 0;
  p.held.length = 0;
}

function flightOf(w: World, p: Plane): Flight | undefined { return w.flights.find((f) => f.id === p.flight); }

function divert(w: World, p: Plane, f: Flight) {
  f.status = "diverted";
  p.state = "climb"; p.speed = 16; p.res = [];
  if (p.stand) { const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; p.stand = 0; }
  w.stats.diverted++;
  const D = DIFFS[w.diff];
  w.rep = Math.max(0, w.rep - 1.6 * D.moodDrop);
  if (D.penalty) pay(w, "penalty", PLANES[f.cls].fee * 0.6 * D.penalty, false);
  const c = w.contracts.find((c) => c.id === f.contract);
  if (c) c.mood = Math.max(0, c.mood - 10 * D.moodDrop);
  note(w, "n.diverted", "bad", { no: f.no });
  w.flags.diverted = (w.flags.diverted ?? 0) + 1;
  flightGone(w, f);
}

/** Starts the taxi out: finds the runway and the way to its start. */
function planDeparture(w: World, p: Plane): boolean {
  const st = infra(w).stands.get(p.stand);
  if (!st || st.entry < 0) return false;
  let best: number[] | null = null, bestRw: RunwayInfo | null = null, bestCost = Infinity;
  for (const rw of usableRunways(w, p.cls)) {
    const dir = runwayDir(w, rw);
    const path = wayAround(w, st.entry, startTile(rw, dir), rw.id, p.id, 1);
    if (!path) continue;
    // a short way is good, a short queue is better
    let queue = 0;
    for (const o of w.planes) if (o !== p && o.runway === rw.id && (o.state === "taxiOut" || o.state === "lineup")) queue++;
    const cost = path.length + queue * 34 + crossings(w, path, rw.id) * 40;
    if (cost < bestCost) { best = path; bestRw = rw; bestCost = cost; }
  }
  if (!best || !bestRw) return false;
  p.path = best; p.pi = 0; p.runway = bestRw.id; p.dir = runwayDir(w, bestRw);
  return true;
}

// ---------- on the ground: every plane holds the tiles under it and the ones its nose is about to cover ----------
/** Tiles from a plane's centre to its nose (and to its tail). */
const reachOf = (p: Plane) => EXP.r0 ? 0 : EXP.r1 ? Math.min(1, Math.max(0, Math.ceil(PLANES[p.cls].len / 2 - 0.5))) : Math.max(0, Math.ceil(PLANES[p.cls].len / 2 - 0.5));
/** Who holds one of the tiles path[a..a+n] (runways do not count, the tower looks after those)? 0 = nobody. */
function windowBlocker(w: World, p: Plane, a: number, n: number): number {
  for (let i = a; i <= a + n && i < p.path.length; i++) {
    const t = p.path[i];
    if (w.surf[t] === S_RUNWAY) continue;
    const o = w.occ[t];
    if (o && o !== p.id) return o;
  }
  return 0;
}
function takeWindow(w: World, p: Plane, a: number, n: number) {
  for (let i = Math.max(0, a); i <= a + n && i < p.path.length; i++) {
    const t = p.path[i];
    if (w.surf[t] === S_RUNWAY || w.occ[t] === p.id) continue;
    if (!w.occ[t]) { w.occ[t] = p.id; p.held.push(t); }
  }
}
/** Let go of the tiles behind the tail and of the corridors the tail has left. */
function syncHeld(w: World, p: Plane) {
  const r = reachOf(p), lo = Math.max(0, p.pi - r);
  const keep = new Set<number>();
  for (let i = lo; i < p.path.length; i++) keep.add(p.path[i]);
  p.held = p.held.filter((t) => { if (keep.has(t)) return true; if (w.occ[t] === p.id) w.occ[t] = 0; return false; });
  if (p.res) p.res = p.res.filter((q) => q.until >= lo);
}
/** Someone drives the corridor we are about to enter the other way (only when a booking had to be forced). */
function oncoming(w: World, p: Plane): number {
  const C = corridors(w), next = p.path[p.pi + 1], c = C.id[next];
  if (!c || C.id[p.path[p.pi]] === c || !p.res) return 0;
  const mine = p.res.find((r) => r.c === c);
  if (!mine) return 0;
  for (const o of w.planes) {
    if (o === p || !o.res || !o.held.length) continue;
    if (o.res.some((r) => r.c === c && r.d !== mine.d) && o.held.some((t) => C.id[t] === c)) return o.id;
  }
  return 0;
}
/** Planes that wait for each other in a circle, with p in it. */
function knot(w: World, p: Plane): boolean {
  let cur: Plane = p;
  const seen = new Set<number>([p.id]);
  for (let n = 0; n < 12; n++) {
    const id = cur.block;
    if (!id) return false;
    if (id === p.id) return true;
    if (seen.has(id)) return false;
    const o = w.planes.find((q) => q.id === id);
    if (!o || !o.wait) return false;
    seen.add(id); cur = o;
  }
  return false;
}
/** Look for another way to where we are going. mode 2: only over tiles nobody holds. */
function reroute(w: World, p: Plane, mode: number): boolean {
  const cur = p.path[p.pi], dest = p.path[p.path.length - 1];
  const alt = findPath(w, cur, dest, p.runway, p.id, mode);
  if (!alt || alt.length < 2) return false;
  if (alt[1] === p.path[p.pi + 1] && alt.length === p.path.length - p.pi) return false;
  if (mode === 1 && alt.length > (p.path.length - p.pi) * 1.6 + 8) return false;
  if (rwTiles(w, alt) > rwTiles(w, p.path.slice(p.pi)) + 2) return false;
  // never a way that meets a plane driving the other way
  const runs = runsOf(w, alt, 0);
  if (conflictWith(w, p, runs.filter((q) => !p.res?.some((x) => x.c === q.c && x.d === q.d)), 0, 0)) return false;
  const lo = Math.max(0, p.pi - reachOf(p));
  p.path = p.path.slice(lo, p.pi).concat(alt); p.pi -= lo;
  p.res = runsOf(w, p.path, 0);
  syncHeld(w, p);
  return true;
}
const crossed = (t: number, dt: number, k: number) => Math.floor(t * k) !== Math.floor((t - dt) * k);

function stepTaxi(w: World, p: Plane, dt: number): boolean {
  // returns true when the end of the path is reached
  if (p.pi >= p.path.length - 1) return true;
  const next = p.path[p.pi + 1], cur = p.path[p.pi];
  const nextRw = w.surf[next] === S_RUNWAY ? w.obj[next] : 0;
  const curRw = w.surf[cur] === S_RUNWAY ? w.obj[cur] : 0;
  const r = reachOf(p);
  let by = 0, free = true;
  if (p.ghost <= 0) {
    // the tiles the nose will cover must be free (so queues stand nose to tail)
    // the tiles the nose will cover must be free (so queues stand nose to tail); when they reach a runway,
    // everything up to where the whole plane is off runways again must be ours at once: nobody waits on a runway
    let end = Math.min(p.path.length - 1, p.pi + 1 + r), touches = false;
    // the next runway we do not have yet: close enough that we could not stop in between with the whole plane off runways?
    for (let i = p.pi + 1; i < p.path.length && i <= p.pi + 2 * r + 2; i++) if (w.surf[p.path[i]] === S_RUNWAY && !hasRw(w, w.obj[p.path[i]], p)) { touches = true; break; }
    if (touches) {
      let m = p.pi + 1;
      for (; m < p.path.length; m++) {
        let clear = true;
        for (let j = Math.max(0, m - r); j <= Math.min(p.path.length - 1, m + r); j++) if (w.surf[p.path[j]] === S_RUNWAY) { clear = false; break; }
        if (clear) break;
      }
      end = Math.min(p.path.length - 1, m + r);
    }
    by = windowBlocker(w, p, p.pi + 1, end - p.pi - 1);
    if (by) free = false;
    else if (touches) {
      const rws: number[] = [];
      for (let i = p.pi + 1; i <= end; i++) { const t = p.path[i]; if (w.surf[t] === S_RUNWAY && !hasRw(w, w.obj[t], p) && !rws.includes(w.obj[t])) rws.push(w.obj[t]); }
      const lineup = (id: number) => w.planes.some((o) => o.runway === id && o.state === "lineup");
      const dep = (id: number) => id === p.runway && p.state === "taxiOut";
      for (const id of rws) if (!canLock(w, id, p, dep(id) ? 99 : 3.5, !dep(id) && !lineup(id))) { free = false; by = w.rwLock.get(id) ?? -1; }
      if (free) { for (const id of rws) tryLock(w, id, p, dep(id) ? 99 : 3.5, !dep(id) && !lineup(id)); takeWindow(w, p, p.pi + 1, end - p.pi - 1); }
      // departures, and crossers that have waited a while, get a turn between two arrivals
      else for (const id of rws) {
        if (dep(id) || p.wait > 4) w.rt.depWait[id] = clock(w);
        // a plane that waited long to cross gets a gap between two arrivals
        if (!dep(id) && p.wait > 6) (w.rt.xWait ??= {})[id] = clock(w);
      }
    }
    if (free && !EXP.noOnc) { by = oncoming(w, p); if (by) free = false; }
  }
  if (!free) {
    p.wait += dt; p.delay += dt; p.block = by;
    const o = by ? w.planes.find((q) => q.id === by) : undefined;
    if (o && (o.state === "taxiIn" || o.state === "taxiOut" || o.state === "pushback")) {
      // held up by another plane on the ground: remember where, to tell the player
      p.jam = (p.jam ?? 0) + dt;
      if (p.wait > (p.jamMax ?? 0)) { p.jamMax = p.wait; p.jamAt = next; }
    }
    if (p.wait > (curRw ? 1.5 : 2.5) && crossed(p.wait, dt, 1)) {
      // never stand on a runway for long
      if (curRw && reroute(w, p, 2)) { /* rolls on to another exit */ }
      else if (knot(w, p)) {
        // planes waiting for each other: one gives way by taking another route
        if (!reroute(w, p, 2)) { p.knotT = (p.knotT ?? 0) + 1; w.flags.jams = (w.flags.jams ?? 0) + (p.knotT === 1 ? 1 : 0); }
      } else if (p.wait > 8 && crossed(p.wait, dt, 0.25)) reroute(w, p, 1);
    }
    if ((p.knotT ?? 0) > 25) { p.ghost = 3; p.knotT = 0; w.flags.knots = (w.flags.knots ?? 0) + 1; }
    return false;
  }
  takeWindow(w, p, p.pi + 1, r);
  p.wait = 0; p.block = 0; p.knotT = 0;
  if (p.ghost > 0) p.ghost -= dt;
  const [tx, ty] = nodePos(w, next);
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  const v = TAXI_SPEED * (w.weather === "snow" ? 0.8 : 1);
  if (d > 0.05) turnTo(p, Math.atan2(dy, dx), dt * 7);
  if (d <= v * dt) {
    p.x = tx; p.y = ty; p.pi++;
    // let go of the tiles behind the tail, and of a runway once the tail is off it too
    syncHeld(w, p);
    for (let i = Math.max(0, p.pi - r - 1); i < p.pi; i++) {
      const t = p.path[i];
      if (w.surf[t] !== S_RUNWAY || !hasRw(w, w.obj[t], p)) continue;
      let still = false;
      for (let j = Math.max(0, p.pi - r); j <= Math.min(p.path.length - 1, p.pi + r); j++) if (w.surf[p.path[j]] === S_RUNWAY && w.obj[p.path[j]] === w.obj[t]) still = true;
      if (!still) unlockRw(w, w.obj[t], p);
    }
    return p.pi >= p.path.length - 1;
  }
  p.x += (dx / d) * v * dt; p.y += (dy / d) * v * dt;
  return false;
}

/** May a plane that is ready leave its stand now? Not when its way meets a plane driving the other way,
 *  and not when it would have to queue on a junction or in front of a stand that is in use. */
function gateHold(w: World, p: Plane): { by: number; at: number } | null {
  const r = reachOf(p);
  let by = windowBlocker(w, p, 0, r);
  if (by) return { by, at: p.path[0] };
  if (EXP.noGH) return null;
  const runs = runsOf(w, p.path, 0);
  if (!EXP.noWant) for (const a of w.planes) if (a.state === "hold" && a.want && a.t > 12 && a.want.some((x) => runs.some((q) => q.c === x.c && q.d !== x.d))) return { by: a.id, at: p.path[0] };
  const o = conflictWith(w, p, runs);
  if (o) {
    const C = corridors(w), c = runs.find((q) => o.res!.some((x) => x.c === q.c && x.d !== q.d))!.c;
    return { by: o.id, at: p.path.find((t) => C.id[t] === c) ?? p.path[0] };
  }
  const C = corridors(w);
  for (let q = r + 1; q < p.path.length; q++) {
    by = w.occ[p.path[q]];
    if (!by || by === p.id) continue;
    // we would wait with the nose at q-1: is the tail then on a junction or in front of a stand in use?
    const lo = q - 1 - 2 * r;
    if (lo < 0) return { by, at: p.path[q] };
    for (let i = Math.max(1, lo); i < q; i++) {
      const t = p.path[i];
      if (w.surf[t] === S_RUNWAY) continue;
      if ((w.surf[t] === S_TAXI && !C.id[t]) || C.entries.get(t)?.some((sid) => sid !== p.stand && w.b.get(sid)?.plane)) return { by, at: p.path[q] };
    }
    break;
  }
  return null;
}

const NOSE = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export function stepFlights(w: World, dt: number) {
  const now = clock(w), D = DIFFS[w.diff], inf = infra(w);
  // new arrivals
  for (const f of w.flights) {
    if (f.status === "scheduled" && now >= f.arr - APPROACH_T) {
      if (!usableRunways(w, f.cls).length && !inf.runways.some((r) => runwayFits(r, f.cls))) {
        f.status = "cancelled"; note(w, "n.cancelled", "bad", { no: f.no }); flightGone(w, f); w.stats.diverted++; continue;
      }
      const p = newPlane(w, f);
      f.status = "holding";
      tryClear(w, f, p);
    }
  }
  // the tower clears whoever has waited longest first (emergencies jump the queue)
  w.rt.clearT = (w.rt.clearT ?? 0) + dt;
  if (w.rt.clearT >= 0.25) {
    w.rt.clearT = 0;
    const waiting = w.planes.filter((p) => p.state === "hold").sort((a, b) => (b.emergency ? 1e6 : 0) + b.t - (a.emergency ? 1e6 : 0) - a.t);
    for (const p of waiting) { const f = flightOf(w, p); if (f) tryClear(w, f, p); }
  }
  for (const p of w.planes) {
    const f = flightOf(w, p);
    if (!f) { p.state = "gone"; continue; }
    const d = PLANES[p.cls];
    switch (p.state) {
      case "hold": {
        p.t += dt; p.delay += dt;
        const rw = inf.runways.find((r) => runwayFits(r, p.cls)) ?? inf.runways[0];
        if (rw) {
          const [hx, hy] = holdFix(rw, runwayDir(w, rw));
          p.holdAngle += dt * 0.9;
          chase(p, hx + Math.cos(p.holdAngle) * 8, hy + Math.sin(p.holdAngle) * 8, 14, dt);
        }
        p.alt += (5 - p.alt) * Math.min(1, dt);
        if (p.state === "hold" && p.t > D.hold + (p.emergency ? 30 : 0)) divert(w, p, f);
        break;
      }
      case "approach": {
        const rw = runwayOf(w, p.runway);
        if (!rw) { p.state = "hold"; p.t = 0; p.res = []; const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; p.stand = 0; break; }
        p.t -= dt;
        const [gx, gy] = glide(rw, p.dir, p.t);
        chase(p, gx, gy, 22, dt);
        if (Math.hypot(gx - p.x, gy - p.y) < 1.5) turnTo(p, runwayHdg(rw, p.dir), dt * 6);
        p.alt = Math.max(0, p.t * APPROACH_V * 0.055);
        if (p.t <= 2 && w.rwLock.get(rw.id) !== p.id) {
          const holder = w.rwLock.get(rw.id);
          if (holder) {
            // runway still busy: go around
            p.state = "goaround"; p.t = 0; w.stats.goArounds++; note(w, "n.goaround", "info", { no: f.no });
            const c = w.contracts.find((c) => c.id === f.contract); if (c) c.mood = Math.max(0, c.mood - 1);
            break;
          }
          w.rwLock.set(rw.id, p.id);
        }
        if (p.t <= 0) { p.state = "landing"; p.roll = 2; p.speed = 11; p.alt = 0; p.vis = { smoke: 1 }; f.status = "landed"; w.outbox.push({ type: "event", id: "_land" + (d.jet ? "j" : "p") }); }
        break;
      }
      case "goaround": {
        p.t += dt; p.delay += dt;
        p.alt += dt * 1.2;
        p.x += Math.cos(p.hdg) * 15 * dt; p.y += Math.sin(p.hdg) * 15 * dt;
        if (p.t > 4.5) { p.state = "hold"; p.t = 0; p.res = []; p.holdAngle = Math.PI; const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; p.stand = 0; f.status = "holding"; }
        break;
      }
      case "landing": {
        const rw = runwayOf(w, p.runway)!;
        if (!rw) { p.state = "gone"; break; }
        const wet = w.weather === "rain" || w.weather === "storm" || w.weather === "snow" ? 0.85 : 1;
        const dec = ((11 * 11 - TAXI_SPEED * TAXI_SPEED) / (2 * d.roll)) * wet;
        p.speed = Math.max(TAXI_SPEED, p.speed - dec * dt);
        p.roll = Math.min(rw.len - 1.5, p.roll + p.speed * dt);
        [p.x, p.y] = runwayPos(rw, p.dir, p.roll);
        p.hdg = runwayHdg(rw, p.dir);
        if (p.vis) p.vis.smoke = Math.max(0, p.vis.smoke - dt * 1.5);
        if (p.speed <= TAXI_SPEED + 0.01 || p.roll >= rw.len - 1.6) {
          const st = inf.stands.get(p.stand);
          let from = landTile(rw, p.dir, p.roll);
          if (w.surf[from] !== S_RUNWAY) from = idx(Math.floor(p.x), Math.floor(p.y));
          let path = st && st.entry >= 0 ? wayAround(w, from, st.entry, rw.id, p.id, 1) : null;
          if (path && p.plan && p.plan.length > 1 && p.plan[p.plan.length - 1] === st!.entry && conflictWith(w, p, runsOf(w, path, 0))) {
            // the way booked at clearance is still clear of oncoming traffic: roll along the runway to it
            const lead = findPath(w, from, p.plan[0], rw.id, p.id, 0);
            if (lead) path = lead.concat(p.plan.slice(1));
          }
          p.plan = undefined;
          if (!path) {
            // the way to the stand was removed meanwhile: leave again
            unlockRw(w, rw.id, p); divert(w, p, f); p.alt = 0.5; break;
          }
          p.path = path; p.pi = 0; p.state = "taxiIn"; p.wait = 0; p.t = 0; p.res = runsOf(w, path, 0);
          if (w.stats.flights === 0 && !w.flags.landed) { /* first landing ever */ }
          w.flags.landed = (w.flags.landed ?? 0) + 1;
          unlock(w, "first-landing");
          if (d.jet) unlock(w, "first-jet");
          if (p.cls >= 4) unlock(w, "first-widebody");
          if (p.cls >= 5) unlock(w, "first-jumbo");
          const hr = (w.time / HOUR);
          if (hr >= 23 || hr < 5) { w.stats.night++; unlock(w, "night-owl"); }
          if (w.weather === "storm") w.flags.stormLanded = 1;
        }
        break;
      }
      case "taxiIn": {
        if (p.t !== -1 && stepTaxi(w, p, dt)) { p.t = -1; }
        if (p.t === -1) {
          // roll from the entry tile onto the stand
          const b = w.b.get(p.stand);
          if (!b) { p.state = "gone"; release(w, p); break; }
          const cx = b.x + b.w / 2, cy = b.y + b.h / 2, n = NOSE[b.rot];
          const tx = cx + n[0] * (b.w / 2 - d.len / 2 - 0.25), ty = cy + n[1] * (b.h / 2 - d.len / 2 - 0.25);
          const dd = Math.hypot(tx - p.x, ty - p.y);
          const want = Math.atan2(n[1], n[0]);
          turnTo(p, dd > 1.2 ? Math.atan2(ty - p.y, tx - p.x) : want, dt * 5);
          const v = Math.min(2.2, 0.6 + dd);
          if (dd <= v * dt) {
            p.x = tx; p.y = ty; p.hdg = want; p.state = "parked"; p.t = 0; release(w, p); p.res = []; unlockRw(w, p.runway, p);
            f.status = "atGate"; f.delayMin = Math.max(0, Math.round(((now - f.arr) / HOUR) * 60 - 20));
            f.toDeboard = f.cargo ? 0 : Math.ceil(f.paxIn / d.group);
            // a late arrival pushes the departure back
            f.dep = Math.max(f.dep, now + d.turn);
          } else { p.x += ((tx - p.x) / dd) * v * dt; p.y += ((ty - p.y) / dd) * v * dt; }
        }
        break;
      }
      case "parked": {
        p.t += dt;
        const extra = w.weather === "snow" ? (inf.deice ? 3 : 14) : 0;
        const turn = d.turn + extra;
        const k = p.t / turn;
        p.svc.deboard = Math.min(1, k / 0.3); p.svc.bags = Math.min(1, k / 0.55); p.svc.clean = Math.min(1, Math.max(0, (k - 0.25) / 0.3));
        const fuelOk = inf.fuel >= (p.cls <= 1 ? 1 : p.cls <= 3 ? 2 : 3);
        p.svc.fuel = fuelOk ? Math.min(1, Math.max(0, (k - 0.15) / 0.5)) : 0;
        if (!f.cargo) spawnArrivals(w, f, p, dt, turn);
        if (k >= 0.45 && f.status === "atGate") f.status = "boarding";
        const total = f.cargo ? 0 : Math.ceil(f.paxOut / d.group);
        p.svc.board = total ? f.boarded / total : Math.min(1, Math.max(0, (k - 0.5) / 0.5));
        const allIn = f.cargo || f.special === "medical" || (f.spawned >= total && f.boarded + f.missed >= f.spawned);
        if (p.t >= turn && f.toDeboard <= 0 && (allIn || now >= f.dep + 12)) {
          if (f.ready === undefined) f.ready = now;
          p.delay += dt;
          // the tower looks twice a second whether the way to the runway is clear enough
          if (crossed(p.t, dt, 2)) {
            const st = inf.stands.get(p.stand);
            if (st && st.entry >= 0 && planDeparture(w, p)) {
              const hold = gateHold(w, p);
              if (!hold) {
                takeWindow(w, p, 0, reachOf(p)); p.res = runsOf(w, p.path, 0);
                p.state = "pushback"; p.wait = 0; p.block = 0;
                f.status = "departing"; f.left = now;
                // people who did not make it
                if (!f.cargo) flightGone(w, f);
                settle(w, f, p, fuelOk);
              } else {
                p.block = hold.by;
                const o = w.planes.find((q) => q.id === hold.by);
                if (o && o.state !== "parked") { p.jam = (p.jam ?? 0) + 0.5; if (now - f.ready > (p.jamMax ?? 0)) { p.jamMax = now - f.ready; p.jamAt = hold.at; } }
              }
            } else {
              // a grass strip has no lights: at night the plane waits for the morning, the taxiways are fine
              const dark = !usableRunways(w, p.cls).length && inf.runways.some((r) => r.grass && runwayFits(r, p.cls));
              if (dark) { if (!darkTold.has(p.id)) { darkTold.add(p.id); note(w, "n.dark", "info", { no: f.no }); } }
              else if (st && st.entry >= 0 && Math.floor(p.t) % 20 === 0 && Math.floor(p.t - dt) % 20 !== 0) note(w, "n.noroute", "bad", { no: f.no });
            }
          }
        }
        break;
      }
      case "pushback": {
        const st = inf.stands.get(p.stand);
        if (!st || st.entry < 0) { p.state = "taxiOut"; break; }
        const [tx, ty] = nodePos(w, st.entry);
        const dd = Math.hypot(tx - p.x, ty - p.y), v = 1.5;
        if (dd <= v * dt) {
          p.x = tx; p.y = ty; p.state = "taxiOut"; p.t = 0;
          const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0;
        } else { p.x += ((tx - p.x) / dd) * v * dt; p.y += ((ty - p.y) / dd) * v * dt; }
        break;
      }
      case "taxiOut": {
        if (stepTaxi(w, p, dt)) {
          const rw = runwayOf(w, p.runway);
          if (!rw) { p.state = "gone"; release(w, p); break; }
          if (tryLock(w, rw.id, p, 99)) { p.state = "lineup"; p.t = 0; release(w, p); p.res = []; }
          else { p.wait += dt; p.delay += dt; w.rt.depWait[rw.id] = clock(w); }
        }
        break;
      }
      case "lineup": {
        const rw = runwayOf(w, p.runway);
        if (!rw) { p.state = "gone"; break; }
        p.t += dt;
        turnTo(p, runwayHdg(rw, p.dir), dt * 5);
        const [sx, sy] = runwayPos(rw, p.dir, 0.8);
        p.x += (sx - p.x) * Math.min(1, dt * 3); p.y += (sy - p.y) * Math.min(1, dt * 3);
        if (p.t > 0.9) { p.state = "takeoff"; p.roll = 0.8; p.speed = 0; p.hdg = runwayHdg(rw, p.dir); w.outbox.push({ type: "event", id: "_to" + (d.jet ? "j" : "p") }); }
        break;
      }
      case "takeoff": {
        const rw = runwayOf(w, p.runway);
        const need = d.runway * 0.68, tt = 3.2 + p.cls * 0.28;
        const acc = (2 * need) / (tt * tt);
        p.speed += acc * dt;
        p.roll += p.speed * dt;
        if (rw) [p.x, p.y] = runwayPos(rw, p.dir, p.roll); else { p.x += Math.cos(p.hdg) * p.speed * dt; p.y += Math.sin(p.hdg) * p.speed * dt; }
        if (p.roll >= need) p.alt += dt * 1.1;
        if (p.alt > 0.35 || (rw && p.roll > rw.len)) { if (rw) unlockRw(w, rw.id, p); p.state = "climb"; f.status = "departed"; }
        break;
      }
      case "climb": {
        p.speed = Math.min(20, p.speed + 3 * dt);
        p.alt += dt * 1.3;
        p.x += Math.cos(p.hdg) * p.speed * dt; p.y += Math.sin(p.hdg) * p.speed * dt;
        if (p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) p.state = "gone";
        break;
      }
    }
  }
  if (w.planes.some((p) => p.state === "gone")) {
    for (const p of w.planes) if (p.state === "gone") { release(w, p); for (const [k, v] of w.rwLock) if (v === p.id) unlockRw(w, k, p); for (const k in w.rt.xing ?? {}) unlockRw(w, Number(k), p); const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; }
    w.planes = w.planes.filter((p) => p.state !== "gone");
  }
  // forget flights that are long over
  if (w.flights.length > 400 || (w.flights.length && w.flights[0].arr < now - DAY)) {
    w.flights = w.flights.filter((f) => !((f.status === "departed" || f.status === "diverted" || f.status === "cancelled") && (f.left >= 0 ? f.left : f.arr) < now - 70));
  }
}

/** Money and marks when a flight leaves its stand. */
function settle(w: World, f: Flight, p: Plane, fuelOk: boolean) {
  const d = PLANES[f.cls], D = DIFFS[w.diff], now = clock(w);
  const c = w.contracts.find((c) => c.id === f.contract);
  const payk = (c?.pay ?? 1.3);
  const late = now - f.dep;
  const sched = f.arr + d.turn + 14;
  // ready on time counts; a short wait at the stand for traffic is forgiven, a long one is not
  const lateVsPlan = Math.max((f.ready ?? now) - sched, now - sched - 20);
  const onTime = lateVsPlan <= 16;
  w.stats.flights++;
  if (onTime) w.stats.onTime++;
  f.delayMin = Math.max(0, Math.round((lateVsPlan / HOUR) * 60));
  earn(w, "landing", d.fee * payk * (f.cargo ? 1.5 : 1));
  // ground crews, cleaners, check-in staff: they cost more the more you handle
  pay(w, "staff", d.fee * 0.42 + (f.cargo ? 0 : (f.paxIn + f.boarded * d.group) * 1.1));
  if (!f.cargo) {
    const st = infra(w).stands.get(f.stand);
    earn(w, "pax", (f.paxIn + f.boarded * d.group) * 3.6 * (st?.bridge ? 1.15 : 1));
    w.stats.paxOut += Math.min(f.paxOut, f.boarded * d.group);
  } else { w.stats.cargo++; earn(w, "cargo", d.fee * 0.9); }
  if (fuelOk) earn(w, "fuel", d.fuel * (w.flags.fuelDear ? 0.55 : 1));
  if (!onTime && (p.jam ?? 0) >= 6 && p.jamAt !== undefined && now - (w.rt.jamNote ?? -999) > 40) {
    // tell the player when it was a jam on the taxiways that made the flight late, and where
    w.rt.jamNote = now; w.flags.jamLate = (w.flags.jamLate ?? 0) + 1;
    const x = p.jamAt % W, y = (p.jamAt - x) / W;
    note(w, "n.jam", "bad", { no: f.no }, x + 0.5, y + 0.5);
  }
  if (c) {
    c.mood = Math.max(0, Math.min(100, c.mood + (onTime ? 1.6 : -3.2 * D.moodDrop)));
    if (!onTime && D.penalty) pay(w, "penalty", d.fee * 0.25 * D.penalty, false);
  }
  w.rep = Math.max(0, Math.min(100, w.rep + (onTime ? 0.12 : -0.3 * D.moodDrop)));
  if (f.special === "medical") { earn(w, "landing", 1500); w.rep = Math.min(100, w.rep + 2); note(w, "n.medicalOk", "good"); }
  if (f.special === "vip" || f.special === "charter") earn(w, "landing", d.fee * 1.2);
  void late; void stat;
}

export { TAXI_SPEED };
