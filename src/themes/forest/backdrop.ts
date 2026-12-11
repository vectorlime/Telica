// Background of the theme: mist, spruce silhouettes along the bottom and slowly pulsing fireflies.
import { lerpColor } from "../../color";
import { rand, reducedMotion, wrap, type MakeBackdrop } from "../kit";

interface Firefly {
  x: number;
  y: number;
  phase: number;
  speed: number;
  /** wander radius in px */
  roam: number;
}

/** Tree tops along the bottom edge: x and height as fractions, two layers (far, near). */
function makeTrees(count: number): { x: number; h: number }[] {
  return Array.from({ length: count }, (_, i) => ({ x: (i + rand(-0.3, 0.3)) / count, h: rand(0.5, 1) }));
}

export const backdrop: MakeBackdrop = ({ g, glow }) => {
  const fireflies: Firefly[] = Array.from({ length: 36 }, () => ({
    x: Math.random(),
    y: rand(0.35, 1),
    phase: rand(0, Math.PI * 2),
    speed: rand(0.15, 0.45),
    roam: rand(20, 60),
  }));
  const farTrees = makeTrees(46);
  const nearTrees = makeTrees(28);
  return ({ width, height, t, cam, look }) => {
    const calm = reducedMotion();
    const big = Math.max(width, height);
    const time = calm ? 0 : t;

    // mist: wide greenish clouds drifting very slowly
    const mists: [number, number, number, number][] = [
      [0.25, 0.3, 0.4, 0x1f4a33],
      [0.8, 0.55, 0.35, 0x24503f],
      [0.5, 0.85, 0.45, 0x2b5a3a],
    ];
    mists.forEach(([cx, cy, cr, col], i) => {
      const x = cx * width + Math.sin(time * 0.01 + i * 2) * 60 + cam.x * 0.03;
      const y = cy * height + Math.cos(time * 0.008 + i) * 20 + cam.y * 0.03;
      const r = cr * big;
      for (let k = 4; k >= 1; k--) g.circle(x, y, r * (k / 4)).fill({ color: col, alpha: 0.012 });
    });

    // spruce silhouettes along the bottom: a far hazy layer and a near dark one, slight parallax
    const layer = (trees: { x: number; h: number }[], maxH: number, col: number, alpha: number, par: number) => {
      const shift = wrap(cam.x * par, width);
      for (const tr of trees) {
        const h = tr.h * maxH;
        const w = h * 0.34;
        const x = wrap(tr.x * width + shift, width + w * 2) - w;
        const base = height + 4;
        // three stacked tiers make a spruce
        for (let k = 0; k < 3; k++) {
          const top = base - h + (h * k) / 4;
          const bot = base - h + (h * (k + 1.6)) / 4;
          const half = (w / 2) * (0.55 + k * 0.25);
          g.poly([x, top, x + half, bot, x - half, bot]);
        }
        g.rect(x - w * 0.05, base - h * 0.3, w * 0.1, h * 0.3);
      }
      g.fill({ color: col, alpha });
    };
    layer(farTrees, height * 0.16, lerpColor(look.bg, 0x2b5a3a, 0.35), 0.55, 0.02);
    layer(nearTrees, height * 0.22, lerpColor(look.bg, 0x000000, 0.5), 0.85, 0.05);

    // fireflies: wander on slow loops and pulse softly
    for (const f of fireflies) {
      const x = wrap(f.x * width + Math.sin(time * f.speed + f.phase) * f.roam + cam.x * 0.06, width);
      const y = wrap(f.y * height + Math.cos(time * f.speed * 0.8 + f.phase * 1.3) * f.roam * 0.6 + cam.y * 0.06, height);
      const pulse = calm ? 0.6 : Math.max(0, Math.sin(time * f.speed * 3 + f.phase));
      g.circle(x, y, 1.1).fill({ color: 0xeaf5a0, alpha: 0.15 + 0.4 * pulse });
      glow.circle(x, y, 4).fill({ color: 0xc8e86a, alpha: 0.25 * pulse });
    }
  };
};
