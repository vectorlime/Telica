import "./style.css";
import { SANS, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const formulas: Theme = {
  id: "formulas",
  name: t("Формулы"),
  bg: 0x02060f,
  body: 0x06101f,
  // neon cyberspace: everything in electric blue, except minus (hot pink-red), the core (yellow) and the outcome (magenta)
  base: { goal: 0xfff07a, electron: 0xff3f6e, proton: 0x3fe8ff, neutron: 0x5a9ccc, outcome: 0xd46bff },
  branch: { success: 0x5cffb0, fail: 0xff4f6e },
  done: 0x8affd0,
  faded: 0x173250,
  electronLow: 0xe8a060,
  text: 0xd6f4ff,
  textDim: 0x5b88ad,
  font: SANS,
  shape: "window",
  link: "curve",
  sphere: "ellipse",
  glyphs: false,
  ants: false,
  crabs: false,
  backdrop,
  glow: 18,
  corner: 4,
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
  avatar: "rounded",
};
