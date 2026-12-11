import "./style.css";
import { SANS, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const deep: Theme = {
  id: "deep",
  name: t("Глубина"),
  bg: 0x03141c,
  body: 0x07202b,
  // under water: plus glows like plankton, minus like a warning buoy
  base: { goal: 0xffd27a, electron: 0xff5d73, proton: 0x3fe0d0, neutron: 0x7fa6b0, outcome: 0x9f8cff },
  branch: { success: 0x4ff0b0, fail: 0xff6f7f },
  done: 0x8affd0,
  faded: 0x1d3a45,
  electronLow: 0xe09a6a,
  text: 0xdff6f8,
  textDim: 0x6f97a0,
  font: SANS,
  shape: "orb",
  link: "curve",
  sphere: "ellipse",
  glyphs: false,
  ants: false,
  crabs: true,
  backdrop,
  glow: 20,
  corner: 18,
  avatar: "circle",
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
};
