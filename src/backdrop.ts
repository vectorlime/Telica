// Screen-space background behind everything. Each theme draws its own: src/themes/<id>/backdrop.ts.
import { BlurFilter, Container, Graphics } from "pixi.js";
import { theme } from "./theme";
import type { DrawBackdrop, MakeBackdrop } from "./themes/kit";

export class Backdrop {
  readonly root = new Container();
  private g = new Graphics();
  /** soft halos (blurred, additive) */
  private glowG = new Graphics();
  /** text-based backgrounds (falling code) */
  private layer = new Container();
  private make: MakeBackdrop | null = null;
  private frame: DrawBackdrop | null = null;

  constructor() {
    const glow = new Container();
    glow.addChild(this.glowG);
    glow.filters = [new BlurFilter({ strength: 6, quality: 2 })];
    glow.blendMode = "add";
    this.root.addChild(this.g, glow, this.layer);
  }

  /** `cam` — how far the view is panned, for parallax (far layers move less than near ones). */
  draw(width: number, height: number, t: number, dt: number, cam = { x: 0, y: 0 }) {
    let frame = this.frame;
    if (!frame || this.make !== theme.backdrop) {
      for (const c of this.layer.removeChildren()) c.destroy();
      this.make = theme.backdrop;
      frame = this.frame = theme.backdrop({ g: this.g, glow: this.glowG, layer: this.layer });
    }
    this.g.clear();
    this.glowG.clear();
    frame({ width, height, t, dt, cam, look: theme });
  }
}
