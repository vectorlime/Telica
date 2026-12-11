import "./style.css";
import { MONO, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const blueprint: Theme = {
  id: "blueprint",
  name: t("Чертёж"),
  bg: 0x0b2a4a,
  body: 0x0f3459,
  // white lines on blueprint blue; minus in red pencil
  base: { goal: 0xffe08a, electron: 0xff7a6b, proton: 0x9fe8ff, neutron: 0xa9c3dc, outcome: 0xd6c6ff },
  branch: { success: 0x8ff0c4, fail: 0xff7a6b },
  done: 0xb9f5d8,
  faded: 0x2f5578,
  electronLow: 0xf0b97a,
  text: 0xeaf4ff,
  textDim: 0x7fa3c6,
  font: MONO,
  shape: "window",
  link: "circuit",
  sphere: "frame",
  glyphs: false,
  ants: false,
  crabs: false,
  backdrop,
  glow: 6,
  corner: 0,
  avatar: "hex",
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
};
