"""Stands between rox's stand-in host and a renderer, adding the lines the
stand-in doesn't send: palettes switched mid-run, light and dark, and the
pointer as a person uses it, with drags of the left and middle buttons, a
right click and scrolls both ways.

The stand-in (examples/renderers/standin.py in rox's repository) sends one
palette and a short pointer script: moves, one left press and release, one
scroll and a leave. This passes everything it sends through untouched, its
fds included, and writes its own lines between, held back while the
renderer is paused as rox holds its own.

    python3 standin.py --resizes --palette --spectrum --seconds 60 \\
        -- python3 tools/drive.py --seconds 60 -- dist/rox-three-field/bin/rox-three \\
        dist/rox-three-field/rox-three.js

`--seconds` is the stand-in's, so the script lands between the stand-in's
own pointer moves (20 to 40% of the run) and its pause (60%). Linux and
macOS, the standard library alone.
"""

import argparse
import json
import os
import subprocess
import sys
import threading
import time

# rox's stock themes as a Renderer panel at full Surface Opacity sends them
# (`palette_line` in rox's canvas/target.rs), and the one song theming took
# from a navy cover, as rox sent it in a headless run (its stage was the
# untinted theme's, left out here).
DARK = {
    "background": "#121212", "surface": "#181818", "text": "#c0c0c0", "muted": "#808080",
    "accent": "#ffb300", "highlight": "#facc15", "dark": True, "stage": "#121212",
}
LIGHT = {
    "background": "#ededed", "surface": "#e7e7e7", "text": "#3f3f3f", "muted": "#7f7f7f",
    "accent": "#b07d00", "highlight": "#1f1f1f", "dark": False, "stage": "#ededed",
}
NAVY = {
    "background": "#0b1121", "surface": "#111728", "text": "#b6c0d7", "muted": "#778096",
    "accent": "#a9c2ff", "highlight": "#bdd1ff", "dark": True, "art_primary": "#16275d",
}


def drag(at, x, y, x2, y2, seconds, button):
    """A press, moves every 16 ms eased at both ends, and the release."""
    out = [(at, {"kind": "move", "x": x, "y": y}), (at, {"kind": "down", "x": x, "y": y, "button": button})]
    steps = max(int(seconds * 60), 1)
    for i in range(1, steps + 1):
        t = i / steps
        e = t * t * (3 - 2 * t)
        out.append((at + seconds * t, {"kind": "move", "x": round(x + (x2 - x) * e, 4), "y": round(y + (y2 - y) * e, 4)}))
    out.append((at + seconds + 0.02, {"kind": "up", "x": x2, "y": y2, "button": button}))
    return out


def click(at, x, y, button="left"):
    return [
        (at, {"kind": "move", "x": x, "y": y}),
        (at, {"kind": "down", "x": x, "y": y, "button": button}),
        (at + 0.08, {"kind": "up", "x": x, "y": y, "button": button}),
    ]


def script(seconds):
    """(seconds, line) pairs, in order."""
    s = seconds
    pointer = []
    for i in range(30):
        f = i / 29
        pointer.append((0.42 * s + f * 0.02 * s, {"kind": "move", "x": round(0.2 + 0.6 * f, 4), "y": 0.4}))
    pointer += click(0.445 * s, 0.5, 0.75)
    pointer += click(0.45 * s, 0.4, 0.15)
    pointer += drag(0.46 * s, 0.2, 0.6, 0.8, 0.5, 0.012 * s, "left")
    pointer += drag(0.48 * s, 0.3, 0.5, 0.7, 0.35, 0.012 * s, "middle")
    pointer += click(0.50 * s, 0.6, 0.6, "right")
    pointer += [
        (0.51 * s, {"kind": "scroll", "x": 0.5, "y": 0.5, "dx": 0.0, "dy": 3.0}),
        (0.52 * s, {"kind": "scroll", "x": 0.5, "y": 0.5, "dx": 0.0, "dy": -2.0}),
        (0.53 * s, {"kind": "leave"}),
    ]

    lines = [(t, {"pointer": event}) for t, event in pointer]
    lines += [
        (0.43 * s, {"palette": LIGHT}),
        (0.70 * s, {"palette": NAVY}),
        (0.80 * s, {"palette": DARK}),
    ]
    return sorted(lines, key=lambda line: line[0])


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--seconds", type=float, default=8.0, help="the stand-in's --seconds (8)")
    parser.add_argument("command", nargs=argparse.REMAINDER, help="-- and the renderer's command")
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if not command:
        sys.exit("drive: give the renderer's command after --")

    # Every handle rox names in the environment goes through at its number.
    fds = [int(os.environ[name]) for name in ("ROX_FRAMES_FD", "ROX_COVER_FD", "ROX_TEXTURE_FD", "ROX_SPECTRUM_FD")
           if os.environ.get(name, "").isdigit()]
    child = subprocess.Popen(command, stdin=subprocess.PIPE, pass_fds=fds)

    lock = threading.Lock()
    state = {"paused": False, "closed": False, "held": []}

    def send(line):
        try:
            child.stdin.write((json.dumps(line) + "\n").encode())
            child.stdin.flush()
        except (BrokenPipeError, ValueError):
            pass

    def forward():
        # The stand-in's lines, untouched. A pause holds this script's lines
        # back as rox holds its own, and the resume lets the palette through.
        for raw in sys.stdin.buffer:
            with lock:
                try:
                    line = json.loads(raw)
                except ValueError:
                    line = None
                if isinstance(line, dict) and isinstance(line.get("pause"), bool):
                    state["paused"] = line["pause"]
                try:
                    child.stdin.write(raw)
                    child.stdin.flush()
                except (BrokenPipeError, ValueError):
                    pass
                if isinstance(line, dict) and line.get("pause") is False:
                    for held in state["held"]:
                        send(held)
                    state["held"] = []
        with lock:
            state["closed"] = True
            try:
                child.stdin.close()
            except BrokenPipeError:
                pass

    reader = threading.Thread(target=forward, daemon=True)
    reader.start()

    started = time.monotonic()
    for at, line in script(args.seconds):
        while time.monotonic() - started < at:
            if state["closed"]:
                break
            time.sleep(0.004)
        with lock:
            if state["closed"]:
                break
            if not state["paused"]:
                send(line)
            elif "palette" in line:
                # rox drops pointer events that wait out a pause, and sends
                # the newest palette once it resumes.
                state["held"] = [line]

    reader.join()
    sys.exit(child.wait())


if __name__ == "__main__":
    main()
