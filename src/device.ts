// Side-panel controls of a control panel, console or store on the map (src-tauri/src/pult.rs).
// The side panel (panel.ts) leaves an empty `[data-device]` box for them and may rebuild it at any time,
// so everything typed lives here, per element, and is put back when the box is rebuilt.
import { api } from "./api";
import { t } from "./i18n";
import { ICON } from "./icons";
import { isBusy, linesOf, onRuns, runsOf } from "./runs";
import { openOutput } from "./output";
import { sizeText } from "./hex";
import { openHex } from "./hexview";
import type { PultButton, QNode, StoreKind, TermLine, Universe } from "./types";

const TEMPLATE = t(`-- Lua 5.4. note("ключ") — данные из заметок, done() — отметить решения,
-- к которым ведёт вектор от пульта; run("программа", …) — запустить программу;
-- store.set("ключ", значение) / store.get("ключ") — записи хранилища.
log("Привет с карты")
`);

/** What the user has in the controls of one element. */
interface Draft {
  buttons: PultButton[];
  /** indexes of the buttons whose program is open */
  open: Set<number>;
  /** a change waits to be saved */
  dirty: boolean;
  /** what the backend had when we last took it */
  seen: string;
}

const drafts = new Map<string, Draft>();
let mounted: { box: HTMLElement; uid: number; id: number; title: string } | null = null;
let say: (msg: string) => void = () => {};
/** Pending saves of button drafts, one per device ("uid:id"): moving to another device must not cancel them. */
const saveTimers = new Map<string, number>();

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Put the controls of `n` into the panel's `[data-device]` box, if there is one. Cheap when they are
 * already there: called on every refresh of the panel.
 */
export function mountDevice(panel: HTMLElement, u: Universe, n: QNode | undefined, toast: (msg: string) => void) {
  say = toast;
  const box = panel.querySelector<HTMLElement>("[data-device]");
  if (!box || !n || (n.particle !== "pult" && n.particle !== "console" && n.particle !== "store")) {
    mounted = null;
    return;
  }
  const key = `${u.id}:${n.id}`;
  const fresh = box.dataset.mounted !== key;
  mounted = { box, uid: u.id, id: n.id, title: n.text };
  if (n.particle === "console") {
    if (fresh) buildConsole(box, key);
    return;
  }
  if (n.particle === "store") {
    // records and files change under it (programs write them): rebuild unless the user is typing in it
    const bytes = n.store_kind === "bytes";
    const seen = (bytes ? "b" : "r") + JSON.stringify(bytes ? (n.files ?? []) : (n.records ?? {}));
    if (fresh && bytes) void api.storeRescan(u.id, n.id).catch((e) => say(t("Не удалось перечитать файлы хранилища: {e}", { e: String(e) })));
    if (fresh || (box.dataset.seen !== seen && !box.contains(document.activeElement))) {
      box.dataset.seen = seen;
      if (bytes) buildBytes(box, key, n);
      else buildStore(box, key, n);
    }
    return;
  }
  const d = draftOf(u.id, n);
  const backend = JSON.stringify(n.buttons ?? []);
  // take the backend's buttons when nothing here waits and nobody is typing
  if (backend !== d.seen && !d.dirty && !box.contains(document.activeElement)) {
    d.buttons = structuredClone(n.buttons ?? []);
    d.seen = backend;
    buildPult(box, key, d);
  } else if (fresh) buildPult(box, key, d);
}

function draftOf(uid: number, n: QNode): Draft {
  const key = `${uid}:${n.id}`;
  let d = drafts.get(key);
  if (!d) {
    d = { buttons: structuredClone(n.buttons ?? []), open: new Set(), dirty: false, seen: JSON.stringify(n.buttons ?? []) };
    drafts.set(key, d);
  }
  return d;
}

// ---------------- control panel ----------------

function buildPult(box: HTMLElement, key: string, d: Draft) {
  box.dataset.mounted = key;
  const rows = d.buttons
    .map(
      (b, i) => `
      <div class="dev-btn" data-i="${i}">
        <div class="dev-row">
          <button class="dev-run" data-d="run" title="${t("Запустить")}">${ICON.play}</button>
          <input data-d="title" value="${esc(b.title)}" placeholder="${t("Название кнопки")}" maxlength="60" />
          <button class="quiet icon ${d.open.has(i) ? "on" : ""}" data-d="code" title="${t("Программа кнопки")}">${ICON.gear}</button>
          <button class="quiet icon danger" data-d="del" title="${t("Удалить кнопку")}">${ICON.close}</button>
        </div>
        ${d.open.has(i) ? `<textarea data-d="src" spellcheck="false" rows="9">${esc(b.code)}</textarea>` : ""}
      </div>`,
    )
    .join("");
  box.innerHTML = `
    <div class="label">${t("Кнопки")}</div>
    ${rows || `<div class="muted">${t("Кнопок пока нет.")}</div>`}
    <div class="row"><button data-d="add">${ICON.plus} ${t("Кнопка")}</button><button class="ai" data-act="ai-pult" title="${t("Проводник напишет программу кнопки по вашему описанию; перед добавлением её можно посмотреть")}">${ICON.sparkle} ${t("Кнопка от Проводника")}</button></div>
    <div class="muted dev-hint">${t("⌘↵ в программе — сохранить и запустить")}</div>
    <details class="dev-log"><summary>${t("Журнал (отладка)")}</summary><pre data-d="log"></pre></details>`;
  box.querySelectorAll<HTMLTextAreaElement>("textarea[data-d=src]").forEach((ta) => ta.addEventListener("keydown", codeKeys));
  // the box outlives its content (rebuilt above): listen once
  if (!box.dataset.wired) {
    box.dataset.wired = "1";
    box.addEventListener("click", onPultClick);
    box.addEventListener("input", onPultInput);
  }
  renderLive();
}

/** Add a ready button (one the guide wrote and the user accepted) to the control panel `id` of map `uid`. */
export async function addButton(uid: number, id: number, title: string, code: string, saved: PultButton[]) {
  const c = current();
  if (!c || c.uid !== uid || c.id !== id) {
    // the panel shows something else now: add to what the core has (`saved`), and forget a stale draft
    drafts.delete(`${uid}:${id}`);
    await api.setButtons(uid, id, [...saved, { id: 0, title, code }]);
    return;
  }
  c.d.buttons.push({ id: 0, title, code });
  c.d.open.add(c.d.buttons.length - 1);
  c.d.dirty = true;
  await save(true);
  if (mounted) buildPult(mounted.box, mounted.box.dataset.mounted!, c.d);
}

function current(): { d: Draft; uid: number; id: number } | undefined {
  if (!mounted) return undefined;
  const d = drafts.get(`${mounted.uid}:${mounted.id}`);
  return d && { d, uid: mounted.uid, id: mounted.id };
}

function save(now = false): Promise<void> {
  const c = current();
  if (!c) return Promise.resolve();
  const key = `${c.uid}:${c.id}`;
  clearTimeout(saveTimers.get(key));
  const run = async () => {
    saveTimers.delete(key);
    try {
      await api.setButtons(c.uid, c.id, c.d.buttons);
      c.d.dirty = false;
    } catch (e) {
      say(String(e));
    }
  };
  if (now) return run();
  saveTimers.set(key, window.setTimeout(run, 500));
  return Promise.resolve();
}

function onPultInput(e: Event) {
  const el = e.target as HTMLElement;
  const i = Number(el.closest<HTMLElement>("[data-i]")?.dataset.i);
  const c = current();
  if (!c || Number.isNaN(i) || !c.d.buttons[i]) return;
  if (el.dataset.d === "title") c.d.buttons[i].title = (el as HTMLInputElement).value;
  else if (el.dataset.d === "src") c.d.buttons[i].code = (el as HTMLTextAreaElement).value;
  else return;
  c.d.dirty = true;
  void save();
}

async function onPultClick(e: Event) {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-d]");
  const c = current();
  if (!el || !c || !mounted) return;
  const i = Number(el.closest<HTMLElement>("[data-i]")?.dataset.i);
  const box = mounted.box;
  switch (el.dataset.d) {
    case "add":
      c.d.buttons.push({ id: 0, title: t("Кнопка"), code: TEMPLATE });
      c.d.open.add(c.d.buttons.length - 1);
      c.d.dirty = true;
      await save(true);
      buildPult(box, box.dataset.mounted!, c.d);
      box.querySelector<HTMLInputElement>(`[data-i="${c.d.buttons.length - 1}"] input`)?.select();
      return;
    case "code":
      if (c.d.open.has(i)) c.d.open.delete(i);
      else c.d.open.add(i);
      buildPult(box, box.dataset.mounted!, c.d);
      box.querySelector<HTMLTextAreaElement>(`[data-i="${i}"] textarea`)?.focus();
      return;
    case "del": {
      // a second press within 3 s confirms
      if (!el.dataset.sure) {
        el.dataset.sure = "1";
        el.textContent = "?";
        el.title = t("Нажмите ещё раз, чтобы удалить");
        setTimeout(() => {
          delete el.dataset.sure;
          el.innerHTML = ICON.close;
        }, 3000);
        return;
      }
      c.d.buttons.splice(i, 1);
      c.d.open = new Set([...c.d.open].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)));
      c.d.dirty = true;
      await save(true);
      buildPult(box, box.dataset.mounted!, c.d);
      return;
    }
    case "run":
      return runButton(i);
  }
}

/** Run button `i` of the shown panel, saving what was typed first (a new button gets its id then). */
async function runButton(i: number) {
  const c = current();
  if (!c) return;
  if (c.d.dirty || !c.d.buttons[i]?.id) {
    await save(true);
    // the id of a new button comes back with the map
    const u = (await api.snapshot()).world.universes.find((x) => x.id === c.uid);
    const saved = u?.nodes.find((x) => x.id === c.id)?.buttons ?? [];
    c.d.buttons = structuredClone(saved);
    c.d.seen = JSON.stringify(saved);
  }
  const b = c.d.buttons[i];
  if (!b?.id) return say(t("Кнопка не сохранилась — попробуйте ещё раз"));
  try {
    await api.deviceRun(c.uid, c.id, b.id);
    mounted?.box.querySelector<HTMLDetailsElement>(".dev-log")?.setAttribute("open", "");
  } catch (e) {
    say(String(e));
  }
}

function codeKeys(e: KeyboardEvent) {
  const ta = e.target as HTMLTextAreaElement;
  if (e.key === "Tab" && !e.shiftKey) {
    e.preventDefault();
    ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    void runButton(Number(ta.closest<HTMLElement>("[data-i]")?.dataset.i));
  }
}

// ---------------- console ----------------

/** The script typed into a console, kept per console between launches of the app. */
const scriptKey = (key: string) => `telica.console.${key}`;

function buildConsole(box: HTMLElement, key: string) {
  box.dataset.mounted = key;
  box.innerHTML = `
    <textarea data-d="script" spellcheck="false" autocomplete="off"
      placeholder="${t("Скрипт zsh: вставьте текст целиком и нажмите «Запустить» (⌘↵)")}"></textarea>
    <div class="dev-row">
      <button class="dev-run" data-d="exec" title="${t("Запустить скрипт целиком (⌘↵)")}">${ICON.play} ${t("Запустить")}</button>
      <span class="muted dev-hint">${t("⌘↵ — запуск, Tab — отступ")}</span>
    </div>
    <div class="row dev-runs" data-d="runs"></div>`;
  const ta = box.querySelector<HTMLTextAreaElement>("[data-d=script]")!;
  ta.value = localStorage.getItem(scriptKey(key)) ?? "";
  ta.addEventListener("input", () => localStorage.setItem(scriptKey(key), ta.value));
  const exec = async () => {
    if (!mounted || !ta.value.trim()) return;
    try {
      const { uid, id, title } = mounted;
      const run = await api.consoleExec(uid, id, ta.value);
      openOutput(uid, id, run, title.trim() || t("Консоль"));
    } catch (err) {
      say(String(err));
    }
  };
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void exec();
    }
  });
  box.querySelector("[data-d=exec]")!.addEventListener("click", () => void exec());
  box.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-run]");
    if (b) void api.termStop(Number(b.dataset.run)).catch((err) => say(String(err)));
  });
  renderLive();
}

// ---------------- store ----------------

/** Records or bytes: switches only while the store is empty. */
function kindSwitch(n: QNode): string {
  const kind: StoreKind = n.store_kind ?? "records";
  const empty = !Object.keys(n.records ?? {}).length && !(n.files ?? []).length;
  const seg = (k: StoreKind, label: string) =>
    `<button class="seg ${kind === k ? "on" : ""}" data-d="kind" data-k="${k}" ${!empty && kind !== k ? "disabled" : ""}>${label}</button>`;
  return `<div class="segs" title="${empty ? t("Что хранит хранилище") : t("Тип меняется только у пустого хранилища")}">${seg("records", t("Записи"))}${seg("bytes", t("Байты"))}</div>`;
}

function buildStore(box: HTMLElement, key: string, n: QNode) {
  box.dataset.mounted = key;
  const records = Object.entries(n.records ?? {});
  const rows = records
    .map(
      ([k, v]) => `
      <div class="store-row" data-k="${esc(k)}" title="${t("Нажмите, чтобы изменить")}">
        <span class="store-key">${esc(k)}</span><span class="store-val">${esc(v)}</span>
        <button class="quiet icon danger" data-d="del" title="${t("Удалить запись")}">${ICON.close}</button>
      </div>`,
    )
    .join("");
  box.innerHTML = `
    ${kindSwitch(n)}
    <div class="label">${t("Записи")}${records.length ? ` · ${records.length}` : ""}</div>
    ${rows ? `<div class="store-list">${rows}</div>` : `<div class="muted">${t("Записей пока нет.")}</div>`}
    <div class="store-form">
      <input data-d="key" placeholder="${t("ключ")}" maxlength="40" spellcheck="false" />
      <textarea data-d="value" rows="2" placeholder="${t("значение")}" spellcheck="false"></textarea>
      <div class="row">
        <button data-d="put">${ICON.check} ${t("Записать")}</button>
        ${records.length ? `<button class="quiet danger" data-d="clear">${ICON.trash} ${t("Очистить")}</button>` : ""}
      </div>
    </div>`;
  if (!box.dataset.storeWired) {
    box.dataset.storeWired = "1";
    box.addEventListener("click", (e) => void onStoreClick(e));
    box.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && (e.target as HTMLElement).closest(".store-form")) {
        e.preventDefault();
        void putRecord();
      }
    });
  }
}

async function putRecord() {
  if (!mounted) return;
  const { box, uid, id } = mounted;
  const k = box.querySelector<HTMLInputElement>("[data-d=key]");
  const v = box.querySelector<HTMLTextAreaElement>("[data-d=value]");
  if (!k || !v || !k.value.trim()) return say(t("Укажите ключ"));
  try {
    await api.setRecord(uid, id, k.value, v.value);
    k.value = "";
    v.value = "";
    (document.activeElement as HTMLElement | null)?.blur();
  } catch (err) {
    say(String(err));
  }
}

async function onStoreClick(e: Event) {
  if (!mounted || (mounted.box.dataset.mounted ?? "") !== `${mounted.uid}:${mounted.id}`) return;
  const { box, uid, id } = mounted;
  const target = e.target as HTMLElement;
  const el = target.closest<HTMLElement>("[data-d]");
  const row = target.closest<HTMLElement>(".store-row");
  try {
    switch (el?.dataset.d) {
      case "kind":
        return await api.setStoreKind(uid, id, el.dataset.k as StoreKind);
      case "put":
        return await putRecord();
      case "del":
        // a second press within 3 s confirms, as for files and buttons
        if (!el.dataset.sure) {
          el.dataset.sure = "1";
          el.textContent = "?";
          el.title = t("Нажмите ещё раз, чтобы удалить запись");
          setTimeout(() => {
            delete el.dataset.sure;
            el.innerHTML = ICON.close;
            el.title = t("Удалить запись");
          }, 3000);
          return;
        }
        if (row) await api.setRecord(uid, id, row.dataset.k ?? "", null);
        return;
      case "clear":
        // a second press within 3 s confirms
        if (!el.dataset.sure) {
          el.dataset.sure = "1";
          el.textContent = t("Точно очистить?");
          setTimeout(() => {
            delete el.dataset.sure;
            el.innerHTML = `${ICON.trash} ${t("Очистить")}`;
          }, 3000);
          return;
        }
        return await api.clearRecords(uid, id);
    }
    // a click on a record puts it into the form to change it
    if (row) {
      const k = box.querySelector<HTMLInputElement>("[data-d=key]");
      const v = box.querySelector<HTMLTextAreaElement>("[data-d=value]");
      const value = row.querySelector(".store-val")?.textContent ?? "";
      if (k && v) {
        k.value = row.dataset.k ?? "";
        v.value = value;
        v.focus();
      }
    }
  } catch (err) {
    say(String(err));
  }
}

// ---------------- store of bytes: its files; the bytes open in their own window ----------------

function buildBytes(box: HTMLElement, key: string, n: QNode) {
  box.dataset.mounted = key;
  const files = n.files ?? [];
  const rows = files
    .map(
      (f) => `
      <div class="store-row file-row" data-f="${esc(f.name)}" data-size="${f.size}">
        <span class="store-val">${esc(f.name)}</span><span class="store-key">${sizeText(f.size)}</span>
        <button class="quiet" data-d="open" title="${t("Показать байты файла в отдельном окне")}">${t("Открыть")}</button>
        <button class="quiet icon danger" data-d="fdel" title="${t("Удалить файл")}">${ICON.close}</button>
      </div>`,
    )
    .join("");
  box.innerHTML = `
    ${kindSwitch(n)}
    <div class="label">${t("Файлы")}${files.length ? ` · ${files.length}` : ""}</div>
    ${rows ? `<div class="store-list">${rows}</div>` : `<div class="muted">${t("Файлов пока нет: их пишут программы, или положите их в папку хранилища.")}</div>`}
    <div class="row">
      <button data-d="folder">${ICON.folder} ${t("Папка")}</button>
      <button class="quiet" data-d="rescan" title="${t("Перечитать папку")}">${t("Обновить")}</button>
    </div>`;
  if (!box.dataset.bytesWired) {
    box.dataset.bytesWired = "1";
    box.addEventListener("click", (e) => void onBytesClick(e));
  }
}

async function onBytesClick(e: Event) {
  if (!mounted || (mounted.box.dataset.mounted ?? "") !== `${mounted.uid}:${mounted.id}`) return;
  const { uid, id } = mounted;
  const target = e.target as HTMLElement;
  const el = target.closest<HTMLElement>("[data-d]");
  const row = target.closest<HTMLElement>("[data-f]");
  try {
    switch (el?.dataset.d) {
      case "kind":
        return await api.setStoreKind(uid, id, el.dataset.k as StoreKind);
      case "folder":
        return await api.storeFolder(uid, id);
      case "rescan":
        return await api.storeRescan(uid, id);
      case "open":
        if (row) openHex(uid, id, row.dataset.f ?? "", Number(row.dataset.size));
        return;
      case "fdel":
        // a second press within 3 s confirms
        if (!el.dataset.sure) {
          el.dataset.sure = "1";
          el.textContent = "?";
          el.title = t("Нажмите ещё раз, чтобы удалить файл");
          setTimeout(() => {
            delete el.dataset.sure;
            el.innerHTML = ICON.close;
          }, 3000);
          return;
        }
        if (row) await api.storeRemoveFile(uid, id, row.dataset.f ?? "");
        return;
    }
  } catch (err) {
    say(String(err));
  }
}

// ---------------- live: log, screen, stop buttons ----------------

function fill(pre: HTMLElement, lines: TermLine[]) {
  const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;
  pre.replaceChildren(
    ...lines.map((l) => {
      const row = document.createElement("div");
      row.className = `k-${l.kind}`;
      row.textContent = l.text;
      return row;
    }),
  );
  if (atBottom) pre.scrollTop = pre.scrollHeight;
}

function renderLive() {
  if (!mounted || !mounted.box.isConnected) return;
  const { box, uid, id } = mounted;
  const pre = box.querySelector<HTMLElement>("[data-d=log]");
  if (pre) fill(pre, linesOf(uid, id));
  const runs = box.querySelector<HTMLElement>("[data-d=runs]");
  if (runs) {
    runs.innerHTML = runsOf(uid, id)
      .map((r) => `<button class="danger" data-run="${r.id}" title="${t("Остановить")}">${ICON.stop} ${esc(r.title)}</button>`)
      .join("");
  }
  box.querySelectorAll<HTMLElement>(".dev-btn").forEach((row) => {
    const b = current()?.d.buttons[Number(row.dataset.i)];
    row.classList.toggle("busy", !!b?.id && isBusy(uid, id, b.id));
  });
}

onRuns(renderLive);
