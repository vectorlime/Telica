import "./style.css";
import "../light.css";
import { SANS, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const paper: Theme = {
  id: "paper",
  name: t("Бумага"),
  bg: 0xf4efe3,
  body: 0xfbf8f0,
  // a notebook: pencil and fountain-pen ink on cream paper
  base: { goal: 0xb07800, electron: 0xc8361f, proton: 0x1f6fb2, neutron: 0x8a8478, outcome: 0x7b4fa8 },
  branch: { success: 0x2e8b57, fail: 0xc8361f },
  done: 0x2e8b57,
  faded: 0xc9c2b2,
  electronLow: 0xc98a3a,
  text: 0x2b2a26,
  textDim: 0x8a8478,
  font: SANS,
  shape: "orb",
  link: "curve",
  sphere: "ellipse",
  glyphs: false,
  ants: false,
  crabs: false,
  backdrop,
  glow: 4,
  corner: 10,
  avatar: "circle",
  light: true,
  mark: 0x2b2a26,
  warn: 0xd9660b,
};
