// The camera: where on the map the middle of the screen is, and how many pixels a tile takes.
import { W, H } from "../sim/types";

export interface Cam { x: number; y: number; z: number; vx: number; vy: number; tz: number; ax: number; ay: number; vw: number; vh: number }

export const newCam = (): Cam => ({ x: 88, y: 84, z: 12, vx: 0, vy: 0, tz: 12, ax: 0, ay: 0, vw: 800, vh: 600 });

export const minZoom = (c: Cam) => Math.max(2.2, Math.min(c.vw / W, c.vh / H) * 0.95);
export const MAX_ZOOM = 56;

export function toWorld(c: Cam, sx: number, sy: number): [number, number] {
  return [c.x + (sx - c.vw / 2) / c.z, c.y + (sy - c.vh / 2) / c.z];
}
export function toScreen(c: Cam, wx: number, wy: number): [number, number] {
  return [(wx - c.x) * c.z + c.vw / 2, (wy - c.y) * c.z + c.vh / 2];
}

export function clampCam(c: Cam) {
  const mx = Math.min(W / 2, (c.vw / c.z) * 0.35), my = Math.min(H / 2, (c.vh / c.z) * 0.35);
  c.x = Math.max(mx, Math.min(W - mx, c.x));
  c.y = Math.max(my, Math.min(H - my, c.y));
}

/** Zoom keeping the map point under (sx, sy) where it is. */
export function zoomAt(c: Cam, factor: number, sx: number, sy: number, smooth = true) {
  const z = Math.max(minZoom(c), Math.min(MAX_ZOOM, (smooth ? c.tz : c.z) * factor));
  c.ax = sx; c.ay = sy;
  if (smooth) c.tz = z;
  else { const [wx, wy] = toWorld(c, sx, sy); c.z = c.tz = z; c.x = wx - (sx - c.vw / 2) / z; c.y = wy - (sy - c.vh / 2) / z; clampCam(c); }
}

export function panBy(c: Cam, dx: number, dy: number) { c.x -= dx / c.z; c.y -= dy / c.z; clampCam(c); }

/** Glide on after a drag, and ease the zoom. */
export function stepCam(c: Cam, dt: number, dragging: boolean) {
  if (Math.abs(c.tz - c.z) > 0.001) {
    const [wx, wy] = toWorld(c, c.ax, c.ay);
    c.z += (c.tz - c.z) * Math.min(1, dt * 14);
    if (Math.abs(c.tz - c.z) < 0.01) c.z = c.tz;
    c.x = wx - (c.ax - c.vw / 2) / c.z; c.y = wy - (c.ay - c.vh / 2) / c.z;
  }
  if (!dragging && (Math.abs(c.vx) > 2 || Math.abs(c.vy) > 2)) {
    c.x -= (c.vx * dt) / c.z; c.y -= (c.vy * dt) / c.z;
    const k = Math.exp(-dt * 4.5);
    c.vx *= k; c.vy *= k;
  } else if (!dragging) { c.vx = 0; c.vy = 0; }
  c.tz = Math.max(minZoom(c), Math.min(MAX_ZOOM, c.tz));
  if (c.z < minZoom(c)) c.z = c.tz = minZoom(c);
  clampCam(c);
}

export function flyTo(c: Cam, x: number, y: number, z?: number) { c.x = x; c.y = y; if (z) { c.z = c.tz = z; } c.vx = c.vy = 0; clampCam(c); }
