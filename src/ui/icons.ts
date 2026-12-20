// Line icons for the interface, and small pictures of the things you can build.
import { BDEF } from "../sim/defs";
import type { Building } from "../sim/types";
import { buildingSprite, roofTile, SPRITE_MARGIN } from "../render/buildings";
import { planeSprite } from "../render/sprites";

const P: Record<string, string> = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>',
  ff: '<path d="M4 6l8 6-8 6zM13 6l8 6-8 6z" fill="currentColor"/>',
  fff: '<path d="M2 7l6 5-6 5zM9 7l6 5-6 5zM16 7l6 5-6 5z" fill="currentColor"/>',
  build: '<path d="M3 21h18M5 21V9l6-4v16M11 9h8v12M14 13h2M14 17h2M7.5 12h1M7.5 16h1"/>',
  flights: '<path d="M2.5 19h19M4 14.5l3.2.4 3.3-2.4-5.2-5 1.6-.6 7.6 3.4 3.6-2.5c1.2-.8 2.9-.7 3.4.3.4.9-.4 1.9-1.6 2.6L8.2 16.4 4.6 16z"/>',
  airlines: '<path d="M4 20V4M4 5h11l-2 3.5 2 3.5H4"/><circle cx="17.5" cy="17" r="2.5"/>',
  money: '<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.5-.9-1.5-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1 1.800 2.800 2.100c1.900.3 2.900.9 2.900 2.200s-1.300 2.100-2.900 2.100c-1.400 0-2.500-.6-3-1.600M12 6v1.800M12 16.200V18"/>',
  goals: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1.500A3.500 3.500 0 0 0 7.500 11M17 6h3v1.500a3.500 3.500 0 0 1-3.500 3.500M12 14v4M8.500 20h7M9.500 18h5"/>',
  view: '<path d="M2 12s3.800-6.500 10-6.500S22 12 22 12s-3.800 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.600-5.900M20 4v4.500h-4.500"/>',
  check: '<path d="M4.500 12.500l5 5L19.500 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M8 5L3.500 9.500 8 14M4 9.500h10a5.500 5.500 0 0 1 0 11h-3"/>',
  bulldoze: '<path d="M4 7h16M9 7V4.500h6V7M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  land: '<path d="M4 20V5l5-2 6 2 5-2v15l-5 2-6-2zM9 3v15M15 5v15"/>',
  star: '<path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z" fill="currentColor"/>',
  lock: '<rect x="5.500" y="11" width="13" height="9" rx="2"/><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>',
  clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300l1.800 1.800M16.900 16.900l1.800 1.800M5.300 18.700l1.800-1.800M16.900 7.100l1.800-1.800"/>',
  night: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
  cloudy: '<path d="M7 18.500a4 4 0 0 1-.500-8 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 18.500z"/>',
  rain: '<path d="M7 15.500a4 4 0 0 1-.500-8 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 15.500zM8.500 18.500l-1 2.500M12.500 18.500l-1 2.500M16.500 18.500l-1 2.500"/>',
  storm: '<path d="M7 14.500a4 4 0 0 1-.500-8 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 14.500M12.500 12.500l-2.500 4.500h4l-2.500 4.500"/>',
  fog: '<path d="M7 12.500a4 4 0 0 1-.500-8A5.500 5.500 0 0 1 17 3.800a4.600 4.600 0 0 1 1 8.700M4 16h16M6 19.500h12"/>',
  snow: '<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500"/>',
  sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>',
  mute: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.800v2.400M12 18.800v2.400M2.800 12h2.400M18.800 12h2.400M5.500 5.500l1.700 1.700M16.800 16.800l1.700 1.700M5.500 18.500l1.700-1.700M16.800 7.200l1.700-1.700"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5.500M12 7.500v.500"/>',
  plane: '<path d="M21 12c0-.900-.800-1.500-2-1.500h-4.200L9.800 3.500H7.500l2.600 7H6L4.200 8.200H2.500l1.300 3.800-1.300 3.800h1.700L6 13.500h4.100l-2.600 7h2.300l5-7H19c1.200 0 2-.600 2-1.500z" fill="currentColor" stroke="none"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 19.500c0-3.300 2.700-5.500 6-5.500s6 2.200 6 5.500M16 5.500a3 3 0 0 1 0 5.500M17.500 14.300c2.100.700 3.500 2.600 3.500 5.200"/>',
  share: '<path d="M12 15V4M7.500 8.500L12 4l4.500 4.500M5 13v6.500h14V13"/>',
  globe: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c2.400 2.300 3.500 5.200 3.500 8.500s-1.100 6.200-3.500 8.500c-2.400-2.300-3.500-5.200-3.500-8.500S9.600 5.800 12 3.500z"/>',
  medal: '<circle cx="12" cy="15" r="5.500"/><path d="M8 3.500l2.500 6M16 3.500l-2.500 6M12 12.500v5"/>',
  flag: '<path d="M5 21V4M5 4.500h12l-2.500 4 2.500 4H5"/>',
  calendar: '<rect x="3.500" y="5" width="17" height="15" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
};
export function icon(name: string, cls = ""): string {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ""}</svg>`;
}

const pics = new Map<string, string>();
/** A small picture of something you can build, as a data address. */
export function pic(type: string): string {
  let u = pics.get(type);
  if (u) return u;
  const S = 96;
  const c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d")!;
  const d = BDEF[type];
  const tile = (n: number, f: (g: CanvasRenderingContext2D) => void) => { g.save(); g.scale(S / n, S / n); f(g); g.restore(); };
  if (type === "runway" || type === "runway_grass") {
    tile(6, (g) => {
      g.fillStyle = "#5d8a45"; g.fillRect(0, 0, 6, 6);
      g.save(); g.translate(3, 3); g.rotate(-0.5);
      if (type === "runway") { g.fillStyle = "#3b3e44"; g.fillRect(-5, -1, 10, 2); g.fillStyle = "#f2f2ee"; for (let x = -4.5; x < 5; x += 1.2) g.fillRect(x, -0.06, 0.7, 0.12); g.fillRect(-5, -0.92, 10, 0.07); g.fillRect(-5, 0.85, 10, 0.07); }
      else { g.fillStyle = "#7fae5a"; g.fillRect(-5, -1, 10, 2); g.fillStyle = "#f4f4ee"; for (let x = -4.5; x < 5; x += 1.5) { g.fillRect(x, -1.02, 0.5, 0.16); g.fillRect(x, 0.86, 0.5, 0.16); } }
      g.restore();
    });
  } else if (type === "taxiway" || type === "apron" || type === "road") {
    tile(4, (g) => {
      g.fillStyle = "#5d8a45"; g.fillRect(0, 0, 4, 4);
      if (type === "apron") { g.fillStyle = "#b9b8b0"; g.fillRect(0.4, 0.4, 3.2, 3.2); g.strokeStyle = "rgba(60,60,55,0.35)"; g.lineWidth = 0.04; for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(0.4 + k * 0.8, 0.4); g.lineTo(0.4 + k * 0.8, 3.6); g.moveTo(0.4, 0.4 + k * 0.8); g.lineTo(3.6, 0.4 + k * 0.8); g.stroke(); } }
      else {
        g.fillStyle = type === "road" ? "#44474d" : "#8f8f88";
        g.fillRect(0, 1.3, 4, 1.4); g.fillRect(1.3, 0, 1.4, 2);
        g.strokeStyle = type === "road" ? "#f1f1ea" : "#f4c21f"; g.lineWidth = type === "road" ? 0.08 : 0.12;
        if (type === "road") g.setLineDash([0.4, 0.3]);
        g.beginPath(); g.moveTo(0, 2); g.lineTo(4, 2); g.moveTo(2, 0); g.lineTo(2, 1.4); g.stroke();
      }
    });
  } else if (type === "landfill") {
    tile(4, (g) => {
      g.fillStyle = "#3f6f8f"; g.fillRect(0, 0, 4, 4);
      g.fillStyle = "#c9bd8a"; g.beginPath(); g.moveTo(0, 4); g.lineTo(0, 1.2); g.quadraticCurveTo(1.6, 1.6, 2.6, 4); g.fill();
      g.fillStyle = "#5d8a45"; g.beginPath(); g.moveTo(0, 4); g.lineTo(0, 1.6); g.quadraticCurveTo(1.3, 1.9, 2.1, 4); g.fill();
      g.fillStyle = "#e2b33a"; g.fillRect(2.3, 0.7, 1.2, 0.7); g.fillStyle = "#33373d"; g.fillRect(2.4, 1.4, 0.35, 0.3); g.fillRect(3.05, 1.4, 0.35, 0.3);
    });
  } else if (type === "corridor") {
    tile(4, (g) => { g.fillStyle = "#b9b8b0"; g.fillRect(0, 0, 4, 4); for (let x = 0; x < 4; x++) roofTile(g, x, 1.5, false, x < 3, false, x > 0); roofTile(g, 2, 0.5, false, false, true, false); });
  } else if (d.stand !== undefined) {
    const n = d.w;
    tile(n, (g) => {
      g.fillStyle = "#b9b8b0"; g.fillRect(0, 0, n, n);
      g.strokeStyle = "#f4c21f"; g.lineWidth = n * 0.03; g.beginPath(); g.moveTo(n / 2, n); g.lineTo(n / 2, n * 0.2); g.moveTo(n * 0.35, n * 0.2); g.lineTo(n * 0.65, n * 0.2); g.stroke();
      g.strokeStyle = "rgba(255,255,255,0.8)"; g.lineWidth = n * 0.02; g.strokeRect(n * 0.06, n * 0.06, n * 0.88, n * 0.88);
      const s = planeSprite([1, 3, 4, 5][d.stand!], [2, 7, 9, 10][d.stand!], false);
      const sz = s.size / s.ppt;
      g.save(); g.translate(n / 2, n / 2); g.rotate(-Math.PI / 2); g.drawImage(s.c, -sz / 2, -sz / 2, sz, sz); g.restore();
    });
  } else {
    const b: Building = { id: 0, type, x: 0, y: 0, w: d.w, h: d.h, rot: 0, level: 1, built: 0 };
    const spr = buildingSprite(b, 32, false);
    const m = Math.max(d.w, d.h) + SPRITE_MARGIN * 2, k = (S / m) * 1.05;
    g.fillStyle = type === "carpark" || type === "deice" || type === "busstop" ? "#5d8a45" : d.cat === "svc" ? "#b9b8b0" : "#a8a79f";
    g.beginPath(); g.roundRect(0, 0, S, S, 10); g.fill();
    g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect((S - d.w * k) / 2 + 4, (S - d.h * k) / 2 + 5, d.w * k, d.h * k);
    g.drawImage(spr, (S - (d.w + SPRITE_MARGIN * 2) * k) / 2, (S - (d.h + SPRITE_MARGIN * 2) * k) / 2, (d.w + SPRITE_MARGIN * 2) * k, (d.h + SPRITE_MARGIN * 2) * k);
  }
  u = c.toDataURL("image/png");
  pics.set(type, u);
  return u;
}

/** An airline's colours as a small tail fin. */
export function tail(col: [string, string, string]): string {
  return `<svg class="tail" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="6" fill="${col[0]}"/><path d="M6 23L13 5h8l-5 18z" fill="${col[1]}"/><path d="M16 23l5-18h2.500l-5 18z" fill="${col[2]}"/></svg>`;
}
