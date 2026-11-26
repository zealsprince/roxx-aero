// A beat of the host's own, found in the low band, ported from Ember's
// src/beat.rs. On a loud master rox's onset rarely fires: a kick that rings
// through most of a beat never jumps far above the band's own average.
//
// It's spectral flux on one band: how far the band has climbed above its
// short running average, against how far it usually climbs. A ringing kick
// still lifts the band a little above where it sat a tenth of a second
// before, and on a dense track that little is several times the usual. A held
// tone climbs once and then not at all.

import { smoothstep } from "./signals.ts";

/** The fast follower's time constant, in seconds. It only steadies a frame's jitter. */
const FAST = 0.01;
/** The running average the fast one is measured against, a little longer than rox spreads a kick's rise over. */
const SLOW = 0.1;
/** How long the usual climb is averaged over. */
const USUAL = 2.5;

/** How many times the usual climb fires a beat, and under how many it re-arms. */
const JUMP = 2.0;
const REARM = 0.9;
/** The smallest climb that fires, about 0.8 dB on rox's -66 to -12 scale. */
const MIN_CLIMB = 0.015;
/** The usual climb never counts as less than this, so a held tone's ripple isn't blown up into beats. */
const USUAL_FLOOR = 0.006;
/** How long it listens before its first beat, so the averages have something to stand on. */
const WARM = 0.5;
/** The shortest time between two beats: never faster than eight a second. */
export const REFRACTORY = 0.125;

/** Quiet music mustn't turn busy: the level and the band's place in its range both gate a beat. */
const LEVEL_GATE = [0.35, 0.5] as const;
const PLACE_GATE = [0.35, 0.55] as const;

/** The weakest pulse a beat sends. */
const WEAKEST = 0.45;

export interface Reading {
  /** The low band as rox sent it. */
  low: number;
  /** The level as rox sent it. */
  level: number;
  /** The low band after adaptation to its range. */
  place: number;
  /** Whether rox's own onset or trigger fired this step. */
  onset: boolean;
}

export class Beat {
  #fast = 0;
  #slow = 0;
  #usual = 0;
  #since = 0;
  #age = 0;
  #armed = false;
  #started = false;

  /** Moves on by `dt` seconds and returns this step's pulse, 0 for none. */
  step(reading: Reading, dt: number): number {
    const ease = (tau: number) => 1 - Math.exp(-dt / tau);
    const low = Number.isFinite(reading.low) ? Math.min(Math.max(reading.low, 0), 1) : 0;

    // The first reading seeds the averages, or the band climbing from zero
    // at the start would count as a beat.
    if (!this.#started) {
      this.#fast = low;
      this.#slow = low;
      this.#usual = 0;
      this.#since = REFRACTORY;
      this.#age = 0;
      this.#armed = true;
      this.#started = true;
      return 0;
    }

    this.#since += dt;
    this.#age += dt;
    this.#fast += (low - this.#fast) * ease(FAST);
    const climb = Math.max(this.#fast - this.#slow, 0);
    this.#slow += (this.#fast - this.#slow) * ease(SLOW);

    const usual = Math.max(this.#usual, USUAL_FLOOR);
    this.#usual += (climb - this.#usual) * ease(USUAL);
    const ratio = climb / usual;

    // rox's onset firing counts as this beat, so one kick isn't two.
    if (reading.onset) {
      this.#since = 0;
      this.#armed = false;
      return 0;
    }

    if (!this.#armed) {
      this.#armed = ratio < REARM && this.#since >= REFRACTORY;
      return 0;
    }
    if (ratio < JUMP || climb < MIN_CLIMB || this.#since < REFRACTORY || this.#age < WARM) {
      return 0;
    }

    const gate = smoothstep(LEVEL_GATE[0], LEVEL_GATE[1], reading.level) *
      smoothstep(PLACE_GATE[0], PLACE_GATE[1], reading.place);
    if (gate <= 0) return 0;

    this.#since = 0;
    this.#armed = false;

    // Stronger the further past the jump it went, so a hard kick still
    // reads bigger than a soft one.
    return Math.min(WEAKEST + (ratio - JUMP) * 0.1, 1) * gate;
  }
}
