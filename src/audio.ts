// Sounds and music. Files live in public/audio/; a missing file is simply silent.
const SFX = ["ui_click", "ui_open", "ui_error", "build_place", "build_paint", "bulldoze", "cash", "contract_signed", "tier_up", "jet_takeoff", "jet_landing", "prop_flyby", "pa_chime", "warning", "thunder"] as const;
const LOOPS = ["rain_loop", "terminal_loop", "airfield_loop"] as const;
const MUSIC = ["music_1", "music_2", "music_3"];
export type Sfx = (typeof SFX)[number];
type Loop = (typeof LOOPS)[number];

export interface AudioSettings { music: number; sfx: number; muteMusic: boolean; muteSfx: boolean }

let ctx: AudioContext | null = null;
let sfxGain: GainNode | null = null;
const buffers = new Map<string, AudioBuffer>();
const loops = new Map<Loop, { gain: GainNode; src: AudioBufferSourceNode | null; want: number }>();
let set: AudioSettings = { music: 0.5, sfx: 0.7, muteMusic: false, muteSfx: false };
let music: HTMLAudioElement | null = null;
let track = Math.floor(Math.random() * MUSIC.length);
let unlocked = false, hidden = false, musicTimer = 0;
const last = new Map<string, number>();
const url = (n: string) => `./audio/${n}.mp3`;

async function load(name: string) {
  if (!ctx || buffers.has(name)) return;
  try {
    const r = await fetch(url(name));
    if (!r.ok) return;
    const buf = await ctx.decodeAudioData(await r.arrayBuffer());
    buffers.set(name, buf);
    if ((LOOPS as readonly string[]).includes(name)) startLoop(name as Loop);
  } catch { /* no sound for this one */ }
}

function startLoop(name: Loop) {
  const l = loops.get(name), buf = buffers.get(name);
  if (!ctx || !l || !buf || l.src) return;
  const s = ctx.createBufferSource();
  s.buffer = buf; s.loop = true;
  s.loopStart = Math.min(0.06, buf.duration * 0.02); s.loopEnd = Math.max(s.loopStart + 0.5, buf.duration - 0.09);
  s.connect(l.gain);
  try { s.start(0, s.loopStart); l.src = s; } catch { /* ignore */ }
}

function nextTrack() {
  if (!unlocked || hidden) return;
  if (!music) {
    music = new Audio();
    music.preload = "auto";
    music.addEventListener("ended", () => { track = (track + 1) % MUSIC.length; window.clearTimeout(musicTimer); musicTimer = window.setTimeout(nextTrack, 5000); });
    music.addEventListener("error", () => { /* missing track: stay quiet */ });
  }
  music.src = url(MUSIC[track]);
  applyVolumes();
  if (!set.muteMusic && set.music > 0) music.play().catch(() => { /* not allowed yet */ });
}

function applyVolumes() {
  if (sfxGain && ctx) sfxGain.gain.setTargetAtTime(set.muteSfx ? 0 : set.sfx, ctx.currentTime, 0.05);
  if (music) {
    music.volume = Math.max(0, Math.min(1, set.music * 0.55));
    const on = !set.muteMusic && set.music > 0 && !hidden && unlocked;
    if (on && music.paused && music.src) music.play().catch(() => { /* ignore */ });
    if (!on && !music.paused) music.pause();
  }
}

export const audio = {
  settings(s: AudioSettings) { set = s; applyVolumes(); },
  /** Call from the first tap or key press. */
  unlock() {
    if (unlocked) { if (ctx && ctx.state === "suspended" && !hidden) ctx.resume().catch(() => { /* ignore */ }); return; }
    unlocked = true;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
      sfxGain = ctx.createGain(); sfxGain.connect(ctx.destination);
      for (const n of LOOPS) { const g = ctx.createGain(); g.gain.value = 0; g.connect(sfxGain); loops.set(n, { gain: g, src: null, want: 0 }); }
      applyVolumes();
      for (const n of SFX) load(n);
      for (const n of LOOPS) load(n);
    } catch { ctx = null; }
    nextTrack();
  },
  play(name: Sfx, vol = 1, rate = 1, gapMs = 60) {
    if (!ctx || !sfxGain || hidden || set.muteSfx) return;
    const now = performance.now();
    if (now - (last.get(name) ?? -1e9) < gapMs) return;
    last.set(name, now);
    const buf = buffers.get(name);
    if (!buf) return;
    try {
      const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
      const g = ctx.createGain(); g.gain.value = Math.max(0, Math.min(1.5, vol));
      s.connect(g); g.connect(sfxGain); s.start();
    } catch { /* ignore */ }
  },
  /** How loud each background loop should be, 0..1. */
  ambience(v: Partial<Record<Loop, number>>) {
    if (!ctx) return;
    for (const n of LOOPS) { const l = loops.get(n); if (!l) continue; const want = Math.max(0, Math.min(1, v[n] ?? 0)); if (Math.abs(want - l.want) > 0.01) { l.want = want; l.gain.gain.setTargetAtTime(want, ctx.currentTime, 0.4); } }
  },
  hidden(h: boolean) {
    hidden = h;
    if (ctx) { if (h) ctx.suspend().catch(() => { /* ignore */ }); else if (unlocked) ctx.resume().catch(() => { /* ignore */ }); }
    applyVolumes();
  },
};
