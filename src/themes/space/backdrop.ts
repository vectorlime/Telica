// Background of the theme: stars on three depths with parallax, slowly breathing nebulae and a rare faint shooting star.
import { makeStars, rand, reducedMotion, wrap, type MakeBackdrop } from "../kit";

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  age: number;
  life: number;
}

export const backdrop: MakeBackdrop = ({ g, glow }) => {
  const stars = makeStars(320);
  let meteors: Meteor[] = [];
  let nextMeteor = 2;
  return ({ width, height, t, dt, cam }) => {
    const calm = reducedMotion();
    const big = Math.max(width, height);

    // nebulae: soft clouds that slowly drift and breathe (farthest layer)
    const clouds: [number, number, number, number][] = [
      [0.78, 0.22, 0.36, 0x3a2a7a],
      [0.18, 0.84, 0.3, 0x1d4f7a],
      [0.5, 0.5, 0.22, 0x5a2a6a],
    ];
    clouds.forEach(([cx, cy, cr, col], i) => {
      const x = cx * width + Math.sin(t * 0.013 + i * 2) * 40 + cam.x * 0.04;
      const y = cy * height + Math.cos(t * 0.011 + i) * 30 + cam.y * 0.04;
      const r = cr * big * (1 + 0.06 * Math.sin(t * 0.07 + i * 1.7));
      for (let k = 4; k >= 1; k--) g.circle(x, y, r * (k / 4)).fill({ color: col, alpha: 0.01 });
    });

    // stars on three depths: drift and parallax grow with nearness
    for (const s of stars) {
      const drift = calm ? 0 : t * 0.004 * s.depth * s.speed;
      const x = wrap((s.x + drift) * width + cam.x * 0.12 * s.depth, width);
      const y = wrap(s.y * height + cam.y * 0.12 * s.depth, height);
      const tw = 0.5 + 0.5 * Math.sin(t * s.speed * (s.sparkle ? 1.6 : 1) + s.phase);
      const a = (0.3 + 0.3 * tw) * (0.35 + 0.4 * s.depth);
      g.circle(x, y, s.size).fill({ color: s.tint, alpha: a });
      if (s.depth === 1) glow.circle(x, y, s.size * 2.2).fill({ color: s.tint, alpha: 0.12 * tw });
      if (s.sparkle) {
        // a soft halo that swells with the twinkle — no rays
        glow.circle(x, y, s.size * (2.5 + 1.2 * tw)).fill({ color: s.tint, alpha: 0.1 + 0.15 * tw });
      }
    }

    if (calm) return;
    // a faint shooting star now and then (rare on purpose: the background must not steal attention)
    if (t > nextMeteor) {
      const n = 1;
      const dir = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < n; i++) {
        const ang = rand(0.35, 0.75); // radians below the horizon
        const speed = rand(650, 1100);
        meteors.push({
          x: rand(0.05, 0.95) * width + i * 40,
          y: rand(-0.05, 0.45) * height + i * 25,
          vx: Math.cos(ang) * speed * dir,
          vy: Math.sin(ang) * speed,
          len: rand(70, 150),
          age: 0,
          life: rand(0.6, 1.2),
        });
      }
      nextMeteor = t + rand(12, 30);
    }
    meteors = meteors.filter((m) => m.age < m.life);
    for (const m of meteors) {
      m.age += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      const fade = Math.sin(Math.PI * Math.min(1, m.age / m.life)); // in and out
      const v = Math.hypot(m.vx, m.vy) || 1;
      const ux = -m.vx / v;
      const uy = -m.vy / v;
      // tail: segments thinning and fading away from the head
      const segs = 14;
      for (let i = 0; i < segs; i++) {
        const k0 = i / segs;
        const k1 = (i + 1) / segs;
        g
          .moveTo(m.x + ux * m.len * k0, m.y + uy * m.len * k0)
          .lineTo(m.x + ux * m.len * k1, m.y + uy * m.len * k1)
          .stroke({ width: 1.4 * (1 - k0), color: 0xe8efff, alpha: fade * (1 - k0) * 0.35 });
      }
      g.circle(m.x, m.y, 1.2).fill({ color: 0xffffff, alpha: fade * 0.5 });
      glow.circle(m.x, m.y, 4).fill({ color: 0xbcd2ff, alpha: fade * 0.3 });
    }
  };
};
