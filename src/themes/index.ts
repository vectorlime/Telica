// All themes, in the order of the picker. A new theme: a folder next to this file and one line in each list below.
import { space } from "./space/theme";
import { terminal } from "./terminal/theme";
import { synthwave } from "./synthwave/theme";
import { forest } from "./forest/theme";
import { paper } from "./paper/theme";
import { blueprint } from "./blueprint/theme";
import { deep } from "./deep/theme";
import { ink } from "./ink/theme";
import { amber } from "./amber/theme";
import { aurora } from "./aurora/theme";
import { formulas } from "./formulas/theme";
import { vector } from "./vector/theme";
import type { Theme } from "./types";

export type ThemeId = "space" | "terminal" | "synthwave" | "forest" | "paper" | "blueprint" | "deep" | "ink" | "amber" | "aurora" | "formulas" | "vector";

export const THEMES: Record<ThemeId, Theme> = { space, terminal, synthwave, forest, paper, blueprint, deep, ink, amber, aurora, formulas, vector };
export type { Theme } from "./types";
