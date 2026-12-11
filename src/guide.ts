// How the guide ("Проводник") reaches a model: the Claude API, Claude Code on the user's subscription, or a
// local Ollama. The choice lives in localStorage, like the theme, and goes with every request (`ai.rs` → `Guide`).
// The API key is kept here only sealed with the user's password (`secret.rs`); the core opens it and keeps it.

import { t } from "./i18n";
import { ICON } from "./icons";
import type { Snapshot } from "./types";

export type Via = "auto" | "api" | "claude_code" | "ollama";

export interface Guide {
  via: Via;
  /** Ollama model; empty — the first one installed */
  model: string;
}

const KEY = "telica.guide";
const SEALED_KEY = "telica.guide.sealed";

export const VIA_LABEL: Record<Via, string> = {
  auto: t("Авто"),
  api: "Claude API",
  claude_code: "Claude Code",
  ollama: "Ollama",
};

export function getGuide(): Guide {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Guide> | null;
    const via = g?.via && g.via in VIA_LABEL ? g.via : "auto";
    return { via, model: typeof g?.model === "string" ? g.model : "" };
  } catch {
    return { via: "auto", model: "" };
  }
}

export function setGuide(g: Guide) {
  localStorage.setItem(KEY, JSON.stringify(g));
}

/** The API key sealed with the password, or null. */
export function getSealed(): string | null {
  return localStorage.getItem(SEALED_KEY);
}

export function setSealed(sealed: string | null) {
  if (sealed) localStorage.setItem(SEALED_KEY, sealed);
  else localStorage.removeItem(SEALED_KEY);
}

/** The way that will actually be used: "auto" — a key, then Claude Code, then Ollama. */
export function guideVia(snap: Snapshot): Exclude<Via, "auto"> {
  const g = getGuide();
  if (g.via !== "auto") return g.via;
  if (snap.guide.api || getSealed()) return "api";
  if (snap.guide.claude_code) return "claude_code";
  return "ollama";
}

/** What to send with a request: the way already resolved, so the core does what the panel says. */
export function guideRequest(snap: Snapshot): Guide {
  return { via: guideVia(snap), model: getGuide().model };
}

/** The saved key must be opened with the password before the next request. */
export function needsUnlock(snap: Snapshot): boolean {
  return guideVia(snap) === "api" && !snap.guide.api && getSealed() !== null;
}

/** Why the chosen way cannot work now, or null (Ollama is only known when asked; a locked key asks for the password). */
export function guideProblem(snap: Snapshot): string | null {
  const via = guideVia(snap);
  if (via === "api" && !snap.guide.api && !getSealed()) return t("Ключ Claude API не задан — откройте настройки Проводника");
  if (via === "claude_code" && !snap.guide.claude_code) return t("Claude Code не найден — подробности в настройках Проводника");
  return null;
}

/** One short line under the guide's buttons: where the text of the map goes; details — `guideDetail`. */
export function guideNote(snap: Snapshot): string {
  switch (guideVia(snap)) {
    case "api":
      return needsUnlock(snap) ? t("Claude API · спросит пароль") : t("Claude API · данные уходят в Anthropic");
    case "claude_code":
      return t("Claude Code · данные уходят в Anthropic");
    case "ollama":
      return t("Ollama · локально");
  }
}

/** Hover text for `guideNote`; `all` — all maps are sent, not just this one. */
export function guideDetail(snap: Snapshot, all = false): string {
  if (guideVia(snap) === "ollama") {
    const g = getGuide();
    return g.model
      ? t("Модель {model} работает на этом компьютере, данные его не покидают.", { model: g.model })
      : t("Модель работает на этом компьютере, данные его не покидают.");
  }
  return all
    ? t("Текст всех карт отправляется в Anthropic. Значения строк вида «пароль: …», «token: …» заменяются на ***; пароль, написанный просто в тексте, не скрывается.")
    : t("Текст всей карты отправляется в Anthropic. Значения строк вида «пароль: …», «token: …» заменяются на ***; пароль, написанный просто в тексте, не скрывается.");
}

/** "The guide is thinking": a pulsing spark and three dots in a wave, in the theme's colour. */
export function thinkingHtml(label = t("думает")): string {
  return `<span class="thinking" role="status">${ICON.sparkle}<span class="thinking-label">${label}</span><span class="thinking-dots"><i></i><i></i><i></i></span></span>`;
}
