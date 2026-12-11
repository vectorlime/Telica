// PixiJS drawing of one universe. Used both for the big view and for the tamagotchi tiles.
// The active theme decides the look: glowing orbs on soft curves (space) or terminal windows on
// circuit traces with 0/1 packets (terminal, synthwave), or nature figures with ants (forest), or crabs (deep).
// Data and interaction are the same.
import { BitmapText, BlurFilter, CanvasTextMetrics, Container, Graphics, Sprite, Text, type TextStyle } from "pixi.js";
import { avatarTexture } from "./avatar";
// `t` in this file is the animation time, so the translation goes by another name
import { LOCALE, t as tr } from "./i18n";
import { glyph } from "./glyphs";
import { iconSprite, setIcon, type MapIcon } from "./mapIcons";
import type { Link, Particle, QNode, Rect, SphereKind, Universe, UniverseInfo } from "./types";
import { contentKey } from "./refs";
import { headOf, hexLines, shownFile, sizeText } from "./hex";
import { isBusy, linesOf } from "./runs";
import { MONO } from "./themes/types";
import {
  BASE,
  DEVICE_HALF_W,
  DEVICE_ROW,
  isDevice,
  isWindow,
  particleColor,
  BRANCH,
  SYMBOL,
  canLink,
  color,
  fileName,
  force,
  inSphere,
  lerpColor,
  radius,
  resolved,
  sphereOf,
  isOverdue,
  isLate,
  strength,
  theme,
  hasStatus,
  zoneOf,
  type Zone,
} from "./theme";

export interface LinkRef {
  from: number;
  to: number;
}

export interface Highlight {
  selectedLink?: LinkRef;
  hoveredLink?: LinkRef;
  selected?: number;
  hovered?: number;
  linkingFrom?: number;
  hoveredHandle?: number;
  hoveredGrow?: GrowRef;
}

/** A "grow" button in the corner of a sphere: adds a particle of this kind to the nucleus' field. */
export interface GrowRef {
  nucleus: number;
  particle: Particle;
}

/** Particles the corner buttons of a sphere add, left to right (same order as growOptions for a goal). */
const GROW_BUTTONS: Particle[] = ["electron", "proton", "neutron"];

/** A button of a control panel on the map. */
export interface DeviceButtonRef {
  node: number;
  button: number;
}

/** A link being pulled out of a handle toward the pointer. */
export interface LinkDrag {
  from: number;
  x: number;
  y: number;
}

type P = { x: number; y: number };
type Path = (k: number) => P;

/** Height of a window's title bar (world units). */
const TB = 16;
/** A store on the map: width of its stack of disks on the left; its window starts this far from its left edge. */
const STORE_DISKS_W = 58;
const STORE_WIN_DX = STORE_DISKS_W + 10;
/** Characters of a store's record or name that fit its window. */
const STORE_CHARS = 22;
/** Room between the neutrons and the box of their side sphere (like ORBIT_PAD in sim.rs). */
const INFO_PAD = 34;
/** Gap between a link to another nucleus' element and its dashed frame. */
const REF_PAD = 6;
/** The side spheres of a nucleus, top to bottom. */
const ZONES: Zone[] = ["info", "data", "linked"];

// ---------------- geometry ----------------

/** Half extents of a particle's body: a circle of radius r, or a terminal window. */
/** Smooth on/off for things that ask for attention (about once a second). */
function blink(t: number): number {
  return 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
}

/** Drawn as a box: every particle in window themes, panels, consoles and stores in all of them. */
/** A vector `from → to` can be drawn: problems and solutions connect only inside one sphere (`Universe::connect`). */
function linkable(from: QNode, to: QNode): boolean {
  const charged = (n: QNode) => n.particle === "electron" || n.particle === "proton";
  return canLink(from.particle, to.particle) && (!charged(from) || !charged(to) || from.orbit === to.orbit);
}

function boxy(n: QNode): boolean {
  return theme.shape === "window" || isWindow(n.particle);
}

export function half(n: QNode): { w: number; h: number } {
  const r = radius(n);
  if (isWindow(n.particle)) return { w: DEVICE_HALF_W, h: r };
  if (theme.shape !== "window") return { w: r, h: r };
  if (n.particle === "goal") return { w: r * 1.45, h: r * 0.78 };
  return { w: Math.max(r * 1.25, 52), h: Math.max(r * 0.8, 30) };
}

function inside(n: QNode, p: P, x: number, y: number): boolean {
  const { w, h } = half(n);
  if (!boxy(n)) return Math.hypot(p.x - x, p.y - y) < w;
  return Math.abs(p.x - x) < w && Math.abs(p.y - y) < h;
}

/** Point on the particle's outline in the direction (dx, dy). */
function edge(n: QNode, p: P, dx: number, dy: number): P {
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const { w, h } = half(n);
  if (!boxy(n)) return { x: p.x + ux * w, y: p.y + uy * w };
  const k = Math.min(Math.abs(ux) > 1e-6 ? w / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? h / Math.abs(uy) : Infinity);
  return { x: p.x + ux * k, y: p.y + uy * k };
}

/**
 * Outline of a nature figure around (0, 0) for a particle of radius r: a sun with soft rays (nucleus),
 * a burr whose spikes grow with the problem (electron), a leaf (proton), a pebble (neutron), a circle (pole).
 * Returns flat [x, y, …] points and the outermost reach, so rings around it do not overlap the figure.
 */
function natureOutline(n: QNode, r: number, t: number): { pts: number[]; outer: number } {
  const pts: number[] = [];
  const seg = 64;
  switch (n.particle) {
    case "goal": {
      const rays = 16;
      const turn = t * 0.04;
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const k = r * (1 + 0.1 * Math.pow(Math.max(0, Math.cos((a + turn) * rays)), 3));
        pts.push(Math.cos(a) * k, Math.sin(a) * k);
      }
      return { pts, outer: r * 1.1 };
    }
    case "electron": {
      const spikes = 18;
      const len = r * (0.06 + 0.16 * Math.min(1, n.energy));
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * Math.PI * 2 + n.id;
        const k = i % 2 ? r * 0.94 : r * 0.94 + len;
        pts.push(Math.cos(a) * k, Math.sin(a) * k);
      }
      return { pts, outer: r * 0.94 + len };
    }
    case "proton": {
      // pointed at both ends: half height = 0.9r · sin²-ish profile
      const R = r * 1.15;
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const s = Math.sin(a);
        pts.push(Math.cos(a) * R, r * 0.95 * s * Math.abs(s) ** 0.6);
      }
      return { pts, outer: R };
    }
    case "neutron": {
      const s1 = n.id * 1.3;
      const s2 = n.id * 2.7;
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const k = r * (1 + 0.06 * Math.sin(2 * a + s1) + 0.035 * Math.sin(3 * a + s2));
        pts.push(Math.cos(a) * k * 1.05, Math.sin(a) * k * 0.95);
      }
      return { pts, outer: r * 1.15 };
    }
    case "outcome":
    case "pult": // panels, consoles and stores are always windows (drawDevice); a circle just in case
    case "console":
    case "store":
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      return { pts, outer: r };
  }
}

/** Quadratic curve from s to e with a sideways bend. */
function curve(s: P, e: P, bend: number): Path {
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const len = Math.hypot(dx, dy) || 1;
  const c = { x: s.x + dx / 2 + (-dy / len) * len * bend, y: s.y + dy / 2 + (dx / len) * len * bend };
  return (k) => {
    const a = 1 - k;
    return { x: a * a * s.x + 2 * a * k * c.x + k * k * e.x, y: a * a * s.y + 2 * a * k * c.y + k * k * e.y };
  };
}

/** Walk along a polyline by fraction of its length. */
function polyline(pts: P[]): Path {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = acc[acc.length - 1] || 1;
  return (k) => {
    const d = Math.max(0, Math.min(1, k)) * total;
    let i = 1;
    while (i < acc.length - 1 && acc[i] < d) i++;
    const seg = acc[i] - acc[i - 1] || 1;
    const f = (d - acc[i - 1]) / seg;
    return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f };
  };
}

/**
 * How a link runs from s to e: a soft curve, or a right-angle circuit trace.
 * `vertical` forces a vertical-first trace; `mid` is where the middle segment sits (0..1).
 */
function route(s: P, e: P, bend: number, vertical?: boolean, mid = 0.5): Path {
  if (theme.link === "curve") return curve(s, e, bend);
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  if (vertical ?? Math.abs(dy) > Math.abs(dx)) {
    const my = s.y + dy * mid;
    return polyline([s, { x: s.x, y: my }, { x: e.x, y: my }, e]);
  }
  const mx = s.x + dx * mid;
  return polyline([s, { x: mx, y: s.y }, { x: mx, y: e.y }, e]);
}

/** What the badge of an element shows: a vector icon or its sign as text; `late` — a solution past its term. */
function badgeOf(n: QNode, late: boolean): { icon: MapIcon } | { text: string } {
  if ((n.particle === "proton" && n.status === "done") || resolved(n) || (n.particle === "goal" && n.achieved && hasStatus(n))) {
    return { icon: "check" };
  }
  if (isOverdue(n) || late) return { icon: "hourglass" };
  if (n.branch) return { icon: n.branch === "fail" ? "close" : "check" };
  if (n.particle === "goal") return { icon: "nucleus" };
  if (n.particle === "pult") return { icon: "keyboard" };
  if (n.particle === "store") return { icon: "database" };
  return { text: SYMBOL[n.particle] ?? "" };
}

interface Labels {
  text: Text;
  /** the sign of the element as text (−, +, 0, >_) … */
  badge: Text;
  /** … or its vector icon */
  badgeIcon: Sprite;
  title?: Text;
  pct?: Text;
  /** nucleus: the day its term ends */
  due?: Text;
  /** its icon: achieved / out of term */
  dueIcon?: Sprite;
  /** the element has a description */
  note?: Sprite;
  /** the element has attachments */
  clip?: Sprite;
  /** panel on the map: the captions of its buttons */
  rows?: Text[];
  /** … and their icons: run / running */
  rowIcons?: Sprite[];
  /** console on the map: its last lines */
  screen?: Text;
  /** a link to another nucleus' element: where its original lives, under it */
  from?: Text;
  fromIcon?: Sprite;
}

/** A description / attachments mark or the avatar next to an element: a click shows its description, its attachments or the picture large. */
export interface MarkRef {
  id: number;
  mark: "body" | "files" | "avatar";
}

/** Longest life (seconds) of a fragment of a removed particle. */
const DEBRIS_TIME = 1.1;

interface Debris {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  age: number;
  color: number;
}

/** Seconds the "impulse meets block" animation of a new link lasts. */
const SPARK_TIME = 1.3;
/** Seconds the spark runs along the link before it hits the block. */
const SPARK_RUN = 0.55;

export class UniverseView {
  readonly root = new Container();
  private orbitG = new Graphics();
  private glowG = new Graphics();
  private linkG = new Graphics();
  private partG = new Graphics();
  private nodeG = new Graphics();
  /** Flashes drawn over the particles (a block hit by a new impulse link). */
  private flashG = new Graphics();
  private glyphLayer = new Container();
  private labelLayer = new Container();
  private blur: BlurFilter;
  private labels = new Map<number, Labels>();
  private sphereLabels = new Map<number, Text>();
  /** Caption of each nucleus' side sphere of links, and the ones drawn in this frame. */
  private zoneLabels = new Map<number, Text>();
  private zoneUsed = new Set<number>();
  private glyphs: BitmapText[] = [];
  /** Fitted (possibly cut) label text per particle, so text is measured only when something changes. */
  private fitted = new Map<number, { key: string; text: string; cut: boolean }>();
  private glyphUsed = 0;
  /** Animated positions: glide toward the positions computed by the backend. */
  private disp = new Map<number, P>();
  /** Open impulses with no link to any block: they blink to ask for one. */
  private lonely = new Set<number>();
  /** While an element is selected: it and the elements at the other end of its vectors; the rest fade. */
  private lit?: Set<number>;

  /** Whether a particle fades while another element is selected (nuclei never do). */
  private faded(n: QNode): boolean {
    return this.lit !== undefined && !this.lit.has(n.id) && n.particle !== "goal";
  }

  /** The colour of a particle, sunk towards the background when it fades. */
  private tone(n: QNode): number {
    return this.faded(n) ? lerpColor(color(n), theme.bg, 0.7) : color(n);
  }
  /** Particle held by the mouse: drawn under the pointer instead of its computed place. */
  drag?: { id: number; x: number; y: number };
  /** Nucleus whose sphere the dragged element will move into when dropped (its sphere is highlighted). */
  dropTarget?: number;
  /** Side sphere held by the mouse (of notes, or with `data` of stores): its members are drawn shifted by (dx, dy). */
  infoDrag?: { nucleus: number; zone: Zone; dx: number; dy: number };
  /** Whole sphere of a nucleus held by the mouse: the nucleus, its elements and notes are drawn shifted by (dx, dy). */
  stageDrag?: { nucleus: number; dx: number; dy: number };
  linkDrag?: LinkDrag;
  /** Links already seen in the shown universe: a link missing here is new and gets a spark. */
  private seenLinks?: { universe: number; keys: Set<string> };
  /** Particles as last drawn, to know what a removed one looked like. */
  private lastNodes = new Map<number, QNode>();
  /** Universe whose particles are in `disp`: when another one is shown, its particles did not "die". */
  private shownUniverse?: number;
  /** Fragments of removed particles flying apart. */
  private debris: Debris[] = [];
  /** Running "impulse meets block" animations: start time per new link, keyed `from:to`. */
  private sparks = new Map<string, number>();
  /** Polylines of links the user can click (rebuilt every frame). */
  private linkPaths: { from: number; to: number; pts: P[]; color: number }[] = [];
  /** "Grow" buttons in the corners of spheres (rebuilt every frame). */
  private growButtons: (GrowRef & P & { r: number })[] = [];
  /** buttons of the panels on the map as drawn last frame, in world coordinates */
  private deviceButtons: (DeviceButtonRef & { x0: number; y0: number; x1: number; y1: number })[] = [];
  /** button of a panel under the mouse */
  hoverButton?: DeviceButtonRef;
  /** where the description / attachments marks were drawn last frame, in world coordinates */
  private marks: (MarkRef & { x0: number; y0: number; x1: number; y1: number })[] = [];

  /** the blurred halo layer: additive on dark themes, plain and faint on light ones */
  private glowLayer = new Container();

  constructor(private detail: boolean) {
    const glow = this.glowLayer;
    glow.addChild(this.glowG);
    this.blur = new BlurFilter({ strength: 18, quality: 3 });
    glow.filters = [this.blur];
    this.root.addChild(this.orbitG, glow, this.linkG, this.partG, this.glyphLayer, this.nodeG, this.flashG, this.labelLayer);
  }

  pos(id: number): P | undefined {
    return this.disp.get(id);
  }

  /** Was this particle's text cut to fit? (Then the full text is shown on hover.) */
  isCut(id: number): boolean {
    return this.fitted.get(id)?.cut ?? false;
  }

  /**
   * Whole lines of `txt` that fit into maxW × maxH at the style's size, "…" at the end if cut.
   * The font is never shrunk below readable: long text is cut, the full one is in the tooltip.
   */
  private fit(id: number, txt: string, style: TextStyle, maxW: number, maxH: number): string {
    const key = `${txt}|${maxW | 0}|${maxH | 0}|${style.fontSize}|${style.fontFamily}`;
    const hit = this.fitted.get(id);
    if (hit?.key === key) return hit.text;
    const m = CanvasTextMetrics.measureText(txt, style, undefined, true);
    const allowed = Math.max(1, Math.floor(maxH / m.lineHeight));
    let out = txt;
    let cut = false;
    if (m.lines.length > allowed) {
      cut = true;
      const lines = m.lines.slice(0, allowed);
      let last = lines[allowed - 1].trimEnd();
      while (last && CanvasTextMetrics.measureText(last + "…", style, undefined, false).width > maxW) {
        last = last.slice(0, -1).trimEnd();
      }
      lines[allowed - 1] = last + "…";
      out = lines.join("\n");
    }
    this.fitted.set(id, { key, text: out, cut });
    return out;
  }

  /** Link handle: on the side of the particle that faces the other side of the sphere. */
  handlePos(n: QNode): P | undefined {
    const p = this.disp.get(n.id);
    // notes and stores have no handle: a vector to them is pulled out of the panel or console they feed
    if (!p || !inSphere(n.particle) || n.particle === "neutron" || n.particle === "store") return undefined;
    const { w } = half(n);
    // solutions and panels face the main field on their left
    return n.particle === "proton" || isDevice(n.particle) ? { x: p.x - w, y: p.y } : { x: p.x + w, y: p.y };
  }

  linkHit(x: number, y: number, zoom: number): LinkRef | undefined {
    const reach = 7 / Math.max(zoom, 0.25);
    let best: LinkRef | undefined;
    let bestD = reach;
    for (const l of this.linkPaths) {
      for (let i = 0; i + 1 < l.pts.length; i++) {
        const d = segDist(x, y, l.pts[i], l.pts[i + 1]);
        if (d < bestD) {
          bestD = d;
          best = { from: l.from, to: l.to };
        }
      }
    }
    return best;
  }

  /** A button of a panel on the map under the point. */
  deviceHit(x: number, y: number): DeviceButtonRef | undefined {
    const b = this.deviceButtons.find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
    return b && { node: b.node, button: b.button };
  }

  markHit(x: number, y: number): MarkRef | undefined {
    const m = this.marks.find((m) => x >= m.x0 && x <= m.x1 && y >= m.y0 && y <= m.y1);
    return m && { id: m.id, mark: m.mark };
  }

  /** Centre of a description / attachments mark or of the avatar as drawn last frame, in world coordinates. */
  markCenter(id: number, mark: MarkRef["mark"]): P | undefined {
    const m = this.marks.find((m) => m.id === id && m.mark === mark);
    return m && { x: (m.x0 + m.x1) / 2, y: (m.y0 + m.y1) / 2 };
  }

  growHit(x: number, y: number): GrowRef | undefined {
    const b = this.growButtons.find((b) => Math.hypot(b.x - x, b.y - y) < b.r * 1.3);
    return b && { nucleus: b.nucleus, particle: b.particle };
  }

  handleHit(u: Universe, x: number, y: number, zoom: number): number | undefined {
    const reach = 11 / Math.max(zoom, 0.25);
    for (const n of u.nodes) {
      const h = this.handlePos(n);
      if (h && Math.hypot(h.x - x, h.y - y) < reach) return n.id;
    }
    return undefined;
  }

  /** Bounds of the universe in world coordinates. */
  bounds(u: Universe) {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const n of u.nodes) {
      const { w, h } = half(n);
      x0 = Math.min(x0, n.pos[0] - w - 30);
      y0 = Math.min(y0, n.pos[1] - h - 30);
      x1 = Math.max(x1, n.pos[0] + w + 30);
      y1 = Math.max(y1, n.pos[1] + h + 30);
    }
    if (!isFinite(x0)) return { x0: -100, y0: -100, x1: 100, y1: 100 };
    return { x0, y0, x1, y1 };
  }

  /**
   * Box around the displayed members of a side sphere of a nucleus: its notes, panels and consoles, its
   * stores (`data`, the sphere below) or its links to other nuclei' elements (`linked`, below that).
   */
  infoRect(u: Universe, nucleus: number, zone: Zone = "info"): Rect | undefined {
    let r: Rect | undefined;
    for (const n of u.nodes) {
      if (n.orbit !== nucleus || zoneOf(n) !== zone) continue;
      const p = this.disp.get(n.id);
      if (!p) continue;
      const { w, h } = half(n);
      const b = { x0: p.x - w - INFO_PAD, y0: p.y - h - INFO_PAD, x1: p.x + w + INFO_PAD, y1: p.y + h + INFO_PAD };
      r = r ? { x0: Math.min(r.x0, b.x0), y0: Math.min(r.y0, b.y0), x1: Math.max(r.x1, b.x1), y1: Math.max(r.y1, b.y1) } : b;
    }
    return r;
  }

  /** Side sphere (of notes, of data or of links) under the point (empty space inside its frame) and its nucleus. */
  zoneHit(u: Universe, x: number, y: number): { nucleus: number; zone: Zone } | undefined {
    for (const g of u.nodes) {
      if (g.particle !== "goal") continue;
      for (const zone of ZONES) {
        const r = this.infoRect(u, g.id, zone);
        if (r && x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return { nucleus: g.id, zone };
      }
    }
    return undefined;
  }

  /** Box of a nucleus' main sphere as computed by the backend, moved along while the user drags it. */
  orbitRect(info: UniverseInfo | undefined, nucleus: number): Rect | undefined {
    const r = info?.orbit[nucleus];
    const sd = this.stageDrag;
    if (!r || sd?.nucleus !== nucleus) return r;
    return { x0: r.x0 + sd.dx, y0: r.y0 + sd.dy, x1: r.x1 + sd.dx, y1: r.y1 + sd.dy };
  }

  /** Nucleus whose main sphere has the point in its empty space (the innermost one if spheres overlap). */
  stageHit(u: Universe, info: UniverseInfo | undefined, x: number, y: number): number | undefined {
    let best: { id: number; area: number } | undefined;
    for (const g of u.nodes) {
      if (g.particle !== "goal") continue;
      const r = info?.orbit[g.id];
      if (!r || x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) continue;
      const area = (r.x1 - r.x0) * (r.y1 - r.y0);
      if (!best || area < best.area) best = { id: g.id, area };
    }
    return best?.id;
  }

  /** Nucleus whose field (main sphere or its side sphere of notes) contains the point. */
  sphereHit(u: Universe, info: UniverseInfo | undefined, x: number, y: number): number | undefined {
    for (const g of u.nodes) {
      if (g.particle !== "goal") continue;
      const r = info?.orbit[g.id];
      if (r && x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return g.id;
    }
    return this.zoneHit(u, x, y)?.nucleus;
  }

  hit(u: Universe, x: number, y: number): number | undefined {
    let best: QNode | undefined;
    for (const n of u.nodes) {
      const p = this.disp.get(n.id);
      if (!p) continue;
      if (inside(n, p, x, y) && (!best || best.particle !== "goal")) best = n;
    }
    return best?.id;
  }

  draw(u: Universe, info: UniverseInfo | undefined, t: number, dt: number, zoom: number, hl: Highlight = {}) {
    this.glide(u, dt);
    for (const g of [this.orbitG, this.glowG, this.linkG, this.partG, this.nodeG, this.flashG]) g.clear();
    this.blur.strength = this.detail ? theme.glow : theme.glow * 0.45;
    const blend = theme.light ? "normal" : "add";
    for (const layer of [this.glowLayer, this.partG, this.glyphLayer, this.flashG]) layer.blendMode = blend;
    this.glowLayer.alpha = theme.light ? 0.35 : 1;
    this.glyphUsed = 0;
    const byId = new Map(u.nodes.map((n) => [n.id, n]));
    // open solutions that act on nothing (aimed at no problem) blink to ask for a vector
    this.lonely = new Set((info?.idle ?? []).filter((id) => byId.get(id)?.status !== "done"));
    const kinds = new Map<number, SphereKind>(u.nodes.filter((n) => n.particle === "goal").map((g) => [g.id, g.kind ?? "plan"]));
    const w = (px: number) => px / Math.max(zoom, 0.25); // constant-ish screen widths
    // a selected element (not a nucleus) shows where its vectors go: they glow, the rest of the map fades
    const focus = hl.selected !== undefined && byId.get(hl.selected)?.particle !== "goal" ? hl.selected : undefined;
    this.lit = undefined;
    if (focus !== undefined) {
      this.lit = new Set([focus]);
      for (const l of u.links) {
        if (l.type === "orbit" || l.type === "next" || l.type === "inner" || l.type === "ends") continue;
        if (l.from === focus) this.lit.add(l.to);
        if (l.to === focus) this.lit.add(l.from);
      }
    }

    // ---- spheres and the streams into poles ----
    this.growButtons = [];
    for (const g of u.nodes.filter((n) => n.particle === "goal")) {
      this.drawSphere(u, g, info, t, w, hl);
    }

    // ---- links ----
    this.linkPaths = [];
    this.noticeNewLinks(u, byId, t);
    for (const l of u.links) {
      if (l.type === "orbit") continue; // shown by the stem into the sphere
      const a = byId.get(l.from);
      const b = byId.get(l.to);
      const pa = this.disp.get(l.from);
      const pb = this.disp.get(l.to);
      if (!a || !b || !pa || !pb) continue;
      const [col, intensity, reverse, lineMin] = linkFlow(l, a, hasStatus(sphereOf(u, a)));
      const s = edge(a, pa, pb.x - pa.x, pb.y - pa.y);
      const e = edge(b, pb, pa.x - pb.x, pa.y - pb.y);
      const path = route(s, e, 0.1);
      // links that hold the structure of the map: dashed, not selectable
      const structural = l.type === "next" || l.type === "inner" || l.type === "ends";
      const touches = focus !== undefined && (l.from === focus || l.to === focus);
      const faded = focus !== undefined && !touches && !structural;
      this.flow(path, col, faded ? 0 : intensity, reverse, l.from * 7919 + l.to * 104729, t, w, structural, true, faded ? 0.35 : 1, lineMin);
      const born = this.sparks.get(`${l.from}:${l.to}`);
      if (born !== undefined) this.drawSpark(path, a.particle === "proton", t - born, w);
      if (!structural && this.detail) {
        const pts = Array.from({ length: 33 }, (_, i) => path(i / 32));
        this.linkPaths.push({ from: l.from, to: l.to, pts, color: col });
        const same = (r?: LinkRef) => r && r.from === l.from && r.to === l.to;
        if (same(hl.selectedLink) || same(hl.hoveredLink) || (touches && !structural)) {
          const sel = same(hl.selectedLink);
          this.glowG.moveTo(pts[0].x, pts[0].y);
          for (const p of pts) this.glowG.lineTo(p.x, p.y);
          this.glowG.stroke({ width: w(sel ? 10 : 7), color: sel ? theme.mark : col, alpha: sel ? 0.7 : 0.5 });
          this.linkG.moveTo(pts[0].x, pts[0].y);
          for (const p of pts) this.linkG.lineTo(p.x, p.y);
          this.linkG.stroke({ width: w(sel ? 3 : 2.4), color: sel ? theme.mark : col, alpha: 0.95 });
        }
      }
    }

    // ---- nodes (goals on top) ----
    const order = [...u.nodes].sort((a, b) => Number(a.particle === "goal") - Number(b.particle === "goal"));
    this.deviceButtons = [];
    for (const n of order) {
      if (isWindow(n.particle)) this.drawDevice(u.id, n, t, w, hl);
      else if (theme.shape !== "window") this.drawOrb(n, t, w, hl);
      else this.drawWindow(n, t, w, hl);
      if (this.detail && n.avatar) this.drawAvatar(u.id, n, n.avatar, w);
      if (n.ref) this.drawRefFrame(n, w);
    }
    // the elements at the other end of the selected element's vectors
    for (const id of this.lit ?? []) {
      if (id === focus) continue;
      const n = byId.get(id);
      const p = this.disp.get(id);
      if (!n || !p || n.particle === "goal") continue;
      this.outline(n, p, w(7));
      this.nodeG.stroke({ width: w(2), color: theme.mark, alpha: 0.8 });
    }
    this.flashBlocks(byId, t);
    this.drawDebris(dt, w);
    if (this.linkDrag) this.drawLinkDrag(u, byId, t, w, hl);
    this.syncLabels(u, kinds, w, info?.unknown ?? []);
    for (let i = this.glyphUsed; i < this.glyphs.length; i++) this.glyphs[i].visible = false;
  }

  /** Start a spark for every link between an impulse and a block that appeared since the last frame. */
  private noticeNewLinks(u: Universe, byId: Map<number, QNode>, t: number) {
    for (const [key, born] of this.sparks) if (t - born > SPARK_TIME) this.sparks.delete(key);
    const keys = new Set(u.links.map((l) => `${l.from}:${l.to}`));
    const seen = this.seenLinks;
    // the first frame of a universe (or another universe shown) is not a new connection
    if (this.detail && seen && seen.universe === u.id) {
      for (const l of u.links) {
        const key = `${l.from}:${l.to}`;
        if (seen.keys.has(key)) continue;
        const pair = [byId.get(l.from)?.particle, byId.get(l.to)?.particle];
        if (pair.includes("proton") && pair.includes("electron")) this.sparks.set(key, t);
      }
    }
    this.seenLinks = { universe: u.id, keys };
  }

  /**
   * "Impulse meets block": a bright clot runs along the link from the impulse to the block,
   * then a ring flashes out around the block. `age` is seconds since the link appeared.
   */
  private drawSpark(path: Path, fromImpulse: boolean, age: number, w: (px: number) => number) {
    const at = (k: number) => path(fromImpulse ? k : 1 - k);
    const RUN = SPARK_RUN;
    if (age < RUN) {
      const k = age / RUN;
      const head = 1 - (1 - k) * (1 - k); // eases out into the block
      const col = lerpColor(BASE.proton, BASE.electron, head);
      // a short tail behind the clot
      const tail = Math.max(0, head - 0.18);
      const p0 = at(tail);
      this.glowG.moveTo(p0.x, p0.y);
      for (let i = 1; i <= 8; i++) {
        const p = at(tail + ((head - tail) * i) / 8);
        this.glowG.lineTo(p.x, p.y);
      }
      this.glowG.stroke({ width: w(6), color: col, alpha: 0.8 });
      const p = at(head);
      this.glowG.circle(p.x, p.y, w(9)).fill({ color: col, alpha: 0.9 });
      this.partG.circle(p.x, p.y, w(3.5)).fill({ color: theme.mark, alpha: 0.95 });
    }
    // the whole link glows a little while it is fresh
    const fade = 1 - age / SPARK_TIME;
    const pts = Array.from({ length: 21 }, (_, i) => at(i / 20));
    this.glowG.moveTo(pts[0].x, pts[0].y);
    for (const q of pts) this.glowG.lineTo(q.x, q.y);
    this.glowG.stroke({ width: w(5), color: BASE.proton, alpha: 0.35 * fade });
    // impact at the block
    if (age >= RUN * 0.85) {
      const k = Math.min(1, (age - RUN * 0.85) / (SPARK_TIME - RUN * 0.85));
      const e = at(1);
      const ring = w(10 + 46 * (1 - (1 - k) * (1 - k)));
      this.glowG.circle(e.x, e.y, ring).stroke({ width: w(6 * (1 - k) + 1), color: BASE.electron, alpha: 0.8 * (1 - k) });
      this.partG.circle(e.x, e.y, ring * 0.75).stroke({ width: w(2 * (1 - k) + 0.5), color: BASE.proton, alpha: 0.7 * (1 - k) });
    }
  }

  /** The block a new impulse link runs into blinks twice when the spark reaches it. */
  private flashBlocks(byId: Map<number, QNode>, t: number) {
    for (const [key, born] of this.sparks) {
      const age = t - born - SPARK_RUN * 0.85;
      if (age < 0) continue;
      const [from, to] = key.split(":").map(Number);
      const block = byId.get(from)?.particle === "electron" ? byId.get(from) : byId.get(to);
      const p = block && this.disp.get(block.id);
      if (!block || !p) continue;
      const k = Math.min(1, age / (SPARK_TIME - SPARK_RUN * 0.85));
      const blink = Math.abs(Math.sin(k * Math.PI * 2)) * (1 - k); // two pulses, the second weaker
      if (blink < 0.01) continue;
      const { w: hw, h: hh } = half(block);
      const col = lerpColor(BASE.electron, theme.mark, 0.5);
      if (theme.shape === "window") {
        this.flashG.roundRect(p.x - hw, p.y - hh, hw * 2, hh * 2, Math.min(hw, hh) * 0.2).fill({ color: col, alpha: 0.55 * blink });
      } else {
        this.flashG.circle(p.x, p.y, hw).fill({ color: col, alpha: 0.55 * blink });
      }
    }
  }

  private glide(u: Universe, dt: number) {
    const k = 1 - Math.exp(-dt * 7);
    const alive = new Set<number>();
    for (const n of u.nodes) {
      alive.add(n.id);
      const target = { x: n.pos[0], y: n.pos[1] };
      let p = this.disp.get(n.id);
      if (!p) {
        // new particle grows out of its parent
        const from = n.parent !== undefined ? this.disp.get(n.parent) : undefined;
        p = from ? { ...from } : target;
        this.disp.set(n.id, p);
      }
      if (this.drag?.id === n.id) {
        p.x = this.drag.x;
        p.y = this.drag.y;
        continue;
      }
      const zd = this.infoDrag;
      if (zd && n.orbit === zd.nucleus && zoneOf(n) === zd.zone) {
        target.x += zd.dx;
        target.y += zd.dy;
      }
      const sd = this.stageDrag;
      // the sphere moves without its nucleus and outcomes
      if (sd && n.orbit === sd.nucleus && n.particle !== "outcome") {
        target.x += sd.dx;
        target.y += sd.dy;
      }
      p.x += (target.x - p.x) * k;
      p.y += (target.y - p.y) * k;
    }
    const same = this.shownUniverse === u.id;
    if (!same) this.debris = [];
    for (const [id, p] of [...this.disp]) {
      if (alive.has(id)) continue;
      const gone = this.lastNodes.get(id);
      if (same && gone && this.detail) this.shatter(gone, p);
      this.disp.delete(id);
    }
    this.shownUniverse = u.id;
    this.lastNodes = new Map(u.nodes.map((n) => [n.id, n]));
  }

  /** A removed particle falls apart into fragments of its colour, flying out from where it was. */
  private shatter(n: QNode, p: P) {
    const { w: hw, h: hh } = half(n);
    const col = color(n);
    const count = Math.round(Math.min(48, 14 + (hw * hh) / 40));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random());
      const x = theme.shape === "window" ? (Math.random() * 2 - 1) * hw : Math.cos(a) * d * hw;
      const y = theme.shape === "window" ? (Math.random() * 2 - 1) * hh : Math.sin(a) * d * hh;
      const len = Math.hypot(x, y) || 1;
      const speed = 40 + Math.random() * 110;
      this.debris.push({
        x: p.x + x,
        y: p.y + y,
        vx: (x / len) * speed + (Math.random() - 0.5) * 30,
        vy: (y / len) * speed + (Math.random() - 0.5) * 30,
        size: 1.5 + Math.random() * 3,
        life: DEBRIS_TIME * (0.6 + Math.random() * 0.4),
        age: 0,
        color: Math.random() < 0.2 ? lerpColor(col, theme.mark, 0.6) : col,
      });
    }
  }

  private drawDebris(dt: number, w: (px: number) => number) {
    const drag = Math.exp(-dt * 2.5);
    this.debris = this.debris.filter((d) => (d.age += dt) < d.life);
    for (const d of this.debris) {
      d.vx *= drag;
      d.vy *= drag;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      const k = 1 - d.age / d.life;
      this.flashG.circle(d.x, d.y, Math.max(w(0.6), d.size * k)).fill({ color: d.color, alpha: 0.9 * k });
    }
  }

  private drawSphere(
    u: Universe,
    nucleus: QNode,
    info: UniverseInfo | undefined,
    t: number,
    w: (px: number) => number,
    hl: Highlight,
  ) {
    const r = this.orbitRect(info, nucleus.id);
    const gp = this.disp.get(nucleus.id);
    if (!r || !gp) return;
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    // a nucleus with nothing said against it yet stays half-way in colour: its "100%" means nothing
    const p = info?.unknown.includes(nucleus.id) ? 0.5 : (info?.odds[nucleus.id] ?? 0.5);
    const tint = lerpColor(BRANCH.fail, BRANCH.success, p);
    const main = this.sphereOutline(r, this.dropTarget === nucleus.id ? theme.mark : tint, t, w, 1);
    const top = main.top;
    if (theme.sphere === "frame" && this.detail) this.sphereLabel(nucleus, info, main.x0 + 8, main.y0 + 6, tint, w);
    if (this.detail) this.drawGrowButtons(nucleus.id, main.x1, main.y0, w, hl);

    // side sphere of neutral information, tied to the main one by a dashed line
    const ir = this.infoRect(u, nucleus.id);
    if (ir) {
      const side = this.sphereOutline(ir, BASE.neutron, t, w, 0.7);
      if (this.detail) this.drawGrowButtons(nucleus.id, side.x1, side.y0, w, hl, ["neutron", "pult", "console", "store"]);
      this.tie(main, cx, cy, ir, side, w);
    }
    // side sphere of data (the stores), below the notes: its own frame, tied to the main sphere too
    const dr = this.infoRect(u, nucleus.id, "data");
    if (dr) {
      const side = this.sphereOutline(dr, BASE.neutron, t, w, 0.7);
      if (this.detail) this.drawGrowButtons(nucleus.id, side.x1, side.y0, w, hl, ["store"]);
      this.tie(main, cx, cy, dr, side, w);
    }
    // side sphere of links to other nuclei' notes, consoles and stores: in the colour of marks, so it
    // reads as borrowed, not as this nucleus' own
    const lr = this.infoRect(u, nucleus.id, "linked");
    if (lr) {
      const side = this.sphereOutline(lr, theme.mark, t, w, 0.7);
      if (this.detail) this.zoneCaption(nucleus.id, tr("Связанное"), side.x0 + 8, side.y0 + 4, w);
      this.tie(main, cx, cy, lr, side, w);
    }

    // stem: nucleus → top of the sphere
    const from = { x: gp.x, y: gp.y + half(nucleus).h };
    this.flow(route(from, top, 0, true), BASE.goal, 0.5, false, nucleus.id * 31, t, w, false, false);

    // feeding: every particle sends its own stream into its pole —
    // plus particles into the positive pole, minus particles into the negative one
    const poles = u.nodes.filter((n) => n.particle === "outcome" && n.orbit === nucleus.id);
    const positive = poles.find((o) => o.branch !== "fail");
    const negative = poles.find((o) => o.branch === "fail");
    const withStatus = hasStatus(nucleus);
    // a solution aimed at no problem acts on nothing and sends no stream (an argument "for" in a check does)
    const idle = new Set(info?.idle ?? []);
    let i = 0;
    for (const m of u.nodes) {
      if (m.orbit !== nucleus.id || (m.particle !== "proton" && m.particle !== "electron")) continue;
      if (m.particle === "proton" && idle.has(m.id)) continue;
      const pole = m.particle === "proton" ? positive : negative;
      const mp = this.disp.get(m.id);
      const op = pole && this.disp.get(pole.id);
      if (!pole || !mp || !op) continue;
      const k = m.particle === "proton" ? strength(m, withStatus) * (info?.inner[m.id] ?? 1) : (info?.weight[m.id] ?? m.energy);
      const side = m.particle === "proton" ? 1 : -1;
      const start = { x: mp.x, y: mp.y + half(m).h };
      const end = { x: op.x + side * -half(pole).w * 0.3, y: op.y - half(pole).h };
      const col = m.particle === "proton" ? color(m) : BASE.electron;
      // traces leave the sphere at slightly different heights so they do not merge
      const path = route(start, end, side * -0.12, true, 0.55 + 0.08 * (i++ % 4));
      this.feed(path, col, k, w, this.lit && !this.lit.has(m.id) ? 0.2 : 1);
    }
  }

  /** Buttons −, +, 0 (or the given ones) above the top-right corner of a sphere, drawn like little particles of the theme. */
  private drawGrowButtons(
    nucleus: number,
    right: number,
    top: number,
    screen: (px: number) => number,
    hl: Highlight,
    buttons: Particle[] = GROW_BUTTONS,
  ) {
    // below 50% zoom the buttons shrink with the map instead of growing over the nucleus above the sphere
    const w = (px: number) => Math.min(screen(px), px * 2);
    const r = w(9);
    const step = w(25);
    const y = top - w(16);
    buttons.forEach((particle, i) => {
      const x = right - r - (buttons.length - 1 - i) * step;
      const c = particleColor(particle);
      const on = hl.hoveredGrow?.nucleus === nucleus && hl.hoveredGrow.particle === particle;
      this.growButtons.push({ nucleus, particle, x, y, r });
      if (on) this.glowG.circle(x, y, r * 2).fill({ color: c, alpha: 0.8 });
      if (theme.shape === "window") this.nodeG.rect(x - r, y - r, r * 2, r * 2);
      else this.nodeG.circle(x, y, r);
      this.nodeG.fill({ color: on ? c : theme.body, alpha: on ? 1 : 0.85 }).stroke({ width: w(on ? 2 : 1.4), color: c, alpha: on ? 1 : 0.8 });
      // the sign itself: − / + / 0
      const s = r * 0.5;
      const ink = on ? theme.body : c;
      if (particle === "neutron") this.nodeG.ellipse(x, y, s * 0.6, s * 0.9);
      else if (particle === "pult") {
        // rows of buttons
        for (const dy of [-0.6, 0, 0.6]) this.nodeG.moveTo(x - s, y + s * dy).lineTo(x + s, y + s * dy);
      } else if (particle === "store") {
        // a cylinder: its top and two seams
        this.nodeG.ellipse(x, y - s * 0.6, s * 0.8, s * 0.3);
        this.nodeG.moveTo(x - s * 0.8, y - s * 0.6).lineTo(x - s * 0.8, y + s * 0.6);
        this.nodeG.moveTo(x + s * 0.8, y - s * 0.6).lineTo(x + s * 0.8, y + s * 0.6);
        this.nodeG.moveTo(x - s * 0.8, y + s * 0.6).lineTo(x + s * 0.8, y + s * 0.6);
      } else if (particle === "console") {
        // a prompt: > _
        this.nodeG.moveTo(x - s * 0.8, y - s * 0.6).lineTo(x - s * 0.1, y).lineTo(x - s * 0.8, y + s * 0.6);
        this.nodeG.moveTo(x + s * 0.1, y + s * 0.6).lineTo(x + s * 0.9, y + s * 0.6);
      } else {
        this.nodeG.moveTo(x - s, y).lineTo(x + s, y);
        if (particle === "proton") this.nodeG.moveTo(x, y - s).lineTo(x, y + s);
      }
      this.nodeG.stroke({ width: w(1.8), color: ink });
    });
  }

  /** A stream into a pole: a still dotted trace, so it does not read as a link between particles. */
  private feed(path: Path, col: number, intensity: number, w: (px: number) => number, fade = 1) {
    const gap = w(7);
    // even a zero force (a planned solution) leaves a clearly visible trace
    const r = w(1.6 + intensity * 1.0);
    const alpha = Math.min(0.9, 0.5 + 0.4 * intensity) * fade;
    let prev = path(0);
    let run = gap; // a dot right at the start
    for (let i = 1; i <= 80; i++) {
      const cur = path(i / 80);
      run += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      if (run >= gap) {
        this.linkG.circle(cur.x, cur.y, r).fill({ color: col, alpha });
        run = 0;
      }
      prev = cur;
    }
  }

  /** Dashed line from the main sphere (box `main`, centre cx, cy) to a side sphere (box `r`, outline `side`). */
  private tie(main: Rect, cx: number, cy: number, r: Rect, side: Rect, w: (px: number) => number) {
    const toRight = (r.x0 + r.x1) / 2 >= cx;
    const a = { x: toRight ? main.x1 : main.x0, y: cy };
    const b = { x: toRight ? side.x0 : side.x1, y: (r.y0 + r.y1) / 2 };
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 0; d < len; d += 14) {
      const s0 = d / len;
      const s1 = Math.min(len, d + 7) / len;
      this.orbitG.moveTo(a.x + (b.x - a.x) * s0, a.y + (b.y - a.y) * s0);
      this.orbitG.lineTo(a.x + (b.x - a.x) * s1, a.y + (b.y - a.y) * s1);
    }
    this.orbitG.stroke({ width: w(1.2), color: BASE.neutron, alpha: 0.5 });
  }

  /** Dashed outline of a sphere around the box r (ellipse or network frame, by theme); returns its extent. */
  private sphereOutline(r: Rect, tint: number, t: number, w: (px: number) => number, alpha: number) {
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    if (theme.sphere === "ellipse") {
      // dashed, slowly rotating ellipse
      const rx = ((r.x1 - r.x0) / 2) * 1.12;
      const ry = ((r.y1 - r.y0) / 2) * 1.18;
      const segs = 72;
      const rot = t * 0.05;
      for (let i = 0; i < segs; i += 2) {
        const a0 = (i / segs) * Math.PI * 2 + rot;
        const a1 = ((i + 1.2) / segs) * Math.PI * 2 + rot;
        this.orbitG.moveTo(cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry);
        this.orbitG.lineTo(cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry);
      }
      this.orbitG.stroke({ width: w(1.6), color: tint, alpha: 0.6 * alpha });
      this.glowG.ellipse(cx, cy, rx * 0.9, ry * 0.9).fill({ color: tint, alpha: 0.025 });
      return { top: { x: cx, y: cy - ry }, x0: cx - rx, y0: cy - ry, x1: cx + rx, y1: cy + ry };
    }
    // network segment: dashed frame with solid corner brackets, a little "marching ants"
    const pad = 18;
    const x0 = r.x0 - pad;
    const y0 = r.y0 - pad;
    const x1 = r.x1 + pad;
    const y1 = r.y1 + pad;
    const dash = 10;
    const shift = (t * 14) % (dash * 2);
    const side = (ax: number, ay: number, bx: number, by: number) => {
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = -shift; d < len; d += dash * 2) {
        const s0 = Math.max(0, d) / len;
        const s1 = Math.min(len, d + dash) / len;
        if (s1 <= s0) continue;
        this.orbitG.moveTo(ax + (bx - ax) * s0, ay + (by - ay) * s0);
        this.orbitG.lineTo(ax + (bx - ax) * s1, ay + (by - ay) * s1);
      }
    };
    side(x0, y0, x1, y0);
    side(x1, y0, x1, y1);
    side(x1, y1, x0, y1);
    side(x0, y1, x0, y0);
    this.orbitG.stroke({ width: w(1.2), color: tint, alpha: 0.45 * alpha });
    const c = 16;
    for (const [x, y, sx, sy] of [
      [x0, y0, 1, 1],
      [x1, y0, -1, 1],
      [x1, y1, -1, -1],
      [x0, y1, 1, -1],
    ]) {
      this.orbitG.moveTo(x + sx * c, y).lineTo(x, y).lineTo(x, y + sy * c);
    }
    this.orbitG.stroke({ width: w(2.2), color: tint, alpha: 0.9 * alpha });
    this.orbitG.rect(x0, y0, x1 - x0, y1 - y0).fill({ color: tint, alpha: 0.02 });
    return { top: { x: cx, y: y0 }, x0, y0, x1, y1 };
  }

  /** A small caption at the top-left corner inside a side sphere (one per nucleus: its sphere of links). */
  private zoneCaption(nucleus: number, txt: string, x: number, y: number, w: (px: number) => number) {
    let l = this.zoneLabels.get(nucleus);
    if (!l) {
      l = new Text({ text: "", style: { fontFamily: theme.font, fontSize: 11 }, resolution: 3 });
      this.labelLayer.addChild(l);
      this.zoneLabels.set(nucleus, l);
    }
    if (l.text !== txt) l.text = txt;
    if (l.style.fontFamily !== theme.font) l.style.fontFamily = theme.font;
    l.style.fill = theme.mark;
    l.scale.set(w(1));
    l.position.set(x, y);
    this.zoneUsed.add(nucleus);
  }

  /** A link to another nucleus' element: a dashed frame around it in the colour of marks (of failure when its original is gone). */
  private drawRefFrame(n: QNode, w: (px: number) => number) {
    const p = this.disp.get(n.id);
    if (!p || !n.ref) return;
    const { w: hw, h: hh } = half(n);
    const x0 = p.x - hw - REF_PAD;
    const y0 = p.y - hh - REF_PAD;
    const x1 = p.x + hw + REF_PAD;
    const y1 = p.y + hh + REF_PAD;
    const dash = w(6);
    const side = (ax: number, ay: number, bx: number, by: number) => {
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d < len; d += dash * 2) {
        const e = Math.min(len, d + dash);
        this.nodeG.moveTo(ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len);
        this.nodeG.lineTo(ax + ((bx - ax) * e) / len, ay + ((by - ay) * e) / len);
      }
    };
    side(x0, y0, x1, y0);
    side(x1, y0, x1, y1);
    side(x1, y1, x0, y1);
    side(x0, y1, x0, y0);
    this.nodeG.stroke({ width: w(1.4), color: n.ref.gone ? BRANCH.fail : theme.mark, alpha: 0.85 });
  }

  private sphereLabel(g: QNode, info: UniverseInfo | undefined, x: number, y: number, c: number, w: (px: number) => number) {
    let l = this.sphereLabels.get(g.id);
    if (!l) {
      l = new Text({ text: "", style: { fontFamily: theme.font, fontSize: 11, fill: c }, resolution: 3 });
      this.labelLayer.addChild(l);
      this.sphereLabels.set(g.id, l);
    }
    const stage = (info?.stage[g.id] ?? 0) + 1;
    const p = info?.unknown.includes(g.id) ? "?" : `${Math.round((info?.odds[g.id] ?? 0.5) * 100)}%`;
    const txt = `contour://core-${stage}   p(exit 0) = ${p}`;
    if (l.text !== txt) l.text = txt;
    if (l.style.fontFamily !== theme.font) l.style.fontFamily = theme.font;
    l.style.fill = c;
    l.scale.set(w(1));
    l.position.set(x, y);
  }

  /** A line with an arrow head and charges running along it. */
  private flow(
    path: Path,
    col: number,
    intensity: number,
    reverse: boolean,
    seed: number,
    t: number,
    w: (px: number) => number,
    dashed: boolean,
    arrow = true,
    lineAlpha = 1,
    lineMin = 0,
  ) {
    const steps = theme.link === "curve" ? 20 : 40;
    for (let i = 0; i < steps; i++) {
      if (dashed && i % 2) continue;
      const a = path(i / steps);
      const b = path((i + 1) / steps);
      if (i === 0 || dashed) this.linkG.moveTo(a.x, a.y);
      this.linkG.lineTo(b.x, b.y);
    }
    const line = Math.max(intensity, lineMin);
    this.linkG.stroke({ width: w(1 + line * 1.5), color: col, alpha: (0.18 + 0.3 * line) * lineAlpha });

    if (arrow && this.detail) {
      const e = path(1);
      const back = path(0.97);
      const dx = back.x - e.x;
      const dy = back.y - e.y;
      const len = Math.hypot(dx, dy) || 1;
      const bx = (dx / len) * w(10);
      const by = (dy / len) * w(10);
      this.linkG.poly([e.x, e.y, e.x + bx - by * 0.5, e.y + by + bx * 0.5, e.x + bx + by * 0.5, e.y + by - bx * 0.5]);
      this.linkG.fill({ color: col, alpha: 0.75 * lineAlpha });
    }

    if (intensity < 0.03) return;
    const count = 1 + Math.round(intensity * 4);
    const speed = 0.12 + 0.45 * intensity;
    const phase = (seed % 1000) / 1000;
    const r = w(2.6);
    const packets = theme.glyphs && this.detail;
    const ants = theme.ants && this.detail;
    const crabs = theme.crabs && this.detail;
    for (let i = 0; i < count; i++) {
      let q = (t * speed + phase + i / count) % 1;
      if (reverse) q = 1 - q;
      const p = path(q);
      if (ants) {
        const ahead = path(reverse ? Math.max(0, q - 0.01) : Math.min(1, q + 0.01));
        this.ant(p.x, p.y, ahead.x - p.x, ahead.y - p.y, r, col, t * (6 + speed * 20) + i * 1.7);
        continue;
      }
      if (crabs) {
        const ahead = path(reverse ? Math.max(0, q - 0.01) : Math.min(1, q + 0.01));
        this.crab(p.x, p.y, ahead.x - p.x, ahead.y - p.y, r, col, t * (6 + speed * 20) + i * 1.7);
        continue;
      }
      this.glowG.circle(p.x, p.y, r * 4).fill({ color: col, alpha: 0.5 });
      for (let j = 3; j >= 1; j--) {
        const qq = reverse ? Math.min(1, q + j * 0.014) : Math.max(0, q - j * 0.014);
        const tp = path(qq);
        if (packets) this.partG.rect(tp.x - r * 0.6, tp.y - r * 0.6, r * 1.2, r * 1.2).fill({ color: col, alpha: 0.4 - j * 0.1 });
        else this.partG.circle(tp.x, tp.y, r * (1 - j * 0.22)).fill({ color: col, alpha: 0.45 - j * 0.12 });
      }
      if (packets && theme.cursors) {
        // a block cursor of an old phosphor screen travelling down the trace, blinking as it goes
        const on = Math.sin(t * 7 + i * 2.1 + seed) > -0.3;
        this.partG.rect(p.x - r * 0.75, p.y - r * 1.25, r * 1.5, r * 2.5).fill({ color: col, alpha: on ? 1 : 0.35 });
      } else if (packets) {
        // a 0/1 bit travelling down the trace
        const g = this.nextGlyph();
        const bit = (seed + i + Math.floor(t * speed + phase + i / count)) % 2 ? "1" : "0";
        if (g.text !== bit) g.text = bit;
        g.tint = col;
        g.scale.set(w(1));
        g.position.set(p.x, p.y);
      } else {
        this.partG.circle(p.x, p.y, r).fill({ color: col });
        this.partG.circle(p.x, p.y, r * 0.45).fill({ color: theme.mark, alpha: 0.85 });
      }
    }
  }

  /** An ant at (x, y) heading along (dx, dy): abdomen, thorax, head, six swinging legs, two antennae. */
  private ant(x: number, y: number, dx: number, dy: number, r: number, col: number, gait: number) {
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // left-hand normal
    const nx = -uy;
    const ny = ux;
    const at = (along: number, side: number) => ({ x: x + ux * along + nx * side, y: y + uy * along + ny * side });
    const g = this.linkG;
    const body = lerpColor(col, theme.bg, 0.15);
    this.glowG.circle(x, y, r * 2.5).fill({ color: col, alpha: 0.2 });

    // legs: tripod gait — front and back legs of one side swing with the middle leg of the other
    const swing = Math.sin(gait) * r * 0.55;
    for (const side of [-1, 1]) {
      for (const [k, root] of [[-1, -0.25], [0, 0], [1, 0.25]] as const) {
        const s = (k === 0 ? -side : side) * swing;
        const from = at(root * r, 0);
        const knee = at(root * r + k * r * 0.5 + s * 0.5, side * r * 1.1);
        const foot = at(root * r + k * r * 1.1 + s, side * r * 1.8);
        g.moveTo(from.x, from.y).lineTo(knee.x, knee.y).lineTo(foot.x, foot.y);
      }
    }
    // antennae
    for (const side of [-1, 1]) {
      const from = at(r * 1.5, side * r * 0.2);
      const tip = at(r * 2.6, side * r * (0.9 + 0.15 * Math.sin(gait * 0.7 + side)));
      g.moveTo(from.x, from.y).lineTo(tip.x, tip.y);
    }
    g.stroke({ width: Math.max(0.6, r * 0.22), color: body, alpha: 0.9 });

    const abdomen = at(-r * 1.5, 0);
    const head = at(r * 1.15, 0);
    g.circle(abdomen.x, abdomen.y, r * 0.95).fill({ color: body, alpha: 0.95 });
    g.circle(x, y, r * 0.55).fill({ color: body, alpha: 0.95 });
    g.circle(head.x, head.y, r * 0.62).fill({ color: body, alpha: 0.95 });
  }

  /** A crab at (x, y) scuttling sideways along (dx, dy): shell, four legs a side, two claws, eye stalks. */
  private crab(x: number, y: number, dx: number, dy: number, r: number, col: number, gait: number) {
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // the crab faces the left-hand normal and walks along its own side
    const nx = -uy;
    const ny = ux;
    const at = (along: number, front: number) => ({ x: x + ux * along + nx * front, y: y + uy * along + ny * front });
    const g = this.linkG;
    const body = lerpColor(col, theme.bg, 0.15);
    this.glowG.circle(x, y, r * 2.5).fill({ color: col, alpha: 0.2 });

    // legs: four a side, neighbours swing in opposite phase
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const s = Math.sin(gait + k * Math.PI + (side > 0 ? 0 : Math.PI / 2)) * r * 0.35;
        const front = r * (0.45 - k * 0.32);
        const from = at(side * r * 0.9, front);
        const knee = at(side * r * 1.6, front + r * 0.35 + s);
        const foot = at(side * r * 2.1, front - r * 0.45 + s);
        g.moveTo(from.x, from.y).lineTo(knee.x, knee.y).lineTo(foot.x, foot.y);
      }
    }
    // claw arms and eye stalks
    const pinch = 0.25 + 0.15 * Math.sin(gait * 0.5);
    for (const side of [-1, 1]) {
      const from = at(side * r * 0.7, r * 0.6);
      const elbow = at(side * r * 1.35, r * 1.2);
      const claw = at(side * r * 1.0, r * 1.75);
      g.moveTo(from.x, from.y).lineTo(elbow.x, elbow.y).lineTo(claw.x, claw.y);
      const stalk = at(side * r * 0.3, r * 0.85);
      const eye = at(side * r * 0.38, r * 1.3);
      g.moveTo(stalk.x, stalk.y).lineTo(eye.x, eye.y);
    }
    g.stroke({ width: Math.max(0.6, r * 0.24), color: body, alpha: 0.9 });

    // shell: an ellipse wider along the walk
    const shell: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const p = at(Math.cos(a) * r * 1.15, Math.sin(a) * r * 0.85);
      shell.push(p.x, p.y);
    }
    g.poly(shell).fill({ color: body, alpha: 0.95 });
    // claws: two pincer halves opening and closing
    for (const side of [-1, 1]) {
      const c = at(side * r * 1.0, r * 1.9);
      g.circle(c.x, c.y, r * 0.42).fill({ color: body, alpha: 0.95 });
      const tipA = at(side * r * (1.0 - pinch), r * 2.55);
      const tipB = at(side * r * (1.0 + pinch), r * 2.5);
      g.moveTo(c.x, c.y).lineTo(tipA.x, tipA.y).moveTo(c.x, c.y).lineTo(tipB.x, tipB.y);
      g.stroke({ width: Math.max(0.6, r * 0.28), color: body, alpha: 0.95 });
      const eye = at(side * r * 0.38, r * 1.3);
      g.circle(eye.x, eye.y, r * 0.2).fill({ color: theme.text, alpha: 0.9 });
    }
  }

  private nextGlyph(): BitmapText {
    let g = this.glyphs[this.glyphUsed];
    if (!g) {
      g = glyph("0", 13);
      this.glyphLayer.addChild(g);
      this.glyphs.push(g);
    }
    g.visible = true;
    this.glyphUsed++;
    return g;
  }

  /** Pulse and glow of a particle depend on its charge. */
  private pulse(n: QNode, t: number): [number, number] {
    const [glow, freq] =
      n.particle === "electron"
        ? [0.35 + n.energy * 0.6, 1 + n.energy * 3]
        : n.particle === "proton"
          ? [0.15 + force(n) * 0.8, 1.2]
          : n.particle === "goal"
            ? [0.9, 0.6]
            : n.particle === "neutron"
              ? [0.18, 0.4]
              : [0.25 + n.energy * 0.8, 0.5 + n.energy];
    const k = this.lonely.has(n.id) ? blink(t) : 1;
    return [Math.min(1, glow) * k, 1 + 0.06 * Math.sin(t * freq * 2 + n.id * 0.9)];
  }

  private drawOrb(n: QNode, t: number, w: (px: number) => number, hl: Highlight) {
    const p = this.disp.get(n.id);
    if (!p) return;
    const r = radius(n);
    const c = this.tone(n);
    const [glow, pulse] = this.pulse(n, t);

    // halo (blurred, additive)
    this.glowG.circle(p.x, p.y, r * 1.25 * pulse).fill({ color: c, alpha: glow * 0.8 * (this.faded(n) ? 0.25 : 1) });

    const sel = hl.selected === n.id;
    const width = w(sel ? 3.5 : hl.hovered === n.id ? 2.6 : 1.8);
    // nature figures: rings around the particle start outside the figure, not the circle
    let outer = r;
    if (theme.shape === "nature") {
      const fig = natureOutline(n, r, t);
      outer = fig.outer;
      const pts = fig.pts.map((v, i) => v + (i % 2 ? p.y : p.x));
      this.nodeG.poly(pts).fill({ color: theme.body });
      if (n.particle === "goal") this.nodeG.circle(p.x, p.y, r * 0.55 * pulse).fill({ color: c, alpha: 0.12 });
      if (n.particle === "proton") {
        // midrib of the leaf and a short stem
        const R = r * 1.15;
        this.nodeG.moveTo(p.x - R * 0.9, p.y).lineTo(p.x + R * 0.9, p.y).stroke({ width: w(1), color: c, alpha: 0.25 });
        this.nodeG.moveTo(p.x - R, p.y).lineTo(p.x - R - r * 0.25, p.y + r * 0.12).stroke({ width: w(2), color: c, cap: "round" });
      }
      // made by the AI: dashed outline, like the dashed ring of an orb
      const count = pts.length / 2;
      for (let i = 0; i < count; i++) {
        if (n.ai && Math.floor((i * 30) / count) % 2) continue;
        const j = (i + 1) % count;
        this.nodeG.moveTo(pts[i * 2], pts[i * 2 + 1]).lineTo(pts[j * 2], pts[j * 2 + 1]);
      }
      this.nodeG.stroke({ width, color: c, join: "round" });
    } else {
      // body
      this.nodeG.circle(p.x, p.y, r).fill({ color: theme.body });
      if (n.particle === "goal") {
        this.nodeG.circle(p.x, p.y, r * 0.55 * pulse).fill({ color: c, alpha: 0.12 });
      }
      if (n.ai) {
        // dashed rotating ring: made by the AI
        const segs = 30;
        for (let i = 0; i < segs; i += 2) {
          const a0 = (i / segs) * Math.PI * 2 + t * 0.3;
          const a1 = ((i + 1) / segs) * Math.PI * 2 + t * 0.3;
          this.nodeG.moveTo(p.x + Math.cos(a0) * r, p.y + Math.sin(a0) * r);
          this.nodeG.arc(p.x, p.y, r, a0, a1);
        }
        this.nodeG.stroke({ width, color: c });
      } else {
        this.nodeG.circle(p.x, p.y, r).stroke({ width, color: c });
      }
    }

    // charge meter: electron = chance to break the goal, proton = share of a problem it takes away (both 0..1)
    const meter = n.particle === "electron" || n.particle === "proton" ? n.energy : 0;
    if (meter > 0.005) {
      const a0 = -Math.PI / 2;
      const a1 = a0 + Math.min(1, meter) * Math.PI * 2;
      const R = outer + w(5);
      this.nodeG.moveTo(p.x + Math.cos(a0) * R, p.y + Math.sin(a0) * R);
      this.nodeG.arc(p.x, p.y, R, a0, a1);
      this.nodeG.stroke({ width: w(2.6), color: c, cap: "round" });
    }

    if (n.particle === "outcome" && n.final) {
      const R = outer + w(8);
      this.nodeG.roundRect(p.x - R, p.y - R, R * 2, R * 2, w(8)).stroke({ width: w(1.6), color: c });
    }
    if (this.lonely.has(n.id)) {
      this.nodeG.circle(p.x, p.y, outer + w(8)).stroke({ width: w(2), color: theme.warn, alpha: blink(t) });
    }
    if (sel) this.nodeG.circle(p.x, p.y, outer + w(11)).stroke({ width: w(1.2), color: theme.mark, alpha: 0.55 });
    if (hl.linkingFrom === n.id) {
      this.nodeG.circle(p.x, p.y, outer + w(12 + 4 * Math.sin(t * 6))).stroke({ width: w(1.6), color: theme.mark });
    }

    // charge badge
    this.nodeG.circle(p.x + r * 0.72, p.y - r * 0.72, w(10)).fill({ color: c });
    this.drawHandle(n, c, w, hl);
    if (n.offset && this.detail) {
      this.nodeG.circle(p.x + r * 0.72, p.y - r * 0.72 + w(16), w(3)).fill({ color: theme.mark, alpha: 0.7 });
    }
  }

  /** A terminal window: title bar with the file name, text inside, a progress line at the bottom. */
  private drawWindow(n: QNode, t: number, w: (px: number) => number, hl: Highlight) {
    const p = this.disp.get(n.id);
    if (!p) return;
    const { w: hw, h: hh } = half(n);
    const c = this.tone(n);
    const [glow, pulse] = this.pulse(n, t);
    const x0 = p.x - hw;
    const y0 = p.y - hh;
    const cr = Math.min(6, theme.corner + 2);

    // glow behind the window (blurred, additive)
    const gx = hw * (1.06 + (pulse - 1));
    const gy = hh * (1.12 + (pulse - 1));
    this.glowG.roundRect(p.x - gx, p.y - gy, gx * 2, gy * 2, 8).fill({ color: c, alpha: glow * 0.55 * (this.faded(n) ? 0.25 : 1) });

    // body and title bar
    this.nodeG.roundRect(x0, y0, hw * 2, hh * 2, cr).fill({ color: theme.body, alpha: 0.94 });
    this.nodeG.rect(x0, y0, hw * 2, TB).fill({ color: c, alpha: n.particle === "goal" ? 0.32 : 0.18 });
    this.nodeG.moveTo(x0, y0 + TB).lineTo(x0 + hw * 2, y0 + TB).stroke({ width: w(1), color: c, alpha: 0.5 });
    for (let i = 0; i < 3; i++) this.nodeG.circle(x0 + 8 + i * 8, y0 + TB / 2, 2.4).fill({ color: c, alpha: 0.75 - i * 0.2 });

    const sel = hl.selected === n.id;
    const width = w(sel ? 3 : hl.hovered === n.id ? 2.4 : n.particle === "goal" ? 2.2 : 1.5);
    if (n.ai) {
      // dashed border: made by the AI
      const per = [
        [x0, y0, x0 + hw * 2, y0],
        [x0 + hw * 2, y0, x0 + hw * 2, y0 + hh * 2],
        [x0 + hw * 2, y0 + hh * 2, x0, y0 + hh * 2],
        [x0, y0 + hh * 2, x0, y0],
      ];
      const shift = (t * 10) % 12;
      for (const [ax, ay, bx, by] of per) {
        const len = Math.hypot(bx - ax, by - ay);
        for (let d = -shift; d < len; d += 12) {
          const s0 = Math.max(0, d) / len;
          const s1 = Math.min(len, d + 6) / len;
          if (s1 <= s0) continue;
          this.nodeG.moveTo(ax + (bx - ax) * s0, ay + (by - ay) * s0).lineTo(ax + (bx - ax) * s1, ay + (by - ay) * s1);
        }
      }
      this.nodeG.stroke({ width, color: c });
    } else {
      this.nodeG.roundRect(x0, y0, hw * 2, hh * 2, cr).stroke({ width, color: c });
    }

    // progress line: electron = chance to break the goal, proton = share of a problem it takes away, outcome = probability
    const meter = n.particle === "electron" || n.particle === "proton" || n.particle === "outcome" ? n.energy : 0;
    if (meter > 0.005) {
      this.nodeG.rect(x0 + 6, y0 + hh * 2 - 6, (hw * 2 - 12) * Math.min(1, meter), 2.5).fill({ color: c, alpha: 0.9 });
    }

    if (n.particle === "outcome" && n.final) {
      const m = w(6);
      this.nodeG.roundRect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2, cr + 2).stroke({ width: w(1.4), color: c });
    }
    if (this.lonely.has(n.id)) {
      const m = w(4);
      this.nodeG.roundRect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2, cr + 1).stroke({ width: w(2), color: theme.warn, alpha: blink(t) });
    }
    if (sel) {
      const m = w(8);
      this.nodeG.roundRect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2, cr + 3).stroke({ width: w(1.2), color: theme.mark, alpha: 0.5 });
      // blinking block cursor
      if (Math.floor(t * 2) % 2 === 0) this.nodeG.rect(x0 + 7, y0 + hh * 2 - 17, 6, 9).fill({ color: c });
    }
    if (hl.linkingFrom === n.id) {
      const m = w(10 + 4 * Math.sin(t * 6));
      this.nodeG.rect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2).stroke({ width: w(1.6), color: theme.mark });
    }
    if (n.offset && this.detail) this.nodeG.rect(x0 + hw * 2 - 30, y0 + TB / 2 - 2, 4, 4).fill({ color: theme.mark, alpha: 0.8 });
    this.drawHandle(n, c, w, hl);
  }

  /**
   * A control panel (rows of buttons), a console (a screen with its last lines) or a store (a screen with its
   * records) on the map: a window in every theme. The texts are put by syncLabels; the buttons are remembered for `deviceHit`.
   */
  private drawDevice(own: number, n: QNode, t: number, w: (px: number) => number, hl: Highlight) {
    if (n.particle === "store") return this.drawStore(n, t, w, hl);
    // a link shows what its original runs
    const [uid, sid] = contentKey(own, n);
    const p = this.disp.get(n.id);
    if (!p) return;
    const { w: hw, h: hh } = half(n);
    const c = color(n);
    const x0 = p.x - hw;
    const y0 = p.y - hh;
    const cr = Math.min(6, theme.corner + 2);
    if (isBusy(uid, sid)) {
      // something of it runs: a calm pulse around the window
      const m = w(6);
      this.glowG.roundRect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2, cr + 4).fill({ color: c, alpha: 0.2 + 0.25 * blink(t) });
    }
    this.nodeG.roundRect(x0, y0, hw * 2, hh * 2, cr).fill({ color: theme.body, alpha: 0.96 });
    this.nodeG.rect(x0, y0, hw * 2, TB).fill({ color: c, alpha: 0.22 });
    this.nodeG.moveTo(x0, y0 + TB).lineTo(x0 + hw * 2, y0 + TB).stroke({ width: w(1), color: c, alpha: 0.5 });
    const sel = hl.selected === n.id;
    this.nodeG.roundRect(x0, y0, hw * 2, hh * 2, cr).stroke({ width: w(sel ? 3 : hl.hovered === n.id ? 2.4 : 1.5), color: c });
    if (sel) {
      const m = w(8);
      this.nodeG.roundRect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2, cr + 3).stroke({ width: w(1.2), color: theme.mark, alpha: 0.5 });
    }
    if (hl.linkingFrom === n.id) {
      const m = w(10 + 4 * Math.sin(t * 6));
      this.nodeG.rect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2).stroke({ width: w(1.6), color: theme.mark });
    }
    if (n.particle === "pult") {
      (n.buttons ?? []).forEach((b, i) => {
        const bx = x0 + 8;
        const by = y0 + TB + 6 + i * DEVICE_ROW;
        const bw = hw * 2 - 16;
        const bh = DEVICE_ROW - 5;
        const on = this.hoverButton?.node === n.id && this.hoverButton.button === b.id;
        const run = isBusy(uid, sid, b.id);
        this.nodeG
          .roundRect(bx, by, bw, bh, 4)
          .fill({ color: c, alpha: run ? 0.3 + 0.15 * blink(t) : on ? 0.24 : 0.1 })
          .stroke({ width: w(1), color: c, alpha: run || on ? 0.95 : 0.45 });
        if (this.detail) this.deviceButtons.push({ node: n.id, button: b.id, x0: bx, y0: by, x1: bx + bw, y1: by + bh });
      });
    } else {
      // the screen of the console or the store
      this.nodeG.rect(x0 + 4, y0 + TB + 4, hw * 2 - 8, hh * 2 - TB - 8).fill({ color: theme.bg, alpha: 0.55 });
    }
    if (n.offset && this.detail) this.nodeG.rect(x0 + hw * 2 - 30, y0 + TB / 2 - 2, 4, 4).fill({ color: theme.mark, alpha: 0.8 });
    this.drawHandle(n, c, w, hl);
  }

  /**
   * A store on the map: on the left a stack of disks (records) or a chip (bytes) and, next to it, a window
   * whose screen shows the records or a hex dump of a file (put by syncLabels). Takes the same box as a
   * console, so the layout does not change.
   */
  private drawStore(n: QNode, t: number, w: (px: number) => number, hl: Highlight) {
    const p = this.disp.get(n.id);
    if (!p) return;
    const g = this.nodeG;
    const { w: hw, h: hh } = half(n);
    const c = color(n);
    const x0 = p.x - hw;
    const y0 = p.y - hh;
    const cr = Math.min(6, theme.corner + 2);
    const sel = hl.selected === n.id;
    const line = w(sel ? 3 : hl.hovered === n.id ? 2.4 : 1.5);

    if (n.store_kind === "bytes") this.drawChip(n, x0 + STORE_DISKS_W / 2, p.y, hh, c, line);
    else this.drawDisks(x0, y0, hh, c, line, w);

    // the window with the records, tied to the icon
    const wx = x0 + STORE_WIN_DX;
    const ww = hw * 2 - STORE_WIN_DX;
    g.moveTo(x0 + STORE_DISKS_W - 2, p.y).lineTo(wx, p.y).stroke({ width: w(1.2), color: c, alpha: 0.6 });
    g.roundRect(wx, y0, ww, hh * 2, cr).fill({ color: theme.body, alpha: 0.96 });
    g.rect(wx, y0, ww, TB).fill({ color: c, alpha: 0.22 });
    g.moveTo(wx, y0 + TB).lineTo(wx + ww, y0 + TB).stroke({ width: w(1), color: c, alpha: 0.5 });
    g.rect(wx + 4, y0 + TB + 4, ww - 8, hh * 2 - TB - 8).fill({ color: theme.bg, alpha: 0.55 });
    g.roundRect(wx, y0, ww, hh * 2, cr).stroke({ width: line, color: c });

    if (sel) {
      const m = w(8);
      g.roundRect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2, cr + 3).stroke({ width: w(1.2), color: theme.mark, alpha: 0.5 });
    }
    if (hl.linkingFrom === n.id) {
      const m = w(10 + 4 * Math.sin(t * 6));
      g.rect(x0 - m, y0 - m, (hw + m) * 2, (hh + m) * 2).stroke({ width: w(1.6), color: theme.mark });
    }
    if (n.offset && this.detail) g.rect(x0 + hw * 2 - 30, y0 + TB / 2 - 2, 4, 4).fill({ color: theme.mark, alpha: 0.8 });
  }

  /** A store of records: a stack of disks in the left part of its box, with seams and a small light on each. */
  private drawDisks(x0: number, y0: number, hh: number, c: number, line: number, w: (px: number) => number) {
    const g = this.nodeG;
    const rx = STORE_DISKS_W / 2 - 2;
    const ry = 7;
    const cx = x0 + STORE_DISKS_W / 2;
    const top = y0 + ry + 4;
    const bottom = y0 + hh * 2 - ry - 4;
    const lowerHalf = (y: number) => {
      // from the left end through the bottom to the right end
      for (let i = 0; i <= 16; i++) {
        const a = Math.PI * (1 - i / 16);
        g.lineTo(cx + rx * Math.cos(a), y + ry * Math.sin(a));
      }
    };
    g.moveTo(cx - rx, top).lineTo(cx - rx, bottom);
    lowerHalf(bottom);
    g.lineTo(cx + rx, top).closePath();
    g.fill({ color: theme.body, alpha: 0.96 }).stroke({ width: line, color: c });
    const disks = 3;
    for (let i = 1; i < disks; i++) {
      const y = top + ((bottom - top) * i) / disks;
      g.moveTo(cx - rx, y);
      lowerHalf(y);
      g.stroke({ width: w(1), color: c, alpha: 0.6 });
    }
    for (let i = 0; i < disks; i++) {
      const y = top + ((bottom - top) * (i + 0.6)) / disks;
      g.circle(cx + rx * 0.55, y + ry * 0.4, 2.2).fill({ color: c, alpha: 0.8 });
    }
    g.ellipse(cx, top, rx, ry).fill({ color: theme.body }).stroke({ width: line, color: c });
    g.ellipse(cx, top, rx, ry).fill({ color: c, alpha: 0.22 });
  }

  /**
   * A store of bytes: a chip centred at (cx, cy) — a square body with pins on both sides, a notch and a grid
   * of cells, some lit, as bits.
   */
  private drawChip(n: QNode, cx: number, cy: number, hh: number, c: number, line: number) {
    const g = this.nodeG;
    const s = Math.min(STORE_DISKS_W / 2 - 9, hh - 12);
    const pins = 5;
    for (let i = 0; i < pins; i++) {
      const y = cy - s + ((i + 0.5) * 2 * s) / pins;
      g.moveTo(cx - s - 7, y).lineTo(cx - s, y);
      g.moveTo(cx + s, y).lineTo(cx + s + 7, y);
    }
    g.stroke({ width: line, color: c });
    g.roundRect(cx - s, cy - s, s * 2, s * 2, 3).fill({ color: theme.body, alpha: 0.96 }).stroke({ width: line, color: c });
    g.circle(cx - s + 5, cy - s + 5, 1.8).fill({ color: c, alpha: 0.8 });
    // 4 × 4 cells: a pattern of the shown file (its size and time), or of the element while there is none
    const f = shownFile(n);
    const seed = f ? f.size + Math.floor(f.modified) : n.id * 2654435761;
    const k = (s * 2 - 12) / 4;
    for (let i = 0; i < 16; i++) {
      const on = ((seed >>> i) & 1) === 1;
      const x = cx - s + 6 + (i % 4) * k;
      const y = cy - s + 8 + Math.floor(i / 4) * k;
      g.rect(x + 1, y + 1, k - 2, k - 2).fill({ color: c, alpha: on ? 0.7 : 0.15 });
    }
  }

  /** Where the avatar goes: just outside the element's left edge, vertically centred (the description / attachments marks are on the right). */
  private avatarBox(n: QNode, w: (px: number) => number): { x: number; y: number; r: number } | undefined {
    const p = this.disp.get(n.id);
    if (!p) return undefined;
    const { w: hw } = half(n);
    const r = w(16);
    // a solution's link handle sits in the middle of its left edge: keep clear of it
    const handleLeft = (this.handlePos(n)?.x ?? p.x) < p.x;
    return { x: p.x - hw - w(handleLeft ? 10 : 5) - r, y: p.y, r };
  }

  /** The element's picture, in the frame the theme chooses. */
  private drawAvatar(uid: number, n: QNode, file: string, w: (px: number) => number) {
    const b = this.avatarBox(n, w);
    const tex = avatarTexture(uid, n.id, file);
    if (!b || !tex) return;
    const { x, y, r } = b;
    const g = this.nodeG;
    switch (theme.avatar) {
      case "circle":
        g.circle(x, y, r);
        break;
      case "rounded":
        g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.45);
        break;
      case "square":
        g.rect(x - r, y - r, r * 2, r * 2);
        break;
      case "hex":
        g.regularPoly(x, y, r * 1.1, 6, Math.PI / 6);
        break;
      case "diamond":
        g.poly([x, y - r * 1.25, x + r * 1.25, y, x, y + r * 1.25, x - r * 1.25, y]);
        break;
    }
    g.fill({ texture: tex, textureSpace: "local" }).stroke({ width: w(1.6), color: color(n), join: "round" });
  }

  /** Link handle: pull a link out of it. */
  private drawHandle(n: QNode, c: number, w: (px: number) => number, hl: Highlight) {
    const h = this.detail ? this.handlePos(n) : undefined;
    if (!h) return;
    const on = hl.hoveredHandle === n.id || this.linkDrag?.from === n.id;
    const hr = w(on ? 7 : 5);
    if (on) this.glowG.circle(h.x, h.y, hr * 2.5).fill({ color: c, alpha: 0.9 });
    if (!boxy(n)) this.nodeG.circle(h.x, h.y, hr).fill({ color: on ? c : theme.body }).stroke({ width: w(1.6), color: c });
    else this.nodeG.rect(h.x - hr, h.y - hr, hr * 2, hr * 2).fill({ color: on ? c : theme.body }).stroke({ width: w(1.6), color: c });
  }

  /** Outline around a particle, `pad` away from it (for highlights). */
  private outline(n: QNode, p: P, pad: number) {
    const { w, h } = half(n);
    if (!boxy(n)) this.nodeG.circle(p.x, p.y, w + pad);
    else this.nodeG.rect(p.x - w - pad, p.y - h - pad, (w + pad) * 2, (h + pad) * 2);
  }

  /** Rubber band from the handle to the pointer; valid targets glow. */
  private drawLinkDrag(u: Universe, byId: Map<number, QNode>, t: number, w: (px: number) => number, hl: Highlight) {
    const d = this.linkDrag!;
    const from = byId.get(d.from);
    const h = from && this.handlePos(from);
    if (!from || !h) return;
    const ok = theme.branch.success;
    for (const n of u.nodes) {
      if (n.id === from.id || !linkable(from, n)) continue;
      const p = this.disp.get(n.id);
      if (!p) continue;
      const on = hl.hovered === n.id;
      this.outline(n, p, w(on ? 10 : 7 + 2 * Math.sin(t * 5)));
      this.nodeG.stroke({ width: w(on ? 3 : 1.5), color: ok, alpha: on ? 1 : 0.6 });
    }
    const target = hl.hovered !== undefined ? byId.get(hl.hovered) : undefined;
    const good = target && target.id !== from.id && linkable(from, target);
    const col = good ? ok : target ? theme.branch.fail : theme.mark;
    const steps = 24;
    for (let i = 0; i < steps; i += 2) {
      const a = i / steps;
      const b = (i + 1) / steps;
      this.nodeG.moveTo(h.x + (d.x - h.x) * a, h.y + (d.y - h.y) * a);
      this.nodeG.lineTo(h.x + (d.x - h.x) * b, h.y + (d.y - h.y) * b);
    }
    this.nodeG.stroke({ width: w(2), color: col, alpha: 0.9 });
    this.nodeG.circle(d.x, d.y, w(5)).fill({ color: col });
  }

  /** `unknown`: nuclei whose odds mean nothing yet — their outcomes show "?" instead of a percent. */
  private syncLabels(u: Universe, kinds: Map<number, SphereKind>, w: (px: number) => number, unknown: number[]) {
    const alive = new Set<number>();
    const win = theme.shape === "window";
    this.marks = [];
    for (const n of u.nodes) {
      alive.add(n.id);
      const p = this.disp.get(n.id);
      if (!p) continue;
      let l = this.labels.get(n.id);
      if (!l) {
        l = {
          text: new Text({ text: "", style: { fontFamily: theme.font, fill: theme.text, align: "center", wordWrap: true }, resolution: 3 }),
          badge: new Text({ text: "", style: { fontFamily: "system-ui", fontWeight: "700", fill: theme.bg }, resolution: 3 }),
          badgeIcon: iconSprite("check"),
        };
        l.text.anchor.set(0.5);
        l.badge.anchor.set(0.5);
        this.labelLayer.addChild(l.text, l.badge, l.badgeIcon);
        this.labels.set(n.id, l);
      }
      const { w: hw, h: hh } = half(n);
      const c = color(n);
      const dev = isWindow(n.particle);
      const box = win || dev;
      if (l.text.style.fontFamily !== theme.font) l.text.style.fontFamily = theme.font;

      // a panel, console or store shows its name in the title bar and its own content inside
      l.text.visible = this.detail && !dev;
      l.text.alpha = this.faded(n) ? 0.45 : 1;
      if (this.detail && !dev) {
        const raw = n.text || (n.particle === "goal" ? tr("(ядро)") : tr("(пусто)"));
        l.text.style.fontSize = n.particle === "goal" ? 15 : win ? 12 : 13;
        l.text.style.fill = resolved(n) ? theme.textDim : theme.text;
        // the area inside the window under its title bar, or the square inscribed in the circle
        const maxW = win ? hw * 2 - 14 : hw * 1.5;
        const maxH = win ? hh * 2 - TB - 12 : hw * 1.35;
        l.text.style.wordWrapWidth = maxW;
        const txt = this.fit(n.id, raw, l.text.style, maxW, maxH);
        if (l.text.text !== txt) l.text.text = txt;
        l.text.scale.set(1);
        l.text.position.set(p.x, win ? p.y + TB / 2 : p.y);
      }

      // window title: the file name (a panel or console: its own name)
      if (box && this.detail) {
        if (!l.title) {
          l.title = new Text({ text: "", style: { fontFamily: theme.font, fontSize: 10 }, resolution: 3 });
          l.title.anchor.set(0, 0.5);
          this.labelLayer.addChild(l.title);
        }
        const kind = kinds.get(sphereOf(u, n)?.id ?? -1) ?? "plan";
        const store = n.particle === "store";
        const name = dev ? clip(n.text.trim() || fileName(n, kind), store ? STORE_CHARS : 34) : fileName(n, kind);
        if (l.title.text !== name) l.title.text = name;
        if (l.title.style.fontFamily !== theme.font) l.title.style.fontFamily = theme.font;
        l.title.style.fill = c;
        l.title.visible = true;
        // windows have three dots at the left of the title bar, panels and consoles do not
        // (a store's window stands to the right of its disks)
        l.title.position.set(p.x - hw + (store ? STORE_WIN_DX + 8 : dev ? 8 : 32), p.y - hh + TB / 2);
      } else if (l.title) {
        l.title.visible = false;
      }

      const late = isLate(n, sphereOf(u, n));
      const badge = badgeOf(n, late);
      const sym = "text" in badge ? badge.text : "";
      if (l.badge.text !== sym) l.badge.text = sym;
      l.badge.visible = "text" in badge;
      l.badgeIcon.visible = "icon" in badge;
      l.badge.style.fontSize = 13;
      // symbol at the right end of the title bar, or in the little circle at the top right of the orb
      const bx = box ? p.x + hw - 10 : p.x + hw * 0.72;
      const by = box ? p.y - hh + TB / 2 : p.y - hw * 0.72;
      const bc = box ? c : theme.bg;
      l.badge.style.fill = bc;
      l.badge.scale.set(box ? 0.85 : w(1));
      l.badge.position.set(bx, by);
      if ("icon" in badge) {
        setIcon(l.badgeIcon, badge.icon, box ? 10 : w(12), bc);
        l.badgeIcon.position.set(bx, by);
      }

      if (dev) this.deviceTexts(u.id, n, l, p, hw, hh);

      // description and attachments marks: just outside its right edge, vertically centred
      let mx = p.x + hw + w(9);
      for (const [key, mark, on] of [
        ["note", "body", !!n.body?.trim()],
        ["clip", "files", !!n.attachments?.length],
      ] as const) {
        let t = l[key];
        if (!on) {
          if (t) t.visible = false;
          continue;
        }
        if (!t) {
          t = iconSprite(mark === "body" ? "file" : "clip");
          t.anchor.set(0, 0.5);
          this.labelLayer.addChild(t);
          l[key] = t;
        }
        t.visible = true;
        setIcon(t, mark === "body" ? "file" : "clip", w(18), theme.textDim);
        t.position.set(mx, p.y);
        this.marks.push({ id: n.id, mark, x0: mx, y0: p.y - t.height / 2, x1: mx + t.width, y1: p.y + t.height / 2 });
        mx += t.width + w(5);
      }

      // the avatar on the left: a click shows it large
      const ab = n.avatar && this.detail ? this.avatarBox(n, w) : undefined;
      if (ab) this.marks.push({ id: n.id, mark: "avatar", x0: ab.x - ab.r, y0: ab.y - ab.r, x1: ab.x + ab.r, y1: ab.y + ab.r });

      if (n.particle === "outcome") {
        if (!l.pct) {
          l.pct = new Text({ text: "", style: { fontFamily: theme.font, fontWeight: "600", fontSize: 14 }, resolution: 3 });
          l.pct.anchor.set(0.5, 0);
          this.labelLayer.addChild(l.pct);
        }
        l.pct.text = n.orbit !== undefined && unknown.includes(n.orbit) ? "?" : `${Math.round(n.energy * 100)}%`;
        if (l.pct.style.fontFamily !== theme.font) l.pct.style.fontFamily = theme.font;
        l.pct.style.fill = c;
        l.pct.scale.set(w(1));
        l.pct.position.set(p.x, p.y + hh + w(n.final ? 14 : 6));
      }

      // nucleus or unfinished solution with a term: the last day of it under the element, in the fail colour once it is out
      const termed = n.particle === "goal" ? hasStatus(n) : n.particle === "proton" && n.status !== "done" && hasStatus(sphereOf(u, n));
      const due = termed ? n.deadline : undefined;
      if (due !== undefined) {
        if (!l.due) {
          l.due = new Text({ text: "", style: { fontFamily: theme.font, fontSize: 12 }, resolution: 3 });
          l.due.anchor.set(0.5, 0);
          this.labelLayer.addChild(l.due);
        }
        const day = new Date(due * 1000 - 1).toLocaleDateString(LOCALE);
        const out = isOverdue(n) || late;
        const txt = n.achieved ? tr("срок {day}", { day }) : out ? tr("срок вышел {day}", { day }) : tr("до {day}", { day });
        const icon: MapIcon | undefined = n.achieved ? "check" : out ? "hourglass" : undefined;
        if (l.due.text !== txt) l.due.text = txt;
        if (l.due.style.fontFamily !== theme.font) l.due.style.fontFamily = theme.font;
        const fill = out ? BRANCH.fail : theme.textDim;
        l.due.style.fill = fill;
        l.due.visible = this.detail;
        l.due.scale.set(w(1));
        // the icon goes before the text; the pair stays centred under the nucleus
        const size = w(11);
        const shift = icon ? (size + w(4)) / 2 : 0;
        l.due.position.set(p.x + shift, p.y + hh + w(4));
        if (icon) {
          l.dueIcon ??= this.labelLayer.addChild(iconSprite(icon));
          setIcon(l.dueIcon, icon, size, fill);
          l.dueIcon.position.set(p.x + shift - l.due.width / 2 - w(4) - size / 2, p.y + hh + w(4) + l.due.height / 2);
        }
        if (l.dueIcon) l.dueIcon.visible = this.detail && !!icon;
      } else if (l.due) {
        l.due.visible = false;
        if (l.dueIcon) l.dueIcon.visible = false;
      }

      // a link: the map and nucleus of its original under it, after a link icon
      if (n.ref) {
        if (!l.from) {
          l.from = new Text({ text: "", style: { fontFamily: theme.font, fontSize: 11 }, resolution: 3 });
          l.from.anchor.set(0, 0);
          this.labelLayer.addChild(l.from);
        }
        l.fromIcon ??= this.labelLayer.addChild(iconSprite("link"));
        const txt = n.ref.gone ? tr("оригинал удалён") : clip(`${n.ref.map} · ${n.ref.nucleus}`, 40);
        if (l.from.text !== txt) l.from.text = txt;
        if (l.from.style.fontFamily !== theme.font) l.from.style.fontFamily = theme.font;
        const fill = n.ref.gone ? BRANCH.fail : theme.mark;
        l.from.style.fill = fill;
        l.from.scale.set(w(1));
        const size = w(11);
        const y = p.y + hh + REF_PAD + w(4);
        l.from.position.set(p.x - hw + size + w(4), y);
        setIcon(l.fromIcon, "link", size, fill);
        l.fromIcon.position.set(p.x - hw + size / 2, y + l.from.height / 2);
        l.from.visible = l.fromIcon.visible = this.detail;
      } else if (l.from) {
        l.from.visible = false;
        if (l.fromIcon) l.fromIcon.visible = false;
      }
    }
    for (const id of [...this.fitted.keys()]) if (!alive.has(id)) this.fitted.delete(id);
    for (const [id, l] of [...this.labels]) {
      if (alive.has(id)) continue;
      l.text.destroy();
      l.badge.destroy();
      l.badgeIcon.destroy();
      l.dueIcon?.destroy();
      l.rowIcons?.forEach((r) => r.destroy());
      l.title?.destroy();
      l.pct?.destroy();
      l.due?.destroy();
      l.note?.destroy();
      l.clip?.destroy();
      l.rows?.forEach((r) => r.destroy());
      l.screen?.destroy();
      l.from?.destroy();
      l.fromIcon?.destroy();
      this.labels.delete(id);
    }
    for (const [id, l] of [...this.zoneLabels]) {
      l.visible = this.zoneUsed.has(id);
      if (!u.nodes.some((n) => n.id === id)) {
        l.destroy();
        this.zoneLabels.delete(id);
      }
    }
    this.zoneUsed.clear();
    for (const [id, l] of [...this.sphereLabels]) {
      const keep = theme.sphere === "frame" && this.detail && u.nodes.some((n) => n.id === id);
      l.visible = keep;
      if (!u.nodes.some((n) => n.id === id)) {
        l.destroy();
        this.sphereLabels.delete(id);
      }
    }
  }

  /** Captions of a panel's buttons, the last lines of a console or the records of a store, inside its window. */
  private deviceTexts(own: number, n: QNode, l: Labels, p: P, hw: number, hh: number) {
    // a link shows its original's lines and bytes
    const [uid, sid] = contentKey(own, n);
    const x0 = p.x - hw;
    const y0 = p.y - hh;
    const make = (): Text => {
      const t = new Text({ text: "", style: { fontFamily: MONO, fontSize: 11 }, resolution: 3 });
      t.anchor.set(0, 0.5);
      this.labelLayer.addChild(t);
      return t;
    };
    if (n.particle === "pult") {
      const buttons = n.buttons ?? [];
      const rows = (l.rows ??= []);
      const icons = (l.rowIcons ??= []);
      // one more row than buttons: the hint of an empty panel
      while (rows.length < Math.max(1, buttons.length)) rows.push(make());
      while (icons.length < rows.length) icons.push(this.labelLayer.addChild(iconSprite("play")));
      rows.forEach((r, i) => {
        const b = buttons[i];
        const icon = icons[i];
        r.visible = this.detail && (i < buttons.length || (i === 0 && !buttons.length));
        icon.visible = r.visible && !!b;
        if (!r.visible) return;
        const busy = b && isBusy(uid, sid, b.id);
        const txt = b ? clip(b.title || tr("без названия"), 30) : tr("нет кнопок — добавьте в панели");
        if (r.text !== txt) r.text = txt;
        r.style.fill = b ? theme.text : theme.textDim;
        if (r.style.fontFamily !== MONO) r.style.fontFamily = MONO;
        const y = y0 + TB + 6 + i * DEVICE_ROW + (DEVICE_ROW - 5) / 2;
        // run / running icon in front of the caption
        r.position.set(x0 + (b ? 30 : 16), y);
        if (b) {
          setIcon(icon, busy ? "busy" : "play", 9, theme.text);
          icon.position.set(x0 + 21, y);
        }
      });
      return;
    }
    const screen = (l.screen ??= make());
    screen.visible = this.detail;
    if (!this.detail) return;
    // the last lines that fit the screen, each cut to its width; a prompt when it is idle
    const max = Math.floor((hh * 2 - TB - 14) / 13) - 1;
    let lines: string[];
    if (n.particle === "store" && n.store_kind === "bytes") {
      // the file changed last: its name and size, then its first bytes
      const f = shownFile(n);
      lines = [];
      if (!f) lines.push(tr("нет файлов"));
      else {
        const more = (n.files?.length ?? 0) - 1;
        lines.push(clip(`${f.name} · ${sizeText(f.size)}${more > 0 ? ` +${more}` : ""}`, STORE_CHARS));
        const head = headOf(uid, sid, f);
        if (!head) lines.push("…");
        else lines.push(...hexLines(head.subarray(0, 4 * max), 0, 4, 4, " "));
      }
    } else if (n.particle === "store") {
      // the records from the top; what does not fit is counted
      const all = Object.entries(n.records ?? {});
      const rows = all.length > max + 1 ? all.slice(0, max) : all;
      lines = rows.map(([k, v]) => clip(`${k}: ${v}`, STORE_CHARS));
      if (rows.length < all.length) lines.push(tr("… ещё {n}", { n: all.length - rows.length }));
      if (!all.length) lines.push(tr("пусто"));
    } else {
      lines = linesOf(uid, sid)
        .slice(-max)
        .map((x) => clip(x.text, 33));
      lines.push(isBusy(uid, sid) ? "…" : "$ _");
    }
    const txt = lines.join("\n");
    if (screen.text !== txt) screen.text = txt;
    screen.style.fill = theme.text;
    screen.style.lineHeight = 13;
    // a store's records hang from the top of the screen, a console's lines stand on its bottom
    const top = n.particle === "store";
    screen.anchor.set(0, top ? 0 : 1);
    screen.position.set(top ? x0 + STORE_WIN_DX + 10 : x0 + 10, top ? y0 + TB + 8 : y0 + hh * 2 - 8);
  }

  destroy() {
    this.root.destroy({ children: true });
  }
}

/** A text cut to `max` characters with "…". */
function clip(s: string, max: number): string {
  const one = s.replace(/\s+/g, " ");
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

/** Weakest charge flow on a solution's link: a planned solution does not act yet, but its link still moves a little. */
const PLANNED_FLOW = 0.05;
/** Least line intensity of a solution's link, so it stays visible whatever the status. */
const SOLUTION_LINE = 0.6;

/**
 * Colour, intensity (0..1: speed and number of charges), direction and the least line intensity of a link.
 * `withStatus`: whether the status of a solution counts in the sphere of `from` (not in "Проверка").
 */
function linkFlow(l: Link, from: QNode, withStatus: boolean): [number, number, boolean, number] {
  switch (l.type) {
    case "weakens":
    case "leads_to":
      return [color(from), Math.max(PLANNED_FLOW, strength(from, withStatus)), false, SOLUTION_LINE];
    case "absorbs":
      return [BASE.neutron, 0, false, 0]; // format v2, not used any more
    case "causes":
      return [BASE.electron, Math.min(1, force(from) / 1.5), false, 0];
    case "next":
    case "inner":
      return [BASE.goal, 0.6, false, 0];
    case "ends":
      return [BASE.outcome, 0.4, false, 0];
    case "feeds":
      return [BASE.neutron, 0.3, false, 0];
    case "runs":
      return [BASE.proton, 0.5, false, 0];
    default:
      return [theme.faded, 0, false, 0];
  }
}

/** Distance from a point to a segment. */
function segDist(x: number, y: number, a: P, b: P): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
  return Math.hypot(x - (a.x + dx * k), y - (a.y + dy * k));
}
