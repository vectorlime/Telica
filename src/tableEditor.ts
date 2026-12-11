// Graphic editor of a Markdown table: a grid of cells edited in place, the first row is the header.
// Tab / ⇧Tab — next / previous cell (Tab in the last cell adds a row), Enter / ↑ / ↓ — cell below / above
// (Enter in the last row adds a row), ⌥↑ / ⌥↓ — move the row, ⌥← / ⌥→ — move the column.
// The bar adds and removes rows and columns next to the current cell and aligns its column.
import { ICON } from "./icons";
import * as i18n from "./i18n";
import type { Align, TableData } from "./markdown";

export interface TableEditor {
  /** Finish and hand the result to `onDone` (as the «Готово» button does). */
  apply(): void;
}

/**
 * Show the editor in `host` (emptied first). `table` — the table to edit, none for a new one.
 * `onDone` gets the edited table, or `null` on «Отмена». The caller restores whatever `host` covered.
 */
export function openTableEditor(host: HTMLElement, table: TableData | undefined, onDone: (t: TableData | null) => void): TableEditor {
  const t: TableData = table
    ? structuredClone(table)
    : { header: ["", ""], align: [null, null], rows: [["", ""], ["", ""]] };
  host.innerHTML = `<div class="tree-edit-bar">
      <button class="quiet" data-t="row" title="${i18n.t("Добавить строку под текущей")}">${ICON.rowAdd} ${i18n.t("Строка")}</button>
      <button class="quiet" data-t="col" title="${i18n.t("Добавить столбец справа от текущего")}">${ICON.colAdd} ${i18n.t("Столбец")}</button>
      <button class="quiet" data-t="row-del" title="${i18n.t("Удалить текущую строку")}">${ICON.rowDel} ${i18n.t("Строка")}</button>
      <button class="quiet" data-t="col-del" title="${i18n.t("Удалить текущий столбец")}">${ICON.colDel} ${i18n.t("Столбец")}</button>
      <span class="table-align">
        <button class="quiet icon" data-t="left" title="${i18n.t("Столбец по левому краю")}">${ICON.alignLeft}</button>
        <button class="quiet icon" data-t="center" title="${i18n.t("Столбец по центру")}">${ICON.alignCenter}</button>
        <button class="quiet icon" data-t="right" title="${i18n.t("Столбец по правому краю")}">${ICON.alignRight}</button>
      </span>
      <span class="muted">${i18n.t("Tab — дальше · Enter — вниз · ⌥↑↓ — строка · ⌥←→ — столбец")}</span>
      <span class="push"><button class="quiet" data-t="cancel">${i18n.t("Отмена")}</button>
      <button data-t="ok">${ICON.check} ${i18n.t("В описание")}</button></span></div>
    <div class="md tree-edit"><table class="table-edit"></table></div>`;
  const grid = host.querySelector<HTMLTableElement>(".table-edit")!;
  const bar = host.querySelector<HTMLElement>(".tree-edit-bar")!;
  /** Current cell: row -1 is the header. */
  let cur = { r: -1, c: 0 };
  let finished = false;

  const rowOf = (r: number) => (r < 0 ? t.header : t.rows[r]);
  const cellEl = (r: number, c: number) => grid.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`);
  const focus = (r: number, c: number) => {
    const el = cellEl(r, c);
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    sel?.selectAllChildren(el);
    sel?.collapseToEnd();
  };

  const syncBar = () => {
    const a = t.align[cur.c];
    bar.querySelectorAll<HTMLElement>(".table-align [data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === a));
    bar.querySelector<HTMLButtonElement>('[data-t="row-del"]')!.disabled = cur.r < 0;
    bar.querySelector<HTMLButtonElement>('[data-t="col-del"]')!.disabled = t.header.length < 2;
  };

  const redraw = (r = cur.r, c = cur.c) => {
    const make = (tag: "th" | "td", row: number) => {
      const tr = document.createElement("tr");
      rowOf(row).forEach((text, col) => {
        const cell = document.createElement(tag);
        cell.contentEditable = "plaintext-only";
        cell.spellcheck = true;
        cell.dataset.r = String(row);
        cell.dataset.c = String(col);
        cell.dataset.placeholder = tag === "th" ? i18n.t("заголовок") : "";
        const a = t.align[col];
        if (a) cell.setAttribute("align", a);
        cell.textContent = text;
        tr.appendChild(cell);
      });
      return tr;
    };
    const head = document.createElement("thead");
    head.appendChild(make("th", -1));
    const body = document.createElement("tbody");
    t.rows.forEach((_, i) => body.appendChild(make("td", i)));
    grid.replaceChildren(head, body);
    cur = { r: Math.min(r, t.rows.length - 1), c: Math.min(c, t.header.length - 1) };
    syncBar();
    focus(cur.r, cur.c);
  };

  const addRow = (after: number) => {
    t.rows.splice(after + 1, 0, t.header.map(() => ""));
    redraw(after + 1, cur.c);
  };
  const addCol = (after: number) => {
    for (const row of [t.header, ...t.rows]) row.splice(after + 1, 0, "");
    t.align.splice(after + 1, 0, null);
    redraw(cur.r, after + 1);
  };
  const moveCol = (from: number, to: number) => {
    for (const row of [t.header, ...t.rows]) [row[from], row[to]] = [row[to], row[from]];
    [t.align[from], t.align[to]] = [t.align[to], t.align[from]];
    redraw(cur.r, to);
  };

  grid.addEventListener("focusin", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-r]");
    if (!el) return;
    cur = { r: Number(el.dataset.r), c: Number(el.dataset.c) };
    syncBar();
  });
  grid.addEventListener("input", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-r]");
    if (el) rowOf(Number(el.dataset.r))[Number(el.dataset.c)] = (el.textContent ?? "").replace(/\n/g, " ");
  });
  grid.addEventListener("keydown", (e) => {
    if (e.isComposing || !(e.target as HTMLElement).closest("[data-r]")) return;
    const { r, c } = cur;
    const cols = t.header.length;
    const last = t.rows.length - 1;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Tab") {
      handled();
      if (!e.shiftKey) {
        if (c < cols - 1) focus(r, c + 1);
        else if (r < last) focus(r + 1, 0);
        else {
          cur.c = 0;
          addRow(r);
        }
      } else if (c > 0) focus(r, c - 1);
      else if (r > -1) focus(r - 1, cols - 1);
    } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
      handled();
      if (r < last) focus(r + 1, c);
      else addRow(r);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      handled();
      const to = r + (e.key === "ArrowUp" ? -1 : 1);
      if (r < 0 || to < 0 || to > last) return;
      [t.rows[r], t.rows[to]] = [t.rows[to], t.rows[r]];
      redraw(to, c);
    } else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      handled();
      const to = c + (e.key === "ArrowLeft" ? -1 : 1);
      if (to >= 0 && to < cols) moveCol(c, to);
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.metaKey) {
      handled();
      const to = r + (e.key === "ArrowUp" ? -1 : 1);
      if (to >= -1 && to <= last) focus(to, c);
    }
  });

  const finish = (result: TableData | null) => {
    if (finished) return;
    finished = true;
    window.removeEventListener("keydown", onKey, true);
    onDone(result);
  };
  // Esc and ⌘↵ finish the table only, not the whole description window
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(t);
    }
  };
  window.addEventListener("keydown", onKey, true);

  // buttons must not take the focus away from the current cell
  bar.addEventListener("mousedown", (e) => {
    if ((e.target as HTMLElement).closest(".table-align, [data-t^='row'], [data-t^='col']")) e.preventDefault();
  });
  bar.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-t]");
    if (!b || b.disabled) return;
    const { r, c } = cur;
    switch (b.dataset.t) {
      case "ok":
        return finish(t);
      case "cancel":
        return finish(null);
      case "row":
        return addRow(r);
      case "col":
        return addCol(c);
      case "row-del":
        t.rows.splice(r, 1);
        return redraw(t.rows.length ? r : -1, c);
      case "col-del":
        for (const row of [t.header, ...t.rows]) row.splice(c, 1);
        t.align.splice(c, 1);
        return redraw(r, Math.min(c, t.header.length - 1));
      case "left":
      case "center":
      case "right": {
        const a = b.dataset.t as Exclude<Align, null>;
        t.align[c] = t.align[c] === a ? null : a;
        return redraw(r, c);
      }
    }
  });

  redraw(-1, 0);
  return { apply: () => finish(t) };
}
