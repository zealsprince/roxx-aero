# Aero

Aero is a look for [rox](https://github.com/zealsprince/rox), the desktop music player, with the renderer that draws on its glass screen. They ship as two files, installed separately: `zealsprince-aero.roxw`, the look, and `zealsprince-aero.roxr`, the renderer.

<p>
  <img src="look/previews/day.png" alt="Aero by day" width="49%">
  <img src="look/previews/night.png" alt="Aero by night" width="49%">
</p>

## Requirements

- rox.
- [Deno](https://deno.com) 2.8 or later for the renderer, on rox's PATH or in a folder listed under Program Folders on rox's Renderers settings page.
- A graphics driver for the renderer: Vulkan on Linux, Metal on macOS, Direct3D 12 on Windows. On NixOS the Vulkan loader has to come from the environment rox starts in.
- To build: Deno, Python 3 and ffmpeg. `nix develop` gives you all of them.

## Installing into rox

From rox's Add-ons, install the Aero workspace and the Aero renderer. From the files:

1. Settings > Workspace > Import, and pick `zealsprince-aero.roxw`. Apply it.
2. Settings > Renderers > Install, and pick `zealsprince-aero.roxr`. Switch it on from its row.

Dropping either file on rox's window works too. The renderer also runs on its own in a Renderer panel: press Pick a Renderer and pick Aero.

If rox's log (F12) says "deno: not found", add the folder `dirname $(command -v deno)` prints to Program Folders.

## Building

```sh
deno task build
```

That writes `dist/zealsprince-aero.roxw`, `dist/zealsprince-aero.roxr` and `dist/SHA256SUMS`. `deno task build look` or `deno task build renderer` builds one.

The look is written by `look/aero_workspace.py`, and its images are drawn by `look/aero_assets.py`. Edit those, not the generated files:

```sh
python3 look/aero_assets.py
deno task build look
```

```sh
deno task check
deno task test
python3 tools/check_offline.py <path to rox>
```

`deno task vendor` copies rox-three into `vendor/rox-three/` again from `../roxr-three`.

## Releases

The look's version is `VERSION` in `look/aero_workspace.py`, with `UPDATED` beside it, and the renderer's is `version` in `deno.json`. A release is a tag starting with `v`:

```sh
git tag v1.0.0
git push origin v1.0.0
```

The release workflow tests, builds and attaches both files and `SHA256SUMS` to the release. Add-ons links to the released files and holds them to their size and sha256, so a new release needs its entry in [addons.rox.music](https://github.com/zealsprince/addons.rox.music) updated.

## Licence

MIT or Apache-2.0, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.
