// Scores, achievements and stats go to Toki when the game runs there. Elsewhere nothing happens.
interface Toki { score?: (points: number, board?: string) => void; achievement?: (id: string) => void; event?: (name: string) => void }
const api = (): Toki | undefined => (window as unknown as { toki?: Toki }).toki;
const sent = new Set<string>();

export const toki = {
  score(points: number, board = "") { try { const s = api()?.score; if (!s) return; if (board) s(Math.round(points), board); else s(Math.round(points)); } catch { /* ignore */ } },
  achievement(id: string) { if (sent.has("a" + id)) return; sent.add("a" + id); try { api()?.achievement?.(id); } catch { /* ignore */ } },
  event(name: string) { if (sent.has("e" + name)) return; sent.add("e" + name); try { api()?.event?.(name); } catch { /* ignore */ } },
};
