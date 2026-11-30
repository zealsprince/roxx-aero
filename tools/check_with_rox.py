#!/usr/bin/env python3
"""usage: python3 tools/check_with_rox.py <roxctl> <data dir of a running rox>

It needs a rox running on a scratch data dir, such as one started with `rox --fresh`.
"""

import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import zipfile

ID = "zealsprince-aero"
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(REPO, "dist")

# Written by the OS, never part of a package, and left out of its hash.
SKIPPED = {".DS_Store", "Thumbs.db", "desktop.ini"}


def fail(why):
    sys.exit(f"check failed: {why}")


def roxctl(*args):
    done = subprocess.run([ROXCTL, "--data-dir", DATA, "--json", *args], capture_output=True, text=True)
    if done.returncode != 0:
        fail(f"roxctl {' '.join(args)}: {done.stderr.strip() or done.stdout.strip()}")
    return json.loads(done.stdout) if done.stdout.strip() else None


def entries(path):
    with zipfile.ZipFile(path) as archive:
        return [
            (info.filename, archive.read(info), (info.external_attr >> 16) & 0o777, info.date_time,
             info.compress_type)
            for info in archive.infolist()
        ]


def folder_hash(path):
    """rox's folder hash over an archive's entries (`rox_plugins::hash`)."""
    digest = hashlib.sha256()
    with zipfile.ZipFile(path) as archive:
        names = sorted(
            (n for n in archive.namelist()
             if n.rsplit("/", 1)[-1] not in SKIPPED and n.split("/", 1)[0].lower() != "_rox"),
            key=lambda n: n.encode(),
        )
        for name in names:
            data = archive.read(name)
            digest.update(name.encode() + b"\0" + struct.pack("<Q", len(data)) + data)
    return digest.hexdigest()


def within(ours, theirs, at="workspace.json"):
    if isinstance(ours, dict) and isinstance(theirs, dict):
        for key, value in ours.items():
            if key not in theirs:
                fail(f"rox's copy drops {at}/{key}")
            within(value, theirs[key], f"{at}/{key}")
    elif isinstance(ours, list) and isinstance(theirs, list) and len(ours) == len(theirs):
        for i, (mine, rox) in enumerate(zip(ours, theirs)):
            within(mine, rox, f"{at}[{i}]")
    elif ours != theirs:
        fail(f"rox's copy reads {at} as {theirs!r}, not {ours!r}")


def same_entries(ours, theirs, what, manifest=None):
    a, b = entries(ours), entries(theirs)
    if [e[0] for e in a] != [e[0] for e in b]:
        fail(f"{what}: the entries differ: {[e[0] for e in a]} against rox's {[e[0] for e in b]}")
    for mine, rox in zip(a, b):
        if mine[0] == manifest:
            within(json.loads(mine[1]), json.loads(rox[1]))
            continue
        if mine != rox:
            fail(f"{what}: {mine[0]} differs (bytes, mode, time or method)")
    print(f"{what}: {len(a)} entries, the same as rox's")


def main():
    roxr = os.path.join(DIST, f"{ID}.roxr")
    roxw = os.path.join(DIST, "zealsprince-aero.roxw")
    for path in (roxr, roxw):
        if not os.path.isfile(path):
            fail(f"{path} isn't built: deno task build")

    rox = roxctl("status")
    if rox is None:
        fail("rox didn't answer")

    renderers = os.path.join(DATA, "renderers")
    folder = os.path.join(renderers, ID)
    package = os.path.join(renderers, f"{ID}.roxr")
    if os.path.exists(folder) or os.path.exists(package):
        fail(f"{ID} is already in {renderers}: use a scratch data dir")

    scratch = os.path.join(DATA, "check-with-rox")
    os.makedirs(scratch, exist_ok=True)
    packed = os.path.join(scratch, f"{ID}.roxr")
    if os.path.exists(packed):
        os.remove(packed)

    os.makedirs(renderers, exist_ok=True)
    shutil.copytree(os.path.join(DIST, ID), folder, symlinks=True)
    try:
        roxctl("renderer", "pack", ID, packed)
    finally:
        shutil.rmtree(folder)

    same_entries(roxr, packed, f"{ID}.roxr against roxctl renderer pack")
    if folder_hash(roxr) != folder_hash(packed):
        fail("the folder hash differs from rox's")
    print(f"{ID}.roxr: folder hash {folder_hash(roxr)}, the same as rox's")

    installed = roxctl("renderer", "install", roxr)
    if installed.get("id") != ID:
        fail(f"rox installed {installed}")
    print(f"{ID}.roxr: rox installed it as {installed['id']}, switched off")

    imported = roxctl("workspace", "import", roxw)
    name = imported.get("name")
    stored = os.path.join(DATA, "workspaces", f"{name}.roxw")
    if not os.path.isfile(stored):
        fail(f"rox imported {imported} and stored no {stored}")
    print(f"zealsprince-aero.roxw: rox imported it as {name!r}")
    same_entries(roxw, stored, "zealsprince-aero.roxw against rox's stored copy", manifest="workspace.json")

    shutil.rmtree(scratch)
    print("ok")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    ROXCTL, DATA = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    main()
