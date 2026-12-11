//! Interface language of the texts made in Rust: errors, notices, default labels, messages of programs.
//! Russian is the source: texts stay Russian in the code and are the keys of the tables in `i18n/`
//! (one per area), which give the English and Kazakh texts. `tr`/`trf`/`Msg::new` take only a string
//! literal; the test below reads the sources and checks that every such literal has a translation,
//! that every translation is used and keeps the same `{placeholders}`.
//! The UI sends its language at start (`set_lang`); until then, and in tests, it is Russian.

mod app;
mod data;
mod guide;
mod model;

use serde::Deserialize;
use std::collections::HashMap;
use std::fmt::Display;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU8, Ordering};

/// Russian text → (English, Kazakh).
type Table = &'static [(&'static str, &'static str, &'static str)];

const TABLES: &[Table] = &[app::TABLE, data::TABLE, guide::TABLE, model::TABLE];

#[derive(Clone, Copy, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    Ru,
    En,
    Kk,
}

static LANG: AtomicU8 = AtomicU8::new(0);

pub fn set(lang: Lang) {
    LANG.store(lang as u8, Ordering::Relaxed);
}

pub fn current() -> Lang {
    match LANG.load(Ordering::Relaxed) {
        1 => Lang::En,
        2 => Lang::Kk,
        _ => Lang::Ru,
    }
}

fn index() -> &'static HashMap<&'static str, (&'static str, &'static str)> {
    static INDEX: OnceLock<HashMap<&'static str, (&'static str, &'static str)>> = OnceLock::new();
    INDEX.get_or_init(|| TABLES.iter().flat_map(|t| t.iter()).map(|(ru, en, kk)| (*ru, (*en, *kk))).collect())
}

fn in_lang(ru: &'static str, lang: Lang) -> &'static str {
    match (lang, index().get(ru)) {
        (Lang::En, Some((en, _))) => en,
        (Lang::Kk, Some((_, kk))) => kk,
        _ => ru,
    }
}

/// The text in the interface language.
pub fn tr(ru: &'static str) -> &'static str {
    in_lang(ru, current())
}

/// The text in the interface language with `{name}` filled from `args`.
pub fn trf(ru: &'static str, args: &[(&str, &dyn Display)]) -> String {
    fill(tr(ru), args.iter().map(|(k, v)| (*k, v.to_string())))
}

fn fill<'a>(text: &str, args: impl Iterator<Item = (&'a str, String)>) -> String {
    let mut s = text.to_string();
    for (k, v) in args {
        s = s.replace(&format!("{{{k}}}"), &v);
    }
    s
}

/// A message kept to be shown later (the notice of the app): translated when it is shown, so a notice made
/// at start, before the UI has sent its language, still comes in that language.
#[derive(Clone, Default, Hash, PartialEq, Eq, Debug)]
pub struct Msg {
    key: &'static str,
    args: Vec<(&'static str, String)>,
}

impl Msg {
    pub fn new(ru: &'static str) -> Self {
        Msg { key: ru, args: Vec::new() }
    }

    /// Fill `{name}` with `v`.
    pub fn arg(mut self, name: &'static str, v: impl Display) -> Self {
        self.args.push((name, v.to_string()));
        self
    }

    pub fn text(&self) -> String {
        fill(tr(self.key), self.args.iter().map(|(k, v)| (*k, v.clone())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::path::Path;

    /// Undo the escapes a key may have in the source: `\"`, `\\`, `\n`, `\t`.
    fn unescape(s: &str) -> String {
        let mut out = String::new();
        let mut it = s.chars();
        while let Some(c) = it.next() {
            if c != '\\' {
                out.push(c);
                continue;
            }
            match it.next() {
                Some('n') => out.push('\n'),
                Some('t') => out.push('\t'),
                Some(o) => out.push(o),
                None => {}
            }
        }
        out
    }

    /// Every string literal passed to `tr(`, `trf(` or `Msg::new(` in the sources (not in `i18n/` itself).
    fn keys_in_sources() -> Vec<(String, String)> {
        let mut found = Vec::new();
        let mut files = Vec::new();
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        for e in std::fs::read_dir(&src).expect("src") {
            let p = e.expect("entry").path();
            if p.extension().is_some_and(|x| x == "rs") && p.file_name().is_some_and(|n| n != "i18n.rs") {
                files.push(p);
            }
        }
        for p in files {
            let text = std::fs::read_to_string(&p).expect("read");
            for call in ["tr(\"", "trf(\"", "Msg::new(\""] {
                let mut from = 0;
                while let Some(i) = text[from..].find(call) {
                    let at = from + i;
                    from = at + call.len();
                    let before = text[..at].chars().next_back();
                    if before.is_some_and(|c| c.is_alphanumeric() || c == '_') {
                        continue;
                    }
                    let rest = &text[from..];
                    let mut end = None;
                    let mut esc = false;
                    for (j, c) in rest.char_indices() {
                        if esc {
                            esc = false;
                        } else if c == '\\' {
                            esc = true;
                        } else if c == '"' {
                            end = Some(j);
                            break;
                        }
                    }
                    let end = end.expect("unterminated literal");
                    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    found.push((name, unescape(&rest[..end])));
                }
            }
        }
        found
    }

    fn holes(s: &str) -> Vec<String> {
        let mut v: Vec<String> = s.split('{').skip(1).filter_map(|p| p.split_once('}').map(|(h, _)| h.to_string())).collect();
        v.sort();
        v
    }

    #[test]
    fn every_key_is_translated_and_used() {
        let used = keys_in_sources();
        let missing: Vec<_> = used.iter().filter(|(_, k)| !index().contains_key(k.as_str())).collect();
        assert!(missing.is_empty(), "no translation for: {missing:#?}");
        let used: HashSet<&str> = used.iter().map(|(_, k)| k.as_str()).collect();
        let unused: Vec<_> = TABLES.iter().flat_map(|t| t.iter()).map(|e| e.0).filter(|k| !used.contains(k)).collect();
        assert!(unused.is_empty(), "translations nobody uses: {unused:#?}");
    }

    #[test]
    fn tables_are_sound() {
        let mut seen = HashSet::new();
        for (ru, en, kk) in TABLES.iter().flat_map(|t| t.iter()) {
            assert!(seen.insert(*ru), "twice in the tables: {ru}");
            assert!(!en.is_empty() && !kk.is_empty(), "empty translation of {ru}");
            assert_eq!(holes(ru), holes(en), "placeholders differ in English: {ru}");
            assert_eq!(holes(ru), holes(kk), "placeholders differ in Kazakh: {ru}");
        }
    }

    #[test]
    fn fills_placeholders() {
        assert_eq!(fill("база {db}: {e}", [("db", "x".to_string()), ("e", "y".to_string())].into_iter()), "база x: y");
        assert_eq!(Msg::new("нет такого ключа").arg("a", 1).text(), "нет такого ключа");
    }
}
