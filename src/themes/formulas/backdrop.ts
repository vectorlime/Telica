// Background of the theme: formulas of algebra, calculus and physics flying out of the depth toward the viewer,
// turning slightly as they pass, over faint perspective lines; now and then a stream of symbols spirals into a
// glowing point, as if being downloaded. Everything fades out before it gets close enough to cover the map.
import { Text } from "pixi.js";
import { rand, reducedMotion, type MakeBackdrop } from "../kit";

const FORMULAS = [
  "E = mc²",
  "F = ma",
  "a² + b² = c²",
  "e^(iπ) + 1 = 0",
  "x = (−b ± √(b² − 4ac)) / 2a",
  "∇ · E = ρ / ε₀",
  "∇ × B = μ₀J + μ₀ε₀ ∂E/∂t",
  "iħ ∂ψ/∂t = Ĥψ",
  "Δx · Δp ≥ ħ/2",
  "F = G m₁m₂ / r²",
  "pV = nRT",
  "S = k ln W",
  "∫ₐᵇ f(x) dx = F(b) − F(a)",
  "Σ 1/n² = π²/6",
  "sin²α + cos²α = 1",
  "(a + b)² = a² + 2ab + b²",
  "E = hν",
  "λ = h / p",
  "v = v₀ + at",
  "U = IR",
  "dS ≥ 0",
  "f′(x) = lim (f(x + h) − f(x)) / h",
  "log(ab) = log a + log b",
  "Eₖ = mv² / 2",
  "ω = 2π / T",
  "c = 1 / √(μ₀ε₀)",
  "∮ B · dl = μ₀I",
];
/** Short pieces pulled into the sink. */
const BITS = ["∂", "∑", "π", "ψ", "∫", "λ", "∞", "√", "ħ", "Δ", "∇", "μ₀", "e^x", "dx", "x²", "0x3F", "101", "Ω", "φ", "≈"];
const FONT = '"STIX Two Text", "Times New Roman", Georgia, serif';

/** Depth range in world units: formulas appear at Z_FAR and fade out well before Z_NEAR. */
const Z_FAR = 9;
const Z_NEAR = 0.8;
/** px of text size at depth 1 */
const SIZE = 30;

interface Flyer {
  text: Text;
  x: number;
  y: number;
  z: number;
  phase: number;
  /** how far it turns side to side, radians */
  turn: number;
  hue: "proton" | "outcome" | "goal" | "text";
}

interface Bit {
  text: Text;
  /** start: angle and distance from the sink (fraction of the screen) */
  angle: number;
  dist: number;
  /** when it starts flying within the burst, s */
  delay: number;
}

const HUES: Flyer["hue"][] = ["proton", "proton", "outcome", "goal", "text", "text"];

function place(f: Flyer, z: number) {
  // keep away from the very centre, where the map is
  let x = rand(-1.8, 1.8);
  let y = rand(-1.1, 1.1);
  if (Math.abs(x) < 0.35 && Math.abs(y) < 0.25) x += x < 0 ? -0.4 : 0.4;
  f.x = x;
  f.y = y;
  f.z = z;
}

export const backdrop: MakeBackdrop = ({ g, glow, layer }) => {
  const make = (s: string, size: number) => {
    const text = new Text({ text: s, style: { fontFamily: FONT, fontStyle: "italic", fontSize: size, fill: 0xffffff }, resolution: 2 });
    text.anchor.set(0.5);
    layer.addChild(text);
    return text;
  };
  const flyers: Flyer[] = FORMULAS.map((s) => {
    const f: Flyer = { text: make(s, SIZE), x: 0, y: 0, z: 0, phase: rand(0, Math.PI * 2), turn: rand(0.3, 0.9), hue: HUES[Math.floor(Math.random() * HUES.length)] };
    place(f, rand(Z_NEAR + 1, Z_FAR));
    return f;
  });
  const bits: Bit[] = Array.from({ length: 28 }, (_, i) => ({ text: make(BITS[i % BITS.length], 18), angle: 0, dist: 0, delay: 0 }));
  let burstAt = rand(6, 12);
  /** the bits of the coming burst still need their start positions */
  let armed = true;
  const BURST = 5;

  return ({ width, height, t, dt, cam, look }) => {
    const calm = reducedMotion();
    const time = calm ? 0 : t;
    const cx = width / 2 + cam.x * 0.03;
    const cy = height / 2 + cam.y * 0.03;
    const focal = Math.min(width, height) * 0.55;
    const swirl = time * 0.015;
    const cos = Math.cos(swirl);
    const sin = Math.sin(swirl);

    // faint perspective lines running into the depth, turning with the field
    for (let i = 0; i < 16; i++) {
      const a = swirl + (i / 16) * Math.PI * 2;
      const r = Math.hypot(width, height);
      g.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30).lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.stroke({ width: 1, color: look.base.proton, alpha: 0.03 });
    glow.circle(cx, cy, 40).fill({ color: look.base.outcome, alpha: 0.05 });

    // formulas flying toward the viewer
    for (const f of flyers) {
      if (!calm) f.z -= 0.32 * dt;
      if (f.z < Z_NEAR) place(f, Z_FAR + rand(0, 1.5));
      const x = f.x * cos - f.y * sin;
      const y = f.x * sin + f.y * cos;
      const s = Math.min(1.5, 1 / f.z);
      const fadeIn = Math.min(1, (Z_FAR - f.z) / 2.5);
      const fadeOut = Math.min(1, Math.max(0, (f.z - Z_NEAR) / 1.8));
      const yaw = f.turn * Math.sin(time * 0.12 + f.phase);
      f.text.position.set(cx + (x / f.z) * focal, cy + (y / f.z) * focal);
      f.text.scale.set(s * Math.cos(yaw), s);
      f.text.rotation = 0.15 * Math.sin(time * 0.07 + f.phase);
      f.text.tint = f.hue === "text" ? look.text : look.base[f.hue];
      f.text.alpha = 0.3 * fadeIn * fadeOut;
    }

    // the sink: a small ring that glows up while a stream of symbols is pulled into it
    const sx = width * 0.86;
    const sy = height * 0.8;
    let k = calm ? -1 : t - burstAt;
    if (k > BURST + 2) {
      burstAt = t + rand(20, 35);
      armed = true;
      k = -1;
    }
    if (k >= 0 && armed) {
      armed = false;
      for (const b of bits) {
        b.angle = rand(0, Math.PI * 2);
        b.dist = rand(0.25, 0.45);
        b.delay = rand(0, BURST - 1.5);
      }
    }
    const active = k >= 0 && k < BURST + 2;
    const pulse = active ? Math.sin((Math.PI * Math.min(k, BURST + 2)) / (BURST + 2)) : 0;
    g.circle(sx, sy, 9).stroke({ width: 1, color: look.base.proton, alpha: 0.12 + 0.3 * pulse });
    glow.circle(sx, sy, 10 + 6 * pulse).fill({ color: look.base.proton, alpha: 0.06 + 0.25 * pulse });
    const big = Math.max(width, height);
    for (const b of bits) {
      const p = active ? (k - b.delay) / 1.5 : -1;
      if (p < 0 || p > 1) {
        b.text.visible = false;
        continue;
      }
      // spiral in, shrinking; fades in at the start and vanishes into the sink
      const r = b.dist * big * (1 - p) ** 2;
      const a = b.angle + p * 3;
      b.text.visible = true;
      b.text.position.set(sx + Math.cos(a) * r, sy + Math.sin(a) * r * 0.7);
      b.text.scale.set(0.3 + 0.9 * (1 - p));
      b.text.tint = look.base.proton;
      b.text.alpha = 0.45 * Math.min(1, p * 5) * (1 - p);
    }
  };
};
