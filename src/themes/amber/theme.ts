import "./style.css";
import { MONO, type Theme } from "../types";
import { t } from "../../i18n";
import { backdrop } from "./backdrop";

export const amber: Theme = {
  id: "amber",
  name: t("Янтарь"),
  bg: 0x0a0600,
  body: 0x140c02,
  // amber phosphor; plus gets a pale cool tint so it still reads as "good"
  base: { goal: 0xffb000, electron: 0xff5a2a, proton: 0x9ee6c8, neutron: 0x9c7a44, outcome: 0xffd27a },
  branch: { success: 0x9ee6c8, fail: 0xff5a2a },
  done: 0xd8f5e6,
  faded: 0x3a2a10,
  electronLow: 0xc9a050,
  text: 0xffcc80,
  textDim: 0x8a6a30,
  font: MONO,
  shape: "window",
  link: "circuit",
  sphere: "frame",
  glyphs: true,
  cursors: true,
  ants: false,
  crabs: false,
  backdrop,
  glow: 9,
  corner: 2,
  avatar: "square",
  light: false,
  mark: 0xffe6b8,
  warn: 0xff8c1a,
};
