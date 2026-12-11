// "О программе": name, version, author, license. A modal window; the caller keeps track of the open modal.

import { getVersion } from "@tauri-apps/api/app";
import { t } from "./i18n";

/** The copyright holder, as in LICENSE. */
const AUTHOR = "Pozdnyakov Vitali";

export interface AboutHost {
  open: (el: HTMLElement) => void;
  close: () => void;
}

export function openAbout(host: AboutHost) {
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog about-dialog" role="dialog">
    <div class="about-name">Telica <span class="muted" data-version></span></div>
    <p>${t("Разбор цели на карте: что мешает, что можно сделать и каков шанс успеха.")}</p>
    <p>${t("Автор: {author}", { author: AUTHOR })}<br>${t("Лицензия MIT — можно свободно использовать, изменять и распространять.")}</p>
    <p class="muted">${t("Лицензии сторонних библиотек — в файле THIRD-PARTY-LICENSES.txt, который поставляется вместе с программой.")}</p>
    <div class="row end"><button data-close>${t("Закрыть")}</button></div>
  </div>`;
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    host.close();
  };
  el.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target === el || target.closest("[data-close]")) close();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  host.open(el);
  void getVersion().then((v) => {
    el.querySelector<HTMLElement>("[data-version]")!.textContent = v;
  });
}
