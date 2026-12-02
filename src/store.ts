// What the game keeps in the browser: settings, the career, the sandbox and today's challenge.
import type { Lang } from "./i18n";
import { deserialize, serialize } from "./sim/save";
import type { World } from "./sim/world";

export interface Settings { lang: Lang | ""; music: number; sfx: number; muteMusic: boolean; muteSfx: boolean; quality: number; inside: "auto" | "on" | "off"; fps: boolean; tutorialDone: boolean; speed: number }
export interface Store { v: 1; settings: Settings; career: string | null; sandbox: string | null; daily: { key: string; best: number; save: string | null }; ach: string[] }

const KEY = "hub-airport-v1";
const defaults = (): Store => ({ v: 1, settings: { lang: "", music: 0.5, sfx: 0.7, muteMusic: false, muteSfx: false, quality: 1, inside: "auto", fps: false, tutorialDone: false, speed: 1 }, career: null, sandbox: null, daily: { key: "", best: 0, save: null }, ach: [] });

export let store: Store = defaults();

export function loadStore() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as Partial<Store>;
    if (!p || typeof p !== "object") return;
    const d = defaults();
    store = { ...d, ...p, settings: { ...d.settings, ...(p.settings ?? {}) }, daily: { ...d.daily, ...(p.daily ?? {}) }, ach: Array.isArray(p.ach) ? p.ach : [] };
  } catch { store = defaults(); }
}
export function saveStore() {
  try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage full or blocked: play on without saving */ }
}
export function saveWorld(w: World) {
  if (w.over === "bankrupt") { if (w.mode === "career") store.career = null; saveStore(); return; }
  const s = serialize(w);
  if (w.mode === "career") store.career = s;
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
/** Peek at a save for the menu without building the whole world. */
export function peek(raw: string | null): { day: number; tier: number; diff: string } | null {
  if (!raw) return null;
  try { const p = JSON.parse(raw); return { day: p.day ?? 1, tier: p.tier ?? 1, diff: p.diff ?? "normal" }; } catch { return null; }
}
export const todayKey = () => new Date().toISOString().slice(0, 10);
