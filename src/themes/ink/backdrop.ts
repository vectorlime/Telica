// Background of the theme: ink wash: layered hills along the bottom, paler further away, drifting mist and a faint red sun.
import { reducedMotion, wrap, type MakeBackdrop } from "../kit";

export const backdrop: MakeBackdrop = ({ g }) => {
  return ({ width, height, t, cam, look }) => {
    const time = reducedMotion() ? 0 : t;
    const sunR = Math.min(width, height) * 0.07;
    g.circle(width * 0.8, height * 0.2, sunR).fill({ color: look.base.electron, alpha: 0.06 });
    // mist: pale clouds moving sideways very slowly
    for (let i = 0; i < 3; i++) {
      const x = wrap(width * (0.2 + i * 0.33) + time * 4 * (i + 1) + cam.x * 0.02, width * 1.4) - width * 0.2;
      const y = height * (0.35 + i * 0.12);
      g.ellipse(x, y, width * 0.22, height * 0.035).fill({ color: 0xffffff, alpha: 0.35 });
    }
    // three ridges: sums of sines, nearer ones darker, taller and with more parallax
    const ridges: [number, number, number, number][] = [
      [0.62, 0.05, 0.02, 1.3],
      [0.72, 0.09, 0.04, 2.1],
      [0.84, 0.14, 0.06, 3.4],
    ];
    ridges.forEach(([base, ink, par, seed]) => {
      const pts: number[] = [];
      const shift = cam.x * par;
      for (let x = -20; x <= width + 20; x += 20) {
        const u = (x - shift) / width;
        const y = height * (base - 0.06 * Math.sin(u * 5 + seed) - 0.035 * Math.sin(u * 11 + seed * 2) - 0.015 * Math.sin(u * 23 + seed));
        pts.push(x, y);
      }
      pts.push(width + 20, height, -20, height);
      g.poly(pts).fill({ color: look.text, alpha: ink });
    });
  };
};
