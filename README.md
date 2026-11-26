# roxr-aero

Aero is a renderer for [rox](https://github.com/zealsprince/rox), made for its Frutiger Aero look. A bright sky over glossy green hills and a lake, soap bubbles and glass orbs drifting up through it, sun rays, glints and dust, and an aurora whose ribbons are the music's spectrum. It fills the look's tilted glass screen, and it holds up on its own in a whole Renderer panel.

It listens the whole way across. The bass is on the left and the treble on the right, for the aurora and for the bubbles alike: each bubble hears the part of the spectrum it floats over, swells and wobbles and catches a glint when its note comes, so a melody runs through them across the picture. The bass swells the water and the largest orb, a beat sends rings across the lake and pops a few small bubbles into sparks while new ones rise, the highs make the glints, the glitter and the dust twinkle, and the level lifts the sun's rays. With nothing playing it keeps drifting, slower, with the aurora breathing on its own.

It follows the theme, unless its Time of Day setting holds it to day or night. A dark theme turns it to night over a second and a half: stars, the moon where the sun was, a stronger aurora, dark water, bubbles catching the aurora's colours. The soap film leans a little toward the theme's accent, or the cover's colour when song theming is on, and so does the aurora when that colour is a cool one: an amber or red accent leaves the ribbons their own greens and blues. Where rox names a solid colour around the pane, the picture's edges fade into it. The pointer pushes bubbles aside, a click pops the one under it, and the view leans toward wherever the pointer is.

Everything in it is made in code: no images, models or fonts, and nothing beyond three.

## Requirements

- [Deno](https://deno.com) 2.8 or later. rox starts Aero through it, looking for `deno` on its own PATH and in the folders listed under Program Folders on its Renderers settings page.
- A GPU with a Vulkan driver on Linux. Deno's WebGPU finds the Vulkan loader (`libvulkan.so.1`) on the system's library path. NixOS keeps it off every default path, so there it has to come from the environment rox was started in, such as rox's dev shell.
- ffmpeg, for previewing and the test audio. Python 3, to run it against rox's stand-in host.

`nix develop` (or direnv, through `.envrc`) gives you all of them.

## Building

```sh
deno task package
```

This lays out `dist/roxr-aero/`: `plugin.json`, the launcher in `bin/`, and `rox-three.js`, the scene, the host that talks to rox and three bundled into one file, so nothing is fetched when rox starts it. The launcher runs Deno with the network denied, reading its own folder, the `ROX_` variables rox sets and FFI, which is how the host maps rox's shared memory. A program with FFI can do anything its user can, so Deno's permissions are no sandbox for it.

The host is [rox-three](../rox-three), copied into `vendor/rox-three/` so this repo builds on its own. `deno task vendor` copies it again from the folder beside this one, or from the one you name, and `vendor/rox-three/SOURCE` says where and when it came from.

## Installing into rox

1. In rox, open Settings > Renderers and press Reveal Folder.
2. Copy `dist/roxr-aero` into that folder. It lists on the Renderers page as Aero, switched off.

The packages folder has to be on a filesystem that lets programs run. If Aero stops with "deno: not found" in rox's log (F12 opens it), rox's PATH doesn't reach Deno: add the folder `deno` is in, which `dirname $(command -v deno)` prints, to Program Folders on the Renderers page.

## Using it

In the Aero look: turn on design mode (the toggle at the left end of the menubar), and in the canvas inspector's item list select Render target, inside Screen. Set its Renderer to Aero. The first time, a card says what Aero gets, the music's signals and spectrum, the pointer and the theme's colours, and Switch On starts it. Leave design mode.

Aero keeps drifting when the music stops. Pause With the Music, in the same inspector, holds it still instead.

On its own: add a Renderer panel (an empty window offers one, and in design mode the Panels menu lists it under Visualizers), press Pick a Renderer and pick Aero.

## Settings

Its settings are rows in the canvas inspector under the render target, or in a Renderer panel's settings, and each screen or panel keeps its own. Every change eases in while you watch.

| Setting        | Choices                      |                                                                                                                                   |
| -------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Time of Day    | Follow the Theme, Day, Night | Day or night by the theme, or always one. A dark theme with a bright lake is a fair thing to want.                                |
| Bubbles        | Few, Some, Many              | How many soap bubbles drift through it. Few is calmer to sit beside, Many fills a large screen.                                   |
| Calm to Lively | 0 to 100, 50 to start        | How strongly it answers the music: the aurora's height, the bubbles' swell, the rays, the rings and pops. 0 barely moves with it. |
| Aurora         | Always, At Night, Off        | The ribbons that draw the spectrum. At Night leaves the day sky clear, Off leaves the scene to the bubbles and the water.         |

rox offers to add the signals Aero follows: three bands, a level, and a beat on the low band. It reads the spectrum for most of what it does, so it runs without them, and takes rox's beat when the pool has one.

## Previewing

```sh
deno task tones
deno task preview .cache/tones.flac --seconds 20 --palette aero-day --video aero.mp4
deno task preview .cache/tones.flac --start 14 --at 2,8 --palette aero-night --size 640x360
deno task preview --seconds 12 --switch aero-night@4,aero-day@8 --pointer "0.5,0.5@2;0.5,0.5@5!"
```

`deno task tones` writes a test piece made in code to `.cache/tones.flac`: a rest, a pad, a melody of separate notes climbing through five octaves, a groove, a breakdown and a loud, clipped ending. The preview renders without rox and without a window, to `frames/preview/aero/` or to a video, and works out the signals and the spectrum rox would send from any audio file. `--help` lists its options.

Against rox's stand-in host, which checks every frame the way rox does:

```sh
python3 vendor/rox-three/tools/measure.py --standin ../rox/examples/renderers/standin.py \
  --seconds 30 --size 1920x1080 --spectrum --palette dist/roxr-aero
deno task costs ../rox/examples/renderers/standin.py
```

The second packages the scene whole, without each part in turn and with only the sky, and measures each.

## Costs

Measured on 2026-11-26 on a Ryzen 9 5950X with a Radeon RX 6800 XT (RADV, Linux 6.18), Deno 2.8.3 and three 0.187.0, under rox's stand-in with the spectrum and the palette lent (load average 1 to 2):

| Size      | Run   | Frames a second | Main thread a frame | Worst frame | CPU | RSS           | Torn or refused | Paused |
| --------- | ----- | --------------- | ------------------- | ----------- | --- | ------------- | --------------- | ------ |
| 640x360   | 30 s  | 60              | 2.5 ms              | 7.3 ms      | 19% | 247 to 306 MB | 0               | 0%     |
| 1280x720  | 30 s  | 60              | 3.0 ms              | 7.3 ms      | 22% | 215 to 273 MB | 0               | 0%     |
| 1920x1080 | 3 min | 60              | 3.7 ms              | 10.9 ms     | 26% | 287 to 299 MB | 0               | 0%     |

The main thread is three's draw on the CPU plus the copy into rox's slot. CPU is one core at 100%. Over the three minutes at 1920x1080 the memory held between 294 and 299 MB once warm. Each run exited within the 200 ms rox allows after stdin closes.

At 1920x1080, by part (20 seconds each): everything 3.9 ms; without the bloom 3.4 ms and 19% CPU against 28%; without the orbs 3.6 ms; the bubbles, the motes and the flare each under 0.1 ms; the sky alone 2.8 ms, which includes the host's own draw and copy.

When frames keep running long, the scene steps down a level after two seconds: fewer bubbles and dust, then no lens flare. It steps back up after half a minute of steady frames.

## The picture's shape

Aero follows its pane. rox draws it at the pane's size and tells it whenever that settles at another, so it redraws sharp at the new size without starting again, and the look's tilted screen follows the window the same way. It lays itself out by the picture's shape: a tall narrow panel lowers the horizon, opens the view upward and draws the orbs in toward the middle and a little smaller, and a wide one keeps the lake and spreads them out. Each of those moves smoothly with the shape, so dragging a window never makes the scene jump.

## Licence

MIT or Apache-2.0, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.
