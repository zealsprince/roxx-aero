import { assert } from "./assert.ts";
import { binAt, Listener, WIDTH } from "../src/listen.ts";

const DT = 1 / 60;

/** A log row with one tone at `hz`, lighting its bin and a neighbour either side. */
function tone(hz: number, level: number): Float32Array {
  const row = new Float32Array(128);
  const bin = Math.round((128 * Math.log(hz / 20)) / Math.log(1000));
  for (let i = -1; i <= 1; i++) row[bin + i] = level * (i === 0 ? 1 : 0.6);
  return row;
}

Deno.test("the row runs from 40 Hz on the left to 8 kHz on the right", () => {
  assert(Math.abs(binAt(0) - 12.3) < 0.5, `${binAt(0)}`);
  assert(Math.abs(binAt(1) - 110.4) < 0.5, `${binAt(1)}`);
});

Deno.test("a low note lights the left of the row and a high one the right", () => {
  const listener = new Listener();
  for (let i = 0; i < 120; i++) listener.update(tone(80, 0.8), true, DT, i * DT);
  const low = listener.row.indexOf(Math.max(...listener.row));

  for (let i = 0; i < 120; i++) listener.update(tone(3000, 0.8), true, DT, 2 + i * DT);
  const high = listener.row.indexOf(Math.max(...listener.row));

  assert(low < WIDTH * 0.3 && high > WIDTH * 0.6, `low at ${low}, high at ${high}`);
});

Deno.test("a quiet track fills the row as a loud one does", () => {
  const peak = (level: number) => {
    const listener = new Listener();
    for (let i = 0; i < 600; i++) listener.update(tone(500, level), true, DT, i * DT);
    return Math.max(...listener.row);
  };
  // A tone three bins wide stays a little under the ceiling once the row is
  // blurred, so what matters is that quiet and loud land alike.
  const [quiet, loud] = [peak(0.45), peak(0.95)];
  assert(quiet > 0.6 && Math.abs(quiet - loud) < 0.12, `${quiet} ${loud}`);
});

Deno.test("a fresh note stands out from a held one", () => {
  const listener = new Listener();
  for (let i = 0; i < 300; i++) listener.update(tone(200, 0.8), true, DT, i * DT);
  const held = listener.freshAt(listener.row.indexOf(Math.max(...listener.row)) / (WIDTH - 1));

  const both = tone(200, 0.8);
  tone(2000, 0.8).forEach((v, i) => both[i] = Math.max(both[i], v));
  for (let i = 0; i < 6; i++) listener.update(both, true, DT, 5 + i * DT);
  const x = Math.log(2000 / 40) / Math.log(8000 / 40);
  assert(listener.freshAt(x) > held + 0.3, `fresh ${listener.freshAt(x)}, held ${held}`);
});

Deno.test("at rest the row eases to a moving wave of its own, never flat", () => {
  const listener = new Listener();
  for (let i = 0; i < 300; i++) listener.update(null, false, DT, i * DT);
  const first = [...listener.row];
  for (let i = 0; i < 120; i++) listener.update(null, false, DT, 5 + i * DT);

  assert(listener.rest > 0.95, `${listener.rest}`);
  assert(Math.max(...first) - Math.min(...first) > 0.2, "it has a shape");
  assert(first.some((v, i) => Math.abs(v - listener.row[i]) > 0.05), "and it moves");
  assert(Math.max(...listener.fresh) === 0, "and nothing is fresh at rest");
});

Deno.test("a calmer response lowers what the music does to the row", () => {
  const peak = (response: number) => {
    const listener = new Listener();
    for (let i = 0; i < 300; i++) listener.update(tone(500, 0.8), true, DT, i * DT, response);
    return Math.max(...listener.row);
  };
  const [calm, made] = [peak(0.25), peak(1)];
  assert(calm < made * 0.5, `calm ${calm}, as made ${made}`);
});
