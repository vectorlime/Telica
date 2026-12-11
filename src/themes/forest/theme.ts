import "./style.css";
import { SANS, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const forest: Theme = {
  id: "forest",
  name: t("Лес"),
  bg: 0x0a130d,
  body: 0x101c14,
  // minus: rust and fire; plus: cool stream water; zero: moss and stone; nucleus: the sun
  base: { goal: 0xf2c14e, electron: 0xe5502f, proton: 0x5fd0c8, neutron: 0xa3b096, outcome: 0xc39ad8 },
  branch: { success: 0x8fe08a, fail: 0xe8664a },
  done: 0xb8ef8c,
  faded: 0x37473a,
  electronLow: 0xc2a64e,
  text: 0xe4eedf,
  textDim: 0x7d8f7a,
  font: SANS,
  shape: "nature",
  link: "curve",
  sphere: "ellipse",
  glyphs: false,
  ants: true,
  crabs: false,
  backdrop,
  glow: 14,
  corner: 14,
  avatar: "rounded",
  light: false,
  mark: 0xffffff,
  warn: 0xff8c1a,
};
