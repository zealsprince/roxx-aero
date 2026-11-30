#!/usr/bin/env python3
"""usage: python3 tools/check_offline.py <rox>

Run it from the dev shell: rox loads the renderer only with deno on its PATH.
"""

import json
import os
import subprocess
import sys
import tempfile
import zipfile

ID = "zealsprince-aero"
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(REPO, "dist")
OLD_NAME = "This is a renderer. A renderer ships as a .roxr file with a renderer.json manifest."


def fail(why):
    sys.exit(f"check failed: {why}")


def check(rox, path):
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
    roxw = os.path.join(DIST, "zealsprince-aero.roxw")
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
        fail(f"zealsprince-aero.roxw: rox refused it: {report.get('refused')}")
    expect(report, "zealsprince-aero.roxw", ok=True, format="roxw", requires=[f"renderer/{ID}"])
    print(f"zealsprince-aero.roxw: a workspace requiring {', '.join(report['requires'])}")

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
