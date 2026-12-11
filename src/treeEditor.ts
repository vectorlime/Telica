// Graphic editor of a ```tree / ```diagram block: the same boxes and lines as in the description,
// edited in place. Enter — new item next to this one, Tab / ⇧Tab — one level deeper / higher,
// ⌥↑↓ (⌥←→) — move among siblings, ↑ / ↓ — previous / next item, Backspace in an empty item — remove it;
// drag the handle onto another item: its first part — before it, middle — inside it, last part — after it
// (parts go top-down in a list, left-right in a diagram).
import { ICON } from "./icons";
import type { TreeItem, TreeLang } from "./markdown";
import { t } from "./i18n";

export interface TreeEditor {
  /** Finish and hand the result to `onDone` (as the «Готово» button does). */
  apply(): void;
}

interface Place {
  list: TreeItem[];
  index: number;
  parent: TreeItem | null;
}

const blank = (): TreeItem => ({ label: "", children: [] });

/**
 * Show the editor in `host` (emptied first). `onDone` gets the edited forest, or `null` on «Отмена».
 * The caller restores whatever `host` covered.
 */
export function openTreeEditor(
  host: HTMLElement,
  lang: TreeLang,
  roots: TreeItem[],
  onDone: (roots: TreeItem[] | null) => void,
): TreeEditor {
  const data: TreeItem[] = roots.length ? structuredClone(roots) : [blank()];
  const org = lang === "diagram";
  host.innerHTML = `<div class="tree-edit-bar">
      <button class="quiet" data-t="root">${ICON.plus} ${org ? t("Ещё корень") : t("Пункт верхнего уровня")}</button>
      <span class="muted">${t("Enter — рядом · Tab / ⇧Tab — уровень · {keys} — порядок · тяните за ручку", { keys: org ? "⌥←→" : "⌥↑↓" })}</span>
      <span class="push"><button class="quiet" data-t="cancel">${t("Отмена")}</button>
      <button data-t="ok">${ICON.check} ${t("В описание")}</button></span></div>
    <div class="md tree-edit"><div class="${org ? "md-org" : "md-tree"}"></div></div>`;
  const canvas = host.querySelector<HTMLElement>(org ? ".md-org" : ".md-tree")!;
  const nodeEl = new Map<TreeItem, HTMLElement>();
  let dragged: TreeItem | null = null;
  let finished = false;

  const find = (target: TreeItem, list = data, parent: TreeItem | null = null): Place | null => {
    for (let i = 0; i < list.length; i++) {
      if (list[i] === target) return { list, index: i, parent };
      const deeper = find(target, list[i].children, list[i]);
      if (deeper) return deeper;
    }
    return null;
  };
  const contains = (outer: TreeItem, inner: TreeItem): boolean =>
    outer === inner || outer.children.some((c) => contains(c, inner));
  /** Items in the order they are seen, top to bottom. */
  const visible = (list = data, out: TreeItem[] = []): TreeItem[] => {
    for (const i of list) {
      out.push(i);
      visible(i.children, out);
    }
    return out;
  };

  const focus = (item: TreeItem | undefined, atEnd = true) => {
    const el = item && nodeEl.get(item);
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    sel?.selectAllChildren(el);
    if (atEnd) sel?.collapseToEnd();
    else sel?.collapseToStart();
  };

  const list = (items: TreeItem[]): HTMLUListElement => {
    const ul = document.createElement("ul");
    for (const item of items) {
      const li = document.createElement("li");
      const row = document.createElement("div");
      row.className = "tree-row";
      const grip = document.createElement("span");
      grip.className = "tree-grip";
      grip.innerHTML = ICON.grip;
      grip.title = t("Перетащить");
      grip.draggable = true;
      const box = document.createElement("span");
      box.className = "tree-node";
      box.contentEditable = "plaintext-only";
      box.spellcheck = true;
      box.dataset.placeholder = t("пункт");
      box.textContent = item.label;
      const add = document.createElement("button");
      add.className = "quiet icon";
      add.innerHTML = ICON.plus;
      add.title = t("Добавить вложенный пункт");
      const del = document.createElement("button");
      del.className = "quiet icon";
      del.innerHTML = ICON.close;
      del.title = t("Удалить вместе с вложенными");
      const acts = document.createElement("span");
      acts.className = "tree-acts";
      acts.append(add, del);
      row.append(grip, box, acts);
      li.appendChild(row);
      if (item.children.length) li.appendChild(list(item.children));
      ul.appendChild(li);
      nodeEl.set(item, box);

      box.addEventListener("input", () => (item.label = (box.textContent ?? "").replace(/\n/g, " ")));
      box.addEventListener("keydown", (e) => key(e, item));
      add.addEventListener("click", () => {
        const child = blank();
        item.children.push(child);
        redraw(child);
      });
      del.addEventListener("click", () => {
        const p = find(item);
        if (!p) return;
        p.list.splice(p.index, 1);
        if (!data.length) data.push(blank());
        redraw(p.list[Math.min(p.index, p.list.length - 1)] ?? p.parent ?? data[0]);
      });
      grip.addEventListener("dragstart", (e) => {
        dragged = item;
        e.dataTransfer?.setData("text/plain", item.label);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
      grip.addEventListener("dragend", () => {
        dragged = null;
        clearDrop();
      });
      row.addEventListener("dragover", (e) => {
        if (!dragged || contains(dragged, item)) return;
        e.preventDefault();
        clearDrop();
        row.dataset.drop = zone(e, row);
      });
      row.addEventListener("dragleave", () => delete row.dataset.drop);
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        const moving = dragged;
        clearDrop();
        if (!moving || contains(moving, item)) return;
        const where = zone(e, row);
        const from = find(moving)!;
        from.list.splice(from.index, 1);
        if (where === "in") item.children.push(moving);
        else {
          const to = find(item)!;
          to.list.splice(where === "before" ? to.index : to.index + 1, 0, moving);
        }
        redraw(moving);
      });
    }
    return ul;
  };

  const zone = (e: DragEvent, row: HTMLElement): "before" | "in" | "after" => {
    const r = row.getBoundingClientRect();
    const at = org ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
    return at < 0.3 ? "before" : at > 0.7 ? "after" : "in";
  };
  const clearDrop = () => canvas.querySelectorAll<HTMLElement>("[data-drop]").forEach((r) => delete r.dataset.drop);

  const redraw = (focusOn?: TreeItem) => {
    nodeEl.clear();
    canvas.replaceChildren(list(data));
    focus(focusOn);
  };

  const key = (e: KeyboardEvent, item: TreeItem) => {
    const p = find(item);
    if (!p || e.isComposing) return;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
      handled();
      const next = blank();
      p.list.splice(p.index + 1, 0, next);
      redraw(next);
    } else if (e.key === "Tab" && !e.shiftKey) {
      handled();
      if (p.index === 0) return;
      p.list.splice(p.index, 1);
      p.list[p.index - 1].children.push(item);
      redraw(item);
    } else if (e.key === "Tab" && e.shiftKey) {
      handled();
      if (!p.parent) return;
      const up = find(p.parent)!;
      p.list.splice(p.index, 1);
      up.list.splice(up.index + 1, 0, item);
      redraw(item);
    } else if (e.altKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      handled();
      const to = p.index + (e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1);
      if (to < 0 || to >= p.list.length) return;
      [p.list[p.index], p.list[to]] = [p.list[to], p.list[p.index]];
      redraw(item);
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.metaKey) {
      handled();
      const all = visible();
      focus(all[all.indexOf(item) + (e.key === "ArrowUp" ? -1 : 1)]);
    } else if (e.key === "Backspace" && !item.label) {
      handled();
      const all = visible();
      const prev = all[all.indexOf(item) - 1];
      p.list.splice(p.index, 1, ...item.children);
      if (!data.length) data.push(blank());
      redraw(prev ?? data[0]);
    }
  };

  const finish = (result: TreeItem[] | null) => {
    if (finished) return;
    finished = true;
    window.removeEventListener("keydown", onKey, true);
    onDone(result);
  };
  // Esc and ⌘↵ finish the tree only, not the whole description window
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(data);
    }
  };
  window.addEventListener("keydown", onKey, true);

  host.querySelector(".tree-edit-bar")!.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-t]")?.dataset.t;
    if (t === "ok") finish(data);
    else if (t === "cancel") finish(null);
    else if (t === "root") {
      const item = blank();
      data.push(item);
      redraw(item);
    }
  });

  redraw(visible().at(-1));
  return { apply: () => finish(data) };
}
