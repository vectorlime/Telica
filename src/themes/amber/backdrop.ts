// Background of the theme: an amber phosphor screen: a faint dot raster and a soft bright band sweeping down now and then.
import { reducedMotion, type MakeBackdrop } from "../kit";

export const backdrop: MakeBackdrop = ({ g }) => {
  return ({ width, height, t, look }) => {
    const col = look.base.goal;
    for (let x = 0; x < width; x += 80) g.moveTo(x, 0).lineTo(x, height);
    for (let y = 0; y < height; y += 80) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1, color: col, alpha: 0.03 });
    if (reducedMotion()) return;
    // one slow pass every ~16 s, then a pause
    const k = (t / 16) % 1;
    if (k > 0.6) return;
    const band = height * 0.18;
    const y0 = (k / 0.6) * (height + band) - band;
    const steps = 12;
    for (let i = 0; i < steps; i++) {
      const a = Math.sin((Math.PI * (i + 0.5)) / steps);
      g.rect(0, y0 + (band * i) / steps, width, band / steps + 1).fill({ color: col, alpha: 0.025 * a });
    }
  };
};
