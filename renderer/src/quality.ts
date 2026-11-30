export const SLOW = 1 / 54;
export const DOWN_AFTER = 2;
export const UP_AFTER = 30;
export const LEVELS = 3;

const FOLLOW = 0.5;
const STALL = 0.25;

export class Quality {
  level = 0;
  #average = 1 / 60;
  #slowFor = 0;
  #steadyFor = 0;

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
