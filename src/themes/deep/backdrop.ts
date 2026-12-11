// Background of the theme: under water: darker toward the bottom, slanted light rays from above, slow bubbles and plankton.
import { lerpColor } from "../../color";
import { makeStars, rand, reducedMotion, wrap, type MakeBackdrop } from "../kit";

interface Fish {
  /** start position as fractions of the screen */
  x: number;
  y: number;
  /** px per second */
  speed: number;
  /** 1 swims right, -1 left */
  dir: number;
  /** body half-length in px */
  size: number;
  phase: number;
  /** 0.4 far … 1 near: nearer fish are bigger, brighter and shift more when the view moves */
  depth: number;
}

/** A few small schools (fish keep the leader's speed and heading) and a couple of loners. */
function makeFish(): Fish[] {
  const fish: Fish[] = [];
  for (let k = 0; k < 6; k++) {
    const depth = k < 2 ? 0.4 : k < 4 ? 0.7 : 1;
    const lead = { x: Math.random(), y: rand(0.15, 0.85), speed: rand(10, 22) * depth, dir: Math.random() < 0.5 ? -1 : 1, depth };
    const count = k === 5 ? 1 : Math.floor(rand(3, 7));
    for (let i = 0; i < count; i++) {
      fish.push({
        ...lead,
        x: lead.x + rand(-0.04, 0.04),
        y: lead.y + rand(-0.04, 0.04),
        size: rand(3, 5) * (0.6 + 0.6 * depth),
        phase: rand(0, Math.PI * 2),
      });
    }
  }
  return fish;
}

export const backdrop: MakeBackdrop = ({ g, glow }) => {
  const stars = makeStars(200);
  const fish = makeFish();
  return ({ width, height, t, cam, look }) => {
    const calm = reducedMotion();
    const time = calm ? 0 : t;
    const bands = 20;
    for (let i = 0; i < bands; i++) {
      const k = i / (bands - 1);
      g.rect(0, (height / bands) * i, width, height / bands + 1).fill({ color: lerpColor(0x0b3a4a, look.bg, Math.sqrt(k)), alpha: 0.5 });
    }
    // light rays: wide pale wedges from the surface that sway very slowly
    for (let i = 0; i < 4; i++) {
      const x = width * (0.15 + i * 0.24) + Math.sin(time * 0.05 + i * 1.9) * 40 + cam.x * 0.03;
      const top = width * 0.03;
      const spread = width * 0.09;
      const skew = height * 0.25;
      g.poly([x - top, 0, x + top, 0, x + skew + spread, height * 0.85, x + skew - spread, height * 0.85]);
      g.fill({ color: 0x9fe8ff, alpha: 0.018 });
    }
    // bubbles rise and wobble; plankton drifts and glows faintly
    stars.slice(0, 50).forEach((s) => {
      const y = wrap(s.y * height - time * 14 * s.speed + cam.y * 0.08 * s.depth, height);
      const x = wrap(s.x * width + Math.sin(time * s.speed + s.phase) * 6 + cam.x * 0.08 * s.depth, width);
      g.circle(x, y, 1 + s.size * 2).stroke({ width: 1, color: 0xbfefff, alpha: 0.12 + 0.08 * s.depth });
    });
    stars.slice(50, 200).forEach((s) => {
      const x = wrap(s.x * width + Math.sin(time * 0.1 * s.speed + s.phase) * 20 + cam.x * 0.1 * s.depth, width);
      const y = wrap(s.y * height + Math.cos(time * 0.08 * s.speed + s.phase) * 14 + cam.y * 0.1 * s.depth, height);
      const tw = calm ? 0.5 : 0.5 + 0.5 * Math.sin(time * s.speed + s.phase);
      g.circle(x, y, s.size * 0.8).fill({ color: look.base.proton, alpha: 0.12 + 0.2 * tw });
      if (s.depth === 1) glow.circle(x, y, 3).fill({ color: look.base.proton, alpha: 0.18 * tw });
    });
    // small fish: dim silhouettes drifting sideways with a slow bob and a wagging tail
    const margin = 40;
    for (const f of fish) {
      const x = wrap(f.x * width + f.dir * time * f.speed + cam.x * 0.1 * f.depth, width + margin * 2) - margin;
      const y = f.y * height + Math.sin(time * 0.5 + f.phase) * 6 + cam.y * 0.1 * f.depth;
      const r = f.size;
      const wag = calm ? 0 : Math.sin(time * 5 + f.phase) * r * 0.25;
      const tail = x - f.dir * r * 0.85;
      g.ellipse(x, y, r, r * 0.42);
      g.poly([tail, y, tail - f.dir * r * 0.75, y - r * 0.45 + wag, tail - f.dir * r * 0.75, y + r * 0.45 + wag]);
      g.fill({ color: lerpColor(look.bg, look.base.neutron, 0.45 + 0.35 * f.depth), alpha: 0.3 + 0.3 * f.depth });
    }
  };
};
