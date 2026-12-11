// Demo mode (`npm run demo`): plays a short scripted tour of the app for a screen recording.
// It drives the real interface — DOM clicks and pointer events on the canvas — and draws its own
// cursor. The file chooser button is only pointed at: the native chooser opens on a real click alone. Whatever it changes in the data it undoes,
// then it saves and closes the window, so the recording script knows the tour is over.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api } from "./api";
import type { Universe } from "./types";

type P = { x: number; y: number };

/** Where things are on screen (window coordinates), from main.ts. */
export interface DemoProbe {
  canvas: HTMLCanvasElement;
  universes(): Universe[];
  open(): Universe | undefined;
  home(): void;
  tile(uid: number): P | undefined;
  node(id: number): P | undefined;
  handle(id: number): P | undefined;
  mark(id: number, mark: "body" | "files" | "avatar"): P | undefined;
}

/** Themes shown in turn; the tour ends on the terminal one. */
const TOUR_THEMES = ["synthwave", "forest", "paper", "amber", "aurora", "blueprint", "terminal"];
const FIRST_THEME = "space";
const TRACK = "ambient twist";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function center(el: Element): P {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Wait until `f` returns something (it reads state the next frames will fill in). */
async function until<T>(f: () => T | undefined, ms = 5000): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const v = f();
    if (v !== undefined && v !== null) return v;
    if (performance.now() > end) throw new Error("демо: элемент не появился на экране");
    await sleep(50);
  }
}

class Cursor {
  readonly el = document.createElement("div");
  private p: P = { x: window.innerWidth * 0.72, y: window.innerHeight * 0.78 };
  private held = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.el.id = "demo-cursor";
    this.el.innerHTML =
      `<svg viewBox="0 0 20 24" width="20" height="24" aria-hidden="true">` +
      `<path d="M2 1.5v17.2l4.6-4.3 2.9 6.6 3-1.3-2.9-6.5h6.3z"/></svg>`;
    this.el.hidden = true; // shown once the picture fades in
    document.body.appendChild(this.el);
    this.place();
  }

  private place() {
    this.el.style.transform = `translate(${this.p.x}px, ${this.p.y}px)`;
  }

  private pointer(type: string, at: P) {
    this.canvas.dispatchEvent(
      new PointerEvent(type, {
        clientX: at.x,
        clientY: at.y,
        button: type === "pointermove" ? -1 : 0,
        buttons: this.held ? 1 : 0,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  }

  /** Glide to a point; over the canvas it hovers (or drags) like a real mouse. */
  async move(to: P, ms = 700) {
    const from = { ...this.p };
    const t0 = performance.now();
    for (;;) {
      const k = Math.min(1, (performance.now() - t0) / ms);
      const e = ease(k);
      this.p = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      this.place();
      if (this.held || document.elementFromPoint(this.p.x, this.p.y) === this.canvas) this.pointer("pointermove", this.p);
      if (k >= 1) return;
      await new Promise(requestAnimationFrame);
    }
  }

  /** The click ripple at the cursor, with no click. */
  tap() {
    const r = document.createElement("div");
    r.className = "demo-click";
    r.style.left = `${this.p.x}px`;
    r.style.top = `${this.p.y}px`;
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 600);
  }

  /** Click on the canvas at the cursor. */
  async canvasClick() {
    this.tap();
    this.held = true;
    this.pointer("pointerdown", this.p);
    await sleep(90);
    this.held = false;
    this.pointer("pointerup", this.p);
  }

  /** Move to an element and click it. */
  async click(el: HTMLElement, ms = 700) {
    await this.move(center(el), ms);
    await sleep(150);
    this.tap();
    el.click();
  }

  /** Press at the cursor, drag to `to`, release. */
  async drag(to: P, ms = 1300) {
    this.tap();
    this.held = true;
    this.pointer("pointerdown", this.p);
    await sleep(120);
    await this.move(to, ms);
    await sleep(200);
    this.held = false;
    this.pointer("pointerup", this.p);
  }
}

/** A cover over everything in the theme's background colour, for the opening and the ending. */
function cover(visible: boolean): HTMLElement {
  const el = document.createElement("div");
  el.id = "demo-cover";
  el.classList.toggle("on", visible);
  document.body.appendChild(el);
  return el;
}

/** The theme picker of the map toolbar (the list of maps has its own, hidden while a map is open). */
const picker = () => document.querySelector<HTMLSelectElement>("#tools [data-theme-select]")!;

function setTheme(id: string) {
  const sel = picker();
  sel.value = id;
  sel.dispatchEvent(new Event("change", { bubbles: true }));
}

export async function runDemo(probe: DemoProbe) {
  const veil = cover(true);
  const cursor = new Cursor(probe.canvas);
  document.body.classList.add("demo");
  let made: { uid: number; from: number; to: number } | undefined;
  try {
    probe.home();
    setTheme(FIRST_THEME);
    await until(() => (probe.universes().length ? true : undefined));
    // the app "opens": the recorder needs a moment to start before the picture appears
    await sleep(1500);
    veil.classList.remove("on");
    cursor.el.hidden = false;
    await sleep(1400);

    // music: the player's playlist, "ambient twist"
    const music = document.querySelector<HTMLElement>("#music");
    if (music) {
      if (music.classList.contains("mini")) await cursor.click(music.querySelector<HTMLElement>("[data-mini]")!);
      const item = [...music.querySelectorAll<HTMLElement>("li[data-i]")].find(
        (li) => li.querySelector(".t")?.textContent === TRACK,
      );
      if (item) await cursor.click(item, 900);
      await sleep(8600);
    }

    // the first map
    const first = probe.universes()[0];
    await cursor.move(await until(() => probe.tile(first.id)), 1000);
    await sleep(500);
    await cursor.canvasClick();
    await sleep(6200);

    // themes, ending on the terminal one
    await cursor.move(center(picker()), 900);
    for (const id of TOUR_THEMES) {
      await sleep(250);
      cursor.tap(); // the picker is a native select: its list cannot be opened from a script
      setTheme(id);
      await sleep(id === "terminal" ? 5800 : 3500);
    }

    // the panel must be open: it holds the attachments
    const panelOpen = document.querySelector<HTMLElement>("#panel-open");
    if (panelOpen && !panelOpen.hidden) await cursor.click(panelOpen);

    // an avatar, large
    const u = await until(() => probe.open());
    const withAvatar = u.nodes.find((n) => n.avatar);
    if (withAvatar) {
      await cursor.move(await until(() => probe.mark(withAvatar.id, "avatar")), 1000);
      await sleep(400);
      await cursor.canvasClick();
      await sleep(5600);
      const close = document.querySelector<HTMLElement>(".avatar-dialog [data-no]");
      if (close) await cursor.click(close, 800);
      await sleep(700);
    }

    // a solution and a problem of the same contour that are not linked yet;
    // a solution that acts on nothing yet goes first, so the new vector reads naturally
    const linked = new Set(u.links.map((l) => `${l.from}:${l.to}`));
    const acts = (id: number) => u.links.filter((l) => l.from === id).length;
    const pair = u.nodes
      .filter((n) => n.particle === "proton")
      .flatMap((s) =>
        u.nodes
          .filter((p) => p.particle === "electron" && p.orbit === s.orbit && !linked.has(`${s.id}:${p.id}`) && !linked.has(`${p.id}:${s.id}`))
          .map((p) => ({ s, p })),
      )
      .sort((a, b) => acts(a.s.id) - acts(b.s.id))[0];
    if (!pair) throw new Error("демо: на первой карте нет несвязанной пары «решение — проблема»");

    // select the solution and open the file chooser from its panel
    await cursor.move(await until(() => probe.node(pair.s.id)), 1000);
    await sleep(300);
    await cursor.canvasClick();
    await sleep(900);
    const fileBtn = await until(() => document.querySelector<HTMLElement>('#panel [data-act="att-file"]') ?? undefined);
    fileBtn.scrollIntoView({ block: "center", behavior: "smooth" });
    await sleep(600);
    // only shown: the native chooser opens on a real click alone, and a demo does not need one
    await cursor.move(center(fileBtn), 900);
    await sleep(300);
    cursor.tap();
    fileBtn.classList.add("demo-pressed");
    await sleep(3600);
    fileBtn.classList.remove("demo-pressed");
    await sleep(900);

    // link the solution to the problem: pull the handle onto the problem
    const handle = await until(() => probe.handle(pair.s.id));
    await cursor.move(handle, 900);
    await sleep(400);
    await cursor.drag(await until(() => probe.node(pair.p.id)), 1500);
    made = { uid: u.id, from: pair.s.id, to: pair.p.id };
    await sleep(9500);

    // the end
    await cursor.move({ x: window.innerWidth * 0.72, y: window.innerHeight * 0.78 }, 900);
    await sleep(2600);
    veil.classList.add("on");
    await sleep(1500);
  } catch (e) {
    // the window closes after the tour either way: leave the reason on screen for a while
    veil.textContent = String(e);
    veil.classList.add("on", "error");
    await sleep(8000);
  } finally {
    // the tour must not leave traces in the user's data
    if (made) await api.removeLink(made.uid, made.from, made.to);
    await api.saveNow();
    await getCurrentWindow().close();
  }
}
