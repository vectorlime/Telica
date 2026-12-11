// Background of the theme: a glowing wireframe corridor, a floor and a ceiling grid running toward the horizon
// with an open band between them, slowly gliding toward the viewer.
import { reducedMotion, type MakeBackdrop } from "../kit";

/** One heartbeat of an ECG trace over u ∈ [0, 1): 0 is the baseline, -1 the top of the main spike. */
const BEAT: [number, number][] = [
  [0, 0], [0.1, 0], [0.13, -0.1], [0.17, -0.12], [0.2, 0], [0.28, 0], [0.31, 0.15], [0.35, -1], [0.39, 0.3],
  [0.42, 0], [0.5, 0], [0.56, -0.2], [0.62, -0.25], [0.68, 0], [1, 0],
];
function ecg(u: number): number {
  for (let i = 1; i < BEAT.length; i++) {
    const [u1, v1] = BEAT[i];
    if (u <= u1) {
      const [u0, v0] = BEAT[i - 1];
      return v0 + ((v1 - v0) * (u - u0)) / (u1 - u0);
    }
  }
  return 0;
}

export const backdrop: MakeBackdrop = ({ g, glow }) => {
  return ({ width, height, t, look }) => {
    const horizon = height * 0.5;
    // the background keeps its own green: the map is drawn in other colours to stand apart from it
    const green = look.branch.success;
    // open space in the middle: the floor and the ceiling stop short of the horizon, leaving an empty band
    const half = height * 0.09;
    const full = height - horizon;
    const depth = full - half;
    const rows = 14;
    const offset = reducedMotion() ? 0 : (t * 0.12) % 1;
    const vx = width / 2;
    // the same grid twice: the floor goes down from its edge, the ceiling goes up (mirror)
    for (const dir of [1, -1]) {
      const edge = horizon + dir * half;
      for (let i = 0; i < rows; i++) {
        const z = (i + offset) / rows;
        const y = edge + dir * depth * z * z;
        g.moveTo(0, y).lineTo(width, y);
      }
      // the lines still run toward the vanishing point at the centre, cut where the open band begins
      // spacing at the edge and at the screen's border; enough lines that the cells reach the sides at the edge too
      const far = width * 0.085;
      const near = width * 0.02 + (far - width * 0.02) * (half / full);
      const n = Math.ceil(width / 2 / near);
      for (let i = -n; i <= n; i++) {
        g.moveTo(vx + i * near, edge).lineTo(vx + i * far, horizon + dir * full);
      }
      // the edge of the grid: a thin bright line with a soft halo
      g.moveTo(0, edge).lineTo(width, edge);
      glow.rect(0, edge - 3, width, 6).fill({ color: green, alpha: 0.12 });
    }
    g.stroke({ width: 1, color: green, alpha: 0.2 });
    // in the open band: an ECG trace swept across like on a monitor, fading behind its bright head
    const amp = half * 0.7;
    const beatW = Math.max(160, width / 7);
    const at = (x: number) => horizon + amp * ecg((x % beatW) / beatW);
    const step = 3;
    if (reducedMotion()) {
      g.moveTo(0, at(0));
      for (let x = step; x <= width; x += step) g.lineTo(x, at(x));
      g.stroke({ width: 1.2, color: green, alpha: 0.3 });
      return;
    }
    const head = ((t * width) / 6) % width; // one sweep in 6 s
    const trail = width * 0.6;
    const buckets = 12; // the trail in bands of falling brightness, one stroke each
    for (let b = 0; b < buckets; b++) {
      const d0 = (trail * b) / buckets;
      const d1 = (trail * (b + 1)) / buckets;
      let first = true;
      for (let d = d0; d <= d1; d += step) {
        const x = head - d;
        if (x < 0) break; // the trace starts afresh at the left edge, as a monitor sweep does
        if (first) g.moveTo(x, at(x));
        else g.lineTo(x, at(x));
        first = false;
      }
      if (!first) g.stroke({ width: 1.5, color: green, alpha: 0.75 * (1 - b / buckets) });
    }
    glow.circle(head, at(head), 5).fill({ color: green, alpha: 0.5 });
  };
};
