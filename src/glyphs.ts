// A small monospace bitmap font for the 0/1 packets and the code rain: drawing hundreds of these
// as normal Text every frame would be far too slow, bitmap glyphs are just sprites.
import { BitmapFont, BitmapText } from "pixi.js";

export const GLYPH_FONT = "telicaGlyph";
export const RAIN_CHARS = "0123456789ABCDEF<>/{}[]()=;:+-*#$%&|~";

let installed = false;
export function installGlyphs() {
  if (installed) return;
  installed = true;
  BitmapFont.install({
    name: GLYPH_FONT,
    style: { fontFamily: 'Menlo, "SF Mono", monospace', fontSize: 32, fill: 0xffffff },
    chars: RAIN_CHARS + " ",
    resolution: 2,
  });
}

export function glyph(text = "0", size = 12): BitmapText {
  installGlyphs();
  const g = new BitmapText({ text, style: { fontFamily: GLYPH_FONT, fontSize: size } });
  g.anchor.set(0.5);
  return g;
}
