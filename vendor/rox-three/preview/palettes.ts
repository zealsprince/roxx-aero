// Themes to preview a visual in, as rox's palette lines would carry them.

import type { PaletteLine } from "../src/wire.ts";
import { DEFAULT_PALETTE } from "../src/rox.ts";

export const PALETTES: Record<string, PaletteLine> = {
  dark: { ...DEFAULT_PALETTE, stage: "#121212" },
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
