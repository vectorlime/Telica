import "./style.css";
import { SANS, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const aurora: Theme = {
  id: "aurora",
  name: t("Сияние"),
  bg: 0x050914,
  body: 0x0a1020,
  // particle physics under a polar sky: protons cold blue, electrons hot red, neutrons grey
  base: { goal: 0xffe08a, electron: 0xff3b5c, proton: 0x52c8ff, neutron: 0xa8b0c4, outcome: 0xc49bff },
  branch: { success: 0x5cf0a8, fail: 0xff5f78 },
  done: 0x7dffb8,
  faded: 0x262f45,
  electronLow: 0xe0985e,
  text: 0xe6ecff,
  textDim: 0x7480a0,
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
