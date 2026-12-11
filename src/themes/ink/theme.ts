import "./style.css";
import "../light.css";
import { SERIF, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const ink: Theme = {
  id: "ink",
  name: t("Тушь"),
  bg: 0xeeece6,
  body: 0xf7f6f2,
  // ink wash: black and grey, one vermilion accent for minus
  base: { goal: 0x1d1d1d, electron: 0xb3261e, proton: 0x3c6e8f, neutron: 0x9a9690, outcome: 0x5a5560 },
  branch: { success: 0x4f7f6a, fail: 0xb3261e },
  done: 0x4f7f6a,
  faded: 0xcfccc4,
  electronLow: 0x9a7a5a,
  text: 0x1d1d1d,
  textDim: 0x8a8680,
  font: SERIF,
  shape: "orb",
  link: "curve",
  sphere: "ellipse",
  glyphs: false,
  ants: false,
  crabs: false,
  backdrop,
  glow: 3,
  corner: 2,
  avatar: "square",
  light: true,
  mark: 0x1d1d1d,
  warn: 0xd9660b,
};
