// Descriptions of elements are Markdown; shown formatted in the side panel.
// Besides GFM (tables included), ```tree and ```diagram fenced blocks draw a hierarchy: one item per
// line, nesting by indentation, an optional leading "-" / "*" / "+" is dropped. `tree` is an indented
// list with branches, `diagram` — boxes top-down: the root on top in the middle, its children below.
// Trees, diagrams and tables carry their number on screen (`data-tree` / `data-diagram` / `data-table`),
// so a click on one finds it in the text (`treeSpans` / `diagramSpans` / `tableSpans`) and opens it in
// its graphic editor.
import DOMPurify from "dompurify";
import { Marked, Renderer, type Token, type Tokens } from "marked";
import { t } from "./i18n";

export interface TreeItem {
  label: string;
  children: TreeItem[];
}

export type Align = "left" | "center" | "right" | null;

export interface TableData {
  header: string[];
  align: Align[];
  rows: string[][];
}

/** Indented lines → forest. A line belongs to the nearest line above it with a smaller indent. */
export function parseTree(src: string): TreeItem[] {
  const roots: TreeItem[] = [];
  const stack: { item: TreeItem; indent: number }[] = [];
  for (const line of src.split("\n")) {
    const lead = /^[ \t]*/.exec(line)![0];
    const label = line.slice(lead.length).replace(/^[-*+]\s+/, "").trimEnd();
    if (!label) continue;
    const indent = lead.replace(/\t/g, "    ").length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const item: TreeItem = { label, children: [] };
    (stack.length ? stack[stack.length - 1].item.children : roots).push(item);
    stack.push({ item, indent });
  }
  return roots;
}

/** Hierarchy blocks: how a forest is drawn. */
export type TreeLang = "tree" | "diagram";

/** Forest → a ```tree / ```diagram block (without a trailing newline); "" when empty. Items with an
 * empty label give way to their children. */
export function treeBlock(roots: TreeItem[], lang: TreeLang): string {
  const lines: string[] = [];
  const walk = (items: TreeItem[], depth: number) => {
    for (const i of items) {
      const label = i.label.replace(/\s+/g, " ").trim();
      if (!label) {
        walk(i.children, depth);
        continue;
      }
      lines.push(`${"  ".repeat(depth)}- ${label}`);
      walk(i.children, depth + 1);
    }
  };
  walk(roots, 0);
  return lines.length ? `\`\`\`${lang}\n${lines.join("\n")}\n\`\`\`` : "";
}

/** Table → GFM Markdown (without a trailing newline); "" when every cell is empty. */
export function tableBlock(t: TableData): string {
  const cell = (s: string) => s.replace(/\s+/g, " ").trim().replace(/(?<!\\)\|/g, "\\|");
  if (![t.header, ...t.rows].flat().some((s) => cell(s))) return "";
  const line = (cells: string[]) => `| ${t.header.map((_, i) => cell(cells[i] ?? "")).join(" | ")} |`;
  const rule = t.header.map((_, i) => {
    const a = t.align[i];
    return a === "left" ? ":---" : a === "center" ? ":---:" : a === "right" ? "---:" : "---";
  });
  return [line(t.header), `| ${rule.join(" | ")} |`, ...t.rows.map(line)].join("\n");
}

const langOf = (t: Token): TreeLang | undefined => {
  if (t.type !== "code") return undefined;
  const lang = (t as Tokens.Code).lang?.trim().toLowerCase();
  return lang === "tree" || lang === "diagram" ? lang : undefined;
};

/** Where a block of the description sits in its text; `start` is -1 when it is nested in a list or
 * a quote and cannot be cut out of the text as is. Order = order on screen. */
export interface Span<T> {
  start: number;
  end: number;
  data: T;
}

function spans<T>(src: string, pick: (t: Token) => T | undefined): Span<T>[] {
  const out: Span<T>[] = [];
  let from = 0;
  md.walkTokens(md.lexer(src), (t) => {
    const data = pick(t);
    if (data === undefined) return;
    const raw = t.raw.replace(/\s+$/, "");
    const at = src.indexOf(raw, from);
    if (at < 0) {
      out.push({ start: -1, end: -1, data });
      return;
    }
    from = at + raw.length;
    out.push({ start: at, end: from, data });
  });
  return out;
}

const forestSpans = (src: string, lang: TreeLang): Span<TreeItem[]>[] =>
  spans(src, (t) => (langOf(t) === lang ? parseTree((t as Tokens.Code).text) : undefined));
export const treeSpans = (src: string) => forestSpans(src, "tree");
export const diagramSpans = (src: string) => forestSpans(src, "diagram");

export const tableSpans = (src: string): Span<TableData>[] =>
  spans(src, (t) => {
    if (t.type !== "table") return undefined;
    const tt = t as Tokens.Table;
    return { header: tt.header.map((c) => c.text), align: [...tt.align], rows: tt.rows.map((r) => r.map((c) => c.text)) };
  });

function treeHtml(items: TreeItem[]): string {
  const li = items.map((i) => {
    const label = md.parseInline(i.label, { async: false });
    const kids = i.children.length ? treeHtml(i.children) : "";
    return `<li><span class="tree-node">${label}</span>${kids}</li>`;
  });
  return `<ul>${li.join("")}</ul>`;
}

/** Numbers of the next tree, diagram and table within one `renderMarkdown` call (match the `…Spans`). */
const blockNo = { tree: 0, diagram: 0, table: 0 };

const md = new Marked({
  async: false,
  gfm: true,
  breaks: true,
  renderer: {
    code(token) {
      const lang = langOf(token);
      if (!lang) return false;
      const no = blockNo[lang]++;
      const roots = parseTree(token.text);
      const cls = lang === "tree" ? "md-tree" : "md-org";
      return roots.length ? `<div class="${cls}" data-${lang}="${no}">${treeHtml(roots)}</div>` : "";
    },
    table(token) {
      const html = Renderer.prototype.table.call(this, token);
      return html.replace(/^<table>/, `<table data-table="${blockNo.table++}">`);
    },
  },
});

/** Our own marks on trees, diagrams and tables: the only `data-` attributes a description keeps. */
const OWN_DATA = ["data-tree", "data-diagram", "data-table"];

/**
 * Markdown → safe HTML: no scripts, no event handlers, no inline styles; no controls (a `data-act` button
 * written in a description would work as a button of the panel it is shown in), no `data-` attributes
 * but our own, nothing that loads from the network by itself — a picture from the web becomes a link to it.
 */
export function renderMarkdown(src: string): string {
  blockNo.tree = blockNo.diagram = blockNo.table = 0;
  const html = md.parse(src, { async: false });
  const clean = DOMPurify.sanitize(html, {
    FORBID_ATTR: ["style"],
    FORBID_TAGS: ["button", "form", "textarea", "select", "option", "video", "audio", "source", "track", "iframe", "object", "embed"],
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: OWN_DATA,
  });
  // a template is inert: its pictures are not fetched while they are swapped for links
  const tpl = document.createElement("template");
  tpl.innerHTML = clean;
  // the only input kept is the read-only tick of a task list ("- [x] done")
  for (const input of tpl.content.querySelectorAll("input")) {
    if (input.type === "checkbox") input.disabled = true;
    else input.remove();
  }
  for (const img of tpl.content.querySelectorAll("img")) {
    const src = img.getAttribute("src") ?? "";
    if (/^data:image\//i.test(src)) continue;
    const a = document.createElement("a");
    a.href = src;
    a.title = src;
    a.textContent = img.alt ? t("картинка: {alt}", { alt: img.alt }) : t("картинка");
    img.replaceWith(a);
  }
  return tpl.innerHTML;
}
