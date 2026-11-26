// A synthetic piece for the headless preview when no audio file is given,
// made in code: two seconds of silence, then a groove at 124 bpm with a kick,
// a bass line, a snare, hats and a pad. Every sixteen bars of music it drops to
// pad alone for four, so a clip shows rest, build and hits.

const BPM = 124;

/** A small deterministic noise source, so every run makes the same piece. */
function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x8000_0000 - 1;
  };
}

export function synth(seconds: number, sampleRate: number): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * sampleRate));
  const beat = 60 / BPM;
  const random = noise(7);
  const bassNotes = [55, 55, 65.4, 49];
  const chord = [220, 277.2, 329.6];
  let hatState = 0;

  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate - 2;
    if (t < 0) continue;

    const bar = Math.floor(t / (4 * beat));
    const breakdown = bar % 20 >= 16;
    const inBeat = t % beat;
    const inHalf = t % (beat / 2);
    const inSnare = (t - beat) % (2 * beat);

    // The pad: three detuned sines, swelling slowly.
    const swell = 0.5 + 0.5 * Math.sin(t * 0.4);
    let sample = chord.reduce((sum, f) => sum + Math.sin(2 * Math.PI * f * t), 0) * 0.03 *
      (0.6 + 0.4 * swell);

    if (!breakdown) {
      // The kick: a sine falling from 150 to 45 Hz under a fast decay.
      const phase = 2 * Math.PI * (45 * inBeat + (105 / 30) * (1 - Math.exp(-inBeat * 30)));
      sample += Math.sin(phase) * Math.exp(-inBeat * 12) * 0.6;

      // The bass, an octave under each bar's note, ducked by the kick.
      const note = bassNotes[bar % bassNotes.length];
      const duck = 1 - Math.exp(-inBeat * 10);
      sample += Math.sin(2 * Math.PI * note * t) * 0.03 * duck;

      // The snare on two and four: a tone and a burst of noise.
      if (inSnare >= 0 && inSnare < 0.25) {
        const envelope = Math.exp(-inSnare * 22);
        sample += (Math.sin(2 * Math.PI * 185 * inSnare) * 0.25 + random() * 0.35) * envelope;
      }

      // Hats on the eighths: noise, crudely high-passed by differencing.
      const hiss = random();
      const hat = hiss - hatState;
      hatState = hiss;
      sample += hat * 0.12 * Math.exp(-inHalf * 60);
    }

    out[i] = Math.max(-1, Math.min(1, sample));
  }
  return out;
}
