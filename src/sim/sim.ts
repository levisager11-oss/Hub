// The game clock: one step of everything, day ends, contracts, weather, events, career, loans.
import { AIRLINES, AIRPORT, CITIES, DIFFS, MEDAL_BONUS, MEDAL_REWARD, PLANES, TIERS, WEEK_REWARD, type Goal } from "./defs";
import { DAY, HOUR, type Contract, type DayStats, type PlaneClass, type Weather } from "./types";
import { addSpecialFlight, makeFlights, missingFor, stepFlights, type Missing } from "./flights";
import { flightGone, stepPax } from "./pax";
import { clock, earn, emptyStats, infra, note, pay, stat, unlock, type World } from "./world";

export const TIER_BONUS = [0, 500, 1500, 4000, 9000, 18000, 35000, 60000];
export const DAILY_DAYS = 3;

export function step(w: World, dt: number) {
  if (w.over) return;
  w.time += dt; w.played += dt;
  stepFlights(w, dt);
  stepPax(w, dt);
  stepWeather(w, dt);
  // make tomorrow's flights in the evening, so early passengers can come
  if (w.genDay < w.day) makeFlights(w, w.day);
  if (w.genDay < w.day + 1 && w.time > 20 * HOUR && !(w.mode === "daily" && w.day >= DAILY_DAYS)) makeFlights(w, w.day + 1);
  w.offerT -= dt;
  if (w.offerT <= 0) { w.offerT = w.rng.range(35, 70) * (w.mode === "daily" ? 0.5 : 1); makeOffer(w); }
  stepEvents(w, dt);
  if ((Math.floor(w.time * 2) | 0) % 20 === 0) liveChecks(w);
  if (w.time >= DAY) endDay(w);
}

// ---------- contracts ----------
export function maxClass(w: World): PlaneClass {
  if (w.mode === "sandbox") return 5;
  return ([0, 1, 3, 3, 4, 5, 5, 5][w.tier - 1] ?? 5) as PlaneClass;
}

function slotsFor(w: World, n: number, cargo: boolean, cls: PlaneClass): number[] {
  const out: number[] = [];
  const ap = AIRPORT[w.ap];
  for (let i = 0; i < n; i++) {
    let h: number;
    // the city's noise rule: every flight lands by 19:00, so it is gone before 23:00
    if (ap?.curfew) h = cargo ? 7 + w.rng.int(11) : w.rng.chance(0.5) ? w.rng.pick([6, 7, 8, 9, 16, 17, 18]) : 6 + w.rng.int(14);
    else if (cargo && ap?.freight) h = w.rng.int(24);
    else if (cargo) h = w.rng.pick([22, 23, 0, 1, 2, 3, 4]);
    else if (cls === 0) h = 7 + w.rng.int(12);
    else h = w.rng.chance(0.55) ? w.rng.pick([6, 7, 8, 9, 17, 18, 19, 20]) : 6 + w.rng.int(16);
    out.push(h);
  }
  return out.sort((a, b) => a - b);
}

export function makeOffer(w: World): Contract | null {
  const offers = w.contracts.filter((c) => !c.active);
  if (offers.length >= 4) return null;
  const maxCls = maxClass(w);
  const pool = AIRLINES.map((a, i) => ({ a, i })).filter(({ a }) => (w.mode === "sandbox" || a.tier <= w.tier) && a.classes.some((c) => c <= maxCls));
  if (!pool.length) return null;
  // prefer airlines that are not here yet, now and then
  const here = new Set(w.contracts.filter((c) => c.active).map((c) => c.airline));
  let pick = w.rng.pick(pool);
  if (here.has(pick.i) && w.rng.chance(0.6)) pick = w.rng.pick(pool);
  // the freight hub: most offers come from freight airlines
  if (AIRPORT[w.ap]?.freight && pick.a.kind !== "cargo" && w.rng.chance(0.7)) { const fr = pool.filter((p) => p.a.kind === "cargo"); if (fr.length) pick = w.rng.pick(fr); }
  const classes = pick.a.classes.filter((c) => c <= maxCls);
  // bigger planes more often once they are allowed
  const cls = classes[Math.min(classes.length - 1, Math.floor(Math.pow(w.rng.next(), 0.7) * classes.length))];
  const kind = pick.a.kind, cargo = kind === "cargo";
  const nMax = kind === "club" ? 3 : kind === "longhaul" ? 3 : kind === "cargo" ? 3 : kind === "lowcost" ? 6 : 5;
  const n = Math.max(kind === "club" ? 2 : 1, Math.min(nMax, 1 + w.rng.int(nMax) + (w.tier >= 5 ? 1 : 0)));
  const reach = cls <= 1 ? 0 : cls <= 3 ? 1 : 2;
  const cities: number[] = [];
  const cand = CITIES.map((c, i) => ({ c, i })).filter(({ c }) => c[1] === reach || (reach === 1 && c[1] === 0 && w.rng.chance(0.3)));
  for (let k = 0; k < 3; k++) cities.push(w.rng.pick(cand).i);
  const c: Contract = {
    id: w.ids.contract++, airline: pick.i, cls, cargo, slots: slotsFor(w, n, cargo, cls),
    pay: Math.round((kind === "lowcost" ? w.rng.range(0.82, 0.98) : kind === "legacy" || kind === "longhaul" ? w.rng.range(1.05, 1.35) : w.rng.range(0.95, 1.2)) * 100) / 100,
    mood: 70, since: w.day, active: false, expires: w.day + 2,
    minRating: kind === "club" ? 0 : kind === "regional" ? 25 : kind === "lowcost" ? 35 : kind === "cargo" ? 30 : kind === "legacy" ? 48 : 58,
    needsGate: (kind === "legacy" && cls >= 3) || kind === "longhaul", cities,
  };
  // from the mega hub on, long-haul flights come from overseas: they need passport control
  if (kind === "longhaul" && (w.tier >= 7 || w.mode === "sandbox") && (pick.a.tier >= 7 || w.rng.chance(0.5))) { c.intl = true; c.pay = Math.round(c.pay * 110) / 100; }
  w.contracts.push(c);
  return c;
}

export type Blocker = Missing | "rating" | "gate" | "customs";
/** Flights a day under contract, and how many the runways take without delays (about 16 each). */
export function dayLoad(w: World): { flights: number; cap: number; hours: number[]; peak: number; peakHour: number } {
  let flights = 0, peak = 0, peakHour = 0;
  const hours = new Array<number>(24).fill(0);
  for (const c of w.contracts) if (c.active) { flights += c.slots.length; for (const h of c.slots) hours[h]++; }
  for (let h = 0; h < 24; h++) if (hours[h] > peak) { peak = hours[h]; peakHour = h; }
  return { flights, cap: infra(w).runways.length * 16, hours, peak, peakHour };
}
export function blockers(w: World, c: Contract): Blocker[] {
  const out: Blocker[] = [...missingFor(w, c.cls, c.cargo)];
  if (w.rep < c.minRating) out.push("rating");
  if (c.needsGate && !gateFor(w, PLANES[c.cls].stand)) out.push("gate");
  if (c.intl && !infra(w).customs.length) out.push("customs");
  return out;
}
function gateFor(w: World, size: number): boolean {
  for (const s of infra(w).stands.values()) if (s.bridge && s.size >= size) return true;
  return false;
}

export type Band = "any" | "morning" | "midday" | "evening" | "night";
/** Night flights: the quiet hours pay more, but need an asphalt runway (grass has no lights). Not at the city airport. */
export const nightOk = (w: World) => (w.tier >= 4 || w.mode === "sandbox") && !AIRPORT[w.ap]?.curfew;
export function bandHours(w: World, band: Band): number[] {
  if (band === "night") return [23, 0, 1, 2, 3, 4];
  const last = AIRPORT[w.ap]?.curfew ? 19 : 21;
  const [a, b] = band === "morning" ? [6, 10] : band === "midday" ? [11, 15] : [16, last];
  const out: number[] = [];
  for (let h = a; h <= b; h++) out.push(h);
  return out;
}
export function acceptContract(w: World, id: number, band: Band = "any"): boolean {
  const c = w.contracts.find((c) => c.id === id && !c.active);
  if (!c || blockers(w, c).length) return false;
  if (band === "night" && !nightOk(w)) band = "any";
  if (band !== "any" && !c.cargo) {
    const hours = bandHours(w, band);
    // the quietest hours of that part of the day
    const busy = dayLoad(w).hours;
    c.slots = c.slots.map(() => {
      let best = hours[0], bv = 1e9;
      for (const h of hours) { const v = busy[h] + w.rng.range(0, 0.6); if (v < bv) { bv = v; best = h; } }
      busy[best]++;
      return best;
    }).sort((x, y) => x - y);
    c.pay = Math.round(c.pay * (band === "night" ? 112 : 95)) / 100;
  }
  c.active = true; c.since = w.day; c.mood = 70;
  // today's remaining flights of this contract, and one soon so something happens
  const now = clock(w);
  if (w.genDay >= w.day) makeFlights(w, w.day, c);
  if (w.genDay >= w.day + 1) makeFlights(w, w.day + 1, c);
  w.flights = w.flights.filter((f) => f.contract !== c.id || f.arr > now + 75);
  const soon = w.flights.some((f) => f.contract === c.id && f.arr < now + 6 * HOUR);
  const hr = w.time / HOUR;
  if (!soon && !c.cargo && hr > 5 && hr < 20) {
    const f = addSpecialFlight(w, c.cls, c.airline, undefined, 78 + w.rng.range(0, 10));
    f.contract = c.id; f.city = c.cities[0];
    if (c.intl) f.intl = true;
  }
  w.flags.contracts = (w.flags.contracts ?? 0) + 1;
  unlock(w, "first-contract");
  if (w.flags.contracts === 1) stat(w, "first-contract");
  w.outbox.push({ type: "event", id: "_contract" });
  return true;
}
export function declineOffer(w: World, id: number) { w.contracts = w.contracts.filter((c) => c.id !== id || c.active); }
export function cancelContract(w: World, id: number) {
  const c = w.contracts.find((c) => c.id === id && c.active);
  if (!c) return;
  const D = DIFFS[w.diff];
  if (D.penalty) pay(w, "penalty", PLANES[c.cls].fee * c.slots.length * D.penalty, false);
  w.contracts = w.contracts.filter((x) => x !== c);
  for (const f of w.flights) if (f.contract === c.id && f.status === "scheduled") { f.status = "cancelled"; if (f.spawned > 0) flightGone(w, f); }
  w.flights = w.flights.filter((f) => f.status !== "cancelled" || f.spawned > 0);
}

// ---------- loans ----------
export function takeLoan(w: World, amount: number): boolean {
  const D = DIFFS[w.diff];
  if (w.loan + amount > D.loanMax) return false;
  w.loan += amount; w.money += amount; w.flags.hadLoan = Math.max(w.flags.hadLoan ?? 0, w.loan);
  return true;
}
export function repayLoan(w: World, amount: number): boolean {
  const a = Math.min(amount, w.loan);
  if (a <= 0 || w.money < a) return false;
  w.loan -= a; w.money -= a;
  if (w.loan <= 0 && (w.flags.hadLoan ?? 0) >= 20000) unlock(w, "debt-free");
  return true;
}

// ---------- weather ----------
export const season = (w: World) => Math.floor(((w.day - 1) % 28) / 7);
function stepWeather(w: World, dt: number) {
  w.weatherT -= dt;
  const wetTarget = w.weather === "rain" || w.weather === "storm" ? 1 : 0;
  w.wet += (wetTarget - w.wet) * Math.min(1, dt * (wetTarget ? 0.2 : 0.03));
  const snowTarget = w.weather === "snow" ? 1 : 0;
  w.snow += (snowTarget - w.snow) * Math.min(1, dt * (snowTarget ? 0.05 : 0.012));
  if (w.weatherT > 0) return;
  const s = season(w), rough = (w.tier >= 3 || w.mode !== "career") && w.eventsOn;
  const map = AIRPORT[w.ap]?.map;
  const table: [Weather, number][] = [["clear", 5], ["cloudy", 3], ["rain", s === 1 ? 1 : 2]];
  if (rough) {
    // the island gets sea fog and gales but no snow; the valley gets fog and snow for half the year
    const fog = (s === 2 || s === 3 ? 1.5 : 0.5) * (map === "island" || map === "valley" ? 2 : 1);
    table.push(["storm", (s === 1 ? 1.4 : 0.6) * (map === "island" ? 1.6 : 1)], ["fog", fog]);
    if (map === "valley" ? s >= 2 || s === 0 : s === 3 && map !== "island") table.push(["snow", map === "valley" && s !== 3 ? 2 : 3.5]);
  }
  let total = 0;
  for (const [, n] of table) total += n;
  let r = w.rng.next() * total, next: Weather = "clear";
  for (const [k, n] of table) { r -= n; if (r <= 0) { next = k; break; } }
  if (next !== w.weather) {
    if (next === "storm") note(w, "n.storm", "bad");
    if (next === "fog") note(w, infra(w).ils ? "n.fogIls" : "n.fog", "info");
    if (next === "snow") note(w, infra(w).deice ? "n.snowDeice" : "n.snow", "info");
  }
  w.weather = next;
  w.weatherT = next === "clear" || next === "cloudy" ? w.rng.range(120, 320) : w.rng.range(60, 170);
}

// ---------- events ----------
export const EVENT_IDS = ["divert", "medical", "vip", "charter", "inspection", "request", "fuel"] as const;
function stepEvents(w: World, _dt: number) {
  if (!w.eventsOn) return;
  const now = clock(w);
  // timed out choices are declined
  for (const e of w.events) if (e.until > 0 && now > e.until && !e.data.done) { e.data.done = 1; }
  w.events = w.events.filter((e) => !(e.data.done && e.id !== "request" && e.id !== "inspection"));
  if ((w.mode === "career" && w.tier < 2) || w.flags.eventDay === w.day) return;
  const hr = w.time / HOUR;
  if (hr < (w.flags.eventHour ?? 9)) return;
  w.flags.eventDay = w.day; w.flags.eventHour = 8 + w.rng.int(9);
  if (!w.rng.chance(w.tier >= 3 ? 0.75 : 0.5)) return;
  const have = w.contracts.filter((c) => c.active);
  if (!have.length) return;
  const kinds = ["divert", "medical", "vip", "charter", "inspection", "request", "fuel"].filter((k) => !w.events.some((e) => e.id === k));
  const k = w.rng.pick(kinds);
  const c = w.rng.pick(have);
  const cls = Math.min(maxClass(w), c.cls) as PlaneClass;
  if (k === "medical") {
    const cl = Math.min(cls, 3) as PlaneClass;
    if (missingFor(w, cl, false).length) return;
    addSpecialFlight(w, cl, c.airline, "medical", 22);
    note(w, "n.medical", "bad");
    return;
  }
  if (k === "request") {
    const inf = infra(w);
    const opts = [inf.cafe.length ? -1 : 0, inf.toilets.length >= 2 ? -1 : 1, w.tier >= 3 && inf.gatesWithBridge < 2 ? 2 : -1, inf.shop.length >= 2 || w.tier < 3 ? -1 : 3].filter((x) => x >= 0);
    if (!opts.length) return;
    w.events.push({ id: "request", until: now + 2 * DAY, data: { kind: w.rng.pick(opts), contract: c.id, reward: 2000 + w.tier * 2500, seen: 0 } });
    return;
  }
  if (k === "inspection") { w.events.push({ id: "inspection", until: now + (DAY - w.time) - 1, data: { reward: 3000 + w.tier * 3000, seen: 0 } }); return; }
  if (k === "fuel" && !infra(w).fuel) return;
  w.events.push({ id: k, until: now + 45, data: { cls, airline: c.airline, reward: Math.round(PLANES[cls].fee * (k === "charter" ? 1.2 : 2)) } });
}

/** The player's answer to an event card. choice 0 = yes / first option, 1 = no / second option. */
export function decide(w: World, index: number, choice: number) {
  const e = w.events[index];
  if (!e) return;
  const cls = (e.data.cls ?? 0) as PlaneClass;
  if (e.id === "request" || e.id === "inspection") { e.data.seen = 1; return; }
  e.data.done = 1;
  if (e.id === "divert" && choice === 0) { addSpecialFlight(w, cls, e.data.airline, "divert", 18); }
  if (e.id === "vip" && choice === 0) { addSpecialFlight(w, Math.min(cls, 2) as PlaneClass, e.data.airline, "vip", 40); }
  if (e.id === "charter" && choice === 0) { for (let i = 0; i < 3; i++) addSpecialFlight(w, cls, e.data.airline, "charter", 80 + i * 45); }
  if (e.id === "fuel") {
    if (choice === 0) w.flags.fuelDear = w.day + 2;
    else for (const c of w.contracts) if (c.active) c.mood = Math.max(0, c.mood - 6);
  }
  w.events = w.events.filter((x) => x !== e);
}

function requestDone(w: World, kind: number): boolean {
  const inf = infra(w);
  return kind === 0 ? inf.cafe.length > 0 : kind === 1 ? inf.toilets.length >= 2 : kind === 2 ? inf.gatesWithBridge >= 2 : inf.shop.length >= 2;
}

// ---------- medals and the goals of the week ----------
function medalCheck(w: World) {
  const ap = AIRPORT[w.ap];
  if (!ap) return;
  // one day can win more than one medal
  while (w.medal < ap.medals.length) {
    const prog = medalProgress(w);
    if (!prog.length || !prog.every((p) => p.done)) break;
    earn(w, "bonus", MEDAL_REWARD[w.medal] / DIFFS[w.diff].income);
    w.medal++;
    note(w, "n.medal" + w.medal, "good", { money: MEDAL_REWARD[w.medal - 1] });
    w.outbox.push({ type: "event", id: "_medal" });
    stat(w, "airport-medal");
    if (w.medal >= 3) unlock(w, "medal-gold");
  }
}
function weekCheck(w: World, s: DayStats) {
  const wk = w.rt.week;
  if (!wk) return;
  wk.goals.forEach((g, k) => {
    if (wk.done & (1 << k) || goalValue(w, g, s) < g.n) return;
    wk.done |= 1 << k;
    earn(w, "bonus", WEEK_REWARD[k] / DIFFS[w.diff].income);
    note(w, "n.week", "good", { money: WEEK_REWARD[k] });
    w.outbox.push({ type: "event", id: "_week" });
    stat(w, "weekly-goal");
  });
}

// ---------- career ----------
export function dayNumbers(s: DayStats) {
  const pax = s.paxIn + s.paxOut;
  const ontime = s.flights + s.diverted > 0 ? (s.onTime / (s.flights + s.diverted)) * 100 : 0;
  const sat = s.satN > 0 ? s.satSum / s.satN : 0;
  const points = Math.round(pax * (sat / 100) * (ontime / 100) + s.cargo * 40);
  let inc = 0, cost = 0;
  for (const k in s.income) inc += s.income[k];
  for (const k in s.cost) cost += s.cost[k];
  return { pax, ontime, sat, points, income: inc, cost };
}

export function goalValue(w: World, g: Goal, s: DayStats | undefined): number {
  const inf = infra(w);
  const n = s ? dayNumbers(s) : { pax: 0, ontime: 0, sat: 0, points: 0 };
  switch (g.kind) {
    case "pax": return n.pax;
    case "flights": return s ? s.flights : 0;
    case "ontime": return g.min && (!s || s.flights + s.diverted < g.min) ? 0 : Math.round(n.ontime);
    case "sat": return g.min && n.pax < g.min ? 0 : Math.round(n.sat);
    case "intl": return s?.intl ?? 0;
    case "night": return s ? s.night : 0;
    case "shops": return Math.round(s?.income.shops ?? 0);
    case "rep": return Math.round(w.rep);
    case "airlines": return new Set(w.contracts.filter((c) => c.active).map((c) => c.airline)).size;
    case "cls": return (w.flags["cls" + g.n] ?? 0) > 0 ? g.n : 0;
    case "cargo": return s ? s.cargo : 0;
    case "asphalt": return inf.runways.filter((r) => !r.grass).length;
    case "gates": return inf.gatesWithBridge;
  }
}
/** Goals that count one day's numbers (the rest look at the airport as it is). */
export const perDay = (g: Goal) => g.kind === "pax" || g.kind === "flights" || g.kind === "ontime" || g.kind === "sat" || g.kind === "cargo" || g.kind === "intl" || g.kind === "night" || g.kind === "shops";
export type Progress = { goal: Goal; value: number; done: boolean };
/** Best value of each goal over yesterday and today so far. */
export function progressOf(w: World, goals: Goal[]): Progress[] {
  const last = w.history[w.history.length - 1];
  return goals.map((goal) => {
    // on-time and satisfaction only count for a whole day
    const value = perDay(goal) ? Math.max(goalValue(w, goal, last), goal.kind === "ontime" || goal.kind === "sat" ? 0 : goalValue(w, goal, w.stats)) : goalValue(w, goal, w.stats);
    return { goal, value, done: value >= goal.n };
  });
}
export function goalProgress(w: World): Progress[] {
  const t = TIERS[w.tier - 1];
  return t ? progressOf(w, t.goals) : [];
}
/** The next medal of this airport and how far its goals are (empty after gold). */
export function medalProgress(w: World): Progress[] {
  const goals = AIRPORT[w.ap]?.medals[w.medal];
  return goals ? progressOf(w, goals) : [];
}
/** Average day points of the last 7 days: the rating to push once the goals are done. */
export function weekRating(w: World): number {
  if (w.history.length < 7) return 0;
  let sum = 0;
  for (const h of w.history.slice(-7)) sum += dayNumbers(h).points;
  return Math.round(sum / 7);
}

function liveChecks(w: World) {
  if (w.mode === "sandbox") return;
  const inf = infra(w);
  if (inf.stands.size >= 8) {
    let full = true;
    for (const id of inf.stands.keys()) { const b = w.b.get(id)!; if (!b.plane) { full = false; break; } }
    if (full) unlock(w, "full-house");
  }
  for (const p of w.planes) if (p.state === "parked") w.flags["cls" + p.cls] = 1;
  if (inf.runways.filter((r) => !r.grass).length >= 2 && (w.flags.landed ?? 0) > 0) unlock(w, "two-runways");
  // requests that were met
  for (const e of w.events) {
    if (e.id === "request" && !e.data.done && requestDone(w, e.data.kind)) {
      e.data.done = 1; earn(w, "bonus", e.data.reward);
      const c = w.contracts.find((c) => c.id === e.data.contract); if (c) c.mood = Math.min(100, c.mood + 15);
      note(w, "n.requestDone", "good", { money: Math.round(e.data.reward * DIFFS[w.diff].income) });
    }
  }
  w.events = w.events.filter((e) => !(e.id === "request" && e.data.done));
}

export function score(w: World): number { return w.best.score; }
/** The airport score: class bonus (or medal bonus at an airport) plus the best day. */
export function scoreBase(w: World): number { return w.mode === "airport" ? MEDAL_BONUS[w.medal] ?? 0 : TIER_BONUS[w.tier - 1] ?? 0; }

function endDay(w: World) {
  const D = DIFFS[w.diff], inf = infra(w), s = w.stats;
  pay(w, "upkeep", inf.upkeep);
  if (w.loan > 0) pay(w, "interest", w.loan * D.loanRate, false);
  if (inf.hangars) earn(w, "hangar", inf.hangars * 700 * Math.min(1, s.flights / 14));
  const n = dayNumbers(s);
  // the airport's name travels with how the day went
  if (s.flights > 0) w.rep = Math.max(0, Math.min(100, w.rep * 0.72 + (n.sat * 0.6 + n.ontime * 0.4) * 0.28));
  w.flags.accessOver = n.pax > inf.access ? 1 : 0;
  if (w.flags.accessOver) note(w, "n.access", "bad");
  // inspection
  for (const e of w.events) {
    if (e.id !== "inspection") continue;
    const ok = n.sat >= 62 && n.ontime >= 70;
    if (ok) { earn(w, "bonus", e.data.reward); note(w, "n.inspectOk", "good", { money: Math.round(e.data.reward * D.income) }); }
    else { if (D.penalty) pay(w, "penalty", e.data.reward * 0.5 * D.penalty, false); w.rep = Math.max(0, w.rep - 3); note(w, "n.inspectBad", "bad"); }
  }
  w.events = w.events.filter((e) => e.id !== "inspection");
  for (const e of w.events) if (e.id === "request" && clock(w) >= e.until) { e.data.done = 1; const c = w.contracts.find((c) => c.id === e.data.contract); if (c) c.mood = Math.max(0, c.mood - 8); note(w, "n.requestMissed", "bad"); }
  w.events = w.events.filter((e) => !e.data.done);
  if ((w.flags.fuelDear ?? 0) <= w.day) w.flags.fuelDear = 0;

  // contracts: airlines grow or leave
  for (const c of w.contracts.slice()) {
    if (!c.active) { if (c.expires <= w.day) w.contracts.splice(w.contracts.indexOf(c), 1); continue; }
    if (s.satN > 20) c.mood = Math.max(0, Math.min(100, c.mood + (n.sat - 62) * 0.06));
    const al = AIRLINES[c.airline].name;
    if (c.mood < 22) {
      w.contracts.splice(w.contracts.indexOf(c), 1);
      note(w, "n.airlineLeft", "bad", { airline: al });
      for (const f of w.flights) if (f.contract === c.id && f.status === "scheduled") { f.status = "cancelled"; if (f.spawned > 0) flightGone(w, f); }
    } else if (c.mood >= 86 && c.slots.length < 9 && w.day - c.since >= 2 && w.rng.chance(0.4)) {
      c.slots.push(...slotsFor(w, 1, c.cargo, c.cls)); c.slots.sort((a, b) => a - b);
      c.mood -= 6;
      note(w, "n.moreFlights", "good", { airline: al });
    }
  }
  w.flights = w.flights.filter((f) => f.status !== "cancelled" || f.spawned > 0);

  // a new day: the problems list starts over
  w.rt.divWhy = {}; w.rt.divAt = {}; w.rt.jamT = new Map(); w.rt.jamSpot = undefined; w.rt.meetT = new Map(); w.rt.meetSpot = undefined;
  // records
  w.history.push(s);
  if (w.history.length > 30) w.history.shift();
  const scored = w.mode === "career" || w.mode === "airport";
  if (scored) {
    // the career's records have lists of their own on Toki; an airport has its own list
    if (n.pax > w.best.paxDay) { w.best.paxDay = n.pax; if (w.mode === "career") w.outbox.push({ type: "score", id: "pax-day", n: n.pax }); }
    if (s.flights > w.best.flightsDay) { w.best.flightsDay = s.flights; if (w.mode === "career") w.outbox.push({ type: "score", id: "flights-day", n: s.flights }); }
    if (n.points > w.best.points) w.best.points = n.points;
    if (n.pax >= 1000) unlock(w, "pax-1000");
    if (n.pax >= 10000) unlock(w, "pax-10000");
    if (n.pax >= 25000) unlock(w, "pax-25000");
    if (s.flights >= 10 && s.onTime === s.flights && s.diverted === 0) unlock(w, "perfect-day");
    if (w.flags.stormLanded && s.diverted === 0 && s.flights >= 5) unlock(w, "storm-rider");
    if (s.cargo >= 10) unlock(w, "cargo-king");
    if (n.sat >= 88 && n.pax >= 500) unlock(w, "happy-crowd");
    if ((s.income.shops ?? 0) >= 5000) unlock(w, "shopping-mile");
    w.flags.cleanDays = s.diverted === 0 && s.flights >= 10 ? (w.flags.cleanDays ?? 0) + 1 : 0;
    if (w.flags.cleanDays >= 7) unlock(w, "no-diversions");
    // the rating: a week of good days in a row, endless
    const r = weekRating(w);
    if (r > 0 && !w.flags.rated) { w.flags.rated = 1; stat(w, "rating-week"); }
    if (r > w.best.rating) { w.best.rating = r; w.outbox.push({ type: "score", id: "rating", n: r }); }
    weekCheck(w, s);
  }
  w.flags.stormLanded = 0;

  if (w.mode === "airport") medalCheck(w);
  if (scored) {
    const sc = scoreBase(w) + w.best.points;
    if (w.mode === "airport" && sc > w.best.score) { w.best.score = sc; w.outbox.push({ type: "score", id: w.ap, n: sc }); }
  }
  if (scored) {
    // tier up when every goal is met
    const prog = goalProgress(w);
    if (w.mode === "career" && w.tier < TIERS.length && prog.length && prog.every((p) => p.done)) {
      const t = TIERS[w.tier - 1];
      w.tier++;
      if (w.mode === "career") w.money += t.reward * (w.diff === "hard" ? 0.7 : 1);
      note(w, "n.tierUp", "good", { tier: w.tier });
      w.outbox.push({ type: "event", id: "_tier" });
      stat(w, "tier-" + w.tier);
      unlock(w, "tier-" + TIERS[w.tier - 1].id);
      if (w.diff === "hard" && w.tier >= 3) unlock(w, "hard-regional");
      if (w.diff === "hard" && w.tier >= 6) unlock(w, "hard-major");
      w.offerT = 2;
    }
    const sc = TIER_BONUS[w.tier - 1] + w.best.points;
    if (w.mode === "career" && sc > w.best.score) {
      w.best.score = sc;
      w.outbox.push({ type: "score", id: "", n: sc });
      if (w.diff === "hard") w.outbox.push({ type: "score", id: "hard", n: sc });
    }
    // money trouble
    if (w.money < 0) {
      if (w.diff === "relaxed") { w.money += 2500; note(w, "n.grant", "info"); }
      else {
        w.flags.redDays = (w.flags.redDays ?? 0) + 1;
        pay(w, "interest", -w.money * 0.02, false);
        if (D.bankrupt && w.flags.redDays >= 3 && w.loan >= D.loanMax - 1) { w.over = "bankrupt"; stat(w, "bankrupt"); }
        else note(w, D.bankrupt ? "n.redHard" : "n.red", "bad", { days: 3 - w.flags.redDays });
      }
    } else w.flags.redDays = 0;
  }

  if (w.mode === "daily" && w.day >= DAILY_DAYS) {
    let pax = 0, fl = 0, ot = 0, satS = 0, satN = 0, cargo = 0;
    for (const h of w.history) { pax += h.paxIn + h.paxOut; fl += h.flights + h.diverted; ot += h.onTime; satS += h.satSum; satN += h.satN; cargo += h.cargo; }
    const ontime = fl ? (ot / fl) * 100 : 0, sat = satN ? satS / satN : 0;
    const sc = Math.round(pax * (sat / 100) * (ontime / 100) + cargo * 40);
    w.dailyResult = { pax, ontime, sat, score: sc };
    w.over = "daily";
    w.outbox.push({ type: "score", id: "daily", n: sc });
    unlock(w, "daily-done");
    if (sc >= 8000) unlock(w, "daily-gold");
    stat(w, "daily-done");
    return;
  }

  w.day++; w.time = 0;
  w.stats = emptyStats(w.day);
  for (const b of w.b.values()) b.used = 0;
  if (w.rng.chance(0.3)) w.wind = -w.wind;
  w.outbox.push({ type: "event", id: "_day" });
}

export { DAY, HOUR };
