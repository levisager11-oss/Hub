import { describe, expect, it } from "vitest";
import { runBot } from "../src/sim/bot";
import { createWorld } from "../src/sim/world";
import { serialize, deserialize } from "../src/sim/save";
import { makeOffer, step } from "../src/sim/sim";
import { DT } from "../src/sim/types";

describe("a scripted player", () => {
  it("grows an airport on normal without standstill or bankruptcy", () => {
    const r = runBot("normal", 14, 5);
    expect(r.bankrupt).toBe(false);
    expect(r.tierDay.length).toBeGreaterThanOrEqual(3);
    expect(r.stuck).toBe(0);
  }, 60000);
  it("wins a medal at the mountain valley and the city airport", () => {
    for (const ap of ["valley", "city"]) {
      const r = runBot("normal", 6, 5, false, undefined, "career", ap);
      expect(r.medalDay?.length ?? 0, ap).toBeGreaterThanOrEqual(1);
      expect(r.stuck).toBe(0);
    }
  }, 60000);
  it("plays the same daily challenge the same way", () => {
    const a = runBot("normal", 2, 77, false, undefined, "daily"), b = runBot("normal", 2, 77, false, undefined, "daily");
    expect(a.money).toBe(b.money);
    expect(a.lastPax).toBe(b.lastPax);
  }, 60000);
});

describe("saving", () => {
  it("keeps contracts, money and the day", () => {
    const w = createWorld({ seed: 11, mode: "career", diff: "hard" });
    for (let i = 0; i < 6; i++) makeOffer(w);
    for (let i = 0; i < 300; i++) step(w, DT);
    const w2 = deserialize(JSON.parse(JSON.stringify(serialize(w))))!;
    expect(w2.diff).toBe("hard");
    expect(w2.money).toBe(w.money);
    expect(w2.contracts.length).toBe(w.contracts.length);
    expect(w2.day).toBe(w.day);
    expect(Math.round(w2.time)).toBe(Math.round(w.time));
  });
});
