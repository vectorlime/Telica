// The first bytes of the files of the stores of bytes, for the hex view on the map (scene.ts) and in the
// side panel (device.ts). Read from the backend only when a file changes, not on every frame.
import { api } from "./api";
import type { QNode, StoreFile } from "./types";
import { t } from "./i18n";

/** Bytes the map shows of a file. */
const HEAD = 64;

const heads = new Map<string, { stamp: string; bytes?: Uint8Array }>();

const stampOf = (f: StoreFile) => `${f.size}:${f.modified}`;

/** The file a store shows on the map: the one changed last. */
export function shownFile(n: QNode): StoreFile | undefined {
  return (n.files ?? []).reduce<StoreFile | undefined>((a, f) => (!a || f.modified > a.modified ? f : a), undefined);
}

/** The first bytes of `f` of store `id` of map `uid`, if already read; asks for them when the file changed. */
export function headOf(uid: number, id: number, f: StoreFile): Uint8Array | undefined {
  const key = `${uid}:${id}:${f.name}`;
  const stamp = stampOf(f);
  const h = heads.get(key);
  if (h?.stamp === stamp) return h.bytes;
  const entry: { stamp: string; bytes?: Uint8Array } = { stamp, bytes: h?.bytes };
  heads.set(key, entry);
  api
    .storePeek(uid, id, f.name, 0, HEAD)
    .then((b) => {
      if (heads.get(key) === entry) entry.bytes = b;
    })
    .catch(() => heads.delete(key));
  return entry.bytes;
}

const HEX = (b: number) => b.toString(16).padStart(2, "0");
/** A byte as the ASCII column shows it: printable characters as they are, the rest as a dot. */
const ASCII = (b: number) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : ".");

/** Lines of a hex dump: offset, `width` bytes in hex, the same bytes as text. */
export function hexLines(bytes: Uint8Array, start: number, width: number, offsetDigits = 8, gap = "  "): string[] {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += width) {
    const row = Array.from(bytes.subarray(i, i + width));
    const hex = row.map(HEX).join(" ").padEnd(width * 3 - 1, " ");
    out.push(`${(start + i).toString(16).padStart(offsetDigits, "0")}${gap}${hex}${gap}${row.map(ASCII).join("")}`);
  }
  return out;
}

/** A size in bytes as people read it. */
export function sizeText(n: number): string {
  if (n < 1024) return t("{n} Б", { n });
  const units = [t("КБ"), t("МБ"), t("ГБ"), t("ТБ")];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
