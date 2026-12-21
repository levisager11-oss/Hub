// How often a frame is drawn. Phones and tablets hold the game at 60 frames a second, also on screens that
// run at 90 or 120 Hz, and draw the menu's airport and a paused game at 30: that saves battery and heat
// without looking different. Computers follow their screen. Only drawing is paced: the simulation runs in
// fixed steps of its own (DT), so the same seed and the same actions still give the same day.

/** Milliseconds between two drawn frames, or 0 for every frame the screen offers. */
export function frameGap(touch: boolean, calm: boolean): number {
  if (!touch) return 0;
  return calm ? 1000 / 30 : 1000 / 60;
}

/** Skips the screen's frames that come too soon after the last drawn one. */
export class Pacer {
  private next = -Infinity;
  /** `ts` is the frame's time in ms, `gap` what frameGap says. True when this frame should be drawn. */
  ready(ts: number, gap: number): boolean {
    if (gap <= 0) { this.next = ts; return true; }
    // a little slack, as the screen's frames come a fraction early or late
    if (ts + 3 < this.next) return false;
    // keep the rhythm, but after a long frame start again from now rather than catching up
    this.next = ts > this.next + gap ? ts + gap : this.next + gap;
    return true;
  }
}
