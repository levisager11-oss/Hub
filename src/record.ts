// Recording mode, for the promo videos made by toki-clips: with ?record=1&scene=<n>&seed=<number>
// the game shows one scene that plays itself. This file is only loaded then (see main.ts), and
// normal players never get it.
import { app, enterWorld } from "./app";
import { fx } from "./render/renderer";
import { PLANES } from "./sim/defs";
import { demoWorld, PLAN } from "./sim/bot";
import { Rng } from "./sim/rng";
import { acceptContract, blockers, declineOffer, makeOffer } from "./sim/sim";
import { H, HOUR, W } from "./sim/types";
import { createWorld, infra, type World } from "./sim/world";
import { store } from "./store";

interface Moment { t: number; kind: string; text: string }
interface SceneInfo { id: number; name: string; about: string }
interface Recording {
  ready: boolean;
  canvas: HTMLCanvasElement | null;
  scene: SceneInfo;
  scenes: SceneInfo[];
  moments: Moment[];
  stats: Record<string, number | string>;
}

export const SCENES: SceneInfo[] = [
  { id: 0, name: "rush-hour", about: "A grown airport in the morning rush: jets taxi to their stands while passengers fill the terminal." },
  { id: 1, name: "from-grass", about: "A bare field becomes an airport: the runway, taxiways, stands and terminal appear tile by tile, and the first planes arrive." },
  { id: 2, name: "storm", about: "A thunderstorm over a busy airport: rain falls, lightning flickers, the runway and terminal lights glow and planes keep moving." },
  { id: 3, name: "terminal", about: "A close view from above of the stands and terminal: planes park at the gates and tiny passengers move through the building." },
  { id: 4, name: "golden-landings", about: "Planes land and take off in the low evening sun, followed by the camera from touchdown to the stand." },
];

const CSS = `
  #ui, #menu { display: none !important; }
  * { cursor: none !important; }
`;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export async function record(params: URLSearchParams, startLoop: () => void) {
  const sceneId = Math.abs(Math.floor(Number(params.get("scene")) || 0)) % SCENES.length;
  const seed = Math.floor(Number(params.get("seed")) || 1);
  const rec: Recording = { ready: false, canvas: app.canvas, scene: SCENES[sceneId], scenes: SCENES, moments: [], stats: {} };
  (window as unknown as { __record: Recording }).__record = rec;

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  document.getElementById("ui")?.setAttribute("hidden", "");

  // Everything that looks random is seeded: the same seed gives the same video.
  const rng = new Rng(seed * 7919 + sceneId * 104729 + 17);
  const draw = new Rng(seed * 31337 + 5);
  Math.random = () => draw.next();
  fx.calm = true;
  fx.lift = sceneId === 2 ? 0.85 : 0;
  store.settings.quality = 2;
  store.settings.inside = "auto";

  const sim = rng.int(1 << 30);
  const w = makeWorld(sceneId, sim, rng);
  enterWorld(w);
  app.speed = 1;
  app.paused = false;

  const view = scenes[sceneId](w, rng);
  app.cam.vx = app.cam.vy = 0;
  view.cam(0, 0.016, true);

  let t = 0, last = performance.now(), frames = 0;
  const seen = new Set<number>();
  let thunder = fx.thunder, lastMoment = -9;
  const moment = (kind: string, text: string, gap = 2) => { if (t - lastMoment < gap) return; lastMoment = t; rec.moments.push({ t: Math.round(t * 10) / 10, kind, text }); };
  const tick = () => {
    requestAnimationFrame(tick);
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (rec.ready) t += dt;
    view.cam(t, dt, false);
    view.tick?.(t, dt);
    app.cam.vx = app.cam.vy = 0;
    // moments and numbers
    const cur = app.w!;
    for (const p of cur.planes) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      if (p.state === "approach" || p.state === "landing") moment("landing", `a ${PLANES[p.cls].name ?? "plane"} comes in to land`, 4);
    }
    if (seen.size > 400) seen.clear();
    if (fx.thunder !== thunder) { thunder = fx.thunder; moment("lightning", "lightning over the airport", 3); }
    if (frames % 30 === 0) {
      let pax = 0;
      for (const p of cur.pax) pax += p.n;
      rec.stats = { passengers: pax, planes: cur.planes.length, hour: Math.round(((cur.time / HOUR) % 24) * 10) / 10, weather: cur.weather, day: cur.day, buildings: cur.b.size };
    }
    frames++;
    if (!rec.ready && frames > 3) rec.ready = true;
  };
  requestAnimationFrame(tick);
  startLoop();

  view.onMoment = moment;
}

// ---------- worlds ----------
function makeWorld(scene: number, seed: number, rng: Rng): World {
  const warm = 120 + rng.int(100);
  // demoWorld starts its clock at hour * HOUR - warm, so the warm-up must fit before the hour
  const demo = (hour: number, load: number) => demoWorld(seed, hour, Math.min(warm, hour * HOUR - 1), load);
  switch (scene) {
    case 0: return demo(7.6 + rng.range(0, 1.2), 2.6);
    case 1: return buildWorld(seed);
    case 2: {
      const w = demo(17.2 + rng.range(0, 0.6), 2.6);
      w.weather = "storm"; w.weatherT = 5000; w.wet = 1;
      return w;
    }
    case 3: return demo(8.2 + rng.range(0, 1.2), 3);
    default: return demo(16.6 + rng.range(0, 0.6), 2.4);
  }
}

function buildWorld(seed: number): World {
  const w = createWorld({ seed, mode: "sandbox", diff: "relaxed", events: false });
  w.time = 8.2 * HOUR; w.tut = 99; w.rep = 70;
  return w;
}

// ---------- cameras ----------
interface View { cam: (t: number, dt: number, snap: boolean) => void; tick?: (t: number, dt: number) => void; onMoment?: (k: string, text: string, gap?: number) => void }
type SceneFn = (w: World, rng: Rng) => View;

/** Eases the camera toward a target; snap puts it there at once. */
function follow(x: number, y: number, z: number, dt: number, snap: boolean, rate = 2.2) {
  const c = app.cam, k = snap ? 1 : 1 - Math.exp(-dt * rate);
  c.x = lerp(c.x, x, k); c.y = lerp(c.y, y, k); c.z = c.tz = lerp(c.z, z, k);
  c.ax = c.vw / 2; c.ay = c.vh / 2;
}

const scenes: SceneFn[] = [
  // 0 rush hour: a slow drift along the stands and terminal
  (_w, rng) => {
    const ph = rng.range(0, 6.28), per = rng.range(50, 70), z = rng.range(20, 22);
    return { cam: (t, dt, snap) => follow(92 + 20 * Math.sin(ph + (t / per) * 6.28), 75 + 1.2 * Math.sin(t / 17 + ph), z + 0.8 * Math.sin(t / 23), dt, snap, 1.5) };
  },
  // 1 from grass: the bot builds the airport step by step, the camera follows the new things
  (w, rng) => {
    const steps = PLAN.filter((s) => !/^(runway_grass |runway \d+-\d+$|land |upgrade )/.test(s.name) || s.name === "runway 34-141");
    steps.sort((a, b) => (a.name === "runway 34-141" ? -1 : b.name === "runway 34-141" ? 1 : 0));
    let si = 0, acc = 0, offerT = 0;
    let tx = 88, ty = 68, tz = 7;
    let prevSurf = w.surf.slice(), prevObj = w.obj.slice();
    // eslint-disable-next-line prefer-const
    let v!: View;
    const next = () => {
        const s = steps[si++];
        s.run(w);
        let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let i = 0; i < w.surf.length; i++) {
          if (w.surf[i] === prevSurf[i] && w.obj[i] === prevObj[i]) continue;
          const x = i % W, y = (i / W) | 0;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        prevSurf = w.surf.slice(); prevObj = w.obj.slice();
        if (x1 >= 0) {
          const sx = x1 - x0 + 1;
          tx = (x0 + x1 + 1) / 2; ty = (y0 + y1 + 1) / 2;
          tz = clamp(500 / (sx + 10), 8.5, 15);
          if (si > 4) v.onMoment?.("build", s.name.replace(/@.*/, "").replace(/_/g, " ") + " built", 3);
        }
    };
    v = {
      cam: (_t, dt, snap) => follow(tx, ty, tz, dt, snap, 1.1),
      tick: (t, dt) => {
        acc -= dt;
        if (si >= steps.length) {
          // finished: look over the working airport
          tx = 92 + 18 * Math.sin(t / 14); ty = 74 + 1.5 * Math.sin(t / 9); tz = 20;
          return;
        }
        if (acc > 0) return;
        // faster at the start, calmer once there is something to look at
        acc = si < 6 ? 0.35 : 0.5 + rng.range(0, 0.3);
        next();
      },
    };
    // airlines sign up once there is something to land on
    const offers = () => {
      const inf = infra(w);
      for (let i = 0; i < 6; i++) {
        const c = makeOffer(w);
        if (!c) break;
        const size = PLANES[c.cls].stand;
        let stands = 0;
        for (const s of inf.stands.values()) if (s.size === size || (size > 0 && s.size === size + 1)) stands++;
        const n = w.contracts.filter((x) => x.active && PLANES[x.cls].stand === size).reduce((q, x) => q + x.slots.length, 0);
        if (!blockers(w, c).length && n + c.slots.length <= stands * 1.6) acceptContract(w, c.id); else declineOffer(w, c.id);
      }
    };
    const inner = v.tick!;
    v.tick = (t, dt) => {
      inner(t, dt);
      offerT -= dt;
      if (offerT <= 0 && si > 10) { offerT = 3; offers(); }
    };
    // the runway and the first taxiway are down when the picture opens
    next(); next();
    return v;
  },
  // 2 storm at night: along the stands, then out over the runway
  (_w, rng) => {
    const ph = rng.range(0, 6.28), z = rng.range(20, 22);
    return { cam: (t, dt, snap) => follow(88 + 22 * Math.sin(ph + t / 13), 72.8 + 1.5 * (0.5 + 0.5 * Math.sin(t / 19 + ph)), z, dt, snap, 1.4) };
  },
  // 3 terminal: close, along the check-in, security and concourse
  (_w, rng) => {
    const ph = rng.range(0, 6.28), z = rng.range(21, 25);
    return { cam: (t, dt, snap) => follow(88 + 14 * Math.sin(ph + t / 12), 78 + 1.2 * Math.sin(t / 7 + ph), z, dt, snap, 1.6) };
  },
  // 4 landings: the camera follows one plane at a time
  (w, rng) => {
    let id = 0, hold = 0;
    return {
      cam: (_t, dt, snap) => {
        const cur = w.planes.find((p) => p.id === id);
        if (!cur || cur.state === "gone" || cur.state === "parked" || hold <= 0) {
          // next: a plane about to land or about to take off; otherwise whoever moves
          const rank = (p: (typeof w.planes)[number]) => (p.state === "landing" ? 0 : p.state === "takeoff" || p.state === "lineup" ? 1 : p.state === "approach" ? 2 : p.state === "taxiIn" || p.state === "taxiOut" ? 3 : 9);
          const pool = w.planes.filter((p) => rank(p) < 9 && p.id !== id).sort((a, b) => rank(a) - rank(b) || a.id - b.id);
          if (pool.length) { id = pool[0].id; hold = 12 + rng.range(0, 6); }
        }
        const p = w.planes.find((q) => q.id === id);
        hold -= dt;
        if (p) {
          const lead = p.speed > 4 ? 6 : 0;
          follow(p.x + Math.cos(p.hdg) * lead * 0.5, p.y + Math.sin(p.hdg) * lead * 0.5, p.state === "landing" || p.state === "takeoff" ? 24 : 28, dt, snap, 4);
        } else follow(app.cam.x, app.cam.y, 11, dt, snap, 1);
      },
    };
  },
];
