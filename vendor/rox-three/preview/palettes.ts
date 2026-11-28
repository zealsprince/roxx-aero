// Themes to preview a visual in, as rox's palette lines would carry them.

import type { PaletteLine } from "../src/wire.ts";
import { DEFAULT_PALETTE } from "../src/rox.ts";

export const PALETTES: Record<string, PaletteLine> = {
  dark: { ...DEFAULT_PALETTE, stage: "#121212" },
  // rox's stock light theme (`Palette::light` in rox-design), as a Renderer
  // panel at full Surface Opacity sends it.
  light: {
    background: "#ededed",
    surface: "#e7e7e7",
    text: "#3f3f3f",
    muted: "#7f7f7f",
    accent: "#b07d00",
    highlight: "#1f1f1f",
    dark: false,
    stage: "#ededed",
    artPrimary: null,
    artSecondary: null,
  },
  // Song theming's palettes for four solid covers, navy #16255e, wine
  // #6b1532, pale pink #f6c9d6 and cream #f4e7c6, as rox 2's palette lines
  // carried them to a Renderer panel over rox's dark theme (2026-11-27). rox
  // sent the untinted theme's #121212 as the stage beside each, which is left
  // out here.
  navy: {
    background: "#0b1121",
    surface: "#111728",
    text: "#b6c0d7",
    muted: "#778096",
    accent: "#a9c2ff",
    highlight: "#bdd1ff",
    dark: true,
    stage: null,
    artPrimary: "#16275d",
    artSecondary: null,
  },
  wine: {
    background: "#21090f",
    surface: "#280f15",
    text: "#d9b6bc",
    muted: "#97767c",
    accent: "#ffa6b9",
    highlight: "#ffbcca",
    dark: true,
    stage: null,
    artPrimary: "#6a1532",
    artSecondary: null,
  },
  pink: {
    background: "#f8e9ec",
    surface: "#f2e3e6",
    text: "#483b3e",
    muted: "#897b7e",
    accent: "#c66381",
    highlight: "#261c1e",
    dark: false,
    stage: null,
    artPrimary: "#f4c9d3",
    artSecondary: null,
  },
  cream: {
    background: "#f1ede1",
    surface: "#ebe7db",
    text: "#423f35",
    muted: "#837f74",
    accent: "#a68300",
    highlight: "#221f16",
    dark: false,
    stage: null,
    artPrimary: "#f4e7c5",
    artSecondary: null,
  },
  aqua: {
    background: "#e8f4fb",
    surface: "#f6fbfe",
    text: "#16324a",
    muted: "#5b7a91",
    accent: "#1d8fd6",
    highlight: "#5ee0c8",
    dark: false,
    stage: null,
    artPrimary: "#2a7fd0",
    artSecondary: "#8fe3d0",
  },
  ember: {
    background: "#170d12",
    surface: "#21141a",
    text: "#f0d8d0",
    muted: "#a08078",
    accent: "#ff4f6d",
    highlight: "#ffb36b",
    dark: true,
    stage: null,
    artPrimary: "#c2304e",
    artSecondary: "#f39a4c",
  },
  // rox's shipped Aero look, its light and dark palettes as `palette_line`
  // names them: bg_root, bg_panel, text, text_muted, accent and highlight.
  // Its canvas has no solid stage, so there's none.
  "aero-day": {
    background: "#dff1fb",
    surface: "#eef8fe",
    text: "#0d2c48",
    muted: "#4d7391",
    accent: "#0f9fd8",
    highlight: "#c9ecff",
    dark: false,
    stage: null,
    artPrimary: null,
    artSecondary: null,
  },
  "aero-night": {
    background: "#071a30",
    surface: "#0b2139",
    text: "#e4f4ff",
    muted: "#86acca",
    accent: "#45d4ff",
    highlight: "#1f4e7a",
    dark: true,
    stage: null,
    artPrimary: null,
    artSecondary: null,
  },
};
