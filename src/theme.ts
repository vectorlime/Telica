// Active theme, colours, sizes and captions of particles. Sizes must match Node::radius in model.rs.
// The themes themselves live in src/themes/<id>/.
import type { Branch, CoreParticle, Device, Names, Particle, QNode, SphereKind, Status, Universe } from "./types";
import { lerpColor } from "./color";
import { ICON } from "./icons";
import { THEMES, type Theme, type ThemeId } from "./themes";
import { t } from "./i18n";

export { THEMES, type Theme, type ThemeId } from "./themes";
export { lerpColor };

/** The active theme. Mutated in place by setTheme, so every module sees the change. */
export const theme: Theme = { ...THEMES.space, base: { ...THEMES.space.base }, branch: { ...THEMES.space.branch } };
/** Shortcuts kept for the code that predates themes; they follow the active theme. */
export const BASE: Record<CoreParticle, number> = theme.base;
export const BRANCH: Record<Branch, number> = theme.branch;

export function setTheme(id: ThemeId) {
  const th = THEMES[id] ?? THEMES.space;
  Object.assign(BASE, th.base);
  Object.assign(BRANCH, th.branch);
  Object.assign(theme, { ...th, base: BASE, branch: BRANCH });
}

/** Signs of the particles that are marked with text; the nucleus, the panel and the outcomes
 * get vector icons instead (scene.ts, `badgeOf`). */
export const SYMBOL: Partial<Record<Particle, string>> = {
  electron: "−",
  proton: "+",
  neutron: "0",
  outcome: "?",
  console: ">_",
};

/** A control panel or console on the map. */
export function isDevice(p: Particle): p is Device {
  return p === "pult" || p === "console";
}
/** Drawn as a wide window on the map: a panel, a console or a store (Particle::is_window in model.rs). */
export function isWindow(p: Particle): boolean {
  return isDevice(p) || p === "store";
}
/** Lives in the side sphere of a nucleus: notes, panels, consoles, stores (Particle::is_info in model.rs). */
export function isInfo(p: Particle): boolean {
  return p === "neutron" || isWindow(p);
}
/** Side sphere of a nucleus a member lives in (Node::zone in model.rs): notes, stores or links. */
export type Zone = "info" | "data" | "linked";
export function zoneOf(n: QNode): Zone | undefined {
  if (!isInfo(n.particle)) return undefined;
  return n.source ? "linked" : n.particle === "store" ? "data" : "info";
}
/** What can be taken into the side sphere of links of another nucleus (Particle::can_be_linked). */
export function canBeLinked(p: Particle): boolean {
  return p === "neutron" || p === "console" || p === "store";
}
/** Colour of a kind of particle (grow buttons, menu items): a panel takes the solutions', a console and a
 * store the notes'. */
export function particleColor(p: Particle): number {
  return p === "pult" ? BASE.proton : p === "console" || p === "store" ? BASE.neutron : BASE[p];
}
/** Half the width of a panel / console / store window (DEVICE_HALF_W in model.rs). */
export const DEVICE_HALF_W = 120;
/** Rows of a panel on the map: title bar, then a row per button (see Node::radius in model.rs). */
export const DEVICE_ROW = 22;
/** Full names of the outcomes in the plan mode (on the node itself: the short `KIND_NAMES.plan` ones). */
export const BRANCH_LABEL: Record<Branch, string> = { success: t("Итог (положительный)"), fail: t("Итог (отрицательный)") };
/** Window titles in the terminal-like themes. */
export function fileName(n: QNode, kind: SphereKind): string {
  switch (n.particle) {
    case "goal":
      return kind === "check" ? "question.md" : "core.md";
    case "proton":
      return kind === "check" ? "for.txt" : "solution.sh";
    case "electron":
      return kind === "check" ? "against.txt" : "problem.log";
    case "neutron":
      return "note.txt";
    case "outcome":
      return n.branch === "fail" ? "exit 1" : "exit 0";
    case "pult":
      return "pult.lua";
    case "console":
      return "zsh";
    case "store":
      return "store.db";
  }
}
/** How strongly a solution acts in each status (same as `Status::force` in Rust): a plan alone — not at all. */
export const STATUS: { key: Status; label: string; force: number }[] = [
  { key: "todo", label: t("в планах"), force: 0 },
  { key: "doing", label: t("делаю"), force: 0.5 },
  { key: "done", label: t("сделано"), force: 1.0 },
];

/** Presets for the strength set by hand (0..1): five even steps, "don't know" in the middle. */
export const LEVELS = [0.1, 0.3, 0.5, 0.7, 0.9];
/** Words for `LEVELS`: a problem's chance to break the goal, the share of a problem a solution takes away, an argument. */
export function levelLabels(p: Particle, kind: SphereKind | undefined): string[] {
  if (kind === "check") return [t("слабый"), t("заметный"), t("не знаю"), t("сильный"), t("почти решающий")];
  return p === "electron"
    ? [t("мелочь"), t("заметная"), t("не знаю"), t("серьёзная"), t("почти невозможно")]
    : [t("чуть помогает"), t("частично"), t("не знаю"), t("в основном"), t("почти полностью")];
}

// ---------- spheres ----------

export const KIND_LABEL: Record<SphereKind, string> = { plan: t("План"), check: t("Проверка"), custom: t("Своё") };
export const KIND_HINT: Record<SphereKind, string> = {
  plan: t("Решения против проблем. Силу ставишь сам; решение, направленное на проблему, сразу её ослабляет."),
  check: t("Доводы за и против: правда или фейк. Веса ставишь сам, статус не учитывается."),
  custom: t("Свои названия элементов и итогов. Считается, как в плане."),
};
const PLAN: Names = { plus: t("решение"), minus: t("проблема"), neutral: t("заметка"), positive: t("Итог +"), negative: t("Итог −") };
export const KIND_NAMES: Record<SphereKind, Names> = {
  plan: PLAN,
  check: { plus: t("за"), minus: t("против"), neutral: t("заметка"), positive: t("Правда"), negative: t("Фейк") },
  custom: PLAN,
};

/**
 * The nucleus of a node's sphere (itself for a nucleus; for a panel or console under an outcome, the
 * outcome's nucleus). Mirrors Universe::nucleus_of.
 */
export function sphereOf(u: Universe, n: QNode): QNode | undefined {
  if (n.particle === "goal") return n;
  const end = n.orbit === undefined && isDevice(n.particle) ? u.nodes.find((o) => o.id === n.parent && o.particle === "outcome") : undefined;
  const g = n.orbit ?? end?.orbit;
  return u.nodes.find((x) => x.id === g);
}

/** A nucleus that neither grows from an outcome nor is nested in an element (mirrors Universe::roots). */
export function isRoot(u: Universe, n: QNode): boolean {
  return n.particle === "goal" && !u.links.some((l) => l.to === n.id && (l.type === "next" || l.type === "inner"));
}

export function namesOf(g: QNode | undefined): Names {
  const kind = g?.kind ?? "plan";
  return kind === "custom" && g?.names ? g.names : KIND_NAMES[kind];
}

/** Whether a proton's status (todo / doing / done) scales its force in this sphere. */
export function hasStatus(g: QNode | undefined): boolean {
  return (g?.kind ?? "plan") !== "check";
}

/** A nucleus past its term without the "achieved" mark (same rule as `Universe::overdue` in Rust). */
export function isOverdue(n: QNode): boolean {
  return n.particle === "goal" && hasStatus(n) && !n.achieved && n.deadline !== undefined && Date.now() / 1000 >= n.deadline;
}

/**
 * A solution past its term and not done (same rule as `Universe::late` in Rust); `sphere` is its nucleus.
 * Only a mark: its force does not change.
 */
export function isLate(n: QNode, sphere: QNode | undefined): boolean {
  return n.particle === "proton" && hasStatus(sphere) && n.status !== "done" && n.deadline !== undefined && Date.now() / 1000 >= n.deadline;
}

/** Force a particle puts into its pole. */
export function strength(n: QNode, withStatus: boolean): number {
  return n.particle === "proton" && withStatus ? force(n) : n.energy;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function particleTitle(n: QNode, nm: Names, kind: SphereKind = "plan"): string {
  switch (n.particle) {
    case "goal":
      return t("Ядро");
    case "proton":
      return `+ ${cap(nm.plus)}`;
    case "electron":
      return `− ${cap(nm.minus)}`;
    case "neutron":
      return `0 ${cap(nm.neutral)}`;
    case "outcome":
      if (kind === "plan") return n.branch === "fail" ? BRANCH_LABEL.fail : BRANCH_LABEL.success;
      return n.branch === "fail" ? cap(nm.negative) : cap(nm.positive);
    case "pult":
      return t("Пульт");
    case "console":
      return t("Консоль");
    case "store":
      return t("Хранилище");
  }
}

/** Vector icon (HTML) that goes before `particleTitle` in the DOM; "" for the particles whose sign is their text. */
export function particleIcon(n: QNode): string {
  switch (n.particle) {
    case "goal":
      return ICON.nucleus;
    case "outcome":
      return n.branch === "fail" ? ICON.close : ICON.check;
    case "pult":
      return ICON.keyboard;
    case "console":
      return ICON.terminal;
    case "store":
      return ICON.database;
    default:
      return "";
  }
}

/** What can be grown out of a particle (mirrors model::child_link). `caption` is plain text, `icon` — HTML
 * that goes before it in buttons. */
export function growOptions(p: Particle, nm: Names): { particle: Particle; caption: string; icon?: string }[] {
  switch (p) {
    case "goal":
      return [
        { particle: "electron", caption: `− ${nm.minus}` },
        { particle: "proton", caption: `+ ${nm.plus}` },
        { particle: "neutron", caption: `0 ${nm.neutral}` },
        { particle: "pult", caption: t("пульт"), icon: ICON.keyboard },
        { particle: "console", caption: t("консоль"), icon: ICON.terminal },
        { particle: "store", caption: t("хранилище"), icon: ICON.database },
      ];
    case "electron":
      return [
        { particle: "proton", caption: t("+ {plus} (ослабит)", { plus: nm.plus }) },
        { particle: "electron", caption: t("− причина глубже") },
      ];
    case "proton":
      return [
        { particle: "proton", caption: t("+ что сделать раньше") },
        { particle: "electron", caption: t("− риск / возражение") },
      ];
    // what ends the road (not when a next nucleus grows from the outcome: the panel checks)
    case "outcome":
      return [
        { particle: "pult", caption: t("пульт"), icon: ICON.keyboard },
        { particle: "console", caption: t("консоль"), icon: ICON.terminal },
      ];
    default:
      return [];
  }
}

export const LINK_LABEL: Record<string, string> = {
  weakens: t("ослабляет"),
  absorbs: t("поглощает"),
  causes: t("порождает"),
  leads_to: t("сначала → потом"),
  next: t("следующее ядро"),
  inner: t("вложенное ядро"),
  feeds: t("данные для"),
  runs: t("исполняет"),
  ends: t("завершает"),
  orbit: t("в контуре ядра"),
};

/**
 * Can a link be drawn from `from` to `to`? (mirrors model::infer_link; a vector pulled out of a panel or
 * console onto a note or store is turned around by Universe::connect: the data flows to the device)
 */
export function canLink(from: Particle, to: Particle): boolean {
  return (
    (from === "proton" && (to === "electron" || to === "proton")) ||
    (from === "electron" && to === "electron") ||
    (isDevice(from) && (to === "neutron" || to === "store")) ||
    (from === "pult" && to === "proton")
  );
}

/** Particles that live in a sphere: they can be dragged; all but notes and stores have a link handle. */
export function inSphere(p: Particle): boolean {
  return p === "electron" || p === "proton" || isInfo(p);
}

export function hex(c: number): string {
  return "#" + c.toString(16).padStart(6, "0");
}

export function force(n: QNode): number {
  if (n.particle !== "proton") return n.energy;
  return n.energy * (STATUS.find((s) => s.key === (n.status ?? "todo"))?.force ?? 0);
}

/** A forecast −1…+1 as signed whole percent: "+40%". */
export function signedPct(h: number): string {
  const v = Math.round(h * 100);
  return `${v >= 0 ? "+" : ""}${v}%`;
}

/**
 * Text of a map's forecast: "прогноз +10% · если выполнить план +60%" (`short`: "+10% → +60%");
 * the plan part only when doing it changes something.
 */
export function forecastText(now: number | null, planned: number | null, short = false): string {
  if (now === null) return short ? t("нет данных") : t("прогноз: нет данных — добавьте проблемы");
  const plan = planned !== null && Math.round(planned * 100) !== Math.round(now * 100) ? planned : null;
  if (short) return plan === null ? signedPct(now) : `${signedPct(now)} → ${signedPct(plan)}`;
  return t("прогноз {now}", { now: signedPct(now) }) + (plan === null ? "" : t(" · если выполнить план {plan}", { plan: signedPct(plan) }));
}

export function resolved(n: QNode): boolean {
  return n.particle === "electron" && n.energy < 0.03;
}

export function radius(n: QNode): number {
  switch (n.particle) {
    case "goal":
      return 62;
    case "outcome":
      return 32 + Math.max(0, Math.min(1, n.energy)) * 30;
    case "electron":
      return 30 + Math.max(0, Math.min(1, n.energy)) * 36;
    case "proton":
      return 40;
    case "neutron":
      return 34;
    case "pult":
      return Math.max(40, 20 + 11 * Math.max(1, n.buttons?.length ?? 0));
    case "console":
    case "store":
      return 60;
  }
}

export function color(n: QNode): number {
  switch (n.particle) {
    case "electron": {
      if (resolved(n)) return theme.faded;
      // dim → hot as the problem grows
      return lerpColor(theme.electronLow, BASE.electron, n.energy);
    }
    case "proton":
      return lerpColor(theme.faded, n.status === "done" ? theme.done : BASE.proton, n.energy);
    case "outcome":
      return lerpColor(theme.faded, n.branch ? BRANCH[n.branch] : BASE.outcome, 0.35 + 0.65 * n.energy);
    // a panel runs solutions: their colour; a console and a store are information, like a note
    case "pult":
      return BASE.proton;
    case "console":
    case "store":
      return BASE.neutron;
    default:
      return BASE[n.particle];
  }
}
