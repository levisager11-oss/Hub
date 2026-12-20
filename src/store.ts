// What the game keeps in the browser: settings, the career, the sandbox, today's challenge, the airports and their medals.
import type { Lang } from "./i18n";
import { AIRPORTS, TIERS } from "./sim/defs";
import { deserialize, serialize } from "./sim/save";
import type { World } from "./sim/world";

export interface Settings { lang: Lang | ""; music: number; sfx: number; muteMusic: boolean; muteSfx: boolean; quality: number; inside: "auto" | "on" | "off"; fps: boolean; tutorialDone: boolean; speed: number }
export interface Store {
  v: 1; settings: Settings; career: string | null; sandbox: string | null; daily: { key: string; best: number; save: string | null }; ach: string[];
  /** one save per airport, the best medal (1 bronze .. 3 gold) and best score at each */
  airports: Record<string, string | null>; medals: Record<string, number>; apBest: Record<string, number>;
  /** the highest career class ever reached (opens airports) */
  bestTier: number;
  /** this week's goals: the week (its Monday) and which of the three are done (bits) */
  week: { key: string; done: number };
  /** a shared airport opened from Toki, played as a sandbox copy */
  shared: { id: string; name: string; save: string | null } | null;
}

const KEY = "hub-airport-v1";
const defaults = (): Store => ({
  v: 1, settings: { lang: "", music: 0.5, sfx: 0.7, muteMusic: false, muteSfx: false, quality: 1, inside: "auto", fps: false, tutorialDone: false, speed: 1 }, career: null, sandbox: null, daily: { key: "", best: 0, save: null }, ach: [],
  airports: {}, medals: {}, apBest: {}, bestTier: 0, week: { key: "", done: 0 }, shared: null,
});
const obj = <T>(v: unknown, d: T): T => (v && typeof v === "object" && !Array.isArray(v) ? (v as T) : d);

export let store: Store = defaults();

export function loadStore() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as Partial<Store>;
    if (!p || typeof p !== "object") return;
    const d = defaults();
    store = {
      ...d, ...p, settings: { ...d.settings, ...(p.settings ?? {}) }, daily: { ...d.daily, ...(p.daily ?? {}) }, ach: Array.isArray(p.ach) ? p.ach : [],
      airports: obj(p.airports, {}), medals: obj(p.medals, {}), apBest: obj(p.apBest, {}), bestTier: Number(p.bestTier) || 0,
      week: { ...d.week, ...obj(p.week, {}) }, shared: p.shared && typeof p.shared.id === "string" ? p.shared : null,
    };
  } catch { store = defaults(); }
}
export function saveStore() {
  try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage full or blocked: play on without saving */ }
}
export function saveWorld(w: World) {
  if (w.over === "bankrupt") { if (w.mode === "career") store.career = null; saveStore(); return; }
  const s = serialize(w);
  if (w.mode === "career") { store.career = s; store.bestTier = Math.max(store.bestTier, w.tier); }
  else if (w.mode === "airport") {
    store.airports[w.ap] = s;
    store.medals[w.ap] = Math.max(store.medals[w.ap] ?? 0, w.medal);
    store.apBest[w.ap] = Math.max(store.apBest[w.ap] ?? 0, w.best.score);
  } else if (w.mode === "sandbox" && w.from !== undefined) { if (store.shared && store.shared.id === w.from) store.shared.save = s; }
  else if (w.mode === "sandbox") store.sandbox = s;
  else if (w.mode === "daily") { if (store.daily.key !== w.dailyKey) store.daily = { key: w.dailyKey, best: 0, save: null }; store.daily.save = w.over ? null : s; }
  saveStore();
}
export function loadWorld(which: "career" | "sandbox" | "daily"): World | null {
  const raw = which === "career" ? store.career : which === "sandbox" ? store.sandbox : store.daily.save;
  if (!raw) return null;
  const w = deserialize(raw);
  if (!w) { if (which === "career") store.career = null; else if (which === "sandbox") store.sandbox = null; else store.daily.save = null; }
  return w;
}
export function loadAirport(id: string): World | null {
  const raw = store.airports[id];
  if (!raw) return null;
  const w = deserialize(raw);
  if (!w || w.mode !== "airport" || w.ap !== id) { store.airports[id] = null; return null; }
  return w;
}
export function loadShared(): World | null {
  const raw = store.shared?.save;
  if (!raw) return null;
  const w = deserialize(raw);
  if (!w) { store.shared!.save = null; return null; }
  return w;
}
/** The highest career class reached: the saved career, the record, and the class badges earned. */
export function careerTier(): number {
  let t = store.bestTier;
  const c = peek(store.career);
  if (c) t = Math.max(t, c.tier);
  TIERS.forEach((x, i) => { if (store.ach.includes("tier-" + x.id)) t = Math.max(t, i + 1); });
  return t;
}
/** Is this airport open: the career has reached its class, or the airport before it has a medal. */
export function airportOpen(i: number): boolean {
  const a = AIRPORTS[i];
  if (!a) return false;
  return careerTier() >= a.opens || (i > 0 && (store.medals[AIRPORTS[i - 1].id] ?? 0) >= 1);
}
export const medalCount = () => AIRPORTS.reduce((n, a) => n + Math.min(3, store.medals[a.id] ?? 0), 0);

/** Peek at a save for the menu without building the whole world. */
export function peek(raw: string | null): { day: number; tier: number; diff: string } | null {
  if (!raw) return null;
  try { const p = JSON.parse(raw); return { day: p.day ?? 1, tier: p.tier ?? 1, diff: p.diff ?? "normal" }; } catch { return null; }
}
export const todayKey = () => new Date().toISOString().slice(0, 10);
/** The week the goals of the week belong to: the date of its Monday (UTC), and days until the next one. */
export function weekKey(now = new Date()): { key: string; left: number } {
  const day = (now.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day));
  return { key: mon.toISOString().slice(0, 10), left: 7 - day };
}
/** This week's progress, started afresh when a new week begins. */
export function weekNow(): { key: string; done: number; left: number } {
  const { key, left } = weekKey();
  if (store.week.key !== key) store.week = { key, done: 0 };
  return { key, done: store.week.done, left };
}
