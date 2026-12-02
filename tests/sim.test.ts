import { describe, expect, it } from "vitest";
import { createWorld, infra, idx } from "../src/sim/world";
import { checkPlace, lineTiles, paint, place, placeRunway, bulldozeAt, undo, checkRunway } from "../src/sim/build";
import { acceptContract, blockers, makeOffer, step, dayNumbers, goalProgress } from "../src/sim/sim";
import { findPath, missingFor } from "../src/sim/flights";
import { deserialize, serialize } from "../src/sim/save";
import { DT, DAY, ROAD_Y } from "../src/sim/types";
import { starter } from "../src/sim/bot";

describe("building", () => {
  it("places and refuses", () => {
    const w = createWorld({ seed: 7, mode: "career", diff: "normal" });
    expect(checkPlace(w, "hut", 80, 90, 0).ok).toBe(true);
    expect(checkPlace(w, "hut", 2, 2, 0).why).toBe("land");
    expect(checkPlace(w, "stand_m", 80, 90, 0).why).toBe("locked");
    const b = place(w, "hut", 80, 90, 0)!;
    expect(b).toBeTruthy();
    expect(checkPlace(w, "stand_s", 81, 90, 0).why).toBe("occupied");
    const money = w.money;
    expect(undo(w)).toBe(true);
    expect(w.money).toBeGreaterThan(money);
    expect(w.b.size).toBe(0);
  });
  it("runways need a minimum length", () => {
    const w = createWorld({ seed: 7, mode: "career", diff: "normal" });
    expect(checkRunway(w, "runway_grass", 70, 80, 78, 80).why).toBe("short");
    expect(placeRunway(w, "runway_grass", 70, 80, 95, 80)).toBeTruthy();
    expect(infra(w).runways.length).toBe(1);
  });
  it("gives money back for quick removal", () => {
    const w = createWorld({ seed: 7, mode: "career", diff: "normal" });
    place(w, "hut", 80, 90, 0);
    expect(bulldozeAt(w, 80, 90)).toBeGreaterThan(0);
    expect(w.b.size).toBe(0);
  });
});

describe("a small airfield", () => {
  it("lands planes, moves passengers and earns money", () => {
    const w = createWorld({ seed: 11, mode: "career", diff: "normal" });
    starter(w);
    expect(missingFor(w, 0, false)).toEqual([]);
    let c = makeOffer(w)!;
    while (blockers(w, c).length) c = makeOffer(w) ?? c;
    expect(acceptContract(w, c.id)).toBe(true);
    const start = w.money;
    for (let i = 0; i < (DAY * 2.2) / DT; i++) step(w, DT);
    expect(w.day).toBeGreaterThanOrEqual(2);
    const n = dayNumbers(w.history[0]);
    expect(w.history[0].flights).toBeGreaterThan(0);
    expect(n.pax).toBeGreaterThan(10);
    expect(n.sat).toBeGreaterThan(40);
    expect(w.money).not.toBe(start);
    expect(goalProgress(w).length).toBeGreaterThan(0);
  });
  it("finds a taxi route", () => {
    const w = createWorld({ seed: 11, mode: "career", diff: "normal" });
    starter(w);
    const inf = infra(w);
    const st = [...inf.stands.values()][0];
    const rw = inf.runways[0];
    expect(findPath(w, idx(rw.x, rw.y), st.entry, rw.id, 0, false)).toBeTruthy();
  });
});

describe("saving", () => {
  it("round-trips", () => {
    const w = createWorld({ seed: 11, mode: "career", diff: "hard" });
    starter(w);
    for (let i = 0; i < 2000; i++) step(w, DT);
    const s = serialize(w);
    const w2 = deserialize(s)!;
    expect(w2.b.size).toBe(w.b.size);
    expect(w2.money).toBe(Math.round(w.money));
    expect(Array.from(w2.surf)).toEqual(Array.from(w.surf));
    expect(infra(w2).runways.length).toBe(1);
    expect(serialize(w2).length).toBeLessThan(150000);
    expect(deserialize("{broken")).toBeNull();
    expect(ROAD_Y).toBeGreaterThan(0);
    void lineTiles; void paint;
  });
});
