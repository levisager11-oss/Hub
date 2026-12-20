// Scores, achievements, stats and shared airports go to Toki when the game runs there. Elsewhere nothing happens.
export interface CreationItem { id: string; name: string; by: string; picture: string; remixOf: string | null; at: string; mine: boolean }
interface Toki {
  score?: (points: number, board?: string) => void; achievement?: (id: string) => void; event?: (name: string) => void;
  share?: (c: { name: string; data: string; picture: string; remixOf: string | null }) => Promise<{ id: string }>;
  creations?: (o: { list: "new" | "friends" | "mine"; after?: string | null; limit?: number }) => Promise<{ items: CreationItem[]; next: string | null }>;
  creation?: (id: string) => Promise<CreationItem & { data: string }>;
  unshare?: (id: string) => Promise<boolean>;
  report?: (id: string) => Promise<boolean>;
  onCreation?: (fn: (id: string) => void) => void;
  onShare?: (fn: (state: string) => void) => void;
  shareState?: string | null;
}
const api = (): Toki | undefined => (window as unknown as { toki?: Toki }).toki;
const sent = new Set<string>();
/** An error with Toki's code ("login", "off", "too_big", ...); "not_in_toki" outside Toki. */
const missing = () => Object.assign(new Error("toki: not_in_toki"), { code: "not_in_toki" });

export const toki = {
  score(points: number, board = "") { try { const s = api()?.score; if (!s) return; if (board) s(Math.round(points), board); else s(Math.round(points)); } catch { /* ignore */ } },
  achievement(id: string) { if (sent.has("a" + id)) return; sent.add("a" + id); try { api()?.achievement?.(id); } catch { /* ignore */ } },
  event(name: string) { if (sent.has("e" + name)) return; sent.add("e" + name); try { api()?.event?.(name); } catch { /* ignore */ } },
  // shared airports
  shareState(): string { return api()?.shareState ?? (api()?.share ? "" : "off"); },
  onShare(fn: (state: string) => void) { try { api()?.onShare?.(fn); } catch { /* ignore */ } },
  onCreation(fn: (id: string) => void) { try { api()?.onCreation?.(fn); } catch { /* ignore */ } },
  share(c: { name: string; data: string; picture: string; remixOf: string | null }) { const a = api(); return a?.share ? a.share(c) : Promise.reject(missing()); },
  creations(list: "new" | "friends" | "mine", after: string | null) { const a = api(); return a?.creations ? a.creations({ list, after, limit: 12 }) : Promise.reject(missing()); },
  creation(id: string) { const a = api(); return a?.creation ? a.creation(id) : Promise.reject(missing()); },
  unshare(id: string) { const a = api(); return a?.unshare ? a.unshare(id) : Promise.reject(missing()); },
  report(id: string) { const a = api(); return a?.report ? a.report(id) : Promise.reject(missing()); },
};
/** The code of a failed Toki call, for a short text of our own. */
export const errCode = (e: unknown) => {
  const c = (e as { code?: unknown })?.code;
  return typeof c === "string" && /^(not_in_toki|login|off|too_big|limit|name|gone|busy|error)$/.test(c) ? c : "error";
};
