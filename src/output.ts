// Output window of one console run: opens when a console's script starts and shows everything the run
// prints, as the terminal reads it (terminal.ts → runs.ts). Closing it does not stop the run.
import { api } from "./api";
import { ICON } from "./icons";
import { floatWindow } from "./float";
import { linesOf, onLines, onRuns, runningNow } from "./runs";
import { readNow } from "./terminal";
import type { TermLine } from "./types";
import { t } from "./i18n";

let close: (() => void) | null = null;

export function openOutput(uid: number, node: number, run: number, title: string) {
  close?.();
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog out-dialog run-dialog" role="dialog">
      <div class="md-dialog-head"><span class="q"></span><span class="muted" data-status></span>
        <span class="push row">
          <button class="danger" data-stop title="${t("Остановить скрипт и то, что он запустил")}">${ICON.stop} ${t("Остановить")}</button>
          <button data-close title="${t("Закрыть (Esc). Скрипт продолжит работать")}">${ICON.close}</button>
        </span></div>
      <pre data-out></pre></div>`;
  floatWindow(el);
  el.querySelector(".q")!.textContent = title;
  const out = el.querySelector<HTMLPreElement>("[data-out]")!;
  const status = el.querySelector<HTMLElement>("[data-status]")!;
  const stop = el.querySelector<HTMLButtonElement>("[data-stop]")!;

  let seen = 0;
  // until the terminal first reads the run back it is not in the running list yet
  let listed = false;
  let ended = false;
  const add = (lines: TermLine[]) => {
    const mine = lines.filter((l) => l.run === run && l.seq > seen);
    if (!mine.length) return;
    seen = mine[mine.length - 1].seq;
    // the run's last line says how it ended (pult.rs → start)
    if (mine.some((l) => l.kind === "ok" || l.kind === "fail")) ended = true;
    const atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 24;
    mine.forEach((l) => put(l.kind, l.text));
    if (atBottom) out.scrollTop = out.scrollHeight;
    paint();
  };
  const put = (kind: TermLine["kind"], text: string) => {
    const row = document.createElement("div");
    row.className = `k-${kind}`;
    row.textContent = text;
    out.appendChild(row);
  };
  const paint = () => {
    const now = runningNow().some((r) => r.id === run);
    if (now) listed = true;
    const going = now || (!listed && !ended);
    status.textContent = going ? t("выполняется…") : t("завершён");
    stop.hidden = !going;
  };

  // lines read before this window opened are in the per-console tail
  add(linesOf(uid, node));
  const offLines = onLines(add);
  const offRuns = onRuns(paint);
  paint();

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      done();
    }
    // keep map shortcuts (Delete removes the selected element) away while the window is open
    e.stopPropagation();
  };
  const done = () => {
    offLines();
    offRuns();
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    close = null;
  };
  close = done;

  stop.addEventListener("click", () => void api.termStop(run).catch((err) => put("fail", String(err))));
  el.querySelector("[data-close]")!.addEventListener("click", done);
  // outside click closes, but not the end of a text selection dragged out of the output
  let downOutside = false;
  el.addEventListener("mousedown", (e) => (downOutside = e.target === el));
  el.addEventListener("click", (e) => {
    if (downOutside && e.target === el) done();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  readNow();
}
