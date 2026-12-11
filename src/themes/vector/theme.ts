import "./style.css";
import { MONO, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const vector: Theme = {
  id: "vector",
  name: t("Вектор"),
  bg: 0x000704,
  body: 0x040c1a,
  // the map in white-blue over the green world of the background, so the two do not blend
  base: { goal: 0xf4ffb0, electron: 0xff3b5c, proton: 0x3fd8ff, neutron: 0x8aa4b8, outcome: 0xc0e8ff },
  branch: { success: 0x2bffa3, fail: 0xff3b5c },
  done: 0xd6f0ff,
  faded: 0x1c2c40,
  electronLow: 0xffa53b,
  text: 0xeaf6ff,
  textDim: 0x5e7d99,
  font: MONO,
  shape: "window",
  link: "circuit",
  sphere: "frame",
  glyphs: true,
  ants: false,
  crabs: false,
  backdrop,
  glow: 16,
  corner: 0,
  avatar: "hex",
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
};
