// Background of the theme: falling columns of code characters over a faint oscilloscope grid.
import type { BitmapText } from "pixi.js";
import { RAIN_CHARS, glyph } from "../../glyphs";
import { lerpColor } from "../../color";
import { rand, type MakeBackdrop } from "../kit";

interface Drop {
  col: number;
  y: number;
  speed: number;
  len: number;
  text: BitmapText;
  head: BitmapText;
  nextSwap: number;
}

const pick = () => RAIN_CHARS[Math.floor(Math.random() * RAIN_CHARS.length)];

export const backdrop: MakeBackdrop = ({ g, layer }) => {
  const drops: Drop[] = [];
  return ({ width, height, t, dt, look }) => {
    const step = 22;
    const cols = Math.ceil(width / step);
    // roughly one drop per three columns, created lazily
    while (drops.length < Math.ceil(cols / 3)) {
      const text = glyph("", 14);
      text.anchor.set(0.5, 1);
      const head = glyph("", 14);
      layer.addChild(text, head);
      drops.push({ col: 0, y: 0, speed: 0, len: 0, text, head, nextSwap: 0 });
    }
    const green = look.base.proton;
    for (const d of drops) {
      if (d.len === 0 || d.y - d.len * 16 > height) {
        const first = d.len === 0;
        d.col = Math.floor(Math.random() * cols);
        d.len = Math.floor(rand(6, 20));
        d.speed = rand(40, 130);
        // the first time spread drops over the whole screen, later start above it
        d.y = first ? rand(0, height) : rand(-200, 0);
        d.text.text = Array.from({ length: d.len }, pick).join("\n");
        d.nextSwap = t;
      }
      d.y += d.speed * dt;
      if (t > d.nextSwap) {
        // a character or two flips now and then
        const chars = d.text.text.split("\n");
        chars[Math.floor(Math.random() * chars.length)] = pick();
        d.text.text = chars.join("\n");
        d.head.text = pick();
        d.nextSwap = t + rand(0.08, 0.25);
      }
      const x = d.col * step + step / 2;
      d.text.position.set(x, d.y - 8);
      d.text.tint = green;
      d.text.alpha = 0.16;
      d.head.position.set(x, d.y);
      d.head.tint = lerpColor(green, 0xffffff, 0.6);
      d.head.alpha = 0.45;
    }
    // faint grid like an oscilloscope screen
    for (let x = 0; x < width; x += 80) g.moveTo(x, 0).lineTo(x, height);
    for (let y = 0; y < height; y += 80) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1, color: green, alpha: 0.035 });
  };
};
