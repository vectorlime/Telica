// The shape of a theme. Every theme lives in its own folder: src/themes/<id>/ (theme.ts, backdrop.ts, style.css).
import type { Branch, CoreParticle } from "../types";
import type { ThemeId } from "./index";
import type { MakeBackdrop } from "./kit";

/** Everything that changes the look. The logic (charges, poles, layout) is the same in every theme. */
export interface Theme {
  id: ThemeId;
  name: string;
  bg: number;
  /** fill inside particles */
  body: number;
  base: Record<CoreParticle, number>;
  branch: Record<Branch, number>;
  done: number;
  faded: number;
  /** electron colour while the problem is small (it heats up to base.electron as it grows) */
  electronLow: number;
  text: number;
  textDim: number;
  font: string;
  /** particles: glowing orbs, terminal windows or nature figures (sun, burr, leaf, stone) */
  shape: "orb" | "window" | "nature";
  /** links: soft curves or right-angle circuit traces */
  link: "curve" | "circuit";
  /** a sphere: rotating dashed ellipse or a network-segment frame */
  sphere: "ellipse" | "frame";
  /** charges running along links: light dots or 0/1 packets */
  glyphs: boolean;
  /** with glyphs: the packets are blinking block cursors instead of 0/1 digits */
  cursors?: boolean;
  /** charges running along links drawn as little walking ants (wins over glyphs) */
  ants: boolean;
  /** charges running along links drawn as little crabs scuttling sideways (wins over glyphs) */
  crabs: boolean;
  /** draws the screen-space background behind everything */
  backdrop: MakeBackdrop;
  /** strength of the blurred glow */
  glow: number;
  /** a light background: glow and particles are blended normally (additive light is invisible on it) */
  light: boolean;
  /** selection rings and the selected link: white on dark themes, ink on light ones */
  mark: number;
  /** the blinking frame of an element that asks for attention (a solution aimed at nothing): orange */
  warn: number;
  /** tile corner radius on the home screen */
  corner: number;
  /** frame of an element's avatar picture on the map */
  avatar: "circle" | "rounded" | "square" | "hex" | "diamond";
}

export const SANS = "Inter, -apple-system, system-ui, sans-serif";
export const MONO = '"SF Mono", Menlo, "JetBrains Mono", Consolas, monospace';
export const SERIF = '"PT Serif", Georgia, "Times New Roman", serif';
