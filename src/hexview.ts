// Hex view of one file of a store of bytes, in its own window: offset, bytes in hex, the same bytes as text,
// a page at a time. Opened from the store's file list in the side panel (device.ts).
import { api } from "./api";
import { hexLines, sizeText } from "./hex";
import { ICON } from "./icons";
import { floatWindow } from "./float";
import { LOCALE, plural, t } from "./i18n";

/** Bytes per line and per page. */
const ROW = 16;
const PAGE = ROW * 64;

let close: (() => void) | null = null;

export function openHex(uid: number, id: number, name: string, size: number) {
  close?.();
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog out-dialog hex-dialog" role="dialog">
      <div class="md-dialog-head"><span class="q"></span><span class="muted" data-size></span>
        <span class="push row">
          <button class="quiet" data-go="first">${t("В начало")}</button>
          <button class="quiet" data-go="prev" title="${t("Предыдущая страница (←)")}">${ICON.arrowLeft} ${t("Назад")}</button>
          <input data-offset spellcheck="false" title="${t("Смещение в hex — Enter, чтобы перейти")}" />
          <button class="quiet" data-go="next" title="${t("Следующая страница (→)")}">${t("Дальше")} ${ICON.arrowRight}</button>
          <button class="quiet" data-go="last">${t("В конец")}</button>
          <button data-close title="${t("Закрыть (Esc)")}">${ICON.close}</button>
        </span></div>
      <pre class="hex" data-out>…</pre></div>`;
  floatWindow(el);
  el.querySelector(".q")!.textContent = name;
  el.querySelector("[data-size]")!.textContent = `${sizeText(size)} · ${size.toLocaleString(LOCALE)} ${plural(size, ["байт", "байта", "байт"], ["byte", "bytes"], "байт")}`;
  const out = el.querySelector<HTMLPreElement>("[data-out]")!;
  const input = el.querySelector<HTMLInputElement>("[data-offset]")!;
  const last = Math.max(0, Math.floor((size - 1) / PAGE) * PAGE);
  let offset = 0;

  const show = async (to: number) => {
    offset = Math.min(Math.max(0, Math.floor(to / ROW) * ROW), last);
    input.value = offset.toString(16);
    el.querySelectorAll<HTMLButtonElement>("[data-go=first],[data-go=prev]").forEach((b) => (b.disabled = offset === 0));
    el.querySelectorAll<HTMLButtonElement>("[data-go=next],[data-go=last]").forEach((b) => (b.disabled = offset >= last));
    try {
      const bytes = await api.storePeek(uid, id, name, offset, PAGE);
      out.textContent = bytes.length ? hexLines(bytes, offset, ROW).join("\n") : t("(пустой файл)");
      out.scrollTop = 0;
    } catch (err) {
      out.textContent = String(err);
    }
  };

  const go = (where: string | undefined) => {
    if (where === "first") void show(0);
    else if (where === "prev") void show(offset - PAGE);
    else if (where === "next") void show(offset + PAGE);
    else if (where === "last") void show(last);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      done();
    } else if (document.activeElement !== input && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      go(e.key === "ArrowLeft" ? "prev" : "next");
    }
    // keep map shortcuts (Delete removes the selected element) away while the window is open
    e.stopPropagation();
  };
  const done = () => {
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    close = null;
  };
  close = done;

  el.querySelectorAll<HTMLElement>("[data-go]").forEach((b) => b.addEventListener("click", () => go(b.dataset.go)));
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const v = parseInt(input.value.trim().replace(/^0x/i, ""), 16);
    if (Number.isNaN(v)) input.value = offset.toString(16);
    else void show(v);
  });
  el.querySelector("[data-close]")!.addEventListener("click", done);
  // outside click closes, but not the end of a text selection dragged out of the dump
  let downOutside = false;
  el.addEventListener("mousedown", (e) => (downOutside = e.target === el));
  el.addEventListener("click", (e) => {
    if (downOutside && e.target === el) done();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  void show(0);
}
