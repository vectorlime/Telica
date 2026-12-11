//! Text normalisation for search, so Cyrillic works as well as Latin.
//!
//! SQLite alone does not do Russian well: `LIKE`/`lower()` fold case only for ASCII, FTS5 treats
//! «ё» and «е» as different letters and knows no word forms («машина» ≠ «машину»). So both the
//! indexed text and the query go through the same normalisation here, and FTS5 only matches the
//! results: lowercase (full Unicode) → ё→е → Snowball stem (Russian or English).
//!
//! Snowball is not perfect for Russian («колено» → «кол», «колени» → «колен»), so the index keeps
//! both the stem and the whole word, a query uses the stem as a prefix — or, when the stemmer cut
//! off suspiciously much, the beginning of the word itself. Words of up to 3 letters (ИИ, ООО)
//! are never cut.

use rust_stemmers::{Algorithm, Stemmer};
use std::sync::OnceLock;

fn russian() -> &'static Stemmer {
    static S: OnceLock<Stemmer> = OnceLock::new();
    S.get_or_init(|| Stemmer::create(Algorithm::Russian))
}

fn english() -> &'static Stemmer {
    static S: OnceLock<Stemmer> = OnceLock::new();
    S.get_or_init(|| Stemmer::create(Algorithm::English))
}

/// One word of the text: byte range in the original, the word lowercased (ё→е) and its stem.
pub struct Word {
    pub start: usize,
    pub end: usize,
    pub word: String,
    pub stem: String,
}

/// Words this short are kept whole: stemming «ИИ» would leave «и».
const KEEP_WHOLE: usize = 3;
/// A stem shorter than this, with 3+ letters cut off, is suspicious: the query then uses the
/// beginning of the word instead.
const MIN_STEM: usize = 4;

fn normalise(word: &str) -> (String, String) {
    let lower: String = word.to_lowercase().replace('ё', "е");
    if lower.chars().count() <= KEEP_WHOLE {
        return (lower.clone(), lower);
    }
    let cyrillic = lower.chars().any(|c| ('\u{0400}'..='\u{04FF}').contains(&c));
    let latin = lower.chars().any(|c| c.is_ascii_alphabetic());
    let stem = if cyrillic {
        russian().stem(&lower).into_owned()
    } else if latin {
        english().stem(&lower).into_owned()
    } else {
        lower.clone() // numbers and other scripts as they are
    };
    (lower, stem)
}

impl Word {
    /// What this word looks for when it is part of a query.
    fn query_term(&self) -> String {
        let n = self.word.chars().count();
        let stem = self.stem.chars().count();
        // «колено» → «кол»: three letters cut off and a stub left — trust the word, not the stem
        if stem < MIN_STEM && n >= stem + 3 {
            let keep = MIN_STEM.max(n.saturating_sub(2)).min(n);
            self.word.chars().take(keep).collect()
        } else {
            self.stem.clone()
        }
    }

    fn matches(&self, term: &str) -> bool {
        self.stem.starts_with(term) || self.word.starts_with(term)
    }
}

/// Split into words (letters and digits) and normalise each.
pub fn words(text: &str) -> Vec<Word> {
    let mut out = vec![];
    let mut start: Option<usize> = None;
    for (i, c) in text.char_indices().chain(std::iter::once((text.len(), ' '))) {
        let part_of_word = c.is_alphanumeric();
        match (start, part_of_word) {
            (None, true) => start = Some(i),
            (Some(s), false) => {
                let (word, stem) = normalise(&text[s..i]);
                if !stem.is_empty() {
                    out.push(Word { start: s, end: i, word, stem });
                }
                start = None;
            }
            _ => {}
        }
    }
    out
}

/// What goes into the full-text index for a piece of text: stems and whole words.
pub fn index_body(text: &str) -> String {
    let mut out: Vec<String> = vec![];
    for w in words(text) {
        if w.word != w.stem {
            out.push(w.word);
        }
        out.push(w.stem);
    }
    out.join(" ")
}

/// Query terms (stems). Each term matches any indexed stem that starts with it,
/// so a half-typed word already finds something.
pub fn terms(query: &str) -> Vec<String> {
    let mut t: Vec<String> = words(query).iter().map(Word::query_term).collect();
    t.dedup();
    t
}

/// FTS5 MATCH expression: all terms, each as a prefix. Stems contain only letters and digits,
/// and are quoted anyway, so user input cannot inject FTS syntax.
pub fn fts_query(terms: &[String]) -> Option<String> {
    if terms.is_empty() {
        return None;
    }
    Some(terms.iter().map(|t| format!("\"{}\"*", t.replace('"', ""))).collect::<Vec<_>>().join(" "))
}

/// Cut the text into (piece, is_hit) parts for highlighting.
pub fn highlight(text: &str, terms: &[String]) -> Vec<(String, bool)> {
    let mut parts: Vec<(String, bool)> = vec![];
    let mut push = |s: &str, hit: bool| {
        if s.is_empty() {
            return;
        }
        match parts.last_mut() {
            Some((p, h)) if *h == hit => p.push_str(s),
            _ => parts.push((s.to_string(), hit)),
        }
    };
    let mut pos = 0;
    for w in words(text) {
        let hit = terms.iter().any(|t| w.matches(t));
        push(&text[pos..w.start], false);
        push(&text[w.start..w.end], hit);
        pos = w.end;
    }
    push(&text[pos..], false);
    parts
}

/// A piece of a long text (about `max` characters, whitespace collapsed) around the first word that matches
/// the query, with «…» where it was cut; the whole text if it is short. For showing a long description in hits.
pub fn excerpt(text: &str, terms: &[String], max: usize) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<(usize, char)> = flat.char_indices().collect();
    if chars.len() <= max {
        return flat;
    }
    let hit = words(&flat).into_iter().find(|w| terms.iter().any(|t| w.matches(t))).map_or(0, |w| w.start);
    let hit_char = chars.iter().position(|&(b, _)| b >= hit).unwrap_or(0);
    let from = hit_char.saturating_sub(max / 3).min(chars.len() - max);
    let to = from + max;
    let start = chars[from].0;
    let end = chars.get(to).map_or(flat.len(), |&(b, _)| b);
    let mut out = String::new();
    if from > 0 {
        out.push('…');
    }
    out.push_str(flat[start..end].trim());
    if to < chars.len() {
        out.push('…');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn excerpt_around_the_hit() {
        let long = format!("{} нашли машину {}", "слово ".repeat(40), "хвост ".repeat(40));
        let e = excerpt(&long, &terms("машина"), 40);
        assert!(e.starts_with('…') && e.ends_with('…'), "{e}");
        assert!(e.contains("машину"), "{e}");
        assert!(e.chars().count() <= 42, "{e}");
        assert_eq!(excerpt("Коротко\n\nи  ясно", &terms("ясно"), 40), "Коротко и ясно");
        let head = excerpt(&"а ".repeat(100), &terms("нет"), 10);
        assert!(!head.starts_with('…') && head.ends_with('…'), "{head}");
    }

    /// Does query `q` find text `doc` (the same rule FTS5 applies to the index)?
    fn finds(q: &str, doc: &str) -> bool {
        let body = index_body(doc);
        let tokens: Vec<&str> = body.split(' ').collect();
        terms(q).iter().all(|t| tokens.iter().any(|tok| tok.starts_with(t.as_str())))
    }

    #[test]
    fn russian_word_forms_case_and_yo() {
        for (q, doc) in [
            ("машина", "Продать машину"),
            ("МАШИНЫ", "машина"),
            ("машинами", "Машина"),
            ("Ёлка", "нарядить елки"),
            ("елка", "Ёлка во дворе"),
            ("проблема", "три проблемы"),
            ("колени", "Болит колено"),
            ("колено", "оба колени"),
            ("искусственного интеллекта", "Искусственный интеллект"),
            ("ИИ", "Что такое ИИ"),
            ("Learning", "machine learn"),
            ("перее", "Переезд"),
        ] {
            assert!(finds(q, doc), "«{q}» should find «{doc}»");
        }
        assert!(!finds("ИИ", "идти домой"), "short words are not cut to one letter");
        assert!(!finds("колено", "колбаса"));
    }

    #[test]
    fn highlight_marks_word_forms() {
        let t = terms("машина");
        let parts = highlight("Продать Машину, срочно", &t);
        let hits: Vec<&str> = parts.iter().filter(|(_, h)| *h).map(|(s, _)| s.as_str()).collect();
        assert_eq!(hits, vec!["Машину"]);
        let all: String = parts.iter().map(|(s, _)| s.as_str()).collect();
        assert_eq!(all, "Продать Машину, срочно");
    }

    #[test]
    fn query_is_safe() {
        assert_eq!(fts_query(&terms("\" * ( )")), None);
        // FTS keywords become plain quoted terms
        assert_eq!(fts_query(&terms("OR NEAR")).unwrap(), "\"or\"* \"near\"*");
        assert_eq!(fts_query(&terms("ИИ")).unwrap(), "\"ии\"*");
        assert_eq!(fts_query(&terms("колено")).unwrap(), "\"коле\"*");
    }
}

