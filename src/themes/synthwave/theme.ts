import "./style.css";
import { MONO, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const synthwave: Theme = {
  id: "synthwave",
  name: t("Синтвейв"),
  bg: 0x0d0221,
  body: 0x170830,
  base: { goal: 0xffd319, electron: 0xff2a6d, proton: 0x05d9e8, neutron: 0xb9a3e3, outcome: 0xd16bff },
  branch: { success: 0x01ffc3, fail: 0xff2a6d },
  done: 0x7cffcb,
  faded: 0x3b2a5a,
  electronLow: 0xff9f1c,
  text: 0xf6e7ff,
  textDim: 0x8a6fb0,
  font: MONO,
  shape: "window",
  link: "circuit",
  sphere: "frame",
  glyphs: true,
  ants: false,
  crabs: false,
  backdrop,
  glow: 22,
  corner: 6,
  avatar: "diamond",
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
};
