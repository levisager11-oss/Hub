import { describe, expect, it } from "vitest";
import { createWorld, idx, infra } from "../src/sim/world";
import { findPath, giveWay, markFlow, standHold } from "../src/sim/flights";
import { acceptContract, blockers, declineOffer, makeOffer, step } from "../src/sim/sim";
import { PLAN } from "../src/sim/bot";
import { PLANES } from "../src/sim/defs";
import { DT, S_TAXI, type Flight, type Plane } from "../src/sim/types";

const world = () => createWorld({ seed: 4, mode: "sandbox", diff: "normal" });
/** Just enough of a plane for the traffic rules. */
const plane = (id: number, state: Plane["state"], path: number[], extra: Partial<Plane> = {}): Plane =>
  ({ id, flight: 0, cls: 0, cargo: false, airline: 0, state, x: 0, y: 0, hdg: 0, alt: 0, speed: 0, path, pi: 0, wait: 0, ghost: 0, runway: 0, stand: 0, t: 0, held: [], svc: { deboard: 0, fuel: 0, bags: 0, clean: 0, board: 0 }, holdAngle: 0, delay: 0, dir: 1, roll: 0, ...extra }) as Plane;
const line = (x0: number, x1: number, y: number) => { const out: number[] = []; for (let x = x0; x0 <= x1 ? x <= x1 : x >= x1; x += x0 <= x1 ? 1 : -1) out.push(idx(x, y)); return out; };

describe("traffic on the apron", () => {
  it("a departure waits at its stand while a plane comes towards it, but not for ever and not into lateness", () => {
    const w = world();
    for (const t of line(60, 90, 50)) w.surf[t] = S_TAXI;
    const now = w.day * 480 + w.time;
    const f = { arr: now, cls: 0 } as Flight;
    const dep = plane(1, "parked", line(62, 88, 50));
    const arr = plane(2, "taxiIn", line(85, 61, 50));
    w.planes = [dep, arr];
    expect(standHold(w, dep, f, now)).toBe(true);
    // the arrival turned off: go
    arr.path = [idx(85, 50)];
    expect(standHold(w, dep, f, now)).toBe(false);
    arr.path = line(85, 61, 50);
    dep.standWait = 30;
    expect(standHold(w, dep, f, now)).toBe(false);
    dep.standWait = 0;
    // waiting longer would make it late
    const late = { arr: now - PLANES[0].turn - 14 - 15, cls: 0 } as Flight;
    expect(standHold(w, dep, late, now)).toBe(false);
  });

  it("on two parallel taxiways each direction takes its own", () => {
    const w = world();
    for (const y of [50, 52]) for (const t of line(60, 90, y)) w.surf[t] = S_TAXI;
    for (const x of [60, 90]) w.surf[idx(x, 51)] = S_TAXI;
    // with nobody about, the short way along the top
    const plain = findPath(w, idx(90, 50), idx(60, 50), 0, 9, false, true)!;
    expect(plain.every((t) => Math.floor(t / 176) === 50)).toBe(true);
    // a plane drives east along the top: going west, take the bottom one
    const east = plane(1, "taxiOut", line(60, 90, 50));
    w.planes = [east];
    markFlow(w, east);
    const west = findPath(w, idx(90, 50), idx(60, 50), 0, 9, false, true)!;
    expect(west.filter((t) => Math.floor(t / 176) === 52).length).toBeGreaterThan(25);
    // going east too, it follows along the top
    const same = findPath(w, idx(60, 50), idx(90, 50), 0, 9, false, true)!;
    expect(same.every((t) => Math.floor(t / 176) === 50)).toBe(true);
  });

  it("gives way where the other plane turns off before reaching it, and never for ever", () => {
    const w = world();
    for (const t of line(60, 90, 50)) w.surf[t] = S_TAXI;
    for (let y = 51; y <= 55; y++) w.surf[idx(70, y)] = S_TAXI;
    // we wait on the side branch at (70,52), heading up and then east; the other comes west along the top and goes on west
    const p = plane(1, "taxiOut", [idx(70, 52), idx(70, 51), ...line(70, 85, 50)]);
    const o = plane(2, "taxiIn", line(78, 60, 50));
    w.planes = [p, o];
    expect(giveWay(w, p)).toBe(true);
    p.yieldT = 12;
    expect(giveWay(w, p)).toBe(false);
    p.yieldT = 0;
    // it comes down our branch: waiting here would not help
    o.path = [...line(78, 70, 50), idx(70, 51), idx(70, 52), idx(70, 53)];
    expect(giveWay(w, p)).toBe(false);
  });

  it("an airport with a single taxiway keeps flowing, and no plane waits for ever", () => {
    const w = createWorld({ seed: 3, mode: "sandbox", diff: "normal", events: false });
    const upto = PLAN.findIndex((s) => s.tier > 3);
    for (const s of PLAN.slice(0, upto)) s.run(w);
    w.rep = 80;
    const inf = infra(w);
    for (let i = 0; i < 60; i++) {
      const c = makeOffer(w); if (!c) break;
      const size = PLANES[c.cls].stand;
      const stands = [...inf.stands.values()].filter((s) => s.size === size || (size > 0 && s.size === size + 1)).length;
      const flights = w.contracts.filter((x) => x.active && PLANES[x.cls].stand === size).reduce((s, x) => s + x.slots.length, 0);
      if (!blockers(w, c).length && flights + c.slots.length <= stands * 2.2) acceptContract(w, c.id); else declineOffer(w, c.id);
    }
    let maxWait = 0;
    while (w.day <= 3) {
      step(w, DT);
      for (const p of w.planes) if (p.state === "taxiIn" || p.state === "taxiOut") maxWait = Math.max(maxWait, p.wait);
    }
    const days = w.history.slice(1);
    const flights = days.reduce((s, h) => s + h.flights, 0), onTime = days.reduce((s, h) => s + h.onTime, 0);
    expect(flights).toBeGreaterThan(20);
    expect(days.reduce((s, h) => s + h.diverted, 0)).toBe(0);
    expect(onTime / flights).toBeGreaterThan(0.8);
    expect(maxWait).toBeLessThan(30);
    expect(w.flags.jams ?? 0).toBeLessThan(8);
  });

});
