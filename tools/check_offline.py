#!/usr/bin/env python3
"""Checks dist/roxr-aero.roxr and dist/Aero.roxw with `rox --check`, which
reads each file the way installing it does, in a scratch data folder of its
own, with no rox running and no window.

    python3 tools/check_offline.py <rox>

rox loads the renderer only with deno on its PATH, so run this from the dev
shell. It also checks the renderer under the names it had before rox gave
renderers their own, its manifest as plugin.json, is refused with rox's line.
"""

import json
import os
import subprocess
import sys
import tempfile
import zipfile

ID = "roxr-aero"
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(REPO, "dist")
OLD_NAME = "This is a renderer. A renderer ships as a .roxr file with a renderer.json manifest."


def fail(why):
    sys.exit(f"check failed: {why}")


def check(rox, path):
    """rox's report on `path`, and whether it passed by its exit code."""
    done = subprocess.run([rox, "--check", path], capture_output=True, text=True)
    if done.returncode not in (0, 1):
        fail(f"rox --check {path} exited {done.returncode}: {done.stderr.strip()}")
    return json.loads(done.stdout), done.returncode == 0


def expect(report, what, **wanted):
    for key, value in wanted.items():
        if report.get(key) != value:
            fail(f"{what}: {key} is {report.get(key)!r}, not {value!r}")


def main(rox):
    roxr = os.path.join(DIST, f"{ID}.roxr")
    roxw = os.path.join(DIST, "Aero.roxw")
    for path in (roxr, roxw):
        if not os.path.isfile(path):
            fail(f"{path} isn't built: deno task build")

    with open(os.path.join(REPO, "deno.json"), encoding="utf-8") as f:
        version = json.load(f)["version"]

    report, passed = check(rox, roxr)
    if not passed:
        fail(f"{ID}.roxr: rox refused it: {report.get('refused')}")
    expect(report, f"{ID}.roxr", ok=True, format="roxr", kind="renderer", id=ID, version=version,
           sandboxed=True, programs=["deno"])
    print(f"{ID}.roxr: a renderer, {ID} {version}, sandboxed, needing {', '.join(report['programs'])}")

    report, passed = check(rox, roxw)
    if not passed:
        fail(f"Aero.roxw: rox refused it: {report.get('refused')}")
    expect(report, "Aero.roxw", ok=True, format="roxw", requires=[ID])
    print(f"Aero.roxw: a workspace requiring {', '.join(report['requires'])}")

    # The same renderer with its manifest under the old name, in both extensions.
    with tempfile.TemporaryDirectory() as scratch:
        for ext in ("roxr", "roxp"):
            old = os.path.join(scratch, f"{ID}.{ext}")
            with zipfile.ZipFile(roxr) as source, zipfile.ZipFile(old, "w") as copy:
                for info in source.infolist():
                    data = source.read(info)
                    if info.filename == "renderer.json":
                        info.filename = "plugin.json"
                    copy.writestr(info, data)

            report, passed = check(rox, old)
            if passed or report.get("refused") != OLD_NAME:
                fail(f"{ID}.{ext} holding plugin.json: rox answered {report.get('refused')!r}")
            print(f"{ID}.{ext} holding plugin.json: refused, \"{OLD_NAME}\"")

    print("ok")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(os.path.abspath(sys.argv[1]))
