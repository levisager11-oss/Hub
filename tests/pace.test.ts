// Frame pacing (src/pace.ts) and the menu's airport built a few steps at a time.
import { describe, expect, it } from "vitest";
import { frameGap, Pacer } from "../src/pace";
import { demoBuild, demoWarm, demoWorld } from "../src/sim/bot";
import { serialize } from "../src/sim/save";

/** How many frames are drawn in `secs` seconds of a screen at `hz`, with a little timing jitter. */
function drawn(hz: number, gap: number, secs = 2, jitter = 0): number {
  const p = new Pacer();
  let n = 0;
  for (let k = 0; k < hz * secs; k++) {
    const ts = 1000 + (k * 1000) / hz + (jitter ? Math.sin(k * 7.3) * jitter : 0);
    if (p.ready(ts, gap)) n++;
  }
  return n / secs;
}

describe("frame pacing", () => {
  it("computers follow their screen", () => {
    expect(frameGap(false, false)).toBe(0);
    expect(frameGap(false, true)).toBe(0);
    expect(drawn(144, frameGap(false, false))).toBe(144);
    expect(drawn(60, frameGap(false, true))).toBe(60);
  });
  it("phones play at 60 on any screen and lose no frame on a 60 Hz one", () => {
    const g = frameGap(true, false);
    expect(drawn(60, g)).toBe(60);
    expect(drawn(60, g, 2, 1.5)).toBe(60);
    expect(drawn(120, g)).toBe(60);
    expect(drawn(120, g, 2, 1)).toBe(60);
    expect(Math.abs(drawn(90, g) - 60)).toBeLessThanOrEqual(1);
    expect(Math.abs(drawn(144, g) - 60)).toBeLessThanOrEqual(3);
  });
  it("the menu and a paused game draw 30 frames a second on phones", () => {
    const g = frameGap(true, true);
    expect(drawn(60, g)).toBe(30);
    expect(drawn(60, g, 2, 1.5)).toBe(30);
    expect(drawn(120, g)).toBe(30);
  });
  it("does not rush to catch up after a long frame", () => {
    const p = new Pacer(), g = frameGap(true, false);
    for (let ts = 0; ts < 500; ts += 1000 / 120) p.ready(ts, g);
    let n = 0;
    for (let ts = 800; ts < 900; ts += 1000 / 120) if (p.ready(ts, g)) n++;
    expect(n).toBeLessThanOrEqual(7);
  });
});

describe("the menu's airport", () => {
  it("is the same airport when it is warmed up a few steps at a time", () => {
    const whole = demoWorld(4, 17.4, 120);
    const job = demoBuild(4, 17.4, 120);
    let rounds = 0;
    while (!demoWarm(job, 37)) rounds++;
    expect(rounds).toBeGreaterThan(10);
    const w = job.w;
    expect(serialize(w)).toBe(serialize(whole));
    expect(w.planes.map((p) => [p.id, p.x, p.y, p.state])).toEqual(whole.planes.map((p) => [p.id, p.x, p.y, p.state]));
    expect(w.pax.map((p) => [p.id, p.x, p.y, p.stage])).toEqual(whole.pax.map((p) => [p.id, p.x, p.y, p.stage]));
    expect(w.notices.length + w.outbox.length).toBe(0);
  });
});
