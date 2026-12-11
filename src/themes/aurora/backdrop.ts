// Background of the theme: a polar sky: slow aurora curtains up top, faint dipole field lines and charges bouncing along them.
import { lerpColor } from "../../color";
import { makeStars, reducedMotion, wrap, type MakeBackdrop } from "../kit";

export const backdrop: MakeBackdrop = ({ g, glow }) => {
  const stars = makeStars(196);
  return ({ width, height, t, cam, look }) => {
    const calm = reducedMotion();
    const time = calm ? 0 : t;
    const big = Math.max(width, height);

    // a few dim stars, barely drifting
    for (const s of stars.slice(0, 160)) {
      const x = wrap(s.x * width + cam.x * 0.05 * s.depth, width);
      const y = wrap(s.y * height + cam.y * 0.05 * s.depth, height);
      const tw = calm ? 0.5 : 0.5 + 0.5 * Math.sin(time * s.speed + s.phase);
      g.circle(x, y, s.size * 0.8).fill({ color: s.tint, alpha: (0.12 + 0.18 * tw) * (0.4 + 0.5 * s.depth) });
    }

    // magnetic field of a dipole with a vertical axis: r = L·sin²θ, mirrored left and right
    const cx = width * 0.5 + cam.x * 0.03;
    const cy = height * 0.58 + cam.y * 0.03;
    const breathe = 1 + 0.02 * Math.sin(time * 0.1);
    const shells = [0.1, 0.17, 0.26, 0.37, 0.5, 0.66, 0.85].map((k) => k * big * breathe);
    const point = (L: number, th: number, side: number) => {
      const r = L * Math.sin(th) ** 2;
      return [cx + side * r * Math.sin(th), cy - r * Math.cos(th)] as const;
    };
    for (const L of shells) {
      for (const side of [-1, 1]) {
        for (let i = 0; i <= 48; i++) {
          const [x, y] = point(L, 0.08 + ((Math.PI - 0.16) * i) / 48, side);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
      }
    }
    g.stroke({ width: 1, color: look.base.proton, alpha: 0.045 });

    // charges trapped on the field lines, bouncing slowly between the poles
    stars.slice(160, 196).forEach((s, i) => {
      const L = shells[i % shells.length];
      const side = i % 2 === 0 ? -1 : 1;
      const th = Math.PI / 2 + 0.95 * Math.sin(time * 0.12 * s.speed + s.phase);
      const [x, y] = point(L, th, side);
      const col = i % 3 === 0 ? look.base.electron : look.base.proton;
      g.circle(x, y, 1.1).fill({ color: col, alpha: 0.35 });
      glow.circle(x, y, 3.5).fill({ color: col, alpha: 0.18 });
    });

    // aurora: three curtains of vertical rays hanging from a wavy lower edge, green below, violet on top
    const curtains: [number, number, number, number, number][] = [
      // base y, height, colour of the edge, colour of the top, seed
      [0.3, 0.2, 0x3cf0a0, 0x7a5cff, 0.7],
      [0.22, 0.16, 0x4fe8c8, 0x5a7cff, 2.3],
      [0.36, 0.13, 0x8cff9a, 0xb06cff, 4.1],
    ];
    const step = 3;
    const segs = 6;
    curtains.forEach(([base, tall, edge, top, seed], ci) => {
      const shift = cam.x * (0.02 + ci * 0.01);
      const rays: { x: number; y: number; h: number }[] = [];
      for (let x = 0; x <= width; x += step) {
        const u = (x - shift) / width;
        const y =
          height * (base + 0.05 * Math.sin(u * 3 + seed + time * 0.05) + 0.02 * Math.sin(u * 9 + seed * 2 - time * 0.08));
        // brightness along the curtain: patches that slowly come and go; the dim stretches only get lower,
        // never cut out, so the curtain runs across the whole screen without gaps
        const lit = Math.max(0, Math.sin(u * 4 + seed * 3 + time * 0.04) * 0.6 + Math.sin(u * 11 - time * 0.07 + seed) * 0.4);
        rays.push({ x, y, h: height * tall * (0.35 + 0.65 * lit) * (0.85 + 0.15 * Math.sin(u * 37 + seed + time * 0.3)) });
      }
      for (let k = 0; k < segs; k++) {
        for (const r of rays) {
          const y0 = r.y - (r.h * k) / segs;
          g.moveTo(r.x, y0).lineTo(r.x, y0 - r.h / segs);
        }
        // brightest at the lower edge, fading upward
        g.stroke({ width: step, color: lerpColor(edge, top, k / (segs - 1)), alpha: 0.05 * (1 - k / segs) ** 1.5 });
      }
      for (const r of rays) glow.moveTo(r.x, r.y).lineTo(r.x, r.y - r.h * 0.25);
      glow.stroke({ width: step, color: edge, alpha: 0.05 });
    });
  };
};
