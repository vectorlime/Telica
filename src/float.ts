// Floating windows: they do not cover the map. No dimming, clicks and wheel outside the window reach the map,
// the window can be moved by its head and collapsed to that head.
import { ICON } from "./icons";
import { t } from "./i18n";

/** Buttons that close a window; the collapse button goes right before one of them. */
const CLOSE = `[data-close], [data-no], [data-v="close"], [data-done], [data-peek="close"]`;

/** Turns a `.modal` element into a floating window; call after its content is set. */
export function floatWindow(el: HTMLElement) {
  el.classList.add("float");
  const dialog = el.querySelector<HTMLElement>(":scope > .dialog");
  const head = dialog?.querySelector<HTMLElement>(".md-dialog-head");
  if (dialog && head) movable(dialog, head);
}

/** Plays the expand animation of a window that has just been unfolded (`win-unfold` in style.css and the themes). */
export function playUnfold(win: HTMLElement) {
  win.classList.remove("win-unfold");
  void win.offsetWidth; // restart the animation if the window is unfolded again before it ends
  win.classList.add("win-unfold");
  const done = (e: AnimationEvent) => {
    // children and the scan line (::after) end their own animations too: wait for the window's
    if (e.target !== win || e.pseudoElement) return;
    win.classList.remove("win-unfold");
    win.removeEventListener("animationend", done);
  };
  win.addEventListener("animationend", done);
}

/**
 * Lets `win` be dragged by `head` and collapsed to it with a button added to `head`. The window is moved through
 * its left/top (not transform: the entrance animation of the themes owns transform), so it must be positioned
 * (relative or fixed). Call again after the head is rebuilt.
 */
export function movable(win: HTMLElement, head: HTMLElement) {
  win.classList.remove("win-folded");
  const pos = () => ({ x: parseFloat(win.style.left) || 0, y: parseFloat(win.style.top) || 0 });
  const place = (x: number, y: number) => {
    win.style.left = `${x}px`;
    win.style.top = `${y}px`;
  };

  const fold = document.createElement("button");
  fold.type = "button";
  fold.className = "quiet icon";
  const paint = () => {
    const folded = win.classList.contains("win-folded");
    fold.innerHTML = folded ? ICON.chevronDown : ICON.chevronUp;
    fold.title = folded ? t("Развернуть") : t("Свернуть");
  };
  fold.addEventListener("click", () => {
    // a centred window would move its head when its height changes: keep the head where it is
    const before = head.getBoundingClientRect().top;
    if (!win.classList.toggle("win-folded")) playUnfold(win);
    const p = pos();
    place(p.x, p.y + before - head.getBoundingClientRect().top);
    paint();
  });
  paint();
  const close = head.querySelector<HTMLElement>(CLOSE);
  if (close) {
    close.before(fold);
    // a close button that pushes itself to the right edge takes the collapse button with it
    if (close.classList.contains("push")) {
      close.classList.remove("push");
      fold.classList.add("push");
    }
  } else head.append(fold);

  head.classList.add("win-head");
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    e.preventDefault();
    const start = pos();
    const r = win.getBoundingClientRect();
    // keep at least a strip of the head on screen, so the window can always be dragged back
    const minX = start.x - r.left - r.width + 80;
    const maxX = start.x + window.innerWidth - r.left - 80;
    const minY = start.y - r.top;
    const maxY = start.y + window.innerHeight - r.top - 40;
    head.setPointerCapture(e.pointerId);
    head.classList.add("dragging");
    const move = (m: PointerEvent) => {
      const x = start.x + m.clientX - e.clientX;
      const y = start.y + m.clientY - e.clientY;
      place(Math.min(maxX, Math.max(minX, x)), Math.min(maxY, Math.max(minY, y)));
    };
    const up = () => {
      head.removeEventListener("pointermove", move);
      head.classList.remove("dragging");
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("pointerup", up, { once: true });
    head.addEventListener("pointercancel", up, { once: true });
  });
}
