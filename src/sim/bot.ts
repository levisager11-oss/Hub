// A scripted player for balance runs and tests. It builds a fixed, sensible layout step by step
// as money allows, accepts the contracts it can serve, and reports when each tier was reached.
import { BDEF, PLANES } from "./defs";
import { bulldozeAt, buyLand, checkPaint, checkPlace, checkRunway, lineTiles, paint, place, placeRunway, rectTiles, upgrade, upgradeCost } from "./build";
import { acceptContract, blockers, cancelContract, dayLoad, dayNumbers, decide, declineOffer, makeOffer, step, takeLoan } from "./sim";
import { DT, BW, HOUR, W, S_NONE, T_WATER, type Diff } from "./types";
import { createWorld, infra, ownedAt, solid, type World } from "./world";

type Step = { tier: number; name: string; run: (w: World) => boolean; cost: (w: World) => number };

const P = (type: string, x: number, y: number, rot = 0, tier = 1): Step => ({
  tier: Math.max(tier, BDEF[type].tier), name: `${type}@${x},${y}`,
  run: (w) => !!place(w, type, x, y, rot) || [...w.b.values()].some((b) => b.type === type && b.x === x && b.y === y),
  cost: (w) => checkPlace(w, type, x, y, rot).cost,
});
const L = (type: string, x0: number, y0: number, x1: number, y1: number, tier = 1): Step => ({
  tier: Math.max(tier, BDEF[type].tier), name: `${type} line`,
  run: (w) => { const t = lineTiles(x0, y0, x1, y1); const c = checkPaint(w, type, t); if (!c.tiles.length) return true; return paint(w, type, t) > 0; },
  cost: (w) => checkPaint(w, type, lineTiles(x0, y0, x1, y1)).cost,
});
const R = (type: string, x0: number, y0: number, x1: number, y1: number, tier = 1): Step => ({
  tier: Math.max(tier, BDEF[type].tier), name: `${type} rect`,
  run: (w) => { const t = rectTiles(x0, y0, x1, y1); const c = checkPaint(w, type, t); if (!c.tiles.length) return true; return paint(w, type, t) > 0; },
  cost: (w) => checkPaint(w, type, rectTiles(x0, y0, x1, y1)).cost,
});
/** Replace the runway in rows 66–67 by a longer or better one. Waits until no plane uses it. */
const RW = (type: string, x0: number, x1: number, tier: number): Step => ({
  tier, name: `${type} ${x0}-${x1}`,
  run: (w) => {
    const old = [...w.b.values()].find((b) => BDEF[b.type].tool === "runway" && b.y === 66);
    if (old && old.type === type && old.x === x0 && old.w === x1 - x0 + 1) return true;
    // only knock the old one down when the new one fits (water, rock or houses may be in the way)
    for (let x = x0; x <= x1; x++) for (const y of [66, 67]) {
      const i = y * W + x;
      if (!ownedAt(w, x, y) || w.terrain[i] === T_WATER || solid(w.terrain[i]) || (w.obj[i] ? w.obj[i] !== old?.id : w.surf[i] !== S_NONE)) return false;
    }
    if (old) {
      if (w.planes.length) return false;
      if (bulldozeAt(w, old.x, old.y) < 0) return false;
    }
    return !!placeRunway(w, type, x0, 66, x1, 66);
  },
  cost: (w) => checkRunway(w, type, x0, 66, x1, 66).cost * 1.0,
});
const RW2 = (x0: number, y: number, x1: number, tier: number): Step => ({
  tier, name: `second runway ${x0}-${x1}`,
  run: (w) => [...w.b.values()].some((b) => BDEF[b.type].tool === "runway" && b.y === y) || !!placeRunway(w, "runway", x0, y, x1, y),
  cost: (w) => checkRunway(w, "runway", x0, y, x1, y).cost,
});
const LAND = (bx: number, by: number, tier: number): Step => ({
  tier, name: `land ${bx},${by}`, run: (w) => !!w.owned[by * BW + bx] || buyLand(w, by * BW + bx), cost: () => 14000,
});
const UP = (type: string, n: number, level: number, tier: number): Step => ({
  tier, name: `upgrade ${type}#${n} to ${level}`,
  run: (w) => { const b = [...w.b.values()].filter((b) => b.type === type)[n]; if (!b) return true; if (b.level >= level) return true; upgrade(w, b.id); return b.level >= level; },
  cost: (w) => { const b = [...w.b.values()].filter((b) => b.type === type)[n]; return b ? upgradeCost(b) : 0; },
});

export const PLAN: Step[] = [
  // tier 1: a grass strip, two stands, a hut and a road
  RW("runway_grass", 66, 89, 1),
  L("taxiway", 72, 68, 72, 71), L("taxiway", 66, 71, 82, 71),
  P("stand_s", 68, 72, 2), P("hut", 68, 75), L("road", 69, 77, 69, 106),
  P("stand_s", 72, 72, 2), P("fuel", 80, 73),
  P("stand_s", 76, 72, 2),
  // tier 2: asphalt, a real terminal, a tower
  RW("runway", 64, 103, 2),
  L("taxiway", 65, 68, 65, 71, 2), L("taxiway", 102, 68, 102, 71, 2), L("taxiway", 82, 71, 111, 71, 2), L("taxiway", 86, 68, 86, 71, 2),
  P("tower", 84, 73, 0, 2),
  L("corridor", 71, 75, 79, 75, 2), P("checkin", 71, 76, 0, 2), P("security", 75, 76, 0, 2), P("toilets", 78, 76, 0, 2),
  P("concourse", 71, 79, 0, 2), P("carpark", 64, 79, 0, 2),
  // tier 3: jets
  P("stand_m", 88, 72, 2, 3), L("corridor", 79, 76, 104, 76, 3), P("baggage", 80, 77, 0, 3), P("concourse", 84, 77, 0, 3),
  L("corridor", 84, 80, 99, 80, 3), L("road", 80, 81, 100, 81, 3), L("road", 100, 82, 100, 106, 3),
  P("stand_m", 92, 72, 2, 3), P("security", 92, 77, 0, 3), P("checkin", 95, 77, 0, 3), UP("fuel", 0, 2, 3),
  RW("runway", 64, 111, 3), L("taxiway", 110, 68, 110, 71, 3),
  P("shop", 88, 77, 0, 3), P("cafe", 90, 77, 0, 3), P("stand_m", 96, 72, 2, 3), P("stand_m", 100, 72, 2, 3),
  P("hangar", 104, 77, 0, 3), UP("checkin", 0, 2, 3), UP("security", 0, 2, 3),
  // tier 4
  L("corridor", 105, 76, 111, 76, 4), P("stand_m", 104, 72, 2, 4), P("stand_m", 108, 72, 2, 4),
  UP("tower", 0, 2, 4), LAND(4, 3, 4), LAND(5, 3, 4), LAND(6, 3, 4), RW2(66, 61, 109, 4), L("taxiway", 72, 63, 72, 65, 4), L("taxiway", 102, 63, 102, 65, 4),
  // a second taxiway beside the first, so arrivals and departures each get their own way
  L("taxiway", 65, 69, 111, 69, 4), L("taxiway", 86, 63, 86, 65, 4), L("taxiway", 94, 63, 94, 71, 4),
  P("fire", 64, 83, 0, 4), P("ils", 64, 87, 0, 4), P("busstop", 96, 82, 0, 4),
  UP("checkin", 1, 3, 4), UP("security", 1, 3, 4), UP("baggage", 0, 3, 4), UP("concourse", 1, 3, 4), P("carpark", 102, 82, 0, 4), P("deice", 64, 91, 0, 4),
  P("info", 99, 77, 0, 4), UP("checkin", 0, 3, 4), UP("security", 0, 3, 4),
  // tier 5: land to the east and west, a long runway, wide-bodies, cargo
  LAND(7, 4, 5), LAND(3, 4, 5), LAND(7, 5, 5), LAND(8, 4, 5), LAND(2, 4, 5), LAND(8, 5, 5),
  RW("runway", 34, 141, 5),
  L("taxiway", 35, 68, 35, 71, 5), L("taxiway", 35, 71, 65, 71, 5), L("taxiway", 111, 71, 141, 71, 5), L("taxiway", 140, 68, 140, 71, 5), L("taxiway", 120, 68, 120, 71, 5), L("taxiway", 35, 69, 65, 69, 5), L("taxiway", 111, 69, 141, 69, 5),
  P("stand_l", 112, 72, 2, 5), L("corridor", 111, 77, 111, 78, 5), L("corridor", 112, 78, 124, 78, 5), UP("fuel", 0, 3, 5),
  P("stand_l", 118, 72, 2, 5), P("lounge", 112, 79, 0, 5), P("concourse", 115, 79, 0, 5), P("baggage", 119, 79, 0, 5),
  P("cargo", 134, 73, 0, 5), P("stand_m", 130, 72, 2, 5), P("stand_m", 126, 72, 2, 5),
  P("security", 123, 79, 0, 5), P("checkin", 126, 79, 0, 5), L("corridor", 112, 83, 130, 83, 5), L("corridor", 112, 82, 112, 82, 5), L("road", 101, 84, 131, 84, 5),
  UP("security", 2, 3, 5), UP("checkin", 2, 3, 5), UP("baggage", 1, 3, 5), UP("concourse", 0, 3, 5), UP("concourse", 2, 3, 5), UP("carpark", 0, 3, 5), UP("carpark", 1, 3, 5),
  // tier 6: jumbos, a second runway
  LAND(8, 5, 6), LAND(6, 3, 6), LAND(5, 3, 6), LAND(7, 3, 6), LAND(4, 3, 6), LAND(8, 3, 6), LAND(3, 3, 6),
  UP("tower", 0, 3, 6),
  P("stand_xl", 136, 78, 3, 6),
];

/** The first few steps, for tests: a working grass airfield. */
export function starter(w: World) {
  for (const s of PLAN.slice(0, 8)) s.run(w);
}

export interface BotResult { diff: Diff; medalDay?: number[]; tierDay: number[]; days: number; money: number; minMoney: number; bankrupt: boolean; lastPax: number; lastSat: number; lastOnTime: number; score: number; jams: number; diverted: number; stuck: number; avgOnTime?: number; flights30?: number; log: string[] }

export function runBot(diff: Diff, days: number, seed = 5, verbose = false, probe?: (w: World) => void, mode: "career" | "daily" = "career", airport?: string): BotResult {
  const w = createWorld({ seed, mode: airport ? "airport" : mode, diff, airport });
  const res: BotResult = { diff, tierDay: [1], days: 0, money: 0, minMoney: w.money, bankrupt: false, lastPax: 0, lastSat: 0, lastOnTime: 0, score: 0, jams: 0, diverted: 0, stuck: 0, log: [] };
  let pi = 0, tick = 0, lastDay = 1, diverted = 0;
  while (w.day <= days && !w.over) {
    step(w, DT);
    tick++;
    if (w.day !== lastDay) {
      lastDay = w.day;
      const h = w.history[w.history.length - 1], n = dayNumbers(h);
      diverted += h.diverted;
      if (verbose) res.log.push(`day ${h.day} tier ${w.tier} money ${Math.round(w.money)} pax ${n.pax} flights ${h.flights} ontime ${Math.round(n.ontime)} sat ${Math.round(n.sat)} div ${h.diverted} ga ${h.goArounds} missed ${h.missed} inc ${Math.round(n.income)} cost ${Math.round(n.cost)} rep ${Math.round(w.rep)} contracts ${w.contracts.filter((c) => c.active).length} step ${pi}/${PLAN.length} ${PLAN[pi]?.name ?? ""}`);
      res.lastPax = n.pax; res.lastSat = n.sat; res.lastOnTime = n.ontime;
      while (res.tierDay.length < w.tier) res.tierDay.push(w.day);
      if (airport) { res.medalDay ??= []; while (res.medalDay.length < w.medal) res.medalDay.push(w.day); }
    }
    res.minMoney = Math.min(res.minMoney, w.money);
    if (tick % 45 !== 0) continue;
    probe?.(w);
    // events: say yes when a stand is free
    for (let i = w.events.length - 1; i >= 0; i--) decide(w, i, 0);
    // build the next step when it is unlocked and there is money left over
    for (let k = 0; k < 3 && pi < PLAN.length; k++) {
      const s = PLAN[pi];
      if (s.tier > w.tier) break;
      const cost = s.cost(w);
      const reserve = diff === "hard" ? 3000 : 1500;
      if (w.money < cost + reserve) {
        // borrow for things that unlock income, when not deep in debt
        if (cost > 8000 && w.loan < 30000 && w.money > cost * 0.5 && takeLoan(w, 10000)) continue;
        break;
      }
      if (s.run(w)) pi++; else break;
    }
    // contracts: take what can be served without overfilling the stands
    const inf = infra(w);
    for (const c of w.contracts.filter((c) => !c.active)) {
      if (blockers(w, c).length) continue;
      const size = PLANES[c.cls].stand;
      let stands = 0;
      for (const s of inf.stands.values()) if (s.size >= size && s.size <= size + (size === 0 ? 0 : 1)) stands++;
      const flights = w.contracts.filter((x) => x.active && PLANES[x.cls].stand === size).reduce((s, x) => s + x.slots.length, 0);
      if (flights + c.slots.length > stands * (size === 0 ? 4 : 3)) continue;
      // like a player who reads the hint: no more flights than the runways take; small planes make room for bigger ones
      let ld = dayLoad(w);
      for (let n = 0; n < 2 && ld.flights + c.slots.length > ld.cap * 1.1; n++) {
        const small = w.contracts.filter((x) => x.active && !x.cargo && x.cls < c.cls - (c.cls >= 4 ? 0 : 1)).sort((a, b) => a.cls - b.cls)[0];
        if (!small) break;
        cancelContract(w, small.id); ld = dayLoad(w);
      }
      if (ld.flights + c.slots.length > ld.cap * 1.1) continue;
      // ... and into a quieter part of the day when its own hours would make a rush
      const lim = Math.max(2, inf.runways.length * 2);
      let band: "any" | "morning" | "midday" | "evening" = "any";
      if (!c.cargo && c.slots.some((h) => ld.hours[h] + c.slots.filter((x) => x === h).length > lim)) {
        const sum = (a: number, b: number) => { let n = 0; for (let h = a; h <= b; h++) n += ld.hours[h]; return n / (b - a + 1); };
        const opts: ["morning" | "midday" | "evening", number][] = [["morning", sum(6, 10)], ["midday", sum(11, 15)], ["evening", sum(16, 21)]];
        band = opts.sort((x, y) => x[1] - y[1])[0][0];
      }
      acceptContract(w, c.id, band);
    }
  }
  res.days = w.day; res.money = Math.round(w.money); res.bankrupt = w.over === "bankrupt"; res.score = w.best.score; res.jams = w.flags.jams ?? 0; res.diverted = diverted;
  res.stuck = w.planes.filter((p) => p.wait > 90).length;
  { let f = 0, o = 0; for (const h of w.history) { f += h.flights + h.diverted; o += h.onTime; } res.avgOnTime = f ? Math.round((o / f) * 100) : 0; res.flights30 = f; }
  return res;
}

/** A finished, busy airport for the menu and for pictures. */
export function demoWorld(seed = 3, hour = 17.4, warm = 240, load = 2.5): World {
  const d = demoBuild(seed, hour, warm, load);
  demoWarm(d, Infinity);
  return d.w;
}
/** The airport built and its airlines signed, with `steps` steps of warm-up still to run (`demoWarm`).
 *  The menu runs them a few at a time, so it answers taps while its airport gets going. */
export interface DemoJob { w: World; steps: number }
export function demoBuild(seed = 3, hour = 17.4, warm = 240, load = 2.5): DemoJob {
  const w = createWorld({ seed, mode: "sandbox", diff: "relaxed", events: false });
  for (const s of PLAN) s.run(w);
  w.rep = 88;
  const inf = infra(w);
  for (let i = 0; i < 90; i++) {
    const c = makeOffer(w);
    if (!c) break;
    const size = PLANES[c.cls].stand;
    let stands = 0;
    for (const s of inf.stands.values()) if (s.size === size || (size > 0 && s.size === size + 1)) stands++;
    const flights = w.contracts.filter((x) => x.active && PLANES[x.cls].stand === size).reduce((s, x) => s + x.slots.length, 0);
    if (!blockers(w, c).length && flights + c.slots.length <= stands * load) acceptContract(w, c.id); else declineOffer(w, c.id);
  }
  w.time = Math.max(0, hour * HOUR - warm);
  w.flights = []; w.genDay = 0;
  return { w, steps: Math.max(0, Math.ceil(warm / DT)) };
}
/** Runs up to `max` more steps of the warm-up; true once it is done and the airport is ready to show. */
export function demoWarm(d: DemoJob, max: number): boolean {
  const n = Math.min(d.steps, max);
  for (let i = 0; i < n; i++) step(d.w, DT);
  d.steps -= n;
  if (d.steps > 0) return false;
  d.w.notices = []; d.w.outbox = []; d.w.tut = 99;
  return true;
}
