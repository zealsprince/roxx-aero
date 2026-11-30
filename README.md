# Aero

Aero is a look for [rox](https://github.com/zealsprince/rox) and the renderer drawn in it. The look is a sunny sky-blue morning on one canvas: glass panels over clouds and green hills, gel buttons that light up under the pointer, bubbles drifting up past the glass, an aurora that breathes with the mids and a sun that flares on the beat. Dark mode turns it to night. Its tilted glass screen shows the renderer, a Three.js scene of soap bubbles and glass orbs over a bright lake, under an aurora whose ribbons are the music's spectrum.

The two ship as two files, installed separately, each with its own consent in rox:

- `Aero.roxw`, the look: its canvas, palette, appearance, the 43 images it draws with and two shaders, Aero Rays and Aero Shimmer. Applying it asks before the shaders run.
- `roxr-aero.roxr`, the renderer, package id `roxr-aero`. The look's screen names it, so rox lists it as something the look needs. It runs only once switched on from its own card.

## Layout

- `look/` is the look. `aero_workspace.py` writes it from a compact description, `aero_assets.py` draws every image in `look/assets/` with nothing but the Python standard library, and `look/previews/` holds its screenshots.
- `renderer/` is the renderer: the scene in `renderer/src/`, its tests and its previews.
- `vendor/rox-three/` is the host the renderer runs on and the tools that package and pack it, copied from rox-three so this repo builds on its own.
- `tools/` builds and checks both.

## Requirements

- [Deno](https://deno.com) 2.8 or later, for the renderer and the build. rox starts the renderer through it, looking for `deno` on its own PATH and in the folders listed under Program Folders on its Renderers settings page.
- Python 3, for the look's scripts.
- A GPU with a Vulkan driver on Linux, for the renderer. Deno's WebGPU finds the Vulkan loader (`libvulkan.so.1`) on the system's library path. NixOS keeps it off every default path, so there it has to come from the environment rox was started in, such as rox's dev shell.
- ffmpeg, for previewing and the test audio.

`nix develop` (or direnv, through `.envrc`) gives you all of them.

## Building

```sh
deno task build
```

This writes `dist/Aero.roxw`, `dist/roxr-aero.roxr` and `dist/SHA256SUMS`, the same bytes on every run. `deno task build look` or `deno task build renderer` builds one. `deno task package` builds only the renderer, which leaves its folder, `dist/roxr-aero/`, beside its `.roxr` for copying into rox by hand.

The look's version is `VERSION` in `look/aero_workspace.py`, with `UPDATED` beside it. The renderer's is `version` in `deno.json`.

To change the look, edit the scripts rather than the JSON or the PNGs, then draw the images before building:

```sh
python3 look/aero_assets.py
deno task build look
```

The renderer's folder holds `renderer.json`, the launcher in `bin/`, and `rox-three.js`, the scene, the host that talks to rox and three bundled into one file, so nothing is fetched when rox starts it. The launcher runs Deno with the network denied, reading its own folder, the `ROX_` variables rox sets and FFI, which is how the host maps rox's shared memory. A program with FFI can do anything its user can, so Deno's permissions are no sandbox for it.

rox-three's packer, `vendor/rox-three/tools/pack.ts`, packs both files under the archive rules rox's own packer keeps: every file under the folder, the names rox refuses refused, entries sorted by name, each deflated and stamped 1980-01-01 with its Unix mode. rox deflates with another library, so the compressed bytes differ from `roxctl renderer pack`'s, and `tools/check_with_rox.py` compares the rest.

`deno task vendor` copies the host again from the rox-three folder beside this one, `../roxr-three`, or from the one you name, and `vendor/rox-three/SOURCE` says which version it is and where and when it came from.

## Checking against rox

```sh
python3 tools/check_offline.py <rox>
```

This runs `rox --check` on `dist/roxr-aero.roxr` and `dist/Aero.roxw`, which reads each the way installing it does, in a scratch data folder of its own, with no rox running. It checks the renderer loads as `roxr-aero` at `deno.json`'s version, sandboxed and needing Deno, and that the look requires `roxr-aero`. rox loads the renderer only with `deno` on its PATH, so run it from the dev shell. It also checks rox refuses the renderer with its manifest named `plugin.json`.

```sh
python3 tools/check_with_rox.py <roxctl> <data dir of a running rox>
```

This one needs a rox running on a scratch data dir, such as `rox --fresh`. It has that rox pack the renderer's folder with `roxctl renderer pack` and compares the archive with `dist/roxr-aero.roxr`, entry for entry and by the hash rox approves a renderer under, then installs the `.roxr` with `roxctl renderer install` and imports the `.roxw` through rox's own readers. The import offers the look for applying in rox's window; nothing applies it.

## Releases and the Catalog

A tag starting with `v` runs the tests, builds both files and attaches them to the tag's release with `SHA256SUMS` (`.github/workflows/release.yml`). The tag is the repo's release number, and the release's notes give the look's and the renderer's own versions. `.github/workflows/check.yml` runs the formatting check, the type check and the tests on every pull request and every push to main.

rox's Catalog takes a package only as a file under its own address, and follows no redirect, so it can't link to a release download. A release's two files are copied into the Catalog's repository, and `SHA256SUMS` lets a reviewer check the copies are the released ones.

## Installing into rox

From the Catalog: install the Aero workspace and the Aero renderer.

From the files: in rox, Settings > Workspace > Import takes `Aero.roxw`, and Settings > Renderers > Install takes `roxr-aero.roxr`. Dropping either on rox's window does the same. To run the renderer from a folder while working on it, press Reveal Folder on the Renderers page and copy `dist/roxr-aero` into the renderers folder it opens.

rox runs a renderer from its data folder, which has to be on a filesystem that lets programs run. If the renderer stops with "deno: not found" in rox's log (F12 opens it), rox's PATH doesn't reach Deno: add the folder `deno` is in, which `dirname $(command -v deno)` prints, to Program Folders on the Renderers page.

## Using it

Apply the look. Its card names the two shaders and offers it with or without them. The glass screen in the lower right names the renderer: switch it on from its row on the Renderers page, where a card says what it gets, the music's signals and spectrum, the pointer and the theme's colours. rox then offers to add the signals it follows.

The renderer keeps drifting when the music stops. Pause With the Music, in the canvas inspector under Render target, holds it still instead.

On its own: add a Renderer panel (an empty window offers one, and in design mode the Panels menu lists it under Visualizers), press Pick a Renderer and pick Aero.

## Where it sits

Aero paints its own sky, so it doesn't take the window's colour as a flat ground. It leans toward it instead, and how far depends on where it is.

- In the Aero look's glass pane. The look has its own sky behind the glass and names no solid colour round the pane, so Aero draws its scene as it is, by day or by night with the look's theme.
- In a Renderer panel. Where rox names the colour round the picture, the edges fade into it, so the panel has no hard box. The sky and water lean toward the hue of the window: by night most of the sky and some of the water take it, so a panel in a deep navy or wine window belongs to it; by day only the haze low over the horizon does, so a pale pink or cream window warms the light without turning the blue sky pink. The hills keep their own greens. A grey window, like rox's stock themes, leans it not at all.
- As the backdrop. rox fits the picture to the window with Cover, so only the middle is sure to show, and Aero lays itself out by the picture's shape, as it does for a tall or wide pane. Behind panels at partial Surface Opacity the scene shows through the text. The Bubbles setting at Few, Calm to Lively turned down, or the backdrop's own Strength in rox make it quieter there. A renderer isn't told whether it's the backdrop, so Aero draws the same scene in each place.

## The pointer

Aero answers the pointer while it's over the picture. rox sends it only then, and never to a renderer drawing the window's backdrop, so the scene is complete without it.

| Gesture               |                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Hover                 | A soft light on the water under the pointer, or a faint halo on the sky; the bubbles and the dust near it drift aside. |
| Left click, bubble    | Pops it into sparks.                                                                                                   |
| Left click, water     | Sends a ring out from that point, lit like the beat's rings and crossing them.                                         |
| Left click, sky       | Blows a small bubble there, which grows in and rises.                                                                  |
| Left drag             | Stirs the air: the bubbles and the dust near the pointer's path drift along with it, and the water under it wakes.     |
| Middle or right drag  | Turns the view a little. Let go, it eases back.                                                                        |
| Scroll                | Moves the view in or out a little.                                                                                     |
| Middle or right click | Puts the view back.                                                                                                    |

In a Renderer panel the right button opens the panel's menu, so there the middle button turns the view. The turn is small on purpose: in the look's tilted pane a wide swing would feel like a game, and the sky is drawn flat behind the bubbles, so it slides with the turn rather than turning far.

## Settings

Its settings are rows in the canvas inspector under the render target, or in a Renderer panel's settings, and each screen or panel keeps its own. Every change eases in while you watch.

| Setting        | Choices                      |                                                                                                                                   |
| -------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Time of Day    | Follow the Theme, Day, Night | Day or night by the theme, or always one. A dark theme with a bright lake is a fair thing to want.                                |
| Bubbles        | Few, Some, Many              | How many soap bubbles drift through it. Few is calmer to sit beside, Many fills a large screen.                                   |
| Calm to Lively | 0 to 100, 50 to start        | How strongly it answers the music: the aurora's height, the bubbles' swell, the rays, the rings and pops. 0 barely moves with it. |
| Aurora         | Always, At Night, Off        | The ribbons that draw the spectrum. At Night leaves the day sky clear, Off leaves the scene to the bubbles and the water.         |

rox offers to add the signals Aero follows: three bands, a level, and a beat on the low band. It reads the spectrum for most of what it does, so it runs without them, and takes rox's beat when the pool has one.

## The renderer's previews

The renderer's package carries five pictures of it for rox's Renderers row, its enable card and its viewer: night, day, a ring on the water, a tall panel, and rox's light theme. Each is declared with a `shot` in `renderer/src/aero.ts`'s manifest, and `deno task shoot` draws them again into `renderer/previews/`, headless, with the built-in piece. `deno task shoot --only ring.webp` draws one.

## Previewing

```sh
deno task tones
deno task preview .cache/tones.flac --seconds 20 --palette aero-day --video aero.mp4
deno task preview .cache/tones.flac --start 14 --at 2,8 --palette aero-night --size 640x360
deno task preview --seconds 12 --switch aero-night@4,aero-day@8 --pointer "hover@2=0.4,0.85;click@4=0.4,0.85;drag@6=0.2,0.5,0.8,0.5,1;drag@8=0.3,0.5,0.7,0.4,1,middle"
```

`deno task tones` writes a test piece made in code to `.cache/tones.flac`: a rest, a pad, a melody of separate notes climbing through five octaves, a groove, a breakdown and a loud, clipped ending. The preview renders without rox and without a window, to `frames/preview/aero/` or to a video, and works out the signals and the spectrum rox would send from any audio file. `--help` lists its options, the pointer's gestures and the palettes, among them four song theming made from navy, wine, pale pink and cream covers.

Against rox's stand-in host, which checks every frame the way rox does:

```sh
python3 vendor/rox-three/tools/measure.py --standin ../rox/examples/renderers/standin.py \
  --seconds 30 --size 1920x1080 --spectrum --palette dist/roxr-aero
python3 vendor/rox-three/tools/measure.py --standin ../rox/examples/renderers/standin.py \
  --seconds 60 --resizes --spectrum --palette \
  -- python3 vendor/rox-three/tools/drive.py --seconds 60 -- dist/roxr-aero/bin/rox-three "$PWD/dist/roxr-aero/rox-three.js"
deno task costs ../rox/examples/renderers/standin.py
```

The second runs it with `drive.py` between the stand-in and Aero, which adds palettes switched light and dark and the pointer's clicks, drags and scrolls. The third packages the scene whole, without each part in turn and with only the sky, and measures each.

## Costs

Measured on 2026-11-26 on a Ryzen 9 5950X with a Radeon RX 6800 XT (RADV, Linux 6.18), Deno 2.8.3 and three 0.187.0, under rox's stand-in with the spectrum and the palette lent (load average 1 to 2):

| Size      | Run   | Frames a second | Main thread a frame | Worst frame | CPU | RSS           | Torn or refused | Paused |
| --------- | ----- | --------------- | ------------------- | ----------- | --- | ------------- | --------------- | ------ |
| 640x360   | 30 s  | 60              | 2.5 ms              | 7.3 ms      | 19% | 247 to 306 MB | 0               | 0%     |
| 1280x720  | 30 s  | 60              | 3.0 ms              | 7.3 ms      | 22% | 215 to 273 MB | 0               | 0%     |
| 1920x1080 | 3 min | 60              | 3.8 ms              | 39.6 ms     | 25% | 347 to 354 MB | 0               | 0%     |

The main thread is three's draw on the CPU plus the copy into rox's slot. CPU is one core at 100%. The three-minute run was measured on 2026-11-27 with Deno 2.9.8 and `drive.py` between the stand-in and Aero: palettes switched light, navy and dark, the pointer's clicks, drags and scrolls, three size lines and five settings changes. Its memory held between 347 and 354 MB throughout. Each run exited within the 200 ms rox allows after stdin closes.

At 1920x1080, by part (20 seconds each): everything 3.9 ms; without the bloom 3.4 ms and 19% CPU against 28%; without the orbs 3.6 ms; the bubbles, the motes and the flare each under 0.1 ms; the sky alone 2.8 ms, which includes the host's own draw and copy.

When frames keep running long, the scene steps down a level after two seconds: fewer bubbles and dust, then no lens flare. It steps back up after half a minute of steady frames.

## The picture's shape

Aero follows its pane. rox draws it at the pane's size and tells it whenever that settles at another, so it redraws sharp at the new size without starting again, and the look's tilted screen follows the window the same way. It lays itself out by the picture's shape: a tall narrow panel lowers the horizon, opens the view upward and draws the orbs in toward the middle and a little smaller, and a wide one keeps the lake and spreads them out. Each of those moves smoothly with the shape, so dragging a window never makes the scene jump.

## Licence

MIT or Apache-2.0, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.
