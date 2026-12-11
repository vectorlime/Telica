import { Application, Container, Graphics, Sprite, Text } from "pixi.js";
import { api } from "./api";
import { avatarUrl, coverTexture, forgetPictures } from "./avatar";
import { diagramSpans, renderMarkdown, tableBlock, tableSpans, treeBlock, treeSpans, type Span } from "./markdown";
import { ICON } from "./icons";
import { LANGS, LOCALE, lang, localizeStatic, switchLang, t, type Lang } from "./i18n";
import { guideRequest, needsUnlock } from "./guide";
import { openGuideDialog } from "./guideDialog";
import { openAbout } from "./about";
import { askAllDialog, chatDialog, estimateDialog, proposalsDialog, pultDialog, questionsDialog, type ToolHost } from "./guideTools";
import { iconSprite, loadMapIcons } from "./mapIcons";
import { openTreeEditor } from "./treeEditor";
import { openTableEditor } from "./tableEditor";
import { ATTACH_ICON, COVER_ICON, attachOpenTitle, contextMenuHtml, fileSize, fitBody, invalidatePanel, legendHtml, renderPanel, type MenuTarget, themeButtons, themeOptions } from "./panel";
import { UniverseView, type GrowRef, type LinkRef, type MarkRef } from "./scene";
import { Backdrop } from "./backdrop";
import { BASE, BRANCH, THEMES, color, forecastText, growOptions, hex, inSphere, isRoot, lerpColor, namesOf, particleIcon, particleTitle, setTheme, sphereOf, theme, type ThemeId, type Zone } from "./theme";
import { pauseMusic, resumeMusic } from "./music";
import { openVideo } from "./player";
import { floatWindow, movable } from "./float";
import { mountDevice } from "./device";
import { originalOf, pickable, withRefs } from "./refs";
import type { Hit, Names, Particle, Snapshot, SphereKind, Status, Universe } from "./types";

const PANEL_W = 340;
const HEADER_H = 76;
/** Tile size on the map list: base size times the user's scale (slider in the home bar, kept in localStorage). */
const TILE_BASE = { w: 340, h: 270 };
const TILE = { w: TILE_BASE.w, h: TILE_BASE.h, gap: 18 };
const TILE_SCALE_KEY = "telica.tileScale";
const TILE_SCALE_MIN = 0.6;
const TILE_SCALE_MAX = 1;
const tileSizeRange = document.querySelector<HTMLInputElement>(".tile-size input")!;
function setTileScale(k: number) {
  const s = Math.max(TILE_SCALE_MIN, Math.min(TILE_SCALE_MAX, Number.isFinite(k) ? k : 1));
  TILE.w = Math.round(TILE_BASE.w * s);
  TILE.h = Math.round(TILE_BASE.h * s);
  tileSizeRange.value = String(Math.round(s * 100));
  localStorage.setItem(TILE_SCALE_KEY, s.toFixed(2));
}
setTileScale(Number(localStorage.getItem(TILE_SCALE_KEY) ?? 1));
tileSizeRange.addEventListener("input", () => setTileScale(Number(tileSizeRange.value) / 100));
/** Tile title and footer strips the map preview never enters. */
const TILE_HEAD = 36;
const TILE_FOOT = 30;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const panelEl = $<HTMLElement>("#panel");
const ctxEl = $<HTMLElement>("#ctx");
const homeBar = $<HTMLElement>("#home-bar");
const toastEl = $<HTMLElement>("#toast");
// icons of the static page: `<span data-icon="name">` gets the vector icon of that name
for (const el of document.querySelectorAll<HTMLElement>("[data-icon]")) {
  const name = el.dataset.icon;
  if (name && name in ICON) el.innerHTML = ICON[name as keyof typeof ICON];
}
// texts of the static page and of the core in the chosen language, before anything is shown
localizeStatic(document);
await api.setLang(lang);
const toolsEl = $<HTMLElement>("#tools");
/** Theme select in the universe toolbar: options filled once, the value follows the theme in syncChrome. */
const toolsThemeEl = toolsEl.querySelector<HTMLSelectElement>("[data-theme-select]")!;
toolsThemeEl.innerHTML = themeOptions(theme.id);
const legendEl = $<HTMLElement>("#legend");
const LEGEND_KEY = "telica.legend";
const PANEL_KEY = "telica.panel.collapsed";
const panelOpenEl = $<HTMLButtonElement>("#panel-open");
const navEl = $<HTMLElement>("#nav");
const panelCollapsed = () => localStorage.getItem(PANEL_KEY) === "1";
const zoomEl = $<HTMLElement>("#zoom");
const zoomRange = zoomEl.querySelector<HTMLInputElement>("input")!;
const zoomVal = zoomEl.querySelector<HTMLElement>(".zoom-val")!;
const ZOOM_MIN = 0.12;
const ZOOM_MAX = 4;

const state = {
  snap: null as Snapshot | null,
  open: null as number | null,
  selected: undefined as number | undefined,
  hovered: undefined as number | undefined,
  linkingFrom: undefined as number | undefined,
  hoveredHandle: undefined as number | undefined,
  hoveredGrow: undefined as GrowRef | undefined,
  selectedLink: undefined as LinkRef | undefined,
  hoveredLink: undefined as LinkRef | undefined,
  pan: { x: 0, y: 0 },
  zoom: 1,
  aiBusy: new Set<number>(),
  lastNotice: "",
};

// ---------------- toast ----------------

let toastTimer = 0;
function toast(msg: string, ms = 3500) {
  toastEl.textContent = msg;
  toastEl.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("on"), ms);
}

// ---------------- pixi ----------------

// ---------------- theme (before the first frame) ----------------

const THEME_KEY = "telica.theme";
const CRT_KEY = "telica.crt";
const savedTheme = localStorage.getItem(THEME_KEY) as ThemeId | null;
setTheme(savedTheme && savedTheme in THEMES ? savedTheme : "space");
document.body.dataset.theme = theme.id;
/** CRT scanlines: on by default in the screen themes, off in space. */
function crtOn(): boolean {
  const v = localStorage.getItem(`${CRT_KEY}.${theme.id}`);
  return v === null ? theme.id === "terminal" || theme.id === "synthwave" || theme.id === "amber" : v === "1";
}
document.body.classList.toggle("crt", crtOn());

const app = new Application();
await app.init({
  resizeTo: window,
  background: theme.bg,
  antialias: true,
  resolution: window.devicePixelRatio,
  autoDensity: true,
});
$("#stage").appendChild(app.canvas);
await loadMapIcons();

const worldC = new Container();
const mainView = new UniverseView(true);
worldC.addChild(mainView.root);
const homeC = new Container();
/** The map list scrolls under the header: what goes above it is cut off. */
const homeMask = new Graphics();
homeC.mask = homeMask;
/** How far the map list is scrolled down (px). */
let homeScroll = 0;
const backdrop = new Backdrop();
app.stage.addChild(backdrop.root, homeC, homeMask, worldC);

/** Switch the look: canvas colours and shapes, page styles, music player — the data stays the same. */
function applyTheme(id: ThemeId) {
  setTheme(id);
  localStorage.setItem(THEME_KEY, id);
  document.body.dataset.theme = id;
  document.body.classList.toggle("crt", crtOn());
  app.renderer.background.color = theme.bg;
  window.dispatchEvent(new CustomEvent("telica-theme", { detail: id }));
  invalidatePanel();
  refreshPanel();
  syncChrome();
}

function toggleCrt() {
  const on = !crtOn();
  localStorage.setItem(`${CRT_KEY}.${theme.id}`, on ? "1" : "0");
  document.body.classList.toggle("crt", on);
  invalidatePanel();
  refreshPanel();
  syncChrome();
}

interface Tile {
  c: Container;
  bg: Graphics;
  mask: Graphics;
  view: UniverseView;
  /** the map's cover, shown in place of the live preview */
  cover: Sprite;
  title: Text;
  info: Text;
  /** the number of nuclei at the right of the footer, after its icon */
  nuclei: Text;
  nucleiIcon: Sprite;
  /** the number of strong problems before it, with the warning icon; hidden when there are none */
  burning: Text;
  burningIcon: Sprite;
  /** hover interference: flickering strips over the tile */
  noise: Graphics;
  /** the preview band (cover or live view), shifted sideways by the interference */
  band: Container;
  /** when the pointer came onto the tile (seconds), undefined while it is elsewhere */
  hoverAt?: number;
  x: number;
  y: number;
}
const tiles = new Map<number, Tile>();

/** The open map; links to other nuclei' elements come with their originals' content (refs.ts). */
function universe(): Universe | undefined {
  const all = state.snap?.world.universes;
  const u = all?.find((x) => x.id === state.open);
  return u && all && withRefs(u, all);
}

function viewCenter() {
  const W = app.screen.width;
  const H = app.screen.height;
  const pw = panelCollapsed() ? 0 : PANEL_W;
  return { x: pw + (W - pw) / 2, y: H / 2 };
}

// ---------------- focus: a separate zoom onto the selected element ----------------
// It lies over the map's own zoom and pan (the slider is not touched): a click on an element glides it to the
// centre enlarged, a click on empty space glides back to the map's own view. Panning or wheeling while focused
// moves this camera, not the map's own one.

/** How many times the focus enlarges the map's own zoom. */
const FOCUS_K = 1.8;
const focus = {
  on: false,
  /** 0 = the map's own view, 1 = fully focused; glides toward `on`. */
  f: 0,
  k: FOCUS_K,
  /** World point at the view centre when focused, and where it glides to. */
  p: { x: 0, y: 0 },
  to: { x: 0, y: 0 },
};

/** Effective transform of the open map: screen = centre + off + world * z. */
function view() {
  const z = state.zoom * (1 + focus.f * (focus.k - 1));
  const f = focus.f;
  return {
    z,
    x: (1 - f) * state.pan.x - f * focus.p.x * z,
    y: (1 - f) * state.pan.y - f * focus.p.y * z,
  };
}

function focusOn(id: number) {
  const p = mainView.pos(id);
  if (!p) return;
  if (!focus.on || focus.f < 0.01) {
    focus.p = { ...p };
    focus.k = Math.max(1, Math.min(ZOOM_MAX / state.zoom, FOCUS_K));
  }
  focus.to = { ...p };
  focus.on = true;
  wake();
}

function focusOff() {
  focus.on = false;
  wake();
}

/** Called every frame: the focus glides in and out. */
function stepFocus(dt: number) {
  const a = 1 - Math.exp(-dt * 8);
  const goal = focus.on ? 1 : 0;
  focus.f += (goal - focus.f) * a;
  if (Math.abs(goal - focus.f) < 0.001) focus.f = goal;
  focus.p.x += (focus.to.x - focus.p.x) * a;
  focus.p.y += (focus.to.y - focus.p.y) * a;
  if (focus.f !== goal || Math.hypot(focus.to.x - focus.p.x, focus.to.y - focus.p.y) > 0.5) wake(200);
}

/** Change the focus camera so that it shows offset `o` at scale `z` (what a pan or wheel asked for). */
function setFocusView(o: { x: number; y: number }, z: number) {
  const f = Math.max(focus.f, 0.05);
  focus.k = Math.max(ZOOM_MIN / state.zoom, Math.min(ZOOM_MAX / state.zoom, (z / state.zoom - 1) / f + 1));
  const zz = state.zoom * (1 + f * (focus.k - 1));
  focus.f = f;
  focus.p = { x: ((1 - f) * state.pan.x - o.x) / (f * zz), y: ((1 - f) * state.pan.y - o.y) / (f * zz) };
  focus.to = { ...focus.p };
}

function toWorld(sx: number, sy: number) {
  const c = viewCenter();
  const v = view();
  return { x: (sx - c.x - v.x) / v.z, y: (sy - c.y - v.y) / v.z };
}

function fit(u: Universe) {
  focus.on = false;
  focus.f = 0;
  const b = mainView.bounds(u);
  const availW = app.screen.width - (panelCollapsed() ? 0 : PANEL_W) - 60;
  const availH = app.screen.height - 60;
  state.zoom = Math.min(1.1, availW / (b.x1 - b.x0), availH / (b.y1 - b.y0));
  state.pan = { x: -((b.x0 + b.x1) / 2) * state.zoom, y: -((b.y0 + b.y1) / 2) * state.zoom };
}

function openUniverse(id: number | null) {
  closePeek();
  state.open = id;
  state.selected = undefined;
  state.linkingFrom = undefined;
  focus.on = false;
  focus.f = 0;
  invalidatePanel();
  const u = universe();
  if (u) {
    fit(u);
    state.selected = u.nodes.find((n) => n.particle === "goal")?.id;
    // fill the panel before it is shown: the next poll redraws it only if the data changed
    refreshPanel();
  }
  syncChrome();
}

function syncChrome() {
  const home = state.open === null;
  document.body.classList.toggle("home", home); // the terminal belongs to maps, not to the list of maps
  homeBar.hidden = !home;
  panelEl.hidden = home || panelCollapsed();
  panelOpenEl.hidden = home || !panelCollapsed();
  navEl.hidden = home;
  homeC.visible = home;
  worldC.visible = !home;
  homeBar.querySelector<HTMLElement>("[data-themes]")!.innerHTML = themeButtons(theme.id, crtOn(), animOn()) +
    `<label class="theme-pick"><span class="muted">${t("Язык:")}</span><select data-lang-select>${LANGS.map((l) => `<option value="${l.id}" ${l.id === lang ? "selected" : ""}>${l.name}</option>`).join("")}</select></label>` +
    `<button data-act="ask-all" class="ai" title="${t("Короткий ответ Проводника по всем картам")}">${ICON.sparkle} ${t("Спросить")}</button>` +
    `<button data-act="guide-settings" title="${t("Через что работает Проводник, ключ Claude API")}">${ICON.gear} ${t("Проводник")}</button>` +
    `<button data-act="about" title="${t("Версия, автор и лицензия")}">${ICON.help} ${t("О программе")}</button>`;
  toolsEl.hidden = home;
  zoomEl.hidden = home;
  toolsThemeEl.value = theme.id;
  toolsEl.querySelector('[data-act="crt"]')!.classList.toggle("on", crtOn());
  toolsEl.querySelector('[data-act="anim"]')!.classList.toggle("on", animOn());
  legendEl.hidden = home || localStorage.getItem(LEGEND_KEY) !== "1";
  if (!legendEl.hidden) legendEl.innerHTML = legendHtml();
  toolsEl.querySelector('[data-act="legend"]')!.classList.toggle("on", !legendEl.hidden);
}

// ---------------- animation: running or still ----------------
// The picture moves (spheres turn, dots run along vectors, the background lives) while the window is in
// focus and the user has not switched it off. Otherwise time stands still and frames are drawn only for a
// while after something happens — the mouse, a key, new data — so that moved elements glide into place.

const ANIM_KEY = "telica.anim";
function animOn(): boolean {
  return localStorage.getItem(ANIM_KEY) !== "0";
}
let focused = document.hasFocus();
const still = () => !animOn() || !focused || document.hidden;
/** Seconds the animation clock is behind the real one: the time it stood still. */
let clockLag = 0;
/** When it stopped (seconds), `null` while it runs. */
let stillSince: number | null = null;
/** Until when (ms) frames are drawn even though it is still. */
let awakeUntil = 0;

/** The clock the animation follows: stands while still, goes on from there when running again. */
function animClock(): number {
  return (stillSince ?? performance.now() / 1000) - clockLag;
}

function syncAnim() {
  const now = performance.now() / 1000;
  if (still()) {
    stillSince ??= now;
  } else if (stillSince !== null) {
    clockLag += now - stillSince;
    stillSince = null;
  }
  wake();
}

/** Draw for a while even when still: what changed glides into place, the hover shows. */
function wake(ms = 1200) {
  awakeUntil = Math.max(awakeUntil, performance.now() + ms);
  if (!app.ticker.started) app.ticker.start();
}

function toggleAnim() {
  localStorage.setItem(ANIM_KEY, animOn() ? "0" : "1");
  syncAnim();
  syncChrome();
}

window.addEventListener("focus", () => {
  focused = true;
  syncAnim();
});
window.addEventListener("blur", () => {
  focused = false;
  syncAnim();
});
document.addEventListener("visibilitychange", syncAnim);
for (const ev of ["pointermove", "pointerdown", "pointerup", "wheel", "keydown", "resize"]) {
  window.addEventListener(ev, () => wake(), { capture: true, passive: true });
}
syncAnim();

// ---------------- frame ----------------

app.ticker.add((tk) => {
  const s = state.snap;
  if (!s) return;
  const t = animClock();
  const dt = Math.min(0.1, tk.deltaMS / 1000);
  // nothing more to draw while it stands still: stop until the next wake()
  if (still() && performance.now() > awakeUntil) app.ticker.stop();
  // the view's pan gives the background a little parallax; a still background does not move at all
  backdrop.draw(app.screen.width, app.screen.height, t, still() ? 0 : dt, state.open !== null ? state.pan : { x: 0, y: 0 });

  if (state.open !== null) {
    const u = universe();
    if (!u) return;
    const c = viewCenter();
    stepFocus(dt);
    const v = view();
    worldC.position.set(c.x + v.x, c.y + v.y);
    worldC.scale.set(v.z);
    syncZoomSlider();
    mainView.draw(u, s.info[u.id], t, dt, v.z, {
      selected: state.selected,
      hovered: state.hovered,
      linkingFrom: state.linkingFrom,
      hoveredHandle: state.hoveredHandle,
      hoveredGrow: state.hoveredGrow,
      selectedLink: state.selectedLink,
      hoveredLink: state.hoveredLink,
    });
  } else {
    drawHome(s, t, dt);
  }
});

function drawHome(s: Snapshot, t: number, dt: number) {
  const W = app.screen.width;
  const H = app.screen.height;
  const cols = Math.max(1, Math.floor((W - TILE.gap) / (TILE.w + TILE.gap)));
  // scrolls as far as the last row of tiles comes into view
  const rows = Math.ceil(s.world.universes.length / cols);
  const bottom = HEADER_H + TILE.gap + rows * (TILE.h + TILE.gap);
  homeScroll = Math.max(0, Math.min(homeScroll, bottom - H));
  homeC.y = -homeScroll;
  homeMask.clear().rect(0, HEADER_H, W, Math.max(0, H - HEADER_H)).fill({ color: 0xffffff });
  const alive = new Set<number>();
  s.world.universes.forEach((u, i) => {
    alive.add(u.id);
    let tile = tiles.get(u.id);
    if (!tile) {
      const c = new Container();
      const bg = new Graphics();
      const mask = new Graphics();
      const view = new UniverseView(false);
      const cover = new Sprite();
      const band = new Container();
      const title = new Text({ text: "", style: { fontFamily: "system-ui", fontSize: 17, fontWeight: "600", fill: theme.text }, resolution: 2 });
      const info = new Text({ text: "", style: { fontFamily: "system-ui", fontSize: 12, fill: theme.textDim }, resolution: 2 });
      const nuclei = new Text({ text: "", style: { fontFamily: "system-ui", fontSize: 12, fill: 0xaaaaaa }, resolution: 2 });
      const nucleiIcon = iconSprite("nucleus");
      const burning = new Text({ text: "", style: { fontFamily: "system-ui", fontSize: 12, fill: 0xaaaaaa }, resolution: 2 });
      const burningIcon = iconSprite("warn");
      band.addChild(cover, view.root);
      band.mask = mask;
      const noise = new Graphics();
      c.addChild(bg, band, mask, title, info, nuclei, nucleiIcon, burning, burningIcon, noise);
      homeC.addChild(c);
      tile = { c, bg, mask, view, cover, title, info, nuclei, nucleiIcon, burning, burningIcon, noise, band, x: 0, y: 0 };
      tiles.set(u.id, tile);
    }
    const col = i % cols;
    const row = Math.floor(i / cols);
    tile.x = TILE.gap + col * (TILE.w + TILE.gap);
    tile.y = HEADER_H + TILE.gap + row * (TILE.h + TILE.gap);
    // out of the window (scrolled off) nothing of the tile shows: skip its preview, the costly part
    tile.c.visible = tile.y - homeScroll < H && tile.y + TILE.h - homeScroll > HEADER_H;
    if (!tile.c.visible) return;
    const info = s.info[u.id];
    // the border shows the forecast; a map with nothing to go on keeps the neutral one
    const h = info?.health ?? 0;
    const border = h < 0 ? lerpColor(theme.faded, BRANCH.fail, -h) : lerpColor(theme.faded, BRANCH.success, h);
    const hovered = hoverTile === u.id;
    tileGlitch(tile, u.id, hovered, t);
    tile.bg.clear();
    const cr = theme.corner;
    tile.bg.roundRect(0, 0, TILE.w, TILE.h, cr).fill({ color: theme.body, alpha: 0.88 });
    tile.bg.roundRect(0, 0, TILE.w, TILE.h, cr).stroke({ width: hovered ? 2.5 : 1.5, color: border, alpha: 0.9 });
    // the preview lives only in the band between the title and the footer: whatever sticks out of its
    // bounds (glow, labels) is cut off instead of covering the text
    const band = { top: TILE_HEAD, bottom: TILE.h - TILE_FOOT };
    tile.mask.clear();
    tile.mask.rect(2, band.top, TILE.w - 4, band.bottom - band.top).fill({ color: 0xffffff });

    // the cover fills the band (cropped by the mask); until it loads, or if it is broken, the live preview
    const tex = u.cover ? coverTexture(u.id, u.cover) : undefined;
    tile.cover.visible = !!tex;
    tile.view.root.visible = !tex;
    if (tex) {
      const bw = TILE.w - 4;
      const bh = band.bottom - band.top;
      const k = Math.max(bw / tex.width, bh / tex.height);
      tile.cover.texture = tex;
      tile.cover.scale.set(k);
      tile.cover.position.set(2 + (bw - tex.width * k) / 2, band.top + (bh - tex.height * k) / 2);
    } else {
      // fit the universe into the band
      const shown = withRefs(u, s.world.universes);
      const b = tile.view.bounds(shown);
      const inner = { x: 10, y: band.top + 4, w: TILE.w - 20, h: band.bottom - band.top - 8 };
      const z = Math.min(0.6, inner.w / (b.x1 - b.x0), inner.h / (b.y1 - b.y0));
      tile.view.root.scale.set(z);
      tile.view.root.position.set(inner.x + inner.w / 2 - ((b.x0 + b.x1) / 2) * z, inner.y + inner.h / 2 - ((b.y0 + b.y1) / 2) * z);
      tile.view.draw(shown, info, t, dt, z);
    }

    if (tile.title.style.fontFamily !== theme.font) {
      tile.title.style.fontFamily = theme.font;
      tile.info.style.fontFamily = theme.font;
      tile.nuclei.style.fontFamily = theme.font;
      tile.burning.style.fontFamily = theme.font;
    }
    // a long title is cut with "…" so it stays inside the tile
    fitText(tile.title, TILE.w - 28, [theme.shape === "window" ? `~/${u.title}` : u.title]);
    tile.title.style.fill = theme.text;
    tile.title.position.set(14, 10);
    const burning = u.nodes.filter((n) => n.particle === "electron" && n.energy >= 0.7).length;
    // the number of nuclei sits at the right edge with the nucleus icon; the text gets the rest of the line
    const footY = TILE.h - 24;
    tile.nuclei.text = String(info ? Object.keys(info.odds).length : 0);
    tile.nuclei.style.fill = border;
    tile.nuclei.position.set(TILE.w - 14 - tile.nuclei.width, footY);
    const iconSize = 13;
    tile.nucleiIcon.width = tile.nucleiIcon.height = iconSize;
    tile.nucleiIcon.tint = border;
    tile.nucleiIcon.position.set(tile.nuclei.x - 4 - iconSize / 2, footY + tile.nuclei.height / 2);
    // strong problems: the same kind of badge to the left of it, in the problem colour
    let left = tile.nucleiIcon.x - iconSize / 2;
    tile.burning.visible = tile.burningIcon.visible = burning > 0;
    if (burning > 0) {
      tile.burning.text = String(burning);
      tile.burning.style.fill = theme.base.electron;
      tile.burning.position.set(left - 10 - tile.burning.width, footY);
      tile.burningIcon.width = tile.burningIcon.height = iconSize;
      tile.burningIcon.tint = theme.base.electron;
      tile.burningIcon.position.set(tile.burning.x - 4 - iconSize / 2, footY + tile.burning.height / 2);
      left = tile.burningIcon.x - iconSize / 2;
    }
    const textMax = left - 10 - 14;
    const now = info?.health ?? null;
    const planned = info?.health_planned ?? null;
    // the longest wording that fits the tile; if even the shortest does not, it is cut with "…"
    fitText(tile.info, textMax, [forecastText(now, planned), forecastText(now, planned, true)]);
    tile.info.style.fill = border;
    tile.info.position.set(14, footY);
  });
  for (const [id, tile] of [...tiles]) {
    if (alive.has(id)) continue;
    tile.view.destroy();
    tile.c.destroy({ children: true });
    tiles.delete(id);
  }
}

/** Sets the first of `variants` (longest first) that fits in `max` px; the last one is cut with "…" if it still does not. */
function fitText(label: Text, max: number, variants: string[]) {
  for (const v of variants) {
    label.text = v;
    if (label.width <= max) return;
  }
  const last = variants[variants.length - 1];
  for (let n = last.length - 1; n > 0; n--) {
    label.text = `${last.slice(0, n).trimEnd()}…`;
    if (label.width <= max) return;
  }
}

/** Pseudo-random 0..1 from integers: stable within one glitch step, so the jitter is steppy, not smeared. */
function hash01(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Light interference and shake while the pointer is over a map tile: a jolt on entry that settles into a faint tremor. */
function tileGlitch(tile: Tile, id: number, hovered: boolean, t: number) {
  tile.noise.clear();
  if (!hovered) {
    tile.hoverAt = undefined;
    tile.c.position.set(tile.x, tile.y);
    tile.band.x = 0;
    return;
  }
  tile.hoverAt ??= t;
  const age = t - tile.hoverAt;
  const kick = Math.exp(-age * 5); // 1 on entry → 0
  const step = Math.floor(t * 18); // ~18 glitch frames per second
  const r = (k: number) => hash01(step + k * 17.3, id);
  const amp = 0.6 + 2.4 * kick;
  tile.c.position.set(tile.x + (r(1) - 0.5) * 2 * amp, tile.y + (r(2) - 0.5) * 2 * amp * 0.6);
  // now and then the picture slips sideways for a moment
  tile.band.x = r(3) < 0.12 + 0.4 * kick ? (r(4) - 0.5) * 8 : 0;
  // a few thin strips of static
  const strips = 1 + Math.floor(r(5) * (2 + 4 * kick));
  for (let i = 0; i < strips; i++) {
    const y = 2 + r(10 + i) * (TILE.h - 4);
    const x0 = r(20 + i) * TILE.w * 0.5;
    const w = (0.2 + r(30 + i) * 0.8) * (TILE.w - x0);
    const h = 1 + Math.floor(r(40 + i) * 2);
    tile.noise.rect(x0, y, w, h).fill({ color: theme.text, alpha: 0.05 + 0.12 * r(50 + i) + 0.1 * kick });
  }
}

// ---------------- input ----------------

/** What the mouse is doing after a press on the canvas. */
type Gesture =
  | { kind: "pan" }
  | { kind: "node"; id: number; dx: number; dy: number } // dx,dy: grab point relative to the particle centre
  | { kind: "link"; from: number }
  | { kind: "grow"; ref: GrowRef } // a "grow" button in the corner of a sphere
  | { kind: "mark"; ref: MarkRef } // description / attachments mark next to an element
  | { kind: "info"; nucleus: number; zone: Zone; x: number; y: number } // x,y: grab point in world coordinates; zone: which side sphere
  | { kind: "stage"; nucleus: number; x: number; y: number }; // the whole sphere of a nucleus, x,y as for "info"
let down: { x: number; y: number; moved: boolean; g: Gesture } | null = null;
let hoverTile: number | undefined;

function tileAt(x: number, screenY: number): number | undefined {
  if (screenY < HEADER_H) return undefined; // the header covers whatever is scrolled under it
  const y = screenY + homeScroll;
  for (const [id, t] of tiles) {
    if (x >= t.x && x <= t.x + TILE.w && y >= t.y && y <= t.y + TILE.h) return id;
  }
  return undefined;
}

const canvas = app.canvas;
canvas.addEventListener("pointerdown", onPointerDown);
function onPointerDown(e: PointerEvent) {
  closeMenu();
  if (e.button !== 0 || e.ctrlKey) return; // right button / ctrl+click open the context menu, they do not pan or drag
  canvas.setPointerCapture(e.pointerId);
  let g: Gesture = { kind: "pan" };
  const u = universe();
  if (u) {
    const w = toWorld(e.clientX, e.clientY);
    const grow = mainView.growHit(w.x, w.y);
    const mark = mainView.markHit(w.x, w.y);
    const handle = mainView.handleHit(u, w.x, w.y, view().z);
    const hit = mainView.hit(u, w.x, w.y);
    const n = u.nodes.find((x) => x.id === hit);
    if (mark) {
      g = { kind: "mark", ref: mark };
    } else if (grow) {
      g = { kind: "grow", ref: grow };
    } else if (handle !== undefined) {
      g = { kind: "link", from: handle };
      mainView.linkDrag = { from: handle, x: w.x, y: w.y };
    } else if (n && (inSphere(n.particle) || n.particle === "goal" || n.particle === "outcome")) {
      const p = mainView.pos(n.id) ?? { x: n.pos[0], y: n.pos[1] };
      g = { kind: "node", id: n.id, dx: w.x - p.x, dy: w.y - p.y };
    } else if (!n) {
      const zone = mainView.zoneHit(u, w.x, w.y);
      const stage = mainView.stageHit(u, state.snap?.info[u.id], w.x, w.y);
      if (zone) g = { kind: "info", nucleus: zone.nucleus, zone: zone.zone, x: w.x, y: w.y };
      else if (stage !== undefined) g = { kind: "stage", nucleus: stage, x: w.x, y: w.y };
    }
  }
  down = { x: e.clientX, y: e.clientY, moved: false, g };
}

canvas.addEventListener("pointermove", (e) => {
  // After a native popup (the theme <select>) WebKit misses the mouse-up and thinks the button is still held,
  // so the next press arrives as a "button changed" pointermove instead of pointerdown: treat it as a press.
  if (!down && e.button === 0 && (e.buttons & 1) !== 0) {
    onPointerDown(e);
    return;
  }
  if (state.open === null) {
    hoverTile = tileAt(e.clientX, e.clientY);
    canvas.style.cursor = hoverTile !== undefined ? "pointer" : "default";
    showBadgeTip(hoverTile, e.clientX, e.clientY);
    return;
  }
  const u = universe();
  const w = toWorld(e.clientX, e.clientY);
  if (down && (down.moved || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4)) {
    down.moved = true;
    const g = down.g;
    if (g.kind === "pan") {
      if (focus.on) {
        const v = view();
        setFocusView({ x: v.x + e.movementX, y: v.y + e.movementY }, v.z);
      } else {
        state.pan.x += e.movementX;
        state.pan.y += e.movementY;
      }
    } else if (g.kind === "node") {
      mainView.drag = { id: g.id, x: w.x - g.dx, y: w.y - g.dy };
      // a problem or solution over the sphere of another nucleus moves there when dropped
      const n = u?.nodes.find((x) => x.id === g.id);
      const into = u && n && (n.particle === "electron" || n.particle === "proton")
        ? mainView.stageHit(u, state.snap?.info[u.id], w.x, w.y)
        : undefined;
      mainView.dropTarget = into !== n?.orbit ? into : undefined;
    } else if (g.kind === "grow" || g.kind === "mark") {
      // a press on a button that turned into a drag does nothing
    } else if (g.kind === "info") {
      mainView.infoDrag = { nucleus: g.nucleus, zone: g.zone, dx: w.x - g.x, dy: w.y - g.y };
    } else if (g.kind === "stage") {
      mainView.stageDrag = { nucleus: g.nucleus, dx: w.x - g.x, dy: w.y - g.y };
    } else {
      mainView.linkDrag = { from: g.from, x: w.x, y: w.y };
    }
  }
  state.hoveredGrow = u && !down ? mainView.growHit(w.x, w.y) : undefined;
  mainView.hoverButton = u && !down ? mainView.deviceHit(w.x, w.y) : undefined;
  state.hovered = u && !state.hoveredGrow ? mainView.hit(u, w.x, w.y) : undefined;
  const mark = u && !down ? mainView.markHit(w.x, w.y) : undefined;
  const markTitle = { body: t("Показать описание"), files: t("Показать вложения"), avatar: t("Показать аватар крупно") };
  const hb = mainView.hoverButton;
  const hbTitle = hb && u?.nodes.find((n) => n.id === hb.node)?.buttons?.find((b) => b.id === hb.button)?.title;
  canvas.title = mark ? markTitle[mark.mark] : hb ? t("Запустить: {name}", { name: hbTitle ?? "" }) : growCaption(u, state.hoveredGrow);
  state.hoveredHandle = u && !down ? mainView.handleHit(u, w.x, w.y, view().z) : undefined;
  showTip(u, down ? undefined : state.hovered, e.clientX, e.clientY);
  state.hoveredLink =
    !down && state.hovered === undefined && state.hoveredHandle === undefined
      ? mainView.linkHit(w.x, w.y, view().z)
      : undefined;
  canvas.style.cursor = down?.moved
    ? down.g.kind === "link"
      ? "crosshair"
      : "grabbing"
    : state.hoveredHandle !== undefined
      ? "crosshair"
      : mark?.mark === "avatar"
        ? "zoom-in"
        : mark || state.hovered !== undefined || state.hoveredLink !== undefined || state.hoveredGrow !== undefined
        ? "pointer"
        : u && (mainView.zoneHit(u, w.x, w.y)?.nucleus ?? mainView.stageHit(u, state.snap?.info[u.id], w.x, w.y)) !== undefined
          ? "grab"
          : "default";
});

/** Hint for a "grow" button: what it adds, in the words of that sphere. */
function growCaption(u: Universe | undefined, g: GrowRef | undefined): string {
  const nucleus = g && u?.nodes.find((n) => n.id === g.nucleus);
  if (!nucleus) return "";
  const opt = growOptions("goal", namesOf(nucleus)).find((o) => o.particle === g.particle);
  return opt ? t("Добавить: {what}", { what: opt.caption }) : "";
}

/** Grow a particle out of `parent`, select it and put the cursor into its text. */
async function growFrom(u: Universe, parent: number, particle: Particle) {
  const nid = await act(() => api.grow(u.id, parent, particle));
  if (nid !== undefined) {
    state.selectedLink = undefined;
    state.selected = nid;
    setPanelCollapsed(false);
    invalidatePanel();
    refreshPanel();
    panelEl.querySelector<HTMLTextAreaElement>('[data-field="text"]')?.focus();
  }
}

// ---------------- tooltip: full text of a particle whose label was cut ----------------

const tipEl = $<HTMLElement>("#tip");
function showTip(u: Universe | undefined, id: number | undefined, x: number, y: number) {
  const n = u && id !== undefined ? u.nodes.find((k) => k.id === id) : undefined;
  if (!u || !n || !mainView.isCut(n.id)) {
    tipEl.hidden = true;
    return;
  }
  if (tipEl.dataset.id !== String(n.id)) {
    tipEl.dataset.id = String(n.id);
    tipEl.innerHTML = `<div class="tip-head"><span class="dot"></span><b></b></div><div class="tip-text"></div>`;
    tipEl.querySelector<HTMLElement>(".dot")!.style.background = hex(color(n));
    tipEl.querySelector("b")!.textContent = particleTitle(n, namesOf(sphereOf(u, n)), sphereOf(u, n)?.kind);
    tipEl.querySelector(".tip-text")!.textContent = n.text;
  }
  placeTip(x, y);
}

/** Shows the tooltip at the pointer, kept on screen. */
function placeTip(x: number, y: number) {
  tipEl.hidden = false;
  const r = tipEl.getBoundingClientRect();
  const left = Math.min(x + 16, window.innerWidth - r.width - 8);
  const top = y + 18 + r.height > window.innerHeight ? y - r.height - 12 : y + 18;
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${top}px`;
}
canvas.addEventListener("pointerleave", () => (tipEl.hidden = true));

/** On the list of maps: what the icon badges in a tile's footer count, while the pointer is over one. */
function showBadgeTip(id: number | undefined, x: number, y: number) {
  const tile = id !== undefined ? tiles.get(id) : undefined;
  const over = (icon: Sprite, label: Text) => {
    if (!icon.visible) return false;
    const a = icon.getBounds();
    const b = label.getBounds();
    return x >= a.minX - 3 && x <= b.maxX + 3 && y >= Math.min(a.minY, b.minY) - 3 && y <= Math.max(a.maxY, b.maxY) + 3;
  };
  // a title cut with "…": its full text while the pointer is over it
  const overTitle = () => {
    const b = tile!.title.getBounds();
    return x >= b.minX - 3 && x <= b.maxX + 3 && y >= b.minY - 3 && y <= b.maxY + 3;
  };
  const fullTitle = state.snap?.world.universes.find((u) => u.id === id)?.title;
  const titleCut = !!tile && fullTitle !== undefined && tile.title.text.endsWith("…") && !tile.title.text.endsWith(fullTitle);
  const text = !tile
    ? undefined
    : titleCut && overTitle()
      ? fullTitle
      : over(tile.nucleiIcon, tile.nuclei)
      ? t("Ядер на карте: {n}", { n: tile.nuclei.text })
      : over(tile.burningIcon, tile.burning)
        ? t("Сильных проблем (сила от 70%): {n}", { n: tile.burning.text })
        : undefined;
  if (!text) {
    if (tipEl.dataset.id?.startsWith("badge:")) tipEl.hidden = true;
    return;
  }
  if (tipEl.dataset.id !== `badge:${text}`) {
    tipEl.dataset.id = `badge:${text}`;
    tipEl.innerHTML = `<div class="tip-text"></div>`;
    tipEl.querySelector(".tip-text")!.textContent = text;
  }
  placeTip(x, y);
}

canvas.addEventListener("pointerup", async (e) => {
  const d = down;
  down = null;
  if (!d) return;
  if (state.open === null) {
    const id = tileAt(e.clientX, e.clientY);
    if (!d.moved && id !== undefined) openUniverse(id);
    return;
  }
  const u = universe();
  if (!u) return;
  const w = toWorld(e.clientX, e.clientY);
  const hit = mainView.hit(u, w.x, w.y);

  // a link pulled out of a handle
  if (d.g.kind === "link") {
    const from = d.g.from;
    mainView.linkDrag = undefined;
    if (hit === undefined || hit === from) {
      if (!d.moved) select(from); // a plain click on the handle selects the particle
      return;
    }
    await act(() => api.connect(u.id, from, hit).then((label) => toast(t("Вектор: {label}", { label }), 1800)));
    return;
  }

  // description / attachments mark next to an element
  if (d.g.kind === "mark") {
    if (!d.moved) {
      if (d.g.ref.mark === "avatar") showAvatar(u.id, d.g.ref.id);
      else showPeek(u, d.g.ref, e.clientX, e.clientY);
    }
    return;
  }

  // a "grow" button in the corner of a sphere
  if (d.g.kind === "grow") {
    if (!d.moved) await growFrom(u, d.g.ref.nucleus, d.g.ref.particle);
    return;
  }

  // the side sphere of neutral information dropped somewhere
  if (d.g.kind === "info" && d.moved) {
    const { nucleus, zone } = d.g;
    const g = u.nodes.find((n) => n.id === nucleus);
    const old = (zone === "data" ? g?.data_offset : zone === "linked" ? g?.linked_offset : g?.info_offset) ?? [0, 0];
    const shift: [number, number] = [old[0] + w.x - d.g.x, old[1] + w.y - d.g.y];
    const place = zone === "data" ? api.placeData : zone === "linked" ? api.placeLinked : api.placeInfo;
    await act(() => place(u.id, nucleus, shift));
    mainView.infoDrag = undefined;
    return;
  }

  // the whole sphere of a nucleus dropped somewhere
  if (d.g.kind === "stage" && d.moved) {
    const nucleus = d.g.nucleus;
    const old = u.nodes.find((n) => n.id === nucleus)?.stage_offset ?? [0, 0];
    const shift: [number, number] = [old[0] + w.x - d.g.x, old[1] + w.y - d.g.y];
    await act(() => api.placeStage(u.id, nucleus, shift));
    mainView.stageDrag = undefined;
    return;
  }

  // a particle dropped somewhere
  if (d.g.kind === "node" && d.moved) {
    const id = d.g.id;
    const pos: [number, number] = [w.x - d.g.dx, w.y - d.g.dy];
    const target = mainView.dropTarget;
    mainView.dropTarget = undefined;
    if (target !== undefined) await act(() => api.moveNode(u.id, id, target, pos));
    else await act(() => api.placeNode(u.id, id, pos));
    mainView.drag = undefined;
    select(id);
    return;
  }
  if (d.moved) return;

  // a click on a button of a control panel on the map: run it
  const press = mainView.deviceHit(w.x, w.y);
  if (press && state.linkingFrom === undefined) {
    select(press.node);
    await act(() => api.deviceRun(u.id, press.node, press.button));
    return;
  }

  // a click
  if (state.linkingFrom !== undefined && hit !== undefined) {
    const from = state.linkingFrom;
    state.linkingFrom = undefined;
    act(() => api.connect(u.id, from, hit).then((label) => toast(t("Вектор: {label}", { label }))));
    return;
  }
  const link = hit === undefined ? mainView.linkHit(w.x, w.y, view().z) : undefined;
  if (link) {
    state.selected = undefined;
    state.selectedLink = link;
    setPanelCollapsed(false);
    invalidatePanel();
    refreshPanel();
    return;
  }
  // a click inside a contour selects its nucleus: the panel then shows the plan of solutions
  const sphere = hit === undefined ? mainView.sphereHit(u, state.snap?.info[u.id], w.x, w.y) : undefined;
  select(hit ?? sphere);
  // a click on an element zooms onto it; on empty space the map's own view comes back
  if (hit !== undefined) focusOn(hit);
  else if (sphere === undefined) focusOff();
});

// ---------------- context menu (right click) ----------------

canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const u = universe();
  const s = state.snap;
  if (state.open === null) return showTileMenu(e);
  if (!u || !s) return;
  const w = toWorld(e.clientX, e.clientY);
  const hit = mainView.hit(u, w.x, w.y);
  const link = hit === undefined ? mainView.linkHit(w.x, w.y, view().z) : undefined;
  // actions of the menu work on the selection, so select what it was opened on
  let target: MenuTarget = {};
  if (hit !== undefined) {
    select(hit);
    target = { node: hit };
  } else if (link) {
    state.selected = undefined;
    state.selectedLink = link;
    setPanelCollapsed(false);
    invalidatePanel();
    refreshPanel();
    target = { link };
  } else {
    const sphere = mainView.sphereHit(u, s.info[u.id], w.x, w.y);
    if (sphere !== undefined) {
      select(sphere);
      target = { sphere };
    }
  }
  const html = contextMenuHtml({ snap: s, universe: u, info: s.info[u.id], aiBusy: state.aiBusy }, target);
  if (!html) return;
  openMenu(html, e);
});

function openMenu(html: string, e: MouseEvent) {
  ctxEl.innerHTML = html;
  ctxEl.hidden = false;
  tipEl.hidden = true;
  // keep it on screen
  const r = ctxEl.getBoundingClientRect();
  ctxEl.style.left = `${Math.min(e.clientX, window.innerWidth - r.width - 8)}px`;
  ctxEl.style.top = `${Math.min(e.clientY, window.innerHeight - r.height - 8)}px`;
}

/** Right click on a map's tile in the list of maps: its cover. */
function showTileMenu(e: MouseEvent) {
  const uid = tileAt(e.clientX, e.clientY);
  const u = state.snap?.world.universes.find((x) => x.id === uid);
  if (!u) return;
  const item = (act: string, label: string, extra = "") => `<button data-act="${act}" data-uid="${u.id}" ${extra}>${label}</button>`;
  const html = u.cover
    ? item("cover-pick", `${COVER_ICON} ${t("Заменить обложку…")}`) +
      item("cover-remove", t("Убрать обложку"), `class="danger" title="${t("Файл перенесётся в ~/.telica/files/deleted")}"`)
    : item("cover-pick", `${COVER_ICON} ${t("Обложка…")}`, `title="${t("Картинка на плитке вместо миниатюры карты")}"`);
  openMenu(html, e);
}

/** File picker for a cover; `coverFor` is the map it was opened for. */
const coverInput = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
document.body.append(coverInput);
let coverFor: number | undefined;
coverInput.addEventListener("change", () => {
  const f = coverInput.files?.[0];
  const uid = coverFor;
  coverInput.value = "";
  if (!f || uid === undefined) return;
  if (f.size > MAX_ATTACH) toast(t("«{name}» больше 200 МБ — не подходит", { name: f.name }));
  else void act(() => api.setCover(uid, f));
});

function closeMenu() {
  ctxEl.hidden = true;
}
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeMenu();
    // full screen first returns to the small window, the next Esc closes it
    if (peekEl.classList.contains("peek-full")) setPeekFull(false);
    else closePeek();
  }
});
window.addEventListener("blur", closeMenu);
canvas.addEventListener("wheel", closeMenu, { passive: true });

// ---------------- peek: a click on the description / attachments mark shows the description or the attachments over the map ----------------
// A floating window (float.ts): it stays open while the map is used; Esc, its close button or leaving the map closes it.

const peekEl = $<HTMLElement>("#peek");
function closePeek() {
  peekEl.hidden = true;
  setPeekFull(false);
}
/** The description in the peek over the whole screen, or back in its small window. */
function setPeekFull(on: boolean) {
  peekEl.classList.toggle("peek-full", on);
  const btn = peekEl.querySelector<HTMLElement>('[data-peek="full"]');
  if (!btn) return;
  btn.innerHTML = on ? ICON.expand : ICON.fullscreen;
  btn.title = on ? t("Обычный размер (Esc)") : t("На весь экран");
}
function showPeek(u: Universe, ref: MarkRef, x: number, y: number) {
  const n = u.nodes.find((k) => k.id === ref.id);
  if (!n) return;
  const uid = u.id;
  // already open on another element: hide and flush styles, so the entrance animation plays again
  peekEl.hidden = true;
  peekEl.classList.remove("peek-full");
  void peekEl.offsetWidth;
  const full = ref.mark === "body" ? `<button class="quiet icon push" data-peek="full" title="${t("На весь экран")}">${ICON.fullscreen}</button>` : "";
  peekEl.innerHTML = `<div class="peek-head"><span class="dot"></span><b></b>${full}
      <button class="quiet icon${full ? "" : " push"}" data-peek="close" title="${t("Закрыть (Esc)")}">${ICON.close}</button></div>`;
  peekEl.querySelector<HTMLElement>(".dot")!.style.background = hex(color(n));
  peekEl.querySelector("b")!.textContent = n.text || particleTitle(n, namesOf(sphereOf(u, n)), sphereOf(u, n)?.kind);
  if (ref.mark === "body") {
    const md = document.createElement("div");
    md.className = "md peek-body";
    md.innerHTML = renderMarkdown(n.body ?? "");
    peekEl.appendChild(md);
    const foot = document.createElement("div");
    foot.className = "row";
    foot.innerHTML = `<button class="quiet" data-peek="edit">${ICON.pencil} ${t("Править")}</button>`;
    peekEl.appendChild(foot);
  } else {
    const list = document.createElement("ul");
    list.className = "attachments";
    for (const a of n.attachments ?? []) {
      const li = document.createElement("li");
      li.innerHTML = `<div class="att-row"><span class="att-icon"></span><button class="att-name" data-peek="open"><span></span><small></small></button></div>`;
      li.querySelector(".att-icon")!.innerHTML = ATTACH_ICON[a.kind];
      li.querySelector(".att-name span")!.textContent = a.name;
      li.querySelector("small")!.textContent = a.kind === "link" ? (a.url ?? "") : fileSize(a.size);
      const btn = li.querySelector<HTMLElement>(".att-name")!;
      btn.dataset.aid = String(a.id);
      btn.title = attachOpenTitle(a);
      list.appendChild(li);
    }
    peekEl.appendChild(list);
  }
  peekEl.dataset.uid = String(uid);
  peekEl.dataset.id = String(n.id);
  movable(peekEl, peekEl.querySelector<HTMLElement>(".peek-head")!);
  peekEl.hidden = false;
  tipEl.hidden = true;
  // keep it on screen
  const r = peekEl.getBoundingClientRect();
  peekEl.style.left = `${Math.max(8, Math.min(x + 8, window.innerWidth - r.width - 8))}px`;
  peekEl.style.top = `${Math.max(8, Math.min(y + 8, window.innerHeight - r.height - 8))}px`;
}
peekEl.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-peek]");
  if (!el) return;
  const uid = Number(peekEl.dataset.uid);
  const id = Number(peekEl.dataset.id);
  switch (el.dataset.peek) {
    case "close":
      return closePeek();
    case "full":
      return setPeekFull(!peekEl.classList.contains("peek-full"));
    case "edit":
      closePeek();
      return openBodyEditor(id);
    case "open": {
      const aid = Number(el.dataset.aid);
      const u = universe();
      if (u?.id === uid && isVideo(u, id, aid)) {
        closePeek();
        return playVideo(uid, id, aid);
      }
      return void act(() => api.openAttachment(uid, id, aid, false));
    }
  }
});

/** Collapse or expand the side panel; the view centre moves with it, so the pan shifts to keep the picture put. */
function setPanelCollapsed(collapsed: boolean) {
  if (panelCollapsed() === collapsed) return;
  const before = viewCenter();
  localStorage.setItem(PANEL_KEY, collapsed ? "1" : "0");
  const after = viewCenter();
  state.pan.x += before.x - after.x;
  syncChrome();
}

function select(id: number | undefined) {
  state.selectedLink = undefined;
  state.selected = id;
  if (id !== undefined) setPanelCollapsed(false);
  invalidatePanel();
  refreshPanel();
}

canvas.addEventListener(
  "wheel",
  (e) => {
    if (state.open === null) {
      e.preventDefault();
      // pinch on the trackpad (ctrlKey) or ⌘ + wheel resizes the map list tiles; the plain wheel scrolls it
      if (!e.ctrlKey && !e.metaKey) {
        homeScroll = Math.max(0, homeScroll + e.deltaY);
        return;
      }
      setTileScale((TILE.w / TILE_BASE.w) * Math.exp(-e.deltaY * 0.01));
      return;
    }
    e.preventDefault();
    const before = toWorld(e.clientX, e.clientY);
    const factor = Math.exp(-e.deltaY * 0.0015);
    if (focus.on) {
      const c = viewCenter();
      const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, view().z * factor));
      setFocusView({ x: e.clientX - c.x - before.x * z, y: e.clientY - c.y - before.y * z }, z);
      return;
    }
    state.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, state.zoom * factor));
    const c = viewCenter();
    state.pan.x = e.clientX - c.x - before.x * state.zoom;
    state.pan.y = e.clientY - c.y - before.y * state.zoom;
  },
  { passive: false },
);

// ---------------- zoom slider (bottom left) ----------------
// The slider is logarithmic: equal steps feel like equal zoom changes. Zooming from it keeps the view centre fixed.

const zoomToRange = (z: number) => Math.round((Math.log(z / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN)) * 1000);
const rangeToZoom = (v: number) => ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, v / 1000);

function setZoom(z: number) {
  const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
  const k = next / state.zoom;
  state.zoom = next;
  state.pan = { x: state.pan.x * k, y: state.pan.y * k };
}

/** Called every frame: the zoom also changes by wheel, «show all» and search jumps. */
function syncZoomSlider() {
  if (document.activeElement !== zoomRange) zoomRange.value = String(zoomToRange(state.zoom));
  const text = `${Math.round(state.zoom * 100)}%`;
  if (zoomVal.textContent !== text) zoomVal.textContent = text;
}

zoomRange.addEventListener("input", () => setZoom(rangeToZoom(Number(zoomRange.value))));
// release focus after dragging, so keyboard shortcuts and the per-frame sync work again
zoomRange.addEventListener("change", () => zoomRange.blur());
zoomEl.addEventListener("click", (e) => {
  const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
  if (act === "zoom-in") setZoom(state.zoom * 1.25);
  else if (act === "zoom-out") setZoom(state.zoom / 1.25);
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.linkingFrom !== undefined) {
    state.linkingFrom = undefined;
    toast(t("Вектор отменён"), 1500);
  }
  // Delete / Backspace removes the selected link or particle — after asking
  const typing = (e.target as HTMLElement).closest("input, textarea");
  if ((e.key === "Delete" || e.key === "Backspace") && !typing && state.open !== null && !modalOpen()) {
    e.preventDefault();
    if (state.selectedLink) deleteLink();
    else if (state.selected !== undefined) deleteNode(state.selected);
  }
});

// ---------------- asking before deleting ----------------

let modal: HTMLElement | null = null;
function modalOpen() {
  return modal !== null;
}

/** In-app yes/no dialog (the webview's confirm() is not reliable in Tauri). */
function ask(question: string, detail: string, yes = t("Удалить")): Promise<boolean> {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "modal";
    el.innerHTML = `<div class="dialog" role="alertdialog">
      <div class="q"></div><div class="muted d"></div>
      <div class="row end"><button data-no>${t("Отмена")}</button><button class="danger solid" data-yes></button></div></div>`;
    el.querySelector(".q")!.textContent = question;
    el.querySelector(".d")!.textContent = detail;
    el.querySelector("[data-yes]")!.textContent = yes;
    const done = (v: boolean) => {
      window.removeEventListener("keydown", onKey, true);
      el.remove();
      modal = null;
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      // Enter presses the focused button, "Cancel" by default: a stray Enter never deletes
      if (e.key === "Escape") done(false);
      else if (e.key === "Enter") done(document.activeElement === el.querySelector("[data-yes]"));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest("[data-yes]")) done(true);
      else if (t.closest("[data-no]") || t === el) done(false);
    });
    window.addEventListener("keydown", onKey, true);
    document.body.appendChild(el);
    modal = el;
    el.querySelector<HTMLButtonElement>("[data-no]")!.focus();
  });
}

function nodeName(u: Universe, id: number): string {
  const n = u.nodes.find((x) => x.id === id);
  return n ? `«${n.text || t("без названия")}»` : `#${id}`;
}

async function deleteLink() {
  const u = universe();
  const l = state.selectedLink;
  if (!u || !l) return;
  const ok = await ask(t("Удалить вектор?"), `${nodeName(u, l.from)} → ${nodeName(u, l.to)}`);
  if (!ok) return;
  await act(() => api.removeLink(u.id, l.from, l.to).then(() => toast(t("Вектор удалён"), 1500)));
  state.selectedLink = undefined;
  invalidatePanel();
  refreshPanel();
}

async function exportJson() {
  const u = universe();
  if (!u) return;
  const ok = await ask(
    t("Выгрузить карту в JSON?"),
    t("Копия «{title}» появится в папке «Загрузки».", { title: u.title }),
    t("Выгрузить"),
  );
  if (!ok) return;
  await act(() => api.exportJson(u.id).then((p) => toast(t("Копия: {path}", { path: p }), 6000)));
}

async function deleteNode(id: number) {
  const u = universe();
  const n = u?.nodes.find((x) => x.id === id);
  if (!u || !n || n.particle === "outcome") return;
  if (isRoot(u, n)) return;
  // a link goes without asking: its original stays where it is
  if (n.source) {
    await act(() => api.removeNode(u.id, id));
    return select(undefined);
  }
  // links of other nuclei to this element stay, shown as gone
  const linked = (state.snap?.world.universes ?? []).reduce(
    (k, m) => k + m.nodes.filter((x) => x.source?.universe === u.id && x.source.node === id).length,
    0,
  );
  const tail = linked ? " " + t("На него ссылаются другие ядра ({n}) — там останется пометка «оригинал удалён».", { n: linked }) : "";
  const goal = n.particle === "goal";
  const name = nodeName(u, id);
  const ok = await ask(
    goal ? t("Удалить ядро?") : t("Удалить ветку?"),
    (goal
      ? t("{name} и всё, что из него выросло, вместе со следующими ядрами.", { name })
      : t("{name} и всё, что из неё выросло, вместе с вложенными ядрами.", { name })) + tail,
  );
  if (!ok) return;
  await act(() => api.removeNode(u.id, id));
  select(undefined);
}

// ---------------- actions ----------------

/** Run a backend call, show its error, then pull a fresh snapshot. */
async function act<T>(f: () => Promise<T>): Promise<T | undefined> {
  try {
    return await f();
  } catch (e) {
    toast(String(e));
    return undefined;
  } finally {
    await poll();
  }
}

function refreshPanel() {
  const s = state.snap;
  const u = universe();
  if (!s || !u) return;
  renderPanel(panelEl, {
    snap: s,
    universe: u,
    info: s.info[u.id],
    selected: state.selected,
    selectedLink: state.selectedLink,
    aiBusy: state.aiBusy,
  });
  // controls of a panel / console on the map live in their own module (device.ts); a link shows its
  // original's, so what is done there goes to the original
  const n = u.nodes.find((x) => x.id === state.selected);
  const o = n?.source ? originalOf(s.world.universes, n) : undefined;
  if (o) mountDevice(panelEl, o.u, o.n, toast);
  else mountDevice(panelEl, u, n?.source ? undefined : n, toast);
}

const debounced = new Map<string, number>();
function debounce(key: string, ms: number, f: () => void) {
  clearTimeout(debounced.get(key));
  debounced.set(key, window.setTimeout(f, ms));
}

document.addEventListener("click", async (e) => {
  // a link in a description opens in the browser, never inside the app window
  const href = (e.target as HTMLElement).closest<HTMLAnchorElement>(".md a[href]");
  if (href) {
    e.preventDefault();
    const url = href.getAttribute("href") ?? "";
    if (/^https?:\/\//i.test(url)) void act(() => api.openUrl(url));
    else toast(t("Открываются только ссылки http/https"), 2500);
    return;
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!ctxEl.contains(e.target as Node)) closeMenu();
  else if (el && !(el as HTMLButtonElement).disabled) closeMenu(); // a chosen item closes the menu
  if (!el) return;
  if (![panelEl, navEl, homeBar, toolsEl, legendEl, ctxEl].some((c) => c.contains(el))) return;
  const a = el.dataset.act!;
  const u = universe();
  const id = state.selected;

  switch (a) {
    case "home":
      return openUniverse(null);
    case "export":
      return exportJson();
    case "crt":
      return toggleCrt();
    case "guide-settings":
      return guideSettings();
    case "about":
      if (modalOpen()) return;
      return openAbout({ open: (el) => (modal = el), close: () => (modal = null) });
    case "ask-all":
      if (modalOpen()) return;
      if (state.snap && needsUnlock(state.snap)) return guideSettings(true);
      return askAllDialog(toolHost());
    case "anim":
      return toggleAnim();
    case "panel":
      setPanelCollapsed(!panelCollapsed());
      if (!panelCollapsed()) refreshPanel();
      return;
    case "legend":
      localStorage.setItem(LEGEND_KEY, legendEl.hidden ? "1" : "0");
      return syncChrome();
    case "fit":
      if (u) fit(u);
      return;
    case "relayout":
      if (u) return act(() => api.resetLayout(u.id));
      return;
    case "cover-pick":
      coverFor = Number(el.dataset.uid);
      coverInput.click();
      return;
    case "cover-remove":
      return act(() => api.clearCover(Number(el.dataset.uid)));
    case "body-block":
      // a new tree / diagram / table: the large window, its editor right away
      if (id === undefined) return;
      flushBody();
      return openBodyEditor(id, { kind: blockKind(el.dataset.block) });
    case "body-full":
      if (id === undefined) return;
      flushBody();
      return openBodyEditor(id);
    case "goto":
      state.selected = Number(el.dataset.id);
      invalidatePanel();
      return refreshPanel();
  }
  if (!u) return;
  switch (a) {
    case "unlink":
      return deleteLink();
    case "deluniverse":
      if (await ask(t("Удалить карту?"), t("«{title}» со всеми ядрами. Отменить будет нельзя.", { title: u.title }))) {
        await act(() => api.deleteUniverse(u.id));
        openUniverse(null);
      }
      return;
  }
  if (id === undefined) return;
  switch (a) {
    case "grow":
      return growFrom(u, id, el.dataset.p as Particle);
    case "kind":
      return act(() => api.setSphere(u.id, id, el.dataset.v as SphereKind));
    case "status":
      return act(() => api.updateNode(u.id, id, { status: el.dataset.v as Status }));
    case "level":
      return act(() => api.updateNode(u.id, id, { energy: Number(el.dataset.v) }));
    case "nucleus": {
      const nid = await act(() => api.makeNucleus(u.id, id));
      if (nid !== undefined) {
        state.selected = nid;
        invalidatePanel();
      }
      return;
    }
    case "unpin":
      return act(() => api.placeNode(u.id, id, null));
    case "unpin-info":
      return act(() => api.placeInfo(u.id, id, null));
    case "unpin-data":
      return act(() => api.placeData(u.id, id, null));
    case "unpin-linked":
      return act(() => api.placeLinked(u.id, id, null));
    case "ref-add": {
      const nucleus = Number(el.dataset.id ?? id);
      if (nucleus) refDialog(u.id, nucleus);
      return;
    }
    case "ref-open": {
      const n = u.nodes.find((x) => x.id === id);
      if (n?.ref && !n.ref.gone) goToNode(n.ref.uid, n.ref.id);
      return;
    }
    case "unpin-stage":
      return act(() => api.placeStage(u.id, id, null));
    case "link":
      state.linkingFrom = id;
      toast(t("Кликни по элементу, с которым связать (Esc — отмена)"));
      return;
    case "delete":
      return deleteNode(id);
    case "avatar-pick":
      panelEl.querySelector<HTMLInputElement>('[data-field="avatar-input"]')?.click();
      return;
    case "avatar-view":
      return showAvatar(u.id, id);
    case "avatar-remove":
      return act(() => api.clearAvatar(u.id, id));
    case "att-file":
      panelEl.querySelector<HTMLInputElement>('[data-field="att-input"]')?.click();
      return;
    case "att-link":
      return linkDialog(u.id, id);
    case "att-open":
      if (isVideo(u, id, Number(el.dataset.aid))) return playVideo(u.id, id, Number(el.dataset.aid));
      return void act(() => api.openAttachment(u.id, id, Number(el.dataset.aid), false));
    case "att-reveal":
      return void act(() => api.openAttachment(u.id, id, Number(el.dataset.aid), true));
    case "att-remove": {
      const aid = Number(el.dataset.aid);
      const at = u.nodes.find((n) => n.id === id)?.attachments?.find((x) => x.id === aid);
      if (!at) return;
      const detail = at.file ? t("«{name}» — файл перенесётся в ~/.telica/files/deleted.", { name: at.name }) : `«${at.name}»`;
      if (await ask(t("Убрать вложение?"), detail, t("Убрать"))) {
        await act(() => api.removeAttachment(u.id, id, aid));
      }
      return;
    }
    case "ai": {
      if (state.snap && needsUnlock(state.snap)) return guideSettings(true);
      // questions (up to two rounds; answers become notes of the nucleus) → proposals → the user picks
      const busy = async <T>(msg: string, f: () => Promise<T>) => {
        state.aiBusy.add(id);
        refreshPanel();
        toast(msg, 2000);
        const r = await act(f);
        state.aiBusy.delete(id);
        invalidatePanel();
        refreshPanel();
        return r;
      };
      const propose = async (answers: string[]) => {
        const hint = await busy(t("Проводник думает…"), () => api.aiExpand(u.id, id, answers, [], [], guideRequest(state.snap!)));
        if (hint === undefined) return;
        if (!hint.items.length && !hint.comment) return toast(t("Проводнику нечего предложить"));
        if (!modalOpen()) proposalsDialog(toolHost(), u.id, id, hint, namesOf(u.nodes.find((x) => x.id === id)));
      };
      const again = async (answers: string[]) => {
        if (!answers.length) return propose([]);
        const qs = await busy(t("Проводник уточняет…"), () => api.aiQuestions(u.id, id, answers, true, guideRequest(state.snap!)));
        if (qs === undefined) return;
        if (!qs.length) return propose([]);
        if (!modalOpen()) questionsDialog(toolHost(), qs, true, (more) => void propose(more));
      };
      const qs = await busy(t("Проводник собирает вопросы…"), () => api.aiQuestions(u.id, id, [], false, guideRequest(state.snap!)));
      if (qs === undefined) return;
      if (!qs.length) return propose([]);
      if (!modalOpen()) questionsDialog(toolHost(), qs, false, (answers) => void again(answers));
      return;
    }
    case "ai-conclude": {
      if (state.snap && needsUnlock(state.snap)) return guideSettings(true);
      state.aiBusy.add(id);
      refreshPanel();
      toast(t("Проводник пишет вывод…"), 2000);
      const done = await act(() => api.aiConclude(u.id, id, new Date().toLocaleDateString(LOCALE), guideRequest(state.snap!)));
      state.aiBusy.delete(id);
      if (done !== undefined) toast(t("Вывод Проводника — в описаниях ядра и его итогов"));
      invalidatePanel();
      return refreshPanel();
    }
    case "ai-estimate": {
      if (state.snap && needsUnlock(state.snap)) return guideSettings(true);
      state.aiBusy.add(id);
      refreshPanel();
      toast(t("Проводник оценивает шансы…"), 2000);
      const rows = await act(() => api.aiEstimate(u.id, id, guideRequest(state.snap!)));
      state.aiBusy.delete(id);
      invalidatePanel();
      refreshPanel();
      if (rows !== undefined && !modalOpen()) estimateDialog(toolHost(), u.id, rows);
      return;
    }
    case "ai-shorten": {
      if (state.snap && needsUnlock(state.snap)) return guideSettings(true);
      // what is being typed goes in first: the guide shortens the text as it is now
      const ta = panelEl.querySelector<HTMLTextAreaElement>('[data-field="body"]');
      if (ta) await act(() => api.updateNode(u.id, id, { body: ta.value }));
      state.aiBusy.add(id);
      refreshPanel();
      toast(t("Проводник сокращает…"), 2000);
      const done = await act(() => api.aiShorten(u.id, id, guideRequest(state.snap!)));
      state.aiBusy.delete(id);
      if (done !== undefined) toast(t("Сокращено; полный текст — под описанием"));
      invalidatePanel();
      return refreshPanel();
    }
    case "restore-full": {
      const done = await act(() => api.restoreFull(u.id, id));
      if (done !== undefined) toast(t("Полный текст вернулся в описание"));
      invalidatePanel();
      return refreshPanel();
    }
    case "ai-pult": {
      if (modalOpen()) return;
      if (state.snap && needsUnlock(state.snap)) return guideSettings(true);
      const n = u.nodes.find((x) => x.id === id);
      if (n?.particle !== "pult") return;
      return pultDialog(toolHost(), u.id, id, n.buttons ?? []);
    }
    case "ai-chat": {
      if (modalOpen()) return;
      if (state.snap && needsUnlock(state.snap)) return guideSettings(true);
      const n = u.nodes.find((x) => x.id === id);
      return chatDialog(toolHost(), u.id, id, n?.text ?? "");
    }
  }
});

panelEl.addEventListener("input", (e) => {
  const el = e.target as HTMLInputElement;
  const u = universe();
  const id = state.selected;
  if (!u) return;
  switch (el.dataset.field) {
    case "utitle":
      return debounce("utitle", 400, () => act(() => api.renameUniverse(u.id, el.value)));
    case "text": {
      if (id === undefined) return;
      const n = u.nodes.find((x) => x.id === id);
      if (n) n.text = el.value; // show it on the canvas right away
      return debounce(`text${id}`, 350, () => act(() => api.updateNode(u.id, id, { text: el.value })));
    }
    case "body": {
      if (id === undefined) return;
      const n = u.nodes.find((x) => x.id === id);
      if (n) n.body = el.value;
      if (el instanceof HTMLTextAreaElement) fitBody(el);
      return debounce(`body${id}`, 400, () => act(() => api.updateNode(u.id, id, { body: el.value })));
    }
    case "weight": {
      if (id === undefined) return;
      const v = Number(el.value) / 100;
      el.nextElementSibling!.textContent = `${Math.round(v * 100)}%`;
      return debounce(`weight${id}`, 150, () => act(() => api.updateNode(u.id, id, { energy: v })));
    }
    case "name-plus":
    case "name-minus":
    case "name-neutral":
    case "name-positive":
    case "name-negative": {
      if (id === undefined) return;
      const get = (k: string) => panelEl.querySelector<HTMLInputElement>(`[data-field="name-${k}"]`)?.value.trim() ?? "";
      const names: Names = {
        plus: get("plus"),
        minus: get("minus"),
        neutral: get("neutral"),
        positive: get("positive"),
        negative: get("negative"),
      };
      return debounce(`names${id}`, 500, () => act(() => api.setSphere(u.id, id, "custom", names)));
    }
  }
});
panelEl.addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement;
  const u = universe();
  if (el.dataset.field === "avatar-input" && u && state.selected !== undefined) {
    const f = el.files?.[0];
    const id = state.selected;
    el.value = "";
    if (f && f.size > MAX_ATTACH) toast(t("«{name}» больше 200 МБ — не подходит", { name: f.name }));
    else if (f) void act(() => api.setAvatar(u.id, id, f));
    return;
  }
  if (el.dataset.field === "att-input" && u && state.selected !== undefined) {
    const files = [...(el.files ?? [])];
    el.value = "";
    void attachFiles(u.id, state.selected, files);
    return;
  }
  if (el.dataset.field === "no-deadline" && u && state.selected !== undefined) {
    // a new term starts as the end of the day a week from now
    const d = new Date();
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 8).getTime() / 1000;
    const id = state.selected;
    act(() => api.setDeadline(u.id, id, el.checked ? null : end));
    return;
  }
  if (el.dataset.field === "deadline" && u && state.selected !== undefined) {
    const [y, m, day] = el.value.split("-").map(Number);
    if (!y || !m || !day) return;
    // the term lasts through the chosen day: it ends at the local midnight after it
    const end = new Date(y, m - 1, day + 1).getTime() / 1000;
    const id = state.selected;
    act(() => api.setDeadline(u.id, id, end));
    return;
  }
  if (el.dataset.field === "use-profile" && u) {
    act(() => api.setUseProfile(u.id, el.checked));
    return;
  }
  if (el.dataset.field === "achieved" && u && state.selected !== undefined) {
    const id = state.selected;
    act(() => api.updateNode(u.id, id, { achieved: el.checked }));
    return;
  }
  if (el.dataset.field === "final" && u && state.selected !== undefined) {
    const id = state.selected;
    act(() => api.updateNode(u.id, id, { final: el.checked }));
  }
});

/** Save the description typed in the panel right away (leaving the field, opening the large window). */
function flushBody() {
  const u = universe();
  const id = state.selected;
  const ta = panelEl.querySelector<HTMLTextAreaElement>('[data-field="body"]');
  if (!u || id === undefined || !ta || !debounced.has(`body${id}`)) return;
  clearTimeout(debounced.get(`body${id}`));
  debounced.delete(`body${id}`);
  const n = u.nodes.find((x) => x.id === id);
  if (n) n.body = ta.value;
  void act(() => api.updateNode(u.id, id, { body: ta.value }));
}

type BlockKind = "tree" | "diagram" | "table";
/** A tree, diagram or table of a description: `no` — its number on screen, none — a new one. */
interface BlockRef {
  kind: BlockKind;
  no?: number;
}
const blockKind = (s: string | undefined): BlockKind => (s === "table" ? "table" : s === "diagram" ? "diagram" : "tree");

/** Tree, diagram or table of a formatted description under `target` (they carry their number, see markdown.ts). */
function blockAt(target: HTMLElement): BlockRef | null {
  const el = target.closest<HTMLElement>(".md-tree[data-tree], .md-org[data-diagram], table[data-table]");
  if (!el) return null;
  if (el.dataset.tree !== undefined) return { kind: "tree", no: Number(el.dataset.tree) };
  if (el.dataset.diagram !== undefined) return { kind: "diagram", no: Number(el.dataset.diagram) };
  return { kind: "table", no: Number(el.dataset.table) };
}

/**
 * Description in a large window over the map: Markdown on the left, the formatted text on the right,
 * updated as you type. Saved while typing and on close (Esc, ⌘↵, «Готово», a click outside).
 * «Список», «Диаграмма», «Таблица» (or a click on such a block in the preview) edit that block graphically;
 * `open` opens the given block right away.
 */
function openBodyEditor(id: number, open?: BlockRef) {
  const u = universe();
  const n = u?.nodes.find((x) => x.id === id);
  if (!u || !n || modal) return;
  const uid = u.id;
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog md-dialog" role="dialog">
      <div class="md-dialog-head"><span class="q"></span><span class="muted" data-hint>${t("Markdown · Esc или ⌘↵ — готово")}</span>
        <button class="quiet push" data-block="diagram" title="${t("Вставить диаграмму-иерархию или править ту, в которой стоит курсор")}">${ICON.diagram} ${t("Диаграмма")}</button>
        <button class="quiet" data-block="tree" title="${t("Вставить дерево-список или править то, в котором стоит курсор")}">${ICON.tree} ${t("Список")}</button>
        <button class="quiet" data-block="table" title="${t("Вставить таблицу или править ту, в которой стоит курсор")}">${ICON.table} ${t("Таблица")}</button>
        <button class="quiet icon" data-full title="${t("Оформленный текст на весь экран (Esc — назад)")}">${ICON.fullscreen}</button>
        <button data-done>${ICON.check} ${t("Готово")}</button></div>
      <div class="md-split">
        <textarea class="md-edit" spellcheck="true"></textarea>
        <div class="md md-preview"></div>
      </div>
      <div class="block-host" hidden></div></div>`;
  floatWindow(el);
  el.querySelector(".q")!.textContent = n.text || t("Описание");
  const ta = el.querySelector<HTMLTextAreaElement>("textarea")!;
  const preview = el.querySelector<HTMLElement>(".md-preview")!;
  ta.placeholder = t("**жирный**, *курсив*, # заголовок, - список, - [ ] задача, [текст](https://…), `код`, | таблица |, ```tree — дерево по отступам");
  ta.value = n.body ?? "";
  let frame = 0;
  const show = () => {
    frame = 0;
    preview.innerHTML = ta.value.trim() ? renderMarkdown(ta.value) : `<span class="muted">${t("Здесь будет оформленный текст")}</span>`;
  };
  show();
  const save = () => act(() => api.updateNode(uid, id, { body: ta.value }));
  ta.addEventListener("input", () => {
    const cur = universe()?.nodes.find((x) => x.id === id);
    if (cur) cur.body = ta.value;
    if (!frame) frame = requestAnimationFrame(show);
    debounce(`body${id}`, 400, () => void save());
  });
  // graphic editor of one tree or table, shown in place of the text and the preview
  const split = el.querySelector<HTMLElement>(".md-split")!;
  const blockHost = el.querySelector<HTMLElement>(".block-host")!;
  const headBtns = el.querySelectorAll<HTMLElement>("[data-block], [data-done], [data-hint], [data-full]");
  // the formatted text alone over the whole screen, the Markdown hidden
  const dialog = el.querySelector<HTMLElement>(".md-dialog")!;
  const fullBtn = el.querySelector<HTMLElement>("[data-full]")!;
  const setFull = (on: boolean) => {
    dialog.classList.toggle("md-full", on);
    fullBtn.innerHTML = on ? ICON.expand : ICON.fullscreen;
    fullBtn.title = on ? t("Вернуть текст рядом (Esc)") : t("Оформленный текст на весь экран (Esc — назад)");
    if (!on) ta.focus();
  };
  fullBtn.addEventListener("click", () => setFull(!dialog.classList.contains("md-full")));
  let blockEd: { apply(): void } | null = null;
  /** `no` — number of the block on screen; none — the block under the cursor, or a new one at the cursor.
   * `open` shows the editor for the block found (none = new) and hands `finish` the new Markdown of
   * the block ("" removes it), or `null` to leave the text as it was. */
  const editBlock = <T,>(spans: Span<T>[], no: number | undefined, open: (data: T | undefined, finish: (md: string | null) => void) => { apply(): void }) => {
    if (blockEd) return;
    const caret = ta.selectionStart;
    const span = no === undefined ? spans.find((s) => s.start >= 0 && s.start <= caret && caret <= s.end) : spans[no];
    if (span && span.start < 0) {
      toast(t("Этот блок внутри списка или цитаты — правьте его текстом"), 3000);
      return;
    }
    const at = span ? { start: span.start, end: span.end } : { start: caret, end: ta.selectionEnd };
    split.hidden = true;
    headBtns.forEach((b) => (b.hidden = true));
    blockHost.hidden = false;
    blockEd = open(span?.data, (result) => {
      blockEd = null;
      blockHost.hidden = true;
      blockHost.replaceChildren();
      split.hidden = false;
      headBtns.forEach((b) => (b.hidden = false));
      if (result !== null) {
        let block = result;
        const before = ta.value.slice(0, at.start);
        const after = ta.value.slice(at.end);
        // a new block stands on its own lines
        if (!span && block) {
          if (before && !before.endsWith("\n\n")) block = (before.endsWith("\n") ? "\n" : "\n\n") + block;
          if (!after.startsWith("\n")) block += "\n";
        }
        ta.value = before + block + after;
        ta.setSelectionRange(before.length + block.length, before.length + block.length);
        ta.dispatchEvent(new Event("input"));
      }
      ta.focus();
    });
  };
  const edit = (ref: BlockRef) => {
    if (ref.kind === "table") {
      return editBlock(tableSpans(ta.value), ref.no, (data, finish) =>
        openTableEditor(blockHost, data, (table) => finish(table ? tableBlock(table) : null)));
    }
    const lang = ref.kind;
    const spans = lang === "tree" ? treeSpans(ta.value) : diagramSpans(ta.value);
    editBlock(spans, ref.no, (data, finish) =>
      openTreeEditor(blockHost, lang, data ?? [], (roots) => finish(roots ? treeBlock(roots, lang) : null)));
  };
  el.querySelectorAll<HTMLElement>("[data-block]").forEach((b) =>
    b.addEventListener("click", () => edit({ kind: blockKind(b.dataset.block) })));
  preview.addEventListener("click", (e) => {
    const ref = blockAt(e.target as HTMLElement);
    if (ref) edit(ref);
  });
  const done = () => {
    blockEd?.apply();
    window.removeEventListener("keydown", onKey, true);
    clearTimeout(debounced.get(`body${id}`));
    void save();
    el.remove();
    modal = null;
    refreshPanel();
  };
  const onKey = (e: KeyboardEvent) => {
    if (blockEd) return; // the tree / table editor takes Esc and ⌘↵ itself
    if (e.key === "Escape" && dialog.classList.contains("md-full")) {
      e.preventDefault();
      e.stopPropagation();
      setFull(false);
      return;
    }
    if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      e.stopPropagation();
      done();
    }
  };
  // outside click closes, but not the end of a text selection dragged out of the field
  let downOutside = false;
  el.addEventListener("mousedown", (e) => (downOutside = e.target === el));
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if ((t === el && downOutside) || t.closest("[data-done]")) done();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  modal = el;
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  if (open) edit(open);
}

// Esc or ⌘↵ in the description field: leave it; leaving it saves
panelEl.addEventListener("keydown", (e) => {
  const el = e.target as HTMLElement;
  if (el.dataset.field !== "body") return;
  if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
    e.preventDefault();
    e.stopPropagation();
    el.blur();
  }
});
panelEl.addEventListener("focusout", (e) => {
  if ((e.target as HTMLElement).dataset.field === "body") flushBody();
});

/** Same limit as attach::MAX_BYTES in Rust; checked here too, so a huge file is not read into memory. */
const MAX_ATTACH = 200 * 1024 * 1024;

async function attachFiles(uid: number, id: number, files: File[]) {
  for (const f of files) {
    if (f.size > MAX_ATTACH) {
      toast(t("«{name}» больше 200 МБ — не прикреплён", { name: f.name }));
      continue;
    }
    toast(t("Прикрепляю «{name}»…", { name: f.name }), 1500);
    await act(() => api.attachFile(uid, id, f));
  }
}

/** The avatar of a node, large, over everything; a click anywhere or Esc closes it. */
function showAvatar(uid: number, id: number) {
  const n = universe()?.nodes.find((x) => x.id === id);
  const file = n?.avatar;
  if (!n || !file || modalOpen()) return;
  // the usual dialog window, so each theme dresses it like its other windows
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog avatar-dialog" role="dialog">
      <div class="md-dialog-head"><span class="dot"></span><span class="q"></span>
        <button class="quiet icon push" data-no title="${t("Закрыть (Esc)")}">${ICON.close}</button></div>
      <img alt=""></div>`;
  floatWindow(el);
  el.querySelector<HTMLElement>(".dot")!.style.background = hex(color(n));
  el.querySelector(".q")!.textContent = n.text || t("Аватар");
  const img = el.querySelector("img")!;
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    modal = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === el || t.closest("[data-no]")) close();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  modal = el;
  avatarUrl(uid, id, file)
    .then((src) => (img.src = src))
    .catch((e) => {
      close();
      toast(String(e));
    });
}

function isVideo(u: Universe, id: number, aid: number): boolean {
  return u.nodes.find((n) => n.id === id)?.attachments?.find((a) => a.id === aid)?.kind === "video";
}

/** An attached video in the app's own player; the music pauses meanwhile. */
function playVideo(uid: number, id: number, aid: number) {
  const n = universe()?.nodes.find((x) => x.id === id);
  const a = n?.attachments?.find((x) => x.id === aid);
  if (!n || !a || modalOpen()) return;
  const wasPlaying = pauseMusic();
  modal = openVideo({
    uid,
    node: id,
    aid,
    title: a.name,
    dot: hex(color(n)),
    external: () => void act(() => api.openAttachment(uid, id, aid, false)),
    reveal: () => void act(() => api.openAttachment(uid, id, aid, true)),
    onClose: () => {
      modal = null;
      if (wasPlaying) resumeMusic();
    },
  });
}

/** What the guide's tool windows need from the app. */
function toolHost(): ToolHost {
  return { snap: () => state.snap, act, toast, open: (el) => (modal = el), close: () => (modal = null) };
}

/** Settings of the guide; `unlock` — a guide button was pressed with the key locked: ask for the password. */
function guideSettings(unlock = false) {
  if (modalOpen()) return;
  openGuideDialog(
    {
      snap: () => state.snap,
      act,
      toast,
      open: (el) => (modal = el),
      close: () => (modal = null),
      changed: () => {
        invalidatePanel();
        refreshPanel();
      },
    },
    unlock,
  );
}

/** Modal form for a link attachment: address and optional caption. */
function linkDialog(uid: number, id: number) {
  if (modalOpen()) return;
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<form class="dialog" role="dialog">
    <div class="q">${t("Ссылка")}</div>
    <input name="url" placeholder="https://…" autocomplete="off">
    <input name="name" placeholder="${t("Подпись (необязательно)")}" autocomplete="off">
    <div class="row end"><button type="button" data-no>${t("Отмена")}</button><button type="submit">${ICON.globe} ${t("Прикрепить")}</button></div></form>`;
  const f = el.querySelector("form")!;
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    modal = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-no]") || t === el) close();
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = (f.elements.namedItem("url") as HTMLInputElement).value.trim();
    const name = (f.elements.namedItem("name") as HTMLInputElement).value.trim();
    if (!url) return toast(t("Нужна ссылка"));
    const aid = await act(() => api.attachLink(uid, id, url, name));
    if (aid !== undefined) close();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  modal = el;
  f.querySelector<HTMLInputElement>("[name=url]")!.focus();
}

/** Modal form for a new universe: title and goal. */
function newUniverseDialog() {
  if (modalOpen()) return;
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<form class="dialog" role="dialog">
    <div class="q">${t("Новая карта")}</div>
    <input name="title" placeholder="${t("Название")}" autocomplete="off">
    <input name="goal" placeholder="${t("Ядро — чего хотите добиться?")}" autocomplete="off">
    <div class="row end"><button type="button" data-no>${t("Отмена")}</button><button type="submit">${ICON.plus} ${t("Создать")}</button></div></form>`;
  const f = el.querySelector("form")!;
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    modal = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-no]") || t === el) close();
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = (f.elements.namedItem("title") as HTMLInputElement).value.trim();
    const goal = (f.elements.namedItem("goal") as HTMLInputElement).value.trim();
    if (!title || !goal) return toast(t("Нужны название и ядро"));
    const id = await act(() => api.createUniverse(title, goal));
    if (id === undefined) return;
    close();
    openUniverse(id);
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  modal = el;
  f.querySelector<HTMLInputElement>("[name=title]")!.focus();
}
/** Choose notes, consoles and stores of other nuclei (of this map and others) to take into the side
 * sphere of links of `nucleus`: maps, their nuclei, a check box per element. */
function refDialog(uid: number, nucleus: number) {
  if (modalOpen() || !state.snap) return;
  const picks = pickable(state.snap.world.universes, uid, nucleus);
  if (!picks.length) return toast(t("Брать нечего: в других ядрах нет заметок, консолей и хранилищ"));
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const name = (s: string) => esc(s.split("\n")[0].trim() || t("без названия"));
  const list = picks
    .map(
      (m) => `<div class="ref-map">${m.uid === uid ? t("Эта карта") : `${ICON.folder} ${esc(m.map)}`}</div>` +
        m.nuclei
          .map(
            (g) => `<div class="ref-nucleus">${ICON.nucleus} ${name(g.text)}</div>` +
              g.items
                .map(
                  (n) => `<label class="ref-item"><input type="checkbox" data-uid="${m.uid}" data-node="${n.id}">
                    <span class="dot" style="background:${hex(color(n))}"></span>${particleIcon(n)} ${name(n.text)}</label>`,
                )
                .join(""),
          )
          .join(""),
    )
    .join("");
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<form class="dialog ref-dialog" role="dialog">
    <div class="q">${t("Взять из других ядер")}</div>
    <div class="ref-list">${list}</div>
    <div class="row end"><button type="button" data-no>${t("Отмена")}</button><button type="submit">${ICON.link} ${t("Взять")}</button></div></form>`;
  const f = el.querySelector("form")!;
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    modal = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-no]") || t === el) close();
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const items = [...f.querySelectorAll<HTMLInputElement>("input[data-node]:checked")].map((c) => ({
      universe: Number(c.dataset.uid),
      node: Number(c.dataset.node),
    }));
    if (!items.length) return toast(t("Отметьте, что взять"));
    const ids = await act(() => api.addRefs(uid, nucleus, items));
    if (ids === undefined) return;
    close();
    if (ids.length) select(ids[0]);
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  modal = el;
}

document.addEventListener("change", (e) => {
  const el = e.target as HTMLSelectElement;
  if (el.matches("[data-theme-select]")) applyTheme(el.value as ThemeId);
  if (el.matches("[data-lang-select]")) switchLang(el.value as Lang);
});

$<HTMLButtonElement>("#new-universe").addEventListener("click", newUniverseDialog);

// import: a JSON copy (made by "Export") becomes a new map next to the others
const importBtn = $<HTMLButtonElement>("#import-maps");
const importInput = document.createElement("input");
importInput.type = "file";
importInput.accept = ".json,application/json";
importBtn.addEventListener("click", () => importInput.click());
importInput.addEventListener("change", async () => {
  const file = importInput.files?.[0];
  importInput.value = ""; // the same file can be chosen again
  if (!file) return;
  const text = await file.text();
  const uid = await act(() => api.importJson(text));
  if (uid === undefined) return;
  const u = state.snap?.world.universes.find((x) => x.id === uid);
  toast(u ? t("Карта «{title}» добавлена", { title: u.title }) : t("Карта добавлена"), 4000);
});

// ---------------- polling the backend ----------------

let polling: Promise<void> | null = null;
/** When the last whole snapshot came: some of it follows the clock (the order of late actions), so every
 * few seconds the whole of it is taken even if the data did not change. */
let fullAt = 0;
const FULL_EVERY_MS = 5000;
function poll(): Promise<void> {
  if (polling) return polling;
  polling = (async () => {
    try {
      const have = state.snap;
      const s = !have || Date.now() - fullAt > FULL_EVERY_MS ? await api.snapshot() : await api.snapshotSince(have.rev);
      if (!s) return; // nothing changed
      fullAt = Date.now();
      wake();
      state.snap = s;
      forgetPictures(new Set(s.world.universes.flatMap((u) => [u.cover, ...u.nodes.map((n) => n.avatar)]).filter((f) => f !== undefined)));
      if (s.notice && s.notice !== state.lastNotice) {
        state.lastNotice = s.notice;
        toast(s.notice, 8000);
      }
      if (state.open !== null && !universe()) openUniverse(null);
      if (state.open !== null) refreshPanel();
    } catch (e) {
      toast(t("Нет связи с программой: {e}", { e: String(e) }));
    } finally {
      polling = null;
    }
  })();
  return polling;
}

await poll();
syncChrome();
setInterval(poll, 150);

// ---------------- search ----------------

const searchBox = $<HTMLElement>("#search");
const searchInput = searchBox.querySelector<HTMLInputElement>("input")!;
searchInput.placeholder = t("Поиск по всем картам  ⌘F");
const resultsEl = searchBox.querySelector<HTMLElement>(".results")!;
let hits: Hit[] = [];
let active = 0;
let searchSeq = 0;

function renderHits() {
  if (!searchInput.value.trim()) {
    resultsEl.hidden = true;
    return;
  }
  resultsEl.hidden = false;
  if (!hits.length) {
    resultsEl.innerHTML = `<div class="empty muted">${t("Ничего не нашлось")}</div>`;
    return;
  }
  resultsEl.innerHTML = "";
  hits.forEach((h, i) => {
    const row = document.createElement("div");
    row.className = "hit" + (i === active ? " on" : "");
    row.dataset.i = String(i);
    const u = state.snap?.world.universes.find((x) => x.id === h.uid);
    const n = u?.nodes.find((x) => x.id === h.node);
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = hex(n ? color(n) : BASE.goal);
    const text = document.createElement("span");
    text.className = "t";
    for (const [piece, hit] of h.parts) {
      const el = document.createElement(hit ? "mark" : "span");
      el.textContent = piece; // text only: no HTML from data
      text.appendChild(el);
    }
    const where = document.createElement("small");
    where.textContent = h.node === 0 ? t("карта") : h.universe;
    row.append(dot, text, where);
    resultsEl.appendChild(row);
  });
}

async function runSearch() {
  const q = searchInput.value;
  const seq = ++searchSeq;
  if (!q.trim()) {
    hits = [];
    renderHits();
    return;
  }
  try {
    const found = await api.search(q);
    if (seq !== searchSeq) return; // a newer query is already on its way
    hits = found;
    active = 0;
    renderHits();
  } catch (e) {
    toast(String(e));
  }
}

/** Open the universe of a result, select the particle and bring it to the centre. */
function goTo(h: Hit) {
  goToNode(h.uid, h.node);
  resultsEl.hidden = true;
  searchInput.blur();
}

/** Open map `uid` (if another one is open) and show its node `node` selected; 0 = just the map. */
function goToNode(uid: number, node: number) {
  if (state.open !== uid) openUniverse(uid);
  const u = universe();
  if (!u || node === 0) return;
  const n = u.nodes.find((x) => x.id === node);
  if (!n) return;
  select(n.id);
  focus.on = false;
  focus.f = 0;
  state.zoom = Math.max(state.zoom, 0.8);
  const p = mainView.pos(n.id) ?? { x: n.pos[0], y: n.pos[1] };
  state.pan = { x: -p.x * state.zoom, y: -p.y * state.zoom };
}

searchInput.addEventListener("input", () => debounce("search", 120, runSearch));
searchInput.addEventListener("focus", () => {
  if (searchInput.value.trim()) renderHits();
});
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!hits.length) return;
    active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
    renderHits();
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (hits[active]) goTo(hits[active]);
  } else if (e.key === "Escape") {
    searchInput.value = "";
    hits = [];
    renderHits();
    searchInput.blur();
  }
});
resultsEl.addEventListener("mousedown", (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>(".hit");
  if (!row) return;
  e.preventDefault(); // keep focus handling simple
  goTo(hits[Number(row.dataset.i)]);
});
searchInput.addEventListener("blur", () => setTimeout(() => (resultsEl.hidden = true), 120));
window.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
});

// ---------------- demo mode (`npm run demo`) ----------------
// The demo drives the app through its real input: it needs to know where things are on screen.

/** World point of the open map → window point. */
function toScreen(p: { x: number; y: number }) {
  const c = viewCenter();
  const v = view();
  return { x: c.x + v.x + p.x * v.z, y: c.y + v.y + p.y * v.z };
}

if (import.meta.env.VITE_DEMO === "1") {
  const { runDemo } = await import("./demo");
  void runDemo({
    canvas,
    universes: () => state.snap?.world.universes ?? [],
    open: () => universe(),
    home: () => openUniverse(null),
    tile: (uid) => {
      const t = tiles.get(uid);
      return t && { x: t.x + TILE.w / 2, y: t.y + TILE.h / 2 - homeScroll };
    },
    node: (id) => {
      const p = mainView.pos(id);
      return p && toScreen(p);
    },
    handle: (id) => {
      const n = universe()?.nodes.find((x) => x.id === id);
      const p = n && mainView.handlePos(n);
      return p && toScreen(p);
    },
    mark: (id, mark) => {
      const p = mainView.markCenter(id, mark);
      return p && toScreen(p);
    },
  });
}
