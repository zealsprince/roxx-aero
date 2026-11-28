# roxr-aero

Aero is a renderer for [rox](https://github.com/zealsprince/rox), made for its Frutiger Aero look. A bright sky over glossy green hills and a lake, soap bubbles and glass orbs drifting up through it, sun rays, glints and dust, and an aurora whose ribbons are the music's spectrum. It fills the look's tilted glass screen, and it holds up on its own in a whole Renderer panel.

It listens the whole way across. The bass is on the left and the treble on the right, for the aurora and for the bubbles alike: each bubble hears the part of the spectrum it floats over, swells and wobbles and catches a glint when its note comes, so a melody runs through them across the picture. The bass swells the water and the largest orb, a beat sends rings across the lake and pops a few small bubbles into sparks while new ones rise, the highs make the glints, the glitter and the dust twinkle, and the level lifts the sun's rays. With nothing playing it keeps drifting, slower, with the aurora breathing on its own.

It follows the theme, unless its Time of Day setting holds it to day or night. A dark theme turns it to night as the app fades: stars, the moon where the sun was, a stronger aurora, dark water, bubbles catching the aurora's colours. Held to day or night, a change turns it over a second and a half. The soap film leans a little toward the theme's accent, or the cover's colour when song theming is on, and so does the aurora when that colour is a cool one: an amber or red accent leaves the ribbons their own greens and blues.

The scene is made in code: no images, models or fonts, and nothing beyond three. The package's only pictures are its previews.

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

## Previews

The package carries five pictures of Aero for rox's Renderers row, its enable card and its viewer: night, day, a ring on the water, a tall panel, and rox's light theme. Each is declared with a `shot` in `src/aero.ts`'s manifest, and `deno task shoot` draws them again into `previews/`, headless, with the built-in piece. `deno task shoot --only ring.webp` draws one.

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
