// Side panel (DOM) for an open universe. Rebuilt only when structure or selection changes;
// bars and numbers are refreshed in place on every snapshot.
import { renderMarkdown } from "./markdown";
import { avatarUrl } from "./avatar";
import { ICON, helpTip } from "./icons";
import { guideDetail, guideNote, guideProblem, thinkingHtml } from "./guide";
import { attachmentSrc } from "./player";
import type { LinkRef } from "./scene";
import type { Attachment, AttachKind, Particle, QNode, Snapshot, SphereKind, Universe, UniverseInfo } from "./types";
import {
  BASE,
  BRANCH,
  BRANCH_LABEL,
  LINK_LABEL,
  KIND_HINT,
  KIND_LABEL,
  LEVELS,
  STATUS,
  color,
  forecastText,
  growOptions,
  hex,
  lerpColor,
  levelLabels,
  namesOf,
  particleIcon,
  particleTitle,
  sphereOf,
  strength,
  hasStatus,
  isOverdue,
  isLate,
  isRoot,
  isDevice,
  isWindow,
  particleColor,
  theme,
  THEMES,
  type ThemeId,
} from "./theme";
import { LOCALE, t } from "./i18n";

export interface PanelState {
  snap: Snapshot;
  universe: Universe;
  info: UniverseInfo | undefined;
  selected?: number;
  selectedLink?: LinkRef;
  aiBusy: Set<number>;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

let lastKey = "";

/** Tallest the description field grows in the panel; longer text scrolls inside it. */
const BODY_MAX = 320;

/** Fit the description field to its text, up to `BODY_MAX`. */
export function fitBody(ta: HTMLTextAreaElement) {
  ta.style.height = "auto";
  ta.style.height = `${Math.min(ta.scrollHeight + 2, BODY_MAX)}px`;
}

function structureKey(el: HTMLElement, s: PanelState): string {
  const u = s.universe;
  const nodes = u.nodes
    .map((n) => `${n.id}${n.status ?? ""}${n.final ? "f" : ""}${n.offset ? "p" : ""}${n.info_offset ? "i" : ""}${n.data_offset ? "d" : ""}${n.store_kind ?? ""}${n.stage_offset ? "s" : ""}${n.kind ?? ""}${n.deadline ?? ""}${n.achieved ? "a" : ""}${isOverdue(n) ? "o" : ""}${isLate(n, sphereOf(u, n)) ? "l" : ""}${n.names ? JSON.stringify(n.names) : ""}${(n.attachments ?? []).map((a) => `a${a.id}`).join("")}${n.avatar ?? ""}${n.linked_offset ? "k" : ""}${refKey(n)}${n.full ? `F${n.full.length}` : ""}`)
    .join(",");
  // gains in whole percent: a change of strength re-sorts the plan and changes its numbers
  const plan = (s.info?.plan ?? []).map((id) => `${id}:${Math.round((s.info?.gain[id] ?? 0) * 100)}`).join(",");
  const link = s.selectedLink ? `${s.selectedLink.from}>${s.selectedLink.to}` : "";
  // the selected node's description: its text, unless the field already shows it or is being typed in
  // (a re-render would then only lose the caret and the scroll)
  const sel = u.nodes.find((n) => n.id === s.selected);
  const ta = el.querySelector<HTMLTextAreaElement>('[data-field="body"]');
  const body = !sel ? "" : ta && (ta === document.activeElement || ta.value === (sel.body ?? "")) ? "=" : (sel.body ?? "");
  return [body, theme.id, document.body.classList.contains("crt"), u.id, s.selected, link, nodes, u.links.length, plan, u.no_profile ? "np" : "", s.snap.world.profile ? "pr" : "", [...s.aiBusy].join(","), guideNote(s.snap), guideProblem(s.snap)].join("|");
}

function bar(live: string, fill: number): string {
  return `<div class="bar" data-live="${live}"><div class="fill" style="background:${hex(fill)}"></div><span></span></div>`;
}

/** `<option>`s of the theme select, the current one selected. */
export function themeOptions(current: ThemeId): string {
  return (Object.keys(THEMES) as ThemeId[])
    .map((id) => `<option value="${id}" ${current === id ? "selected" : ""}>${esc(THEMES[id].name)}</option>`)
    .join("");
}

/** Theme picker (a select: there will be more themes than fit in a row), the CRT and the animation toggles. */
export function themeButtons(current: ThemeId, crt: boolean, anim: boolean): string {
  return `<label class="theme-pick"><span class="muted">${t("Тема:")}</span><select data-theme-select>${themeOptions(current)}</select></label>
    <button class="seg ${crt ? "on" : ""}" data-act="crt" title="${t("Полосы и виньетка старого монитора")}">${t("ЭЛТ")}</button>
    <button class="seg ${anim ? "on" : ""}" data-act="anim" title="${t("Движение на карте и фоне: выключенное, всё стоит и перерисовывается, только когда что-то меняется")}">${t("Анимация")}</button>`;
}

function sphereControls(g: QNode): string {
  const kind = g.kind ?? "plan";
  const nm = namesOf(g);
  let h = `<div class="segs">${(["plan", "check", "custom"] as SphereKind[])
    .map((k) => `<button class="seg ${kind === k ? "on" : ""}" data-act="kind" data-v="${k}" title="${KIND_HINT[k]}">${KIND_LABEL[k]}</button>`)
    .join("")}</div>`;
  if (kind === "custom") {
    const field = (key: string, label: string, v: string) =>
      `<label class="name"><span>${label}</span><input data-field="name-${key}" value="${esc(v)}"></label>`;
    h += `<div class="names">
      ${field("plus", "+", nm.plus)}${field("minus", "−", nm.minus)}${field("neutral", "0", nm.neutral)}
      ${field("positive", ICON.check, nm.positive)}${field("negative", ICON.close, nm.negative)}</div>`;
  }
  return h;
}

/** Term of a nucleus: a date or none, and the "achieved" mark; past the date without it — not achieved. */
function termControls(n: QNode): string {
  let h = termDate(n, t("Бессрочно"));
  h += `<label class="check"><input type="checkbox" data-field="achieved" ${n.achieved ? "checked" : ""}> ${ICON.check} ${t("Достигнуто")}</label>`;
  if (isOverdue(n)) h += `<div class="warn">${ICON.hourglass} ${t("Срок вышел, отметки «Достигнуто» нет")}</div>`;
  return h;
}

/** Term of a solution: a date or none; past it and not done, the solution is only marked late. */
function solutionTerm(n: QNode, sphere: QNode | undefined): string {
  let h = termDate(n, t("Без срока"));
  if (isLate(n, sphere)) h += `<div class="warn">${ICON.hourglass} ${t("Срок вышел")}${helpTip(t("Решение не сделано к сроку. На шанс это не влияет — только напоминание"))}</div>`;
  return h;
}

/** "No term" checkbox and, with a term, the date of its last day. */
function termDate(n: QNode, none: string): string {
  const date = n.deadline !== undefined ? dayOf(n.deadline) : "";
  return `<div class="label">${t("Срок")}</div><div class="row">
    <label class="check"><input type="checkbox" data-field="no-deadline" ${n.deadline === undefined ? "checked" : ""}> ${none}</label>
    ${n.deadline !== undefined ? `<input type="date" data-field="deadline" value="${date}">` : ""}</div>`;
}

/** "YYYY-MM-DD" of the day a term ends on (it ends at the local midnight after that day). */
function dayOf(deadline: number): string {
  const d = new Date(deadline * 1000 - 1);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** What of a link the panel shows: where its original lives and, for a note, its text. */
function refKey(n: QNode): string {
  const r = n.ref;
  if (!r) return "";
  return r.gone ? "rg" : `r${r.uid}:${r.id}${r.map}${r.nucleus}${n.particle === "neutron" ? `${n.text}${n.body ?? ""}` : n.text}`;
}

/** A link to another nucleus' note, console or store: where its original lives and what it holds. A
 * console's or store's controls (device.ts) work with the original; a note is changed at its own place. */
function refSection(n: QNode): string {
  const r = n.ref!;
  let h = `<section class="node">
    <div class="node-head"><span class="dot" style="background:${hex(color(n))};box-shadow:0 0 10px ${hex(color(n))}"></span>
      <b>${particleIcon(n) && `${particleIcon(n)} `}${t("Ссылка: {what}", { what: esc(n.particle === "neutron" ? t("заметка") : n.particle === "store" ? t("хранилище") : t("консоль")) })}</b></div>`;
  if (r.gone) {
    h += `<div class="ref-from gone">${ICON.link} ${t("Оригинал удалён — ссылку можно убрать")}</div>`;
    return h + `<button class="danger" data-act="delete">${ICON.trash} ${t("Убрать ссылку")}</button></section>`;
  }
  h += `<div class="ref-from">${ICON.link} ${esc(r.map)} · ${esc(r.nucleus)}</div>`;
  if (n.particle === "neutron") {
    h += `<div><b>${esc(n.text)}</b></div>`;
    if (n.body?.trim()) h += `<div class="md">${renderMarkdown(n.body)}</div>`;
  } else if (n.particle === "store") {
    h += `<div><b>${esc(n.text || t("без названия"))}</b>${helpTip(t("Записи и файлы ниже — оригинала: правки и запись программ идут в него. Проведите вектор к пульту или консоли этой карты, чтобы они работали с ним."))}</div>
      <div class="device-ui" data-device></div>`;
  } else {
    h += `<div><b>${esc(n.text || t("без названия"))}</b>${helpTip(t("Консоль запускается на своей карте, с её данными."))}</div>
      <div class="device-ui" data-device></div>`;
  }
  return (
    h +
    `<div class="row"><button data-act="ref-open">${ICON.external} ${t("Открыть оригинал")}</button>
      <button class="danger" data-act="delete">${ICON.trash} ${t("Убрать ссылку")}</button></div></section>`
  );
}

/** Hover help of a particle type next to its title ("" — none): how it works, the programs' API. Details — README. */
function typeHelp(n: QNode): string {
  switch (n.particle) {
    case "neutron":
      return t("Заметка — информация, ни на что не давит. Строки «ключ: значение» — данные для пульта и консоли, если провести к ним вектор.");
    case "pult":
      return t("Кнопки с программами на Lua, на шансы не влияет. Вектор к заметке или хранилищу — откуда брать данные (note, store), к решению — что отметить сделанным (done()).");
    case "console":
      return t('Скрипт zsh в папке ~/.telica/pult, на шансы не влияет. Данные заметок и хранилищ, к которым проведён вектор (без векторов — всех на карте), — в переменных $TELICA_VAR_КЛЮЧ; записать в хранилище — echo "ключ=значение" >> "$TELICA_STORE".');
    case "store":
      return n.store_kind === "bytes"
        ? t('Файлы любого размера в своей папке; пишут и читают пульты и консоли, к которым проведён вектор (без векторов — все на карте). Lua: store.write("имя", данные), store.append, store.read("имя", смещение, длина), store.size, store.files(), store.remove, store.path("имя"); консоль — папка $TELICA_STORE_DIR.')
        : t('Записи «ключ → значение»; пишут и читают пульты и консоли, к которым проведён вектор (без векторов — все на карте). Lua: store.set("ключ", значение), store.get("ключ"), store.all(); консоль: echo "ключ=значение" >> "$TELICA_STORE", прочитать — $TELICA_VAR_КЛЮЧ.');
    default:
      return "";
  }
}

function nodeSection(s: PanelState, n: QNode): string {
  if (n.source) return refSection(n);
  const u = s.universe;
  const c = color(n);
  const g = sphereOf(u, n);
  const nm = namesOf(g);
  const withStatus = hasStatus(g);
  let h = `<section class="node">
    <div class="node-head"><span class="dot" style="background:${hex(c)};box-shadow:0 0 10px ${hex(c)}"></span>
      <b>${particleIcon(n) && `${particleIcon(n)} `}${esc(particleTitle(n, nm, g?.kind))}</b>${typeHelp(n) && helpTip(typeHelp(n))}${n.ai ? `<span class="muted"> · ${t("от Проводника")}</span>` : ""}</div>
    <textarea data-field="text" rows="3" placeholder="${n.particle === "goal" ? (g?.kind === "check" ? t("Что проверяем?") : t("Чего хотите добиться?")) : isWindow(n.particle) ? t("Название") : t("Опиши…")}">${esc(n.text)}</textarea>`;

  // set by hand, 0..1: a problem's chance to break the goal, the share of a problem a solution takes away;
  // five presets and the exact percent
  const pct = Math.round(Math.max(0, Math.min(1, n.energy)) * 100);
  const levels = levelLabels(n.particle, g?.kind);
  const question =
    g?.kind === "check"
      ? t("Насколько весомый довод")
      : n.particle === "electron"
        ? t("Шанс, что это сорвёт цель")
        : t("Какую долю проблемы снимает");
  const weight = `<div class="muted">${question}</div>
    <div class="segs levels">${LEVELS.map(
      (v, i) => `<button class="seg ${Math.abs(n.energy - v) < 0.005 ? "on" : ""}" data-act="level" data-v="${v}">${levels[i]}</button>`,
    ).join("")}</div>
    <label class="range">${t("точно")} <input type="range" min="0" max="100" step="1" value="${pct}" data-field="weight"><span>${pct}%</span></label>`;
  // filled in by updateLive: how much of the set strength acts now, and why
  const explain = `<div class="muted" data-live="explain"></div>`;
  switch (n.particle) {
    case "goal": {
      h += bar("odds", BRANCH.success);
      const host = u.links.find((l) => l.to === n.id && l.type === "inner");
      if (host) {
        h += `<div class="muted">${t("Вложенное ядро")}${helpTip(t("Его шанс задаёт, какая доля силы элемента действует."))}</div>
          <button data-act="goto" data-id="${host.from}">${ICON.arrowUp} ${t("К элементу")}</button>`;
      }
      if (hasStatus(n)) h += termControls(n);
      h += sphereControls(n);
      break;
    }
    case "electron":
      h += weight + explain + nestedButton(u, n);
      break;
    case "proton":
      h += weight + explain + nestedButton(u, n);
      if (withStatus) {
        h += `<div class="segs">${STATUS.map(
          (st) => `<button class="seg ${n.status === st.key ? "on" : ""}" data-act="status" data-v="${st.key}">${st.label}</button>`,
        ).join("")}</div>`;
        h += solutionTerm(n, g);
      }
      break;
    case "pult":
    case "console":
    case "store":
      h += `<div class="device-ui" data-device></div>`;
      break;
    case "outcome": {
      h += bar("energy", n.branch ? BRANCH[n.branch] : BASE.outcome);
      h += `<div class="muted">${t("Питают: {what}", { what: n.branch === "fail" ? `− ${esc(nm.minus)}` : `+ ${esc(nm.plus)}` })}</div>`;
      const next = u.links.find((l) => l.from === n.id && l.type === "next");
      const ended = u.links.some((l) => l.from === n.id && l.type === "ends");
      if (next) {
        h += `<button data-act="goto" data-id="${next.to}">${ICON.nucleus} ${t("К следующему ядру")}</button>`;
      } else {
        h += `<label class="check"><input type="checkbox" data-field="final" ${n.final ? "checked" : ""}> ${ICON.finish} ${t("Финиш — дальше ничего")}</label>`;
        if (!ended) h += `<button data-act="nucleus" title="${t("Из итога вырастает следующее ядро со своим контуром")}">${ICON.nucleus} ${t("Новое ядро отсюда")}</button>`;
        h += `<div class="label">${t("Завершить")}</div><div class="grow">${growOptions(n.particle, nm)
          .map(
            (g) =>
              `<button data-act="grow" data-p="${g.particle}" style="--c:${hex(particleColor(g.particle))}" title="${t("Под итогом — то, что запускается в конце: на шансы не влияет")}">${g.icon ? `${g.icon} ` : ""}${esc(g.caption)}</button>`,
          )
          .join("")}</div>`;
      }
      break;
    }
  }

  if (n.particle !== "outcome" && !isWindow(n.particle)) h += avatarHtml(n);
  h += bodyHtml(n);
  if (canAttach(n.particle)) h += attachmentsHtml(u.id, n);

  // elements of a field are added from its nucleus, the corner buttons of the field
  // or the context menu on empty space of the field — not from an element's panel
  const grow = n.particle === "goal" ? growOptions(n.particle, nm) : [];
  if (grow.length) {
    h += `<div class="label">${t("Добавить")}</div><div class="grow">${grow
      .map(
        (g) =>
          `<button data-act="grow" data-p="${g.particle}" style="--c:${hex(particleColor(g.particle))}">${g.icon ? `${g.icon} ` : ""}${esc(g.caption)}</button>`,
      )
      .join("")}</div>`;
  }

  const busy = s.aiBusy.has(n.id);
  // the nucleus: new elements, a conclusion, strengths; any other element: a chat whose answer goes into its
  // description (not for a link to an element of another nucleus)
  const canAi = n.particle === "goal";
  const canAnswer = canChat(n);
  if (canAi || canAnswer) {
    const problem = guideProblem(s.snap);
    const off = problem || busy ? "disabled" : "";
    const conclude =
      n.particle === "goal"
        ? `<button class="ai" data-act="ai-conclude" title="${t("Короткий вывод: общий — в описание ядра, что ведёт к каждому итогу — в описание итога")}" ${off}>${ICON.sparkle} ${t("Вывод")}</button>`
        : "";
    const estimate =
      n.particle === "goal"
        ? `<button class="ai" data-act="ai-estimate" title="${t("Проводник предложит шансы проблем и доли решений; вы выберете, что принять")}" ${off}>${ICON.sparkle} ${t("Оценить шансы")}</button>`
        : "";
    const buttons = canAnswer
      ? `<button class="ai" data-act="ai-chat" title="${t("Попросите данные или описание, поправьте ответ, а подходящий запишите в описание элемента")}" ${off}>${ICON.sparkle} ${t("Спросить Проводника")}</button>`
      : `<button class="ai" data-act="ai" ${off}>${ICON.sparkle} ${t("Подсказать")}</button>${conclude}${estimate}`;
    h += `<div class="row">${buttons}${busy ? thinkingHtml() : ""}</div>`;
    if (n.particle === "goal") {
      const tip = s.snap.world.profile
        ? t("Проводник получит то, что вы написали о себе. Выключите для карт не про вас — например, разбора книги")
        : t("«О себе» пока пусто — заполните в настройках Проводника");
      h += `<label class="check"><input type="checkbox" data-field="use-profile" ${u.no_profile ? "" : "checked"}> ${t("Учитывать «О себе»")}${helpTip(tip)}</label>`;
    }
    if (problem) h += `<div class="warn">${esc(problem)}</div>`;
    else h += `<div class="muted">${esc(guideNote(s.snap))}${helpTip(guideDetail(s.snap))}</div>`;
  }

  const deletable = isDeletable(u, n);
  const tools = [
    n.offset ? `<button class="quiet" data-act="unpin" title="${t("Элемент снова встанет туда, куда его ставит раскладка")}">${ICON.pin} ${t("На место")}</button>` : "",
    n.info_offset
      ? `<button class="quiet" data-act="unpin-info" title="${t("Заметки вернутся на место рядом с ядром")}">${ICON.pin} ${t("Заметки на место")}</button>`
      : "",
    n.data_offset
      ? `<button class="quiet" data-act="unpin-data" title="${t("Хранилища вернутся на место под заметками")}">${ICON.pin} ${t("Данные на место")}</button>`
      : "",
    stageMoved(u, n)
      ? `<button class="quiet" data-act="unpin-stage" title="${t("Контур и его элементы вернутся туда, куда их ставит раскладка")}">${ICON.pin} ${t("Контур на место")}</button>`
      : "",
    deletable
      ? `<button class="quiet danger push" data-act="delete">${ICON.trash} ${n.particle === "goal" ? t("Удалить ядро") : t("Удалить ветку")}</button>`
      : "",
  ].join("");
  if (tools) h += `<div class="row actions">${tools}</div>`;
  return h + `</section>`;
}

const BODY_HINT = t("Markdown: **жирный**, *курсив*, # заголовок, - список, - [ ] задача, [текст](https://…), `код`");

/** Description: always its Markdown in a field (grows up to `BODY_MAX`, then scrolls); the formatted view
 *  is in the large window («Просмотр»). */
function bodyHtml(n: QNode): string {
  const blocks =
    `<button class="quiet icon" data-act="body-block" data-block="diagram" title="${t("Добавить диаграмму-иерархию")}">${ICON.diagram}</button>` +
    `<button class="quiet icon" data-act="body-block" data-block="tree" title="${t("Добавить дерево-список")}">${ICON.tree}</button>` +
    `<button class="quiet icon" data-act="body-block" data-block="table" title="${t("Добавить таблицу")}">${ICON.table}</button>`;
  const preview = `<button class="quiet" data-act="body-full" title="${t("Оформленный вид рядом с текстом, в большом окне")}">${ICON.expand} ${t("Просмотр")}</button>`;
  // always there: showing it only for a filled description would re-render the panel under the first typed letter
  const shorten = `<button class="quiet icon" data-act="ai-shorten" title="${t("Сократить: Проводник сожмёт описание до 5 строк, полный текст сохранится под ним")}">${ICON.sparkle}</button>`;
  const full = n.full
    ? `<details class="full-body"><summary>${t("Полный текст (до сокращения)")}</summary>
        <div class="md">${renderMarkdown(n.full)}</div>
        <button class="quiet" data-act="restore-full" title="${t("Полный текст снова станет описанием, сокращённый пропадёт")}">${t("Вернуть полный текст")}</button>
      </details>`
    : "";
  return `<div class="label body-head">${t("Описание")}<span class="push">${blocks}${shorten}${preview}</span></div>
    <textarea class="md-edit" data-field="body" rows="3" placeholder="${esc(BODY_HINT)}">${esc(n.body ?? "")}</textarea>${full}`;
}

/** The guide's chat writes into this element's description (`Node::can_chat` in Rust). */
function canChat(n: QNode): boolean {
  return (n.particle === "electron" || n.particle === "proton" || n.particle === "outcome" || n.particle === "neutron") && !n.source;
}

/** The first goal of a universe and the poles cannot be removed. */
/** A nucleus whose sphere was dragged, or has problems / solutions pinned by hand: "Контур на место" applies. */
function stageMoved(u: Universe, n: QNode): boolean {
  if (n.particle !== "goal") return false;
  return !!n.stage_offset || u.nodes.some((m) => m.orbit === n.id && (m.particle === "electron" || m.particle === "proton") && !!m.offset);
}

function isDeletable(u: Universe, n: QNode): boolean {
  return n.particle !== "outcome" && !isRoot(u, n);
}

const NESTED_HINT =
  t("Элемент разбирается отдельным ядром со своим контуром. Шанс этого ядра задаёт, какая доля силы элемента действует");

/** Problem / solution: grow the nucleus nested in it, or go to the one it has. */
function nestedButton(u: Universe, n: QNode): string {
  const inner = u.links.find((l) => l.from === n.id && l.type === "inner");
  return inner
    ? `<button data-act="goto" data-id="${inner.to}">${ICON.nucleus} ${t("К вложенному ядру")}</button>`
    : `<button data-act="nucleus" title="${NESTED_HINT}">${ICON.nucleus} ${t("Вложенное ядро")}</button>`;
}

/** What the context menu was opened on. */
export type MenuTarget = { node: number } | { link: LinkRef } | { sphere: number } | Record<string, never>;

/**
 * Context menu (right click) on the canvas: the same actions as the panel, as `data-act` buttons,
 * so they go through the same handler. Acting on a node/link relies on it being selected.
 */
export function contextMenuHtml(s: PanelState, target: MenuTarget): string {
  const u = s.universe;
  const item = (act: string, label: string, extra = "") => `<button data-act="${act}" ${extra}>${label}</button>`;
  const sep = `<hr>`;
  if ("link" in target) {
    const l = u.links.find((x) => x.from === target.link.from && x.to === target.link.to);
    if (!l) return "";
    return `<div class="ctx-head">${t("Вектор: {type}", { type: esc(LINK_LABEL[l.type] ?? l.type) })}</div>` + item("unlink", `${ICON.trash} ${t("Удалить вектор")}`, `class="danger"`);
  }
  if ("sphere" in target) {
    // empty space of a field: add an element to its nucleus (the nucleus is selected)
    const g = u.nodes.find((x) => x.id === target.sphere);
    if (!g) return item("fit", `${ICON.expand} ${t("Показать всё")}`);
    const grow = growOptions(g.particle, namesOf(g))
      .map((o) => item("grow", `${o.icon ? `${o.icon} ` : ""}${esc(o.caption)}`, `class="tint" data-p="${o.particle}" style="--c:${hex(particleColor(o.particle))}"`))
      .join("");
    const take = g.particle === "goal" ? item("ref-add", `${ICON.link} ${t("Взять из других ядер…")}`, `data-id="${g.id}"`) : "";
    return `<div class="ctx-head">${t("Добавить в поле")}</div>` + grow + take + sep + item("fit", `${ICON.expand} ${t("Показать всё")}`);
  }
  const n = "node" in target ? u.nodes.find((x) => x.id === target.node) : undefined;
  if (!n) return item("fit", `${ICON.expand} ${t("Показать всё")}`);

  if (n.source) {
    const head = `<div class="ctx-head"><span class="dot" style="background:${hex(color(n))}"></span>${ICON.link} ${t("Ссылка")}</div>`;
    const open = n.ref && !n.ref.gone ? item("ref-open", `${ICON.external} ${t("Открыть оригинал")}`) : "";
    const pin = n.offset ? item("unpin", `${ICON.pin} ${t("На место")}`) : "";
    return head + open + pin + sep + item("delete", `${ICON.trash} ${t("Убрать ссылку")}`, `class="danger"`);
  }
  const sphere = sphereOf(u, n);
  const nm = namesOf(sphere);
  let h = `<div class="ctx-head"><span class="dot" style="background:${hex(color(n))}"></span>${particleIcon(n) && `${particleIcon(n)} `}${esc(
    particleTitle(n, nm, sphere?.kind),
  )}</div>`;
  const groups: string[] = [];

  if (canAttach(n.particle)) h += attachmentsHtml(u.id, n);

  // an outcome ends either with the next nucleus or with panels / consoles
  const hasNext = u.links.some((l) => l.from === n.id && l.type === "next");
  const grow = hasNext ? [] : growOptions(n.particle, nm);
  if (grow.length) {
    groups.push(
      grow
        .map((g) => item("grow", `${g.icon ? `${g.icon} ` : ""}${esc(g.caption)}`, `class="tint" data-p="${g.particle}" style="--c:${hex(particleColor(g.particle))}"`))
        .join(""),
    );
  }
  if (n.particle === "proton" && hasStatus(sphere)) {
    groups.push(
      `<div class="ctx-segs">${STATUS.map(
        (st) => `<button class="seg ${n.status === st.key ? "on" : ""}" data-act="status" data-v="${st.key}">${st.label}</button>`,
      ).join("")}</div>`,
    );
  }
  if (n.particle === "outcome") {
    const next = u.links.find((l) => l.from === n.id && l.type === "next");
    const ended = u.links.some((l) => l.from === n.id && l.type === "ends");
    if (next) groups.push(item("goto", `${ICON.nucleus} ${t("К следующему ядру")}`, `data-id="${next.to}"`));
    else if (!ended) groups.push(item("nucleus", `${ICON.nucleus} ${t("Новое ядро отсюда")}`));
  }
  if (n.particle === "electron" || n.particle === "proton") {
    const inner = u.links.find((l) => l.from === n.id && l.type === "inner");
    groups.push(
      inner
        ? item("goto", `${ICON.nucleus} ${t("К вложенному ядру")}`, `data-id="${inner.to}"`)
        : item("nucleus", `${ICON.nucleus} ${t("Вложенное ядро")}`, `title="${NESTED_HINT}"`),
    );
  }

  const tools: string[] = [];
  if (n.particle === "goal") {
    const busy = s.aiBusy.has(n.id);
    const off = guideProblem(s.snap) || busy ? "disabled" : "";
    tools.push(item("ai", `${ICON.sparkle} ${t("Подсказать")}`, `class="ai" ${off}`));
    tools.push(item("ai-conclude", `${ICON.sparkle} ${t("Вывод")}`, `class="ai" ${off}`));
    tools.push(item("ai-estimate", `${ICON.sparkle} ${t("Оценить шансы")}`, `class="ai" ${off}`));
  }
  if (canChat(n)) {
    const off = guideProblem(s.snap) || s.aiBusy.has(n.id) ? "disabled" : "";
    tools.push(item("ai-chat", `${ICON.sparkle} ${t("Спросить Проводника")}`, `class="ai" ${off}`));
  }
  if (n.particle === "electron" || n.particle === "proton" || isDevice(n.particle)) tools.push(item("link", `${ICON.link} ${t("Связать с…")}`));
  if (n.offset) tools.push(item("unpin", `${ICON.pin} ${t("На место")}`));
  if (n.info_offset) tools.push(item("unpin-info", `${ICON.pin} ${t("Заметки на место")}`));
  if (n.data_offset) tools.push(item("unpin-data", `${ICON.pin} ${t("Данные на место")}`));
  if (n.linked_offset) tools.push(item("unpin-linked", `${ICON.pin} ${t("Связанное на место")}`));
  if (n.particle === "goal") tools.push(item("ref-add", `${ICON.link} ${t("Взять из других ядер…")}`, `data-id="${n.id}"`));
  if (stageMoved(u, n)) tools.push(item("unpin-stage", `${ICON.pin} ${t("Контур на место")}`));
  if (tools.length) groups.push(tools.join(""));
  if (isDeletable(u, n)) {
    groups.push(item("delete", `${ICON.trash} ${n.particle === "goal" ? t("Удалить ядро") : t("Удалить ветку")}`, `class="danger"`));
  }
  return h + groups.join(sep);
}

/** Vector icon (HTML) of each kind of attachment. */
export const ATTACH_ICON: Record<AttachKind, string> = {
  image: ICON.image,
  document: ICON.file,
  audio: ICON.music,
  video: ICON.film,
  link: ICON.globe,
  other: ICON.box,
};

export function fileSize(b: number): string {
  if (b < 1024) return t("{n} Б", { n: b });
  if (b < 1024 * 1024) return t("{n} КБ", { n: Math.round(b / 1024) });
  return t("{n} МБ", { n: (b / 1024 / 1024).toFixed(1) });
}

/** Tooltip of a click on an attachment's name. */
export function attachOpenTitle(a: Attachment): string {
  if (a.kind === "link") return t("Открыть в браузере");
  if (a.kind === "other") return t("Показать в Finder");
  if (a.kind === "video") return t("Смотреть");
  return t("Открыть в приложении по умолчанию");
}

function attachmentItem(uid: number, node: number, a: Attachment): string {
  const sub = a.kind === "link" ? esc(a.url ?? "") : fileSize(a.size);
  const openTitle = attachOpenTitle(a);
  const preview =
    a.kind === "video" && a.file
      ? `<button class="att-video" data-act="att-open" data-aid="${a.id}" title="${openTitle}">
          <video muted playsinline preload="metadata" src="${attachmentSrc(uid, node, a.id)}#t=0.5"></video>
          <span class="att-play">${ICON.play}</span></button>`
      : a.kind === "image"
      ? `<img class="att-preview" alt="" loading="lazy" src="${attachmentSrc(uid, node, a.id)}" data-act="att-open" data-aid="${a.id}" title="${openTitle}">`
      : a.kind === "audio"
        ? `<audio class="att-preview" controls preload="none" src="${attachmentSrc(uid, node, a.id)}"></audio>`
        : "";
  return `<li>
    <div class="att-row">
      <span class="att-icon">${ATTACH_ICON[a.kind]}</span>
      <button class="att-name" data-act="att-open" data-aid="${a.id}" title="${openTitle}">${esc(a.name)}<small>${sub}</small></button>
      ${a.file && a.kind !== "other" ? `<button class="quiet icon" data-act="att-reveal" data-aid="${a.id}" title="${t("Показать в Finder")}">${ICON.reveal}</button>` : ""}
      <button class="quiet icon danger" data-act="att-remove" data-aid="${a.id}" title="${t("Убрать вложение")}">${ICON.close}</button>
    </div>${preview}</li>`;
}

/** Mirrors model::Node::can_attach. */
function canAttach(p: Particle): boolean {
  return p === "electron" || p === "proton" || p === "neutron" || p === "outcome";
}

function attachmentsHtml(uid: number, n: QNode): string {
  const list = n.attachments ?? [];
  return `<div class="label">${t("Вложения")}</div>
    ${list.length ? `<ul class="attachments">${list.map((a) => attachmentItem(uid, n.id, a)).join("")}</ul>` : ""}
    <div class="row">
      <button class="quiet" data-act="att-file" title="${t("Картинка, документ (pdf, docx, txt, md), аудио, видео (mp4, mov, webm) или любой файл")}">${ICON.clip} ${t("Файл…")}</button>
      <button class="quiet" data-act="att-link">${ICON.globe} ${t("Ссылка…")}</button>
      <input type="file" multiple hidden data-field="att-input">
    </div>`;
}

/** Line icon of a picture (frame, hill, sun), in the button's text colour: the cover of a map. */
export const COVER_ICON =
  `<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.5" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><circle cx="10.5" cy="6" r="1.2"/>` +
  `<path d="M2 12.5l4.3-4.3a1 1 0 0 1 1.4 0l4.8 4.8"/></svg>`;

/** Line icon of a person in a circle, in the button's text colour. */
const AVATAR_ICON =
  `<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.5" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<circle cx="8" cy="8" r="6.5"/><circle cx="8" cy="6.5" r="2.2"/><path d="M4 12.6a4.6 4.6 0 0 1 8 0"/></svg>`;

/** Avatar: the picture shown just left of the element on the map. */
function avatarHtml(n: QNode): string {
  const input = `<input type="file" accept="image/*" hidden data-field="avatar-input">`;
  if (!n.avatar) {
    return `<div class="row"><button class="quiet" data-act="avatar-pick" title="${t("Картинка в кружке слева от элемента на карте")}">${AVATAR_ICON} ${t("Аватар…")}</button>${input}</div>`;
  }
  return `<div class="label">${t("Аватар")}</div>
    <div class="row avatar-row">
      <img class="avatar-preview" data-avatar alt="" data-act="avatar-view" title="${t("Показать крупно")}">
      <button class="quiet" data-act="avatar-pick">${t("Заменить…")}</button>
      <button class="quiet danger" data-act="avatar-remove" title="${t("Файл перенесётся в ~/.telica/files/deleted")}">${t("Убрать")}</button>
      ${input}
    </div>`;
}

/** Fill the avatar preview of the selected node. */
function loadAvatar(el: HTMLElement, s: PanelState) {
  const n = s.universe.nodes.find((x) => x.id === s.selected);
  if (!n?.avatar) return;
  avatarUrl(s.universe.id, n.id, n.avatar)
    .then((src) => {
      const img = el.querySelector<HTMLImageElement>("[data-avatar]");
      if (img && img.src !== src) img.src = src;
    })
    .catch((e) => {
      const img = el.querySelector<HTMLElement>("[data-avatar]");
      if (img) img.replaceWith(Object.assign(document.createElement("div"), { className: "warn", textContent: String(e) }));
    });
}

function linkSection(s: PanelState, ref: LinkRef): string {
  const u = s.universe;
  const l = u.links.find((x) => x.from === ref.from && x.to === ref.to);
  if (!l) return `<section class="muted">${t("Вектор не найден.")}</section>`;
  const a = u.nodes.find((n) => n.id === l.from);
  const b = u.nodes.find((n) => n.id === l.to);
  const name = (n?: QNode) =>
    n ? `<span class="dot" style="background:${hex(color(n))}"></span>${esc(n.text || t("без названия"))}` : "?";
  return `<section class="node">
    <div class="node-head"><b>${t("Вектор")}</b><span class="muted">· ${esc(LINK_LABEL[l.type] ?? l.type)}</span></div>
    <div class="link-ends"><div>${name(a)}</div><div class="muted">${ICON.arrowDown} ${esc(LINK_LABEL[l.type] ?? l.type)}</div><div>${name(b)}</div></div>
    <div class="row"><button class="danger" data-act="unlink">${ICON.trash} ${t("Удалить вектор")}</button></div>
  </section>`;
}

/** Plan of one nucleus: unfinished solutions of its own field (every nucleus has its own plan). */
function planSection(s: PanelState, nucleus: QNode): string {
  const plan = (s.info?.plan ?? []).filter((id) => s.universe.nodes.find((n) => n.id === id)?.orbit === nucleus.id);
  const byId = new Map(s.universe.nodes.map((n) => [n.id, n]));
  // a solution with no links besides its contour acts on nothing
  const linked = new Set(s.universe.links.filter((l) => l.type !== "orbit").flatMap((l) => [l.from, l.to]));
  const items = plan
    .map((id, i) => {
      const n = byId.get(id);
      if (!n) return "";
      const st = STATUS.find((x) => x.key === (n.status ?? "todo"))!.label;
      const lone = !linked.has(id);
      const mark = lone ? `<span class="unlinked-mark" title="${t("Решение без вектора: ни на что не направлено")}">${ICON.warn}</span>` : "";
      const gain = gainLabel(s.info?.gain[id] ?? 0);
      const late = isLate(n, nucleus);
      const day = n.deadline === undefined ? "" : new Date(n.deadline * 1000 - 1).toLocaleDateString(LOCALE);
      const term =
        n.deadline === undefined
          ? ""
          : ` · <span${late ? ` class="warn"` : ""}>${late ? `${ICON.hourglass} ${t("срок вышел {date}", { date: day })}` : t("до {date}", { date: day })}</span>`;
      return `<li data-act="goto" data-id="${id}"${lone ? ` class="unlinked"` : ` style="--c:${hex(color(n))}"`}><span class="num">${i + 1}</span><span>${esc(
        n.text || t("(без названия)"),
      )}${mark}</span><small>${st} · <span class="gain" title="${t("Насколько вырастет шанс ядра, если сделать это сейчас")}">${gain}</span>${term}</small></li>`;
    })
    .join("");
  return `<section><h3>${t("План решений")}${helpTip(t("Сначала — просроченное и то, что надо сделать в ближайшие 7 дней, дальше — то, что сильнее поднимет шанс."))}</h3>${items ? `<ol class="plan">${items}</ol>` : `<div class="muted">${t("Нет незавершённых решений")}</div>`}</section>`;
}

/** Gain of an action in whole percent of the nucleus' odds: "+12%", "<1%", or "−3%" when doing it hurts. */
function gainLabel(gain: number): string {
  const pct = Math.round(gain * 100);
  if (pct === 0) return gain < 0 ? "−<1%" : "+<1%";
  return pct > 0 ? `+${pct}%` : `−${-pct}%`;
}

/** Legend and controls help, shown in the collapsible right-hand panel. */
export function legendHtml(): string {
  // [colour, vector icon (HTML) or "" when the sign is plain text, text]
  const items: [number, string, string][] = [
    [BASE.goal, ICON.nucleus, t("Ядро — чего хотите добиться (в «Проверке» — что проверяем)")],
    [BASE.electron, "", t("− Проблема: то, что мешает / довод против (слева)")],
    [BASE.proton, "", t("+ Решение: снимает проблему / довод за (справа)")],
    [BASE.neutron, "", t("0 Заметка: информация, ни на что не давит (сбоку)")],
    [BASE.proton, ICON.keyboard, t("Пульт: кнопки с программами на Lua; клик по кнопке — запуск (сбоку)")],
    [BASE.neutron, ICON.terminal, t("Консоль: скрипты zsh, редактор — в панели (сбоку)")],
    [BASE.neutron, ICON.database, t("Хранилище: записи или файлы-байты для пультов и консолей (в рамке «Данные» под заметками)")],
    [theme.done, "", t("Решение выполнено")],
    [BRANCH.success, ICON.check, BRANCH_LABEL.success],
    [BRANCH.fail, ICON.close, BRANCH_LABEL.fail],
  ];
  const keys: [string, string][] = [
    [t("Клик"), t("выбрать элемент или вектор")],
    [t("Тянуть элемент"), t("переставить")],
    [t("Тянуть ядро"), t("двигать ядро с контуром")],
    [t("Тянуть фон"), t("двигать холст")],
    [t("Колесо"), t("зум")],
    [t("Точка на краю"), t("тянуть вектор к другому элементу")],
    ["Delete", t("удалить выбранное (с вопросом)")],
    ["⌘F", t("поиск")],
  ];
  return `<div class="legend-head"><h3>${t("Легенда")}</h3><button class="icon" data-act="legend" title="${t("Скрыть")}">${ICON.close}</button></div>
    <div class="legend-list">${items
      .map(([c, ic, l]) => `<div><span class="dot" style="background:${hex(c)}"></span>${ic && `${ic} `}${esc(l)}</div>`)
      .join("")}</div>
    <div class="muted">${t("Штриховой контур — контур ядра")} · ${ICON.finish} — ${t("финиш")} · ${t("пунктир — от Проводника")}</div>
    <h3>${t("Управление")}</h3>
    <dl class="keys">${keys.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
    <div class="muted">${t("Всё сохраняется автоматически.")}</div>`;
}

export function renderPanel(el: HTMLElement, s: PanelState) {
  const key = structureKey(el, s);
  if (key !== lastKey) {
    lastKey = key;
    // keep focus and caret if the user is typing
    const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    const field = active && el.contains(active) ? active.dataset.field : undefined;
    const sel = field ? [active!.selectionStart, active!.selectionEnd] : null;

    const node = s.universe.nodes.find((n) => n.id === s.selected);
    el.innerHTML = `
      <header class="head">
        <div class="head-row">
          <input class="title" data-field="utitle" value="${esc(s.universe.title)}">
          <button class="icon" data-act="panel" title="${t("Свернуть панель")}">${ICON.chevronLeft}</button>
        </div>
        ${bar("health", BRANCH.success)}
      </header>
      ${
        s.selectedLink
          ? linkSection(s, s.selectedLink)
          : node
            ? nodeSection(s, node)
            : `<section class="empty muted">${t("Кликни по элементу или вектору.")}</section>`
      }
      ${node?.particle === "goal" && !s.selectedLink ? planSection(s, node) : ""}`;

    if (field) {
      const again = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${field}"]`);
      if (again) {
        again.focus();
        if (sel && sel[0] !== null) again.setSelectionRange(sel[0], sel[1]);
      }
    }
    const body = el.querySelector<HTMLTextAreaElement>('[data-field="body"]');
    if (body) fitBody(body);
    lastKey = structureKey(el, s); // now that the field shows the text
    loadAvatar(el, s);
  }
  updateLive(el, s);
}

function setBar(el: HTMLElement, live: string, k: number, text: string, fill?: number) {
  const b = el.querySelector<HTMLElement>(`[data-live="${live}"]`);
  if (!b) return;
  const f = b.querySelector<HTMLElement>(".fill")!;
  f.style.width = `${Math.max(0, Math.min(1, k)) * 100}%`;
  if (fill !== undefined) f.style.background = hex(fill);
  b.querySelector("span")!.textContent = text;
}

/** A share 0..1 as whole percent. */
function pc(k: number): string {
  return `${Math.round(k * 100)}%`;
}

function setText(el: HTMLElement, live: string, text: string) {
  const t = el.querySelector<HTMLElement>(`[data-live="${live}"]`);
  if (t) t.textContent = text;
}

function updateLive(el: HTMLElement, s: PanelState) {
  const h = s.info?.health ?? null;
  const k = h === null ? 0 : (h + 1) / 2;
  setBar(el, "health", k, forecastText(h, s.info?.health_planned ?? null), lerpColor(BRANCH.fail, BRANCH.success, k));
  const n = s.universe.nodes.find((x) => x.id === s.selected);
  if (!n) return;
  // the set strength changes without a re-render: keep the presets and the slider in step
  for (const b of el.querySelectorAll<HTMLButtonElement>('[data-act="level"]')) {
    b.classList.toggle("on", Math.abs(n.energy - Number(b.dataset.v)) < 0.005);
  }
  const slider = el.querySelector<HTMLInputElement>('[data-field="weight"]');
  if (slider && slider !== document.activeElement) {
    const pct = Math.round(Math.max(0, Math.min(1, n.energy)) * 100);
    slider.value = String(pct);
    slider.nextElementSibling!.textContent = `${pct}%`;
  }
  switch (n.particle) {
    case "goal": {
      const p = s.info?.odds[n.id] ?? 0.5;
      const stage = (s.info?.stage[n.id] ?? 0) + 1;
      if (s.info?.unknown.includes(n.id)) setBar(el, "odds", 0, t("ядро {stage} · шанс: нет данных — добавьте проблемы", { stage }));
      else setBar(el, "odds", p, t("ядро {stage} · шанс положительного итога {p}%", { stage, p: Math.round(p * 100) }), lerpColor(BRANCH.fail, BRANCH.success, p));
      break;
    }
    case "electron": {
      // what is left of the problem: its chance set by hand, raised by causes, cut by what is aimed at it;
      // a nested nucleus first scales the set chance itself
      const share = s.info?.inner[n.id];
      const own = n.energy * (share ?? 1);
      const w = s.info?.weight[n.id] ?? own;
      const d = w - own;
      const nested =
        share === undefined
          ? ""
          : t("Вложенное ядро оставляет {share} заданного: {own} из {set}. ", { share: pc(share), own: pc(own), set: pc(n.energy) });
      setText(
        el,
        "explain",
        nested +
        (w < 0.03
          ? t("Снято: от {own} ничего не осталось.", { own: pc(own) })
          : d < -0.005
            ? t("Сейчас осталось {w} из {own}: то, что на неё направлено, сняло {d}.", { w: pc(w), own: pc(own), d: pc(-d) })
            : d > 0.005
              ? t("Сейчас {w}, а не {own}: причины добавили {d}.", { w: pc(w), own: pc(own), d: pc(d) })
              : share === undefined
                ? t("Действует весь заданный шанс {own}: на неё ничего не направлено.", { own: pc(own) })
                : ""),
      );
      break;
    }
    case "proton": {
      // the share set by hand × how far the action has gone (status), where status counts
      const st = STATUS.find((x) => x.key === (n.status ?? "todo"));
      const g = sphereOf(s.universe, n);
      const withStatus = hasStatus(g);
      // a nested nucleus scales whatever the status lets through
      const share = s.info?.inner[n.id];
      const nested =
        share === undefined
          ? ""
          : t(" Вложенное ядро оставляет от этого {share}: {v}.", { share: pc(share), v: pc(strength(n, withStatus) * share) });
      if (s.info?.idle.includes(n.id)) {
        setText(el, "explain", t("Ни на что не направлено — пока не действует. Протяни вектор к тому, что это снимает ({minus}).", { minus: namesOf(g).minus }));
        break;
      }
      if (!withStatus) {
        const aimed = s.universe.links.some((l) => l.from === n.id && (l.type === "weakens" || l.type === "leads_to"));
        setText(el, "explain", (aimed ? t("Ослабляет то, на что направлено, на {v}.", { v: pc(n.energy) }) : t("Убирает {v} сомнения в ядре.", { v: pc(n.energy) })) + nested);
        break;
      }
      if (!st || st.force >= 1) {
        setText(el, "explain", t("Снимает {v} проблемы.", { v: pc(n.energy) }) + nested);
        break;
      }
      const next = STATUS.filter((x) => x.force > st.force)
        .map((x) => t("«{label}» — {v}", { label: x.label, v: pc(n.energy * x.force) }))
        .join(", ");
      setText(
        el,
        "explain",
        t("Сейчас снимает {now} из {set}: пока оно «{status}», {works}. Отметь {next}.", {
          now: pc(strength(n, true)),
          set: pc(n.energy),
          status: st.label,
          works: st.force > 0 ? t("работает только {v}", { v: pc(st.force) }) : t("не действует"),
          next,
        }) + nested,
      );
      break;
    }
    case "outcome":
      if (n.orbit !== undefined && s.info?.unknown.includes(n.orbit)) setBar(el, "energy", 0, t("вероятность: нет данных — в ядре нет проблем"));
      else setBar(el, "energy", n.energy, t("вероятность {p}%", { p: Math.round(n.energy * 100) }), color(n));
      break;
  }
}

export function invalidatePanel() {
  lastKey = "";
}
