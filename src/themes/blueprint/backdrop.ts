// Background of the theme: a drafting grid: thin minor lines and stronger major ones every fifth.
import { wrap, type MakeBackdrop } from "../kit";

export const backdrop: MakeBackdrop = ({ g }) => {
  return ({ width, height, cam, look }) => {
    const step = 24;
    const major = step * 5;
    const ox = wrap(cam.x * 0.3, major);
    const oy = wrap(cam.y * 0.3, major);
    const line = look.text;
    for (let x = ox - major; x < width; x += step) g.moveTo(x, 0).lineTo(x, height);
    for (let y = oy - major; y < height; y += step) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1, color: line, alpha: 0.035 });
    for (let x = ox - major; x < width; x += major) g.moveTo(x, 0).lineTo(x, height);
    for (let y = oy - major; y < height; y += major) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1, color: line, alpha: 0.08 });
  };
};
