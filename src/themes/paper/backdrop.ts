// Background of the theme: ruled notebook paper: faint lines and a margin, shifting a little with the view.
import { lerpColor } from "../../color";
import { wrap, type MakeBackdrop } from "../kit";

export const backdrop: MakeBackdrop = ({ g }) => {
  return ({ width, height, cam, look }) => {
    const step = 32;
    const oy = wrap(cam.y * 0.3, step);
    for (let y = oy; y < height; y += step) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1, color: lerpColor(look.bg, look.base.proton, 0.5), alpha: 0.18 });
    const mx = 72 + cam.x * 0.3;
    if (mx > 0 && mx < width) g.moveTo(mx, 0).lineTo(mx, height).stroke({ width: 1, color: look.base.electron, alpha: 0.12 });
  };
};
