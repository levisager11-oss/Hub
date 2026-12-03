import { describe, expect, it } from "vitest";
import { createWorld, infra } from "../src/sim/world";
import { place, paint, lineTiles, placeRunway } from "../src/sim/build";
import { problems, warnPaint, warnPlace, warnRunway } from "../src/sim/warn";
import { addSpecialFlight } from "../src/sim/flights";
import { step } from "../src/sim/sim";
import { starter } from "../src/sim/bot";
import { DT } from "../src/sim/types";

const fresh = (tier: number) => { const w = createWorld({ seed: 4, mode: "career", diff: "normal" }); w.tier = tier; w.money = 1e7; return w; };

describe("warnings before building", () => {
  it("a runway the tower will not run", () => {
    const w = fresh(4);
    starter(w);
    expect(warnRunway(w, "runway", 46)?.key).toBe("warn.rwTower1");
  });
  it("an asphalt runway without a tower, a short one, grass for bigger planes", () => {
    const w = fresh(3);
    expect(warnRunway(w, "runway", 50)?.key).toBe("warn.rwNoTower");
    expect(warnRunway(w, "runway", 30)?.key).toBe("warn.rwShort");
    expect(warnRunway(w, "runway_grass", 30)?.key).toBe("warn.rwGrass");
    expect(warnRunway(fresh(1), "runway_grass", 24)).toBeNull();
  });
  it("stands for planes that do not come yet, or with no taxiway at the back", () => {
    const w = fresh(3);
    expect(warnPlace(w, "stand_l", 70, 80, 2)?.key).toBe("warn.standCls");
    expect(warnPlace(w, "stand_m", 70, 80, 2)?.key).toBe("warn.standTaxi");
    // nose south (rot 2): the back is the north edge
    paint(w, "taxiway", lineTiles(68, 79, 76, 79));
    expect(warnPlace(w, "stand_m", 70, 80, 2)).toBeNull();
  });
  it("cargo before cargo airlines, buildings and paint with no connection", () => {
    const w = fresh(3);
    expect(warnPlace(w, "cargo", 70, 90, 0)?.key).toBe("warn.cargo");
    expect(warnPlace(w, "checkin", 70, 90, 0)?.key).toBe("warn.termAlone");
    expect(warnPlace(w, "carpark", 70, 90, 0)?.key).toBe("warn.road");
    expect(warnPaint(w, "taxiway", lineTiles(70, 90, 75, 90))?.key).toBe("warn.taxiAlone");
    expect(warnPaint(w, "road", lineTiles(70, 90, 75, 90))?.key).toBe("warn.roadAlone");
    expect(warnPaint(w, "road", lineTiles(70, 100, 70, 106))).toBeNull();
  });
});

describe("problems and causes", () => {
  it("lists runways the tower keeps closed", () => {
    const w = fresh(4);
    starter(w);
    expect(placeRunway(w, "runway", 72, 92, 111, 92)).toBeTruthy();
    expect(infra(w).runways.length).toBe(2);
    expect(problems(w).some((p) => p.key === "pr.tower1" && p.x !== undefined)).toBe(true);
  });
  it("a diverted flight names the cause", () => {
    const w = fresh(1);
    placeRunway(w, "runway_grass", 66, 66, 89, 66);
    place(w, "hut", 68, 75, 0);
    w.time = 9 * 20;
    addSpecialFlight(w, 0, 0, "vip", 1);
    for (let i = 0; i < 120 / DT; i++) step(w, DT);
    expect(w.notices.some((n) => n.key === "n.div.stand")).toBe(true);
    expect(problems(w).some((p) => p.key === "pr.div.stand")).toBe(true);
  });
});
