// Buildings from above: roofs, and what is inside the terminal when you look closer.
import { BDEF } from "../sim/defs";
import type { Building } from "../sim/types";
import { hash2 } from "./ground";

const cache = new Map<string, HTMLCanvasElement>();
const M = 0.5; // margin around the sprite, in tiles

export const ACCENT: Record<string, string> = {
  hut: "#a8553a", checkin: "#2f6fc4", security: "#c0392b", concourse: "#1f9c8f", baggage: "#d98324", shop: "#c2478f", cafe: "#8a5a34", toilets: "#3aa6c9", info: "#5b6bd6", lounge: "#b8962e", corridor: "#8fa3b5", customs: "#3d4f8f",
};

export function buildingSprite(b: Building, res: number, inside: boolean): HTMLCanvasElement {
  const rw = b.rot & 1 ? b.h : b.w, rh = b.rot & 1 ? b.w : b.h; // local size
  const key = `${b.type}:${rw}x${rh}:${b.rot}:${b.level}:${res}:${inside ? 1 : 0}`;
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = Math.ceil((b.w + M * 2) * res); c.height = Math.ceil((b.h + M * 2) * res);
  const g = c.getContext("2d")!;
  g.scale(res, res); g.translate(M, M);
  // into the module's own frame
  if ((b.rot & 3) === 1) { g.translate(b.w, 0); g.rotate(Math.PI / 2); }
  else if ((b.rot & 3) === 2) { g.translate(b.w, b.h); g.rotate(Math.PI); }
  else if ((b.rot & 3) === 3) { g.translate(0, b.h); g.rotate(-Math.PI / 2); }
  const d = BDEF[b.type];
  if (d.floor && inside) drawInside(g, b.type, rw, rh, b.level);
  else drawRoof(g, b.type, rw, rh, b.level, res >= 20);
  cache.set(key, c);
  return c;
}
export const SPRITE_MARGIN = M;

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function lin(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  return gr;
}
function hvac(g: CanvasRenderingContext2D, x: number, y: number, s = 0.42) {
  g.fillStyle = "rgba(0,0,0,0.28)"; g.fillRect(x + 0.06, y + 0.08, s, s * 0.8);
  g.fillStyle = "#aeb3b8"; g.fillRect(x, y, s, s * 0.8);
  g.fillStyle = "#8d9399"; g.fillRect(x, y + s * 0.6, s, s * 0.2);
  g.fillStyle = "#4b5056"; g.beginPath(); g.arc(x + s * 0.3, y + s * 0.34, s * 0.19, 0, 7); g.fill();
  g.beginPath(); g.arc(x + s * 0.72, y + s * 0.34, s * 0.19, 0, 7); g.fill();
}
function skylight(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = "#5d7f99"; g.fillRect(x, y, w, h);
  g.fillStyle = lin(g, x, y, x + w, y + h, [[0, "rgba(190,225,245,0.75)"], [0.5, "rgba(120,170,200,0.2)"], [1, "rgba(40,70,95,0.4)"]]); g.fillRect(x, y, w, h);
  g.strokeStyle = "rgba(235,240,245,0.85)"; g.lineWidth = 0.03;
  g.beginPath();
  const n = Math.max(1, Math.round((w > h ? w : h) / 0.4));
  for (let k = 0; k <= n; k++) { if (w > h) { g.moveTo(x + (w * k) / n, y); g.lineTo(x + (w * k) / n, y + h); } else { g.moveTo(x, y + (h * k) / n); g.lineTo(x + w, y + (h * k) / n); } }
  g.stroke(); g.strokeRect(x, y, w, h);
}
function car(g: CanvasRenderingContext2D, x: number, y: number, vert: boolean, k: number) {
  const cols = ["#c9ced4", "#2e3238", "#8f1f1f", "#1f4a8f", "#e8e8e3", "#5c6168", "#b9a27a", "#2d6b4a"];
  const w = vert ? 0.2 : 0.42, h = vert ? 0.42 : 0.2;
  g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x + 0.03, y + 0.04, w, h);
  g.fillStyle = cols[Math.floor(k * cols.length) % cols.length]; rr(g, x, y, w, h, 0.05); g.fill();
  g.fillStyle = "rgba(20,30,40,0.7)"; if (vert) g.fillRect(x + 0.03, y + 0.1, w - 0.06, 0.2); else g.fillRect(x + 0.1, y + 0.03, 0.2, h - 0.06);
}

function terminalRoof(g: CanvasRenderingContext2D, type: string, U: number, V: number, level: number, detail: boolean) {
  // membrane roof with a parapet
  g.fillStyle = "#9aa0a6"; g.fillRect(0, 0, U, V);
  g.fillStyle = lin(g, 0, 0, U, V, [[0, "#eceef0"], [1, "#cfd3d7"]]); g.fillRect(0.09, 0.09, U - 0.18, V - 0.18);
  g.fillStyle = ACCENT[type] ?? "#888"; g.fillRect(0.09, V - 0.24, U - 0.18, 0.15);
  // glass front on the far side
  g.fillStyle = lin(g, 0, 0, U, 0, [[0, "#7fb2cf"], [0.5, "#b9dcee"], [1, "#6fa2c0"]]); g.fillRect(0.09, 0.09, U - 0.18, 0.13);
  if (type === "concourse" || type === "lounge" || type === "checkin") {
    skylight(g, U * 0.18, V * 0.36, U * 0.64, Math.min(0.5, V * 0.2));
  } else if (type === "baggage") {
    skylight(g, U * 0.15, V * 0.3, 0.45, V * 0.4); skylight(g, U * 0.85 - 0.45, V * 0.3, 0.45, V * 0.4);
  } else if (type === "security") skylight(g, U * 0.3, V * 0.3, U * 0.4, 0.4);
  else if (type === "customs") { skylight(g, U * 0.2, V * 0.32, U * 0.25, 0.4); skylight(g, U * 0.55, V * 0.32, U * 0.25, 0.4); }
  if (detail) {
    const n = Math.max(1, Math.round((U * V) / 5)) + (level - 1);
    for (let k = 0; k < n; k++) {
      const x = 0.3 + hash2(k, U * 7 + V, type.length) * (U - 1), y = (type === "concourse" || type === "lounge" || type === "checkin" ? V * 0.66 : V * 0.72) + hash2(k, 5, type.length) * 0.12 - 0.2;
      hvac(g, x, Math.min(V - 0.75, y), 0.4);
    }
    // seams of the roof membrane
    g.strokeStyle = "rgba(120,126,132,0.25)"; g.lineWidth = 0.02; g.beginPath();
    for (let x = 1; x < U; x++) { g.moveTo(x, 0.22); g.lineTo(x, V - 0.25); }
    g.stroke();
  }
  // level pips
  g.fillStyle = "#f5f7f8";
  for (let k = 0; k < level - 1; k++) g.fillRect(0.2 + k * 0.16, V - 0.215, 0.1, 0.1);
}

function drawRoof(g: CanvasRenderingContext2D, type: string, U: number, V: number, level: number, detail: boolean) {
  switch (type) {
    case "hut": {
      g.fillStyle = "#6e3a28"; g.fillRect(0, 0, U, V);
      g.fillStyle = lin(g, 0, 0, 0, V, [[0, "#b9644a"], [0.5, "#c9735a"], [0.5, "#a35038"], [1, "#8f4530"]]); g.fillRect(0.08, 0.08, U - 0.16, V - 0.16);
      g.strokeStyle = "rgba(60,25,15,0.35)"; g.lineWidth = 0.02; g.beginPath(); for (let x = 0.3; x < U; x += 0.25) { g.moveTo(x, 0.08); g.lineTo(x, V - 0.08); } g.stroke();
      g.fillStyle = "#5e3020"; g.fillRect(0.08, V / 2 - 0.03, U - 0.16, 0.06);
      g.fillStyle = "#d8d2c4"; g.fillRect(U * 0.38, V - 0.1, U * 0.24, 0.1);
      g.fillStyle = "#777"; g.fillRect(U - 0.5, 0.3, 0.16, 0.16);
      break;
    }
    case "carpark": {
      g.fillStyle = "#4a4d53"; g.fillRect(0, 0, U, V);
      g.strokeStyle = "rgba(240,240,235,0.8)"; g.lineWidth = 0.03;
      const rows = Math.max(1, Math.floor(V / 1.4));
      for (let r = 0; r < rows; r++) {
        const y = 0.12 + r * (V / rows);
        g.beginPath(); for (let x = 0.15; x <= U - 0.1; x += 0.28) { g.moveTo(x, y); g.lineTo(x, y + 0.5); g.moveTo(x, y + V / rows - 0.75); g.lineTo(x, y + V / rows - 0.25); } g.stroke();
        for (let x = 0.19; x < U - 0.3; x += 0.28) {
          if (hash2(x * 100, r, 3) < 0.45 + level * 0.15) car(g, x, y + 0.04, true, hash2(x * 100, r, 4));
          if (hash2(x * 100, r, 5) < 0.45 + level * 0.15) car(g, x, y + V / rows - 0.72, true, hash2(x * 100, r, 6));
        }
      }
      if (level > 1) { g.fillStyle = "rgba(255,255,255,0.75)"; g.font = "700 0.3px Inter, Arial"; g.fillText("P" + level, 0.1, V - 0.08); }
      break;
    }
    case "busstop": {
      g.fillStyle = "#55585e"; g.fillRect(0, 0, U, V);
      g.fillStyle = "rgba(150,200,225,0.75)"; g.fillRect(0.15, 0.08, U - 0.3, 0.3);
      g.strokeStyle = "#e9eef2"; g.lineWidth = 0.03; g.strokeRect(0.15, 0.08, U - 0.3, 0.3);
      g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(0.55, 0.5, 1.5, 0.42);
      g.fillStyle = "#e6a21a"; rr(g, 0.5, 0.45, 1.5, 0.42, 0.06); g.fill();
      g.fillStyle = "rgba(25,35,45,0.75)"; g.fillRect(0.6, 0.5, 1.3, 0.1);
      g.fillStyle = "#f4f4f0"; g.fillRect(0.5, 0.7, 1.5, 0.05);
      break;
    }
    case "rail": {
      g.fillStyle = "#7b7468"; g.fillRect(0, 0, U, V);
      for (const y of [0.35, 1.2]) {
        g.fillStyle = "#5a4a3a"; for (let x = 0.05; x < U; x += 0.22) g.fillRect(x, y - 0.14, 0.08, 0.28 + 0.2);
        g.fillStyle = "#b9bdc2"; g.fillRect(0, y - 0.07, U, 0.04); g.fillRect(0, y + 0.23, U, 0.04);
      }
      g.fillStyle = "#d9dcdf"; g.fillRect(0.4, 0.72, U - 0.8, 0.36);
      skylight(g, 0.6, 0.78, U - 1.2, 0.24);
      // a train at the platform
      g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(1.05, 1.2, U - 2.4, 0.36);
      g.fillStyle = "#c8312b"; rr(g, 1, 1.12, U - 2.4, 0.36, 0.1); g.fill();
      g.fillStyle = "#f1f1ee"; g.fillRect(1.1, 1.26, U - 2.6, 0.08);
      break;
    }
    case "fuel": {
      g.fillStyle = "#8f8f88"; g.fillRect(0, 0, U, V);
      g.fillStyle = "#b9b8b0"; g.fillRect(0.12, 0.12, U - 0.24, V - 0.24);
      const tanks = level === 1 ? [[0.85, 0.9, 0.55]] : level === 2 ? [[0.8, 0.85, 0.55], [2.1, 0.85, 0.55]] : [[0.8, 0.8, 0.55], [2.1, 0.8, 0.55], [0.8, 2.1, 0.55], [2.1, 2.1, 0.5]];
      for (const [x, y, r] of tanks) {
        g.fillStyle = "rgba(0,0,0,0.3)"; g.beginPath(); g.arc(x + 0.12, y + 0.14, r, 0, 7); g.fill();
        const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
        gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.7, "#e2e5e8"); gr.addColorStop(1, "#aab0b6");
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        g.strokeStyle = "rgba(90,96,102,0.6)"; g.lineWidth = 0.025; g.beginPath(); g.arc(x, y, r * 0.55, 0, 7); g.stroke();
        g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.stroke();
      }
      g.fillStyle = "#c93a2e"; g.fillRect(0.3, V - 0.6, 0.5, 0.3);
      g.strokeStyle = "#6f757b"; g.lineWidth = 0.05; g.beginPath(); g.moveTo(0.85, 1.45); g.lineTo(0.85, V - 0.6); g.stroke();
      // a tanker waiting
      if (level < 3) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(1.55, V - 0.72, 0.95, 0.36); g.fillStyle = "#e9e9e4"; rr(g, 1.7, V - 0.8, 0.8, 0.36, 0.12); g.fill(); g.fillStyle = "#d8a21a"; g.fillRect(1.5, V - 0.78, 0.22, 0.32); }
      break;
    }
    case "tower": {
      g.fillStyle = "#a9adb1"; g.fillRect(0.1, 0.1, U - 0.2, V - 0.2);
      g.fillStyle = lin(g, 0, 0, U, V, [[0, "#dfe2e5"], [1, "#c2c6ca"]]); g.fillRect(0.18, 0.18, U - 0.36, V - 0.36);
      const cx = U / 2, cy = V / 2, r = 0.55 + level * 0.07;
      const oct = (rad: number) => { g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k + 0.5) * (Math.PI / 4); const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad; if (k) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath(); };
      oct(r + 0.12); g.fillStyle = "#6f757b"; g.fill();
      oct(r); g.fillStyle = "#2b4a5e"; g.fill();
      oct(r); g.fillStyle = lin(g, cx - r, cy - r, cx + r, cy + r, [[0, "rgba(170,220,245,0.85)"], [0.5, "rgba(70,120,150,0.3)"], [1, "rgba(20,40,60,0.5)"]]); g.fill();
      oct(r * 0.66); g.fillStyle = "#e9ecee"; g.fill(); g.strokeStyle = "#8d9399"; g.lineWidth = 0.03; g.stroke();
      g.fillStyle = "#c33"; g.beginPath(); g.arc(cx, cy, 0.07, 0, 7); g.fill();
      g.strokeStyle = "#555"; g.lineWidth = 0.025; g.beginPath(); g.moveTo(cx + 0.2, cy - 0.15); g.lineTo(cx + 0.45, cy - 0.4); g.stroke();
      break;
    }
    case "hangar": {
      g.fillStyle = "#7d8389"; g.fillRect(0, 0, U, V);
      g.fillStyle = lin(g, 0, 0, 0, V, [[0, "#aab1b8"], [0.5, "#dde1e5"], [1, "#a2a9b0"]]); g.fillRect(0.1, 0.1, U - 0.2, V - 0.2);
      g.strokeStyle = "rgba(90,98,106,0.4)"; g.lineWidth = 0.02; g.beginPath(); for (let y = 0.2; y < V - 0.1; y += 0.16) { g.moveTo(0.1, y); g.lineTo(U - 0.1, y); } g.stroke();
      skylight(g, U * 0.2, V * 0.44, U * 0.6, 0.22);
      g.fillStyle = "#3f454b"; g.fillRect(U * 0.15, 0, U * 0.7, 0.14);
      g.fillStyle = "#2a5fa8"; g.fillRect(0.1, V - 0.3, U - 0.2, 0.2);
      break;
    }
    case "fire": {
      g.fillStyle = "#7a2f25"; g.fillRect(0, 0, U, V * 0.62);
      g.fillStyle = lin(g, 0, 0, 0, V * 0.62, [[0, "#c6564a"], [1, "#a8423a"]]); g.fillRect(0.1, 0.1, U - 0.2, V * 0.62 - 0.2);
      hvac(g, 0.3, 0.3, 0.4);
      g.fillStyle = "#a7a7a0"; g.fillRect(0, V * 0.62, U, V * 0.38);
      for (let k = 0; k < 3; k++) {
        g.fillStyle = "#3c4046"; g.fillRect(0.2 + k * 0.92, V * 0.62 - 0.02, 0.7, 0.08);
        if (k < 2) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(0.3 + k * 0.92, V * 0.7 + 0.05, 0.5, 0.85); g.fillStyle = "#d42a20"; rr(g, 0.26 + k * 0.92, V * 0.7, 0.5, 0.85, 0.06); g.fill(); g.fillStyle = "#f3f3ee"; g.fillRect(0.3 + k * 0.92, V * 0.7 + 0.25, 0.42, 0.08); g.fillStyle = "#333"; g.fillRect(0.3 + k * 0.92, V * 0.7 + 0.68, 0.42, 0.1); }
      }
      break;
    }
    case "ils": {
      g.fillStyle = "#a5a59e"; g.fillRect(0.2, 0.2, U - 0.4, V - 0.4);
      g.fillStyle = "#d9dcdf"; g.fillRect(0.5, 0.5, U - 1, V - 1);
      g.fillStyle = "#c33"; g.fillRect(0.25, 0.25, 0.14, 0.14); g.fillRect(U - 0.39, V - 0.39, 0.14, 0.14);
      break;
    }
    case "deice": {
      g.fillStyle = "#a9aca8"; g.fillRect(0, 0, U, V);
      g.fillStyle = "rgba(90,170,220,0.22)"; g.beginPath(); g.ellipse(U / 2, V / 2, U * 0.36, V * 0.3, 0.4, 0, 7); g.fill();
      g.strokeStyle = "#3d8fd1"; g.lineWidth = 0.06; g.setLineDash([0.3, 0.2]); g.strokeRect(0.2, 0.2, U - 0.4, V - 0.4); g.setLineDash([]);
      g.fillStyle = "#2f7fc0"; g.font = "700 0.5px Inter, Arial"; g.textAlign = "center"; g.fillText("DE-ICE", U / 2, V / 2 + 0.18);
      for (const x of [0.4, U - 1.1]) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x + 0.05, V - 0.75, 0.7, 0.36); g.fillStyle = "#f0b21a"; rr(g, x, V - 0.8, 0.7, 0.36, 0.06); g.fill(); g.fillStyle = "#e8eef2"; g.fillRect(x + 0.3, V - 0.74, 0.34, 0.24); }
      break;
    }
    case "cargo": {
      g.fillStyle = "#7a8087"; g.fillRect(0, 0, U, V * 0.72);
      g.fillStyle = lin(g, 0, 0, 0, V * 0.72, [[0, "#c9ced3"], [0.5, "#e3e6e9"], [1, "#b9bfc5"]]); g.fillRect(0.1, 0.1, U - 0.2, V * 0.72 - 0.2);
      for (let x = 0.5; x < U - 0.8; x += 1.3) skylight(g, x, V * 0.3, 0.7, 0.22);
      g.fillStyle = "#d9742a"; g.fillRect(0.1, V * 0.72 - 0.3, U - 0.2, 0.18);
      g.fillStyle = "#9c9c95"; g.fillRect(0, V * 0.72, U, V * 0.28);
      const cols = ["#b5452f", "#2f5fa5", "#d9a520", "#3d8a55", "#7a7f86", "#e9e9e4"];
      for (let x = 0.2; x < U - 0.5; x += 0.52) {
        if (hash2(x * 100, 1, 2) < 0.75) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x + 0.04, V * 0.72 + 0.2, 0.44, 0.7); g.fillStyle = cols[Math.floor(hash2(x * 100, 2, 3) * cols.length)]; g.fillRect(x, V * 0.72 + 0.14, 0.44, 0.7); g.strokeStyle = "rgba(0,0,0,0.25)"; g.lineWidth = 0.02; g.strokeRect(x, V * 0.72 + 0.14, 0.44, 0.35); }
      }
      break;
    }
    default:
      terminalRoof(g, type, U, V, level, detail);
  }
}

/** Floor of a terminal tile (used for modules and corridors when looking inside). */
export function floorTile(g: CanvasRenderingContext2D, x: number, y: number) {
  g.fillStyle = (x + y) & 1 ? "#e9e6dd" : "#e3e0d6"; g.fillRect(x, y, 1.01, 1.01);
  g.strokeStyle = "rgba(120,115,100,0.14)"; g.lineWidth = 0.015; g.strokeRect(x, y, 0.5, 0.5); g.strokeRect(x + 0.5, y + 0.5, 0.5, 0.5);
}

function drawInside(g: CanvasRenderingContext2D, type: string, U: number, V: number, level: number) {
  for (let y = 0; y < V; y++) for (let x = 0; x < U; x++) floorTile(g, x, y);
  const acc = ACCENT[type] ?? "#888";
  g.fillStyle = acc; g.globalAlpha = 0.1; g.fillRect(0, 0, U, V); g.globalAlpha = 1;
  const d = BDEF[type];
  const shadowBox = (x: number, y: number, w: number, h: number, col: string, r = 0.04) => { g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(x + 0.04, y + 0.05, w, h); g.fillStyle = col; rr(g, x, y, w, h, r); g.fill(); };
  if (type === "hut") {
    shadowBox(0.25, 0.3, 0.9, 0.3, "#8a6a4a"); shadowBox(U - 1.15, 0.3, 0.9, 0.3, "#6d7d8c");
    for (let x = 0.4; x < U - 0.4; x += 0.3) shadowBox(x, V - 0.5, 0.2, 0.2, "#4a6fa5", 0.05);
  } else if (d.checkin) {
    const n = d.checkin * level;
    g.fillStyle = "#57606a"; g.fillRect(0.1, 0.1, U - 0.2, 0.22); // baggage belt behind the desks
    for (let k = 0; k < n; k++) { const x = ((k + 0.5) * U) / n; shadowBox(x - 0.28, 0.42, 0.56, 0.22, "#f3f1ec"); g.fillStyle = acc; g.fillRect(x - 0.28, 0.42, 0.56, 0.06); g.fillStyle = "#333"; g.fillRect(x + 0.14, 0.3, 0.1, 0.14); }
  } else if (d.security) {
    const n = d.security * level;
    for (let k = 0; k < n; k++) {
      const x = ((k + 0.5) * U) / n;
      shadowBox(x - 0.36, 0.25, 0.22, 0.95, "#7b838c"); shadowBox(x - 0.4, 0.5, 0.3, 0.42, "#3d444c");
      g.strokeStyle = "#c0392b"; g.lineWidth = 0.05; g.strokeRect(x + 0.05, 0.55, 0.3, 0.3);
    }
  } else if (d.customs) {
    // passport booths with a glass screen, and a line of posts for the queue
    const n = d.customs * level;
    for (let k = 0; k < n; k++) {
      const x = ((k + 0.5) * U) / n;
      shadowBox(x - 0.3, 0.3, 0.6, 0.42, "#e9ecf2"); g.fillStyle = acc; g.fillRect(x - 0.3, 0.3, 0.6, 0.08);
      g.fillStyle = "rgba(140,190,220,0.8)"; g.fillRect(x - 0.22, 0.62, 0.44, 0.06);
    }
    g.fillStyle = "#59606a"; for (let x = 0.4; x < U - 0.3; x += 0.5) { g.beginPath(); g.arc(x, 1.15, 0.05, 0, 7); g.fill(); }
    g.strokeStyle = acc; g.lineWidth = 0.03; g.beginPath(); g.moveTo(0.4, 1.15); g.lineTo(U - 0.4, 1.15); g.stroke();
  } else if (d.claim && type === "baggage") {
    const n = d.claim * level;
    for (let k = 0; k < n; k++) {
      const x = ((k + 0.5) * U) / n, w = Math.min(0.5, (U / n) * 0.3);
      g.fillStyle = "rgba(0,0,0,0.22)"; rr(g, x - w + 0.04, 0.4, w * 2, V - 1.3, w); g.fill();
      g.fillStyle = "#3a3f46"; rr(g, x - w, 0.35, w * 2, V - 1.3, w); g.fill();
      g.fillStyle = "#c9ccd0"; rr(g, x - w * 0.45, 0.35 + w * 0.55, w * 0.9, V - 1.3 - w * 1.1, w * 0.4); g.fill();
      const cols = ["#b5452f", "#2f5fa5", "#222", "#3d8a55", "#d9a520"];
      for (let j = 0; j < 7; j++) { g.fillStyle = cols[(j + k) % cols.length]; g.fillRect(x + (j % 2 ? w * 0.6 : -w * 0.88), 0.6 + j * ((V - 2) / 7), w * 0.28, 0.16); }
    }
  } else if (type === "concourse" || type === "lounge") {
    const lounge = type === "lounge";
    for (let y = 0.5; y < V - 0.4; y += 0.62) for (let x = 0.3; x < U - 0.5; x += lounge ? 0.9 : 1.25) {
      if (lounge) { shadowBox(x, y, 0.6, 0.3, "#8a6d2a", 0.1); g.fillStyle = "#e9dcae"; g.fillRect(x + 0.06, y + 0.05, 0.48, 0.14); }
      else { shadowBox(x, y, 1.0, 0.16, "#3f5f86", 0.04); g.fillStyle = "#6f8fb5"; for (let s = 0.03; s < 0.95; s += 0.165) g.fillRect(x + s, y + 0.02, 0.13, 0.12); }
    }
    if (lounge) { shadowBox(0.3, 0.15, 1.2, 0.25, "#5a3d22"); }
  } else if (type === "shop") {
    for (let y = 0.3; y < V - 0.3; y += 0.45) { shadowBox(0.25, y, U - 0.5, 0.18, "#f1eee8"); const cols = ["#c2478f", "#e9b64a", "#4aa3c9", "#6bbf6b"]; for (let x = 0.3; x < U - 0.4; x += 0.16) { g.fillStyle = cols[Math.floor(hash2(x * 50, y * 50, 1) * 4)]; g.fillRect(x, y + 0.03, 0.11, 0.11); } }
  } else if (type === "cafe") {
    shadowBox(0.2, 0.15, U - 0.4, 0.25, "#6b4423");
    for (let y = 0.8; y < V - 0.2; y += 0.55) for (let x = 0.45; x < U - 0.3; x += 0.6) { g.fillStyle = "rgba(0,0,0,0.22)"; g.beginPath(); g.arc(x + 0.03, y + 0.04, 0.16, 0, 7); g.fill(); g.fillStyle = "#f4efe6"; g.beginPath(); g.arc(x, y, 0.16, 0, 7); g.fill(); g.fillStyle = "#8a5a34"; g.fillRect(x - 0.28, y - 0.05, 0.08, 0.1); g.fillRect(x + 0.2, y - 0.05, 0.08, 0.1); }
  } else if (type === "toilets") {
    g.fillStyle = "#cfe3ea"; g.fillRect(0, 0, U, V);
    for (let x = 0.2; x < U - 0.2; x += 0.34) { shadowBox(x, 0.15, 0.26, 0.4, "#f7f9fa"); }
    g.fillStyle = "#3aa6c9"; g.font = "700 0.5px Inter, Arial"; g.textAlign = "center"; g.fillText("WC", U / 2, V - 0.35);
  } else if (type === "info") {
    g.fillStyle = "rgba(0,0,0,0.22)"; g.beginPath(); g.arc(0.54, 0.55, 0.3, 0, 7); g.fill();
    g.fillStyle = "#5b6bd6"; g.beginPath(); g.arc(0.5, 0.5, 0.3, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.font = "700 0.4px Inter, Arial"; g.textAlign = "center"; g.fillText("i", 0.5, 0.64);
  }
  // module name plate colour along the back wall
  g.fillStyle = acc; g.fillRect(0, V - 0.07, U, 0.07);
}

export function roofTile(g: CanvasRenderingContext2D, x: number, y: number, n: boolean, e: boolean, s: boolean, w: boolean) {
  // corridor roof: glass strip along its run
  g.fillStyle = "#9aa0a6"; g.fillRect(x, y, 1.01, 1.01);
  g.fillStyle = "#dfe2e5"; g.fillRect(x + (w ? 0 : 0.08), y + (n ? 0 : 0.08), 1.01 - (w ? 0 : 0.08) - (e ? 0 : 0.08), 1.01 - (n ? 0 : 0.08) - (s ? 0 : 0.08));
  g.fillStyle = "#6f9fbd";
  if ((e || w) && !(n && s)) g.fillRect(x + (w ? 0 : 0.2), y + 0.36, 1.01 - (w ? 0 : 0.2) - (e ? 0 : 0.2), 0.28);
  if (n || s) g.fillRect(x + 0.36, y + (n ? 0 : 0.2), 0.28, 1.01 - (n ? 0 : 0.2) - (s ? 0 : 0.2));
  g.fillStyle = "rgba(200,232,248,0.5)";
  if ((e || w) && !(n && s)) g.fillRect(x + (w ? 0 : 0.2), y + 0.36, 1.01 - (w ? 0 : 0.2) - (e ? 0 : 0.2), 0.1);
  if (n || s) g.fillRect(x + 0.36, y + (n ? 0 : 0.2), 0.1, 1.01 - (n ? 0 : 0.2) - (s ? 0 : 0.2));
}
