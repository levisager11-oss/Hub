// Saving: the lasting state only. Planes and people in motion are not kept; flights of the day start again.
import { Rng } from "./rng";
import { W, H, BW, BH, type Building } from "./types";
import { createWorld, emptyStats, type World } from "./world";

export const SAVE_VERSION = 1;

function rle(a: Uint8Array): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < a.length) { const v = a[i]; let n = 1; while (i + n < a.length && a[i + n] === v) n++; out.push(v, n); i += n; }
  return out;
}
function unrle(r: number[], len: number): Uint8Array {
  const a = new Uint8Array(len);
  let i = 0;
  for (let k = 0; k + 1 < r.length; k += 2) { const v = r[k], n = r[k + 1]; a.fill(v, i, Math.min(len, i + n)); i += n; }
  return a;
}

export function serialize(w: World): string {
  const b: unknown[] = [];
  for (const x of w.b.values()) b.push([x.id, x.type, x.x, x.y, x.w, x.h, x.rot, x.level, x.built]);
  return JSON.stringify({
    v: SAVE_VERSION, seed: w.seed, mode: w.mode, diff: w.diff, t: rle(w.terrain), s: rle(w.surf), o: Array.from(w.owned), b, nextId: w.nextId,
    day: w.day, time: Math.round(w.time), money: Math.round(w.money), loan: Math.round(w.loan), rep: Math.round(w.rep * 10) / 10, tier: w.tier,
    contracts: w.contracts, ids: w.ids, stats: w.stats, history: w.history.slice(-14), weather: w.weather, wind: w.wind,
    events: w.events.filter((e) => e.id === "request" || e.id === "inspection"), ach: w.ach, best: w.best, flags: w.flags, rng: w.rng.s,
    tut: w.tut, dailyKey: w.dailyKey, eventsOn: w.eventsOn, played: Math.round(w.played), over: w.over, dailyResult: w.dailyResult,
    ap: w.ap || undefined, medal: w.medal || undefined, from: w.from, title: w.title,
  });
}

export function deserialize(json: string): World | null {
  try {
    const d = JSON.parse(json);
    if (!d || d.v !== SAVE_VERSION || typeof d.seed !== "number") return null;
    const w = createWorld({ seed: d.seed, mode: d.mode, diff: d.diff, dailyKey: d.dailyKey, events: d.eventsOn, airport: d.ap });
    w.terrain = unrle(d.t, W * H); w.surf = unrle(d.s, W * H);
    w.owned = new Uint8Array(BW * BH); (d.o as number[]).forEach((v, i) => { if (i < w.owned.length) w.owned[i] = v; });
    w.b = new Map(); w.obj = new Uint16Array(W * H);
    for (const r of d.b as [number, string, number, number, number, number, number, number, number][]) {
      const x: Building = { id: r[0], type: r[1], x: r[2], y: r[3], w: r[4], h: r[5], rot: r[6], level: r[7], built: r[8] };
      w.b.set(x.id, x);
      for (let yy = x.y; yy < x.y + x.h; yy++) for (let xx = x.x; xx < x.x + x.w; xx++) w.obj[yy * W + xx] = x.id;
    }
    w.nextId = d.nextId; w.day = d.day; w.time = d.time; w.money = d.money; w.loan = d.loan; w.rep = d.rep; w.tier = d.tier;
    w.contracts = d.contracts ?? []; w.ids = d.ids; w.stats = d.stats ?? emptyStats(w.day); w.history = d.history ?? [];
    w.weather = d.weather ?? "clear"; w.wind = d.wind ?? 1; w.events = d.events ?? []; w.ach = d.ach ?? []; w.best = { flightsDay: 0, rating: 0, ...d.best }; w.flags = d.flags ?? {};
    w.rng = new Rng(1); w.rng.s = d.rng; w.tut = d.tut ?? 99; w.played = d.played ?? 0; w.over = d.over ?? ""; w.dailyResult = d.dailyResult;
    w.medal = d.medal ?? 0; w.from = typeof d.from === "string" ? d.from : undefined; w.title = typeof d.title === "string" ? d.title : undefined;
    w.flights = []; w.planes = []; w.pax = []; w.genDay = 0; w.rev++;
    return w;
  } catch {
    return null;
  }
}
