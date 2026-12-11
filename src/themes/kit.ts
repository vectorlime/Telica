// Shared pieces for theme backgrounds: the drawing context, a frame's inputs and small helpers.
import type { Container, Graphics } from "pixi.js";
import type { Theme } from "./types";

/** Where a background draws. `g` and `glow` are cleared every frame; `layer` (for text) is emptied when the theme changes. */
export interface BackdropCtx {
  g: Graphics;
  /** soft halos: blurred and blended additively */
  glow: Graphics;
  layer: Container;
}

/** One frame: screen size, time in seconds, frame time, how far the view is panned (for parallax), the active theme. */
export interface Frame {
  width: number;
  height: number;
  t: number;
  dt: number;
  cam: { x: number; y: number };
  look: Theme;
}

export type DrawBackdrop = (frame: Frame) => void;
/** Called once when the theme is switched on; keeps its own state (stars, drops…) and returns the per-frame drawing. */
export type MakeBackdrop = (ctx: BackdropCtx) => DrawBackdrop;

export const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
export const wrap = (v: number, m: number) => ((v % m) + m) % m;
export const rand = (a: number, b: number) => a + Math.random() * (b - a);

export interface Star {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
  /** 0.25 far … 1 near: nearer stars are bigger, drift faster and shift more when the view moves */
  depth: number;
  tint: number;
  /** a bright star with a pulsing halo */
  sparkle: boolean;
}

/** Mostly white stars, some bluish, a few warm ones. */
const TINTS = [0xdfe6ff, 0xdfe6ff, 0xdfe6ff, 0xeef2ff, 0xbcd2ff, 0xa9c4ff, 0xfff0d2, 0xffd9c2];

function makeStar(): Star {
  const r = Math.random();
  const depth = r < 0.6 ? 0.25 : r < 0.9 ? 0.5 : 1;
  const size = depth === 0.25 ? rand(0.35, 0.7) : depth === 0.5 ? rand(0.6, 1.1) : rand(1.1, 1.9);
  return {
    x: Math.random(),
    y: Math.random(),
    size,
    phase: rand(0, Math.PI * 2),
    speed: rand(0.3, 1.4),
    depth,
    tint: TINTS[Math.floor(Math.random() * TINTS.length)],
    sparkle: depth === 1 && Math.random() < 0.15,
  };
}

/** Random points with size, depth and twinkle: stars, bubbles, plankton, trapped charges. */
export const makeStars = (count: number): Star[] => Array.from({ length: count }, makeStar);
