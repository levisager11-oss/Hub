// Planes: approach, landing, taxiing on the taxiway graph, turnaround, take-off.
import { AIRLINES, AIRPORT, DIFFS, PLANES } from "./defs";
import { DAY, HOUR, W, H, S_APRON, S_RUNWAY, S_TAXI, type Building, type Flight, type Plane, type PlaneClass } from "./types";
import { clock, earn, idx, infra, note, pay, stat, unlock, type RunwayInfo, type StandInfo, type World } from "./world";
import { spawnArrivals, flightGone } from "./pax";

const TAXI_SPEED = 3.4;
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

/** How many tiles of a plane stick out behind its centre tile (its tail). */
export const tailOf = (cls: PlaneClass) => Math.max(0, Math.ceil(PLANES[cls].len / 2 - 0.65));
/** Driving against the way other planes use a tile right now (or did a moment ago) costs this much more. */
const AGAINST = 6, FLOW_MEMORY = 10;
const dirOf = (from: number, to: number) => (to - from === 1 ? 0 : to - from === -1 ? 1 : to - from === W ? 2 : 3);
/** Remember which way a plane will drive over the tiles of its route, and roughly when. */
export function markFlow(w: World, p: Plane) {
  const f = (w.rt.flow ??= new Float64Array(W * H * 4)), now = clock(w);
  for (let i = Math.max(1, p.pi + 1); i < p.path.length; i++) {
    const m = p.path[i], k = m * 4 + dirOf(p.path[i - 1], m), t = now + (i - p.pi) / (TAXI_SPEED * 0.8);
    if (f[k] < t) f[k] = t;
  }
}

/** Taxi route over taxiway, apron and runway tiles. ownRw: the runway this plane uses (cheap to roll on).
 *  flow: going against the way other planes drive costs more, so where there are two ways each direction gets its own. */
export function findPath(w: World, from: number, to: number, ownRw: number, self: number, avoid: boolean, flow = false): number[] | null {
  if (from === to) return [from];
  const fl = flow ? w.rt.flow : undefined, since = clock(w) - FLOW_MEMORY;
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
      if (avoid && w.occ[m] && w.occ[m] !== self) c += 30;
      if (fl && s !== S_RUNWAY && fl[m * 4 + (k ^ 1)] > since) c += AGAINST;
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

const rwTiles = (w: World, path: number[]) => { let n = 0; for (const t of path) if (w.surf[t] === S_RUNWAY) n++; return n; };
/** A route that keeps clear of traffic, but never one that rolls further along a runway (that would block it) or is much longer. */
function wayAround(w: World, from: number, to: number, ownRw: number, self: number, avoid: boolean): number[] | null {
  const p0 = findPath(w, from, to, ownRw, self, false);
  if (!p0) return null;
  const p1 = findPath(w, from, to, ownRw, self, avoid, true);
  if (p1 && rwTiles(w, p1) <= rwTiles(w, p0) && p1.length <= p0.length * 1.4 + 6) return p1;
  return p0;
}

function reachable(w: World, rw: RunwayInfo, st: StandInfo, standId: number): boolean {
  if (st.entry < 0) return false;
  if (w.rt.reachRev !== w.rev) { w.rt.reach.clear(); w.rt.reachRev = w.rev; }
  const key = rw.id + ":" + standId;
  let r = w.rt.reach.get(key);
  if (r === undefined) {
    r = !!findPath(w, idx(rw.x, rw.y), st.entry, rw.id, 0, false);
    w.rt.reach.set(key, r);
  }
  return r;
}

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
      if (c.intl) f.intl = true;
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

function pickStand(w: World, f: Flight, rws: RunwayInfo[]): { stand: Building; rw: RunwayInfo } | null {
  const inf = infra(w), need = PLANES[f.cls].stand;
  let best: { stand: Building; rw: RunwayInfo } | null = null, bestScore = Infinity;
  for (const [id, st] of inf.stands) {
    const b = w.b.get(id)!;
    if (b.plane || st.size < need || st.entry < 0) continue;
    if (!f.cargo && st.gate < 0 && st.nearDist > 18) continue;
    const rw = rws.find((r) => reachable(w, r, st, id));
    if (!rw) continue;
    let score = (st.size - need) * 10;
    if (f.cargo) score += st.cargo ? 0 : 6; else score += st.cargo ? 6 : 0;
    if (!f.cargo) score += st.gate >= 0 ? 0 : 4 + st.nearDist * 0.3;
    score += w.rng.next();
    if (score < bestScore) { bestScore = score; best = { stand: b, rw }; }
  }
  return best;
}

/** The city airport's noise rule: no take-offs or landings from 23:00 to 06:00. */
export function curfew(w: World): boolean {
  if (!AIRPORT[w.ap]?.curfew) return false;
  const hour = w.time / HOUR;
  return hour >= 23 || hour < 6;
}
function usableRunways(w: World, cls: PlaneClass): RunwayInfo[] {
  const inf = infra(w);
  const hour = w.time / HOUR;
  if (curfew(w)) return [];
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
function runwayEta(w: World, h: Plane): number {
  const d = PLANES[h.cls];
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
  // another one is still on final for this runway: wait until it is nearly down
  for (const o of w.planes) if (o.runway === rw.id && o.state === "approach" && o.t > 1.5) return false;
  const holder = w.rwLock.get(rw.id);
  if (holder) {
    const h = w.planes.find((p) => p.id === holder);
    if (h && runwayEta(w, h) > apT - 2.5) return false;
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

/** Why no runway takes this plane class now: closed for the night, closed by the tower level, or none long enough. */
function noRunwayWhy(w: World, cls: PlaneClass): string {
  const inf = infra(w), hour = w.time / HOUR;
  const fit = inf.runways.filter((r) => runwayFits(r, cls));
  if (!fit.length) return "short";
  if (curfew(w)) return "curfew";
  if (fit.every((r) => r.grass) && !(hour >= 5.5 && hour <= 21.5)) return "dark";
  return "tower";
}
/** Where the player can look for a cause. */
function whyAt(w: World, why: string, cls: PlaneClass): { x: number; y: number } | undefined {
  const inf = infra(w);
  const b = why === "tower" ? [...w.b.values()].find((x) => x.type === "tower") : why === "route" ? [...inf.stands.entries()].map(([id, s]) => s.size >= PLANES[cls].stand && w.b.get(id)).find((x) => x && !x.plane) || undefined : undefined;
  if (b) return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const rw = inf.runways.find((r) => runwayFits(r, cls)) ?? inf.runways[0];
  if (rw && why !== "stand") return { x: rw.horiz ? rw.x + rw.len / 2 : rw.x + 1, y: rw.horiz ? rw.y + 1 : rw.y + rw.len / 2 };
  return undefined;
}
/** Runway tile where a landing plane slows to taxi speed. */
function landTile(rw: RunwayInfo, dir: number, roll: number): number {
  const [x, y] = runwayPos(rw, dir, roll);
  return idx(Math.min(W - 1, Math.max(0, Math.floor(x - (rw.horiz ? 0 : 0.5)))), Math.min(H - 1, Math.max(0, Math.floor(y - (rw.horiz ? 0.5 : 0)))));
}
function tryClear(w: World, f: Flight, p: Plane): boolean {
  const apT = p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > H + 20 ? APPROACH_T : 5;
  const open = usableRunways(w, f.cls);
  if (!open.length) { p.why = noRunwayWhy(w, f.cls); return false; }
  const rws = open.filter((r) => approachGap(w, r, apT) || p.emergency);
  if (!rws.length) { p.why = "busy"; return false; }
  const pick = pickStand(w, f, rws);
  if (!pick) {
    const need = PLANES[f.cls].stand;
    p.why = [...infra(w).stands.entries()].some(([id, s]) => s.size >= need && !w.b.get(id)?.plane && s.entry >= 0) ? "route" : "stand";
    return false;
  }

  pick.stand.plane = p.id;
  {
    // the way it will taxi in, so that departures can let it pass
    const st = infra(w).stands.get(pick.stand.id), d = PLANES[f.cls];
    const from = landTile(pick.rw, runwayDir(w, pick.rw), Math.min(pick.rw.len - 1.5, 2 + d.roll));
    const plan = st ? findPath(w, from, st.entry, pick.rw.id, p.id, false) : null;
    if (plan) (w.rt.plans ??= new Map()).set(p.id, plan); else w.rt.plans?.delete(p.id);
  }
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

function tryLock(w: World, rwId: number, p: Plane, need: number): boolean {
  const holder = w.rwLock.get(rwId);
  if (holder === p.id) return true;
  if (holder) return false;
  for (const o of w.planes) if (o !== p && o.runway === rwId && o.state === "approach" && o.t < need) return false;
  w.rwLock.set(rwId, p.id);
  if (need > 50) w.rt.lastArr[rwId] = false;
  return true;
}
function unlockRw(w: World, rwId: number, p: Plane) { if (w.rwLock.get(rwId) === p.id) w.rwLock.delete(rwId); }

function release(w: World, p: Plane) {
  for (const t of p.held) if (w.occ[t] === p.id) w.occ[t] = 0;
  p.held.length = 0;
}

function flightOf(w: World, p: Plane): Flight | undefined { return w.flights.find((f) => f.id === p.flight); }

function divert(w: World, p: Plane, f: Flight) {
  f.status = "diverted";
  p.state = "climb"; p.speed = 16;
  if (p.stand) { const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; p.stand = 0; }
  w.stats.diverted++;
  const D = DIFFS[w.diff];
  w.rep = Math.max(0, w.rep - 1.6 * D.moodDrop);
  if (D.penalty) pay(w, "penalty", PLANES[f.cls].fee * 0.6 * D.penalty, false);
  const c = w.contracts.find((c) => c.id === f.contract);
  if (c) c.mood = Math.max(0, c.mood - 10 * D.moodDrop);
  // say why, and where to look
  const why = p.why ?? "busy", at = whyAt(w, why, f.cls);
  note(w, "n.div." + why, "bad", { no: f.no }, at?.x, at?.y);
  (w.rt.divWhy ??= {})[why] = (w.rt.divWhy[why] ?? 0) + 1;
  if (at) (w.rt.divAt ??= {})[why] = at;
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
    const path = wayAround(w, st.entry, startTile(rw, dir), rw.id, p.id, false);
    if (!path) continue;
    // a short way is good, a short queue is better
    let queue = 0;
    for (const o of w.planes) if (o !== p && o.runway === rw.id && (o.state === "taxiOut" || o.state === "lineup")) queue++;
    const cost = path.length + queue * 34;
    if (cost < bestCost) { best = path; bestRw = rw; bestCost = cost; }
  }
  if (!best || !bestRw) return false;
  p.path = best; p.pi = 0; p.runway = bestRw.id; p.dir = runwayDir(w, bestRw);
  return true;
}

/** Is the plane in front of us part of a knot (planes waiting for each other in a circle) and not just a queue? */
function knotted(w: World, p: Plane): boolean {
  let cur: Plane = p;
  for (let n = 0; n < 16; n++) {
    const nx = cur.path[cur.pi + 1];
    if (nx === undefined) return false;
    // waiting for a runway: whoever is on it is in the way
    const id: number = w.surf[nx] === S_RUNWAY && w.surf[cur.path[cur.pi]] !== S_RUNWAY ? w.rwLock.get(w.obj[nx]) ?? 0 : w.occ[nx];
    if (!id || id === cur.id) return false;
    if (id === p.id) return true;
    const o: Plane | undefined = w.planes.find((q) => q.id === id);
    if (!o || o.wait < 0.5 || (o.state !== "taxiIn" && o.state !== "taxiOut")) return false;
    cur = o;
  }
  return true;
}
/** Is a plane going our way close ahead? Then we wait, so queues stand nose to tail and not on top of each other. */
function following(w: World, p: Plane): boolean {
  const len = PLANES[p.cls].len;
  for (const o of w.planes) {
    if (o === p || (o.state !== "taxiIn" && o.state !== "taxiOut")) continue;
    const oc = o.path[o.pi], on = o.path[o.pi + 1];
    if (on === undefined) continue;
    const need = Math.ceil((len + PLANES[o.cls].len) / 2 - 0.2);
    for (let j = p.pi + 2; j <= p.pi + need && j < p.path.length - 1; j++) {
      // the same way, or standing on our way (waiting to enter a runway) and not facing us: stop a plane's length behind
      if (p.path[j] === oc) { if (p.path[j + 1] === on || (o.wait > 0.3 && on !== p.path[j - 1])) return true; break; }
    }
  }
  return false;
}
/** The last resort that breaks a jam: this plane may drive through others for a few seconds. Remembered to tell the player where. */
function passThrough(w: World, p: Plane, at: number, secs: number, kind: string) {
  p.ghost = secs; w.flags.jams = (w.flags.jams ?? 0) + 1;
  // a plane that only waited very long is not a head-on meeting
  if (kind === "long") return;
  const m = (w.rt.meetT ??= new Map()), n = (m.get(at) ?? 0) + 1;
  m.set(at, n);
  if (!w.rt.meetSpot || n > w.rt.meetSpot.n) w.rt.meetSpot = { t: at, n };
}
/** A plane comes towards us along our way, and will pass by where we stand (it turns off before reaching us):
 *  wait here, off the runway, until it has gone by, instead of meeting it nose to nose further on. */
const YIELD_MAX = 12;
export function giveWay(w: World, p: Plane): boolean {
  if ((p.yieldT ?? 0) >= YIELD_MAX) return false;
  const cur = p.path[p.pi];
  for (let i = Math.max(0, p.pi - tailOf(p.cls)); i <= p.pi; i++) if (w.surf[p.path[i]] === S_RUNWAY) return false;
  const ahead = new Map<number, number>();
  // look past a runway we are about to cross too: on the far side someone may wait to cross towards us
  for (let j = p.pi + 1; j < p.path.length && j <= p.pi + 16; j++) {
    const t = p.path[j];
    if (w.surf[t] === S_RUNWAY) { if (w.obj[t] === p.runway && p.state === "taxiOut") break; continue; }
    ahead.set(t, j);
  }
  for (const o of w.planes) {
    if (o === p || (o.state !== "taxiIn" && o.state !== "taxiOut") || o.ghost > 0) continue;
    const j = ahead.get(o.path[o.pi]);
    if (j === undefined || o.path[o.pi + 1] !== p.path[j - 1]) continue;
    // it is coming at us: does its way lead through the tile we stand on? Then waiting here does not help
    let through = false;
    for (let i = o.pi + 1; i < o.path.length && i <= o.pi + j - p.pi + 6; i++) if (o.path[i] === cur) { through = true; break; }
    if (through) continue;
    // both giving way to each other: the older plane goes
    if ((o.yieldT ?? 0) > 0 && o.wait > 0 && o.id < p.id) continue;
    return true;
  }
  return false;
}

function stepTaxi(w: World, p: Plane, dt: number): boolean {
  // returns true when the end of the path is reached
  if (p.pi >= p.path.length - 1) return true;
  const next = p.path[p.pi + 1], cur = p.path[p.pi];
  const nextRw = w.surf[next] === S_RUNWAY ? w.obj[next] : 0;
  const curRw = w.surf[cur] === S_RUNWAY ? w.obj[cur] : 0;
  // keep a plane's length behind the one in front (never stop on a runway for that)
  if (!curRw && p.ghost <= 0 && following(w, p)) {
    p.wait += dt; p.delay += dt;
    if (p.wait > 20) passThrough(w, p, next, 6, "long");
    return false;
  }
  let free = true;
  if (nextRw) {
    if (nextRw !== curRw || w.rwLock.get(nextRw) !== p.id) {
      const dep = nextRw === p.runway && p.state === "taxiOut";
      // crossing: only when the far side is free, so nobody stops on the runway
      let k = p.pi + 1;
      while (k < p.path.length && w.surf[p.path[k]] === S_RUNWAY) k++;
      const out = k < p.path.length ? p.path[k] : -1;
      // the whole plane must fit beyond the runway, so that its tail does not stop on it
      let outBy = 0;
      if (out >= 0 && !dep) for (let j = k; j <= k + tailOf(p.cls) && j < p.path.length; j++) { const o = w.occ[p.path[j]]; if (o && o !== p.id) { outBy = o; break; } }
      if (outBy && p.ghost <= 0) {
        free = false;
        // the one on the far side waits too (often to cross towards us): slip past each other
        const o = w.planes.find((q) => q.id === outBy);
        // only when it wants to cross towards us (or never moves again); a plane queuing ahead of us is waited for
        const facing = !o || w.surf[o.path[o.pi + 1] ?? 0] === S_RUNWAY || o.path[o.pi + 1] === p.path[k - 1];
        if (p.wait > 1.5 && ((facing && (!o || o.wait > 1)) || p.wait > (facing ? 9 : 20))) passThrough(w, p, out, 5, "cross");
      } else free = tryLock(w, nextRw, p, dep ? 99 : 3.5);
      // departures, and crossers that have waited a while, get a turn between two arrivals
      if (!free && (dep || (!outBy && p.wait > 5))) w.rt.depWait[nextRw] = clock(w);
    }
  } else if (w.occ[next] && w.occ[next] !== p.id && p.ghost <= 0) free = false;
  if (free && !curRw && p.ghost <= 0 && giveWay(w, p)) { p.wait += dt; p.delay += dt; p.yieldT = (p.yieldT ?? 0) + dt; return false; }
  if (!free) {
    p.wait += dt; p.delay += dt;
    if (!nextRw && w.occ[next] && w.occ[next] !== p.id) {
      // held up by another plane on the taxiways: remember where, to tell the player
      p.jam = (p.jam ?? 0) + dt;
      if (p.wait > (p.jamMax ?? 0)) { p.jamMax = p.wait; p.jamAt = next; }
      const m = (w.rt.jamT ??= new Map()), s = (m.get(next) ?? 0) + dt;
      m.set(next, s);
      if (!w.rt.jamSpot || s > w.rt.jamSpot.s || w.rt.jamSpot.t === next) w.rt.jamSpot = { t: next, s };
    }
    if (p.wait > 6 && Math.floor(p.wait * 2) % 8 === 0 && !nextRw) {
      // look for a way around what is in the way
      const alt = wayAround(w, cur, p.path[p.path.length - 1], p.runway, p.id, true);
      if (alt && alt.length > 1 && (!w.occ[alt[1]] || w.occ[alt[1]] === p.id)) { p.path = alt; p.pi = 0; markFlow(w, p); }
    }
    if (!nextRw && p.wait > 1.2) {
      // nose to nose with a plane that wants this tile (or waits for the runway we are leaving): slip past
      const o = w.planes.find((q) => q.id === w.occ[next]);
      if (o && o.wait > 0.6 && (o.path[o.pi + 1] === cur || (curRw && w.surf[o.path[o.pi + 1]] === S_RUNWAY))) passThrough(w, p, next, 2.5, o.path[o.pi + 1] === cur ? "nose" : "rwExit");
    }
    if (!nextRw && ((p.wait > (curRw ? 2 : 6) && Math.floor(p.wait * 4) % 4 === 0 && knotted(w, p)) || p.wait > 20)) passThrough(w, p, next, 6, p.wait > 20 ? "long" : "knot");
    return false;
  }
  if (!nextRw && !w.occ[next]) { w.occ[next] = p.id; p.held.push(next); }
  p.wait = 0; p.yieldT = 0;
  if (p.ghost > 0) p.ghost -= dt;
  const [tx, ty] = nodePos(w, next);
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  const v = TAXI_SPEED * (w.weather === "snow" ? 0.8 : 1);
  if (d > 0.05) turnTo(p, Math.atan2(dy, dx), dt * 7);
  if (d <= v * dt) {
    p.x = tx; p.y = ty; p.pi++;
    // let go of the tile behind
    if (!curRw) { if (w.occ[cur] === p.id) w.occ[cur] = 0; const k = p.held.indexOf(cur); if (k >= 0) p.held.splice(k, 1); }
    else if (curRw !== nextRw) unlockRw(w, curRw, p);
    return p.pi >= p.path.length - 1;
  }
  p.x += (dx / d) * v * dt; p.y += (dy / d) * v * dt;
  return false;
}

/** Should a departure that is ready stay at its stand a little longer? Yes while a plane comes towards it on the stretch
 *  it has to use (arrivals go first), or the queue for the runway already reaches back to its stand. Never so long that
 *  the flight would be late because of it, and never more than half a minute. */
const STAND_WAIT_MAX = 30;
export function standHold(w: World, p: Plane, f: Flight, now: number): boolean {
  if ((p.standWait ?? 0) >= STAND_WAIT_MAX) return false;
  const sched = f.arr + PLANES[f.cls].turn + 14;
  // waiting must not make an on-time flight late (it looks again in half a second)
  if (now <= sched + 16 && now + 1 > sched + 15) return false;
  const n = Math.min(p.path.length, 18), at = new Map<number, number>();
  for (let j = 0; j < n; j++) if (w.surf[p.path[j]] !== S_RUNWAY) at.set(p.path[j], j);
  for (let j = 1; j < Math.min(n, 4); j++) { const o = w.occ[p.path[j]]; if (o && o !== p.id && (w.planes.find((q) => q.id === o)?.wait ?? 0) > 0.5) return true; }
  for (const o of w.planes) {
    if (o === p) continue;
    let path = o.path, from = o.pi;
    if (o.state === "landing" || (o.state === "approach" && o.t < 6)) { path = w.rt.plans?.get(o.id) ?? []; from = 0; }
    else if (o.state !== "taxiIn" && o.state !== "taxiOut") continue;
    for (let i = Math.max(1, from); i < path.length && i < from + 24; i++) {
      const j = at.get(path[i]);
      if (j === undefined) continue;
      // it drives this tile the other way round
      if (path[i - 1] === p.path[j + 1] || (j > 0 && path[i + 1] === p.path[j - 1])) return true;
    }
  }
  return false;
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
        p.t += dt; p.delay += dt; p.holdT = (p.holdT ?? 0) + dt;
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
        if (!rw) { p.state = "hold"; p.t = 0; const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; p.stand = 0; break; }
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
        if (p.t > 4.5) { p.state = "hold"; p.t = 0; p.holdAngle = Math.PI; const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; p.stand = 0; f.status = "holding"; }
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
          const tx = Math.min(W - 1, Math.max(0, Math.floor(p.x - (rw.horiz ? 0 : 0.5)))), ty = Math.min(H - 1, Math.max(0, Math.floor(p.y - (rw.horiz ? 0.5 : 0))));
          let from = idx(tx, ty);
          if (w.surf[from] !== S_RUNWAY) from = idx(Math.floor(p.x), Math.floor(p.y));
          const path = st && st.entry >= 0 ? wayAround(w, from, st.entry, rw.id, p.id, true) : null;
          if (!path) {
            // the way to the stand was removed meanwhile: leave again
            unlockRw(w, rw.id, p); divert(w, p, f); p.alt = 0.5; break;
          }
          p.path = path; p.pi = 0; p.state = "taxiIn"; p.wait = 0; p.t = 0; markFlow(w, p); w.rt.plans?.delete(p.id);
          if (w.stats.flights === 0 && !w.flags.landed) { /* first landing ever */ }
          w.flags.landed = (w.flags.landed ?? 0) + 1;
          if (w.flags.landed === 1) stat(w, "first-landing");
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
            p.x = tx; p.y = ty; p.hdg = want; p.state = "parked"; p.t = 0; release(w, p); unlockRw(w, p.runway, p);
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
          const st = inf.stands.get(p.stand);
          const look = !p.standWait || Math.floor(p.standWait * 2) !== Math.floor((p.standWait - dt) * 2);
          if (!look) { p.standWait! += dt; p.delay += dt; }
          else if (st && st.entry >= 0 && (!w.occ[st.entry] || w.occ[st.entry] === p.id)) {
            const go = planDeparture(w, p);
            if (go && standHold(w, p, f, now)) { p.standWait = (p.standWait ?? 0) + dt; p.delay += dt; }
            else if (go) {
              markFlow(w, p);
              w.occ[st.entry] = p.id; p.held.push(st.entry);
              p.state = "pushback"; p.wait = 0;
              f.status = "departing"; f.left = now;
              // people who did not make it
              if (!f.cargo) flightGone(w, f);
              settle(w, f, p, fuelOk);
              p.standWait = 0;
            } else {
              p.delay += dt;
              // a grass strip has no lights: at night the plane waits for the morning, the taxiways are fine
              const quiet = curfew(w);
              const dark = !quiet && !usableRunways(w, p.cls).length && inf.runways.some((r) => r.grass && runwayFits(r, p.cls));
              if (dark || quiet) { if (!darkTold.has(p.id)) { darkTold.add(p.id); note(w, quiet ? "n.curfew" : "n.dark", "info", { no: f.no }); } }
              else if (Math.floor(p.t) % 20 === 0 && Math.floor(p.t - dt) % 20 !== 0) { const b = w.b.get(p.stand); note(w, "n.noroute", "bad", { no: f.no }, b ? b.x + b.w / 2 : undefined, b ? b.y + b.h / 2 : undefined); }
            }
          } else p.delay += dt;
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
          if (tryLock(w, rw.id, p, 99)) { p.state = "lineup"; p.t = 0; release(w, p); }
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
    for (const p of w.planes) if (p.state === "gone") { release(w, p); w.rt.plans?.delete(p.id); for (const [k, v] of w.rwLock) if (v === p.id) w.rwLock.delete(k); const b = w.b.get(p.stand); if (b && b.plane === p.id) b.plane = 0; }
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
  const lateVsPlan = now - sched;
  const onTime = lateVsPlan <= 16;
  w.stats.flights++;
  if (onTime) w.stats.onTime++;
  f.delayMin = Math.max(0, Math.round((lateVsPlan / HOUR) * 60));
  earn(w, "landing", d.fee * payk * (f.cargo ? 1.5 : 1));
  // ground crews, cleaners, check-in staff: they cost more the more you handle
  pay(w, "staff", d.fee * 0.42 + (f.cargo ? 0 : (f.paxIn + f.boarded * d.group) * 1.1));
  if (!f.cargo) {
    const st = infra(w).stands.get(f.stand);
    // international passengers pay more (and need passport control)
    earn(w, "pax", (f.paxIn + f.boarded * d.group) * 3.6 * (st?.bridge ? 1.15 : 1) * (f.intl ? 1.5 : 1));
    if (f.intl) w.stats.intl = (w.stats.intl ?? 0) + 1;
    w.stats.paxOut += Math.min(f.paxOut, f.boarded * d.group);
  } else { w.stats.cargo++; earn(w, "cargo", d.fee * 0.9); }
  if (fuelOk) earn(w, "fuel", d.fuel * (w.flags.fuelDear ? 0.55 : 1));
  if (!onTime && now - (w.rt.lateNote ?? -999) > 40) {
    // tell the player what made the flight late, and where
    if ((p.jam ?? 0) >= 6 && p.jamAt !== undefined) {
      w.rt.lateNote = now;
      const x = p.jamAt % W, y = (p.jamAt - x) / W;
      note(w, "n.jam", "bad", { no: f.no }, x + 0.5, y + 0.5);
    } else if ((p.holdT ?? 0) >= 10 && p.why) {
      w.rt.lateNote = now;
      const at = whyAt(w, p.why, f.cls);
      note(w, "n.late." + p.why, "bad", { no: f.no }, at?.x, at?.y);
    }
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
