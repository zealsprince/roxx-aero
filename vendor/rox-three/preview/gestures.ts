export interface Gesture {
  at: number;
  kind: "move" | "down" | "up" | "scroll" | "leave";
  x: number | null;
  y: number | null;
  button: string | null;
  dx: number;
  dy: number;
}

const BUTTONS = ["left", "middle", "right", "back", "forward"];
const CLICK_HOLD = 0.08;
const DRAG_RATE = 60;

const event = (
  at: number,
  kind: Gesture["kind"],
  x: number | null,
  y: number | null,
  button: string | null = null,
  dy = 0,
): Gesture => ({ at, kind, x, y, button, dx: 0, dy });

export function gestures(text: string): Gesture[] | string {
  const out: Gesture[] = [];

  for (const part of text.split(";").map((p) => p.trim()).filter(Boolean)) {
    const read = one(part);
    if (typeof read === "string") return `${part}: ${read}`;
    out.push(...read);
  }
  return out.sort((a, b) => a.at - b.at);
}

function one(part: string): Gesture[] | string {
  const old = part.match(/^([\d.]+),([\d.]+)@([\d.]+)(!(\w+)?)?$/);
  if (old !== null) {
    const [, x, y, s, click, named] = old;
    const at = Number(s);
    if (click === undefined) return [event(at, "move", Number(x), Number(y))];
    return pressAt(at, Number(x), Number(y), named ?? "left");
  }

  const match = part.match(/^(hover|click|drag|scroll|leave)@([\d.]+)(?:=(.*))?$/);
  if (match === null) {
    return "write it as hover@S=X,Y, click@S=X,Y, drag@S=X,Y,X2,Y2,D, scroll@S=X,Y,LINES or leave@S";
  }

  const [, kind, s, rest] = match;
  const at = Number(s);
  const fields = rest?.split(",") ?? [];
  const numbers = fields.map(Number);

  switch (kind) {
    case "leave":
      return [event(at, "leave", null, null)];

    case "hover":
      if (numbers.length !== 2 || numbers.some(Number.isNaN)) return "hover takes X,Y";
      return [event(at, "move", numbers[0], numbers[1])];

    case "click":
      if (numbers.length < 2 || numbers.slice(0, 2).some(Number.isNaN)) return "click takes X,Y and a button";
      return pressAt(at, numbers[0], numbers[1], fields[2] ?? "left");

    case "scroll":
      if (numbers.length !== 3 || numbers.some(Number.isNaN)) return "scroll takes X,Y,LINES";
      return [event(at, "scroll", numbers[0], numbers[1], null, numbers[2])];

    default: {
      const [x, y, x2, y2, seconds] = numbers;
      if (numbers.length < 5 || numbers.slice(0, 5).some(Number.isNaN) || !(seconds > 0)) {
        return "drag takes X,Y,X2,Y2,SECONDS and a button";
      }

      const button = fields[5] ?? "left";
      if (!BUTTONS.includes(button)) return `no button called ${button}`;

      const steps = Math.max(Math.round(seconds * DRAG_RATE), 1);
      const out = [event(at, "move", x, y), event(at, "down", x, y, button)];
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const e = t * t * (3 - 2 * t);
        out.push(event(at + (seconds * i) / steps, "move", x + (x2 - x) * e, y + (y2 - y) * e));
      }
      out.push(event(at + seconds + 1 / DRAG_RATE, "up", x2, y2, button));
      return out;
    }
  }
}

function pressAt(at: number, x: number, y: number, button: string): Gesture[] | string {
  if (!BUTTONS.includes(button)) return `no button called ${button}`;
  return [
    event(at, "move", x, y),
    event(at, "down", x, y, button),
    event(at + CLICK_HOLD, "up", x, y, button),
  ];
}
