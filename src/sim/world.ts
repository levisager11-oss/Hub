import { Rng, noise2 } from "./rng";
import {
  W, H, BLOCK, BW, BH, ROAD_Y, T_GRASS, T_TREES, T_WATER, T_FIELD, T_TOWN, T_ROCK, S_NONE, S_TAXI, S_APRON, S_ROAD, S_RUNWAY, S_FLOOR, S_HIGHWAY, S_STAND,
  type Building, type Contract, type DayStats, type Diff, type Flight, type GameEvent, type Mode, type Notice, type Pax, type Plane, type Weather,
} from "./types";
import { AIRPORT, BDEF, DIFFS, type Goal, type MapKind } from "./defs";

export interface Outbox { type: "ach" | "score" | "event"; id: string; n?: number }
export interface UndoEntry { ids: number[]; tiles: number[]; trees: number[]; water?: number[]; cost: number; day: number }

export interface StandInfo { entry: number; gate: number; bridge: boolean; near: number; nearDist: number; cargo: boolean; cx: number; cy: number; size: number }
export interface RunwayInfo { id: number; horiz: boolean; x: number; y: number; len: number; grass: boolean }
export interface Infra {
  rev: number;
  roadConn: Uint8Array;
  doors: { floor: number; road: number }[];
  stands: Map<number, StandInfo>;
  runways: RunwayInfo[];
  tower: number; fuel: number; fire: boolean; ils: boolean; deice: number; cargo: number; hangars: number; info: number;
  checkin: Building[]; security: Building[]; claim: Building[]; seats: Building[]; shop: Building[]; cafe: Building[]; toilets: Building[]; lounge: Building[]; customs: Building[];
  carparks: Building[]; bus: number; rail: number;
  access: number;
  upkeep: number;
  fields: Map<string, Int16Array>;
  gatesWithBridge: number;
}

export interface World {
  v: number;
  seed: number; mode: Mode; diff: Diff;
  /** the airport played in "airport" mode ("" otherwise), and its medals so far (0..3) */
  ap: string; medal: number;
  /** a shared airport: the creation it was opened from, and its name */
  from?: string; title?: string;
  terrain: Uint8Array; surf: Uint8Array; obj: Uint16Array; owned: Uint8Array;
  b: Map<number, Building>; nextId: number;
  day: number; time: number;
  money: number; loan: number; rep: number; tier: number;
  contracts: Contract[]; flights: Flight[]; planes: Plane[]; pax: Pax[];
  ids: { flight: number; plane: number; pax: number; contract: number };
  stats: DayStats; history: DayStats[];
  weather: Weather; weatherT: number; wind: number; snow: number; wet: number;
  events: GameEvent[]; notices: Notice[];
  ach: string[]; outbox: Outbox[];
  /** rating: the best average of day points over 7 days in a row */
  best: { score: number; paxDay: number; points: number; flightsDay: number; rating: number };
  flags: Record<string, number>;
  rng: Rng;
  rev: number;
  undo: UndoEntry[];
  occ: Int32Array;
  rwLock: Map<number, number>;
  infra: Infra | null;
  over: "" | "bankrupt" | "daily";
  tut: number;
  dailyKey: string;
  eventsOn: boolean;
  /** seconds of game time played in this save */
  played: number;
  /** offers still to come today */
  offerT: number;
  dailyResult?: { pax: number; ontime: number; sat: number; score: number };
  /** not saved: last approach clearance per runway, generated day, cars and trucks for show */
  rt: { clearT?: number; appr: Record<number, number>; depWait: Record<number, number>; lastArr: Record<number, boolean>; reach: Map<string, boolean>; reachRev: number;
    /** today's diverted flights by cause and where to look, the worst jam spot (tile, seconds), last late-flight note */
    divWhy?: Record<string, number>; divAt?: Record<string, { x: number; y: number }>; jamT?: Map<number, number>; jamSpot?: { t: number; s: number }; lateNote?: number;
    /** where planes slipped past each other today (tile -> times), the worst spot, and when planes last drove each way over a tile */
    meetT?: Map<number, number>; meetSpot?: { t: number; n: number }; flow?: Float64Array; plans?: Map<number, number[]>;
    /** this week's goals, set by the game from the real date: which are done (bits) */
    week?: { key: string; goals: Goal[]; done: number } };
  /** the day flights were last made for */
  genDay: number;
}

export const idx = (x: number, y: number) => y * W + x;
/** seconds since the start of day 1 */
export const clock = (w: World) => (w.day - 1) * 480 + w.time;
export const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
export const blockOf = (x: number, y: number) => Math.floor(y / BLOCK) * BW + Math.floor(x / BLOCK);

export function emptyStats(day: number): DayStats {
  return { day, paxOut: 0, paxIn: 0, flights: 0, onTime: 0, diverted: 0, cargo: 0, satSum: 0, satN: 0, income: {}, cost: {}, missed: 0, goArounds: 0, night: 0 };
}

export interface NewGame { seed: number; mode: Mode; diff: Diff; map?: MapKind; dailyKey?: string; events?: boolean; airport?: string }

export function createWorld(o: NewGame): World {
  const w: World = {
    v: 1, seed: o.seed, mode: o.mode, diff: o.diff, ap: "", medal: 0,
    terrain: new Uint8Array(W * H), surf: new Uint8Array(W * H), obj: new Uint16Array(W * H), owned: new Uint8Array(BW * BH),
    b: new Map(), nextId: 1, day: 1, time: 6 * 20, money: DIFFS[o.diff].startMoney, loan: 0, rep: 50, tier: 1,
    contracts: [], flights: [], planes: [], pax: [], ids: { flight: 1, plane: 1, pax: 1, contract: 1 },
    stats: emptyStats(1), history: [], weather: "clear", weatherT: 600, wind: 1, snow: 0, wet: 0,
    events: [], notices: [], ach: [], outbox: [], best: { score: 0, paxDay: 0, points: 0, flightsDay: 0, rating: 0 }, flags: {},
    rng: new Rng(o.seed ^ 0x9e3779b9), rev: 1, undo: [], occ: new Int32Array(W * H), rwLock: new Map(), infra: null, over: "", tut: 0,
    dailyKey: o.dailyKey ?? "", eventsOn: o.events ?? true, played: 0, offerT: 4,
    rt: { appr: {}, depWait: {}, lastArr: {}, reach: new Map(), reachRev: 0 }, genDay: 0,
  };
  const ap = o.mode === "airport" ? AIRPORT[o.airport ?? ""] : undefined;
  if (o.mode === "airport" && !ap) throw new Error("unknown airport");
  genMap(w, ap ? ap.map : o.map ?? "meadow");
  if (ap) {
    w.ap = ap.id; w.money = ap.money; w.tier = ap.tier; w.rep = 55;
    w.owned.fill(0);
    for (const [bx, by] of ap.land) w.owned[by * BW + bx] = 1;
  }
  if (o.mode === "sandbox") { w.money = 5_000_000; w.tier = 8; for (let i = 0; i < w.owned.length; i++) if (Math.floor(i / BW) < BH - 0) w.owned[i] = 1; }
  if (o.mode === "daily") { w.money = 150000; w.tier = 4; w.rep = 60; for (let by = 3; by < BH; by++) for (let bx = 2; bx <= 8; bx++) w.owned[by * BW + bx] = 1; }
  return w;
}

export function genMap(w: World, kind: string) {
  const n1 = noise2(w.seed), n2 = noise2(w.seed ^ 0x51ed27), n3 = noise2(w.seed ^ 0xabc123);
  const treeAmt = kind === "forest" ? 0.52 : kind === "lakes" ? 0.6 : kind === "freight" ? 0.7 : 0.63;
  const lakeAmt = kind === "lakes" ? 0.26 : kind === "forest" ? 0.16 : kind === "freight" ? 0.1 : 0.17;
  const cx = 88, cy = 84;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y);
    let t = T_GRASS;
    if (y >= ROAD_Y + 2) t = n3(x / 9, y / 3) > 0.45 ? T_TOWN : T_FIELD;
    else if (y >= ROAD_Y) t = T_GRASS;
    else if (kind === "island") {
      // the sea, an island in the middle, a strip of coast along the highway and a sand bar to it
      const e = Math.hypot((x - 88) / 31, (y - 70) / 17) + (n1(x / 7, y / 7) - 0.5) * 0.28;
      const coast = y >= 101 + (n2(x / 6, 3) - 0.5) * 4;
      const bar = Math.abs(x - 93 + (n2(y / 5, 9) - 0.5) * 2) <= 1.6 && y > 80;
      if (e < 1 || coast || bar) t = e < 0.85 && n2(x / 5, y / 5) > 0.74 ? T_TREES : T_GRASS;
      else t = T_WATER;
    } else if (kind === "valley") {
      // a valley between rock walls, with woods on the slopes and a mountain lake
      const wob = (n1(y / 9, 1) - 0.5) * 8, top = 34 + (n2(x / 11, 2) - 0.5) * 14;
      const l = 52 + wob, r = 124 + (n1(y / 9, 5) - 0.5) * 8;
      const edge = Math.min(x - l, r - x, y - top);
      if (edge < 0) t = T_ROCK;
      else if (edge < 4 + n3(x / 4, y / 4) * 4) t = T_TREES;
      else if (n1(x / 14, y / 10) < 0.2 && y < 60) t = T_WATER;
    } else if (kind === "city") {
      // houses all round a field the airport keeps
      const inX = x >= 58 && x <= 118, inY = y >= 50;
      const ring = Math.min(x - 58, 118 - x, y - 50);
      if (!inX || !inY) t = T_TOWN;
      else if (ring < 2) t = T_TREES;
      else if (ring < 5 && n3(x / 3, y / 3) > 0.6) t = T_TREES;
    } else {
      // distance from the starting plot keeps lakes and thick woods away from it
      const d = Math.hypot((x - cx) / 1.5, y - cy);
      const far = Math.min(1, Math.max(0, (d - 26) / 26));
      const lake = n1(x / 26, y / 22) * 0.75 + n2(x / 9, y / 9) * 0.25;
      const tree = n2(x / 13, y / 11) * 0.7 + n3(x / 4, y / 4) * 0.3;
      if (lake < lakeAmt * far) t = T_WATER;
      else if (tree > treeAmt + (1 - far) * 0.22) t = T_TREES;
      else if (kind === "freight" && (x < 40 || x > 136 || y < 40) && n3(x / 9, y / 9) > 0.3) t = T_FIELD;
    }
    w.terrain[i] = t;
    if (y === ROAD_Y || y === ROAD_Y + 1) w.surf[i] = S_HIGHWAY;
  }
  // start land: 3×3 blocks above the highway in the middle
  for (let by = BH - 3; by < BH; by++) for (let bx = 4; bx <= 6; bx++) w.owned[by * BW + bx] = 1;
}

/** Ground that can never be built on. */
export const solid = (t: number) => t === T_ROCK || t === T_TOWN;

export function ownedAt(w: World, x: number, y: number) { return w.owned[blockOf(x, y)] === 1; }

export function note(w: World, key: string, kind: Notice["kind"] = "info", args?: Notice["args"], x?: number, y?: number) {
  w.notices.push({ t: w.day * 1000 + w.time, key, kind, args, x, y });
  if (w.notices.length > 40) w.notices.shift();
}

export function earn(w: World, what: string, amount: number) {
  if (!amount) return;
  const a = amount * DIFFS[w.diff].income;
  if (w.mode !== "sandbox") w.money += a;
  w.stats.income[what] = (w.stats.income[what] ?? 0) + a;
}
export function pay(w: World, what: string, amount: number, scaled = true) {
  if (!amount) return;
  const a = scaled ? amount * DIFFS[w.diff].cost : amount;
  if (w.mode !== "sandbox") w.money -= a;
  w.stats.cost[what] = (w.stats.cost[what] ?? 0) + a;
}
export function unlock(w: World, id: string) {
  if (w.mode === "sandbox") return;
  // the daily challenge starts with a big head start: only its own badges count there
  if (w.mode === "daily" && !id.startsWith("daily")) return;
  if (w.ach.includes(id)) return;
  w.ach.push(id);
  w.outbox.push({ type: "ach", id });
}
export function stat(w: World, id: string) { w.outbox.push({ type: "event", id }); }

/** Footprint of a building type at a rotation. */
export function footprint(type: string, rot: number): [number, number] {
  const d = BDEF[type];
  return d.rot && d.w !== d.h && (rot & 1) ? [d.h, d.w] : [d.w, d.h];
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export function infra(w: World): Infra {
  if (w.infra && w.infra.rev === w.rev) return w.infra;
  const roadConn = new Uint8Array(W * H);
  // roads reachable from the highway
  const queue: number[] = [];
  for (let x = 0; x < W; x++) { const i = idx(x, ROAD_Y); roadConn[i] = 1; queue.push(i); }
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi], x = i % W, y = (i - x) / W;
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny)) continue;
      const j = idx(nx, ny);
      if (roadConn[j] || (w.surf[j] !== S_ROAD && w.surf[j] !== S_HIGHWAY)) continue;
      roadConn[j] = 1; queue.push(j);
    }
  }
  const doors: Infra["doors"] = [];
  for (let i = 0; i < W * H; i++) {
    if (w.surf[i] !== S_FLOOR) continue;
    const x = i % W, y = (i - x) / W;
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy;
      if (inMap(nx, ny) && roadConn[idx(nx, ny)]) { doors.push({ floor: i, road: idx(nx, ny) }); break; }
    }
  }
  const inf: Infra = {
    rev: w.rev, roadConn, doors, stands: new Map(), runways: [], tower: 0, fuel: 0, fire: false, ils: false, deice: 0, cargo: 0, hangars: 0, info: 0,
    checkin: [], security: [], claim: [], seats: [], shop: [], cafe: [], toilets: [], lounge: [], customs: [], carparks: [], bus: 0, rail: 0, access: 0, upkeep: 0,
    fields: new Map(), gatesWithBridge: 0,
  };
  const cargoB: Building[] = [];
  for (const b of w.b.values()) if (b.type === "cargo") cargoB.push(b);
  let paintUp = 0;
  for (let i = 0; i < W * H; i++) {
    const s = w.surf[i];
    if (s === S_TAXI) paintUp += BDEF.taxiway.upkeep;
    else if (s === S_APRON) paintUp += BDEF.apron.upkeep;
    else if (s === S_ROAD) paintUp += BDEF.road.upkeep;
    else if (s === S_FLOOR && !w.obj[i]) paintUp += BDEF.corridor.upkeep;
  }
  inf.upkeep = paintUp;
  for (const b of w.b.values()) {
    const d = BDEF[b.type];
    inf.upkeep += d.tool === "runway" ? d.upkeep * Math.max(b.w, b.h) : d.upkeep * (1 + 0.6 * (b.level - 1));
    if (d.tool === "runway") inf.runways.push({ id: b.id, horiz: b.w > b.h, x: b.x, y: b.y, len: Math.max(b.w, b.h), grass: b.type === "runway_grass" });
    if (b.type === "tower") inf.tower = Math.max(inf.tower, b.level);
    if (b.type === "fuel") inf.fuel = Math.max(inf.fuel, b.level);
    if (b.type === "fire") inf.fire = true;
    if (b.type === "ils") inf.ils = true;
    if (b.type === "deice") inf.deice++;
    if (b.type === "cargo") inf.cargo++;
    if (b.type === "hangar") inf.hangars++;
    if (b.type === "info") inf.info++;
    if (b.type === "carpark") inf.carparks.push(b);
    if (b.type === "busstop") inf.bus++;
    if (b.type === "rail") inf.rail++;
    if (d.checkin) inf.checkin.push(b);
    if (d.security) inf.security.push(b);
    if (d.claim) inf.claim.push(b);
    if (d.seats) inf.seats.push(b);
    if (d.shop) inf.shop.push(b);
    if (d.cafe) inf.cafe.push(b);
    if (d.toilets) inf.toilets.push(b);
    if (d.lounge) inf.lounge.push(b);
    if (d.customs) inf.customs.push(b);
    if (d.stand !== undefined) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      // tail edge: opposite the nose
      const tail = (b.rot + 2) & 3;
      const edge = (side: number): number[] => {
        const out: number[] = [];
        if (side === 0) for (let x = b.x; x < b.x + b.w; x++) out.push(b.y - 1 >= 0 ? idx(x, b.y - 1) : -1);
        if (side === 2) for (let x = b.x; x < b.x + b.w; x++) out.push(b.y + b.h < H ? idx(x, b.y + b.h) : -1);
        if (side === 3) for (let y = b.y; y < b.y + b.h; y++) out.push(b.x - 1 >= 0 ? idx(b.x - 1, y) : -1);
        if (side === 1) for (let y = b.y; y < b.y + b.h; y++) out.push(b.x + b.w < W ? idx(b.x + b.w, y) : -1);
        return out;
      };
      const pickMid = (tiles: number[], ok: (i: number) => boolean) => {
        let best = -1, bd = 99;
        const mid = (tiles.length - 1) / 2;
        tiles.forEach((t, k) => { if (t >= 0 && ok(t) && Math.abs(k - mid) < bd) { bd = Math.abs(k - mid); best = t; } });
        return best;
      };
      const entry = pickMid(edge(tail), (t) => w.surf[t] === S_TAXI || w.surf[t] === S_APRON);
      const gate = pickMid(edge(b.rot), (t) => w.surf[t] === S_FLOOR);
      // nearest floor tile for walking out to remote stands
      let near = gate, nearDist = gate >= 0 ? 0 : 99;
      if (gate < 0) {
        const R = 16;
        for (let y = Math.max(0, b.y - R); y < Math.min(H, b.y + b.h + R); y++) for (let x = Math.max(0, b.x - R); x < Math.min(W, b.x + b.w + R); x++) {
          if (w.surf[idx(x, y)] !== S_FLOOR) continue;
          const dd = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (dd < nearDist) { nearDist = dd; near = idx(x, y); }
        }
      }
      const cargo = cargoB.some((c) => Math.hypot(c.x + c.w / 2 - cx, c.y + c.h / 2 - cy) < 14);
      inf.stands.set(b.id, { entry, gate, bridge: gate >= 0 && d.stand! >= 1, near, nearDist, cargo, cx, cy, size: d.stand! });
      if (gate >= 0 && d.stand! >= 1) inf.gatesWithBridge++;
    }
  }
  inf.access = 250 + inf.doors.length * 30 + inf.carparks.reduce((s, c) => s + 500 * c.level, 0) + inf.bus * 1800 + inf.rail * 12000;
  w.infra = inf;
  return inf;
}

/** Walking distances over terminal floor to a set of tiles (BFS, 8 directions without cutting corners). -1 = no way. */
export function field(w: World, key: string, targets: () => number[]): Int16Array {
  const inf = infra(w);
  let f = inf.fields.get(key);
  if (f) return f;
  f = new Int16Array(W * H).fill(-1);
  const q: number[] = [];
  for (const t of targets()) if (t >= 0 && w.surf[t] === S_FLOOR && f[t] < 0) { f[t] = 0; q.push(t); }
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = i % W, y = (i - x) / W, d = f[i];
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny)) continue;
      const j = idx(nx, ny);
      if (f[j] >= 0 || w.surf[j] !== S_FLOOR) continue;
      f[j] = d + 1; q.push(j);
    }
  }
  inf.fields.set(key, f);
  return f;
}
export function tilesOf(b: Building): number[] {
  const out: number[] = [];
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) out.push(idx(x, y));
  return out;
}
export const fieldTo = (w: World, b: Building) => field(w, "b" + b.id, () => tilesOf(b));
export const fieldToTile = (w: World, t: number) => field(w, "t" + t, () => [t]);
export const fieldToDoors = (w: World) => field(w, "doors", () => infra(w).doors.map((d) => d.floor));

export { S_NONE, S_TAXI, S_APRON, S_ROAD, S_RUNWAY, S_FLOOR, S_HIGHWAY, S_STAND, T_TREES, T_WATER, T_ROCK, T_FIELD };
