import "./style.css";
import { MONO, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const terminal: Theme = {
  id: "terminal",
  name: t("Терминал"),
  bg: 0x020604,
  body: 0x03100a,
  base: { goal: 0xffb000, electron: 0xff4b3e, proton: 0x33ff77, neutron: 0x5f9c74, outcome: 0x9dffb8 },
  branch: { success: 0x33ff77, fail: 0xff4b3e },
  done: 0xb8ffcb,
  faded: 0x1c3a28,
  electronLow: 0xd8a03c,
  text: 0xb6ffc8,
  textDim: 0x3f7a52,
  font: MONO,
  shape: "window",
  link: "circuit",
  sphere: "frame",
  glyphs: true,
  ants: false,
  crabs: false,
  backdrop,
  glow: 10,
  corner: 2,
  avatar: "square",
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
};
