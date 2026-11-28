"""Runs a renderer under rox's own stand-in host and measures what it costs.

rox ships the stand-in, examples/renderers/standin.py in its repository: it
lends the mappings, writes rox's lines and checks every frame the way rox
would. It reports nothing about the renderer's own CPU or memory, so this
runs it unchanged, samples the renderer's process from /proc while it does,
and prints one JSON report: the stand-in's own, with the renderer's CPU while
drawing and while paused, its RSS over the run, and the frame rate and main
thread time from the host's timing lines. With the stand-in's --resize it
also reports what each resize cost the host and whether its textures and
readback buffers stayed put, and with --set whether the change got through.

    python3 tools/measure.py --standin ../rox/examples/renderers/standin.py \\
        --seconds 30 --spectrum --palette dist/rox-three-field
    python3 tools/measure.py --standin ../rox/examples/renderers/standin.py \\
        --seconds 60 --size 1280x720 --frames 1920x1080 --resize 640x360,1920x1080 \\
        --set count=8@30 dist/rox-three-bubbles

Every argument but --standin goes to the stand-in. ROX_STANDIN can name it
instead. After `--`, tools/drive.py can stand between the stand-in and the
renderer to send what the stand-in doesn't: this measures the innermost
process. A package whose manifest says `resizes` is sent the --resize sizes;
after `--` the stand-in needs --resizes for that. --set is the stand-in's
own: KEY=VALUE@SECONDS, a setting changed at that time. Linux only, since it
reads /proc.
"""

import json
import os
import re
import statistics
import subprocess
import sys
import threading
import time

TICK = os.sysconf("SC_CLK_TCK")
SAMPLE_EVERY = 0.1

# The stand-in's script, as fractions of --seconds (`Drive` and `run` in
# standin.py): music from 12% to 90%, a pause at 60% for half a second.
PLAY_FROM, PAUSE_AT, PAUSE_FOR, STOP_AT = 0.12, 0.6, 0.5, 0.9

HOST_LINE = re.compile(r"\(([\d.]+) fps\).*main thread ([\d.]+) ms \(worst ([\d.]+)\)")
HOST_GPU = re.compile(r"heap (\d+) MB.*textures (\d+), readback (\d+) MB")
HOST_RESIZE = re.compile(r"drawing at (\d+x\d+): ([\d.]+) ms to resize, ([\d.]+) ms for the first frame")


def stats(pid):
    """CPU seconds and RSS in MB of the process, every thread included."""
    with open(f"/proc/{pid}/stat") as f:
        fields = f.read().rsplit(")", 1)[1].split()
    cpu = (int(fields[11]) + int(fields[12])) / TICK
    with open(f"/proc/{pid}/status") as f:
        rss = next(int(line.split()[1]) for line in f if line.startswith("VmRSS:")) / 1024
    return cpu, rss


def child_of(pid):
    try:
        with open(f"/proc/{pid}/task/{pid}/children") as f:
            found = f.read().split()
        return int(found[0]) if found else None
    except OSError:
        return None


def leaf_of(pid):
    """The renderer: the stand-in's child, or the innermost under it when
    something sits between them, as tools/drive.py does."""
    found = child_of(pid)
    while found is not None:
        inner = child_of(found)
        if inner is None:
            return found
        found = inner
    return None


def cpu_between(samples, start, end):
    inside = [s for s in samples if start <= s[0] <= end]
    if len(inside) < 2 or inside[-1][0] - inside[0][0] <= 0:
        return None
    return round(100 * (inside[-1][1] - inside[0][1]) / (inside[-1][0] - inside[0][0]), 1)


def main():
    args = sys.argv[1:]
    standin = os.environ.get("ROX_STANDIN")
    if "--standin" in args:
        at = args.index("--standin")
        standin = args[at + 1]
        del args[at:at + 2]
    if not standin or not os.path.isfile(standin):
        sys.exit("measure: name rox's examples/renderers/standin.py with --standin or ROX_STANDIN")

    seconds = 8.0
    if "--seconds" in args:
        seconds = float(args[args.index("--seconds") + 1])
    if "--json" not in args:
        args.insert(0, "--json")

    process = subprocess.Popen([sys.executable, standin, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    started = time.monotonic()

    host_lines = []
    host_gpu = []
    host_resizes = []

    def read_stderr():
        # The renderer's stderr comes through the stand-in as `renderer: ...`.
        for raw in process.stderr:
            line = raw.decode("utf-8", "replace").rstrip("\n")
            print(line, file=sys.stderr)
            match = HOST_LINE.search(line)
            if match:
                host_lines.append(tuple(float(v) for v in match.groups()))
            match = HOST_GPU.search(line)
            if match:
                host_gpu.append(tuple(int(v) for v in match.groups()))
            match = HOST_RESIZE.search(line)
            if match:
                host_resizes.append((match.group(1), float(match.group(2)), float(match.group(3))))

    reader = threading.Thread(target=read_stderr, daemon=True)
    reader.start()

    samples = []
    renderer = None
    while process.poll() is None:
        renderer = leaf_of(process.pid) or renderer
        if renderer:
            try:
                cpu, rss = stats(renderer)
                samples.append((time.monotonic() - started, cpu, rss))
            except (OSError, StopIteration):
                pass
        time.sleep(SAMPLE_EVERY)

    report = json.loads(process.stdout.read().decode().strip().splitlines()[-1])
    reader.join(timeout=1)

    # Drawing: from a little after the music starts to just before the pause.
    # Paused: inside the stand-in's half second, past the host's own drain.
    pause = seconds * PAUSE_AT
    running = [s for s in samples if seconds * PLAY_FROM + 1 <= s[0]]
    rss = [s[2] for s in running]
    report.update({
        "renderer_cpu_drawing_pct": cpu_between(samples, seconds * PLAY_FROM + 1, pause - 0.1),
        "renderer_cpu_paused_pct": cpu_between(samples, pause + 0.15, pause + PAUSE_FOR - 0.02),
        "renderer_rss_mb_first": round(rss[0]) if rss else None,
        "renderer_rss_mb_max": round(max(rss)) if rss else None,
        "renderer_rss_mb_last": round(rss[-1]) if rss else None,
        "renderer_rss_mb_every_30s": [
            round(min(samples, key=lambda s: abs(s[0] - at))[2]) for at in range(30, int(seconds) + 1, 30)
        ] if samples else [],
        "host_fps": [v[0] for v in host_lines],
        "host_main_thread_ms": round(statistics.mean(v[1] for v in host_lines), 2) if host_lines else None,
        "host_main_thread_worst_ms": max(v[2] for v in host_lines) if host_lines else None,
        # Each timing line's V8 heap, three's live textures and the readback
        # buffers' size: flat across resizes is no leak.
        "host_heap_mb": [v[0] for v in host_gpu],
        "host_textures": [v[1] for v in host_gpu],
        "host_readback_mb": [v[2] for v in host_gpu],
        "host_resizes": len(host_resizes),
        "host_resize_ms_mean": round(statistics.mean(v[1] for v in host_resizes), 2) if host_resizes else None,
        "host_resize_ms_max": max(v[1] for v in host_resizes) if host_resizes else None,
        "host_first_frame_ms_mean": round(statistics.mean(v[2] for v in host_resizes), 2) if host_resizes else None,
        "host_first_frame_ms_max": max(v[2] for v in host_resizes) if host_resizes else None,
        "renderer_rss_mb_every_10s": [
            round(min(samples, key=lambda s: abs(s[0] - at))[2]) for at in range(10, int(seconds) + 1, 10)
        ] if samples else [],
    })
    print(json.dumps(report, indent=1))
    return process.returncode


if __name__ == "__main__":
    sys.exit(main())
