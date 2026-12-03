import type { Diff, PlaneClass } from "./types";

export type Cat = "air" | "term" | "land" | "svc";
export type Tool = "place" | "line" | "rect" | "runway";

export interface BDef {
  id: string;
  cat: Cat;
  tool: Tool;
  w: number; h: number;
  /** price: per building, or per tile for painted things */
  cost: number;
  /** per day (per tile for painted things) */
  upkeep: number;
  tier: number;
  /** tiles are walkable terminal floor */
  floor?: boolean;
  /** roof height in tiles, for shadows */
  height: number;
  rot?: boolean;
  maxLevel?: number;
  /** services for passengers, numbers are per level */
  checkin?: number; security?: number; claim?: number; seats?: number;
  shop?: number; cafe?: number; lounge?: number; toilets?: number;
  /** stand size 0..3 */
  stand?: number;
  /** surface code for painted things */
  surf?: number;
  /** how many there may be (0 = any) */
  max?: number;
}

const B = (d: BDef) => d;
export const BUILDINGS: BDef[] = [
  // airside
  B({ id: "runway_grass", cat: "air", tool: "runway", w: 1, h: 2, cost: 90, upkeep: 2, tier: 1, height: 0 }),
  B({ id: "runway", cat: "air", tool: "runway", w: 1, h: 2, cost: 380, upkeep: 6, tier: 2, height: 0 }),
  B({ id: "taxiway", cat: "air", tool: "line", w: 1, h: 1, cost: 45, upkeep: 0.6, tier: 1, height: 0, surf: 1 }),
  B({ id: "apron", cat: "air", tool: "rect", w: 1, h: 1, cost: 28, upkeep: 0.3, tier: 2, height: 0, surf: 2 }),
  B({ id: "stand_s", cat: "air", tool: "place", w: 3, h: 3, cost: 1200, upkeep: 25, tier: 1, height: 0, rot: true, stand: 0 }),
  B({ id: "stand_m", cat: "air", tool: "place", w: 4, h: 4, cost: 6500, upkeep: 190, tier: 3, height: 0, rot: true, stand: 1 }),
  B({ id: "stand_l", cat: "air", tool: "place", w: 6, h: 6, cost: 24000, upkeep: 620, tier: 5, height: 0, rot: true, stand: 2 }),
  B({ id: "stand_xl", cat: "air", tool: "place", w: 7, h: 7, cost: 52000, upkeep: 1250, tier: 6, height: 0, rot: true, stand: 3 }),
  // terminal
  B({ id: "hut", cat: "term", tool: "place", w: 3, h: 2, cost: 2400, upkeep: 70, tier: 1, floor: true, height: 0.5, rot: true, checkin: 1, security: 1, claim: 1, seats: 30 }),
  B({ id: "checkin", cat: "term", tool: "place", w: 4, h: 3, cost: 7000, upkeep: 200, tier: 2, floor: true, height: 0.9, rot: true, maxLevel: 3, checkin: 3 }),
  B({ id: "security", cat: "term", tool: "place", w: 3, h: 3, cost: 9000, upkeep: 300, tier: 2, floor: true, height: 0.9, rot: true, maxLevel: 3, security: 2 }),
  B({ id: "concourse", cat: "term", tool: "place", w: 4, h: 3, cost: 6000, upkeep: 150, tier: 2, floor: true, height: 1.0, rot: true, maxLevel: 3, seats: 90 }),
  B({ id: "corridor", cat: "term", tool: "line", w: 1, h: 1, cost: 260, upkeep: 4, tier: 2, floor: true, height: 0.7, surf: 5 }),
  B({ id: "baggage", cat: "term", tool: "place", w: 4, h: 4, cost: 10500, upkeep: 360, tier: 3, floor: true, height: 0.9, rot: true, maxLevel: 3, claim: 2 }),
  B({ id: "toilets", cat: "term", tool: "place", w: 2, h: 2, cost: 2600, upkeep: 45, tier: 2, floor: true, height: 0.8, toilets: 10 }),
  B({ id: "shop", cat: "term", tool: "place", w: 2, h: 2, cost: 5200, upkeep: 110, tier: 3, floor: true, height: 0.8, shop: 14 }),
  B({ id: "cafe", cat: "term", tool: "place", w: 2, h: 2, cost: 5800, upkeep: 130, tier: 3, floor: true, height: 0.8, cafe: 18 }),
  B({ id: "info", cat: "term", tool: "place", w: 1, h: 1, cost: 1800, upkeep: 80, tier: 4, floor: true, height: 0.7 }),
  B({ id: "lounge", cat: "term", tool: "place", w: 3, h: 3, cost: 17000, upkeep: 440, tier: 5, floor: true, height: 1.0, lounge: 40, seats: 40 }),
  // landside
  B({ id: "road", cat: "land", tool: "line", w: 1, h: 1, cost: 30, upkeep: 0.4, tier: 1, height: 0, surf: 3 }),
  B({ id: "carpark", cat: "land", tool: "place", w: 4, h: 3, cost: 4200, upkeep: 40, tier: 2, height: 0, rot: true, maxLevel: 3 }),
  B({ id: "busstop", cat: "land", tool: "place", w: 3, h: 1, cost: 3200, upkeep: 170, tier: 3, height: 0.3, rot: true }),
  B({ id: "rail", cat: "land", tool: "place", w: 8, h: 2, cost: 64000, upkeep: 1500, tier: 5, height: 0.8, rot: true, max: 1 }),
  // services
  B({ id: "fuel", cat: "svc", tool: "place", w: 3, h: 3, cost: 4500, upkeep: 90, tier: 1, height: 0.5, maxLevel: 3 }),
  B({ id: "tower", cat: "svc", tool: "place", w: 2, h: 2, cost: 9000, upkeep: 330, tier: 2, height: 3.2, maxLevel: 3, max: 1 }),
  B({ id: "hangar", cat: "svc", tool: "place", w: 5, h: 4, cost: 19000, upkeep: 380, tier: 3, height: 1.4, rot: true }),
  B({ id: "fire", cat: "svc", tool: "place", w: 3, h: 3, cost: 13000, upkeep: 640, tier: 4, height: 0.8, max: 1 }),
  B({ id: "ils", cat: "svc", tool: "place", w: 2, h: 2, cost: 15000, upkeep: 430, tier: 4, height: 1.6, max: 1 }),
  B({ id: "deice", cat: "svc", tool: "place", w: 4, h: 4, cost: 9500, upkeep: 250, tier: 4, height: 0.2, max: 2 }),
  B({ id: "cargo", cat: "svc", tool: "place", w: 6, h: 4, cost: 28000, upkeep: 680, tier: 5, height: 1.2, rot: true }),
];
export const BDEF: Record<string, BDef> = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));

export interface PlaneDef {
  /** invented type name */
  name: string;
  pax: number;
  /** stand size needed 0..3 */
  stand: number;
  /** runway tiles needed */
  runway: number;
  grassOk: boolean;
  /** minimum turnaround in seconds */
  turn: number;
  fee: number;
  fuel: number;
  /** wingspan and length in tiles (for drawing and spacing) */
  span: number; len: number;
  /** how many people one dot stands for */
  group: number;
  /** landing roll in tiles */
  roll: number;
  engines: number;
  jet: boolean;
}
export const PLANES: PlaneDef[] = [
  { name: "Finch 12", pax: 12, stand: 0, runway: 20, grassOk: true, turn: 16, fee: 190, fuel: 45, span: 1.5, len: 1.25, group: 1, roll: 9, engines: 1, jet: false },
  { name: "Kestrel T50", pax: 50, stand: 0, runway: 28, grassOk: false, turn: 22, fee: 620, fuel: 160, span: 2.5, len: 2.4, group: 2, roll: 13, engines: 2, jet: false },
  { name: "Lark 90", pax: 90, stand: 1, runway: 36, grassOk: false, turn: 27, fee: 1100, fuel: 330, span: 2.7, len: 3.1, group: 3, roll: 18, engines: 2, jet: true },
  { name: "Meridian 200", pax: 180, stand: 1, runway: 44, grassOk: false, turn: 33, fee: 2000, fuel: 640, span: 3.5, len: 3.8, group: 5, roll: 22, engines: 2, jet: true },
  { name: "Aurora 350", pax: 310, stand: 2, runway: 58, grassOk: false, turn: 46, fee: 4000, fuel: 1500, span: 5.4, len: 5.6, group: 8, roll: 30, engines: 2, jet: true },
  { name: "Titan 800", pax: 500, stand: 3, runway: 70, grassOk: false, turn: 58, fee: 6500, fuel: 2600, span: 6.4, len: 6.6, group: 11, roll: 36, engines: 4, jet: true },
];

export interface AirlineDef {
  name: string; code: string;
  /** fuselage, tail, accent */
  col: [string, string, string];
  kind: "club" | "regional" | "lowcost" | "legacy" | "longhaul" | "cargo";
  classes: PlaneClass[];
  /** from which tier this airline shows interest */
  tier: number;
}
export const AIRLINES: AirlineDef[] = [
  { name: "Aeroclub", code: "AC", col: ["#f4f1e8", "#c8372d", "#2b3a55"], kind: "club", classes: [0], tier: 1 },
  { name: "Skytaxi", code: "SX", col: ["#f7f7f2", "#f2b632", "#33373d"], kind: "club", classes: [0], tier: 1 },
  { name: "Alpenflug", code: "AF", col: ["#f6f4ef", "#b8202a", "#b8202a"], kind: "regional", classes: [0, 1, 2], tier: 1 },
  { name: "Nordlicht Air", code: "NL", col: ["#eef2f6", "#17325c", "#39a0c9"], kind: "regional", classes: [1, 2], tier: 2 },
  { name: "Zephyr Regional", code: "ZR", col: ["#f5f7f9", "#3f9bd6", "#f5f7f9"], kind: "regional", classes: [1, 2, 3], tier: 2 },
  { name: "Solara", code: "SO", col: ["#f79a1f", "#f7d21f", "#ffffff"], kind: "lowcost", classes: [2, 3], tier: 3 },
  { name: "Volata", code: "VO", col: ["#ffffff", "#c2188b", "#5a1a8a"], kind: "lowcost", classes: [3], tier: 3 },
  { name: "Blue Heron Air", code: "BH", col: ["#e9edf2", "#1c4fa0", "#9aa9bd"], kind: "legacy", classes: [2, 3, 4], tier: 3 },
  { name: "Verdant Air", code: "VA", col: ["#f4f6f1", "#1f7a4d", "#d7c35a"], kind: "legacy", classes: [3, 4], tier: 4 },
  { name: "Aurelia Airways", code: "AU", col: ["#f6f1e6", "#7a1626", "#c9a14a"], kind: "longhaul", classes: [4, 5], tier: 5 },
  { name: "Tasman Star", code: "TS", col: ["#f2f6f6", "#0f7f86", "#e0b54a"], kind: "longhaul", classes: [4, 5], tier: 5 },
  { name: "Jade Orient", code: "JO", col: ["#f7f7f4", "#0f8f6f", "#d1343a"], kind: "longhaul", classes: [4, 5], tier: 6 },
  { name: "Borealis Cargo", code: "BC", col: ["#f2f2f0", "#1b3f7a", "#e2572b"], kind: "cargo", classes: [1, 3, 4], tier: 5 },
  { name: "Packhorse Freight", code: "PF", col: ["#8d949c", "#f2c21a", "#2a2d31"], kind: "cargo", classes: [3, 4, 5], tier: 6 },
];

/** Destinations: name and reach (0 short, 1 medium, 2 long). */
export const CITIES: [string, number][] = [
  ["Zürich", 0], ["Bern", 0], ["Genf", 0], ["München", 0], ["Mailand", 0], ["Lyon", 0], ["Stuttgart", 0], ["Innsbruck", 0], ["Salzburg", 0], ["Basel", 0],
  ["Wien", 1], ["Berlin", 1], ["Paris", 1], ["London", 1], ["Amsterdam", 1], ["Madrid", 1], ["Rom", 1], ["Barcelona", 1], ["Oslo", 1], ["Lissabon", 1],
  ["Athen", 1], ["Stockholm", 1], ["Dublin", 1], ["Prag", 1], ["Istanbul", 1], ["Palma", 1], ["Kopenhagen", 1], ["Warschau", 1], ["Helsinki", 1], ["Reykjavik", 1],
  ["New York", 2], ["Tokio", 2], ["Singapur", 2], ["Dubai", 2], ["São Paulo", 2], ["Toronto", 2], ["Kapstadt", 2], ["Sydney", 2], ["Los Angeles", 2], ["Bangkok", 2],
  ["Delhi", 2], ["Seoul", 2], ["Nairobi", 2], ["Mexiko-Stadt", 2], ["Hongkong", 2], ["Chicago", 2],
];
/** English names where they differ. */
export const CITIES_EN: Record<string, string> = {
  "Genf": "Geneva", "München": "Munich", "Mailand": "Milan", "Wien": "Vienna", "Rom": "Rome", "Lissabon": "Lisbon", "Athen": "Athens",
  "Prag": "Prague", "Kopenhagen": "Copenhagen", "Warschau": "Warsaw", "Tokio": "Tokyo", "Singapur": "Singapore", "Kapstadt": "Cape Town",
  "Mexiko-Stadt": "Mexico City", "Hongkong": "Hong Kong",
};

export type GoalKind = "pax" | "ontime" | "sat" | "airlines" | "cls" | "cargo" | "asphalt" | "gates" | "flights" | "rep";
export interface Goal { kind: GoalKind; n: number }
export interface TierDef { id: string; goals: Goal[]; reward: number }
/** goals[] lead from this tier to the next one */
export const TIERS: TierDef[] = [
  { id: "airfield", goals: [{ kind: "pax", n: 60 }, { kind: "flights", n: 6 }], reward: 6000 },
  { id: "aerodrome", goals: [{ kind: "pax", n: 300 }, { kind: "asphalt", n: 1 }, { kind: "ontime", n: 70 }], reward: 15000 },
  { id: "regional", goals: [{ kind: "pax", n: 1500 }, { kind: "airlines", n: 3 }, { kind: "sat", n: 60 }], reward: 35000 },
  { id: "national", goals: [{ kind: "pax", n: 4200 }, { kind: "gates", n: 4 }, { kind: "ontime", n: 70 }], reward: 80000 },
  { id: "international", goals: [{ kind: "pax", n: 9000 }, { kind: "cls", n: 4 }, { kind: "cargo", n: 4 }, { kind: "sat", n: 65 }], reward: 160000 },
  { id: "major", goals: [{ kind: "pax", n: 17000 }, { kind: "airlines", n: 8 }, { kind: "cls", n: 5 }, { kind: "ontime", n: 72 }], reward: 300000 },
  { id: "mega", goals: [{ kind: "pax", n: 30000 }, { kind: "sat", n: 75 }], reward: 500000 },
];

export interface DiffDef {
  startMoney: number;
  income: number;
  cost: number;
  /** contract penalties for late or diverted flights */
  penalty: number;
  bankrupt: boolean;
  /** how long a plane holds before it diverts, seconds */
  hold: number;
  loanRate: number;
  loanMax: number;
  moodDrop: number;
}
export const DIFFS: Record<Diff, DiffDef> = {
  relaxed: { startMoney: 60000, income: 1.25, cost: 0.8, penalty: 0, bankrupt: false, hold: 120, loanRate: 0.004, loanMax: 100000, moodDrop: 0.6 },
  normal: { startMoney: 40000, income: 1, cost: 1, penalty: 0.5, bankrupt: false, hold: 90, loanRate: 0.008, loanMax: 80000, moodDrop: 1 },
  hard: { startMoney: 28000, income: 0.85, cost: 1.15, penalty: 1, bankrupt: true, hold: 70, loanRate: 0.014, loanMax: 60000, moodDrop: 1.4 },
};

export const ACHIEVEMENTS = [
  "first-landing", "first-contract", "tier-aerodrome", "tier-regional", "tier-national", "tier-international", "tier-major", "tier-mega",
  "first-jet", "first-widebody", "first-jumbo", "perfect-day", "pax-1000", "pax-10000", "pax-25000", "night-owl", "storm-rider", "full-house",
  "cargo-king", "happy-crowd", "daily-done", "daily-gold", "hard-regional", "hard-major", "two-runways", "shopping-mile", "debt-free", "no-diversions",
] as const;

export const LAND_PRICE = 9000;
export const TREE_COST = 35;
