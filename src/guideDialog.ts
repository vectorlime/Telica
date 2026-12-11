// Settings of the guide ("Проводник"): which way it reaches a model, the Claude API key sealed with a password,
// the Ollama model. A modal window; the caller keeps track of the open modal (`open` / `close`).

import { api } from "./api";
import { t } from "./i18n";
import { ICON } from "./icons";
import { VIA_LABEL, getGuide, getSealed, guideVia, setGuide, setSealed, type Via } from "./guide";
import type { Snapshot } from "./types";

export interface GuideDialogHost {
  snap: () => Snapshot | null;
  /** Run a command: errors become a toast, the snapshot is polled after; undefined on error. */
  act: <T>(f: () => Promise<T>) => Promise<T | undefined>;
  toast: (msg: string) => void;
  open: (el: HTMLElement) => void;
  close: () => void;
  /** Called after anything changed: the panel and the list of maps re-render. */
  changed: () => void;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const VIA_HINT: Record<Via, string> = {
  auto: t("Ключ API, если есть; иначе Claude Code; иначе Ollama"),
  api: t("Платно, по ключу из Claude Console. Самый быстрый"),
  claude_code: t("По подписке Claude (Pro / Max), без доплаты. Медленнее: каждый раз запускается Claude Code"),
  ollama: t("Локальная модель, бесплатно и без интернета. Слабее Claude"),
};

/** Open the settings; `unlock` — the user pressed a guide button with the key locked: ask for the password. */
export function openGuideDialog(host: GuideDialogHost, unlock = false) {
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog guide-dialog" role="dialog"></div>`;
  const box = el.querySelector<HTMLElement>(".guide-dialog")!;
  /** The key is being replaced: the form for a new one shows even with a saved key. */
  let replacing = false;
  let busy = false;
  /** "О себе" as typed: kept across re-renders, saved when the field is left. */
  let profile = host.snap()?.world.profile ?? "";
  let savedProfile = profile;
  const saveProfile = () => {
    if (profile.trim() === savedProfile.trim()) return;
    savedProfile = profile;
    void host.act(() => api.setProfile(profile));
  };

  const status = (v: Via, s: Snapshot | null): [string, "ok" | "no" | "maybe"] => {
    if (!s) return ["", "maybe"];
    switch (v) {
      case "auto":
        return [t("сейчас — {via}", { via: VIA_LABEL[guideVia(s)] }), "ok"];
      case "api":
        if (s.guide.env_key) return [t("ключ из ANTHROPIC_API_KEY"), "ok"];
        if (s.guide.api) return [t("ключ разблокирован"), "ok"];
        return getSealed() ? [t("ключ заблокирован"), "maybe"] : [t("нет ключа"), "no"];
      case "claude_code":
        return s.guide.claude_code ? [t("установлен"), "ok"] : [t("не установлен"), "no"];
      case "ollama":
        return [t("проверяется при запросе"), "maybe"];
    }
  };

  const keySection = (s: Snapshot | null): string => {
    if (s?.guide.env_key) {
      return `<div class="muted">${t("Ключ задан переменной окружения ANTHROPIC_API_KEY — используется он, сохранённый не нужен.")}</div>`;
    }
    const sealed = getSealed();
    if (sealed && !replacing) {
      const open = !!s?.guide.api;
      const unlockForm = open
        ? `<div class="guide-state ok">${ICON.check} ${t("Ключ разблокирован до закрытия приложения")}</div>`
        : `<form class="row" data-form="unlock">
             <input type="password" name="password" placeholder="${t("Пароль от ключа")}" autocomplete="current-password">
             <button type="submit" class="ai">${t("Разблокировать")}</button>
           </form>`;
      return `${unlockForm}
        <div class="row">
          ${open ? `<button data-g="lock">${t("Заблокировать")}</button>` : ""}
          <button data-g="replace">${t("Заменить ключ")}</button>
          <button class="danger" data-g="remove">${t("Удалить ключ")}</button>
        </div>
        <div class="muted">${t("Ключ хранится зашифрованным вашим паролем. Забыли пароль — удалите ключ и введите заново.")}</div>`;
    }
    return `<form class="guide-key" data-form="seal">
        <input type="password" name="key" placeholder="${t("Ключ: sk-ant-…")}" autocomplete="off">
        <input type="password" name="password" placeholder="${t("Пароль для ключа")}" autocomplete="new-password">
        <input type="password" name="repeat" placeholder="${t("Пароль ещё раз")}" autocomplete="new-password">
        <div class="row end">
          ${replacing ? `<button type="button" data-g="cancel-replace">${t("Отмена")}</button>` : ""}
          <button type="submit" class="ai">${t("Сохранить ключ")}</button>
        </div>
      </form>
      <div class="muted">${t("Ключ создаётся в Claude Console (platform.claude.com) — это отдельный от подписки платный аккаунт. Ключ шифруется вашим паролем; пароль спросят один раз после каждого запуска приложения.")}</div>`;
  };

  const render = () => {
    const s = host.snap();
    const g = getGuide();
    const cards = (Object.keys(VIA_LABEL) as Via[])
      .map((v) => {
        const [text, kind] = status(v, s);
        return `<label class="guide-via ${g.via === v ? "on" : ""}">
          <input type="radio" name="via" value="${v}" ${g.via === v ? "checked" : ""}>
          <span class="guide-via-head"><b>${VIA_LABEL[v]}</b>${text ? `<span class="guide-state ${kind}">${esc(text)}</span>` : ""}</span>
          <span class="muted">${VIA_HINT[v]}</span>
        </label>`;
      })
      .join("");
    const via = s ? guideVia(s) : g.via;
    // in "auto" the key section always shows: a key, once saved, is what "auto" takes first
    const showKey = g.via === "api" || g.via === "auto";
    let h = `<div class="q">${ICON.sparkle} ${t("Проводник")}</div>
      <div class="guide-vias">${cards}</div>`;
    if (showKey) h += `<div class="guide-sec"><div class="guide-sec-title">${t("Ключ Claude API")}</div>${keySection(s)}</div>`;
    if (g.via === "claude_code" || (g.via === "auto" && via === "claude_code")) {
      h += `<div class="guide-sec"><div class="guide-sec-title">Claude Code</div>${
        s?.guide.claude_code
          ? `<div class="muted">${t("Найден. Если ещё не входили — выполните в терминале <code>claude</code> и войдите аккаунтом с подпиской.")}</div>`
          : `<div class="muted">${t("Установите в терминале <code>npm i -g @anthropic-ai/claude-code</code>, затем выполните <code>claude</code> и войдите аккаунтом с подпиской.")}</div>`
      }</div>`;
    }
    if (g.via === "ollama" || (g.via === "auto" && via === "ollama")) {
      h += `<div class="guide-sec"><div class="guide-sec-title">Ollama</div>
        <input data-g="model" placeholder="${t("Модель, например qwen2.5:14b")}" value="${esc(g.model)}">
        <div class="muted">${t("Пусто — первая установленная модель. Установка: ollama.com, затем <code>ollama pull qwen2.5:14b</code> (около 10 ГБ).")}</div></div>`;
    }
    h += `<div class="guide-sec"><div class="guide-sec-title">${t("О себе")}</div>
      <textarea data-g="profile" rows="4" placeholder="${t("Страна и город, чем занимаетесь, навыки и опыт, языки")}">${esc(profile)}</textarea>
      <div class="muted">${t("Проводник учитывает это, только когда результат зависит от вас. У карты не про вас (например, разбора книги) это можно выключить флажком у ядра.")}</div></div>`;
    h += `<div class="row end"><button data-g="done">${t("Готово")}</button></div>`;
    box.innerHTML = h;
    box.classList.toggle("busy", busy);
  };

  const done = () => {
    saveProfile(); // closed with Escape or "Готово" while still typing
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    host.close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    done();
  };
  const after = () => {
    host.changed();
    render();
  };
  /** Run a key command with the window marked busy (Argon2 takes a moment). */
  const run = async <T>(f: () => Promise<T>): Promise<T | undefined> => {
    busy = true;
    render();
    const r = await host.act(f);
    busy = false;
    return r;
  };

  el.addEventListener("click", async (e) => {
    const target = e.target as HTMLElement;
    if (target === el) return done();
    const b = target.closest<HTMLElement>("[data-g]");
    if (!b || busy) return;
    switch (b.dataset.g) {
      case "done":
        return done();
      case "replace":
        replacing = true;
        render();
        return box.querySelector<HTMLInputElement>('[name="key"]')?.focus();
      case "cancel-replace":
        replacing = false;
        return render();
      case "lock":
        await host.act(() => api.aiKeyLock());
        return after();
      case "remove":
        setSealed(null);
        await host.act(() => api.aiKeyLock());
        host.toast(t("Ключ удалён"));
        return after();
    }
  });
  el.addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (t instanceof HTMLTextAreaElement && t.dataset.g === "profile") profile = t.value;
  });
  el.addEventListener("change", (e) => {
    if (e.target instanceof HTMLTextAreaElement && e.target.dataset.g === "profile") {
      // no re-render: the click that left the field (on "Готово", say) must still land
      saveProfile();
      return;
    }
    const t = e.target as HTMLInputElement;
    const g = getGuide();
    if (t.name === "via") g.via = t.value as Via;
    else if (t.dataset.g === "model") g.model = t.value.trim();
    else return;
    setGuide(g);
    after();
  });
  el.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const f = e.target as HTMLFormElement;
    const field = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "";
    if (f.dataset.form === "unlock") {
      const sealed = getSealed();
      if (!sealed || !field("password")) return;
      const ok = await run(() => api.aiKeyUnlock(sealed, field("password")));
      if (ok === undefined) {
        render();
        return box.querySelector<HTMLInputElement>('[name="password"]')?.focus();
      }
      host.toast(t("Ключ разблокирован"));
      if (unlock) return done(); // asked for by a guide button: back to it
      return after();
    }
    if (f.dataset.form === "seal") {
      const key = field("key").trim();
      if (!key) return host.toast(t("Нужен ключ"));
      if (!field("password")) return host.toast(t("Нужен пароль"));
      if (field("password") !== field("repeat")) return host.toast(t("Пароли не совпадают"));
      const sealed = await run(() => api.aiKeySeal(key, field("password")));
      if (sealed === undefined) return render();
      setSealed(sealed);
      replacing = false;
      host.toast(t("Ключ сохранён и разблокирован"));
      return after();
    }
  });

  render();
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  host.open(el);
  const first = box.querySelector<HTMLInputElement>(unlock ? '[data-form="unlock"] [name="password"]' : "input:checked");
  first?.focus();
}
