// The vector icons of icons.ts on the map (Pixi canvas). Pixi's own SVG parser drops round line caps
// and `currentColor`, so each icon is rasterized once by the browser, white and large, and drawn as a
// sprite tinted with the colour it needs.
import { Sprite, Texture } from "pixi.js";
import { ICON } from "./icons";

/** Icons used on the map. */
const NAMES = ["check", "close", "hourglass", "nucleus", "keyboard", "database", "file", "clip", "play", "busy", "finish", "link", "warn"] as const;
export type MapIcon = (typeof NAMES)[number];

/** Pixels of the raster: enough for a crisp icon at the largest zoom. */
const PX = 96;
const textures = new Map<MapIcon, Texture>();

async function raster(svg: string): Promise<Texture> {
  // an SVG loaded as an image (not inline in the DOM) is not decoded at all without its namespace
  const white = svg
    .replace(/currentColor/g, "#ffffff")
    .replace('width="1em" height="1em"', `xmlns="http://www.w3.org/2000/svg" width="${PX}" height="${PX}"`);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(white)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PX;
  canvas.getContext("2d")!.drawImage(img, 0, 0, PX, PX);
  return Texture.from(canvas);
}

/** Rasterize every map icon; call once before the map is drawn. */
export async function loadMapIcons(): Promise<void> {
  await Promise.all(NAMES.map(async (n) => textures.set(n, await raster(ICON[n]))));
}

/** A sprite showing `name`, centred on its position. */
export function iconSprite(name: MapIcon): Sprite {
  const s = new Sprite(textures.get(name) ?? Texture.EMPTY);
  s.anchor.set(0.5);
  return s;
}

/** Show `name` in `s`, `size` world pixels wide, in `color`. */
export function setIcon(s: Sprite, name: MapIcon, size: number, color: number) {
  const t = textures.get(name);
  if (t && s.texture !== t) s.texture = t;
  s.tint = color;
  s.scale.set(size / PX);
}
