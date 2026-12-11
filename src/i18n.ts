// Interface language. Russian is the source: texts in the code stay Russian and are the keys of the
// dictionaries in src/i18n/ (one file per area of the app), which give the English and Kazakh texts.
// `t` only accepts keys that are in a dictionary, so a missing translation fails `tsc`.
// The language is read once at start; changing it reloads the page, so module-level constants
// (labels, hints) are built in the chosen language too. Rust gets the same language (`set_lang`).
import { DICT } from "./i18n/index";

export type Lang = "ru" | "en" | "kk";

/** Languages by their own names: no flags, a language is not a country. */
export const LANGS: { id: Lang; name: string }[] = [
  { id: "ru", name: "Русский" },
  { id: "en", name: "English" },
  { id: "kk", name: "Қазақша" },
];

const LANG_KEY = "telica.lang";

function savedLang(): Lang {
  const v = localStorage.getItem(LANG_KEY);
  return v === "en" || v === "kk" ? v : "ru";
}

/** The interface language of this page load. */
export const lang: Lang = savedLang();
document.documentElement.lang = lang;

/** Remember the language and reload the page in it. */
export function switchLang(l: Lang) {
  if (l === lang) return;
  localStorage.setItem(LANG_KEY, l);
  location.reload();
}

export type Key = keyof typeof DICT;

/** `{name}` in the text gets `args.name`. */
function fill(s: string, args?: Record<string, string | number>): string {
  return args ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in args ? String(args[k]) : m)) : s;
}

/** The text in the interface language. `ru` is the Russian text, which is also the dictionary key. */
export function t(ru: Key, args?: Record<string, string | number>): string {
  if (lang === "ru") return fill(ru, args);
  const e: readonly [string, string] = DICT[ru];
  return fill(lang === "en" ? e[0] : e[1], args);
}

/** Same for a text known only at run time (the static page): falls back to Russian when not found. */
export function tAny(ru: string): string {
  if (lang === "ru" || !(ru in DICT)) return ru;
  return t(ru as Key);
}

/**
 * The form of a word for a count. `ru`: one / few / many ("карта" / "карты" / "карт"), `en`: one / other,
 * `kk`: a single form (Kazakh does not change the noun after a number).
 */
export function plural(n: number, ru: [string, string, string], en: [string, string], kk: string): string {
  if (lang === "kk") return kk;
  if (lang === "en") return Math.abs(n) === 1 ? en[0] : en[1];
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return ru[2];
  if (b === 1) return ru[0];
  if (b >= 2 && b <= 4) return ru[1];
  return ru[2];
}

/** Locale for dates and numbers (`toLocaleDateString` and the like). */
export const LOCALE = lang === "en" ? "en-GB" : lang === "kk" ? "kk-KZ" : "ru-RU";

/** Texts of the static page (index.html): `data-t` — the text of the element; every `title` too. */
export function localizeStatic(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-t]")) el.textContent = tAny(el.textContent ?? "");
  for (const el of root.querySelectorAll<HTMLElement>("[title]")) el.title = tAny(el.title);
  document.title = tAny(document.title);
}
