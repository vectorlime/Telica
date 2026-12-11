// Terminal: a drawer at the bottom of a map with what programs of its panels and consoles do (src-tauri/src/pult.rs).
// Lines come from the backend in order; the drawer only appends the new ones.
import { api } from "./api";
import { ICON } from "./icons";
import { feed } from "./runs";
import type { RunInfo, TermLine } from "./types";
import { LOCALE, t } from "./i18n";

const OPEN_KEY = "telica.term.open";
/** lines kept on screen; the backend keeps its own (larger) tail */
const MAX_SHOWN = 3000;

const el = document.createElement("section");
el.id = "term";
el.hidden = true;
el.innerHTML = `
  <header>
    <b>${t("Терминал")}</b>
    <span class="runs" data-runs></span>
    <span class="push"></span>
    <button class="quiet" data-clear title="${t("Очистить терминал")}">${t("Очистить")}</button>
    <button class="quiet icon" data-close title="${t("Скрыть терминал")}">${ICON.close}</button>
  </header>
  <pre data-out></pre>
`;
document.body.appendChild(el);

const out = el.querySelector<HTMLPreElement>("[data-out]")!;
const runsEl = el.querySelector<HTMLElement>("[data-runs]")!;

let last = 0;
let running: RunInfo[] = [];
function openTerminal() {
  el.hidden = false;
  localStorage.setItem(OPEN_KEY, "1");
  out.scrollTop = out.scrollHeight;
  void read();
}

export function toggleTerminal() {
  if (el.hidden) openTerminal();
  else {
    el.hidden = true;
    localStorage.setItem(OPEN_KEY, "0");
  }
}

function time(sec: number): string {
  return new Date(sec * 1000).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function append(lines: TermLine[]) {
  if (!lines.length) return;
  const atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 24;
  const frag = document.createDocumentFragment();
  for (const l of lines) {
    const row = document.createElement("div");
    row.className = `k-${l.kind}`;
    const ts = document.createElement("span");
    ts.className = "ts";
    ts.textContent = time(l.t);
    row.append(ts, document.createTextNode(l.text));
    frag.appendChild(row);
  }
  out.appendChild(frag);
  while (out.childElementCount > MAX_SHOWN) out.firstElementChild!.remove();
  if (atBottom) out.scrollTop = out.scrollHeight;
}

/** A command of the drawer itself (stop, clear) that did not go through: said in the drawer, where it was given. */
function failed(what: string, e: unknown) {
  append([{ seq: 0, run: 0, t: Date.now() / 1000, kind: "fail", text: `${what}: ${String(e)}` }]);
}

function renderRuns() {
  runsEl.replaceChildren(
    ...running.map((r) => {
      const b = document.createElement("button");
      b.className = "run";
      b.title = t("Остановить");
      b.innerHTML = ICON.stop;
      b.append(` ${r.title}`);
      b.addEventListener("click", () => void api.termStop(r.id).catch((e) => failed(t("Не удалось остановить «{title}»", { title: r.title }), e)));
      return b;
    }),
  );
}

let reading = false;
/** Read the backend now instead of at the next tick (e.g. right after starting a run). */
export function readNow() {
  void read();
}

async function read() {
  if (reading) return;
  reading = true;
  try {
    const v = await api.termRead(last);
    if (v.last < last) out.replaceChildren(); // the backend started anew
    last = v.last;
    feed(v);
    append(v.lines);
    const changed = v.running.map((r) => r.id).join() !== running.map((r) => r.id).join();
    running = v.running;
    if (changed) renderRuns();
  } catch {
    // the backend is restarting (tauri dev): the next tick tries again
  } finally {
    reading = false;
  }
}

// often while something runs or the drawer is open, rarely otherwise
let tick = 0;
setInterval(() => {
  tick++;
  if (running.length || !el.hidden || tick % 5 === 0) void read();
}, 250);

el.querySelector("[data-close]")!.addEventListener("click", toggleTerminal);
el.querySelector("[data-clear]")!.addEventListener("click", async () => {
  try {
    await api.termClear();
    out.replaceChildren();
  } catch (e) {
    failed(t("Не удалось очистить терминал"), e);
  }
});
document.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest("[data-term-toggle]")) toggleTerminal();
});

if (localStorage.getItem(OPEN_KEY) === "1") openTerminal();
