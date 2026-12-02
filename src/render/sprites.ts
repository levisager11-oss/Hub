// Aircraft drawn from above as vector sprites, cached per type and airline. They point east (+x).
import { AIRLINES, PLANES } from "../sim/defs";

export interface PlaneSprite { c: HTMLCanvasElement; sh: HTMLCanvasElement; ppt: number; size: number; span: number; len: number; engines: [number, number][]; tips: [number, number][] }
const cache = new Map<string, PlaneSprite>();
export const PPT = 44; // sprite pixels per tile

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

export function planeSprite(cls: number, airline: number, cargo: boolean): PlaneSprite {
  const key = cls + ":" + airline + ":" + (cargo ? 1 : 0);
  let s = cache.get(key);
  if (s) return s;
  const d = PLANES[cls], al = AIRLINES[airline];
  const L = d.len * PPT, S = d.span * PPT;
  const size = Math.ceil(Math.max(L, S) + 12);
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.translate(size / 2, size / 2);
  const [body, tail, accent] = al.col;
  const fw = d.jet ? L * (cls >= 4 ? 0.105 : 0.1) : L * (cls === 0 ? 0.15 : 0.11);
  const engines: [number, number][] = [], tips: [number, number][] = [];
  const metal = (x0: number, y0: number, x1: number, y1: number, a: string, b: string) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, a); gr.addColorStop(1, b); return gr; };

  const wing = (sign: number, paint: boolean) => {
    g.beginPath();
    if (d.jet) {
      const rootLE = L * 0.14, rootTE = -L * 0.1, tipLE = -L * (cls >= 4 ? 0.13 : 0.08), tipTE = tipLE - L * 0.055;
      g.moveTo(rootLE, sign * fw * 0.3); g.lineTo(tipLE, sign * S / 2); g.lineTo(tipTE, sign * S / 2);
      g.lineTo(-L * 0.06, sign * S * 0.2); g.lineTo(rootTE, sign * fw * 0.3);
      if (paint) tips.push([(tipLE + tipTE) / 2 / PPT, (sign * S) / 2 / PPT]);
    } else {
      const le = L * (cls === 0 ? 0.2 : 0.16), te = le - L * (cls === 0 ? 0.26 : 0.17);
      g.moveTo(le, sign * fw * 0.3); g.lineTo(le - L * 0.03, sign * S / 2); g.lineTo(te + L * 0.02, sign * S / 2); g.lineTo(te, sign * fw * 0.3);
      if (paint) tips.push([(le + te) / 2 / PPT, (sign * S) / 2 / PPT]);
    }
    g.closePath();
  };
  const stab = (sign: number) => {
    const x = -L * 0.42, sp = S * (d.jet ? 0.19 : 0.2);
    g.beginPath();
    g.moveTo(x + L * 0.07, sign * fw * 0.2); g.lineTo(x - L * (d.jet ? 0.03 : 0), sign * sp); g.lineTo(x - L * (d.jet ? 0.07 : 0.05), sign * sp); g.lineTo(x - L * 0.04, sign * fw * 0.2);
    g.closePath();
  };
  const fuselage = () => {
    g.beginPath();
    const n = L / 2, t = -L / 2, h = fw / 2;
    g.moveTo(n, 0);
    g.bezierCurveTo(n - L * 0.02, -h * 0.9, n - L * 0.08, -h, n - L * 0.16, -h);
    g.lineTo(t + L * 0.3, -h);
    g.bezierCurveTo(t + L * 0.14, -h, t + L * 0.04, -h * 0.35, t, -h * 0.12);
    g.lineTo(t, h * 0.12);
    g.bezierCurveTo(t + L * 0.04, h * 0.35, t + L * 0.14, h, t + L * 0.3, h);
    g.lineTo(n - L * 0.16, h);
    g.bezierCurveTo(n - L * 0.08, h, n - L * 0.02, h * 0.9, n, 0);
    g.closePath();
  };

  // wings and tailplane
  for (const sign of [-1, 1]) {
    wing(sign, true);
    g.fillStyle = metal(0, 0, 0, sign * S / 2, "#dfe3e8", "#aeb5be"); g.fill();
    g.strokeStyle = "rgba(40,45,55,0.55)"; g.lineWidth = 0.8; g.stroke();
    // flaps and a darker walkway
    g.save(); wing(sign, false); g.clip();
    g.fillStyle = "rgba(70,78,90,0.25)"; g.fillRect(-L * 0.2, sign > 0 ? fw * 0.3 : -S / 2, L * 0.09, S / 2);
    g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(L * 0.02, sign > 0 ? fw * 0.3 : -S / 2, L * 0.03, S / 2);
    g.restore();
    stab(sign); g.fillStyle = metal(0, 0, 0, sign * S * 0.2, "#dfe3e8", "#b4bac3"); g.fill(); g.stroke();
    // winglet in the airline's colour
    if (d.jet) { g.fillStyle = tail; const tp = tips[tips.length - 1]; g.fillRect(tp[0] * PPT - L * 0.04, tp[1] * PPT - (sign > 0 ? 2.2 : 0), L * 0.07, 2.2); }
  }
  // engines
  const eng = (x: number, y: number, len: number, w: number) => {
    g.fillStyle = metal(0, y - w / 2, 0, y + w / 2, shade(cls % 2 ? tail : "#c8ccd2", 0.25), shade(cls % 2 ? tail : "#8c929a", -0.15));
    g.beginPath(); (g as CanvasRenderingContext2D).roundRect(x - len * 0.6, y - w / 2, len, w, w * 0.4); g.fill();
    g.strokeStyle = "rgba(30,35,45,0.6)"; g.lineWidth = 0.7; g.stroke();
    g.fillStyle = "#23262c"; g.beginPath(); g.ellipse(x + len * 0.36, y, w * 0.14, w * 0.42, 0, 0, 7); g.fill();
    engines.push([(x - len * 0.6) / PPT, y / PPT]);
  };
  if (d.jet) {
    const ew = fw * (cls >= 4 ? 0.62 : 0.6), el = L * 0.12;
    if (cls === 2) { eng(-L * 0.3, -fw * 0.75, el, ew * 0.9); eng(-L * 0.3, fw * 0.75, el, ew * 0.9); }
    else {
      eng(L * 0.1, -S * 0.17, el, ew); eng(L * 0.1, S * 0.17, el, ew);
      if (d.engines === 4) { eng(-L * 0.0, -S * 0.31, el * 0.95, ew * 0.95); eng(-L * 0.0, S * 0.31, el * 0.95, ew * 0.95); }
    }
  } else if (cls === 1) {
    eng(L * 0.16, -S * 0.2, L * 0.16, fw * 0.5); eng(L * 0.16, S * 0.2, L * 0.16, fw * 0.5);
  }
  // fuselage
  fuselage();
  g.fillStyle = metal(0, -fw / 2, 0, fw / 2, shade(body, -0.12), shade(body, -0.22));
  g.fill();
  g.save(); fuselage(); g.clip();
  // highlight along the top of the tube
  const hl = g.createLinearGradient(0, -fw / 2, 0, fw / 2);
  hl.addColorStop(0, "rgba(0,0,0,0.18)"); hl.addColorStop(0.3, "rgba(255,255,255,0.0)"); hl.addColorStop(0.45, "rgba(255,255,255,0.5)"); hl.addColorStop(0.6, "rgba(255,255,255,0)"); hl.addColorStop(1, "rgba(0,0,0,0.22)");
  g.fillStyle = body; g.fillRect(-L / 2, -fw / 2, L, fw);
  // livery: tail section and a cheat line
  g.fillStyle = tail; g.beginPath(); g.moveTo(-L * 0.5, -fw); g.lineTo(-L * 0.22, -fw); g.lineTo(-L * 0.3, fw); g.lineTo(-L * 0.5, fw); g.fill();
  g.fillStyle = accent; g.beginPath(); g.moveTo(-L * 0.22, -fw); g.lineTo(-L * 0.19, -fw); g.lineTo(-L * 0.27, fw); g.lineTo(-L * 0.3, fw); g.fill();
  if (al.kind === "lowcost") { g.fillStyle = tail; g.fillRect(L * 0.22, -fw, L * 0.3, fw * 2); }
  if (cargo) { g.fillStyle = "rgba(0,0,0,0.06)"; g.fillRect(-L * 0.2, -fw, L * 0.5, fw * 2); }
  g.fillStyle = hl; g.fillRect(-L / 2, -fw / 2, L, fw);
  // cockpit windows
  g.fillStyle = "#1d2630";
  g.beginPath(); g.ellipse(L * 0.5 - L * 0.065, 0, L * 0.012 + 1, fw * 0.3, 0, -Math.PI / 2, Math.PI / 2); g.fill();
  // cabin windows as two faint dotted lines
  if (!cargo && cls >= 1) {
    g.fillStyle = "rgba(30,40,55,0.5)";
    for (let x = -L * 0.3; x < L * 0.36; x += Math.max(2.2, L * 0.018)) { g.fillRect(x, -fw * 0.4, 1.1, 1); g.fillRect(x, fw * 0.4 - 1, 1.1, 1); }
  }
  g.restore();
  fuselage(); g.strokeStyle = "rgba(30,35,45,0.7)"; g.lineWidth = 0.9; g.stroke();
  // fin, seen from above as a thin blade
  g.fillStyle = shade(tail, -0.1);
  g.beginPath(); g.moveTo(-L * 0.3, 0); g.lineTo(-L * 0.47, -fw * 0.09); g.lineTo(-L * 0.5, 0); g.lineTo(-L * 0.47, fw * 0.09); g.closePath(); g.fill();
  // single prop
  if (cls === 0) {
    g.fillStyle = "#33373d"; g.beginPath(); g.ellipse(L * 0.5, 0, 1.6, fw * 0.25, 0, 0, 7); g.fill();
    engines.push([L * 0.5 / PPT, 0]);
  }

  // shadow: the same shape, black and a little soft
  const sh = document.createElement("canvas"); sh.width = sh.height = size;
  const sg = sh.getContext("2d")!;
  sg.globalAlpha = 0.34;
  for (const [ox, oy] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) sg.drawImage(c, ox, oy);
  sg.globalAlpha = 1; sg.globalCompositeOperation = "source-in"; sg.fillStyle = "#000"; sg.fillRect(0, 0, size, size);

  s = { c, sh, ppt: PPT, size, span: d.span, len: d.len, engines, tips };
  cache.set(key, s);
  return s;
}

/** A soft round glow, cached by colour. */
const glows = new Map<string, HTMLCanvasElement>();
export function glow(col: string): HTMLCanvasElement {
  let c = glows.get(col);
  if (c) return c;
  c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, col); gr.addColorStop(0.18, col);
  gr.addColorStop(0.45, col.replace(/[\d.]+\)$/, "0.25)")); gr.addColorStop(1, col.replace(/[\d.]+\)$/, "0)"));
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  glows.set(col, c);
  return c;
}
