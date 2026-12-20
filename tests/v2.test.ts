import { describe, expect, it } from "vitest";
import { AIRPORTS, AIRPORT, BDEF, PLANES, TIERS, weekGoals, type Goal } from "../src/sim/defs";
import { checkPaint, checkPlace, paint, place, rectTiles, undo } from "../src/sim/build";
import { curfew } from "../src/sim/flights";
import { deserialize, serialize } from "../src/sim/save";
import { layoutOf, worldFromLayout } from "../src/sim/share";
import { acceptContract, blockers, makeOffer, maxClass, medalProgress, step, weekRating } from "../src/sim/sim";
import { PLAN } from "../src/sim/bot";
import { BLOCK, BW, DAY, DT, H, HOUR, ROAD_Y, S_FLOOR, T_ROCK, T_TOWN, T_WATER, W, type Contract } from "../src/sim/types";
import { createWorld, emptyStats, idx, infra, solid, type World } from "../src/sim/world";

/** The longest run of 2 rows of buildable ground on owned land (or on all land when `all`). */
function longestStrip(w: World, all = false): number {
  let best = 0;
  for (let y = 0; y < ROAD_Y - 1; y++) {
    let run = 0;
    for (let x = 0; x < W; x++) {
      const ok = [0, 1].every((d) => {
        const i = idx(x, y + d), b = Math.floor((y + d) / BLOCK) * BW + Math.floor(x / BLOCK);
        return (all || w.owned[b]) && w.terrain[i] !== T_WATER && !solid(w.terrain[i]);
      });
      run = ok ? run + 1 : 0;
      best = Math.max(best, run);
    }
  }
  return best;
}
/** Ends the day with these numbers. */
function endDayWith(w: World, s: Partial<ReturnType<typeof emptyStats>>) {
  Object.assign(w.stats, s);
  w.time = DAY - DT / 2;
  step(w, DT);
}

describe("airports", () => {
  it("each map has its own ground and room for the runways its planes need", () => {
    for (const a of AIRPORTS) {
      const w = createWorld({ seed: 31, mode: "airport", diff: "normal", airport: a.id });
      expect(w.tier).toBe(a.tier);
      expect(w.money).toBe(a.money);
      const count = (t: number) => { let n = 0; for (let i = 0; i < W * ROAD_Y; i++) if (w.terrain[i] === t) n++; return n; };
      if (a.map === "island") expect(count(T_WATER)).toBeGreaterThan(W * ROAD_Y * 0.5);
      if (a.map === "valley") expect(count(T_ROCK)).toBeGreaterThan(2000);
      if (a.map === "city") expect(count(T_TOWN)).toBeGreaterThan(5000);
      // a runway for a mid-size jet fits on the land you start with; the biggest planes of its class fit once land is bought (or filled in)
      expect(longestStrip(w), a.id).toBeGreaterThanOrEqual(PLANES[2].runway);
      if (a.map !== "island") expect(longestStrip(w, true), a.id).toBeGreaterThanOrEqual(PLANES[maxClass(w)].runway);
    }
  });
  it("wins medals in order, pays for them and keeps them in the save", () => {
    const w = createWorld({ seed: 3, mode: "airport", diff: "normal", airport: "island" });
    const money = w.money;
    expect(medalProgress(w).length).toBe(AIRPORT.island.medals[0].length);
    endDayWith(w, { paxIn: 800, paxOut: 700, flights: 9, onTime: 9, satSum: 80 * 100, satN: 100 });
    expect(w.medal).toBe(1);
    expect(w.money).toBeGreaterThan(money + 20000);
    expect(w.outbox.some((o) => o.id === "_medal")).toBe(true);
    // a great day takes silver and gold at once
    w.contracts.push(...[0, 1, 2, 3].map((k) => ({ id: 900 + k, airline: k, cls: 0, cargo: false, slots: [8], pay: 1, mood: 70, since: 1, active: true, expires: 0, minRating: 0, needsGate: false, cities: [0] }) as Contract));
    endDayWith(w, { paxIn: 4000, paxOut: 3000, flights: 40, onTime: 40, satSum: 80 * 1000, satN: 1000 });
    expect(w.medal).toBe(3);
    expect(w.ach).toContain("medal-gold");
    expect(medalProgress(w)).toEqual([]);
    expect(w.outbox.some((o) => o.type === "score" && o.id === "island")).toBe(true);
    const w2 = deserialize(serialize(w))!;
    expect(w2.mode).toBe("airport");
    expect(w2.ap).toBe("island");
    expect(w2.medal).toBe(3);
  });
  it("the city airport keeps its nights quiet", () => {
    const w = createWorld({ seed: 5, mode: "airport", diff: "normal", airport: "city" });
    w.time = 23.5 * HOUR; expect(curfew(w)).toBe(true);
    w.time = 12 * HOUR; expect(curfew(w)).toBe(false);
    for (let i = 0; i < 40; i++) { const c = makeOffer(w); if (c) { for (const h of c.slots) expect(h).toBeLessThanOrEqual(19); w.contracts = w.contracts.filter((x) => x !== c); } }
    const other = createWorld({ seed: 5, mode: "airport", diff: "normal", airport: "island" });
    other.time = 23.5 * HOUR; expect(curfew(other)).toBe(false);
  });
  it("the freight hub mostly gets freight offers", () => {
    const w = createWorld({ seed: 9, mode: "airport", diff: "normal", airport: "freight" });
    let cargo = 0, n = 0;
    for (let i = 0; i < 60; i++) { const c = makeOffer(w); if (c) { n++; if (c.cargo) cargo++; w.contracts = w.contracts.filter((x) => x !== c); } }
    expect(cargo / n).toBeGreaterThan(0.5);
  });
});

describe("landfill", () => {
  it("turns your water into land, and undo brings the water back", () => {
    const w = createWorld({ seed: 31, mode: "airport", diff: "normal", airport: "island" });
    let at = -1;
    for (let i = 0; i < W * ROAD_Y && at < 0; i++) { const x = i % W, y = Math.floor(i / W); if (w.terrain[i] === T_WATER && w.owned[Math.floor(y / BLOCK) * BW + Math.floor(x / BLOCK)]) at = i; }
    expect(at).toBeGreaterThanOrEqual(0);
    const x = at % W, y = Math.floor(at / W);
    expect(checkPlace(w, "hut", x, y, 0).why).toBe("water");
    expect(checkPaint(w, "landfill", rectTiles(x, y, x, y)).ok).toBe(true);
    const money = w.money;
    expect(paint(w, "landfill", [at])).toBe(1);
    expect(w.terrain[at]).not.toBe(T_WATER);
    expect(w.money).toBe(money - BDEF.landfill.cost);
    expect(checkPaint(w, "landfill", [at]).why).toBe("dry");
    expect(undo(w)).toBe(true);
    expect(w.terrain[at]).toBe(T_WATER);
  });
  it("rock and houses cannot be built on", () => {
    const v = createWorld({ seed: 2, mode: "airport", diff: "normal", airport: "valley" });
    v.owned.fill(1);
    let rock = -1; for (let i = 0; i < W * ROAD_Y && rock < 0; i++) if (v.terrain[i] === T_ROCK) rock = i;
    expect(checkPlace(v, "toilets", rock % W, Math.floor(rock / W), 0).why).toBe("rock");
  });
});

describe("goals of the week", () => {
  it("are three, the same for everyone in a week and different between weeks", () => {
    const a = weekGoals("2026-12-14"), b = weekGoals("2026-12-14"), c = weekGoals("2026-12-21");
    expect(a.length).toBe(3);
    expect(a).toEqual(b);
    const keys = (g: Goal[]) => g.map((x) => x.kind + x.n).join();
    const weeks = ["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18"].map((k) => keys(weekGoals(k)));
    expect(new Set([keys(a), keys(c), ...weeks]).size).toBeGreaterThan(2);
  });
  it("count one day in the career, pay once and are remembered", () => {
    const w = createWorld({ seed: 3, mode: "career", diff: "normal" });
    w.rt.week = { key: "x", goals: [{ kind: "pax", n: 400 }, { kind: "flights", n: 28 }, { kind: "pax", n: 9000 }], done: 0 };
    const money = w.money;
    endDayWith(w, { paxIn: 300, paxOut: 200, flights: 10, onTime: 10, satSum: 70 * 50, satN: 50 });
    expect(w.rt.week.done).toBe(1);
    const after = w.money;
    expect(after).toBeGreaterThan(money);
    endDayWith(w, { paxIn: 300, paxOut: 200, flights: 10, onTime: 10, satSum: 70 * 50, satN: 50 });
    expect(w.rt.week.done).toBe(1);
    // a sandbox counts nothing
    const s = createWorld({ seed: 3, mode: "sandbox", diff: "relaxed" });
    s.rt.week = { key: "x", goals: [{ kind: "pax", n: 1 }, { kind: "pax", n: 1 }, { kind: "pax", n: 1 }], done: 0 };
    endDayWith(s, { paxIn: 300 });
    expect(s.rt.week.done).toBe(0);
  });
  it("an on-time goal needs enough flights", () => {
    const w = createWorld({ seed: 3, mode: "career", diff: "normal" });
    w.rt.week = { key: "x", goals: [{ kind: "ontime", n: 90, min: 6 }, { kind: "pax", n: 1e9 }, { kind: "pax", n: 1e9 }], done: 0 };
    endDayWith(w, { flights: 2, onTime: 2 });
    expect(w.rt.week.done).toBe(0);
    endDayWith(w, { flights: 7, onTime: 7 });
    expect(w.rt.week.done).toBe(1);
  });
});

describe("the late game", () => {
  it("has a world gateway above the mega hub, reached with international and night flights", () => {
    expect(TIERS.length).toBe(8);
    expect(TIERS[7].id).toBe("gateway");
    expect(TIERS[6].goals.map((g) => g.kind)).toEqual(expect.arrayContaining(["intl", "night"]));
    const w = createWorld({ seed: 3, mode: "career", diff: "normal" });
    w.tier = 7;
    endDayWith(w, { paxIn: 12000, paxOut: 10000, flights: 120, onTime: 120, satSum: 80 * 1000, satN: 1000, night: 9, intl: 9 });
    expect(w.tier).toBe(8);
    expect(w.ach).toContain("tier-gateway");
  });
  it("rates the last seven days, for ever", () => {
    const w = createWorld({ seed: 3, mode: "career", diff: "normal" });
    for (let d = 0; d < 6; d++) endDayWith(w, { paxIn: 500, paxOut: 500, flights: 10, onTime: 10, satSum: 80 * 100, satN: 100 });
    expect(weekRating(w)).toBe(0);
    endDayWith(w, { paxIn: 500, paxOut: 500, flights: 10, onTime: 10, satSum: 80 * 100, satN: 100 });
    expect(weekRating(w)).toBe(800);
    expect(w.best.rating).toBe(800);
    expect(w.outbox.some((o) => o.type === "score" && o.id === "rating" && o.n === 800)).toBe(true);
  });
  it("international passengers pass passport control", () => {
    const w = createWorld({ seed: 4, mode: "sandbox", diff: "relaxed", events: false });
    for (const s of PLAN) s.run(w);
    // a passport control hall joined to the terminal floor
    let spot: [number, number] | null = null;
    for (let y = 60; y < ROAD_Y - 3 && !spot; y++) for (let x = 40; x < 150 && !spot; x++) {
      if (!checkPlace(w, "customs", x, y, 0).ok) continue;
      let touch = false;
      for (let xx = x; xx < x + 4; xx++) if (w.surf[idx(xx, y - 1)] === S_FLOOR || w.surf[idx(xx, y + 3)] === S_FLOOR) touch = true;
      for (let yy = y; yy < y + 3; yy++) if (w.surf[idx(x - 1, yy)] === S_FLOOR || w.surf[idx(x + 4, yy)] === S_FLOOR) touch = true;
      if (touch) spot = [x, y];
    }
    expect(spot).not.toBeNull();
    const hall = place(w, "customs", spot![0], spot![1], 0)!;
    expect(infra(w).customs.length).toBe(1);
    let c: Contract | null = null;
    for (let i = 0; i < 200 && !c; i++) { const o = makeOffer(w); if (o?.intl && !o.cargo && o.cls === 4) c = o; else if (o) w.contracts = w.contracts.filter((x) => x !== o); }
    expect(c).not.toBeNull();
    w.rep = 80;
    expect(blockers(w, c!)).toEqual([]);
    c!.slots = [8, 9, 10, 11];
    expect(acceptContract(w, c!.id)).toBe(true);
    w.time = 7 * HOUR;
    let seen = 0;
    for (let i = 0; i < (10 * HOUR) / DT; i++) { step(w, DT); if (i % 30 === 0) seen += w.pax.filter((p) => p.stage === "qCustoms").length; }
    expect(seen).toBeGreaterThan(0);
    expect(hall.used ?? 0).toBeGreaterThan(0);
    expect((w.stats.intl ?? 0) + (w.history[w.history.length - 1]?.intl ?? 0)).toBeGreaterThan(0);
  }, 30000);
});

describe("shared airports", () => {
  it("a layout comes back as a sandbox copy with its buildings and airlines", () => {
    const w = createWorld({ seed: 4, mode: "career", diff: "normal" });
    for (const s of PLAN.slice(0, 8)) s.run(w);
    let c = makeOffer(w)!;
    while (blockers(w, c).length) c = makeOffer(w) ?? c;
    acceptContract(w, c.id);
    const text = layoutOf(w);
    expect(text.length).toBeLessThan(100000);
    const w2 = worldFromLayout(text, "abc123", "My field")!;
    expect(w2).not.toBeNull();
    expect(w2.mode).toBe("sandbox");
    expect(w2.from).toBe("abc123");
    expect(w2.b.size).toBe(w.b.size);
    expect(w2.contracts.filter((x) => x.active).length).toBe(1);
    expect(infra(w2).runways.length).toBe(1);
    // keeps the copy apart from the player's own sandbox in the save
    expect(deserialize(serialize(w2))!.from).toBe("abc123");
    for (let i = 0; i < (2 * HOUR) / DT; i++) step(w2, DT);
    expect(w2.ach).toEqual([]);
  });
  it("refuses text that is not a sound layout", () => {
    expect(worldFromLayout("{broken", "a", "b")).toBeNull();
    expect(worldFromLayout(JSON.stringify({ k: "other" }), "a", "b")).toBeNull();
    const w = createWorld({ seed: 4, mode: "career", diff: "normal" });
    for (const s of PLAN.slice(0, 8)) s.run(w);
    const d = JSON.parse(layoutOf(w));
    d.b.push([...d.b[0]]); // two buildings on one spot
    expect(worldFromLayout(JSON.stringify(d), "a", "b")).toBeNull();
    const e = JSON.parse(layoutOf(w));
    e.b[0][1] = W + 5;
    expect(worldFromLayout(JSON.stringify(e), "a", "b")).toBeNull();
    const f = JSON.parse(layoutOf(w));
    f.t = [0, 5];
    expect(worldFromLayout(JSON.stringify(f), "a", "b")).toBeNull();
  });
});

describe("old saves", () => {
  it("load without the new fields", () => {
    const w = createWorld({ seed: 11, mode: "career", diff: "hard" });
    for (const s of PLAN.slice(0, 8)) s.run(w);
    const d = JSON.parse(serialize(w));
    delete d.ap; delete d.medal; delete d.from; delete d.title; delete d.best.rating;
    d.history = [{ ...emptyStats(1) }];
    delete d.history[0].intl;
    const w2 = deserialize(JSON.stringify(d))!;
    expect(w2).not.toBeNull();
    expect(w2.mode).toBe("career");
    expect(w2.ap).toBe("");
    expect(w2.medal).toBe(0);
    expect(w2.best.rating).toBe(0);
    for (let i = 0; i < 300; i++) step(w2, DT);
    expect(H).toBeGreaterThan(0);
  });
});
