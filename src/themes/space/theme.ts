import { SANS, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const space: Theme = {
  id: "space",
  name: t("Космос"),
  bg: 0x080a12,
  body: 0x0e101a,
  base: { goal: 0xffc846, electron: 0xff1e3c, proton: 0x46beff, neutron: 0xcdcddc, outcome: 0xb48cff },
  branch: { success: 0x46e6aa, fail: 0xff5a6e },
  done: 0x50e68c,
  faded: 0x464b5a,
  electronLow: 0xdc8c5a,
  text: 0xe8e8f0,
  textDim: 0x7a7a84,
  font: SANS,
  shape: "orb",
  link: "curve",
  sphere: "ellipse",
  glyphs: false,
  ants: false,
  crabs: false,
  backdrop,
  glow: 18,
  corner: 16,
  avatar: "circle",
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
};
