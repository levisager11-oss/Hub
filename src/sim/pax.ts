// Passengers: little agents that walk over terminal floor, queue, wait, shop, board and leave.
import { BDEF, PLANES } from "./defs";
import { W, S_FLOOR, type Building, type Flight, type Pax, type Plane } from "./types";
import { clock, earn, fieldTo, fieldToDoors, fieldToTile, infra, note, type World } from "./world";

const SPEED = 2.7;
const byId = new WeakMap<World, Map<number, Pax>>();
function mapOf(w: World): Map<number, Pax> {
  let m = byId.get(w);
  if (!m) { m = new Map(); for (const p of w.pax) m.set(p.id, p); byId.set(w, m); }
  return m;
}

/** Local coordinates of a module (u across, v away from the desk side) to map coordinates. */
export function local(b: Building, u: number, v: number): [number, number] {
  switch (b.rot & 3) {
    case 0: return [b.x + u, b.y + v];
    case 2: return [b.x + b.w - u, b.y + b.h - v];
    case 1: return [b.x + b.w - v, b.y + u];
    default: return [b.x + v, b.y + b.h - u];
  }
}
export const localSize = (b: Building): [number, number] => (b.rot & 1 ? [b.h, b.w] : [b.w, b.h]);

export function servers(b: Building): number {
  const d = BDEF[b.type];
  if (b.type === "hut") return 2;
  if (d.checkin) return d.checkin * b.level;
  if (d.security) return d.security * b.level;
  if (d.customs) return d.customs * b.level;
  if (d.claim) return d.claim * b.level * 4;
  return 0;
}
export function serverPos(b: Building, j: number): [number, number] {
  const [U] = localSize(b), n = Math.max(1, Math.min(servers(b), b.type === "baggage" ? 8 : 12));
  return local(b, ((j % n) + 0.5) * (U / n), 0.8);
}
export function queuePos(b: Building, k: number, seed: number): [number, number] {
  const [U, V] = localSize(b);
  const per = Math.max(2, Math.floor((U - 0.6) / 0.34));
  const r = Math.floor(k / per), c = k % per;
  const u = 0.35 + (r % 2 ? per - 1 - c : c) * 0.34;
  let v = 1.2 + r * 0.34;
  if (v > V - 0.15) {
    // the hall is full: the crowd spills out past the back of the module
    const over = v - (V - 0.15);
    v = V - 0.1 + Math.min(3.5, over * 0.5) + ((seed * 7) % 10) * 0.03;
  }
  return local(b, u, v);
}

function tileAt(x: number, y: number): number { return Math.floor(y) * W + Math.floor(x); }

function choose(w: World, list: Building[], p: Pax, weight: number): Building | null {
  const here = tileAt(p.x, p.y);
  let best: Building | null = null, bs = Infinity;
  for (const b of list) {
    const f = fieldTo(w, b)[here];
    if (f < 0) continue;
    const s = f + ((b.q?.length ?? 0) + (b.serving?.length ?? 0)) * weight / Math.max(1, servers(b)) + (p.id % 7) * 0.2;
    if (s < bs) { bs = s; best = b; }
  }
  return best;
}

function addPax(w: World, f: Flight, n: number, x: number, y: number, stage: Pax["stage"]): Pax {
  const p: Pax = {
    id: w.ids.pax++, flight: f.id, n, stage, x, y, target: 0, tx: x, ty: y, since: clock(w), mood: 78, walked: 0,
    ox: w.rng.range(-0.3, 0.3), oy: w.rng.range(-0.3, 0.3), col: w.rng.int(8), spent: false, visited: 0,
  };
  w.pax.push(p); mapOf(w).set(p.id, p);
  return p;
}

function finish(w: World, p: Pax, arrived: boolean) {
  const inf = infra(w);
  let m = p.mood;
  if (p.walked > 45) m -= Math.min(15, (p.walked - 45) * 0.25);
  if (inf.info) m += 2;
  m = Math.max(0, Math.min(100, m));
  w.stats.satSum += m * p.n; w.stats.satN += p.n;
  w.rep += (m - w.rep) * Math.min(0.02, p.n * 0.0005);
  if (p.spent) w.stats.paxIn += p.n;
  void arrived;
  p.stage = "leave";
}

/** People still on their way when the flight is gone (left, diverted or cancelled). */
export function flightGone(w: World, f: Flight) {
  const d = PLANES[f.cls];
  const total = f.cargo ? 0 : Math.ceil(f.paxOut / d.group);
  for (const p of w.pax) {
    if (p.flight !== f.id) continue;
    if (p.stage === "board") { f.boarded++; finish(w, p, false); continue; }
    if (p.stage === "deplane" || p.stage === "toClaim" || p.stage === "qClaim" || p.stage === "toExit" || p.stage === "leave") continue;
    // arriving passengers at passport control are already here
    if (p.spent) continue;
    dequeue(w, p);
    f.missed++; w.stats.missed += p.n;
    p.mood -= 45; p.stage = "toExit"; p.target = 0;
  }
  if (f.status === "diverted" || f.status === "cancelled") { f.missed += Math.max(0, total - f.spawned); f.spawned = total; }
  else if (f.spawned < total) { f.missed += total - f.spawned; f.spawned = total; }
}

function dequeue(w: World, p: Pax) {
  const b = w.b.get(p.target);
  if (!b) return;
  if (b.q) { const k = b.q.indexOf(p.id); if (k >= 0) b.q.splice(k, 1); }
  if (b.serving) { const k = b.serving.findIndex((s) => s.p === p.id); if (k >= 0) b.serving.splice(k, 1); }
  if ((p.stage === "wait") && b.inside) b.inside = Math.max(0, b.inside - p.n);
}

export function spawnArrivals(w: World, f: Flight, plane: Plane, dt: number, turn: number) {
  if (f.toDeboard <= 0) return;
  const d = PLANES[f.cls];
  const total = Math.ceil(f.paxIn / d.group);
  const rate = total / (0.3 * turn);
  // spread them: how many should be out by now
  const due = Math.min(total, Math.floor(rate * plane.t) + 1);
  const st = infra(w).stands.get(f.stand);
  while (total - f.toDeboard < due && f.toDeboard > 0) {
    f.toDeboard--;
    const p = addPax(w, f, d.group, plane.x, plane.y, "deplane");
    p.spent = true;
    const tile = st ? (st.gate >= 0 ? st.gate : st.near) : -1;
    if (tile < 0) { p.mood = 45; finish(w, p, true); continue; }
    p.tx = (tile % W) + 0.5; p.ty = Math.floor(tile / W) + 0.5;
    if (st && !st.bridge && f.cls >= 2) p.mood -= 6; else if (st?.bridge) p.mood += 4;
  }
  void dt;
}

function walkField(w: World, p: Pax, f: Int16Array, dt: number, speed = SPEED): boolean {
  // true when the target (distance 0) is reached
  const here = tileAt(p.x, p.y);
  const d = f[here];
  if (d === 0) return true;
  if (d < 0) return false;
  const x = here % W, y = (here - x) / W;
  let bx = x, by = y, bd = d;
  if (x + 1 < W && f[here + 1] >= 0 && f[here + 1] < bd) { bd = f[here + 1]; bx = x + 1; by = y; }
  if (x > 0 && f[here - 1] >= 0 && f[here - 1] < bd) { bd = f[here - 1]; bx = x - 1; by = y; }
  if (f[here + W] >= 0 && f[here + W] < bd) { bd = f[here + W]; bx = x; by = y + 1; }
  if (here - W >= 0 && f[here - W] >= 0 && f[here - W] < bd) { bd = f[here - W]; bx = x; by = y - 1; }
  const tx = bx + 0.5 + p.ox, ty = by + 0.5 + p.oy;
  moveTo(p, tx, ty, dt, speed);
  return false;
}
function moveTo(p: Pax, tx: number, ty: number, dt: number, speed = SPEED): boolean {
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy), s = speed * dt;
  if (d <= s) { p.x = tx; p.y = ty; p.walked += d; return true; }
  p.x += (dx / d) * s; p.y += (dy / d) * s; p.walked += s;
  return false;
}

type Desk = "checkin" | "security" | "claim" | "customs";
function svcTime(kind: Desk, n: number): number {
  return kind === "checkin" ? 0.5 + 0.12 * n : kind === "security" ? 0.6 + 0.14 * n : kind === "customs" ? 0.55 + 0.13 * n : 1.2 + 0.1 * n;
}
/** International passengers pass passport control, when the airport has one. */
const viaCustoms = (w: World, f: Flight | undefined) => !!f?.intl && infra(w).customs.length > 0;
function enqueue(b: Building, p: Pax, stage: Pax["stage"], now: number) {
  (b.q ??= []).push(p.id);
  p.stage = stage; p.target = b.id; p.since = now;
}

function pickWait(w: World, p: Pax): Building | null {
  const inf = infra(w), here = tileAt(p.x, p.y);
  let best: Building | null = null, bs = Infinity;
  for (const b of inf.seats) {
    const f = fieldTo(w, b)[here];
    if (f < 0) continue;
    const cap = (BDEF[b.type].seats ?? 0) * b.level;
    const full = (b.inside ?? 0) >= cap;
    const s = f + (full ? 60 : 0) + ((b.inside ?? 0) / Math.max(1, cap)) * 6 + (p.id % 5);
    if (s < bs) { bs = s; best = b; }
  }
  return best;
}
function pickTreat(w: World, p: Pax): Building | null {
  const inf = infra(w), here = tileAt(p.x, p.y);
  const kinds: [number, Building[], number][] = [[1, inf.toilets, 0.3], [2, inf.cafe, 0.42], [4, inf.shop, 0.36], [8, inf.lounge, 0.12]];
  for (const [bit, list, chance] of kinds) {
    if (p.visited & bit) continue;
    p.visited |= bit;
    if (!list.length || ((p.id * 2654435761 + bit * 97) >>> 0) / 4294967296 > chance) continue;
    let best: Building | null = null, bs = 26;
    for (const b of list) {
      const f = fieldTo(w, b)[here];
      const d = BDEF[b.type];
      const cap = (d.toilets ?? d.cafe ?? d.shop ?? d.lounge ?? 10);
      if (f < 0 || (b.inside ?? 0) >= cap) continue;
      if (f < bs) { bs = f; best = b; }
    }
    if (best) return best;
  }
  return null;
}

let noRoadDay = 0;

export function stepPax(w: World, dt: number) {
  const now = clock(w), inf = infra(w), map = mapOf(w);
  // people coming for their flights
  for (const f of w.flights) {
    if (f.cargo || f.special === "medical" || f.status === "diverted" || f.status === "cancelled" || f.status === "departed" || f.status === "departing") continue;
    const d = PLANES[f.cls];
    const total = Math.ceil(f.paxOut / d.group);
    if (f.spawned >= total) continue;
    const sched = f.arr + d.turn + 14;
    const due = Math.floor(total * Math.min(1, Math.max(0, (now - (sched - 72)) / 46)));
    while (f.spawned < due) {
      f.spawned++;
      if (!inf.doors.length || !inf.checkin.length) {
        f.missed++; w.stats.missed += d.group; w.stats.satSum += 20 * d.group; w.stats.satN += d.group;
        if (noRoadDay !== w.day) { noRoadDay = w.day; note(w, inf.checkin.length ? "n.noroad" : "n.noterminal", "bad"); }
        continue;
      }
      const door = inf.doors[w.rng.int(inf.doors.length)];
      const p = addPax(w, f, d.group, (door.floor % W) + 0.5, Math.floor(door.floor / W) + 0.5, "toCheckin");
      if (w.flags.accessOver) p.mood -= 8;
      if (inf.carparks.length) earn(w, "parking", 1.5 * d.group);
      if (inf.rail) p.mood += 3; else if (inf.bus) p.mood += 1.5;
    }
  }

  // service desks
  for (const b of inf.checkin.concat(inf.security, inf.claim, inf.customs)) {
    if (!b.q) b.q = [];
    if (!b.serving) b.serving = [];
    for (let k = b.serving.length - 1; k >= 0; k--) {
      const s = b.serving[k];
      if (now < s.until) continue;
      b.serving.splice(k, 1);
      const p = map.get(s.p);
      if (!p) continue;
      b.used = (b.used ?? 0) + p.n;
      if (p.stage === "qCheckin") { p.stage = "toSecurity"; p.target = 0; }
      else if (p.stage === "qSecurity") { p.stage = viaCustoms(w, w.flights.find((f) => f.id === p.flight)) ? "toCustoms" : "toWait"; p.target = 0; }
      else if (p.stage === "qCustoms") { p.stage = p.spent ? "toClaim" : "toWait"; p.target = 0; }
      else if (p.stage === "qClaim") { p.stage = "toExit"; p.target = 0; }
    }
    const n = servers(b);
    while (b.serving.length < n && b.q.length) {
      const id = b.q.shift()!;
      const p = map.get(id);
      if (!p) continue;
      const kind: Desk = p.stage === "qCheckin" ? "checkin" : p.stage === "qSecurity" ? "security" : p.stage === "qCustoms" ? "customs" : "claim";
      const waited = now - p.since;
      const limit = kind === "claim" ? 9 : 7;
      if (waited > limit) p.mood -= Math.min(25, (waited - limit) * 1.4);
      b.serving.push({ p: id, until: now + svcTime(kind, p.n) });
    }
  }

  let removed = false;
  for (const p of w.pax) {
    const f = w.flights.find((f) => f.id === p.flight);
    const here = tileAt(p.x, p.y);
    const onFloor = w.surf[here] === S_FLOOR;
    switch (p.stage) {
      case "toCheckin": case "toSecurity": case "toClaim": case "toCustoms": {
        if (!onFloor) { finish(w, p, p.stage === "toClaim" || p.spent); break; }
        if (p.stage === "toCustoms" && !inf.customs.length) { p.stage = p.spent ? "toClaim" : "toWait"; p.target = 0; break; }
        let b = w.b.get(p.target);
        if (!b) {
          const list = p.stage === "toCheckin" ? inf.checkin : p.stage === "toSecurity" ? inf.security : p.stage === "toCustoms" ? inf.customs : inf.claim;
          b = choose(w, list, p, 1.6) ?? undefined;
          if (!b) {
            // nowhere to go: give up after a while
            if (now - p.since > 12) { p.mood -= 30; if (p.stage !== "toClaim" && !p.spent && f) { f.missed++; w.stats.missed += p.n; } p.stage = "toExit"; }
            break;
          }
          p.target = b.id;
        }
        if (walkField(w, p, fieldTo(w, b), dt)) enqueue(b, p, p.stage === "toCheckin" ? "qCheckin" : p.stage === "toSecurity" ? "qSecurity" : p.stage === "toCustoms" ? "qCustoms" : "qClaim", now);
        break;
      }
      case "qCheckin": case "qSecurity": case "qClaim": case "qCustoms": {
        const back = (): Pax["stage"] => p.stage === "qCheckin" ? "toCheckin" : p.stage === "qSecurity" ? "toSecurity" : p.stage === "qCustoms" ? "toCustoms" : "toClaim";
        const b = w.b.get(p.target);
        if (!b) { p.stage = back(); p.target = 0; break; }
        const si = b.serving?.findIndex((s) => s.p === p.id) ?? -1;
        if (si >= 0) { const [x, y] = serverPos(b, si); moveTo(p, x, y + 0.0, dt); }
        else {
          const k = b.q?.indexOf(p.id) ?? -1;
          if (k < 0) { p.stage = back(); p.target = 0; break; }
          const [x, y] = queuePos(b, k, p.id);
          moveTo(p, x, y, dt, SPEED * 0.8);
        }
        break;
      }
      case "toWait": {
        if (!onFloor) { finish(w, p, false); break; }
        if (f && f.status === "boarding") { p.stage = "toGate"; p.target = 0; break; }
        let b = w.b.get(p.target);
        if (!b) {
          b = pickWait(w, p) ?? undefined;
          if (!b) { p.stage = "wait"; p.target = 0; p.since = now; p.mood -= 6; break; }
          p.target = b.id;
        }
        if (walkField(w, p, fieldTo(w, b), dt)) {
          const d = BDEF[b.type];
          p.stage = "wait"; p.since = now;
          b.inside = (b.inside ?? 0) + p.n;
          const [U, V] = localSize(b);
          const r1 = ((p.id * 2654435761) >>> 0) / 4294967296, r2 = ((p.id * 40503 + 977) % 1000) / 1000;
          [p.tx, p.ty] = local(b, 0.3 + r1 * (U - 0.6), 0.3 + r2 * (V - 0.6));
          if (d.seats && b.inside > d.seats * b.level && !d.shop) p.mood -= 6;
          if (d.toilets) p.mood += 3;
          if (d.cafe) { p.mood += 4; earn(w, "shops", 6 * p.n); }
          if (d.shop) { p.mood += 3; earn(w, "shops", 7.5 * p.n); }
          if (d.lounge) { p.mood += 8; earn(w, "shops", 13 * p.n); }
        }
        break;
      }
      case "wait": {
        const b = w.b.get(p.target);
        if (b) moveTo(p, p.tx, p.ty, dt, SPEED * 0.6);
        const boarding = f && f.status === "boarding";
        const treat = b && !BDEF[b.type].seats || (b && BDEF[b.type].lounge);
        if (boarding) { if (b) b.inside = Math.max(0, (b.inside ?? 0) - p.n); p.stage = "toGate"; p.target = 0; break; }
        if (!f || f.status === "departed") { if (b) b.inside = Math.max(0, (b.inside ?? 0) - p.n); p.stage = "toExit"; p.target = 0; break; }
        if (treat && now - p.since > 3.2 && !(b && BDEF[b.type].lounge)) { b!.inside = Math.max(0, (b!.inside ?? 0) - p.n); p.stage = "toWait"; p.target = 0; break; }
        if (!treat && now - p.since > 1.5 && p.visited !== 15 && onFloor) {
          const t = pickTreat(w, p);
          if (t) { if (b) b.inside = Math.max(0, (b.inside ?? 0) - p.n); p.stage = "toWait"; p.target = t.id; }
        }
        break;
      }
      case "toGate": {
        if (!f || f.status === "departed" || f.status === "departing") { p.stage = "toExit"; break; }
        const st = inf.stands.get(f.stand);
        const tile = st ? (st.gate >= 0 ? st.gate : st.near) : -1;
        if (tile < 0 || !onFloor) { p.stage = "board"; break; }
        const fld = fieldToTile(w, tile);
        if (fld[here] < 0) { p.stage = "board"; p.mood -= 5; break; }
        if (walkField(w, p, fld, dt, SPEED * 1.15)) {
          p.stage = "board";
          if (st && st.bridge) p.mood += 4; else if (f.cls >= 2) p.mood -= 6;
          const late = now - (f.arr + PLANES[f.cls].turn + 14);
          if (late > 10) p.mood -= Math.min(20, late * 0.8);
        }
        break;
      }
      case "board": {
        const plane = f ? w.planes.find((pl) => pl.id === f.plane) : undefined;
        if (!f || !plane || plane.state !== "parked") { finish(w, p, false); break; }
        const far = Math.hypot(plane.x - p.x, plane.y - p.y) > 9;
        if (moveTo(p, plane.x, plane.y, dt, far ? 6 : SPEED * 1.1)) { f.boarded++; finish(w, p, false); }
        break;
      }
      case "deplane": {
        const far = Math.hypot(p.tx - p.x, p.ty - p.y) > 9;
        if (moveTo(p, p.tx, p.ty, dt, far ? 6 : SPEED * 1.1)) { p.stage = viaCustoms(w, f) ? "toCustoms" : "toClaim"; p.target = 0; p.since = now; p.walked = 0; }
        break;
      }
      case "toExit": {
        if (!onFloor) { finish(w, p, true); break; }
        const fld = fieldToDoors(w);
        if (fld[here] < 0) { finish(w, p, true); break; }
        if (walkField(w, p, fld, dt, SPEED * 1.1)) { if (inf.carparks.length) earn(w, "parking", 1.0 * p.n); finish(w, p, true); }
        break;
      }
      case "leave": removed = true; break;
    }
    if ((p.stage as string) === "leave") removed = true;
  }
  if (removed) {
    for (const p of w.pax) if (p.stage === "leave") map.delete(p.id);
    w.pax = w.pax.filter((p) => p.stage !== "leave");
  }
}

export function resetPaxRuntime(w: World) { byId.delete(w); }
