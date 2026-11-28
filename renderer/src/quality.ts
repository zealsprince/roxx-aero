// The quality fallback. The host paces itself at 60 frames a second and
// hands the visual the seconds since the last one, so a frame that runs long
// shows up as a long `dt`. When frames keep running long, the scene steps
// down a level: fewer bubbles and dust, then no lens flare as well. It
// only steps back up after half a minute of steady frames, so a scene near
// the edge changes level at most that often.

/** A frame this long or longer counts as slow: under about 54 frames a second. */
export const SLOW = 1 / 54;
/** How long frames have to stay slow before a step down, and steady before a step up, in seconds. */
export const DOWN_AFTER = 2;
export const UP_AFTER = 30;
export const LEVELS = 3;

/** How long the average frame takes, followed over about half a second. */
const FOLLOW = 0.5;
/** A frame longer than this is a stall, a pause or a resize, and says nothing about the scene. */
const STALL = 0.25;

export class Quality {
  /** 0 is everything, `LEVELS - 1` the cheapest. */
  level = 0;
  #average = 1 / 60;
  #slowFor = 0;
  #steadyFor = 0;

  /** Takes one frame's `dt` in and answers the level to draw at. */
  observe(dt: number): number {
    if (!(dt > 0) || dt > STALL) return this.level;

    this.#average += (dt - this.#average) * Math.min(dt / FOLLOW, 1);
    const slow = this.#average >= SLOW;
    this.#slowFor = slow ? this.#slowFor + dt : 0;
    this.#steadyFor = slow ? 0 : this.#steadyFor + dt;

    if (this.#slowFor >= DOWN_AFTER && this.level < LEVELS - 1) {
      this.level += 1;
      this.#slowFor = 0;
    } else if (this.#steadyFor >= UP_AFTER && this.level > 0) {
      this.level -= 1;
      this.#steadyFor = 0;
    }
    return this.level;
  }
}
