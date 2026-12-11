// Background of the theme: a neon sun over a perspective grid running toward the viewer.
import { lerpColor } from "../../color";
import { makeStars, type MakeBackdrop } from "../kit";

export const backdrop: MakeBackdrop = ({ g }) => {
  const stars = makeStars(90);
  return ({ width, height, t, look }) => {
    const horizon = height * 0.62;
    // sky: deep violet fading to magenta at the horizon
    const bands = 28;
    for (let i = 0; i < bands; i++) {
      const y0 = (horizon / bands) * i;
      const k = i / (bands - 1);
      g.rect(0, y0, width, horizon / bands + 1).fill({ color: lerpColor(look.bg, 0x5a1a6e, k * k), alpha: 0.9 });
    }
    // a few stars high up
    for (const s of stars.slice(0, 90)) {
      const y = s.y * horizon * 0.7;
      const a = 0.2 + 0.4 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      g.circle(s.x * width, y, s.size * 0.8).fill({ color: 0xffe6ff, alpha: a });
    }
    // the sun: yellow → pink, cut by horizontal gaps that widen toward the bottom
    const R = Math.min(width, height) * 0.17;
    const sx = width * 0.5;
    const sy = horizon - R * 0.35;
    const slices = 40;
    for (let i = 0; i < slices; i++) {
      const y = sy - R + (2 * R * i) / slices;
      if (y > horizon) break;
      const k = i / slices;
      const gap = k > 0.5 && Math.floor((k - 0.5) * 18 + t * 0.6) % 3 === 0;
      if (gap) continue;
      const dy = y - sy;
      const half = Math.sqrt(Math.max(0, R * R - dy * dy));
      g.rect(sx - half, y, half * 2, (2 * R) / slices + 0.5).fill({ color: lerpColor(0xffd319, 0xff2a6d, k), alpha: 0.85 });
    }
    // floor
    g.rect(0, horizon, width, height - horizon).fill({ color: 0x0a0118, alpha: 0.95 });
    // perspective grid running toward us
    const pink = 0xff2a6d;
    const lines = 18;
    const offset = (t * 0.35) % 1;
    for (let i = 0; i < lines; i++) {
      const z = (i + offset) / lines;
      const y = horizon + (height - horizon) * z * z;
      g.moveTo(0, y).lineTo(width, y);
    }
    const vx = width / 2;
    // spacing at the horizon and at the bottom; enough lines that the cells reach the sides at the horizon too
    const top = width * 0.03;
    const bottom = width * 0.09;
    const n = Math.ceil(width / 2 / top);
    for (let i = -n; i <= n; i++) {
      g.moveTo(vx + i * top, horizon).lineTo(vx + i * bottom, height);
    }
    g.stroke({ width: 1.2, color: pink, alpha: 0.38 });
    g.moveTo(0, horizon).lineTo(width, horizon).stroke({ width: 2, color: 0xff7ad9, alpha: 0.7 });
  };
};
